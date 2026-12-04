Màn hình phụ điều khiển PC — bản đóng gói cho Windows 10 1809+ / 11 (64-bit)
==============================================================================

Chạy ngay, không cần cài Python hay pip: Python nhúng và mọi thư viện nằm trong python\.
Giải nén vào một thư mục bạn có quyền ghi (vd. C:\Tools\ssc) — comtypes cần ghi cache vào đó.

Máy cần có:
  - adb (KHÔNG đóng gói): winget install Google.PlatformTools   (hoặc tải platform-tools, thêm vào PATH)
  - Git Bash — chỉ để chạy tools\android.sh (đẩy giao diện lên điện thoại / mở trang nối PC)
  - Tuỳ chọn: LibreHardwareMonitor đang chạy → hiện nhiệt độ CPU

Chạy server (cmd hoặc PowerShell):
  ssc-server.cmd --adb <SERIAL> --weather "Ho Chi Minh"
  ssc-server.cmd -h                  :: mọi tuỳ chọn

Đẩy giao diện lên điện thoại / mở trang nối PC (Git Bash, cần adb):
  export ANDROID_SERIAL=<SERIAL>
  tools/android.sh deploy            # lần đầu
  tools/android.sh pc                # hằng ngày, sau khi chạy ssc-server.cmd

% hạn mức Claude cho trang AI (một lần, ghi statusLine vào %USERPROFILE%\.claude\settings.json):
  claude-statusline.cmd --install
  (đã cài thì đừng di chuyển thư mục này; nếu có di chuyển thì chạy lại lệnh trên)

Phím gõ vào cửa sổ chạy quyền Administrator không được đếm, trừ khi server cũng chạy quyền Administrator.

Thư mục:
  ssc-server.cmd         lệnh chạy server
  claude-statusline.cmd  cài / gỡ statusline cho Claude Code
  python\                Python nhúng + thư viện (python\Lib\site-packages)
  server\                mã server
  tools\                 android.sh, claude-statusline.py
  index.html, css\, js\, assets\   giao diện (android.sh deploy chép lên điện thoại)
  BUILD.txt              phiên bản mã + Python + thư viện của bản đóng gói này
