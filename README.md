# Màn hình phụ điều khiển PC

Biến một điện thoại Android cũ thành màn hình phụ cho PC: số liệu máy (CPU, RAM, GPU, mạng, ổ đĩa), điều khiển nhạc /
âm lượng / độ sáng, đồng hồ + hẹn giờ / pomodoro, mức dùng AI (Claude Code, GitHub Copilot) và quản lý các máy Android qua adb.
Điện thoại nối với PC bằng dây USB (hoặc Wi-Fi), giao diện chạy trong Chrome trên điện thoại.

## Cài đặt nhanh (4 bước)

**1. Tải bản đóng gói** ở [Releases](https://github.com/ngthtr/Deck-Stream/releases/latest) rồi giải nén vào một thư
mục bất kỳ (có quyền ghi, vd. `C:\Tools\ssc` hoặc `~/ssc`):

| PC | File | Đã có sẵn bên trong |
|---|---|---|
| Windows 10 1809+ / 11 (64-bit) | `ssc-windows-amd64.zip` | Python + mọi thư viện — **không cần cài Python** |
| macOS Apple Silicon / Intel | `ssc-macos-arm64.tar.gz` / `ssc-macos-x86_64.tar.gz` | mọi thư viện; dùng `python3` có sẵn của máy |
| Linux x86_64 (Ubuntu, Debian, Fedora…) | `ssc-linux-x86_64.tar.gz` | mọi thư viện; dùng `python3` có sẵn của máy |

**2. Cài adb** — thứ DUY NHẤT phải cài thêm (Google không cho đóng gói kèm):

| Windows (PowerShell / cmd) | macOS (Homebrew) | Ubuntu / Debian |
|---|---|---|
| `winget install Google.PlatformTools` rồi **mở cửa sổ mới** | `brew install --cask android-platform-tools` | `sudo apt install adb` |

**3. Chuẩn bị điện thoại** (Android, có Chrome):
- Cài đặt → Thông tin điện thoại → bấm **Số hiệu bản tạo** 7 lần (bật Tuỳ chọn nhà phát triển).
- Tuỳ chọn nhà phát triển → bật **Gỡ lỗi USB**.
- Cắm dây vào PC, trên điện thoại bấm **Cho phép** (tick "Luôn cho phép máy tính này").

**4. Chạy server**:

| Windows | macOS / Linux |
|---|---|
| nháy đúp **`ssc-server.cmd`** | `./ssc-server` |

Xong. Server tự chép giao diện lên điện thoại, bật web server trên máy và mở trang trong Chrome. Giữ cửa sổ server
mở trong lúc dùng (Ctrl+C để dừng). Rút / cắm lại dây hay điện thoại khởi động lại → server tự nối lại, không cần
làm gì. Lần sau chỉ cần bước 4.

## Tuỳ chỉnh: `ssc-server.conf`

Chạy không kèm tham số thì server đọc tuỳ chọn trong `ssc-server.conf` (cạnh `ssc-server`), mỗi dòng một tuỳ chọn,
bỏ dấu `#` để bật. Hay dùng:

```
--adb                      # điện thoại duy nhất đang nối; nhiều máy: --adb SERIAL (xem bằng: adb devices)
--weather Ho Chi Minh      # thời tiết (Open-Meteo, không cần tài khoản)
--name PC làm việc         # tên máy hiện trên điện thoại
```

Mọi tuỳ chọn: `ssc-server -h` (bảng ở [Tuỳ chọn server](#tuỳ-chọn-server)). Chạy kèm tham số thì file bị bỏ qua.

## Tính năng thêm (tuỳ chọn)

Không làm thì riêng phần đó trống / "không hỗ trợ", phần còn lại vẫn chạy.

| Muốn có | Làm một lần |
|---|---|
| Số Copilot đúng thời gian thực | cài [GitHub CLI](https://cli.github.com) (`winget install GitHub.cli` / `sudo apt install gh`), rồi `gh auth login` bằng tài khoản có Copilot — [chi tiết](#trang-3--mức-dùng-ai-chỉ-xem) |
| % hạn mức Claude Code | Windows `claude-statusline.cmd --install`, Linux `python3 tools/claude-statusline.py --install` — chạy lại nếu di chuyển thư mục |
| Đếm tốc độ gõ phím (Linux) | `sudo usermod -aG input $USER && sudo reboot` |
| Nhiệt độ CPU (Windows) | chạy [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) |
| Độ sáng màn rời (Linux) | `sudo apt install ddcutil` (màn laptop không cần gì) |
| Không cần dây | xem [Nối qua Wi-Fi](#nối-qua-wi-fi) |

## Nối qua Wi-Fi

PC và điện thoại cùng mạng.

```bash
# Cách 1: cắm dây một lần
adb tcpip 5555
adb connect <IP-điện-thoại>:5555      # rút dây được
# Cách 2: Android 11+, không cần dây — điện thoại: Gỡ lỗi không dây → Ghép nối bằng mã
adb pair <IP>:<cổng-ghép-nối>         # nhập mã 6 số
adb connect <IP>:<cổng-kết-nối>       # cổng hiện ở màn hình Gỡ lỗi không dây
```

Rồi ghi `--adb <IP-điện-thoại>:5555` vào `ssc-server.conf`: server tự `adb connect` lại khi mất kết nối. Điện thoại
khởi động lại thì chế độ `adb tcpip` mất, phải cắm dây chạy lại cách 1 (hoặc ghép nối lại với cách 2).

## Khi có sự cố

| Thấy | Làm |
|---|---|
| `'adb' is not recognized` / `adb: not found` | cài adb (bước 2); Windows: mở cửa sổ mới sau khi cài |
| Log server: `Điện thoại …: không thấy` | cắm dây, bật Gỡ lỗi USB, bấm Cho phép trên điện thoại; kiểm tra bằng `adb devices` |
| `unauthorized` | mở khoá điện thoại, bấm **Cho phép** ở hộp thoại gỡ lỗi USB (không thấy thì rút ra cắm lại) |
| `more than one device` | ghi `--adb SERIAL` vào `ssc-server.conf` (SERIAL lấy từ `adb devices`) |
| Linux: `no permissions (missing udev rules?)` | `sudo apt install android-sdk-platform-tools-common`, rút ra cắm lại |
| Windows: "Windows protected your PC" khi nháy đúp | More info → Run anyway (hoặc chuột phải file .zip → Properties → Unblock trước khi giải nén) |
| Thanh trạng thái trên điện thoại báo "Offline"/"Connecting" | server chưa chạy / đã tắt — chạy lại bước 4 |
| Muốn mở lại trang bằng tay | Windows `ssc-phone.cmd pc`, Linux `./ssc-phone pc` |

Lệnh tay khác cho điện thoại (`ssc-phone -h`): `deploy` (giao diện với dữ liệu giả lập), `push`, `start` / `stop` /
`status` (web server trên điện thoại), `open "?debug=1"`, `shot ảnh.png` (chụp màn hình điện thoại). Từ mã nguồn:
`python3 tools/android.py …` (`tools/android.sh` cũ vẫn dùng được).

## Chạy từ mã nguồn (người phát triển)

| | Linux | macOS | Windows |
|---|---|---|---|
| Cài | `sudo apt install adb python3-psutil` | `brew install --cask android-platform-tools`<br>`python3 -m pip install -r server/requirements-macos.txt` | `winget install Python.Python.3.12 Google.PlatformTools`<br>`py -m pip install -r server\requirements-windows.txt` |
| Chạy | `python3 server/ssc_server.py --adb` | `python3 server/ssc_server.py --adb` | `py server\ssc_server.py --adb` |

Thư viện D-Bus (jeepney) nằm sẵn trong `server/vendor/`. Sửa giao diện → server tự chép lại lên điện thoại lần nối
sau (so mã băm), hoặc `python3 tools/android.py push` rồi tải lại trang.

### Tạo bản đóng gói

Chạy trên Linux / macOS có `python3` + `pip` (bản Windows cũng build từ đây). Kết quả nằm ở `packaging/dist/`:

```bash
packaging/build.sh linux     # ssc-linux-x86_64.tar.gz
packaging/build.sh macos     # ssc-macos-arm64.tar.gz + ssc-macos-x86_64.tar.gz
packaging/build.sh windows   # ssc-windows-amd64.zip
```

`packaging/build.sh` không kèm tham số sẽ build cả ba. Chi tiết xem `packaging/README.md`.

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
| Nhiệt độ CPU | Đọc từ LibreHardwareMonitor nếu đang chạy | — |

Ảnh bìa bài hát chưa hiện được, vì Windows không cấp URL ảnh. Phím gõ vào cửa sổ chạy quyền
Administrator không được đếm, trừ khi server cũng chạy quyền Administrator.

## Tuỳ chọn server

`ssc-server -h` (từ mã nguồn: `python3 server/ssc_server.py -h`):

| Tuỳ chọn | |
|---|---|
| `--adb [SERIAL]` | điện thoại qua adb làm màn hình phụ: tự `adb reverse`, chép giao diện, bật web server trên điện thoại, mở trang; tự làm lại khi điện thoại nối lại / khởi động lại. Không ghi SERIAL = máy duy nhất đang nối |
| `--no-deploy` | với `--adb`: chỉ `adb reverse`, không tự chép giao diện / mở trang |
| `--weather "Ha Noi"` / `--weather-latlon 21.03,105.85` | hiện thời tiết |
| `--dry-run` | không khoá máy / mở app thật, chỉ ghi log |
| `--no-lyrics` | không hiện lời bài hát (mặc định bật: gửi tên bài / nghệ sĩ tới lrclib.net, cache ở `~/.cache/ssc/lyrics`) |
| `--no-android` | tắt trang Thiết bị Android (mặc định bật nếu có `adb` trong PATH) |
| `--no-ai-usage` | tắt trang AI (không đọc log của Claude Code / Copilot CLI) |
| `--no-copilot-api` | trang AI: không hỏi GitHub hạn mức Copilot (chỉ dùng bộ đệm cục bộ, cập nhật khi Copilot khởi động) |
| `--allow-origin http://<ip>:8080` | cho trang mở từ địa chỉ khác điều khiển thiết bị Android (mặc định chỉ localhost / cùng IP với server) |
| `--platform linux\|macos\|windows\|generic` | ép backend hệ điều hành (mặc định tự nhận) |
| `-v` | log chi tiết |

## Trang 3 — Mức dùng AI (chỉ xem)

Mức dùng Claude Code và GitHub Copilot CLI trên chính PC chạy server. Server chỉ đọc log mà hai công cụ tự ghi
(`~/.claude/projects`, `~/.copilot/session-state`) và chỉ gửi các con số (không gửi nội dung hội thoại hay đường dẫn).
Log chỉ được đọc khi trang này đang hiển thị. Ngoại lệ duy nhất dùng mạng: hạn mức Copilot (xem dưới).

- Claude Code: số lớn là token trong phiên 5 giờ hiện tại, kèm giờ đặt lại. Hai thanh "5 hours" / "Week" là % hạn
  mức thật của gói (như lệnh `/usage`). Bên dưới là hôm nay / 7 ngày / tháng này (token + số request), biểu đồ 14
  ngày, và các model dùng nhiều nhất tháng này.
- Copilot: số lớn là premium request tháng này trên hạn mức của gói, thanh "Month" là %. Cả hai lấy từ bản chụp hạn
  mức của cả tài khoản (tính cả VS Code / JetBrains / web — dòng phụ ghi "All Copilot clients"): Copilot tự lưu nó
  trong `~/.cache/copilot/copilot-user-cache.json` (bản Copilot CLI cũ còn ghi vào log). File đó chỉ giữ bản chụp mới
  nhất, nên server kiểm tra nó mỗi phút (kể cả khi trang AI không mở) và lưu lịch sử vào
  `~/.cache/ssc/copilot-quota.json`; hôm nay / 7 ngày / biểu đồ = hiệu số giữa các bản chụp (cột phụ: % của gói).
  Phần dùng ngoài CLI chỉ biết nằm giữa hai bản chụp, nên được tính vào ngày của bản chụp sau. Chưa có bản chụp nào
  của kỳ này → chỉ đếm Copilot CLI (dòng phụ ghi "Copilot CLI only"). Model dùng nhiều nhất chỉ lấy từ log CLI.
- **Số Copilot đúng thời gian thực**: bộ đệm trên chỉ được ghi khi Copilot (CLI hoặc VS Code) *khởi động*, nên dùng
  Copilot trong IDE cả ngày mà số đứng yên. Vì vậy server hỏi thẳng GitHub (`GET api.github.com/copilot_internal/user`,
  cùng phản hồi đó) bằng token của GitHub CLI: ~2 phút/lần khi trang AI đang mở, ~10 phút/lần khi không. Cần đăng
  nhập `gh` bằng **tài khoản có Copilot** (có thể thêm bên cạnh tài khoản đang dùng — server thử mọi tài khoản gh và
  chọn tài khoản có hạn mức premium lớn nhất):

  ```bash
  gh auth login        # chọn GitHub.com, đăng nhập tài khoản có Copilot Business / Pro
  ```

  Token lấy bằng `gh auth token` mỗi lần hỏi, chỉ gửi tới api.github.com, không lưu. Không có gh / không tài khoản nào
  có Copilot trả phí / mất mạng → dùng bộ đệm cục bộ như trước, và dòng phụ ghi "As of 09:36" (số tính tới lúc nào)
  thay cho "All Copilot clients". Tắt hẳn bằng `--no-copilot-api`.

Hạn mức của Claude không có trong log, và Claude Code không có lệnh CLI nào in nó ra. Nó chỉ đưa con số này cho
lệnh statusline. Cài một lần trên PC (ghi `statusLine` vào `~/.claude/settings.json`; không ghi đè nếu bạn đã có
statusline khác):

```bash
python3 tools/claude-statusline.py --install     # gỡ: --uninstall
```

Script in một dòng trạng thái (`Opus 5.5 · 5h 32% · week 18%`) và chỉ chép hai con số % + giờ đặt lại vào
`~/.cache/ssc/claude-limits.json` cho server. Số được cập nhật khi có phiên Claude Code đang chạy, và chỉ có với gói
Claude.ai Pro / Max. Chưa cài thì hai thanh hiện "no data".

- Statusline lưu **đường dẫn tuyệt đối** tới script. Chuyển / đổi tên thư mục dự án thì Claude Code gọi vào đường dẫn cũ,
  số đứng yên: chạy lại `--install` ở chỗ mới (nó nhận ra statusline cũ của chính nó và ghi đè).
- Chỉ Claude Code **CLI** chạy statusline (extension IDE và `claude -p` thì không). Đã dùng Claude sau lần ghi cuối
  → dòng phụ ghi "Limits as of 11:38"; phiên 5 giờ đã đặt lại mà vẫn dùng tiếp → thanh "5 hours" hiện "?" (chưa
  biết), không phải 0%.

## Trang 4 — Đồng hồ: Pomodoro

Ô hẹn giờ → ⚙ → Mode → **Pomodoro**. Chọn bộ thời lượng (25/5, 50/10, 90/20 phút; nghỉ dài 15/20/30 phút sau 4 lượt —
sửa ở `CONFIG.pomodoro` trong `js/config.js`) rồi bấm Start. Đang chạy: +1 / +5 phút, **Skip** sang pha kế, nút ↺ kết
thúc phiên. Chu kỳ chạy ở PC nên vẫn reo chuông đúng giờ khi điện thoại mất kết nối; điện thoại rung khi hết pha.
⚙ → **Auto-start next** tắt thì hết pha dừng chờ, bấm "Start break" / "Start focus" để chạy tiếp. Cần server PC
cùng phiên bản trở lên (server cũ: ô hẹn giờ báo "Update the PC server"). Thử không cần PC: `?scenario=pomodoro`.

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

## Trang 6 — Bể cá

Bể cá làm cảnh nhiều màu, **cố ý không theo phong cách tối giản** của các trang khác: nước xanh có tia nắng và mặt
nước gợn sóng, đáy cát sỏi màu, rong biển, cỏ nước, san hô, quạt biển, san hô não, hải quỳ, đá phủ rêu, rương báu, sao
biển, vỏ sò. Có 12 loài cá (cá hề quanh hải quỳ, cá đuôi gai xanh / vàng, đàn cá neon, cá bảy màu, cá thần tiên, cá
betta, cá vàng, cá dĩa, cá bướm, cá nóc thỉnh thoảng phồng lên, cá trạng nguyên) cùng cua, cá ngựa và sứa. Giả 3D: cá
xa nhỏ / nhạt / chậm, cá gần che cá xa, rong phía trước che cá.

Bể "sống" theo số liệu PC: cá bơi nhanh theo % CPU · bọt khí từ đá sục khí và rương báu theo lưu lượng mạng · đang
phát nhạc thì cá nhún + nốt nhạc màu nổi lên · CPU nóng thì máy sưởi đỏ rực và bốc hơi · mất kết nối thì nước tối lại,
cá lờ đờ, tắt sục khí. **Chạm vào bể để thả thức ăn** (cá bơi tới ăn, hạt rơi xuống cát thì cua bò tới ăn).

Hiệu năng: hình vẽ (kể cả gradient) dựng một lần; mỗi khung chỉ đổi `transform` / `opacity`; chỉ chạy khi trang đang
hiển thị; bật "giảm chuyển động" thì cảnh đứng yên. Số cá / khung hình/giây: `CONFIG.aquarium` trong `js/config.js`
(máy yếu: `fps: 20`, `fishMax: 8`). Mã: `js/ui/components/fishtank.js` (mô phỏng), `aquarium/scene.js` (cảnh),
`aquarium/species.js` (các loài). Không cần gì thêm ở server.

### Nhạc lái xe US / UK (playlist "Driving")

Playlist **Driving** gồm 22 bài của nghệ sĩ Mỹ / Anh phát hành theo Creative Commons (Beastie Boys, My Morning Jacket,
Nine Inch Nails, Spoon, Jonathan Coulton, Josh Woodward…). File nhạc không đưa lên git; tải bằng
`sh assets/music/driving/download.sh`. Giấy phép từng bài ở `assets/music/driving/README.txt`: phần lớn chỉ cho dùng
**phi thương mại**.

### Nhạc theo mùa & thời tiết (playlist "Seasons")

Playlist **Seasons** trong trình phát nhạc của tab màn hình chờ gồm 24 bài của Kevin MacLeod (incompetech.com,
giấy phép CC BY 4.0), chia nhóm Spring / Summer / Autumn / Winter / Rain / Storm. File nhạc không đưa lên git;
tải lại bằng `sh assets/music/seasons/download.sh` (danh sách + ghi công: `assets/music/seasons/README.txt`).

### Âm thanh theo mùa của hoạt cảnh xe / tàu

Các màn hình chờ Vehicles và Trains có âm thanh môi trường chạy theo chặng đang đi: mưa, gió bão, tiếng sấm khi có tia
sét, bão tuyết hú, gió thu, chim mùa xuân, ve mùa hạ, sóng biển, suối. Chuyển chặng thì âm thanh hoà dần vào nhau.
Kèm tiếng động cơ / đoàn tàu ở mức vừa phải, cao độ và độ to tăng theo tốc độ (bấm tăng tốc là nghe rõ);
độ to chỉnh ở `CONFIG.screensaver.ambience.engineVolume`.
Mỗi chặng (mùa / thời tiết) kéo dài khoảng 5 phút — đổi ở `CONFIG.screensaver.journey.stageSec`.

Nút **loa** ở góc trên phải (cạnh tên hoạt cảnh) tắt / bật âm thanh, lần sau mở vẫn nhớ; không ảnh hưởng tới nhạc.
Trình duyệt chỉ cho phát tiếng sau **lần chạm đầu tiên** kể từ khi tải trang. Rời tab màn hình chờ hoặc tắt màn thì
tự im. Độ to chung và khoảng cách giữa hai tiếng sấm: `CONFIG.screensaver.ambience` trong `js/config.js`; độ to từng
loại theo mùa / thời tiết: `js/ui/components/screensavers/ambience/mix.js`.

File nằm sẵn trong `assets/sounds/` (khoảng 2 MB, Ogg), giấy phép CC0 — nguồn từng file ở `assets/sounds/README.txt`.

### Nhạc kèm màn hình chờ (list GTA VI)

Viên thuốc **♪ Music** ở góc dưới trái tab màn hình chờ mở danh sách nhạc; chọn bài là phát, kèm nút ⏮ ⏯ ⏭.
Nhạc **độc lập với hoạt cảnh**: đổi hoạt cảnh không dừng hay đổi nhạc, list nào cũng phát được ở hoạt cảnh nào. Hết
bài tự sang bài kế (hết list quay lại đầu); điều khiển được từ màn hình khoá / tai nghe (Media Session).

Nhạc phát **ngay trên điện thoại** (thẻ `<audio>`), không gửi lệnh gì lên PC. App không kèm file nhạc (bản quyền):
chép file `.mp3` của bạn vào `assets/music/gta6/`, đặt tên theo `assets/music/gta6/README.txt` (26 bài Rockstar đã công
bố: 2 trailer, The Extended Look, singles của The Album). Bài thiếu file tự bị bỏ qua và hiện "(no file)" trong danh
sách; không có file nào thì thanh nhạc báo "No audio files". File nhạc đã nằm trong `.gitignore`; server tự chép chúng
lên điện thoại cùng giao diện. Thêm list mới: thêm một object vào `PLAYLISTS` trong
`js/ui/components/screensavers/music/playlists.js`.

## Chạy thử không cần điện thoại / server

```bash
python3 -m http.server 8080
# http://localhost:8080                                     dữ liệu giả lập
# http://localhost:8080/?source=ws&url=ws://127.0.0.1:8765  nối server PC
# thêm &debug=1 để xem lệnh gửi đi
```

Kiểm tra bố cục: `http://localhost:8080/tools/matrix.html?page=0` (đổi `page=1…5`).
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
  phone.py                        điện thoại làm màn hình phụ (--adb): chép giao diện, web server, mở trang, nối lại
server/sscpc/platform/
  base.py                         interface backend + mặc định "unsupported"
  linux/                          pactl, MPRIS / logind (D-Bus qua jeepney), evdev, parec, sysfs
  windows/                        Core Audio, GSMTC (WinRT), WMI / DDC/CI, hook bàn phím, WASAPI loopback
  macos/                          CoreAudio, DisplayServices, AppleScript, IOHID / ioreg, CGEventTap, Process Tap
server/vendor/                    thư viện Python thuần kèm sẵn (jeepney) — xem server/vendor/README.md
server/tests/                     unittest (chỉ thư viện chuẩn)
tools/android.py                  lệnh tay cho điện thoại (ssc-phone trong bản đóng gói)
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
