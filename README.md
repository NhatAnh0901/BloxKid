# Bloxkid v2 – hướng dẫn đưa lên mạng

Server (Node) phục vụ luôn trang game, nên chỉ cần deploy **một chỗ**. Dùng Render (miễn phí).

## 1. Đưa code lên GitHub
Tạo repo mới (nên để **Private**), upload 4 file: `server.js`, `sim.js`, `index.html`, `package.json`.
**Không** upload `backup.gs` (file này chứa token bí mật sau khi bạn sửa).

## 2. Tạo server trên Render
1. render.com → New → **Web Service** → chọn repo vừa tạo.
2. Region: **Singapore** (gần Việt Nam nhất, ping thấp nhất). Build Command: `npm install`. Start Command: `npm start`. Plan: Free.
3. Deploy xong sẽ có link dạng `https://ten-app.onrender.com`. Mở link đó là vào được game.

## 3. Kiểm tra IP (quan trọng cho luật "mỗi IP tối đa 2 thiết bị")
Mở `https://ten-app.onrender.com/ip` bằng điện thoại (dùng 4G) và máy tính (dùng wifi). Hai nơi phải hiện **2 IP công khai khác nhau**
và đúng IP của bạn. Nếu hiện cùng một IP lạ (IP của Render), vào Environment trên Render đặt `IP_HEADER` = `x-forwarded-for` rồi thử lại.

## 4. Chống mất dữ liệu (rất nên làm)
Server miễn phí của Render **xoá ổ đĩa** mỗi lần ngủ dậy/deploy lại, nên tài khoản và elo sẽ mất nếu không sao lưu.
1. script.google.com → Dự án mới → dán `backup.gs` → đổi `TOKEN` thành chuỗi bí mật của bạn.
2. Triển khai → Ứng dụng web → Thực thi với tư cách **Tôi**, Ai có quyền truy cập **Bất kỳ ai** → lấy link `/exec`.
3. Render → Environment: `BACKUP_URL` = link `/exec`, `BACKUP_TOKEN` = đúng chuỗi token trên.
Server tự sao lưu mỗi 20 giây khi có thay đổi và tự khôi phục khi khởi động.

## Biến môi trường (tuỳ chọn)
| Tên | Mặc định | Ý nghĩa |
|---|---|---|
| `MAX_PER_IP` | 2 | số thiết bị tối đa cùng lúc trên 1 IP |
| `REG_PER_DAY` | 3 | số tài khoản mới tối đa / IP / ngày |
| `RATE_SAME_IP` | 0 | đặt 1 để trận giữa 2 người cùng IP vẫn tính elo (mặc định không tính, chống tự cày elo) |
| `DEV` | 0 | đặt 1 khi thử trên máy: tắt luật IP/thiết bị |
| `ORIGINS` | trống | danh sách domain được phép kết nối, ngăn cách bằng dấu phẩy |

## Chạy thử trên máy
```
npm install
DEV=1 node server.js     # mở http://localhost:8080
```

## Cập nhật bản mới lên GitHub
Vào repo → **Add file → Upload files**, kéo 3 file `index.html`, `sim.js`, `server.js` vào (trùng tên sẽ ghi đè) → Commit. Render tự deploy lại sau 1–2 phút.
Nhờ đã bật sao lưu (mục 4) nên tài khoản và elo không mất khi deploy lại.

## Tính năng
- Điều khiển: **A/D** tiến lùi, **chuột trái** đánh (người đánh lao tới một chút), **chuột phải hoặc S** đỡ đòn, **W/Space** nhảy.
- **Vũ khí** (chọn ở sảnh trước khi vào trận, lưu theo tài khoản): 👊 Tay không · 🗡️ Kiếm · 🔨 Búa · 🔱 Giáo · 🔪 Dao găm · 🏹 Cung · 🔫 Súng (mạnh nhất, nhưng **chỉ dùng được khi elo dưới 500, tức rank Bronze**; lên Silver là bị khoá và tự quay về tay không). Mỗi vũ khí có đòn đánh thường riêng (tầm, tốc độ, sát thương khác nhau), **E** = kỹ năng đánh gần riêng, **Q** = kỹ năng đánh xa riêng (bắn đạn bay, nhảy lên là né được, giữ chuột phải/S để đỡ).
- **Biểu cảm nhanh**: phím **1–6** (hoặc nút bên phải màn hình) hiện bong bóng chat trên đầu: GG, Haha, Hừ, Dễ, Cháy, Chào. Đối thủ thấy ngay.
- **Combo**: đánh trúng liên tiếp trong 1,3 giây thì hiện "COMBO xN".
- **Lịch sử đấu**: tab "📜 Lịch sử đấu" ở giữa sảnh lưu 10 trận gần nhất (thắng/thua, đối thủ, vũ khí hai bên, elo ±), kèm chuỗi thắng, kỷ lục chuỗi, tỉ lệ thắng. Lưu cùng tài khoản.
- **15 huy hiệu** (tab "🏅 Huy hiệu"): chiến thắng đầu tiên, 10/50 thắng, chuỗi 3/5, thắng 2-0, thắng sát nút, thắng bằng 3 hoặc tất cả vũ khí, kết bạn, lên Silver/Gold/Platinum/Diamond/Champ. Có thông báo khi mở khoá.
- **Chế độ tập luyện**: chọn "Tập luyện (bù nhìn)" ở ô chọn máy để thử vũ khí và kỹ năng. Bù nhìn không đánh trả, máu và hồi chiêu tự hồi.
- **Cốt truyện** (nút "📖 Cốt truyện" ở sảnh): 30 chương, mỗi chương có 1 bản đồ riêng và 10 trận (9 kẻ địch mạnh dần + trận 10 là **boss**). Phải hạ boss mới mở chương kế. Boss có máu nhiều, sát thương cao và kỹ năng riêng tuỳ chương: cuồng nộ khi dưới nửa máu, khiên bất tử, dịch chuyển ra sau lưng, hút máu, chống choáng, bắn xa liên tục (chương cuối có gần đủ hết).
  - Trận cốt truyện chạy hoàn toàn trên server nên không gian lận elo được. **Thắng được cộng elo** tuỳ kết quả: chương càng cao và trận càng muộn thì thưởng càng nhiều, boss thưởng gấp đôi, thắng 2-0 thưởng thêm 25%. Đánh lại trận đã qua chỉ nhận 25%. **Thua không bị trừ elo.**
  - Giới hạn để không phá bảng xếp hạng: mỗi chương có trần elo (chương 1 là 300, tăng 65 mỗi chương, chương 30 là 2185), elo vượt trần thì thắng không cộng thêm; tối đa 100 elo từ cốt truyện mỗi ngày.
