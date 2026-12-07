// Bloxkid v2 - server: tài khoản, ghép trận, elo, bảng xếp hạng, chat, online/hàng chờ.
// © 2026 By: Ng Trung Nhat Anh. Mọi quyền được bảo lưu.
// Chạy: npm i && node server.js   (cổng lấy từ biến PORT)
// Server cũng phục vụ luôn index.html và sim.js nên chỉ cần deploy 1 chỗ.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const WebSocket = require('ws');
const SF = require('./sim.js');
const PM = 8 | 32 | 64 | 128 | 256;                  // bit xung: đánh, lướt, đấm mạnh, hồi máu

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
// nâng elo tài khoản "nanh" lên 10000 một lần duy nhất (không tự đặt lại nếu elo đã thay đổi sau đó)
if (db.accounts && db.accounts.nanh && !db.accounts.nanh._boosted10000) { db.accounts.nanh.elo = Math.max(db.accounts.nanh.elo || 0, 10000); db.accounts.nanh._boosted10000 = true; dirty = true; }
// UID: mã số 8 chữ số, duy nhất cho mỗi người chơi, dùng để kết bạn
const uidMap = new Map();
function newUid() { let u; do { u = String(100000000 + crypto.randomInt(90000000)); } while (uidMap.has(u)); return u; }
function indexAccounts() {
  uidMap.clear();
  for (const a of Object.values(db.accounts)) if (a.uid) uidMap.set(a.uid, a);
  for (const a of Object.values(db.accounts)) {      // tài khoản cũ chưa có UID/bạn bè/avatar thì bổ sung
    if (!a.uid) { a.uid = newUid(); uidMap.set(a.uid, a); dirty = true; }
    if (!a.friends) a.friends = []; if (!a.reqs) a.reqs = [];
    if (a.av == null) a.av = 0; if (a.mdl == null) a.mdl = 0; if (a.wp == null) a.wp = 0; if (!a.hist) a.hist = []; if (!a.ach) a.ach = []; if (!Array.isArray(a.sp)) a.sp = []; while (a.sp.length < 30) a.sp.push(0); if (a.streak == null) a.streak = 0; if (a.best == null) a.best = 0; if (a.sst == null) a.sst = 0;
  }
}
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
const storySet = new Set();                         // trận cốt truyện (người chơi đấu với máy chạy trên server, elo do server tính)
let lobbyDirty = true, lbDirty = true, lbVer = 0, lbTop = [], lbPos = new Map();
const chatLog = [];
const fails = new Map();             // ip -> {n, t} chống dò mật khẩu
const pending = new Map();           // tên thường -> phòng đang chờ người chơi kết nối lại
const GRACE = 15000;                 // 15 giây để kết nối lại giữa trận

function rebuildLb() {
  const arr = Object.values(db.accounts).filter((a) => a.games > 0 || a.elo !== SF.START_ELO)
    .sort((a, b) => b.elo - a.elo || b.w - a.w || a.created - b.created);
  lbTop = arr.slice(0, 50).map((a) => [a.name, a.elo, a.w, a.l, a.uid, a.av]);
  lbPos = new Map(); arr.forEach((a, i) => lbPos.set(a.name.toLowerCase(), i + 1));
  lbVer++; lbDirty = false;
}
const stateCode = (ws) => ws.st === 'match' ? 2 : ws.st === 'queue' ? 1 : ws.st === 'bot' ? 3 : ws.st === 'priv' ? 4 : 0;
const priv = new Map();              // mã phòng riêng -> ws đang chờ bạn
function clearPriv(ws) { if (ws.pcode) { if (priv.get(ws.pcode) === ws) priv.delete(ws.pcode); ws.pcode = null; if (ws.st === 'priv') ws.st = 'lobby'; lobbyDirty = true; } }

