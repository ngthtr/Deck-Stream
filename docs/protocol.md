# Giao thức PC ↔ điện thoại (protocol v1)

Truyền qua WebSocket, mỗi frame là **một object JSON** có trường `type`.
Hằng số và typedef: `js/data/protocol.js`.

## PC → điện thoại

| type    | Khi gửi | Trường |
|---------|---------|--------|
| `hello` | ngay khi client kết nối | `host` (tên máy), `protocol` (=1) |
| `stats` | **mỗi 1 giây** (đồng thời là heartbeat) | `cpu{load %, temp °C\|null, freqGHz?, fanRpm?}`, `ram{usedGB,totalGB}`, `gpu?{name,load %,temp °C,memUsedGB,memTotalGB}` hoặc `null` (= không có GPU rời), `disk?{usedGB,totalGB}` (ổ hệ thống, giữ để tương thích), `disks?[{id,name,mount,usedGB,totalGB}]` (mọi ổ thật, ổ hệ thống đứng đầu; `id` = mount point; bỏ snap/loop, EFI, ổ mạng, ổ < 1 GB — điện thoại hiện cùng lúc mọi ổ, tối đa `CONFIG.diskRowsMax` = 3 dòng, thừa thì chạm ô để xem hết), `net{downMBps,upMBps}`, `uptimeSec`. Trường có `?` là tuỳ chọn: thiếu thì ô hiện "--". |
| `media` | khi đổi + định kỳ ~5s | `available`; nếu true: `kind` music\|video, `source`, `sources[]`, `title`, `artist`, `artUrl\|null`, `state` playing\|paused\|stopped, `positionSec`, `durationSec`, `shuffle` bool\|null, `loop` none\|playlist\|track\|null (`null` = trình phát không hỗ trợ, vd. trình duyệt → UI hiện nút tua ±10s thay cho Trộn bài/Lặp lại) |
| `audio` | khi đổi + định kỳ ~10s | `volume` 0–100, `muted`, `brightness` 0–100 hoặc `null` (= không hỗ trợ), `micMuted`, `output` (id), `outputs[{id,name}]` |
| `timer` | khi đổi + định kỳ ~5s khi đang chạy | `state` idle\|running\|paused\|done, `durationSec`, `remainingSec`, `onDone` bell\|stopMedia, `fadeVolume`, `pomodoro` (null = hẹn giờ thường; đang có phiên pomodoro: `{phase: focus\|short\|long, round, rounds, focusSec, shortSec, longSec, autoStart}` — `durationSec` / `remainingSec` là của pha hiện tại; `state` "done" = hết pha, chờ `timer.skip` khi `autoStart` false). Server cũ không gửi trường này = không có pomodoro |
| `weather` | khi có số liệu mới (~15 phút/lần); kèm trong snapshot khi kết nối | `place`, `tempC`, `code` (mã WMO), `desc`, `icon` sun\|moon\|cloud-sun\|cloud-moon\|cloud\|fog\|drizzle\|rain\|snow\|storm, `isDay`, `hiC`, `loC`, `humidity`, `updatedAt` (epoch giây). Không bắt buộc: không có / cũ quá 3 giờ → điện thoại ẩn dòng thời tiết |
| `lyrics` | khi bài đổi (rỗng ngay, rồi kết quả tra cứu sau ~0.3–3s); kèm trong snapshot khi kết nối | `title`, `source` (bài + nguồn phát mà lời thuộc về — UI chỉ hiện khi khớp `media.title` / `media.source`), `lines[[giây, "câu"], …]` theo thời gian (câu rỗng = nhạc dạo). `lines` rỗng = không có lời → UI ẩn dòng lời. Server tra LRCLIB (chỉ lời có mốc thời gian), tắt bằng `--no-lyrics`. Không bắt buộc |
| `keys`  | khi đăng ký / trạng thái đổi; rồi mỗi 50 ms **có** phím nhấn — **chỉ** tới client đã gửi `keys.subscribe true` | `{available, error, devices}` (`error`: `"no-access"` \| `"no-keyboard"` \| `"unsupported"` — hệ điều hành của PC chưa có backend) hoặc `{n}` = số lần nhấn trong ~50 ms. **Không bao giờ** chứa mã phím. UI đọc `store.keys()` / `store.onKeys()` (không qua subscribe) |
| `aiUsage` | khi đăng ký, rồi mỗi ~15 s nếu số liệu đổi — **chỉ** tới client đã gửi `ai.subscribe true` | mức dùng AI trên PC, **chỉ để xem**, đọc từ log cục bộ (không chứa nội dung hội thoại hay đường dẫn; ngoại lệ dùng mạng duy nhất: hạn mức Copilot hỏi GitHub, xem `api`). `claude`: `available` (có `~/.claude/projects`), `lastAt` (epoch s), `limits` (hạn mức thật của gói, do `tools/claude-statusline.py` lưu từ statusline của Claude Code: `{at, fiveHour, week}`, mỗi kỳ `{pct, resetsAt}` \| null = kỳ chưa bắt đầu / đã đặt lại (0%); kỳ đã qua giờ đặt lại trong file → `{pct: 0, resetsAt: null, expiredAt}`, và `pct` null nếu log có lượt dùng sau `expiredAt` (statusline chưa ghi số mới: chưa biết, không phải 0%); cả `limits` null = chưa cài statusline), `window` (phiên 5 giờ hiện tại `{start,end,tokens,requests}` \| null), `today` `{tokens,requests,input,output,cacheWrite,cacheRead}`, `week` (7 ngày gần nhất) / `month` (tháng theo giờ PC) `{tokens,requests}`, `days[14]` `{date,tokens,requests}`, `models[]` (tháng này) `{name,tokens,requests}`. `copilot` (log Copilot CLI `~/.copilot/session-state` + bộ đệm tài khoản `~/.cache/copilot/copilot-user-cache.json`, server lưu lịch sử bản chụp ở `~/.cache/ssc/copilot-quota.json`): `available`, `scope` (`"account"` = có bản chụp hạn mức kỳ này → `premium` của `today` / `week` / `month` / `days` là của **cả tài khoản** (CLI + IDE + web): lượt CLI tính đúng ngày, phần còn lại giữa hai bản chụp tính vào ngày của bản chụp sau; `"cli"` = chỉ log Copilot CLI), `api` (server hỏi `api.github.com/copilot_internal/user` bằng token của `gh`, ~2 phút/lần khi có người xem: `"ok"` = `quota` là số thời gian thực; `"no-gh"` = PC không có GitHub CLI; `"no-account"` = không tài khoản gh nào có Copilot trả phí; `"error"` = mạng / API lỗi; null = chưa hỏi hoặc tắt bằng `--no-copilot-api` — khác `"ok"` thì `quota` là bản chụp cục bộ, chỉ đổi khi Copilot khởi động, xem `quota.at`), `lastAt`, `today` / `week` / `month` (tháng UTC) `{premium,requests,tokens}` (`requests` / `tokens` luôn chỉ từ log CLI), `days[14]`, `models[]` (chỉ log CLI) `{name,premium,requests,tokens}`, `quota` (bản chụp `premium_interactions` mới nhất, từ bộ đệm hoặc log CLI, + lượt CLI sau bản chụp: `{limit, used, pct, at, estimated}`; `limit` null = gói không giới hạn; `estimated` true = bản chụp từ trước kỳ đặt lại → `used` chỉ gồm Copilot CLI tháng này; null = chưa có bản chụp), `resetAt` (00:00 UTC ngày 1 tháng sau). token = vào + ra + ghi cache + đọc cache; `premium` = premium request (đã nhân hệ số model, chỉ lượt người dùng gửi) |
| `viz`   | ~25 lần/giây, **chỉ** tới client đã gửi `viz.subscribe true`; im lặng → 1 khung toàn 0 mỗi 0.5s | `bands[]` 24 số 0–100, dải trầm → bổng (thang log 45 Hz–10 kHz, đã tự cân mức). Không bắt buộc: server không gửi thì điện thoại tự vẽ sóng giả lập. Không đi qua store/subscribe (quá dày), UI đọc `store.viz()` |
| `android` | khi danh sách / thông tin đổi (quét adb ~2s, thông tin từng máy ~10s) — **chỉ** tới client đã gửi `android.subscribe true` | `available` (false = PC không có adb), `error` `"no-adb"`\|null, `fastboot` (PC có fastboot), `devices[]`: `serial`, `state` device\|offline\|unauthorized\|no-permissions\|recovery\|sideload\|fastboot\|connecting\|rebooting\|restarting, `transport` usb\|wifi\|emulator, `model`, `android`, `sdk`, `build`, `battery` %, `charging`, `stayAwake`, `wifi{on,ssid}`, `ip`, `screenOn`, `root`, `self` (= chính điện thoại làm màn hình phụ: có `adb reverse` tới cổng server, hoặc trùng `--adb SERIAL`). Trường không đọc được = null. Máy đang khởi động lại vẫn nằm trong danh sách (`rebooting`) tối đa 3 phút |
| `androidJob` | khi bắt đầu, mỗi khi một máy xong, và khi xong hết — tới **mọi** client | `id` (= id của cmd `android.run`), `op`, `arg` (đã bỏ mật khẩu), `at` (epoch giây), `done`, `results[{serial, name, state running\|ok\|error, output (≤ 8 KB), error}]` |
| `ack`   | trả lời mỗi `cmd` | `id` (của cmd), `ok`, `error` (chuỗi hoặc null) |

