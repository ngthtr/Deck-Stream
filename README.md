# Màn hình phụ điều khiển PC

Giao diện HTML/CSS/JS thuần (ES modules, không framework, không build, không CDN) cho một
điện thoại Android cũ (Chrome ≥ 80) dùng làm màn hình phụ của PC. Gồm 3 trang vuốt ngang:
**Tổng quan** (linh vật + CPU/RAM/GPU/Mạng/Ổ đĩa/Thời gian bật máy), **Điều khiển** (media, núm âm lượng,
núm độ sáng, Mic, thiết bị âm thanh, khóa máy) và **Đồng hồ & Hẹn giờ / Bấm giờ**.

## Chạy

```bash
python3 -m http.server 8080
# mở http://localhost:8080
```

Mặc định dùng nguồn giả lập (mock). Tham số URL:

| Tham số | Ý nghĩa |
|---|---|
| `?source=mock` (mặc định) | dữ liệu giả lập |
| `?source=ws&url=ws://192.168.1.10:8765` | server thật trên PC (xem `docs/protocol.md`) |
| `?scenario=normal\|idle\|video\|hot\|offline\|timerDone` | kịch bản của mock |
| `?fail=0.3` | mock trả ack lỗi 30% (để thử hoàn tác lạc quan) |
| `?debug=1` | bảng debug góc dưới trái + in mọi command/ack ra console |

Trên điện thoại: mở `http://<IP-máy-tính>:8080`. Wake Lock chỉ chạy ở secure context
(localhost hoặc https); trên http qua LAN thì tính năng này tự bỏ qua. Menu Chrome →
"Thêm vào màn hình chính" để chạy toàn màn hình, khoá ngang (manifest).

### Làm & test trực tiếp trên điện thoại Android (USB, không mở cổng trên máy tính)

Web server chạy **ngay trên điện thoại** (`toybox nc -L` + `tools/android/httpd.sh`, không cần root
hay cài app). Chrome trên máy mở `http://127.0.0.1:8080` của chính nó, đây là secure context nên
Wake Lock hoạt động. Máy tính chỉ dùng adb (USB), không chạy server, không `adb reverse/forward`.

```bash
export ANDROID_SERIAL=U26C00091          # nếu cắm nhiều máy
tools/android.sh deploy "?debug=1"       # đẩy file + bật server trên máy + mở Chrome
# sửa code xong:
tools/android.sh push                    # đẩy lại, rồi bấm tải lại trong Chrome trên máy
tools/android.sh open "?scenario=hot"    # mở/tải lại với tham số khác (dùng lại 1 tab)
tools/android.sh shot man-hinh.png       # chụp màn hình điện thoại
tools/android.sh status | stop           # xem / dừng server trên điện thoại
```

Thư mục trên máy: `/data/local/tmp/ssc`. Server luôn gửi `Cache-Control: no-store` nên đẩy
xong chỉ cần tải lại là thấy bản mới. Xem lệnh/ack: mở với `?debug=1`, bấm nút **DEBUG**,
nhật ký hiện ngay trên màn hình (Chrome bản thường không đưa console ra logcat).

Lưu ý: khi chạy trong tab Chrome (có thanh địa chỉ), một tablet ngang 1006×600 chỉ còn
~424px chiều cao cho nội dung. Ma trận kiểm tra đã có thêm các kích thước này
(1005×424, 1005×600, 960×540, 732×412).

## Server trên PC (Linux)

`server/ssc_server.py` lấy dữ liệu thật của PC và nhận lệnh từ điện thoại (giao thức: `docs/protocol.md`).
Chỉ dùng Python 3 + thư viện có sẵn trên Ubuntu (psutil, dbus-python), không cần `pip install`.
Server không tự chạy khi bật máy, bạn tự khởi động khi cần.

