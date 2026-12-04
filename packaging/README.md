# Đóng gói server PC (Linux / macOS / Windows)

Tạo một thư mục chạy ngay trên máy khác, **không cần pip**, Windows **không cần cài Python**. adb **không**
đóng gói (cài riêng trên máy đích).

```bash
packaging/build.sh              # cả ba (Linux + macOS + Windows)
packaging/build.sh linux        # chỉ Linux
packaging/build.sh macos        # chỉ macOS (arm64 + x86_64)
packaging/build.sh macos-arm64  # chỉ macOS Apple Silicon
packaging/build.sh macos-x86_64 # chỉ macOS Intel
packaging/build.sh windows      # chỉ Windows
```

Chạy trên Linux / macOS có `python3` + `pip` (bản đóng gói Windows cũng build từ Linux / macOS: pip tải wheel `win_amd64`).
Lần đầu cần mạng (PyPI, python.org); mọi thứ tải về nằm ở `packaging/.cache/` nên lần sau build offline.

| Kết quả (`packaging/dist/`) | Gồm | Cỡ |
|---|---|---|
| `ssc-linux/`, `ssc-linux-x86_64.tar.gz` | `ssc-server` + `lib/` (psutil) — chạy bằng `python3` của máy | ~1.7 MB (0.5 MB nén) |
| `ssc-macos-arm64/`, `ssc-macos-arm64.tar.gz` | `ssc-server` + `lib/` (psutil arm64) — chạy bằng `python3` của máy | ~1.8 MB (0.5 MB nén) |
| `ssc-macos-x86_64/`, `ssc-macos-x86_64.tar.gz` | `ssc-server` + `lib/` (psutil x86_64) — chạy bằng `python3` của máy | ~1.7 MB (0.5 MB nén) |
| `ssc-windows/`, `ssc-windows-amd64.zip` | `ssc-server.cmd` + `python\` (Python nhúng 3.13 + mọi thư viện) | ~59 MB (23 MB nén) |

Mỗi bản có `README.txt` (cách chạy trên máy đích), `BUILD.txt` (commit, Python, phiên bản thư viện), `ssc-server.conf`
(tuỳ chọn khi chạy không kèm tham số — mặc định `--adb`, nên Windows chỉ cần nháy đúp `ssc-server.cmd`) và `ssc-phone`
(lệnh tay cho điện thoại, `tools/android.py`).

Phát hành: build trên cây mã sạch (BUILD.txt ghi commit), rồi
`gh release create vYYYY.MM.DD packaging/dist/ssc-windows-amd64.zip packaging/dist/ssc-linux-x86_64.tar.gz`.
Mã `server/`, `tools/` và giao diện được chép nguyên vẹn (bỏ `server/tests`, `__pycache__`), nên bản đóng gói
chạy đúng như chạy từ mã nguồn.

## Thư viện

- `lock-windows.txt` — mọi gói của `server/requirements-windows.txt` + gói phụ thuộc, **phiên bản cố định**.
  Python nhúng: `PY_WIN` / `PY_WIN_SHA256` trong `build.sh` (SHA-256 lấy từ API python.org, kiểm tra mỗi lần build).
  numpy chiếm phần lớn dung lượng (OpenBLAS ~20 MB) nhưng cần cho sóng âm (`soundcard` bắt buộc numpy).
- `lock-linux.txt` — chỉ psutil (wheel abi3, dùng cho mọi Python 3 ≥ 3.6). Không đóng gói numpy (tuỳ chọn; mỗi
  bản Python một wheel ~16 MB).
- `lock-macos.txt` — chỉ psutil (wheel abi3 cho `arm64` và `x86_64`, dùng cho mọi Python 3 ≥ 3.8). Mọi backend macOS
  dùng trực tiếp framework / lệnh hệ điều hành, không cần thư viện ngoài.
- D-Bus (nhạc MPRIS, độ sáng laptop) dùng `jeepney` — Python thuần, đã nằm sẵn trong mã nguồn (`server/vendor/`,
  xem `server/vendor/README.md`) nên được chép theo `server/`, không cần lock. Không còn cần `python3-dbus`.

Thêm / nâng thư viện: sửa file lock (và `server/requirements-windows.txt` nếu là gói mới), chạy lại `build.sh`.

## Thư mục

```
packaging/
  build.sh               script đóng gói
  lock-linux.txt         thư viện Linux (phiên bản cố định)
  lock-macos.txt         thư viện macOS (phiên bản cố định)
  lock-windows.txt       thư viện Windows (phiên bản cố định)
  launchers/ssc-server.conf   tuỳ chọn mặc định → chép vào mọi bản
  launchers/linux/       ssc-server, ssc-phone, README.txt  → chép vào bản Linux
  launchers/macos/       ssc-server, ssc-phone, README.txt  → chép vào bản macOS
  launchers/windows/     ssc-server.cmd, ssc-phone.cmd, claude-statusline.cmd, README.txt  → chép vào bản Windows
  dist/                  kết quả (không commit)
  .cache/                wheel + Python nhúng đã tải (không commit)
```
