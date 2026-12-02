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
| `timer` | khi đổi + định kỳ ~5s khi đang chạy | `state` idle\|running\|paused\|done, `durationSec`, `remainingSec`, `onDone` bell\|stopMedia\|sleep\|shutdown, `fadeVolume` |
| `weather` | khi có số liệu mới (~15 phút/lần); kèm trong snapshot khi kết nối | `place`, `tempC`, `code` (mã WMO), `desc`, `icon` sun\|moon\|cloud-sun\|cloud-moon\|cloud\|fog\|drizzle\|rain\|snow\|storm, `isDay`, `hiC`, `loC`, `humidity`, `updatedAt` (epoch giây). Không bắt buộc: không có / cũ quá 3 giờ → điện thoại ẩn dòng thời tiết |
| `meetings` | khi đổi trạng thái / sau mỗi lần đọc lịch (30 phút/lần); kèm trong snapshot | `status` ok\|signin\|loading\|error\|disabled, `signIn` `{code,url,expiresAt}`\|null (mã device code để nhập ở microsoft.com/devicelogin), `error`, `updatedAt`, `nextSyncAt`, `items[{id,subject,start,end,allDay,organizer,location,online,showAs,response,cancelled}]` (start/end: epoch giây; lịch từ đầu hôm nay tới 7 ngày sau; KHÔNG có link tham gia) |
| `keys`  | khi đăng ký / trạng thái đổi; rồi mỗi 50 ms **có** phím nhấn — **chỉ** tới client đã gửi `keys.subscribe true` | `{available, error, devices}` (`error`: `"no-access"` \| `"no-keyboard"` \| `"disabled"`) hoặc `{n}` = số lần nhấn trong ~50 ms. **Không bao giờ** chứa mã phím. UI đọc `store.keys()` / `store.onKeys()` (không qua subscribe) |
| `viz`   | ~25 lần/giây, **chỉ** tới client đã gửi `viz.subscribe true`; im lặng → 1 khung toàn 0 mỗi 0.5s | `bands[]` 24 số 0–100, dải trầm → bổng (thang log 45 Hz–10 kHz, đã tự cân mức). Không bắt buộc: server không gửi thì điện thoại tự vẽ sóng giả lập. Không đi qua store/subscribe (quá dày), UI đọc `store.viz()` |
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
{ "type":"timer", "state":"running", "durationSec":1800, "remainingSec":1453, "onDone":"bell", "fadeVolume":true }
{ "type":"weather", "place":"Hanoi", "tempC":24, "code":3, "desc":"Overcast", "icon":"cloud", "isDay":true,
  "hiC":25, "loC":20, "humidity":81, "updatedAt":1764561600 }
{ "type":"keys", "available":true, "error":null, "devices":1 }
{ "type":"keys", "n":3 }
{ "type":"viz", "bands":[62,70,66,58,49,55,61,47,40,44,38,35,41,37,30,28,33,25,22,19,24,17,12,9] }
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
| `system.power` | `"sleep"` \| `"restart"` \| `"shutdown"` |
| `app.launch` | `"browser"` |
| `timer.start` | giây |
| `timer.pause`, `timer.resume`, `timer.reset` | null |
| `timer.addSec` | giây (vd. 60) |
| `timer.setOnDone` | `"bell"` \| `"stopMedia"` \| `"sleep"` \| `"shutdown"` |
| `timer.setFade` | boolean |
| `meetings.refresh` | null — đọc lại lịch ngay (lỗi `not-configured` nếu server chưa bật lịch họp) |
| `meetings.signIn` | null — xin mã đăng nhập mới khi mã cũ hết hạn |
| `keys.subscribe` | boolean — như `viz.subscribe` (cùng lúc, cùng trang). Server cũ không biết lệnh này → ack `unknown-action`, ô hiện "Update the PC server" |
| `viz.subscribe` | boolean — điện thoại gửi `true` khi trang Điều khiển hiện trên màn hình, `false` khi rời trang; gửi lại sau mỗi lần kết nối lại (đăng ký gắn với từng kết nối) |

## Quy tắc cho server

1. Với mỗi `cmd`: thực hiện, **gửi message trạng thái mới của nhánh bị ảnh hưởng trước**, rồi gửi `ack` cùng `id`.
   Lỗi: `{"type":"ack","id":…,"ok":false,"error":"lý do"}` → giao diện tự hoàn tác thay đổi lạc quan.
2. Client coi lệnh là thất bại nếu không có ack sau 5 giây.
3. Thanh trượt gửi `audio.setVolume` / `audio.setBrightness` tối đa mỗi 80ms khi kéo, và một lần giá trị cuối khi thả.
4. Hẹn giờ chạy ở PC (để máy vẫn ngủ/tắt đúng giờ khi điện thoại mất kết nối). Giảm dần âm lượng 5 phút cuối do PC làm.
5. Gửi `stats` đều đặn: client đóng và nối lại nếu 10 giây không nhận được gì.
6. Client tự kết nối lại sau 1s → 2s → 5s (giữ 5s). Khi nối lại, server gửi lại `hello` + đủ 4 nhánh.
7. Sóng âm: chỉ thu âm khi còn ít nhất một client đăng ký `viz` (hết đăng ký → đợi 5s rồi dừng).
   Tốc độ gõ: tương tự — chỉ mở thiết bị bàn phím khi còn client đăng ký `keys`, đóng sau 5s; chỉ gửi số đếm.
   Khung cũ hơn 1.5s → điện thoại coi như không có dữ liệu thật và chuyển sang sóng giả lập.

"Bấm giờ" và "Màn hình tối khi hẹn giờ" là tính năng cục bộ của điện thoại, không đi qua giao thức.
