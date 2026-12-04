Màn hình phụ điều khiển PC — bản đóng gói cho Linux (x86_64)
================================================================

Chạy ngay, không cần pip. Thư viện Python bên thứ ba (psutil) nằm trong lib/.

Máy cần có sẵn (Ubuntu / Debian / Fedora desktop thường đã có):
  - python3 (đã thử với 3.12)
  - python3-dbus   → nhạc / video (MPRIS), độ sáng màn rời. Thiếu thì riêng phần đó báo "không hỗ trợ".
  - pactl, parec, loginctl, xdg-open (PulseAudio / PipeWire, systemd) — có sẵn trên desktop.
  - adb (KHÔNG đóng gói): sudo apt install adb

Đếm tốc độ gõ phím (một lần):
  sudo usermod -aG input $USER && sudo reboot

Chạy server:
  ./ssc-server --adb <SERIAL> --weather "Ho Chi Minh"
  ./ssc-server -h                  # mọi tuỳ chọn

Đẩy giao diện lên điện thoại / mở trang nối PC (cần adb):
  export ANDROID_SERIAL=<SERIAL>
  tools/android.sh deploy          # lần đầu
  tools/android.sh pc              # hằng ngày, sau khi chạy ./ssc-server

% hạn mức Claude cho trang AI (một lần, ghi statusLine vào ~/.claude/settings.json):
  python3 tools/claude-statusline.py --install

Thư mục:
  ssc-server        lệnh chạy server
  lib/              thư viện Python đóng gói sẵn
  server/           mã server
  tools/            android.sh (đẩy giao diện lên điện thoại), claude-statusline.py
  index.html, css/, js/, assets/   giao diện (android.sh deploy chép lên điện thoại)
  BUILD.txt         phiên bản mã + thư viện của bản đóng gói này
