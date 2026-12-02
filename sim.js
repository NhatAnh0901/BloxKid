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
  var IN = { L: 1, R: 2, U: 4, P: 8, B: 16, D: 32, H: 64, HL: 128, Q: 256, BL: 512, SH: 1024 };   // BL (dịch chuyển) và SH (khiên) chỉ boss dùng, người chơi không gửi được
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
  // 30 bản đồ: mỗi cốt truyện một bản đồ riêng (trận đấu thường chọn ngẫu nhiên trong 30 bản đồ này)
  // [tên, màu trời trên, màu trời dưới, màu nền đất, màu đường chân đất, cảnh, hạt bay]
  var MAPS = [
    ['🌫️ Rừng Sương Mù', '#0f2a2e', '#2c6b57', '#0b211c', 'rgba(150,255,190,.35)', 'forest', 'fly'],
    ['🤠 Thị Trấn Bụi', '#f2b66d', '#c8793f', '#6b3d22', 'rgba(255,225,170,.5)', 'desert', 'sand'],
    ['🧊 Hang Đá Lạnh', '#1b2538', '#3a4d6b', '#121826', 'rgba(160,200,255,.4)', 'cave', ''],
    ['🌊 Biển Sóng Dữ', '#2f7fb8', '#9bd8f0', '#1d4f73', 'rgba(255,255,255,.6)', 'ocean', ''],
    ['🏔️ Đỉnh Tuyết', '#6fa8d8', '#dff1ff', '#c6e2f7', 'rgba(255,255,255,.9)', 'snowm', 'snow'],
    ['🌃 Phố Neon', '#1a0b3a', '#6b1fa8', '#10061f', 'rgba(255,79,216,.8)', 'neon', ''],
    ['🏜️ Sa Mạc Vàng', '#ffd27a', '#e08f3a', '#9c5b25', 'rgba(255,240,190,.6)', 'desert', 'sand'],
    ['🏛️ Đền Cổ', '#3b3350', '#8a7aa8', '#2a2438', 'rgba(230,210,255,.4)', 'temple', ''],
    ['🌋 Núi Lửa', '#3a0f14', '#a8321b', '#2a0a0c', 'rgba(255,150,60,.8)', 'volcano', 'ember'],
    ['🏰 Lâu Đài Ma', '#1c1230', '#4b2a6b', '#120a20', 'rgba(200,160,255,.4)', 'castle', 'ash'],
    ['☁️ Đảo Mây', '#7ec8ff', '#e8f6ff', '#9bd0e8', 'rgba(255,255,255,.9)', 'clouds', ''],
    ['🎍 Rừng Tre', '#9ad99a', '#3f8f5a', '#245c3a', 'rgba(220,255,200,.5)', 'bamboo', 'leaf'],
    ['🐸 Đầm Lầy Độc', '#2d3f1f', '#6b8f2a', '#1c2a12', 'rgba(190,255,120,.4)', 'swamp', 'bubble'],
    ['⚰️ Nghĩa Địa', '#14141f', '#3a3a5a', '#0e0e18', 'rgba(170,170,220,.35)', 'grave', 'ash'],
    ['🚀 Trạm Vũ Trụ', '#05061a', '#1a1a4a', '#0a0a24', 'rgba(120,200,255,.5)', 'space', 'fly'],
    ['⛏️ Mỏ Vàng', '#2a1c0f', '#6b4a1f', '#1c1209', 'rgba(255,210,90,.6)', 'cave', 'ember'],
    ['⚓ Cảng Hoàng Hôn', '#ff9a5b', '#ffd89b', '#7a3b2a', 'rgba(255,230,190,.6)', 'ocean', ''],
    ['🌸 Vườn Anh Đào', '#ffb6c8', '#ff8aa8', '#8a3a55', 'rgba(255,230,240,.6)', 'sunset', 'petal'],
    ['🕰️ Tháp Đồng Hồ', '#2a2a5a', '#d67a7a', '#1a1a38', 'rgba(255,200,200,.5)', 'city', ''],
    ['🧊 Băng Giá Vĩnh Cửu', '#0f2a4a', '#2a7aa8', '#a8d8f0', 'rgba(220,250,255,.8)', 'snowm', 'snow'],
    ['🏞️ Hẻm Núi Đỏ', '#d9603b', '#f2a65a', '#7a2f1a', 'rgba(255,200,150,.6)', 'desert', 'sand'],
    ['🌧️ Thành Phố Mưa', '#1a2233', '#3a4a66', '#0f1522', 'rgba(150,190,255,.45)', 'city', 'rain'],
    ['🕯️ Hầm Ngục', '#1a0f0f', '#4a2020', '#0f0808', 'rgba(255,120,80,.5)', 'cave', 'ember'],
    ['🌌 Biển Sao', '#0a1a4a', '#1a5a8a', '#0a2a4a', 'rgba(150,230,255,.5)', 'stars', 'fly'],
    ['🏭 Nhà Máy Hơi', '#3a3a3a', '#8a6a4a', '#222222', 'rgba(255,190,120,.5)', 'city', 'ash'],
    ['🍃 Thung Lũng Gió', '#8ad8ff', '#d8f0a8', '#4a8a3a', 'rgba(230,255,200,.6)', 'hills', 'leaf'],
    ['⚔️ Chiến Trường Cổ', '#2a1a1a', '#8a4a2a', '#1a0f0f', 'rgba(255,160,100,.5)', 'ruins', 'ember'],
    ['🔥 Địa Ngục', '#1a0000', '#8a0a0a', '#100000', 'rgba(255,80,40,.9)', 'volcano', 'ember'],
    ['👼 Thiên Giới', '#ffe9a8', '#fff6d8', '#e8c86a', 'rgba(255,255,255,.9)', 'clouds', 'fly'],
    ['👑 Ngai Vàng Cuối Cùng', '#2a1a05', '#c8902a', '#1a1005', 'rgba(255,220,120,.9)', 'castle', 'ember']
  ].map(function (a) { return { n: a[0], c: [a[1], a[2], a[3], a[4]], sc: a[5], pt: a[6] }; });

  // ---------- Cốt truyện: 30 chương, mỗi chương 10 trận (9 kẻ địch + 1 boss), mỗi chương một bản đồ ----------
  // [tên chương, địa danh, tên boss, giới thiệu, vũ khí boss, kỹ năng boss]
  var STORIES = [
    ['Sói Rừng Sương', 'Rừng Sương', 'Sói Bạc', 'Sương mù nuốt chửng lối về. Kẻ cầm đầu bầy sói đang chờ bạn.', 0, { rage: 1.35 }],
    ['Tay Súng Vô Danh', 'Thị Trấn Bụi', 'Tay Súng Mù', 'Thị trấn miền tây không có luật. Chỉ có tiếng súng.', 6, { snipe: 1 }],
    ['Con Nhện Hang Đá', 'Hang Đá', 'Nhện Đá', 'Trong hang lạnh có thứ gì đó đang dệt tơ.', 3, { shield: 780, sr: 0.7 }],
    ['Thuyền Trưởng Rỉ Sét', 'Cảng Sóng', 'Thuyền Trưởng Rỉ', 'Con tàu ma cặp bến. Thuyền trưởng đòi nợ.', 1, { rage: 1.4 }],
    ['Người Tuyết Khổng Lồ', 'Đỉnh Tuyết', 'Yeti', 'Bão tuyết che mắt, tiếng gầm vang khắp núi.', 2, { sr: 0.4, hpm: 0.3 }],
    ['Đại Ca Neon', 'Phố Neon', 'Đại Ca Neon', 'Dưới ánh đèn neon, mọi nợ nần đều phải trả.', 4, { blink: 540 }],
    ['Lời Nguyền Pharaoh', 'Sa Mạc', 'Pharaoh', 'Kim tự tháp mở cửa sau ba nghìn năm.', 3, { shield: 720, ls: 0.2 }],
    ['Tượng Thần Thức Tỉnh', 'Đền Cổ', 'Tượng Thần', 'Những pho tượng đá bắt đầu cử động.', 2, { sr: 0.35, hpm: 0.4 }],
    ['Cơn Thịnh Nộ Của Rồng', 'Núi Lửa', 'Rồng Lửa', 'Núi lửa thức giấc. Rồng lửa muốn bạn rời khỏi tổ.', 1, { rage: 1.45, dmgm: 1.1 }],
    ['Hiệp Sĩ Đen', 'Lâu Đài Ma', 'Hiệp Sĩ Đen', 'Lâu đài bỏ hoang vẫn còn một hiệp sĩ canh cổng.', 1, { shield: 660, sr: 0.6 }],
    ['Phượng Hoàng Trên Mây', 'Đảo Mây', 'Phượng Hoàng', 'Trên đảo mây, mưa tên đến từ mọi phía.', 5, { snipe: 1, rage: 1.25 }],
    ['Ninja Bóng Đêm', 'Rừng Tre', 'Ninja Bóng', 'Trong rừng tre, bạn không bao giờ thấy kẻ đang đứng sau lưng.', 4, { blink: 420 }],
    ['Cóc Khổng Lồ', 'Đầm Lầy', 'Cóc Khổng Lồ', 'Đầm lầy độc nuôi lớn thứ không nên lớn.', 2, { ls: 0.35, hpm: 0.2 }],
    ['Bá Tước Ma Cà Rồng', 'Nghĩa Địa', 'Ma Cà Rồng', 'Trăng tròn, mộ mở. Bá tước thèm máu.', 4, { ls: 0.4, blink: 600 }],
    ['Robot Thống Trị', 'Trạm Vũ Trụ', 'Robot Chúa', 'Hệ thống phòng thủ của trạm đã nổi loạn.', 6, { snipe: 1, shield: 700 }],
    ['Thợ Mỏ Điên', 'Mỏ Vàng', 'Thợ Mỏ Điên', 'Vàng ở sâu dưới kia, nhưng ông ta không chia cho ai.', 2, { sr: 0.4, hpm: 0.3, dmgm: 1.1 }],
    ['Cướp Biển Râu Đỏ', 'Cảng Hoàng Hôn', 'Râu Đỏ', 'Hoàng hôn đỏ như râu của hắn.', 1, { rage: 1.5, ls: 0.15 }],
    ['Samurai Hoa Anh Đào', 'Vườn Anh Đào', 'Samurai Hoa', 'Cánh hoa rơi chậm, nhưng lưỡi kiếm thì không.', 1, { blink: 480, rage: 1.3 }],
    ['Chúa Tể Thời Gian', 'Tháp Đồng Hồ', 'Chúa Tể Thời Gian', 'Kim đồng hồ ngừng quay, kẻ chủ tháp muốn bạn ở lại mãi.', 4, { blink: 400, shield: 700 }],
    ['Nữ Hoàng Băng', 'Băng Giá', 'Nữ Hoàng Băng', 'Mọi thứ đều đóng băng, trừ ý chí của bà ta.', 3, { shield: 600, sr: 0.5, ls: 0.15 }],
    ['Đại Bàng Hẻm Núi', 'Hẻm Núi Đỏ', 'Đại Bàng Đá', 'Hẻm núi đỏ lửa, kẻ săn mồi nhìn từ trên cao.', 5, { snipe: 1, rage: 1.3 }],
    ['Sát Thủ Dưới Mưa', 'Thành Phố Mưa', 'Sát Thủ Mưa', 'Mưa xóa dấu chân, và cả nhân chứng.', 4, { blink: 380, rage: 1.3 }],
    ['Quỷ Hầm Ngục', 'Hầm Ngục', 'Quỷ Hầm Ngục', 'Dưới hầm sâu, ngọn đuốc cuối cùng sắp tắt.', 2, { ls: 0.4, hpm: 0.3 }],
    ['Cá Voi Giữa Sao', 'Biển Sao', 'Cá Voi Sao', 'Bơi giữa các vì sao, cá voi khổng lồ lặng lẽ theo sau.', 2, { sr: 0.35, hpm: 0.5 }],
    ['Cỗ Máy Chiến Tranh', 'Nhà Máy Hơi', 'Cỗ Máy Chiến', 'Ống khói không bao giờ tắt, cỗ máy không bao giờ ngủ.', 2, { sr: 0.4, hpm: 0.4, rage: 1.35 }],
    ['Phong Thần', 'Thung Lũng Gió', 'Phong Thần', 'Gió đổi hướng. Thần gió chọn bạn làm đối thủ.', 5, { snipe: 1, blink: 460 }],
    ['Tướng Quân Bất Tử', 'Chiến Trường Cổ', 'Tướng Quân Ma', 'Trận chiến nghìn năm trước vẫn chưa kết thúc.', 3, { rage: 1.4, ls: 0.3 }],
    ['Quỷ Vương Địa Ngục', 'Địa Ngục', 'Quỷ Vương', 'Cổng địa ngục mở. Quỷ vương ngồi chờ trên ngai lửa.', 2, { rage: 1.5, shield: 640 }],
    ['Thiên Sứ Sa Ngã', 'Thiên Giới', 'Thiên Sứ Sa Ngã', 'Trên thiên giới, kẻ gác cổng đã đổi phe.', 5, { shield: 600, blink: 440, snipe: 1 }],
    ['Vua Của Các Vua', 'Ngai Vàng', 'Vua Của Vua', 'Chương cuối. Mọi kỹ năng, mọi đối thủ trước đó, đều dẫn về ngai vàng.', 3, { rage: 1.5, shield: 540, blink: 420, ls: 0.25, hpm: 0.4, dmgm: 1.1 }]
  ];

  // ---------- Mô hình nhân vật cốt truyện ----------
  // look = { c màu thân, h mũ/đầu (1–24), b đồ sau lưng (1–9), bc màu đồ sau lưng, e màu mắt, s kích cỡ, t kiểu thân 0–2, g màu hào quang }
  // đầu: 1 sừng, 2 tai sói, 3 mũ giáp, 4 mũ trùm, 5 khăn pharaoh, 6 mũ viking, 7 mũ cướp biển, 8 mũ samurai, 9 vòng hoa, 10 tai mèo, 11 tóc nhọn,
  // 12 mũ phù thủy, 13 mũ chóp, 14 mũ cao bồi, 15 vương miện băng, 16 tóc lửa, 17 vòng lá, 18 mũ thợ mỏ, 19 vòng sáng, 20 ăng-ten robot, 21 mặt nạ sọ,
  // 22 mặt nạ ninja, 23 mũ trụ gai, 24 vương miện vàng
  // lưng: 1 áo choàng, 2 cánh thiên thần, 3 cánh dơi, 4 cánh lửa, 5 ba lô, 6 gai lưng, 7 đuôi, 8 jetpack, 9 khăn quàng bay
  var BOSS_LOOK = [
    ['#c9d3e6', 2, 7, '#8fa0c0', '#ff4444', 1.18, 1, '#9ab8ff'], ['#e8c38a', 14, 9, '#c62828', null, 1.1, 1, null],
    ['#7a8aa8', 23, 6, '#4a5a78', '#ff66ff', 1.25, 2, '#8a6bff'], ['#b5651d', 7, 1, '#5a1a1a', null, 1.15, 1, null],
    ['#f2f8ff', 11, 6, '#cfe3ff', '#66ccff', 1.45, 2, null], ['#ff4fd8', 13, 1, '#00e5ff', '#00e5ff', 1.12, 1, '#ff4fd8'],
    ['#e8c25a', 5, 1, '#1f5fbf', '#00d0ff', 1.15, 1, '#ffd23f'], ['#aab0b8', 3, 6, '#78808c', '#ffe28a', 1.4, 2, null],
    ['#ff5a2a', 1, 4, '#ff9a2a', '#ffe066', 1.35, 2, '#ff7a2a'], ['#2b2f3a', 3, 1, '#6a1b9a', '#ff2d2d', 1.2, 2, null],
    ['#ffb347', 16, 4, '#ffd23f', null, 1.2, 1, '#ffd23f'], ['#1b1b2b', 22, 9, '#e53935', '#ff3b3b', 1.06, 0, '#6a3bff'],
    ['#6aa84f', 17, 6, '#3d7a2a', '#ffee58', 1.4, 2, null], ['#e8e0f0', 4, 3, '#4a0a2a', '#ff2d55', 1.2, 1, '#a1003a'],
    ['#9fb4c8', 20, 8, '#5a6a7a', '#00ff99', 1.3, 2, '#00e5ff'], ['#c9a45a', 18, 5, '#7a5a2a', '#ffd23f', 1.3, 2, null],
    ['#d0452d', 7, 1, '#222222', null, 1.2, 1, null], ['#ff8fb1', 8, 9, '#ffc2d6', null, 1.15, 1, '#ffc2d6'],
    ['#d9b84a', 12, 2, '#ffe9a8', '#99bbff', 1.25, 1, '#ffd23f'], ['#9be7ff', 15, 1, '#e8fbff', '#ffffff', 1.2, 1, '#7fe0ff'],
    ['#a1887f', 11, 2, '#6d4c41', '#ffd23f', 1.25, 1, null], ['#37474f', 4, 1, '#263238', '#ff1744', 1.1, 0, null],
    ['#8d2a2a', 1, 7, '#5a1a1a', '#ffea00', 1.35, 2, '#ff3d00'], ['#3b6fd1', 19, 7, '#7fb0ff', '#ffffff', 1.5, 2, '#7fb0ff'],
    ['#757575', 20, 8, '#455a64', '#ff5252', 1.45, 2, '#ffab40'], ['#b2f5ea', 17, 2, '#ffffff', '#ffffff', 1.2, 0, '#b2f5ea'],
    ['#4e342e', 8, 1, '#b71c1c', '#ff6e40', 1.3, 2, '#ff6e40'], ['#b71c1c', 1, 3, '#4a0a0a', '#ffee58', 1.5, 2, '#ff1744'],
    ['#eceff1', 19, 2, '#37474f', '#ff5252', 1.3, 1, '#ffffff'], ['#ffd23f', 24, 1, '#7b1fa2', '#ffffff', 1.6, 2, '#ffd23f']
  ];
  // kẻ địch thường của mỗi chương: [màu, mũ, đồ sau lưng, màu đồ sau lưng]
  var FOE_LOOK = [
    ['#7aa57a', 2, 7, '#5d7f5d'], ['#d6a56b', 14, 9, '#c62828'], ['#8fa6c8', 18, 6, '#5a6a88'], ['#4fa3d1', 7, 1, '#1b3a5a'],
    ['#e3f1ff', 11, 9, '#6fa8d8'], ['#e05cff', 13, 1, '#00e5ff'], ['#e0b860', 5, 1, '#1f5fbf'], ['#b8a8d8', 3, 6, '#7a6a98'],
    ['#ff7a45', 1, 4, '#ffb04a'], ['#6a5a8a', 3, 1, '#3a1f5a'], ['#bfe6ff', 19, 2, '#ffffff'], ['#5fb878', 22, 9, '#2e7d32'],
    ['#8bbf4a', 17, 6, '#4a7a2a'], ['#b0b0d8', 4, 3, '#3a3a5a'], ['#8ab4ff', 20, 8, '#5a6a8a'], ['#b8934a', 18, 5, '#7a5a2a'],
    ['#e8845a', 7, 1, '#3a1f1f'], ['#ffa6c0', 9, 9, '#ffc2d6'], ['#d6a8a8', 12, 1, '#2a2a5a'], ['#8fe0ff', 15, 1, '#e8fbff'],
    ['#e8825a', 14, 9, '#7a2f1a'], ['#6f8fb0', 4, 1, '#263238'], ['#b05a5a', 1, 7, '#6a2a2a'], ['#5a8fe0', 19, 7, '#7fb0ff'],
    ['#9a8a7a', 20, 8, '#5a4a3a'], ['#9ad8c8', 17, 2, '#ffffff'], ['#8a5a4a', 8, 1, '#8a1a1a'], ['#e0442a', 1, 3, '#5a1a1a'],
    ['#fff0b8', 19, 2, '#ffffff'], ['#f2c75a', 24, 1, '#7b1fa2']
  ];
  function tint(hex, f) {                           // làm sáng / tối một màu #rrggbb
    var n = parseInt(hex.slice(1), 16), r = Math.min(255, Math.round((n >> 16) * f)), g = Math.min(255, Math.round(((n >> 8) & 255) * f)), b = Math.min(255, Math.round((n & 255) * f));
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  function foeLook(id, stage) {
    if (stage >= 9) { var B = BOSS_LOOK[id]; return { c: B[0], h: B[1], b: B[2], bc: B[3], e: B[4], s: B[5], t: B[6], g: B[7] }; }
    var F = FOE_LOOK[id], alt = (F[1] + stage * 5 + id) % 24 + 1;
    return { c: tint(F[0], 0.82 + (stage % 4) * 0.09), h: stage < 2 ? 0 : (stage === 3 || stage === 6 || stage === 8) ? alt : F[1], b: stage >= 5 ? F[2] : 0, bc: F[3],
      e: stage >= 7 ? '#ffd23f' : null, s: 0.96 + stage * 0.012, t: stage % 3, g: null };
  }
  var RANKS = ['Lính gác', 'Du kích', 'Xạ thủ', 'Kiếm sĩ', 'Hộ vệ', 'Săn mồi', 'Đao phủ', 'Chỉ huy', 'Cận vệ'];
  // đối thủ ở chương id, trận stage (0–8 kẻ địch thường, 9 boss)
  function storyFoe(id, stage) {
    var S0 = STORIES[id], boss = stage >= 9, diff = id * 10 + stage, bm, w, name, lv;
    if (boss) {
      var f = S0[5]; bm = { boss: 1, hpm: 1.6 + id * 0.03 + (f.hpm || 0), dmgm: (f.dmgm || 1) + id * 0.008 };
      for (var k in f) if (k !== 'hpm' && k !== 'dmgm') bm[k] = f[k];
      w = S0[4]; name = S0[2]; lv = id < 10 ? 1 : 2;
    } else {
      bm = { hpm: 1 + diff / 299 * 0.5, dmgm: 1 + diff / 299 * 0.2 };
      w = (id * 3 + stage * 5 + 1) % 6; name = RANKS[stage] + ' ' + S0[1]; lv = diff < 90 ? 0 : diff < 200 ? 1 : 2;
    }
    return { lk: foeLook(id, stage), name: name, w: w, bm: bm, lv: lv, boss: boss, a: ((id * 7 + stage * 3) % 24) * 8 + (stage % 8), m: boss ? 11 : (id + stage * 2) % 21, c: (id + stage) % 8 };
  }
  // phần thưởng elo khi thắng một trận cốt truyện (tối đa mỗi ngày và theo trần elo của chương do server áp dụng)
  function storyReward(id, stage, flawless, first) {
    var base = 2 + Math.floor(id / 5), raw = base * (1 + stage * 0.08) * (stage >= 9 ? 2 : 1) * (flawless ? 1.25 : 1);
    raw = Math.round(raw); return first ? raw : Math.max(1, Math.round(raw * 0.25));
  }
  function storyCap(id) { return 300 + id * 65; }
  // mô tả kỹ năng boss cho giao diện
  function bossSkills(bm) {
    var a = [];
    if (bm.rage) a.push('😡 Cuồng nộ: dưới nửa máu đánh mạnh hơn ' + Math.round((bm.rage - 1) * 100) + '%');
    if (bm.shield) a.push('🛡️ Khiên bất tử 1,3 giây');
    if (bm.blink) a.push('🌀 Dịch chuyển ra sau lưng bạn');
    if (bm.ls) a.push('🩸 Hút ' + Math.round(bm.ls * 100) + '% sát thương thành máu');
    if (bm.sr && bm.sr < 1) a.push('🪨 Chống choáng');
    if (bm.snipe) a.push('🎯 Bắn xa liên tục');
    a.push('❤️ Máu x' + bm.hpm.toFixed(1));
    return a;
  }
  var ACH = [
    ['first', '🥇', 'Chiến thắng đầu tiên', 'Thắng một trận bất kỳ'], ['w10', '🏆', '10 chiến thắng', 'Thắng 10 trận xếp hạng'],
    ['w50', '👑', '50 chiến thắng', 'Thắng 50 trận xếp hạng'], ['st3', '🔥', 'Chuỗi 3', 'Thắng liên tiếp 3 trận xếp hạng'],
    ['st5', '🌟', 'Chuỗi 5', 'Thắng liên tiếp 5 trận xếp hạng'], ['flaw', '💯', 'Hoàn hảo', 'Thắng 2-0, đối thủ không thắng hiệp nào'],
    ['clutch', '😮‍💨', 'Sát nút', 'Thắng trận khi còn dưới 10 máu'], ['arm3', '⚔️', 'Đa năng', 'Thắng bằng 3 vũ khí khác nhau'],
    ['armall', '🎖️', 'Bậc thầy vũ khí', 'Thắng bằng tất cả vũ khí'], ['social', '🤝', 'Có bạn rồi', 'Kết bạn lần đầu'],
    ['boss1', '👹', 'Diệt boss đầu tiên', 'Hạ một boss cốt truyện'], ['story5', '📖', 'Người kể chuyện', 'Hoàn thành 5 chương cốt truyện'], ['story30', '🌠', 'Huyền thoại cốt truyện', 'Hoàn thành cả 30 chương'],
    ['silver', '🥈', 'Lên Silver', 'Đạt 500 elo'], ['gold', '🥇', 'Lên Gold', 'Đạt 775 elo'], ['plat', '⚔️', 'Lên Platinum', 'Đạt 1075 elo'],
    ['dia', '💎', 'Lên Diamond', 'Đạt 1400 elo'], ['champ', '👑', 'Lên Champ', 'Đạt 1800 elo']
  ];
  var ACH_ELO = { silver: 500, gold: 775, plat: 1075, dia: 1400, champ: 1800 };

  // bm = chỉ số boss / kẻ địch: hpm (nhân máu), dmgm (nhân sát thương), rage (nhân sát thương khi dưới nửa máu),
  // ls (hút máu), sr (nhân thời gian choáng, nhỏ hơn 1 = chống choáng), shield / blink (hồi chiêu khiên và dịch chuyển, nhịp)
  function fighter(x, face, name, w, bm) {
    var mh = Math.round(100 * ((bm && bm.hpm) || 1));
    return { x: x, y: GROUND, vx: 0, vy: 0, face: face, hp: mh, mh: mh, bm: bm || null, act: 0, t: 0, hit: false,
      stun: 0, block: false, buf: 0, wins: 0, name: name || '', cd: [0, 0, 0, 0, 0, 0], dash: 0, dd: 1, inv: 0, w: w | 0 };
  }
  function newGame(n0, n1, w0, w1, b0, b1) {
    return { f: [fighter(250, 1, n0, w0, b0), fighter(650, -1, n1, w1, b1)], tick: 0, phase: 'count', timer: COUNTDOWN,
      round: 1, winner: -1, rw: -2, ev: [], pr: [], pid: 0 };
  }
  function resetRound(g) {
    for (var i = 0; i < 2; i++) {
      var o = g.f[i], wins = o.wins, name = o.name, w = o.w, bm = o.bm;
      g.f[i] = fighter(i ? 650 : 250, i ? -1 : 1, name, w, bm); g.f[i].wins = wins;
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
      g.pr.push({ id: ++g.pid, x: o.x + o.face * 26, y: o.y - 58 + s.dy, vx: o.face * s.sp, o: i, dmg: dmgOf(o, s.dmg), kb: s.kb, stun: s.stun, ty: s.ty, life: 90 });
    }
  }

  // sát thương thực tế của người đánh (boss có nhân sát thương, cuồng nộ khi dưới nửa máu)
  function dmgOf(att, dmg) {
    var b = att.bm; if (!b) return dmg;
    var m = b.dmgm || 1; if (b.rage && att.hp < att.mh * 0.5) m *= b.rage;
    return Math.round(dmg * m);
  }
  function stunOf(v, st) { return v.bm && v.bm.sr ? Math.max(2, Math.round(st * v.bm.sr)) : st; }
  function steal(att, dealt) { if (att.bm && att.bm.ls) att.hp = Math.min(att.mh, att.hp + Math.round(dealt * att.bm.ls)); }
  var healEv = null;
  function control(g, i, inp, fight) {
    var o = g.f[i], opp = g.f[1 - i], wp = WEAPONS[o.w] || WEAPONS[0], onG = grounded(o);
    if (inp & IN.P) o.buf = BUF; else if (o.buf > 0) o.buf--;
    for (var c = 0; c < 6; c++) if (o.cd[c] > 0) o.cd[c]--;
    if (o.inv > 0) o.inv--;
    if (o.dash > 0) { o.dash--; o.vx = o.dd * DASHV; o.block = false; return; }
    if (o.stun > 0) { o.stun--; o.block = false; o.vx *= 0.86; return; }
    if (o.act) {
      o.t++;
      if (o.act === 3) {                              // đang hồi máu: đứng yên, xong thì cộng máu
        o.vx = 0; o.block = false;
        if (o.t >= HEALT) { o.hp = Math.min(o.mh, o.hp + HEALHP); o.act = 0; o.t = 0; healEv = [2, Math.round(o.x), Math.round(o.y - 60), HEALHP]; }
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
    if ((inp & IN.BL) && o.bm && o.bm.blink && o.cd[4] <= 0) {      // boss: dịch chuyển ra sau lưng đối thủ
      var sd = o.x < opp.x ? 1 : -1; o.x = Math.max(40, Math.min(W - 40, opp.x + sd * 56)); o.face = -sd; o.cd[4] = o.bm.blink; o.vx = 0; return;
    }
    if ((inp & IN.SH) && o.bm && o.bm.shield && o.cd[5] <= 0) { o.inv = 80; o.cd[5] = o.bm.shield; o.vx = 0; return; }   // boss: khiên bất tử 1,3 giây
    if ((inp & IN.HL) && o.cd[2] <= 0 && onG && o.hp < o.mh) { o.act = 3; o.t = 0; o.cd[2] = CD[2]; o.buf = 0; o.vx = 0; return; }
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
    if (v.dash > 0 || v.inv > 0) return;            // đang lướt hoặc có khiên: không bị trúng
    o.hit = true;
    var blocked = v.block && grounded(v) && v.face === -o.face;
    if (blocked) {
      var chip = Math.max(1, Math.round(dmgOf(o, A.dmg) * 0.12));
      v.hp = Math.max(0, v.hp - chip); v.vx = o.face * (A.dmg > 12 ? 5 : 2); v.stun = A.dmg > 12 ? 8 : 4;
      g.ev.push([1, Math.round(v.x - o.face * 6), Math.round(v.y - 60), chip]);
    } else {
      var dm = dmgOf(o, A.dmg);
      v.hp = Math.max(0, v.hp - dm); steal(o, dm);
      v.vx = o.face * A.kb; v.stun = stunOf(v, A.stun); v.act = 0; v.t = 0; v.hit = false; v.block = false;
      g.ev.push([0, Math.round(v.x - o.face * 6), Math.round(v.y - 60), dm]);
    }
  }

  function stepProj(g) {
    for (var i = g.pr.length - 1; i >= 0; i--) {
      var p = g.pr[i]; p.x += p.vx; p.life--;
      var v = g.f[1 - p.o], dir = p.vx > 0 ? 1 : -1;
      if (p.life <= 0 || p.x < -30 || p.x > W + 30) { g.pr.splice(i, 1); continue; }
      if (v.dash > 0 || v.inv > 0 || Math.abs(p.x - v.x) > 22 || Math.abs(p.y - (v.y - 50)) > 50) continue;
      var blocked = v.block && grounded(v) && v.face === -dir;
      if (blocked) {
        var chip = Math.max(1, Math.round(p.dmg * 0.12));
        v.hp = Math.max(0, v.hp - chip); v.vx = dir * 2; v.stun = 4;
        g.ev.push([1, Math.round(v.x - dir * 6), Math.round(p.y), chip]);
      } else {
        v.hp = Math.max(0, v.hp - p.dmg); steal(g.f[p.o], p.dmg);
        v.vx = dir * p.kb; v.stun = stunOf(v, p.stun); v.act = 0; v.t = 0; v.hit = false; v.block = false;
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
    if (!over && g.timer <= 0) { over = true; var ra = a.hp / a.mh, rb = b.hp / b.mh; w = ra > rb ? 0 : rb > ra ? 1 : -1; }
    if (over) {
      g.rw = w; if (w >= 0) g.f[w].wins++;
      g.phase = 'roundend'; g.timer = ROUNDEND; g.pr = [];
      if (w >= 0 && g.f[w].wins >= WINS) g.winner = w;
      else if (g.round >= MAXROUND) g.winner = a.wins > b.wins ? 0 : b.wins > a.wins ? 1 : (a.hp / a.mh >= b.hp / b.mh ? 0 : 1);
      if (g.winner < 0) g.round++;
    }
  }

  function snap(g) {
    return { k: g.tick, p: g.phase, m: g.timer, r: g.round, w: g.winner, rw: g.rw, e: g.ev,
      pr: g.pr.map(function (p) { return [p.id, Math.round(p.x * 10) / 10, Math.round(p.y), p.vx > 0 ? 1 : -1, p.ty]; }),
      f: g.f.map(function (o) { return [Math.round(o.x * 10) / 10, Math.round(o.y * 10) / 10, o.face, o.hp, o.act, o.t, o.stun, o.block ? 1 : 0, o.wins, o.cd[0], o.cd[1], o.cd[2], o.dash, o.cd[3], o.inv]; }) };
  }


  // ---------- AI của máy (dùng chung: chế độ đấu với máy ở client và cốt truyện chạy trên server) ----------
  // st = { k, hold, lv }; lv 0 dễ, 1 thường, 2 khó, 3 bù nhìn đứng yên. Boss (có o.bm) dùng kỹ năng nhiều hơn.
  function botInput(g, st) {
    var o = g.f[1], p = g.f[0], bm = o.bm;
    if (g.phase !== 'fight' || st.lv === 3) { st.k = 0; st.hold = 0; return 0; }
    if (st.hold > 0) { st.hold--; return st.k; }
    var dx = p.x - o.x, d = Math.abs(dx), tw = dx > 0 ? IN.R : IN.L, aw = dx > 0 ? IN.L : IN.R, r = Math.random();
    if (o.stun > 0 || o.act) { st.k = 0; st.hold = 1; return 0; }
    var lv = st.lv, bl = [.12, .4, .6][lv], ap = [.3, .55, .72][lv], hs = [10, 4, 2][lv], kx = bm && bm.boss ? 1.8 : 1;
    if (bm && bm.boss) {                            // boss
      if (bm.blink && d > 200 && o.cd[4] <= 0 && r < .03) { st.k = 0; st.hold = 16; return IN.BL; }
      if (bm.shield && o.cd[5] <= 0 && ((p.act && d < 130) || o.hp < o.mh * .4) && r < .3) { st.k = 0; st.hold = 10; return IN.SH; }
    }
    if (lv > 0) {                                   // kỹ năng của máy (mức Dễ không dùng)
      if (o.hp < o.mh * .55 && d > 170 && o.cd[2] <= 0) { st.k = 0; st.hold = 50; return IN.HL; }
      if (p.act && d < 95 && o.cd[0] <= 0 && r < .3) { st.k = 0; st.hold = 12; return aw | IN.D; }
      var W0 = WEAPONS[o.w];
      if (d < W0.melee.reach - 8 && o.cd[1] <= 0 && r < .06 * lv * kx) { st.k = 0; st.hold = 30; return IN.H; }
      if (d > 120 && d < 560 && o.cd[3] <= 0 && r < (bm && bm.snipe ? .22 : .05) * lv * kx) { st.k = 0; st.hold = 24; return IN.Q; }
    }
    if (p.act && d < 110) { if (r < bl) { st.k = IN.B; st.hold = 10; } else if (r < bl + .25) { st.k = aw; st.hold = 8; } else { st.k = 0; st.hold = hs; } return st.k; }
    var rb = WEAPONS[o.w].basic, near = rb.shots ? 260 : rb.reach - 6;
    if (rb.shots && d < 150) { st.k = aw; st.hold = 8; return st.k; }
    if (d > near) { st.k = tw | (r < .04 ? IN.U : 0); st.hold = hs + (Math.random() * 6 | 0); return st.k; }
    if (r < ap) { st.k = 0; st.hold = [16, 10, 6][lv] + (rb.shots ? 12 : 0); return IN.P; }
    if (r < ap + .15) { st.k = aw; st.hold = 8; return st.k; }
    if (r < ap + .25) { st.k = IN.B; st.hold = 10; return st.k; }
    st.k = 0; st.hold = hs + 1; return 0;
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

  var API = { W: W, GROUND: GROUND, PUNCH: PUNCH, WEAPONS: WEAPONS, usableWeapon: usableWeapon, MAPS: MAPS, STORIES: STORIES, storyFoe: storyFoe, storyReward: storyReward, storyCap: storyCap, bossSkills: bossSkills, botInput: botInput, ACH: ACH, ACH_ELO: ACH_ELO, HEALT: HEALT, CD: CD, IN: IN, WINS: WINS, START_ELO: 200,
    newGame: newGame, step: step, snap: snap, rankOf: rankOf, eloDelta: eloDelta };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SF = API;
})(typeof self !== 'undefined' ? self : this);