| Phần | Lấy từ |
|---|---|
| CPU, nhiệt độ, xung nhịp, quạt, RAM, ổ đĩa, mạng, uptime | psutil (`coretemp` Package id 0 / `k10temp` Tctl) |
| Ổ đĩa | mọi ổ thật đang mount (psutil, quét lại mỗi 10s); tên = nhãn phân vùng, `/` → "System", còn lại tên thư mục mount. Ô Disk hiện cùng lúc mọi ổ, mỗi ổ một dòng (tên · % · còn trống · thanh); quá 3 ổ thì hiện "+N", chạm ô để xem hết |
| GPU | NVIDIA: `nvidia-smi` mỗi 2 giây; AMD: sysfs `gpu_busy_percent`; không có → "Không có GPU rời" |
| Âm lượng, tắt tiếng, mic, loa ↔ tai nghe | `pactl` (PulseAudio / PipeWire), đẩy thay đổi tức thì qua `pactl subscribe` |
| Nhạc / video | MPRIS qua D-Bus: Spotify, Firefox, Chrome/Edge (YouTube), VLC… Trộn bài / Lặp lại chỉ hiện khi trình phát có thuộc tính `Shuffle` / `LoopStatus`; không có (vd. trình duyệt) → nút tua ±10s |
| Độ sáng | laptop: backlight qua logind; màn rời: DDC/CI qua `ddcutil` (cần `sudo apt install ddcutil`, màn hình bật DDC/CI); không có → "Không hỗ trợ" |
| Sóng âm (ô media) | `parec` thu âm thanh đang phát ra thiết bị mặc định (nguồn monitor), chia 24 dải tần, ~25 khung/giây. Chỉ thu khi trang Điều khiển đang hiện trên điện thoại; đổi tai nghe ↔ loa tự theo. Có numpy thì dùng FFT (~0.7% CPU), không có thì Python thuần (~3% CPU). Không có `parec` → điện thoại dùng sóng giả lập |
| Thời tiết | Open-Meteo (miễn phí, không cần API key), 15 phút/lần, chỉ khi chạy với `--weather "<thành phố>"` hoặc `--weather-latlon LAT,LON` (server không tự dò vị trí). Hiện dưới ngày âm lịch cạnh đồng hồ: icon · nhiệt độ · trời · thấp–cao |
| Lịch họp (trang Meetings) | Microsoft Graph (Outlook / Teams), chỉ quyền **đọc lịch**; 30 phút/lần (`--meetings-interval`). Cần đăng ký app — xem "Lịch họp Microsoft 365" bên dưới |
| Hẹn giờ | chạy trong server; chuông = âm báo hệ thống; dừng nhạc / ngủ / tắt máy |
| Khóa máy / ngủ / khởi động lại / tắt máy | `loginctl lock-session` / `systemctl` |

```bash
# 1. Trên PC (để terminal này chạy; Ctrl+C để dừng — tự gỡ adb reverse)
python3 server/ssc_server.py --adb U26C00091
#    --weather "Ha Noi" : hiện thời tiết thành phố này (hoặc --weather-latlon 21.03,105.85)
#    --dry-run      : chỉ ghi log, KHÔNG khóa máy / tắt máy / mở app thật (để thử giao diện)
#    --allow-power  : cho phép ngủ / khởi động lại / tắt máy (mặc định bị chặn)
#    -v             : log chi tiết

# 2. Điện thoại: đã `tools/android.sh deploy` trước đó, giờ mở chế độ nối PC
tools/android.sh pc            # = ?source=ws&url=ws://127.0.0.1:8765
tools/android.sh pc "?debug=1" # kèm bảng DEBUG xem lệnh/ack
```

Kết nối qua USB: `--adb` chạy `adb reverse tcp:8765 tcp:8765`, nên `ws://127.0.0.1:8765` trên điện thoại
đi thẳng vào server PC. Server chỉ lắng nghe `127.0.0.1`, không lộ ra mạng LAN.

### Lịch họp Microsoft 365 (trang Meetings)

Server đọc lịch Outlook / Teams qua Microsoft Graph với quyền chỉ đọc (`Calendars.Read`), 30 phút một lần,
từ đầu hôm nay tới 7 ngày sau. Điện thoại hiện cuộc họp đang diễn ra / kế tiếp + lịch trình, và **nhắc**
trước 5 phút và lúc bắt đầu (thông báo nổi trên mọi trang + rung; `meetings.remindMin` trong `js/config.js`).
Không có nút tham gia họp, không gửi link họp xuống điện thoại.

Đăng ký app một lần (cần tài khoản công ty; nếu công ty chặn, nhờ IT làm bước 1–4):

1. Mở https://entra.microsoft.com → Applications → **App registrations** → **New registration**.
   Name: `Sub screen` · Supported account types: **Accounts in this organizational directory only** ·
   Redirect URI: để trống → **Register**.
2. Trang Overview: chép **Application (client) ID** và **Directory (tenant) ID**.
3. **Authentication** → Advanced settings → **Allow public client flows: Yes** → Save
   (bắt buộc cho kiểu đăng nhập bằng mã).
4. **API permissions** → Add a permission → Microsoft Graph → Delegated → **Calendars.Read** → Add.
   Nếu công ty yêu cầu, nhờ admin bấm **Grant admin consent**.
5. Chạy server kèm hai ID (tenant ID là bắt buộc với app "chỉ trong công ty"):
   ```bash
   python3 server/ssc_server.py --adb <SERIAL> --ms-client-id <CLIENT_ID> --ms-tenant <TENANT_ID>
   ```