// ---------- bạn bè ----------
function wsOf(acct) { return online.get(acct.name.toLowerCase()); }
function friendsMsg(ws) {
  const u = ws.u;
  const f = u.friends.map((id) => uidMap.get(id)).filter(Boolean).map((a) => { const w = wsOf(a); return [a.uid, a.name, a.elo, w ? stateCode(w) : -1, a.av]; });
  const r = u.reqs.map((id) => uidMap.get(id)).filter(Boolean).map((a) => [a.uid, a.name, a.av]);
  return { t: 'friends', f: f, r: r };
}
function sendFriends(ws) { if (ws && ws.u && ws.readyState === 1) { const m = JSON.stringify(friendsMsg(ws)); ws.fh = m; ws.send(m); } }
const fmsg = (ws, m, ok, extra) => send(ws, Object.assign({ t: 'fmsg', m: m, ok: ok ? 1 : 0 }, extra || {}));
function grantAch(u, ids) {                          // cấp huy hiệu mới và báo cho người chơi đang online
  u.ach = u.ach || []; const nw = ids.filter((id, i) => !u.ach.includes(id) && ids.indexOf(id) === i);
  if (!nw.length) return; u.ach.push(...nw); dirty = true;
  const w = wsOf(u); if (w && w.readyState === 1) send(w, { t: 'ach', ids: nw });
}
function befriend(a, b) {
  grantAch(a, ['social']); grantAch(b, ['social']);
  if (!a.friends.includes(b.uid)) a.friends.push(b.uid); if (!b.friends.includes(a.uid)) b.friends.push(a.uid);
  a.reqs = a.reqs.filter((x) => x !== b.uid); b.reqs = b.reqs.filter((x) => x !== a.uid);
}
function joinPriv(ws, code) {                        // vào phòng riêng: đã có người chờ thì bắt đầu trận giao hữu
  leaveRoom(ws); leaveQueue(ws);
  const other = priv.get(code);
  if (other && other !== ws && other.readyState === 1 && other.u) { priv.delete(code); other.pcode = null; startRoom(other, ws, true); }
  else { priv.set(code, ws); ws.pcode = code; ws.st = 'priv'; lobbyDirty = true; }
}

function broadcastLobby() {
  if (lbDirty) rebuildLb();
  const on = [...online.values()].slice(0, 100).map((w) => [w.u.name, w.u.elo, stateCode(w), w.u.uid, w.u.av]);
  const msg = JSON.stringify({ t: 'lobby', n: online.size, on: on, q: queue.map((w) => w.u.name) });
  for (const w of online.values()) {
    if (w.st === 'match') continue;
    if (w.readyState === 1) { w.send(msg); const fm = JSON.stringify(friendsMsg(w)); if (fm !== w.fh) { w.fh = fm; w.send(fm); } }
    if (w.lbVer !== lbVer) { w.lbVer = lbVer; send(w, { t: 'lb', top: lbTop, pos: lbPos.get(w.u.name.toLowerCase()) || 0 }); }
  }
  lobbyDirty = false;
}
setInterval(() => { if (lobbyDirty || lbDirty) broadcastLobby(); }, 2000);

