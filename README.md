# Màn hình phụ điều khiển PC

## Setup

**1. PC** — chọn một cách:

| | Linux | Windows 10 1809+ / 11 |
|---|---|---|
| Bản đóng gói (không cần pip) | giải nén `ssc-linux-x86_64.tar.gz`<br>`sudo apt install adb` | giải nén `ssc-windows-amd64.zip`<br>`winget install Google.PlatformTools Git.Git` |
| Từ mã nguồn | `sudo apt install adb python3-psutil python3-dbus` | `winget install Python.Python.3.12 Google.PlatformTools Git.Git`<br>`py -m pip install -r server\requirements-windows.txt` |

Bản đóng gói tạo bằng `packaging/build.sh` (xem `packaging/README.md`). Windows: chạy `tools/android.sh` trong **Git Bash**.

Linux, đếm tốc độ gõ (một lần): `sudo usermod -aG input $USER && sudo reboot`

**2. Điện thoại** — bật Gỡ lỗi USB, cắm dây: `adb devices` → lấy SERIAL (Wi-Fi: xem mục dưới).

**3. Đẩy giao diện** — `ANDROID_SERIAL=<SERIAL> tools/android.sh deploy`

**4. Chạy** — xem [Chạy hằng ngày](#chạy-hằng-ngày).

### Ghi chú Windows

Thiếu thư viện nào thì riêng phần đó báo "không hỗ trợ" (bản đóng gói đã có đủ):

| Phần | Cách làm trên Windows | Cần |
|---|---|---|
| Âm lượng, mic, đổi loa ↔ tai nghe | Core Audio | `comtypes pycaw` |
| Nhạc / video | Bảng media của Windows (GSMTC): Spotify, trình duyệt, Media Player… | `winrt-*` |
| Sóng âm | WASAPI loopback | `soundcard numpy` |
| Độ sáng | WMI (màn laptop) / DDC/CI (màn rời) | — |
| Khoá máy, mở trình duyệt, chụp màn hình (Win+PrtSc), toàn màn hình (F11), chuông | API có sẵn | — |
| Tốc độ gõ | Hook bàn phím, chỉ đếm số lần nhấn | — |
| Nhiệt độ CPU | Đọc từ [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) nếu đang chạy | — |

Ảnh bìa bài hát chưa hiện được, vì Windows không cấp URL ảnh. Phím gõ vào cửa sổ chạy quyền
Administrator không được đếm, trừ khi server cũng chạy quyền Administrator.

## Kết nối điện thoại qua Wi-Fi

PC và điện thoại cùng mạng.

```bash
# Cách 1: cắm dây một lần
adb tcpip 5555
adb connect <IP-điện-thoại>:5555      # rút dây được; SERIAL = <IP-điện-thoại>:5555

# Cách 2: Android 11+, không cần dây — điện thoại: Gỡ lỗi không dây → Ghép nối bằng mã
adb pair <IP>:<cổng-ghép-nối>         # nhập mã 6 số
adb connect <IP>:<cổng-kết-nối>       # cổng hiện ở màn hình Gỡ lỗi không dây
```

Điện thoại khởi động lại / đổi mạng thì chạy lại `adb connect`.

## Chạy hằng ngày

**1. Chạy server trên PC** (Ctrl+C để dừng):

| | Linux | Windows (cmd / PowerShell) |
|---|---|---|
| Bản đóng gói | `./ssc-server --adb <SERIAL> --weather "Ho Chi Minh"` | `.\ssc-server.cmd --adb <SERIAL> --weather "Ho Chi Minh"` |
| Từ mã nguồn | `python3 server/ssc_server.py --adb <SERIAL> --weather "Ho Chi Minh"` | `py server\ssc_server.py --adb <SERIAL> --weather "Ho Chi Minh"` |

**2. Mở trang nối PC trên điện thoại** (bật web server trên điện thoại nếu chưa chạy; Windows: chạy trong Git Bash):

```bash
ANDROID_SERIAL=<SERIAL> tools/android.sh pc
```

Sửa code giao diện → `tools/android.sh deploy` lại.

Điện thoại khởi động lại / báo "This site can't be reached" → chạy lại bước 2.

Các lệnh khác của `tools/android.sh`: `start` / `stop` / `status` (web server trên điện thoại),
`open` (mở trang với dữ liệu giả lập), `push` (chỉ chép code), `shot` (chụp màn hình điện thoại).

Tuỳ chọn server (`python3 server/ssc_server.py -h`):

| Tuỳ chọn | |
|---|---|
| `--weather "Ha Noi"` / `--weather-latlon 21.03,105.85` | hiện thời tiết |
| `--dry-run` | không khoá máy / mở app thật, chỉ ghi log |
| `--no-lyrics` | không hiện lời bài hát (mặc định bật: gửi tên bài / nghệ sĩ tới lrclib.net, cache ở `~/.cache/ssc/lyrics`) |
| `--no-android` | tắt trang Thiết bị Android (mặc định bật nếu có `adb` trong PATH) |
| `--no-ai-usage` | tắt trang AI (không đọc log của Claude Code / Copilot CLI) |
| `--allow-origin http://<ip>:8080` | cho trang mở từ địa chỉ khác điều khiển thiết bị Android (mặc định chỉ localhost / cùng IP với server) |
| `--platform linux\|macos\|windows\|generic` | ép backend hệ điều hành (mặc định tự nhận) |
| `-v` | log chi tiết |

## Trang 3 — Mức dùng AI (chỉ xem)

Mức dùng Claude Code và GitHub Copilot CLI trên chính PC chạy server. Server chỉ đọc log mà hai công cụ tự ghi
(`~/.claude/projects`, `~/.copilot/session-state`), không gọi mạng, không đọc token đăng nhập, và chỉ gửi các con số
(không gửi nội dung hội thoại hay đường dẫn). Log chỉ được đọc khi trang này đang hiển thị.

- Claude Code: số lớn là token trong phiên 5 giờ hiện tại, kèm giờ đặt lại. Hai thanh "5 hours" / "Week" là % hạn
  mức thật của gói (như lệnh `/usage`). Bên dưới là hôm nay / 7 ngày / tháng này (token + số request), biểu đồ 14
  ngày, và các model dùng nhiều nhất tháng này.
- Copilot: số lớn là premium request tháng này trên hạn mức của gói, thanh "Month" là %. Cả hai lấy từ bản chụp hạn
  mức mà Copilot CLI ghi vào log sau mỗi request, nên tính cả Copilot trong VS Code / JetBrains (dòng phụ ghi "All
  Copilot clients"). Đầu tháng, khi chưa dùng Copilot CLI lần nào, phần "đã dùng" chỉ đếm Copilot CLI (dòng phụ ghi
  "Copilot CLI only"). Các dòng hôm nay / 7 ngày / tháng và biểu đồ chỉ tính Copilot CLI.

Hạn mức của Claude không có trong log, và Claude Code không có lệnh CLI nào in nó ra. Nó chỉ đưa con số này cho
lệnh statusline. Cài một lần trên PC (ghi `statusLine` vào `~/.claude/settings.json`; không ghi đè nếu bạn đã có
statusline khác):

```bash
python3 tools/claude-statusline.py --install     # gỡ: --uninstall
```

Script in một dòng trạng thái (`Opus 5.5 · 5h 32% · week 18%`) và chỉ chép hai con số % + giờ đặt lại vào
`~/.cache/ssc/claude-limits.json` cho server. Số được cập nhật khi có phiên Claude Code đang chạy, và chỉ có với gói
Claude.ai Pro / Max. Chưa cài thì hai thanh hiện "no data".

## Trang 5 — Thiết bị Android

Điều khiển cùng lúc các máy Android đang nối với PC qua `adb` (USB hoặc Wi-Fi). Tick các máy, rồi chọn lệnh:

- Reboot / Bootloader / Sideload (`adb reboot sideload`, rồi `adb sideload <file.zip>`); Recovery nằm trong More.
  Máy đang ở fastboot thì Reboot / Bootloader dùng `fastboot reboot`, Sideload không chạy được. Luôn hỏi lại trước khi chạy.
- Stay awake: `svc power stayon`.
- Wi-Fi: điền sẵn `Datalogic-RD01` (sửa ở `CONFIG.adb.wifiDefault` trong `js/config.js`). Cần Android 11+.
- Command: `adb shell …`, có lệnh gần đây + lệnh mẫu (`CONFIG.adb.presets`). Kết quả hiện theo từng máy.
- Screenshot: ảnh lưu trên PC ở `~/Pictures/ssc-android/`.
- Screen off / Screen on: bật tắt màn hình. Mọi máy đang chọn đều tắt màn thì nút thành "Screen on"; còn máy nào sáng thì "Screen off".
- More: Wi-Fi bật/tắt, mở URL, `adb root` / `remount`, chuyển USB → adb qua Wi-Fi, ngắt kết nối Wi-Fi adb.
- Nút ⛓ ở đầu danh sách: `adb connect ip:port`.

Chính điện thoại làm màn hình phụ được đánh dấu **This screen**. "Select all" bỏ qua máy này, và nó không
được chọn sẵn từ lần mở trước. Lệnh cần thì `fastboot` cũng phải có trong PATH.

## Chạy thử không cần điện thoại / server

```bash
python3 -m http.server 8080
# http://localhost:8080                                     dữ liệu giả lập
# http://localhost:8080/?source=ws&url=ws://127.0.0.1:8765  nối server PC
# thêm &debug=1 để xem lệnh gửi đi
```

Kiểm tra bố cục: `http://localhost:8080/tools/matrix.html?page=0` (đổi `page=1…4`).
Giao thức: `docs/protocol.md`.

## Cấu trúc server (tách logic điều khiển và hệ điều hành)

```
server/ssc_server.py              tham số dòng lệnh → chọn platform → sscpc.core.app.run()
server/sscpc/core/                logic điều khiển CHUNG, không gọi hệ điều hành
  hub.py                          nhận cmd → dịch vụ → ack; ảnh chụp trạng thái khi điện thoại nối
  audio.py media.py stats.py      kiểm tra lệnh, chọn trình phát, dựng message theo docs/protocol.md
  system.py timer.py viz.py …     khoá máy (--dry-run), hẹn giờ, phân tích phổ, …
  ai_usage.py                     mức dùng AI (đọc log Claude Code / Copilot CLI, chỉ xem)
  android.py                      thiết bị Android qua adb/fastboot (đa nền tảng, không cần backend riêng)
server/sscpc/platform/
  base.py                         interface backend + mặc định "unsupported"
  linux/                          pactl, MPRIS (D-Bus), logind/systemd, evdev, parec, sysfs
  windows/                        Core Audio, GSMTC (WinRT), WMI / DDC/CI, hook bàn phím, WASAPI loopback
  macos/                          khung sẵn: số liệu máy (psutil) chạy được, còn lại "unsupported"
server/tests/                     unittest (chỉ thư viện chuẩn)
```

`load_platform()` tự chọn theo `sys.platform` và chỉ nạp gói của hệ điều hành đó.

Thêm / hoàn thiện một hệ điều hành (vd. macOS): viết lớp con của interface trong
`platform/base.py` (`AudioBackend`, `MediaBackend`, `SystemBackend`, …) trong `platform/macos/`, rồi
ghi đè `make_audio()`, `make_media()`… của `MacPlatform` (xem `platform/windows/` làm mẫu). Không sửa gì trong `core/` — phần nào
chưa làm thì điện thoại nhận `"unsupported"`. Gợi ý API cho từng phần nằm ở đầu `platform/macos/__init__.py`.

Kiểm tra:

```bash
python3 -m unittest discover -s server/tests      # core (backend giả) + backend Linux / Windows + ranh giới core/platform
python3 server/ssc_server.py --platform generic --dry-run   # thử server như trên máy chưa có backend
```