Ví dụ:

```json
{ "type":"hello", "host":"My-PC", "protocol":1 }
{ "type":"stats", "cpu":{"load":24,"temp":52,"freqGHz":4.2,"fanRpm":740}, "ram":{"usedGB":9.9,"totalGB":16},
  "gpu":{"name":"T400 4GB","load":16,"temp":50,"memUsedGB":0.9,"memTotalGB":4}, "disk":{"usedGB":373,"totalGB":453},
  "disks":[{"id":"/","name":"System","mount":"/","usedGB":373,"totalGB":453},
           {"id":"/media/me/1tb","name":"1tb","mount":"/media/me/1tb","usedGB":406,"totalGB":916}],
  "net":{"downMBps":12.4,"upMBps":0.8}, "uptimeSec":18720 }
{ "type":"media", "available":true, "kind":"music", "source":"Spotify", "sources":["Spotify","Chrome"],
  "title":"Better Days", "artist":"Imagine Dragons", "artUrl":null, "state":"playing",
  "positionSec":84, "durationSec":217, "shuffle":false, "loop":"playlist" }
{ "type":"audio", "volume":70, "muted":false, "brightness":60, "micMuted":true, "output":"hp",
  "outputs":[{"id":"hp","name":"Tai nghe"},{"id":"spk","name":"Loa"}] }
{ "type":"timer", "state":"running", "durationSec":1800, "remainingSec":1453, "onDone":"bell", "fadeVolume":true, "pomodoro":null }
{ "type":"timer", "state":"running", "durationSec":300, "remainingSec":212, "onDone":"bell", "fadeVolume":true,
  "pomodoro":{"phase":"short","round":2,"rounds":4,"focusSec":1500,"shortSec":300,"longSec":900,"autoStart":true} }
{ "type":"weather", "place":"Hanoi", "tempC":24, "code":3, "desc":"Overcast", "icon":"cloud", "isDay":true,
  "hiC":25, "loC":20, "humidity":81, "updatedAt":1764561600 }
{ "type":"lyrics", "title":"Better Days", "source":"Spotify", "lines":[[12.5,"Paper boats are sailing down the gutter"],[16.7,"Every window hums a different song"]] }
{ "type":"keys", "available":true, "error":null, "devices":1 }
{ "type":"keys", "n":3 }
{ "type":"aiUsage", "claude":{"available":true,"lastAt":1796266860,"limits":{"at":1796266840,"fiveHour":{"pct":32.4,"resetsAt":1796277600},"week":{"pct":18,"resetsAt":1796690000}},"window":{"start":1796259600,"end":1796277600,"tokens":14293517,"requests":100},
  "today":{"tokens":14293517,"requests":100,"input":214,"output":136188,"cacheWrite":387733,"cacheRead":13769382},"week":{…},"month":{…},
  "days":[{"date":"2026-12-03","tokens":14293517,"requests":100}, …],"models":[{"name":"Opus 5.5","tokens":238482753,"requests":1275}]},
  "copilot":{"available":true,"scope":"account","api":"ok","lastAt":1796281985,"today":{"premium":704.9,"requests":0,"tokens":0},"week":{"premium":1278.2,"requests":97,"tokens":8632419},
  "month":{…},"days":[…],"models":[…],"quota":{"limit":4000,"used":704.9,"pct":17.6,"at":1796281985,"estimated":false},"resetAt":1798761600} }
{ "type":"viz", "bands":[62,70,66,58,49,55,61,47,40,44,38,35,41,37,30,28,33,25,22,19,24,17,12,9] }
{ "type":"android", "available":true, "error":null, "fastboot":true, "devices":[{"serial":"RDA0012345","state":"device",
  "transport":"usb","model":"Scanner A","android":"13","sdk":33,"build":"A13.2.04 userdebug","battery":82,"charging":true,
  "stayAwake":false,"wifi":{"on":true,"ssid":"Lab-Net"},"ip":"10.0.0.7","screenOn":true,"root":false,"self":false}] }
{ "type":"androidJob", "id":"9a2e…", "op":"shell", "arg":"getprop ro.build.display.id", "at":1764561600, "done":true,
  "results":[{"serial":"RDA0012345","name":"Scanner A","state":"ok","output":"A13.2.04","error":null},
             {"serial":"RDB0067890","name":"RDB0067890","state":"error","output":"","error":"not authorized — accept the USB debugging prompt on the device"}] }
{ "type":"ack", "id":"6f1c…", "ok":true, "error":null }
```

