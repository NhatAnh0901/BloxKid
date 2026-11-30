// Bloxkid v2 - server: tài khoản, ghép trận, elo, bảng xếp hạng, chat, online/hàng chờ.
// Chạy: npm i && node server.js   (cổng lấy từ biến PORT)
// Server cũng phục vụ luôn index.html và sim.js nên chỉ cần deploy 1 chỗ.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const WebSocket = require('ws');
const SF = require('./sim.js');

const PORT = process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DEV = process.env.DEV === '1';                           // tắt luật IP/thiết bị khi thử trên máy
const MAX_PER_IP = +process.env.MAX_PER_IP || 2;               // tối đa 2 thiết bị / 1 IP
const REG_PER_DAY = +process.env.REG_PER_DAY || 3;             // tối đa 3 tài khoản mới / IP / ngày
const RATE_SAME_IP = process.env.RATE_SAME_IP === '1';         // mặc định: trận giữa 2 người cùng IP không tính elo
const IP_HEADER = (process.env.IP_HEADER || 'cf-connecting-ip').toLowerCase();
const ORIGINS = (process.env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const BACKUP_URL = process.env.BACKUP_URL || '', BACKUP_TOKEN = process.env.BACKUP_TOKEN || '';
const MAX_MSG = 300, MAX_RATE = 200, MAX_CLIENTS = 500;

// ---------- lưu trữ ----------
let db = { accounts: {}, regs: {} };
const dbFile = path.join(DATA_DIR, 'db.json');
let dirty = false;
try { db = Object.assign(db, JSON.parse(fs.readFileSync(dbFile, 'utf8'))); } catch (e) { /* lần đầu */ }
function saveLocal() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); const t = dbFile + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, dbFile); } catch (e) { console.log('save fail', e.message); }
}
async function backupPush() {
  if (!BACKUP_URL) return true;
  try {
    const r = await fetch(BACKUP_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ token: BACKUP_TOKEN, data: db }), signal: AbortSignal.timeout(15000) });
    return r.ok;
  } catch (e) { return false; }
}
async function backupPull() {
  if (!BACKUP_URL) return;
  try {
    const r = await fetch(BACKUP_URL + (BACKUP_URL.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(BACKUP_TOKEN), { signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    if (j && j.accounts && Object.keys(j.accounts).length >= Object.keys(db.accounts).length) { db = Object.assign({ accounts: {}, regs: {} }, j); saveLocal(); lbDirty = true; console.log('restored', Object.keys(db.accounts).length, 'accounts from backup'); }
  } catch (e) { console.log('backup pull fail', e.message); }
}
setInterval(async () => { if (!dirty) return; dirty = false; saveLocal(); if (!(await backupPush())) dirty = true; }, 20000);
function shutdown() { try { saveLocal(); } catch (e) {} backupPush().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 5000); }
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);

// ---------- tiện ích ----------
const scrypt = (p, s) => new Promise((res, rej) => crypto.scrypt(p, s, 32, { N: 8192 }, (e, k) => (e ? rej(e) : res(k))));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const NAME_RE = /^[\p{L}\p{N}_ ]{3,12}$/u;
const now = () => Date.now();
function clientIp(req) {
  let ip = req.headers[IP_HEADER] || req.headers['x-real-ip'] || '';
  if (!ip && req.headers['x-forwarded-for']) ip = String(req.headers['x-forwarded-for']).split(',')[0];
  if (!ip) ip = req.socket.remoteAddress || '';
  return String(ip).trim().replace(/^::ffff:/, '');
}

// ---------- trạng thái ----------
const online = new Map();            // tên thường -> ws
const ipDev = new Map();             // ip -> Map(deviceId -> ws)
let queue = [];                      // ws đang chờ ghép
const rooms = new Set();
let lobbyDirty = true, lbDirty = true, lbVer = 0, lbTop = [], lbPos = new Map();
const chatLog = [];
const fails = new Map();             // ip -> {n, t} chống dò mật khẩu

function rebuildLb() {
  const arr = Object.values(db.accounts).filter((a) => a.games > 0 || a.elo !== SF.START_ELO)
    .sort((a, b) => b.elo - a.elo || b.w - a.w || a.created - b.created);
  lbTop = arr.slice(0, 50).map((a) => [a.name, a.elo, a.w, a.l]);
  lbPos = new Map(); arr.forEach((a, i) => lbPos.set(a.name.toLowerCase(), i + 1));
  lbVer++; lbDirty = false;
}
const stateCode = (ws) => ws.st === 'match' ? 2 : ws.st === 'queue' ? 1 : ws.st === 'bot' ? 3 : 0;

function broadcastLobby() {
  if (lbDirty) rebuildLb();
  const on = [...online.values()].slice(0, 100).map((w) => [w.u.name, w.u.elo, stateCode(w)]);
  const msg = JSON.stringify({ t: 'lobby', n: online.size, on: on, q: queue.map((w) => w.u.name) });
  for (const w of online.values()) {
    if (w.st === 'match') continue;
    if (w.readyState === 1) w.send(msg);
    if (w.lbVer !== lbVer) { w.lbVer = lbVer; send(w, { t: 'lb', top: lbTop, pos: lbPos.get(w.u.name.toLowerCase()) || 0 }); }
  }
  lobbyDirty = false;
}
setInterval(() => { if (lobbyDirty || lbDirty) broadcastLobby(); }, 2000);

// ---------- phiên đăng nhập ----------
function dropSession(ws) {
  if (!ws.u) return;
  leaveQueue(ws); leaveRoom(ws, true);
  const k = ws.u.name.toLowerCase();
  if (online.get(k) === ws) online.delete(k);
  const m = ipDev.get(ws.ip);
  if (m && m.get(ws.dev) === ws) { m.delete(ws.dev); if (!m.size) ipDev.delete(ws.ip); }
  ws.u = null; lobbyDirty = true;
}
const authErr = (ws, m) => { send(ws, { t: 'autherr', m: m }); ws.authing = false; };

async function auth(ws, m) {
  if (ws.authing || ws.u) return;
  ws.authing = true;
  const f = fails.get(ws.ip);
  if (!DEV && f && f.n >= 10 && now() - f.t < 300000) return authErr(ws, 'Thử sai quá nhiều lần. Hãy đợi vài phút.');
  const dev = String(m.dev || ''); if (!/^[a-zA-Z0-9]{8,40}$/.test(dev)) return authErr(ws, 'Thiết bị không hợp lệ.');
  const name = String(m.name || '').trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(name)) return authErr(ws, 'Tên 3–12 ký tự: chữ, số, dấu cách hoặc _.');
  const key = name.toLowerCase();
  if (!DEV) {                                   // chặn sớm để IP đã đầy không tạo thêm tài khoản rác
    const devs0 = ipDev.get(ws.ip);
    if (devs0 && !devs0.has(dev) && devs0.size >= MAX_PER_IP) return authErr(ws, 'IP này đã có ' + MAX_PER_IP + ' thiết bị đang đăng nhập. Mỗi IP chỉ được tối đa ' + MAX_PER_IP + ' thiết bị.');
  }
  let acct = db.accounts[key], viaToken = false;

  if (acct && m.token && acct.tk && acct.tk.includes(sha(String(m.token)))) viaToken = true;
  else {
    const pass = String(m.pass || '');
    if (pass.length < 4 || pass.length > 40) return authErr(ws, 'Mật khẩu 4–40 ký tự.');
    if (!acct) {
      const day = now() - 86400000, list = (db.regs[ws.ip] || []).filter((t) => t > day);
      if (!DEV && list.length >= REG_PER_DAY) return authErr(ws, 'IP này đã tạo quá nhiều tài khoản hôm nay.');
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = (await scrypt(pass, salt)).toString('hex');
      if (db.accounts[key]) return authErr(ws, 'Tên vừa bị người khác dùng, hãy chọn tên khác.');
      acct = db.accounts[key] = { name: name, salt: salt, hash: hash, elo: SF.START_ELO, w: 0, l: 0, games: 0, color: 0, created: now(), tk: [] };
      list.push(now()); db.regs[ws.ip] = list; lbDirty = true;
    } else {
      const h = await scrypt(pass, acct.salt);
      if (!crypto.timingSafeEqual(h, Buffer.from(acct.hash, 'hex'))) {
        const ff = fails.get(ws.ip) || { n: 0, t: 0 }; ff.n++; ff.t = now(); fails.set(ws.ip, ff);
        return authErr(ws, 'Sai mật khẩu.');
      }
    }
  }
  if (ws.readyState !== 1) return;

  // luật IP/thiết bị: mỗi thiết bị 1 tài khoản, mỗi IP tối đa MAX_PER_IP thiết bị
  if (!DEV) {
    const devs = ipDev.get(ws.ip) || new Map(), cur = devs.get(dev);
    if (cur && cur !== ws && cur.u && cur.u !== acct && cur.readyState === 1) return authErr(ws, 'Thiết bị này đang đăng nhập tài khoản "' + cur.u.name + '". Hãy thoát tài khoản đó trước.');
    if (!cur && devs.size >= MAX_PER_IP) return authErr(ws, 'IP này đã có ' + MAX_PER_IP + ' thiết bị đang đăng nhập. Mỗi IP chỉ được tối đa ' + MAX_PER_IP + ' thiết bị.');
  }
  // cùng tài khoản đăng nhập nơi khác -> đá phiên cũ
  const old = online.get(key);
  if (old && old !== ws) { send(old, { t: 'kicked' }); dropSession(old); try { old.close(); } catch (e) {} }

  ws.u = acct; ws.dev = dev; ws.st = 'lobby'; ws.authing = false; ws.lbVer = -1;
  online.set(key, ws);
  if (!ipDev.has(ws.ip)) ipDev.set(ws.ip, new Map());
  ipDev.get(ws.ip).set(dev, ws);
  const tok = crypto.randomBytes(24).toString('hex');
  acct.tk = (acct.tk || []).concat(sha(tok)).slice(-5);
  dirty = true; lobbyDirty = true;
  send(ws, { t: 'authed', name: acct.name, elo: acct.elo, w: acct.w, l: acct.l, games: acct.games, color: acct.color, token: tok, chat: chatLog });
  broadcastLobby();
}

