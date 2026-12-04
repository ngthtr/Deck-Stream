Màn hình phụ điều khiển PC — bản đóng gói cho Windows 10 1809+ / 11 (64-bit)
==============================================================================

Python và mọi thư viện đã nằm sẵn trong python\ — KHÔNG cần cài Python. Chỉ cần cài adb.
Giải nén vào một thư mục bạn có quyền ghi (vd. C:\Tools\ssc).

CÀI ĐẶT (một lần)
  1. Mở PowerShell:  winget install Google.PlatformTools     rồi đóng cửa sổ đó.
  2. Điện thoại: Cài đặt → Thông tin điện thoại → bấm "Số hiệu bản tạo" 7 lần;
     Tuỳ chọn nhà phát triển → bật "Gỡ lỗi USB"; cắm dây, bấm "Cho phép" trên điện thoại.

CHẠY (mỗi lần dùng)
  Nháy đúp ssc-server.cmd
  → tự chép giao diện lên điện thoại, mở trang trong Chrome, tự nối lại khi rút / cắm dây.
  Giữ cửa sổ mở trong lúc dùng; Ctrl+C hoặc đóng cửa sổ để dừng.

TUỲ CHỈNH: sửa ssc-server.conf bằng Notepad (thời tiết, chọn điện thoại khi có nhiều máy, …).
  Mọi tuỳ chọn: ssc-server.cmd -h

TUỲ CHỌN THÊM
  - Số Copilot thời gian thực:  winget install GitHub.cli  rồi  gh auth login   (tài khoản có Copilot)
  - % hạn mức Claude Code:      claude-statusline.cmd --install   (chạy lại nếu di chuyển thư mục này)
  - Nhiệt độ CPU:               chạy LibreHardwareMonitor

SỰ CỐ
  - "Windows protected your PC": More info → Run anyway
    (hoặc trước khi giải nén: chuột phải file .zip → Properties → Unblock)
  - "'adb' is not recognized": cài adb (bước 1), rồi mở lại ssc-server.cmd
  - "unauthorized": mở khoá điện thoại, bấm Cho phép ở hộp thoại gỡ lỗi USB
  - nhiều điện thoại: ghi --adb SERIAL vào ssc-server.conf (SERIAL: adb devices)
  - lệnh tay cho điện thoại: ssc-phone.cmd -h  (vd. ssc-phone.cmd pc mở lại trang)
  - phím gõ vào cửa sổ chạy quyền Administrator không được đếm (trừ khi server cũng chạy quyền Administrator)

Hướng dẫn đầy đủ (Wi-Fi, từng trang, …): https://github.com/ngthtr/Deck-Stream#readme

Thư mục:
  ssc-server.cmd, ssc-server.conf   chạy server + tuỳ chọn của nó
  ssc-phone.cmd                     lệnh tay cho điện thoại
  claude-statusline.cmd             cài / gỡ statusline cho Claude Code
  python\                           Python nhúng + thư viện
  server\, tools\                   mã server, android.py, claude-statusline.py
  index.html, css\, js\, assets\     giao diện (server tự chép lên điện thoại)
  BUILD.txt                         phiên bản mã + Python + thư viện