Mỗi message gửi **trọn nhánh** của nó (không gửi diff). Client nội suy `positionSec`
(khi playing) và `remainingSec` (khi running) giữa hai lần cập nhật.

## Điện thoại → PC

```json
{ "type":"cmd", "id":"<uuid>", "action":"<tên>", "value":<tuỳ action hoặc null> }
```

| action | value |
|--------|-------|
| `media.playPause`, `media.prev`, `media.next` | null |
| `media.seek` | giây (number) |
| `media.selectSource` | tên nguồn (một phần tử của `sources`) |
| `media.setShuffle` | boolean (lỗi `not-supported` nếu `shuffle` là null) |
| `media.setLoop` | `"none"` \| `"playlist"` \| `"track"` (lỗi `not-supported` nếu `loop` là null) |
| `audio.setVolume`, `audio.setBrightness` | 0–100 |
| `audio.toggleMute`, `audio.toggleMic` | null |
| `audio.setOutput` | id thiết bị |
| `system.screenshot`, `system.fullscreen`, `system.lock` | null |
| `app.launch` | `"browser"` |
| `timer.start` | giây |
| `timer.pause`, `timer.resume`, `timer.reset` | null |
| `timer.addSec` | giây (vd. 60) |
| `timer.setOnDone` | `"bell"` \| `"stopMedia"` |
| `timer.setFade` | boolean |
| `timer.pomodoro` | `{ "focusSec", "shortSec", "longSec", "rounds"?: 4, "autoStart"?: true }` — bắt đầu phiên pomodoro ở pha `focus`, lượt 1, chạy ngay. Mỗi pha 60–14400 giây, `rounds` 1–12 (số lượt tập trung trước nghỉ dài). Sai → `bad-value`. Server cũ → `unknown-action` (ô hẹn giờ báo "Update the PC server") |
| `timer.skip` | null — pomodoro: sang pha kế ngay và chạy (từ running / paused / done). Lỗi: `not-pomodoro`, `not-running` |
| `timer.setAutoStart` | boolean — pomodoro: hết pha thì tự chạy pha kế (false = đứng ở `done` chờ `timer.skip`). Lỗi: `not-pomodoro`, `bad-value` |
| `keys.subscribe` | boolean — như `viz.subscribe` (cùng lúc, cùng trang). Server cũ không biết lệnh này → ack `unknown-action`, ô hiện "Update the PC server" |
| `ai.subscribe` | boolean — gửi khi trang AI hiện / ẩn; PC chỉ đọc log AI khi có client đăng ký. `--no-ai-usage` → ack `unsupported`; server cũ → `unknown-action` |
| `viz.subscribe` | boolean — điện thoại gửi `true` khi trang Điều khiển hiện trên màn hình, `false` khi rời trang; gửi lại sau mỗi lần kết nối lại (đăng ký gắn với từng kết nối) |
| `android.subscribe` | boolean — như `viz.subscribe`, cho trang Thiết bị. Lỗi: `disabled` (`--no-android`), `forbidden-origin` |
| `android.run` | `{ "op", "serials": [...], "arg"? }` — ack **ngay khi nhận việc** (kết quả đi qua `androidJob` cùng `id`). `op`: `reboot`, `bootloader`, `recovery` (máy ở fastboot → `fastboot reboot [bootloader]`) · `sideload` (`adb reboot sideload`: recovery chờ `adb sideload <file.zip>`; không chạy từ fastboot) · `shell` (arg: lệnh, chạy bằng `adb shell`, giới hạn 30 s) · `stayAwake` (arg: bool → `svc power stayon`) · `wifi` (arg: `{ssid, password, security: wpa2\|wpa3\|open}` → `cmd wifi connect-network`, Android 11+, chờ tới khi có IP ≤ 20 s) · `wifiOn` / `wifiOff` · `wake` (bật màn + mở khoá nếu không có PIN) · `sleep` · `screenshot` (PNG lưu trên PC ở `~/Pictures/ssc-android/`) · `openUrl` (arg: URL) · `root` / `remount` · `tcpip` (USB → adb qua Wi-Fi cổng 5555, tự `adb connect`) · `disconnect` (máy nối qua Wi-Fi) · `connect` (`serials: ["ip[:port]"]`). Lỗi nhận việc: `no-adb`, `unknown-op`, `no-devices`, `bad-serial`, `bad-command`, `bad-ssid`, `bad-password`, `bad-url`, `bad-address`, `disabled`, `forbidden-origin` |