// ---------- ghép trận ----------
function leaveQueue(ws) { const n = queue.length; queue = queue.filter((x) => x !== ws); if (n !== queue.length) lobbyDirty = true; if (ws.st === 'queue') ws.st = 'lobby'; }

function colorsFor(a, b) {
  const ca = a.u.color | 0; let cb = b.u.color | 0;
  if (cb === ca) cb = (ca + 1) % 8;
  return [ca, cb];
}
function info(r) { const c = colorsFor(r.p[0], r.p[1]); return r.p.map((w, i) => ({ n: w.u.name, e: w.u.elo, c: c[i] })); }

function startRoom(a, b) {
  const r = { p: [a, b], inp: [0, 0], prev: [0, 0], pulse: [false, false], g: SF.newGame(a.u.name, b.u.name), rematch: [false, false], done: false,
    rated: RATE_SAME_IP || a.ip !== b.ip };
  rooms.add(r); a.room = b.room = r; a.slot = 0; b.slot = 1; a.st = b.st = 'match'; lobbyDirty = true;
  const pi = info(r);
  send(a, { t: 'start', you: 0, p: pi, rated: r.rated }); send(b, { t: 'start', you: 1, p: pi, rated: r.rated });
}
function tryMatch() {
  while (queue.length >= 2) {
    const a = queue.shift(), b = queue.shift();
    if (a.readyState !== 1) { if (b.readyState === 1) queue.unshift(b); continue; }
    if (b.readyState !== 1) { queue.unshift(a); continue; }
    startRoom(a, b);
  }
}
function applyElo(r, w) {
  if (r.done) return; r.done = true;
  const A = r.p[0].u, B = r.p[1].u;
  const res = [{ t: 'res', w: w, rated: r.rated }, { t: 'res', w: w, rated: r.rated }];
  if (r.rated) {
    const dA = SF.eloDelta(A.elo, B.elo, A.games, w === 0), dB = SF.eloDelta(B.elo, A.elo, B.games, w === 1);
    A.elo += dA; B.elo += dB; A.games++; B.games++;
    if (w === 0) { A.w++; B.l++; } else { B.w++; A.l++; }
    res[0].d = dA; res[0].e = A.elo; res[1].d = dB; res[1].e = B.elo;
    dirty = true; lbDirty = true; lobbyDirty = true;
  }
  r.p.forEach((p, i) => { if (p.readyState === 1) send(p, res[i]); });
}
function endRoom(r) { rooms.delete(r); r.p.forEach((p) => { if (p.room === r) { p.room = null; if (p.st === 'match') p.st = 'lobby'; } }); lobbyDirty = true; }
function leaveRoom(ws, closing) {
  const r = ws.room; if (!r) return;
  const other = r.p[1 - ws.slot];
  if (!r.done && r.g.phase !== 'matchend') applyElo(r, 1 - ws.slot);   // bỏ giữa trận = thua
  endRoom(r);
  if (other && other.readyState === 1) send(other, { t: 'left' });
  ws.room = null; if (!closing) ws.st = 'lobby';
}