6. Trang Meetings trên điện thoại hiện một mã (cũng in trong log server). Trên PC mở
   https://microsoft.com/devicelogin, nhập mã, đăng nhập và đồng ý quyền đọc lịch. Mã hết hạn sau 15 phút
   → chạm "Get a new code".

Token lưu ở `~/.config/ssc/ms-token.json` (chỉ chủ máy đọc được, quyền 600) và tự làm mới; xoá file này để
đăng xuất. Mock: `?meetings=ok|signin|disabled|error|empty` để xem từng trạng thái.

## Thao tác

- Vuốt ngang (cảm ứng), kéo chuột (có quán tính), phím ← →, hoặc bấm chấm ở đáy để chuyển trang. Trang cuối được nhớ.
- Núm âm lượng / độ sáng: xoay quanh tâm (kéo vòng tròn) để chỉnh, xoay tương đối nên chạm vào không làm nhảy
  giá trị; cung 270° = 0–100%. Nút loa ở dưới núm âm lượng = tắt/bật tiếng. Máy tính: con lăn chuột, phím ↑ ↓.
- Núm hẹn giờ: mặt 60 phút như hẹn giờ nhà bếp; khi chưa chạy, xoay tới số phút muốn đặt.
- Núm xoay, thanh tua dùng `touch-action:none` + pointer capture nên không làm chuyển trang. Với núm âm lượng /
  độ sáng, cả ô là vùng xoay (chạm lệch ra ngoài vòng tròn vẫn là xoay núm, không bị hiểu thành vuốt trang).
- Âm lượng vượt 20% (`volumeConfirmAbove` trong `js/config.js`, `null` = tắt): núm dừng ở 20% và hỏi xác nhận;
  đồng ý thì tăng tiếp được, cho tới khi âm lượng hạ lại ≤ 20% (hoặc 60 giây không tăng). Bật lại tiếng khi âm
  lượng đang trên 20% cũng hỏi. Giảm âm lượng không bao giờ hỏi.
- Trang Điều khiển: cột trái = ô media + 4 nút; cột phải (~40%) = sóng âm, ngay dưới là núm Âm lượng / Độ sáng.
- Sóng âm: cột LED, màu theo độ cao (xám → trắng → vàng → đỏ;
  đổi màu ở `--viz-1…4` trong `css/tokens.css`, ngưỡng ở `viz.tiers` trong `js/config.js`).
  PC gửi dữ liệu thật thì sóng nhảy theo âm thanh; không có (mock, server cũ, không có `parec`) thì
  tự chạy sóng giả lập theo nhịp khi đang phát. Mock: thêm `?viz=1` để giả lập luồng dữ liệu thật từ PC.
- Toàn màn hình: trên màn cảm ứng, lần chạm đầu tiên sau khi tải trang tự vào toàn màn hình
  (trình duyệt bắt buộc phải có thao tác người dùng; tắt bằng `autoFullscreen` trong `js/config.js`).
  Chạm thanh trạng thái để bật/tắt; icon ở góc phải cho biết trạng thái. Trang hiện tại được giữ
  nguyên khi vào/thoát. Chạy từ "Thêm vào màn hình chính" thì luôn toàn màn hình, icon ẩn.
- Vòng hẹn giờ: khi chưa chạy, kéo quanh vòng để chọn 1–60 phút (hoặc chip 15/30/60 phút;
  đang chạy thì chip thành +1/+5/+10 phút).
- Trang Đồng hồ — lịch (chế độ thường, dưới đồng hồ): lịch tháng có ngày âm lịch Việt Nam trong từng ô
  (mùng 1 hiện "1/11"), tô màu ngày nghỉ lễ (`--cal-holiday`) và sinh nhật (`--cal-bday`), hôm nay nền sáng.
  ‹ › đổi tháng, chạm tiêu đề tháng để về tháng hiện tại. Chạm một ngày: xem ngày âm, ngày lễ, sinh nhật
  và thêm sinh nhật (dương hoặc âm lịch) cho ngày đó; nút bánh sinh nhật ở góc lịch cũng thêm được.
  Sinh nhật chỉ lưu trên điện thoại (localStorage), sửa / xoá bằng cách chạm vào ngày đó.
  Ô bên phải lịch đếm ngược tới ngày lễ / sinh nhật gần nhất (chữ lớn) và kế tiếp (dòng nhỏ); chạm để xem 8 sự kiện tới.
  Ngày lễ ở `calendar.holidays` trong `js/config.js` (Tết = 30 Tết → mùng 4); ngày nghỉ bù / nghỉ thêm
  Chính phủ công bố từng năm (vd. ngày liền kề Quốc khánh) thêm vào `calendar.extraDaysOff`.
  Âm lịch tính sẵn trên điện thoại (`js/calendar/lunar.js`, thuật toán Hồ Ngọc Đức, múi giờ +7), không cần mạng.
