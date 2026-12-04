Màn hình phụ điều khiển PC — bản đóng gói cho Linux (x86_64)
================================================================

Mọi thư viện đã nằm sẵn (lib/, server/vendor/). Máy cần: python3 (desktop Linux nào cũng có) và adb.

CÀI ĐẶT (một lần)
  1. sudo apt install adb                      (Fedora: sudo dnf install android-tools)
  2. Điện thoại: Cài đặt → Thông tin điện thoại → bấm "Số hiệu bản tạo" 7 lần;
     Tuỳ chọn nhà phát triển → bật "Gỡ lỗi USB"; cắm dây, bấm "Cho phép" trên điện thoại.

CHẠY (mỗi lần dùng)
  ./ssc-server
  → tự chép giao diện lên điện thoại, mở trang trong Chrome, tự nối lại khi rút / cắm dây. Ctrl+C để dừng.

TUỲ CHỈNH: sửa ssc-server.conf (thời tiết, chọn điện thoại khi có nhiều máy, …). Mọi tuỳ chọn: ./ssc-server -h

TUỲ CHỌN THÊM
  - Số Copilot thời gian thực:  sudo apt install gh && gh auth login   (tài khoản có Copilot)
  - % hạn mức Claude Code:      python3 tools/claude-statusline.py --install   (chạy lại nếu di chuyển thư mục này)
  - Đếm tốc độ gõ phím:         sudo usermod -aG input $USER && sudo reboot
  - Độ sáng màn rời:            sudo apt install ddcutil

SỰ CỐ
  - "no permissions (missing udev rules?)": sudo apt install android-sdk-platform-tools-common, rút ra cắm lại
  - "unauthorized": mở khoá điện thoại, bấm Cho phép ở hộp thoại gỡ lỗi USB
  - nhiều điện thoại: ghi --adb SERIAL vào ssc-server.conf (SERIAL: adb devices)
  - lệnh tay cho điện thoại: ./ssc-phone -h  (vd. ./ssc-phone pc mở lại trang)

Hướng dẫn đầy đủ (Wi-Fi, từng trang, …): https://github.com/ngthtr/Deck-Stream#readme

Thư mục:
  ssc-server, ssc-server.conf   chạy server + tuỳ chọn của nó
  ssc-phone                     lệnh tay cho điện thoại
  lib/, server/                 thư viện + mã server
  tools/                        android.py, claude-statusline.py
  index.html, css/, js/, assets/  giao diện (server tự chép lên điện thoại)
  BUILD.txt                     phiên bản mã + thư viện