## Quy tắc cho server

1. Với mỗi `cmd`: thực hiện, **gửi message trạng thái mới của nhánh bị ảnh hưởng trước**, rồi gửi `ack` cùng `id`.
   Lỗi: `{"type":"ack","id":…,"ok":false,"error":"lý do"}` → giao diện tự hoàn tác thay đổi lạc quan.
   Thao tác mà hệ điều hành của PC chưa có backend (xem `server/sscpc/platform/`) → `"error":"unsupported"`.
2. Client coi lệnh là thất bại nếu không có ack sau 5 giây.
3. Thanh trượt gửi `audio.setVolume` / `audio.setBrightness` tối đa mỗi 80ms khi kéo, và một lần giá trị cuối khi thả.
4. Hẹn giờ chạy ở PC (để vẫn dừng nhạc / báo chuông đúng giờ khi điện thoại mất kết nối). Giảm dần âm lượng 5 phút cuối do PC làm.
   Pomodoro cũng chạy ở PC: focus → short → focus … → sau lượt thứ `rounds` là long → lại focus lượt 1. Hết mỗi pha PC
   luôn reo chuông (không theo `onDone`, không giảm âm lượng). `timer.start` hoặc `timer.reset` kết thúc phiên; reset trả
   `durationSec` về thời lượng hẹn giờ thường trước phiên.
   Cố ý **không** có lệnh ngủ / khởi động lại / tắt máy: điện thoại chỉ được khoá màn hình PC (`system.lock`).
