// Bloxkid v2 - lõi game dùng chung cho server (Node) và client (trình duyệt).
// Mô phỏng bước cố định 1/60 giây. Server là nơi quyết định kết quả trận online.
(function (root) {
  'use strict';
  var W = 900, GROUND = 380, GRAV = 0.55, SPEED = 4.2, JUMP = -11.5;
  var COUNTDOWN = 150, ROUNDEND = 150, ROUND_TIME = 60 * 60, WINS = 2, MAXROUND = 5;
  // Một đòn đấm duy nhất. stun = 6 nhịp = 0,1 giây
  var PUNCH = { start: 4, active: 3, rec: 10, dmg: 9, reach: 60, kb: 5, stun: 6 };
  var LUNGE = 1.8;                              // khi đấm, người chơi lao tới trước một chút
  var BUF = 6;                                   // nhớ phím đánh 6 nhịp (0,1s) để bấm không bị "nuốt"
  // Bit đầu vào: trái, phải, nhảy, đánh (xung 1 nhịp), đỡ
  var IN = { L: 1, R: 2, U: 4, P: 8, B: 16, D: 32, H: 64, HL: 128 };
  // Kỹ năng: D = lướt (né đòn), H = đấm mạnh, HL = hồi máu. Các bit D/H/HL là xung 1 nhịp như đánh thường.
  var HEAVY = { start: 12, active: 3, rec: 16, dmg: 18, reach: 72, kb: 11, stun: 18 };
  var DASHT = 8, DASHV = 13, HEALT = 45, HEALHP = 14;
  var CD = [150, 360, 900];                       // hồi chiêu (nhịp): lướt 2,5s / đấm mạnh 6s / hồi máu 15s

  function fighter(x, face, name) {
    return { x: x, y: GROUND, vx: 0, vy: 0, face: face, hp: 100, act: 0, t: 0, hit: false,
      stun: 0, block: false, buf: 0, wins: 0, name: name || '', cd: [0, 0, 0], dash: 0, dd: 1 };
  }
  function newGame(n0, n1) {
    return { f: [fighter(250, 1, n0), fighter(650, -1, n1)], tick: 0, phase: 'count', timer: COUNTDOWN,
      round: 1, winner: -1, rw: -2, ev: [] };
  }
  function resetRound(g) {
    for (var i = 0; i < 2; i++) {
      var o = g.f[i], wins = o.wins, name = o.name;
      g.f[i] = fighter(i ? 650 : 250, i ? -1 : 1, name); g.f[i].wins = wins;
    }
    g.phase = 'count'; g.timer = COUNTDOWN; g.rw = -2; g.ev = [];
  }
  function grounded(o) { return o.y >= GROUND; }

  var healEv = null;
  function atk(o) { return o.act === 2 ? HEAVY : PUNCH; }
  function control(o, opp, inp, fight) {
    var onG = grounded(o);
    if (inp & IN.P) o.buf = BUF; else if (o.buf > 0) o.buf--;
    for (var c = 0; c < 3; c++) if (o.cd[c] > 0) o.cd[c]--;
    if (o.dash > 0) { o.dash--; o.vx = o.dd * DASHV; o.block = false; return; }
    if (o.stun > 0) { o.stun--; o.block = false; o.vx *= 0.86; return; }
    if (o.act) {
      o.t++;
      var A = atk(o);
      if (o.act === 3) {                              // đang hồi máu: đứng yên, xong thì cộng máu
        o.vx = 0; o.block = false;
        if (o.t >= HEALT) { o.hp = Math.min(100, o.hp + HEALHP); o.act = 0; o.t = 0; healEv = [2, Math.round(o.x), Math.round(o.y - 60), HEALHP]; }
        return;
      }
      if (o.t >= A.start + A.active + A.rec) { o.act = 0; o.t = 0; o.hit = false; }
      if (onG) o.vx = o.act === 2 ? (o.t >= 7 && o.t <= A.start ? o.face * 3.4 : o.vx * 0.6) : (o.t <= PUNCH.start + 1 ? o.face * LUNGE : o.vx * 0.6);
      o.block = false;
      return;
    }
    o.block = false;
    if (!fight) { o.vx = 0; return; }
    if ((inp & IN.D) && o.cd[0] <= 0) {
      var dd = ((inp & IN.R) ? 1 : 0) - ((inp & IN.L) ? 1 : 0);
      o.dd = dd || o.face; o.dash = DASHT; o.cd[0] = CD[0]; o.vx = o.dd * DASHV; o.buf = 0; if (onG) o.vy = -2.5; return;
    }
    if ((inp & IN.H) && o.cd[1] <= 0 && onG) { o.act = 2; o.t = 0; o.hit = false; o.cd[1] = CD[1]; o.buf = 0; o.vx = 0; return; }
    if ((inp & IN.HL) && o.cd[2] <= 0 && onG && o.hp < 100) { o.act = 3; o.t = 0; o.cd[2] = CD[2]; o.buf = 0; o.vx = 0; return; }
    if (o.buf > 0) { o.act = 1; o.t = 0; o.hit = false; o.buf = 0; if (onG) o.vx = o.face * LUNGE; return; }
    if (onG && (inp & IN.B)) { o.block = true; o.vx = 0; }
    else {
      var d = ((inp & IN.R) ? 1 : 0) - ((inp & IN.L) ? 1 : 0);
      o.vx = d * SPEED;
      if (onG && (inp & IN.U)) o.vy = JUMP;
    }
    if (onG) o.face = opp.x >= o.x ? 1 : -1;
  }

  function tryHit(g, i) {
    var o = g.f[i], v = g.f[1 - i];
    if (!o.act || o.act === 3 || o.hit || o.stun > 0) return;
    var A = atk(o);
    if (o.t <= A.start || o.t > A.start + A.active) return;
    var dx = (v.x - o.x) * o.face;
    if (dx < -10 || dx > A.reach || Math.abs(v.y - o.y) > 75) return;
    if (v.dash > 0) return;                         // đang lướt: né được đòn
    o.hit = true;
    var blocked = v.block && grounded(v) && v.face === -o.face;
    if (blocked) {
      var heavy = o.act === 2;
      v.hp = Math.max(0, v.hp - (heavy ? 4 : 1)); v.vx = o.face * (heavy ? 5 : 2); v.stun = heavy ? 8 : 4;
    } else {
      v.hp = Math.max(0, v.hp - A.dmg);
      v.vx = o.face * A.kb; v.stun = A.stun; v.act = 0; v.t = 0; v.hit = false; v.block = false;
    }
    g.ev.push([blocked ? 1 : 0, Math.round(v.x - o.face * 6), Math.round(v.y - 60), blocked ? (o.act === 2 ? 4 : 1) : A.dmg]);
  }

  function physics(o) {
    o.vy += GRAV; o.y += o.vy; if (o.y >= GROUND) { o.y = GROUND; o.vy = 0; }
    o.x += o.vx; if (o.x < 30) o.x = 30; if (o.x > W - 30) o.x = W - 30;
  }

  function step(g, in0, in1) {
    g.tick++; g.ev = [];
    var a = g.f[0], b = g.f[1];
    if (g.phase !== 'fight') {
      control(a, b, 0, false); control(b, a, 0, false); physics(a); physics(b);
      if (g.phase === 'count') { if (--g.timer <= 0) { g.phase = 'fight'; g.timer = ROUND_TIME; } }
      else if (g.phase === 'roundend') { if (--g.timer <= 0) { if (g.winner >= 0) g.phase = 'matchend'; else resetRound(g); } }
      return;
    }
    healEv = null; control(a, b, in0 | 0, true); if (healEv) g.ev.push(healEv);
    healEv = null; control(b, a, in1 | 0, true); if (healEv) g.ev.push(healEv);
    tryHit(g, 0); tryHit(g, 1);
    physics(a); physics(b);
    if (Math.abs(a.y - b.y) < 60) {                // không cho đứng chồng lên nhau
      var dx = b.x - a.x, min = 34;
      if (Math.abs(dx) < min) {
        var push = (min - Math.abs(dx)) / 2, s = dx >= 0 ? 1 : -1;
        a.x = Math.max(30, Math.min(W - 30, a.x - s * push)); b.x = Math.max(30, Math.min(W - 30, b.x + s * push));
      }
    }
    g.timer--;
    var w = -1, over = a.hp <= 0 || b.hp <= 0;
    if (a.hp <= 0 && b.hp > 0) w = 1; else if (b.hp <= 0 && a.hp > 0) w = 0;
    if (!over && g.timer <= 0) { over = true; w = a.hp > b.hp ? 0 : b.hp > a.hp ? 1 : -1; }
    if (over) {
      g.rw = w; if (w >= 0) g.f[w].wins++;
      g.phase = 'roundend'; g.timer = ROUNDEND;
      if (w >= 0 && g.f[w].wins >= WINS) g.winner = w;
      else if (g.round >= MAXROUND) g.winner = a.wins > b.wins ? 0 : b.wins > a.wins ? 1 : (a.hp >= b.hp ? 0 : 1);
      if (g.winner < 0) g.round++;
    }
  }

  function snap(g) {
    return { k: g.tick, p: g.phase, m: g.timer, r: g.round, w: g.winner, rw: g.rw, e: g.ev,
      f: g.f.map(function (o) { return [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10, o.face, o.hp, o.act, o.t, o.stun, o.block ? 1 : 0, o.wins, o.cd[0], o.cd[1], o.cd[2], o.dash]; }) };
  }

  // ---------- Rank theo elo (đúng bảng người dùng gửi: "< mốc") ----------
  var TIERS = [
    ['Bronze', 'bronze', '🔔', [200, 300, 400, 500]], ['Silver', 'silver', '🔧', [550, 600, 650, 700]],
    ['Gold', 'gold', '⚜️', [775, 850, 925, 1000]], ['Platinum', 'plat', '⚔️', [1075, 1150, 1225, 1300]],
    ['Diamond', 'dia', '💎', [1400, 1500, 1600, 1700]], ['Champ', 'champ', '👑', [1800, 1900, 2000, 2100]],
    ['Legendary', 'leg', '🥊', [2225, 2350, 2475, 2600]]
  ];
  var ROMAN = ['I', 'II', 'III', 'IV'];
  function rankOf(elo) {
    var lo = 0;
    for (var i = 0; i < TIERS.length; i++) {
      for (var j = 0; j < 4; j++) {
        var hi = TIERS[i][3][j];
        if (elo < hi) return { label: TIERS[i][0] + ' ' + ROMAN[j], cls: TIERS[i][1], ic: TIERS[i][2], lo: lo, hi: hi, top: false };
        lo = hi;
      }
    }
    return { label: 'Legendary Champion', cls: 'lc', ic: '🏆', lo: lo, hi: lo, top: true };
  }

  // ---------- Công thức elo sau mỗi trận ----------
  // K lớn khi mới chơi (10 trận đầu) và ở elo thấp để lên rank nhanh; K nhỏ dần ở elo cao cho ổn định.
  // Thắng luôn được tối thiểu +8; thua luôn mất tối thiểu 6 (dưới 500 elo chỉ mất 75% để người mới đỡ nản).
  function eloDelta(ra, rb, games, won) {
    var K = games < 10 ? 40 : ra < 1200 ? 32 : ra < 2000 ? 24 : 16;
    var E = 1 / (1 + Math.pow(10, (rb - ra) / 400));
    var d = K * ((won ? 1 : 0) - E);
    if (won) d = Math.max(d, 8);
    else { d = Math.min(d, -6); if (ra < 500) d *= 0.75; }
    d = Math.round(d);
    if (ra + d < 0) d = -ra;
    return d;
  }

  var API = { W: W, GROUND: GROUND, PUNCH: PUNCH, HEAVY: HEAVY, HEALT: HEALT, CD: CD, IN: IN, WINS: WINS, START_ELO: 200,
    newGame: newGame, step: step, snap: snap, rankOf: rankOf, eloDelta: eloDelta };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SF = API;
})(typeof self !== 'undefined' ? self : this);