// ---------- vòng lặp mô phỏng 60Hz, bước cố định ----------
let last = Date.now(), acc = 0;
setInterval(() => {
  const n = Date.now(); acc += n - last; last = n; if (acc > 250) acc = 250;
  while (acc >= 1000 / 60) {
    acc -= 1000 / 60;
    for (const r of rooms) {
      const i0 = (r.inp[0] & ~8) | (r.pulse[0] ? 8 : 0), i1 = (r.inp[1] & ~8) | (r.pulse[1] ? 8 : 0);
      r.pulse[0] = r.pulse[1] = false;
      SF.step(r.g, i0, i1);
      if (r.g.phase === 'matchend' && !r.done) applyElo(r, r.g.winner);
      const s = JSON.stringify(Object.assign({ t: 's' }, SF.snap(r.g)));
      r.p[0].send(s); r.p[1].send(s);
    }
  }
}, 4);

// ---------- WebSocket ----------
const files = {};
for (const f of ['index.html', 'sim.js']) { try { files[f] = fs.readFileSync(path.join(__dirname, f)); } catch (e) {} }
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const hd = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
  if (u === '/' || u === '/index.html') { res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, hd)); return res.end(files['index.html'] || 'no index'); }
  if (u === '/sim.js') { res.writeHead(200, Object.assign({ 'Content-Type': 'application/javascript; charset=utf-8' }, hd)); return res.end(files['sim.js'] || ''); }
  if (u === '/ip') { res.writeHead(200, hd); return res.end(clientIp(req)); }
  res.writeHead(200, hd); res.end('bloxkid ok ' + online.size);          // dùng để đánh thức server miễn phí
});
const wss = new WebSocket.Server({ server, maxPayload: MAX_MSG,
  verifyClient: (i) => !ORIGINS.length || !i.origin || ORIGINS.includes(i.origin) });