// ---------- phiên đăng nhập ----------
function dropSession(ws) {
  if (!ws.u) return;
  leaveQueue(ws);
  const k = ws.u.name.toLowerCase(), r = ws.room;
  if (r && !r.done && r.g.phase !== 'matchend') {
    // mất kết nối giữa trận: tạm dừng trận, giữ chỗ GRACE giây; hết hạn mà chưa quay lại thì xử thua
    r.dc[ws.slot] = now() + GRACE; pending.set(k, r); ws.room = null;
    const o = r.p[1 - ws.slot]; if (o && o.readyState === 1) send(o, { t: 'oppdc', s: GRACE / 10000 });
  } else leaveRoom(ws, true);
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
      acct = db.accounts[key] = { name: name, salt: salt, hash: hash, elo: SF.START_ELO, w: 0, l: 0, games: 0, color: 0, created: now(), tk: [], uid: newUid(), av: 0, mdl: 0, wp: 0, hist: [], streak: 0, best: 0, ach: [], sp: new Array(30).fill(0), friends: [], reqs: [] };
      uidMap.set(acct.uid, acct);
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

  if (key === 'nanh' && !acct._boosted10000) { acct.elo = Math.max(acct.elo || 0, 10000); acct._boosted10000 = true; dirty = true; } // nâng elo "nanh" lên 10000 một lần duy nhất
  ws.u = acct; ws.dev = dev; ws.st = 'lobby'; ws.authing = false; ws.lbVer = -1;
  online.set(key, ws);
  if (!ipDev.has(ws.ip)) ipDev.set(ws.ip, new Map());
  ipDev.get(ws.ip).set(dev, ws);
  const tok = crypto.randomBytes(24).toString('hex');
  acct.tk = (acct.tk || []).concat(sha(tok)).slice(-5);
  dirty = true; lobbyDirty = true;
  send(ws, { t: 'authed', name: acct.name, elo: acct.elo, w: acct.w, l: acct.l, games: acct.games, color: acct.color, uid: acct.uid, av: acct.av, mdl: acct.mdl, wp: acct.wp | 0, ach: acct.ach || [], sp: acct.sp || [], hist: acct.hist || [], streak: acct.streak | 0, best: acct.best | 0, token: tok, chat: chatLog });
  sendFriends(ws);
  // quay lại trận đang chờ
  const pr = pending.get(key);
  if (pr && rooms.has(pr)) {
    const s = pr.acct[0] === acct ? 0 : 1;
    if (pr.dc[s]) {
      pr.p[s] = ws; pr.dc[s] = 0; pending.delete(key); ws.room = pr; ws.slot = s; ws.st = 'match';
      pr.inp[s] = 0; pr.prev[s] = 0; lobbyDirty = true;
      send(ws, { t: 'start', you: s, p: info(pr), rated: pr.rated, map: pr.map, resume: true });
      const o = pr.p[1 - s]; if (o && o.readyState === 1) send(o, { t: 'oppback' });
    }
  } else if (pr) pending.delete(key);
  broadcastLobby();
}

// ---------- ghép trận ----------
function leaveQueue(ws) { clearPriv(ws); const n = queue.length; queue = queue.filter((x) => x !== ws); if (n !== queue.length) lobbyDirty = true; if (ws.st === 'queue') ws.st = 'lobby'; }

function colorsFor(a, b) {
  const ca = a.color | 0; let cb = b.color | 0;
  if (cb === ca) cb = (ca + 1) % 8;
  return [ca, cb];
}
// Dùng r.acct (tài khoản) thay vì ws.u vì ws.u bị xoá khi người chơi rớt mạng
function info(r) { const c = colorsFor(r.acct[0], r.acct[1]); return r.acct.map((u, i) => ({ n: u.name, e: u.elo, c: c[i], a: u.av, m: u.mdl, w: SF.usableWeapon(u.wp, u.elo) })); }

