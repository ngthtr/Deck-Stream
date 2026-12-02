# Màn hình phụ điều khiển PC

## Cài đặt một lần (PC)

```bash
sudo apt install adb python3-psutil python3-dbus   # thường đã có trên Ubuntu
sudo usermod -aG input $USER                        # cho phép đếm tốc độ gõ phím
sudo reboot                                         # đăng xuất/đăng nhập lại là KHÔNG đủ
```

## Kết nối điện thoại

Bật **Tuỳ chọn nhà phát triển → Gỡ lỗi USB** trên điện thoại.

**Dây USB**

```bash
adb devices                 # cắm dây, bấm "Cho phép" trên điện thoại → lấy SERIAL
```

**Wi-Fi** (PC và điện thoại cùng mạng)

```bash
# Cách 1: cắm dây một lần
adb tcpip 5555
adb connect <IP-điện-thoại>:5555      # rút dây được; SERIAL = <IP-điện-thoại>:5555

# Cách 2: Android 11+, không cần dây — điện thoại: Gỡ lỗi không dây → Ghép nối bằng mã
adb pair <IP>:<cổng-ghép-nối>         # nhập mã 6 số
adb connect <IP>:<cổng-kết-nối>       # cổng hiện ở màn hình Gỡ lỗi không dây
```

Điện thoại khởi động lại / đổi mạng thì chạy lại `adb connect`.

## Đẩy giao diện lên điện thoại

```bash
export ANDROID_SERIAL=<SERIAL>
tools/android.sh deploy      # lần đầu hoặc sau khi sửa code
```

## Chạy hằng ngày

```bash
# 1. PC (Ctrl+C để dừng)
python3 server/ssc_server.py --adb <SERIAL> --weather "Ho Chi Minh"

# 2. Điện thoại
tools/android.sh start && tools/android.sh pc
```

Điện thoại báo "This site can't be reached" → chạy lại bước 2.

Tuỳ chọn server (`python3 server/ssc_server.py -h`):

| Tuỳ chọn | |
|---|---|
| `--weather "Ha Noi"` / `--weather-latlon 21.03,105.85` | hiện thời tiết |
| `--allow-power` | cho phép ngủ / khởi động lại / tắt máy |
| `--dry-run` | không khoá / tắt máy thật, chỉ ghi log |
| `--no-keys` | không đọc bàn phím |
| `--ms-client-id ID --ms-tenant TENANT` | bật trang Meetings (xem dưới) |
| `-v` | log chi tiết |

## Lịch họp Microsoft 365 (tuỳ chọn)

1. https://entra.microsoft.com → App registrations → New registration
   (chỉ trong tổ chức, không Redirect URI) → chép **Client ID** và **Tenant ID**.
2. Authentication → **Allow public client flows: Yes**.
3. API permissions → Microsoft Graph → Delegated → **Calendars.Read**.
4. Chạy server thêm `--ms-client-id <CLIENT_ID> --ms-tenant <TENANT_ID>`, rồi nhập mã hiện trên
   trang Meetings tại https://microsoft.com/devicelogin.

Đăng xuất: xoá `~/.config/ssc/ms-token.json`.

## Chạy thử không cần điện thoại / server

```bash
python3 -m http.server 8080
# http://localhost:8080                                     dữ liệu giả lập
# http://localhost:8080/?source=ws&url=ws://127.0.0.1:8765  nối server PC
# thêm &debug=1 để xem lệnh gửi đi
```

Kiểm tra bố cục: `http://localhost:8080/tools/matrix.html?page=0` (đổi `page=1…3`).
Giao thức: `docs/protocol.md`.