- Trang Đồng hồ: chạm vào đồng hồ để ẩn/hiện ô hẹn giờ ("chỉ đồng hồ": đồng hồ chiếm cả trang,
  dùng như màn hình chờ; hẹn giờ đang chạy hiện thành một dòng nhỏ dưới ngày). Nút ⚙ trong ô hẹn
  giờ mở các tuỳ chọn: Khi hết giờ, Hẹn giờ/Bấm giờ, Giảm dần âm lượng, Màn hình tối, Chỉ hiện đồng hồ.

## Kiểm tra responsive

Mở `http://localhost:8080/tools/matrix.html?page=0` (đổi `page=1`, `page=2`). Trang này
dựng iframe đúng 10 kích thước trong ma trận (ngang 1600×720 … 1920×1080, dọc 412×915, 360×800),
rồi tự dò: trang bị cuộn dọc, phần tử tràn khỏi trang, nội dung bị card cắt, chữ < 12px,
vùng chạm < 48px, chữ bị cắt "…". Thêm tham số app bằng `&app=scenario%3Dhot`; đặt localStorage cho app bằng `&ls=ssc.clockOnly%3Dtrue`.
Hoặc dùng DevTools → Device Mode với các kích thước trên.

Bộ dò còn kiểm tra các khối anh em chồng lên nhau và vòng hẹn giờ tràn khỏi ô.
Kết quả hiện tại: 0 lỗi ở cả 3 trang × 14 kích thước; đã thử thêm trên tablet Android 15 / Chrome 158 thật. Còn một lưu ý đã biết: ở chế độ gọn
(cao ≤ 420px) vùng chạm của thanh tua chỉ ~42px vì hàng media chỉ cao ~66px.

## Kiến trúc

```
DataSource (mock.js | websocket.js) → store.js → UI (pages/*, components/*)
                    ↑ send(cmd) ← store.dispatch(action, value) ← UI
```

- `js/data/protocol.js`: hằng số message/action + typedef. `docs/protocol.md`: mô tả đầy đủ.
- `js/data/store.js`: state trung tâm, `subscribe(selector, cb)` (chỉ gọi khi giá trị đổi,
  gom theo requestAnimationFrame), `dispatch()` cập nhật lạc quan → gửi → hoàn tác nếu ack lỗi.
- UI **không** import DataSource. Chỉ `js/main.js` biết đến các nguồn.
- `js/config.js`: ngưỡng nhiệt độ (80/90°C), throttle 80ms, thời gian giữ nút, backoff…

### Thêm một nguồn dữ liệu

1. Tạo `js/data/sources/<ten>.js` export `createSource(options)` trả về
   `{ connect(onMessage, onStatus), send(command) → Promise<ack>, disconnect() }`
   (`onStatus("online" | "connecting" | "offline")`, message theo `docs/protocol.md`).
2. Thêm một dòng vào bảng `SOURCES` trong `js/main.js`.
3. Mở `?source=<ten>`. Không cần sửa file UI nào.

## Tương thích & hiệu năng

Đơn vị viewport: Chrome Android tính `1vh` theo khung nhìn lớn nhất (bỏ qua thanh địa chỉ) nên
`100vh` có thể cao hơn vùng thấy được ~20%. CSS không dùng `vh`/`vmin` trực tiếp mà dùng
`calc(var(--vh) * N)`; `js/ui/device.js` đặt `--vh`/`--vmin` theo `innerHeight` thật.

Chrome 80: không dùng flex `gap`, `inset`, `aspect-ratio`, `:has()`, container queries, CSS nesting,
top-level await, `structuredClone`, `crypto.randomUUID`. Có `100vh` dự phòng cho `100dvh`.
Chỉ animate transform/opacity; không blur/box-shadow/gradient; cập nhật DOM bằng textContent/thuộc tính;
hoạt cảnh và ticker dừng khi trang ra khỏi màn hình hoặc tab bị ẩn; tôn trọng `prefers-reduced-motion`.
Thiết bị 24/7: Screen Wake Lock, dịch nội dung 1–2px mỗi 3 phút chống lưu ảnh OLED.

Font: Lato (OFL, `assets/fonts/LICENSE-Lato.txt`), đã cắt còn Latin + tiếng Việt.

Ghi chú: mỗi trang rộng 100vw; chiều cao trang = 100dvh trừ thanh trạng thái và dải chấm trang,
để dải chấm "không đè nội dung".