wss.on('connection', (ws, req) => {
  if (wss.clients.size > MAX_CLIENTS) { ws.close(1013); return; }
  ws.ip = clientIp(req); ws.u = null; ws.room = null; ws.slot = 0; ws.cnt = 0; ws.alive = true; ws.lastChat = 0; ws.st = 'lobby';
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => {
    if (++ws.cnt > MAX_RATE) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'auth') { auth(ws, m).catch((e) => { console.log('auth err', e.message); authErr(ws, 'Lỗi máy chủ, thử lại.'); }); return; }
    if (m.t === 'ping') { send(ws, { t: 'pong', ts: m.ts }); return; }
    if (!ws.u) return;
    switch (m.t) {
      case 'join':
        if (ws.st === 'match') return;
        leaveRoom(ws); leaveQueue(ws); ws.st = 'queue'; queue.push(ws); lobbyDirty = true; tryMatch(); break;
      case 'in': {
        const r = ws.room; if (!r) return;
        const k = m.k | 0; if (k < 0 || k > 31) return;
        if ((k & 8) && !(r.prev[ws.slot] & 8)) r.pulse[ws.slot] = true;      // đánh = xung, không bị mất khi bấm nhanh
        r.prev[ws.slot] = k; r.inp[ws.slot] = k; break;
      }
      case 'again': {
        const r = ws.room; if (!r || r.g.phase !== 'matchend') return;
        r.rematch[ws.slot] = true; const o = r.p[1 - ws.slot]; if (o) send(o, { t: 'again' });
        if (r.rematch[0] && r.rematch[1]) {
          r.g = SF.newGame(r.p[0].u.name, r.p[1].u.name); r.inp = [0, 0]; r.prev = [0, 0]; r.rematch = [false, false]; r.done = false;
          const pi = info(r); r.p.forEach((p, i) => send(p, { t: 'start', you: i, p: pi, rated: r.rated }));
        }
        break;
      }
      case 'leave': leaveQueue(ws); leaveRoom(ws); if (ws.st !== 'bot') ws.st = 'lobby'; lobbyDirty = true; break;
      case 'bot': leaveQueue(ws); leaveRoom(ws); ws.st = 'bot'; lobbyDirty = true; break;
      case 'color': {
        const c = m.c | 0; if (c < 0 || c > 7) return; ws.u.color = c; dirty = true; break;
      }
      case 'chat': {
        const t = now(); if (t - ws.lastChat < 1000) return;
        const text = String(m.m || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120); if (!text) return;
        ws.lastChat = t;
        const o = { t: 'chat', n: ws.u.name, e: ws.u.elo, m: text, ts: t };
        chatLog.push(o); if (chatLog.length > 40) chatLog.shift();
        const s = JSON.stringify(o); for (const w of online.values()) if (w.readyState === 1) w.send(s);
        break;
      }
    }
  });
  ws.on('close', () => dropSession(ws));
  ws.on('error', () => {});
});
setInterval(() => wss.clients.forEach((c) => { c.cnt = 0; }), 1000);
setInterval(() => wss.clients.forEach((c) => { if (!c.alive) { c.terminate(); return; } c.alive = false; c.ping(); }), 20000);

backupPull().finally(() => server.listen(PORT, () => console.log('bloxkid server on :' + PORT, DEV ? '(DEV)' : '')));
