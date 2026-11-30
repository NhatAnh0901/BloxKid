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

## Công thức elo
- Kỳ vọng thắng `E = 1 / (1 + 10^((elo_đối_thủ − elo_mình)/400))`, thay đổi `Δ = K × (kết_quả − E)`.
- `K` = 40 trong 10 trận đầu, 32 khi dưới 1200 elo, 24 khi dưới 2000, 16 từ 2000 trở lên.
- Thắng luôn được ít nhất +8. Thua luôn mất ít nhất 6; dưới 500 elo chỉ mất 75% để người mới đỡ nản. Elo không xuống dưới 0.
- Thoát giữa trận = thua. Đấu với máy hoặc trận cùng IP không tính elo.
- Elo khởi đầu 200 nằm ở **Bronze II** (vì bảng rank của bạn ghi Bronze I là dưới 200).