function startRoom(a, b, friendly) {
  clearPriv(a); clearPriv(b);
  const r = { p: [a, b], acct: [a.u, b.u], inp: [0, 0], prev: [0, 0], pulse: [0, 0], dc: [0, 0], g: SF.newGame(a.u.name, b.u.name, SF.usableWeapon(a.u.wp, a.u.elo), SF.usableWeapon(b.u.wp, b.u.elo)), rematch: [false, false], done: false,
    rated: !friendly && (RATE_SAME_IP || a.ip !== b.ip), map: Math.floor(Math.random() * SF.MAPS.length) };
  rooms.add(r); a.room = b.room = r; a.slot = 0; b.slot = 1; a.st = b.st = 'match'; lobbyDirty = true;
  const pi = info(r);
  send(a, { t: 'start', you: 0, p: pi, rated: r.rated, map: r.map }); send(b, { t: 'start', you: 1, p: pi, rated: r.rated, map: r.map });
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
  const A = r.acct[0], B = r.acct[1];
  const res =[{ t: 'res', w: w, rated: r.rated }, { t: 'res', w: w, rated: r.rated }];
  if (r.rated) {
    const dA = SF.eloDelta(A.elo, B.elo, A.games, w === 0), dB = SF.eloDelta(B.elo, A.elo, B.games, w === 1);
    A.elo += dA; B.elo += dB; A.games++; B.games++;
    if (w === 0) { A.w++; B.l++; } else { B.w++; A.l++; }
    res[0].d = dA; res[0].e = A.elo; res[1].d = dB; res[1].e = B.elo;
    lbDirty = true; lobbyDirty = true;
  }
  const ts = now();                                  // lịch sử 10 trận gần nhất + chuỗi thắng
  [A, B].forEach((u, i) => {
    const won = w === i; u.hist = u.hist || [];
    u.hist.unshift([(i ? A : B).name, won ? 1 : 0, r.rated ? res[i].d : 0, r.rated ? 1 : 0, r.g.f[i].w | 0, r.g.f[1 - i].w | 0, ts]);
    if (u.hist.length > 10) u.hist.length = 10;
    if (r.rated) { if (won) { u.streak = (u.streak | 0) + 1; u.best = Math.max(u.best | 0, u.streak); } else u.streak = 0; }
    const gain = [], nat = r.g.phase === 'matchend';
    if (won) {
      gain.push('first'); u.ww = u.ww || []; const wi = r.g.f[i].w | 0; u.ww[wi] = (u.ww[wi] | 0) + 1;
      const kinds = u.ww.filter((x) => x > 0).length; if (kinds >= 3) gain.push('arm3'); if (kinds >= SF.WEAPONS.length) gain.push('armall');
      if (nat && r.g.f[i].wins >= 2 && r.g.f[1 - i].wins === 0) gain.push('flaw');
      if (nat && r.g.f[i].hp > 0 && r.g.f[i].hp < 10) gain.push('clutch');
    }
    if (r.rated) {
      if (u.w >= 10) gain.push('w10'); if (u.w >= 50) gain.push('w50'); if (u.streak >= 3) gain.push('st3'); if (u.streak >= 5) gain.push('st5');
      for (const k in SF.ACH_ELO) if (u.elo >= SF.ACH_ELO[k]) gain.push(k);
    }
    grantAch(u, gain);
    res[i].h = u.hist; res[i].sk = u.streak | 0; res[i].bk = u.best | 0;
  });
  dirty = true;
  r.p.forEach((p, i) => { if (p.readyState === 1) send(p, res[i]); });
}
// ---------- Cốt truyện ----------
const STORY_DAILY = 100;                              // elo tối đa nhận được từ cốt truyện mỗi ngày
function storyFlags(bm) { const o = {}; for (const k of ['boss', 'rage', 'shield', 'blink', 'ls', 'sr', 'snipe']) if (bm[k]) o[k] = bm[k]; return o; }
function startStory(ws, id, stage) {
  const u = ws.u; if (!u) return;
  leaveStory(ws); leaveQueue(ws); if (ws.room || ws.st === 'match') return;
  if (!(id >= 0 && id < 30 && stage >= 0 && stage < 10)) return;
  const sp = u.sp; if (!(id === 0 || (sp[id - 1] | 0) >= 10) || stage > (sp[id] | 0)) return fmsg(ws, 'Chương hoặc trận này chưa được mở khoá.', 0);
  const foe = SF.storyFoe(id, stage), mw = SF.usableWeapon(u.wp, u.elo), mc = u.color | 0;
  const sr = { ws, u, id, stage, foe, g: SF.newGame(u.name, foe.name, mw, foe.w, null, foe.bm), st: { k: 0, hold: 0, lv: foe.lv }, inp: [0], prev: [0], pulse: [0], done: false, mw };
  ws.sr = sr; ws.st = 'bot'; ws.slot = 0; storySet.add(sr); lobbyDirty = true;
  const p = [{ n: u.name, e: u.elo, c: mc, a: u.av, m: u.mdl, w: mw, mh: 100 },
    { n: foe.name, e: -1, c: foe.c === mc ? (mc + 1) % 8 : foe.c, a: foe.a, m: foe.m, w: foe.w, mh: sr.g.f[1].mh, bm: storyFlags(foe.bm), lk: foe.lk }];
  send(ws, { t: 'start', you: 0, p: p, rated: false, map: id, story: { id, stage, boss: foe.boss, name: foe.name, title: SF.STORIES[id][0] } });
}
function leaveStory(ws) { const sr = ws.sr; if (!sr) return; storySet.delete(sr); ws.sr = null; if (ws.st === 'bot') ws.st = 'lobby'; lobbyDirty = true; }
function finishStory(sr) {
  if (sr.done) return; sr.done = true;
  const u = sr.u, g = sr.g, win = g.winner === 0, id = sr.id, stage = sr.stage, prev = u.elo, ts = now();
  let d = 0, note = '', first = false;
  if (win) {
    first = stage >= (u.sp[id] | 0); if (first) u.sp[id] = stage + 1;
    u.sst = (u.sst | 0) + 1;                      // chuỗi thắng liên tiếp trong cốt truyện
    let raw = SF.storyReward(id, stage, g.f[1].wins === 0, first, u.sst);
    const day = new Date().toISOString().slice(0, 10); if (!u.sd || u.sd.d !== day) u.sd = { d: day, g: 0 };
    if (u.elo >= SF.storyCap(id)) { raw = 0; note = 'cap'; }
    else if (u.sd.g >= STORY_DAILY) { raw = 0; note = 'daily'; }
    else raw = Math.min(raw, STORY_DAILY - u.sd.g);
    d = raw; u.sd.g += d; u.elo += d;
    if (d) { lbDirty = true; lobbyDirty = true; }
  } else u.sst = 0;
  u.hist = u.hist || []; u.hist.unshift([sr.foe.name, win ? 1 : 0, d, 2, sr.mw, sr.foe.w, ts]); if (u.hist.length > 10) u.hist.length = 10;
  const gain = [];
  if (win) { gain.push('first'); if (stage === 9) gain.push('boss1'); }
  const cleared = u.sp.filter((x) => x >= 10).length; if (cleared >= 5) gain.push('story5'); if (cleared >= 30) gain.push('story30');
  for (const k in SF.ACH_ELO) if (u.elo >= SF.ACH_ELO[k]) gain.push(k);
  grantAch(u, gain); dirty = true;
  const ws = sr.ws;
  if (ws.readyState === 1) send(ws, { t: 'res', w: g.winner, rated: false, h: u.hist, sk: u.streak | 0, bk: u.best | 0, sp: u.sp,
    story: { id, stage, win, d, e: u.elo, prev, first, note, cleared: u.sp[id], daily: Math.max(0, STORY_DAILY - (u.sd ? u.sd.g : 0)), cap: SF.storyCap(id) } });
}
function endRoom(r) { rooms.delete(r); r.p.forEach((p) => { if (p.room === r) { p.room = null; if (p.st === 'match') p.st = 'lobby'; } }); lobbyDirty = true; }
function expireDc(r, s) {
  pending.delete(r.acct[s].name.toLowerCase()); r.dc[s] = 0;
  if (!r.done && r.g.phase !== 'matchend') applyElo(r, 1 - s);     // rớt mạng quá hạn = thua
  const o = r.p[1 - s]; endRoom(r);
  if (o && o.readyState === 1 && o.u) send(o, { t: 'left' });
}
function leaveRoom(ws, closing) {
  leaveStory(ws);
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
  while (acc >= 10000 / 60) {
    acc -= 10000 / 60;
    for (const r of rooms) {
      if (r.dc[0] || r.dc[1]) {                      // có người rớt mạng: tạm dừng trận, hết hạn thì xử thua
        const t = now();
        for (let s = 0; s < 2; s++) if (r.dc[s] && t > r.dc[s]) { expireDc(r, s); break; }
        continue;
      }
      const i0 = (r.inp[0] & ~PM) | r.pulse[0], i1 = (r.inp[1] & ~PM) | r.pulse[1];
      r.pulse[0] = r.pulse[1] = 0;
      SF.step(r.g, i0, i1);
      if (r.g.phase === 'matchend' && !r.done) applyElo(r, r.g.winner);
      const s = JSON.stringify(Object.assign({ t: 's' }, SF.snap(r.g)));
      r.p[0].send(s); r.p[1].send(s);
    }
    for (const sr of storySet) {
      const i0 = (sr.inp[0] & ~PM) | sr.pulse[0]; sr.pulse[0] = 0;
      SF.step(sr.g, i0, SF.botInput(sr.g, sr.st));
      if (sr.g.phase === 'matchend' && !sr.done) finishStory(sr);
      if (sr.ws.readyState === 1) sr.ws.send(JSON.stringify(Object.assign({ t: 's' }, SF.snap(sr.g))));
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
      case 'room': {                                   // phòng riêng: hai người nhập cùng mã sẽ vào chung trận giao hữu
        if (ws.st === 'match') return;
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        if (code.length < 3) return;
        joinPriv(ws, code);
        break;
      }
      case 'prof': {                                   // đổi avatar (0–191), model nhân vật (0–20), màu (0–7)
        if (m.wp != null && m.av == null) {              // chỉ đổi vũ khí (0–5)
          const wp = m.wp | 0; if (wp < 0 || wp >= SF.WEAPONS.length) return;
          if (SF.usableWeapon(wp, ws.u.elo) !== wp) return fmsg(ws, 'Vũ khí này chỉ dùng được ở rank Bronze (dưới 500 elo).', 0);
          ws.u.wp = wp; dirty = true; break;
        }
        const av = m.av | 0, md = m.mdl | 0, c = m.c | 0;
        if (av < 0 || av > 191 || md < 0 || md > 20 || c < 0 || c > 7) return;
        ws.u.av = av; ws.u.mdl = md; ws.u.color = c; dirty = true; lbDirty = true; lobbyDirty = true; break;
      }
      case 'fadd': {                                   // gửi lời mời kết bạn bằng UID
        const uid = String(m.uid || '').replace(/\D/g, '').slice(0, 8), me = ws.u, t = uidMap.get(uid);
        if (!t) return fmsg(ws, 'Không tìm thấy UID này.', 0);
        if (t === me) return fmsg(ws, 'Đó là UID của chính bạn.', 0);
        if (me.friends.includes(uid)) return fmsg(ws, 'Hai bạn đã là bạn bè rồi.', 0);
        if (me.reqs.includes(uid)) { befriend(me, t); dirty = true; fmsg(ws, 'Đã trở thành bạn bè với ' + t.name + '!', 1); sendFriends(ws); sendFriends(wsOf(t)); return; }
        if (t.reqs.includes(me.uid)) return fmsg(ws, 'Bạn đã gửi lời mời rồi, hãy đợi ' + t.name + ' chấp nhận.', 0);
        if (t.reqs.length >= 30 || me.friends.length >= 50) return fmsg(ws, 'Danh sách đã đầy.', 0);
        t.reqs.push(me.uid); dirty = true; fmsg(ws, 'Đã gửi lời mời kết bạn tới ' + t.name + '.', 1); sendFriends(wsOf(t)); break;
      }
      case 'fresp': {                                  // chấp nhận / từ chối lời mời
        const uid = String(m.uid || ''), me = ws.u, t = uidMap.get(uid);
        if (!t || !me.reqs.includes(uid)) return;
        if (m.ok) { if (me.friends.length >= 50) return fmsg(ws, 'Danh sách bạn bè đã đầy.', 0); befriend(me, t); fmsg(ws, 'Đã kết bạn với ' + t.name + '.', 1); }
        else me.reqs = me.reqs.filter((x) => x !== uid);
        dirty = true; sendFriends(ws); sendFriends(wsOf(t)); break;
      }
      case 'fdel': {
        const uid = String(m.uid || ''), me = ws.u, t = uidMap.get(uid);
        me.friends = me.friends.filter((x) => x !== uid); if (t) t.friends = t.friends.filter((x) => x !== me.uid);
        dirty = true; sendFriends(ws); if (t) sendFriends(wsOf(t)); break;
      }
      case 'invite': {                                 // mời bạn bè đấu: tạo phòng riêng và gửi lời mời cho bạn
        const t = uidMap.get(String(m.uid || '')), me = ws.u, tn = now();
        if (ws.st === 'match') return;
        if (!t || !me.friends.includes(t.uid)) return fmsg(ws, 'Chỉ mời được bạn bè.', 0);
        if (tn - (ws.lastInv || 0) < 3000) return; ws.lastInv = tn;
        const tw = wsOf(t); if (!tw || tw.st !== 'lobby') return fmsg(ws, t.name + ' đang không rảnh để nhận lời mời.', 0);
        const code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
        joinPriv(ws, code);
        send(tw, { t: 'invite', n: me.name, av: me.av, code: code });
        fmsg(ws, 'Đã mời ' + t.name + '. Đang chờ bạn ấy đồng ý...', 1, { wait: 1 }); break;
      }
      case 'joininv': {
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        if (ws.st === 'match') return;
        const o = priv.get(code); if (!o || o === ws || o.readyState !== 1) return fmsg(ws, 'Lời mời đã hết hạn.', 0);
        joinPriv(ws, code); break;
      }
      case 'story': { startStory(ws, m.id | 0, m.stage | 0); break; }
      case 'in': {
        if (ws.sr) { const k = m.k | 0; if (k < 0 || k > 511) return; const sr = ws.sr; sr.pulse[0] |= k & ~sr.prev[0] & PM; sr.prev[0] = k; sr.inp[0] = k; return; }
        const r = ws.room; if (!r) return;
        const k = m.k | 0; if (k < 0 || k > 511) return;
        r.pulse[ws.slot] |= k & ~r.prev[ws.slot] & PM;      // đánh = xung, không bị mất khi bấm nhanh
        r.prev[ws.slot] = k; r.inp[ws.slot] = k; break;
      }
      case 'again': {
        const r = ws.room; if (!r || r.g.phase !== 'matchend') return;
        r.rematch[ws.slot] = true; const o = r.p[1 - ws.slot]; if (o) send(o, { t: 'again' });
        if (r.rematch[0] && r.rematch[1]) {
          r.g = SF.newGame(r.acct[0].name, r.acct[1].name, SF.usableWeapon(r.acct[0].wp, r.acct[0].elo), SF.usableWeapon(r.acct[1].wp, r.acct[1].elo)); r.inp = [0, 0]; r.prev = [0, 0]; r.rematch = [false, false]; r.done = false;
          const pi = info(r); r.p.forEach((p, i) => send(p, { t: 'start', you: i, p: pi, rated: r.rated, map: r.map }));
        }
        break;
      }
      case 'leave': leaveQueue(ws); leaveRoom(ws); if (ws.st !== 'bot') ws.st = 'lobby'; lobbyDirty = true; break;
      case 'bot': leaveQueue(ws); leaveRoom(ws); ws.st = 'bot'; lobbyDirty = true; break;
      case 'color': {
        const c = m.c | 0; if (c < 0 || c > 7) return; ws.u.color = c; dirty = true; break;
      }
      case 'emote': {                                  // biểu cảm nhanh trong trận (phím 1–6)
        const r = ws.room; if (!r) return; const t = now(); if (t - (ws.lastEmote || 0) < 1200) return;
        const i = m.i | 0; if (i < 0 || i > 5) return; ws.lastEmote = t;
        const o = JSON.stringify({ t: 'emote', i: i, s: ws.slot }); r.p.forEach((p) => { if (p && p.readyState === 1) p.send(o); });
        break;
      }
      case 'chat': {
        const t = now(); if (t - ws.lastChat < 10000) return;
        const text = String(m.m || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120); if (!text) return;
        ws.lastChat = t;
        const o = { t: 'chat', n: ws.u.name, e: ws.u.elo, av: ws.u.av, m: text, ts: t };
        chatLog.push(o); if (chatLog.length > 40) chatLog.shift();
        const s = JSON.stringify(o); for (const w of online.values()) if (w.readyState === 1) w.send(s);
        break;
      }
    }
  });
  ws.on('close', () => dropSession(ws));
  ws.on('error', () => {});
});
setInterval(() => wss.clients.forEach((c) => { c.cnt = 0; }), 10000);
setInterval(() => wss.clients.forEach((c) => { if (!c.alive) { c.terminate(); return; } c.alive = false; c.ping(); }), 20000);

backupPull().finally(() => { indexAccounts(); server.listen(PORT, () => console.log('bloxkid server on :' + PORT, DEV ? '(DEV)' : '')); });