- **Mô hình nhân vật cốt truyện**: cả 300 nhân vật đều có ngoại hình riêng (không trùng nhau): màu thân, mũ/đầu (24 kiểu: sừng, tai sói, mũ giáp, mũ phù thủy, vương miện...), đồ sau lưng (9 kiểu: áo choàng, cánh thiên thần/dơi/lửa, đuôi, jetpack, khăn bay...), mắt phát sáng, kích cỡ, hào quang. 30 boss có mô hình riêng, to hơn và có hào quang. Danh sách trận có ảnh đứng của từng nhân vật.
- **30 bản đồ**: mỗi chương một bản đồ, trận đấu thường chọn ngẫu nhiên trong 30 bản đồ (server chọn, hai người thấy giống nhau).
- **Kỹ năng chung** (có hồi chiêu, ô hồi chiêu hiện góc dưới màn hình): **Shift** (hoặc K) lướt né, đang lướt thì không bị trúng đòn, hồi 2,5s · **R** (hoặc H) đứng yên 0,75s để hồi 14 máu, bị đánh trúng thì hỏng, hồi 15s. Trên điện thoại có 3 nút ⚡ 💥 💚. Trúng đòn thì choáng 0,1 giây.
- Tài khoản, elo + rank theo bảng, bảng xếp hạng top 50, danh sách online / đang ghép trận, chat chung.
- **UID**: mỗi người chơi có một UID 8 số (xem ở Hồ sơ, bấm "Sao chép"). Tài khoản cũ tự được cấp UID khi server khởi động bản mới.
- **Kết bạn**: tab "Bạn bè" → nhập UID → đối phương nhận lời mời và đồng ý/từ chối (nếu hai người cùng gửi cho nhau thì tự thành bạn). Bấm "Mời" để rủ bạn đang online vào trận giao hữu (không tính elo). Bấm vào tên ai đó ở danh sách để xem hồ sơ nhỏ và kết bạn.
- **Hồ sơ**: nút "🎨 Tùy chỉnh" đổi avatar (24 biểu tượng × 8 màu nền), màu người que, kiểu thân (mảnh/chuẩn/dày) và phụ kiện (băng đô, mũ, vương miện, kính râm, khăn ninja, tóc nhọn), có xem trước. Đối thủ thấy đúng nhân vật của bạn trong trận.
- Đấu với máy có 3 mức: Dễ / Thường / Khó (không tính elo).
- **Phòng riêng**: hai người nhập cùng một mã (3–8 ký tự) để đấu với nhau, là trận giao hữu không tính elo.
- **Kết nối lại giữa trận**: rớt mạng thì trận tạm dừng 15 giây chờ người đó quay lại, quá hạn thì bị xử thua.
- Âm thanh tạo bằng WebAudio (nút 🔊 để tắt/bật), báo "LÊN HẠNG / Xuống hạng" khi kết thúc trận.

## Công thức elo
- Kỳ vọng thắng `E = 1 / (1 + 10^((elo_đối_thủ − elo_mình)/400))`, thay đổi `Δ = K × (kết_quả − E)`.
- `K` = 40 trong 10 trận đầu, 32 khi dưới 1200 elo, 24 khi dưới 2000, 16 từ 2000 trở lên.
- Thắng luôn được ít nhất +8. Thua luôn mất ít nhất 6; dưới 500 elo chỉ mất 75% để người mới đỡ nản. Elo không xuống dưới 0.
- Thoát giữa trận = thua. Đấu với máy hoặc trận cùng IP không tính elo.
- Elo khởi đầu 200 nằm ở **Bronze II** (vì bảng rank của bạn ghi Bronze I là dưới 200).
- BY: NG TRUNG NHAT ANH.
- DO NOT OBFUSCATE!!!
