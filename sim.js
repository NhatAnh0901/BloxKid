// Bloxkid v2 - lõi game dùng chung cho server (Node) và client (trình duyệt).
// Mô phỏng bước cố định 1/60 giây. Server là nơi quyết định kết quả trận online.
(function (root) {
  'use strict';
  var W = 900, GROUND = 380, GRAV = 0.55, SPEED = 4.2, JUMP = -11.5;
  var COUNTDOWN = 150, ROUNDEND = 150, ROUND_TIME = 60 * 60, WINS = 2, MAXROUND = 5;
  // Đòn đấm cơ bản của tay không. stun = 6 nhịp = 0,1 giây
  var PUNCH = { start: 4, active: 3, rec: 10, dmg: 9, reach: 60, kb: 5, stun: 6 };
  var LUNGE = 1.8;                              // khi đánh thường, người chơi lao tới trước một chút
  var BUF = 6;                                   // nhớ phím đánh 6 nhịp (0,1s) để bấm không bị "nuốt"
  // Bit đầu vào: trái, phải, nhảy, đánh, đỡ, lướt, kỹ năng gần (E), hồi máu (R), kỹ năng xa (Q).
  // Các bit P/D/H/HL/Q là xung 1 nhịp.
  var IN = { L: 1, R: 2, U: 4, P: 8, B: 16, D: 32, H: 64, HL: 128, Q: 256 };
  var DASHT = 8, DASHV = 13, HEALT = 45, HEALHP = 14;
  var CD = [150, 360, 900, 300];                // hồi chiêu mặc định (nhịp): lướt / gần / hồi máu / xa

  // ---------- Vũ khí: mỗi vũ khí có đòn thường, 1 kỹ năng đánh gần (E) và 1 kỹ năng đánh xa (Q, bắn đạn) ----------
  // ty = kiểu đạn để client vẽ: 0 sóng khí, 1 kiếm khí, 2 búa, 3 lao, 4 phi tiêu, 5 tên
  function shot(sp, dmg, kb, stun, ty, dy) { return { sp: sp, dmg: dmg, kb: kb, stun: stun, ty: ty, dy: dy || 0 }; }
  var WEAPONS = [
    { name: 'Tay không', ic: '👊', basic: PUNCH,
      melee: { name: 'Đấm mạnh', cd: 360, start: 12, active: 3, rec: 16, dmg: 18, reach: 72, kb: 11, stun: 18, lunge: 3.4 },
      ranged: { name: 'Sóng khí', cd: 300, start: 8, active: 1, rec: 12, shots: [shot(9, 8, 5, 8, 0)] } },
    { name: 'Kiếm', ic: '🗡️', basic: { start: 4, active: 3, rec: 10, dmg: 8, reach: 80, kb: 5, stun: 6 },
      melee: { name: 'Chém mạnh', cd: 300, start: 9, active: 3, rec: 14, dmg: 16, reach: 94, kb: 9, stun: 14, lunge: 2.5 },
      ranged: { name: 'Kiếm khí', cd: 330, start: 8, active: 1, rec: 12, shots: [shot(11, 11, 6, 10, 1)] } },
    { name: 'Búa', ic: '🔨', basic: { start: 7, active: 3, rec: 14, dmg: 13, reach: 68, kb: 8, stun: 8 },
      melee: { name: 'Đập đất', cd: 480, start: 16, active: 4, rec: 20, dmg: 22, reach: 105, kb: 12, stun: 24, lunge: 2 },
      ranged: { name: 'Ném búa', cd: 420, start: 10, active: 1, rec: 18, shots: [shot(6.5, 15, 9, 16, 2)] } },
    { name: 'Giáo', ic: '🔱', basic: { start: 5, active: 3, rec: 9, dmg: 7, reach: 104, kb: 4, stun: 6 },
      melee: { name: 'Đâm xuyên', cd: 270, start: 8, active: 3, rec: 12, dmg: 14, reach: 130, kb: 8, stun: 12, lunge: 4 },
      ranged: { name: 'Phóng lao', cd: 300, start: 8, active: 1, rec: 14, shots: [shot(15, 12, 6, 10, 3)] } },
    { name: 'Dao găm', ic: '🔪', basic: { start: 2, active: 3, rec: 6, dmg: 5, reach: 50, kb: 3, stun: 5 },
      melee: { name: 'Đâm lẹ', cd: 180, start: 4, active: 3, rec: 8, dmg: 10, reach: 58, kb: 5, stun: 8, lunge: 3 },
      ranged: { name: 'Phi tiêu', cd: 150, start: 5, active: 1, rec: 8, shots: [shot(17, 6, 3, 6, 4)] } },
    { name: 'Cung', ic: '🏹', basic: { start: 8, active: 1, rec: 14, dmg: 6, reach: 0, kb: 3, stun: 6, shots: [shot(12.5, 6, 3, 6, 5)] },
      melee: { name: 'Đá hất', cd: 240, start: 5, active: 3, rec: 10, dmg: 7, reach: 54, kb: 13, stun: 12 },
      ranged: { name: 'Mưa tên', cd: 360, start: 10, active: 1, rec: 16, shots: [shot(12, 5, 3, 6, 5, -20), shot(12, 5, 3, 6, 5, 0), shot(12, 5, 3, 6, 5, 20)] } },
    // Súng: vũ khí mạnh nhất, nhưng chỉ dùng được khi elo dưới 500 (rank Bronze)
    { name: 'Súng', ic: '🔫', maxElo: 500, basic: { start: 5, active: 1, rec: 9, dmg: 10, reach: 0, kb: 4, stun: 7, shots: [shot(19, 10, 4, 7, 6)] },
      melee: { name: 'Báng súng', cd: 240, start: 6, active: 3, rec: 10, dmg: 20, reach: 64, kb: 13, stun: 20, lunge: 3 },
      ranged: { name: 'Xả đạn', cd: 360, start: 8, active: 1, rec: 14, shots: [shot(16, 8, 4, 8, 6), shot(18.5, 8, 4, 8, 6), shot(21, 8, 4, 8, 6), shot(23.5, 8, 4, 8, 6)] } }
  ];
  // vũ khí thực sự được dùng: súng bị khoá khi elo đã vượt rank Bronze
  function usableWeapon(w, elo) { w = w | 0; var d = WEAPONS[w]; return d && !(d.maxElo && elo >= d.maxElo) ? w : 0; }

  // ---------- Bản đồ và huy hiệu (dùng chung cho server và client) ----------
  var MAPS = ['🌙 Đêm xanh', '🌇 Hoàng hôn', '🌲 Rừng đêm', '🌋 Núi lửa', '❄️ Tuyết trắng'];
  var ACH = [
    ['first', '🥇', 'Chiến thắng đầu tiên', 'Thắng một trận bất kỳ'], ['w10', '🏆', '10 chiến thắng', 'Thắng 10 trận xếp hạng'],
    ['w50', '👑', '50 chiến thắng', 'Thắng 50 trận xếp hạng'], ['st3', '🔥', 'Chuỗi 3', 'Thắng liên tiếp 3 trận xếp hạng'],
    ['st5', '🌟', 'Chuỗi 5', 'Thắng liên tiếp 5 trận xếp hạng'], ['flaw', '💯', 'Hoàn hảo', 'Thắng 2-0, đối thủ không thắng hiệp nào'],
    ['clutch', '😮‍💨', 'Sát nút', 'Thắng trận khi còn dưới 10 máu'], ['arm3', '⚔️', 'Đa năng', 'Thắng bằng 3 vũ khí khác nhau'],
    ['armall', '🎖️', 'Bậc thầy vũ khí', 'Thắng bằng tất cả vũ khí'], ['social', '🤝', 'Có bạn rồi', 'Kết bạn lần đầu'],
    ['silver', '🥈', 'Lên Silver', 'Đạt 500 elo'], ['gold', '🥇', 'Lên Gold', 'Đạt 775 elo'], ['plat', '⚔️', 'Lên Platinum', 'Đạt 1075 elo'],
    ['dia', '💎', 'Lên Diamond', 'Đạt 1400 elo'], ['champ', '👑', 'Lên Champ', 'Đạt 1800 elo']
  ];
  var ACH_ELO = { silver: 500, gold: 775, plat: 1075, dia: 1400, champ: 1800 };

  function fighter(x, face, name, w) {
    return { x: x, y: GROUND, vx: 0, vy: 0, face: face, hp: 100, act: 0, t: 0, hit: false,
      stun: 0, block: false, buf: 0, wins: 0, name: name || '', cd: [0, 0, 0, 0], dash: 0, dd: 1, w: w | 0 };
  }
  function newGame(n0, n1, w0, w1) {
    return { f: [fighter(250, 1, n0, w0), fighter(650, -1, n1, w1)], tick: 0, phase: 'count', timer: COUNTDOWN,
      round: 1, winner: -1, rw: -2, ev: [], pr: [], pid: 0 };
  }
  function resetRound(g) {
    for (var i = 0; i < 2; i++) {
      var o = g.f[i], wins = o.wins, name = o.name, w = o.w;
      g.f[i] = fighter(i ? 650 : 250, i ? -1 : 1, name, w); g.f[i].wins = wins;
    }
    g.phase = 'count'; g.timer = COUNTDOWN; g.rw = -2; g.ev = []; g.pr = [];
  }
  function grounded(o) { return o.y >= GROUND; }
  // đòn đang dùng: 1 đánh thường, 2 kỹ năng gần, 4 kỹ năng xa (3 là hồi máu)
  function atk(o) { var wp = WEAPONS[o.w] || WEAPONS[0]; return o.act === 2 ? wp.melee : o.act === 4 ? wp.ranged : wp.basic; }

  function spawn(g, i, A) {
    var o = g.f[i];
    for (var k = 0; k < A.shots.length; k++) {
      var s = A.shots[k];
      g.pr.push({ id: ++g.pid, x: o.x + o.face * 26, y: o.y - 58 + s.dy, vx: o.face * s.sp, o: i, dmg: s.dmg, kb: s.kb, stun: s.stun, ty: s.ty, life: 90 });
    }
  }

  var healEv = null;
  function control(g, i, inp, fight) {
    var o = g.f[i], opp = g.f[1 - i], wp = WEAPONS[o.w] || WEAPONS[0], onG = grounded(o);
    if (inp & IN.P) o.buf = BUF; else if (o.buf > 0) o.buf--;
    for (var c = 0; c < 4; c++) if (o.cd[c] > 0) o.cd[c]--;
    if (o.dash > 0) { o.dash--; o.vx = o.dd * DASHV; o.block = false; return; }
    if (o.stun > 0) { o.stun--; o.block = false; o.vx *= 0.86; return; }
    if (o.act) {
      o.t++;
      if (o.act === 3) {                              // đang hồi máu: đứng yên, xong thì cộng máu
        o.vx = 0; o.block = false;
        if (o.t >= HEALT) { o.hp = Math.min(100, o.hp + HEALHP); o.act = 0; o.t = 0; healEv = [2, Math.round(o.x), Math.round(o.y - 60), HEALHP]; }
        return;
      }
      var A = atk(o);
      if (A.shots && o.t === A.start + 1 && !o.hit) { spawn(g, i, A); o.hit = true; }
      if (o.t >= A.start + A.active + A.rec) { o.act = 0; o.t = 0; o.hit = false; }
      if (onG) {
        if (o.act === 1) o.vx = (!A.shots && o.t <= A.start + 1) ? o.face * LUNGE : o.vx * 0.6;
        else if (o.act === 2) o.vx = (A.lunge && o.t >= A.start - 5 && o.t <= A.start) ? o.face * A.lunge : o.vx * 0.6;
        else o.vx = 0;
      }
      o.block = false;
      return;
    }
    o.block = false;
    if (!fight) { o.vx = 0; return; }
    if ((inp & IN.D) && o.cd[0] <= 0) {
      var dd = ((inp & IN.R) ? 1 : 0) - ((inp & IN.L) ? 1 : 0);
      o.dd = dd || o.face; o.dash = DASHT; o.cd[0] = CD[0]; o.vx = o.dd * DASHV; o.buf = 0; if (onG) o.vy = -2.5; return;
    }
    if ((inp & IN.H) && o.cd[1] <= 0 && onG) { o.act = 2; o.t = 0; o.hit = false; o.cd[1] = wp.melee.cd; o.buf = 0; o.vx = 0; return; }
    if ((inp & IN.Q) && o.cd[3] <= 0 && onG) { o.act = 4; o.t = 0; o.hit = false; o.cd[3] = wp.ranged.cd; o.buf = 0; o.vx = 0; return; }
    if ((inp & IN.HL) && o.cd[2] <= 0 && onG && o.hp < 100) { o.act = 3; o.t = 0; o.cd[2] = CD[2]; o.buf = 0; o.vx = 0; return; }
    if (o.buf > 0) { o.act = 1; o.t = 0; o.hit = false; o.buf = 0; if (onG && !wp.basic.shots) o.vx = o.face * LUNGE; return; }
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
    if (!o.act || o.act === 3 || o.act === 4 || o.hit || o.stun > 0) return;
    var A = atk(o);
    if (A.shots) return;
    if (o.t <= A.start || o.t > A.start + A.active) return;
    var dx = (v.x - o.x) * o.face;
    if (dx < -10 || dx > A.reach || Math.abs(v.y - o.y) > 75) return;
    if (v.dash > 0) return;                         // đang lướt: né được đòn
    o.hit = true;
    var blocked = v.block && grounded(v) && v.face === -o.face;
    if (blocked) {
      var chip = Math.max(1, Math.round(A.dmg * 0.12));
      v.hp = Math.max(0, v.hp - chip); v.vx = o.face * (A.dmg > 12 ? 5 : 2); v.stun = A.dmg > 12 ? 8 : 4;
      g.ev.push([1, Math.round(v.x - o.face * 6), Math.round(v.y - 60), chip]);
    } else {
      v.hp = Math.max(0, v.hp - A.dmg);
      v.vx = o.face * A.kb; v.stun = A.stun; v.act = 0; v.t = 0; v.hit = false; v.block = false;
      g.ev.push([0, Math.round(v.x - o.face * 6), Math.round(v.y - 60), A.dmg]);
    }
  }

  function stepProj(g) {
    for (var i = g.pr.length - 1; i >= 0; i--) {
      var p = g.pr[i]; p.x += p.vx; p.life--;
      var v = g.f[1 - p.o], dir = p.vx > 0 ? 1 : -1;
      if (p.life <= 0 || p.x < -30 || p.x > W + 30) { g.pr.splice(i, 1); continue; }
      if (v.dash > 0 || Math.abs(p.x - v.x) > 22 || Math.abs(p.y - (v.y - 50)) > 50) continue;
      var blocked = v.block && grounded(v) && v.face === -dir;
      if (blocked) {
        var chip = Math.max(1, Math.round(p.dmg * 0.12));
        v.hp = Math.max(0, v.hp - chip); v.vx = dir * 2; v.stun = 4;
        g.ev.push([1, Math.round(v.x - dir * 6), Math.round(p.y), chip]);
      } else {
        v.hp = Math.max(0, v.hp - p.dmg);
        v.vx = dir * p.kb; v.stun = p.stun; v.act = 0; v.t = 0; v.hit = false; v.block = false;
        g.ev.push([0, Math.round(v.x - dir * 6), Math.round(p.y), p.dmg]);
      }
      g.pr.splice(i, 1);
    }
  }

  function physics(o) {
    o.vy += GRAV; o.y += o.vy; if (o.y >= GROUND) { o.y = GROUND; o.vy = 0; }
    o.x += o.vx; if (o.x < 30) o.x = 30; if (o.x > W - 30) o.x = W - 30;
  }

  function step(g, in0, in1) {
    g.tick++; g.ev = [];
    var a = g.f[0], b = g.f[1];
    if (g.phase !== 'fight') {
      control(g, 0, 0, false); control(g, 1, 0, false); physics(a); physics(b);
      if (g.phase === 'count') { if (--g.timer <= 0) { g.phase = 'fight'; g.timer = ROUND_TIME; } }
      else if (g.phase === 'roundend') { if (--g.timer <= 0) { if (g.winner >= 0) g.phase = 'matchend'; else resetRound(g); } }
      return;
    }
    healEv = null; control(g, 0, in0 | 0, true); if (healEv) g.ev.push(healEv);
    healEv = null; control(g, 1, in1 | 0, true); if (healEv) g.ev.push(healEv);
    tryHit(g, 0); tryHit(g, 1); stepProj(g);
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
      g.phase = 'roundend'; g.timer = ROUNDEND; g.pr = [];
      if (w >= 0 && g.f[w].wins >= WINS) g.winner = w;
      else if (g.round >= MAXROUND) g.winner = a.wins > b.wins ? 0 : b.wins > a.wins ? 1 : (a.hp >= b.hp ? 0 : 1);
      if (g.winner < 0) g.round++;
    }
  }

  function snap(g) {
    return { k: g.tick, p: g.phase, m: g.timer, r: g.round, w: g.winner, rw: g.rw, e: g.ev,
      pr: g.pr.map(function (p) { return [p.id, Math.round(p.x * 10) / 10, Math.round(p.y), p.vx > 0 ? 1 : -1, p.ty]; }),
      f: g.f.map(function (o) { return [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10, o.face, o.hp, o.act, o.t, o.stun, o.block ? 1 : 0, o.wins, o.cd[0], o.cd[1], o.cd[2], o.dash, o.cd[3]]; }) };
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

  var API = { W: W, GROUND: GROUND, PUNCH: PUNCH, WEAPONS: WEAPONS, usableWeapon: usableWeapon, MAPS: MAPS, ACH: ACH, ACH_ELO: ACH_ELO, HEALT: HEALT, CD: CD, IN: IN, WINS: WINS, START_ELO: 200,
    newGame: newGame, step: step, snap: snap, rankOf: rankOf, eloDelta: eloDelta };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SF = API;
})(typeof self !== 'undefined' ? self : this);