5. Gửi `stats` đều đặn: client đóng và nối lại nếu 10 giây không nhận được gì.
6. Client tự kết nối lại sau 1s → 2s → 5s (giữ 5s). Khi nối lại, server gửi lại `hello` + đủ 4 nhánh.
7. Sóng âm: chỉ thu âm khi còn ít nhất một client đăng ký `viz` (hết đăng ký → đợi 5s rồi dừng).
   Tốc độ gõ: tương tự — chỉ mở thiết bị bàn phím khi còn client đăng ký `keys`, đóng sau 5s; chỉ gửi số đếm.
   Khung cũ hơn 1.5s → điện thoại coi như không có dữ liệu thật và chuyển sang sóng giả lập.
   Mức dùng AI: chỉ đọc log khi còn client đăng ký `ai`; lần đầu đọc 40 ngày gần nhất, sau đó chỉ đọc phần ghi thêm.
8. Thiết bị Android: chỉ quét adb khi còn client đăng ký `android` hoặc còn lệnh đang chạy (hết → đợi 5s rồi dừng).
   `android.*` chỉ nhận từ client **không** có header Origin, Origin là `localhost` / `127.0.0.1`, Origin cùng địa chỉ IP
   với server, hoặc Origin trong `--allow-origin` — để một trang web lạ mở trong trình duyệt của PC không thể nối
   `ws://127.0.0.1:8765` rồi chạy lệnh trên điện thoại. Mật khẩu Wi-Fi không xuất hiện trong log hay bản tin gửi đi.

"Bấm giờ" và "Màn hình tối khi hẹn giờ" là tính năng cục bộ của điện thoại, không đi qua giao thức.
