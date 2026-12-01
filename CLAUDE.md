Hãy implement giao diện "màn hình phụ điều khiển PC" bằng HTML/CSS/JS thuần, chạy trên trình
duyệt máy tính để phát triển, sau đó chạy trên điện thoại Android cũ (Chrome ≥ 80).
Giai đoạn này CHỈ làm giao diện + nguồn dữ liệu giả; phần server trên PC làm sau, nhưng kiến
trúc phải tách UI và dữ liệu ngay từ đầu để sau chỉ cần thay nguồn dữ liệu.

############################################################
A. RÀNG BUỘC KỸ THUẬT
############################################################
- Vanilla HTML + CSS + JavaScript (ES modules). KHÔNG framework, KHÔNG bước build, KHÔNG CDN.
  Chạy được bằng: `python3 -m http.server 8080` rồi mở http://localhost:8080.
- Tương thích Chrome Android ≥ 80: không dùng :has(), container queries, CSS nesting,
  top-level await, structuredClone. Dùng 100vh làm fallback cho 100dvh.
- Font và icon nằm trong dự án (không tải từ mạng). Icon là SVG inline/sprite, stroke = currentColor.
- Hiệu năng cho máy yếu: chỉ animate transform/opacity; không blur, không box-shadow,
  không gradient; cập nhật DOM bằng textContent/thuộc tính, KHÔNG dựng lại innerHTML mỗi lần
  có dữ liệu; gom render bằng requestAnimationFrame; dừng animation khi trang không hiển thị
  (document.visibilityState và trang nằm ngoài màn hình).
- Tôn trọng prefers-reduced-motion.

############################################################
B. CẤU TRÚC THƯ MỤC
############################################################
/index.html
/manifest.webmanifest          display: fullscreen, orientation: landscape, theme #000
/css/tokens.css                biến màu, khoảng cách, cỡ chữ (xem mục E)
/css/base.css                  reset, font, tabular-nums
/css/layout.css                pager, lưới các trang, responsive
/css/components.css            card, slider dọc, nút, chip, segmented, công tắc, vòng tròn
/js/main.js                    khởi động: tạo store, chọn nguồn dữ liệu, gắn UI
/js/data/protocol.js           hằng số loại message/command + JSDoc typedef
/js/data/store.js              state trung tâm + subscribe(selector, cb)
/js/data/sources/mock.js       nguồn giả lập
/js/data/sources/websocket.js  nguồn thật (khung sẵn, tự kết nối lại)
/js/ui/pager.js                vuốt ngang + chấm chỉ báo
/js/ui/pages/overview.js       trang 1
/js/ui/pages/controls.js       trang 2
/js/ui/pages/clock.js          trang 3
/js/ui/components/             sparkline.js, vslider.js, ring.js, hold-button.js, mascot.js,
                               segmented.js, toggle.js
/assets/fonts/  /assets/icons.svg
/docs/protocol.md              mô tả đầy đủ định dạng message (mục C)
/README.md                     cách chạy, cách test responsive, cách đổi nguồn dữ liệu

############################################################
C. TÁCH UI VÀ DỮ LIỆU
############################################################
Luồng: DataSource → store → UI. UI KHÔNG BAO GIỜ import trực tiếp một DataSource.

1) Giao diện chung của mọi nguồn dữ liệu:
   createSource(options) → {
     connect(onMessage, onStatus),   // onStatus("online" | "connecting" | "offline")
     send(command),                  // trả về Promise resolve khi nhận ack
     disconnect()
   }
2) Chọn nguồn bằng tham số URL:
   ?source=mock (mặc định) | ?source=ws&url=ws://localhost:8765
   ?scenario=normal|idle|video|hot|offline|timerDone  (chỉ cho mock)
   ?debug=1  → hiện bảng debug nhỏ góc dưới để ép trạng thái (linh vật, offline, nóng…)
3) store: một object state, mỗi loại message cập nhật đúng nhánh của nó;
   subscribe(selector, callback) chỉ gọi callback khi giá trị được chọn thay đổi.
4) Thao tác của người dùng: UI gọi store.dispatch(command). Store áp dụng "lạc quan"
   (cập nhật giao diện ngay), gửi qua source, nếu ack lỗi thì hoàn tác.
   Thanh trượt gửi throttle 80ms trong khi kéo và gửi giá trị cuối khi thả.
5) Mất kết nối: giữ số liệu cuối, hiện lớp phủ mờ + chữ "Đang kết nối lại…", linh vật
   chuyển trạng thái "mất kết nối". websocket.js tự kết nối lại với backoff 1s → 2s → 5s (tối đa).

Định dạng message (ghi lại đầy đủ trong docs/protocol.md):

PC → điện thoại:
{ "type":"hello",  "host":"My-PC", "protocol":1 }
{ "type":"stats",  "cpu":{"load":24,"temp":52}, "ram":{"usedGB":9.9,"totalGB":16},
                   "net":{"downMBps":12.4,"upMBps":0.8}, "uptimeSec":18720 }
{ "type":"media",  "available":true, "kind":"music|video", "source":"Spotify",
                   "sources":["Spotify","Chrome"], "title":"Better Days",
                   "artist":"Imagine Dragons", "artUrl":null, "state":"playing|paused|stopped",
                   "positionSec":84, "durationSec":217 }
{ "type":"audio",  "volume":70, "muted":false, "brightness":60,   // brightness null = không hỗ trợ
                   "micMuted":true, "output":"hp", "outputs":[{"id":"hp","name":"Tai nghe"},
                   {"id":"spk","name":"Loa"}] }
{ "type":"timer",  "state":"idle|running|paused|done", "durationSec":1800,
                   "remainingSec":1453, "onDone":"bell|stopMedia|sleep|shutdown",
                   "fadeVolume":true }
{ "type":"ack",    "id":"<id của command>", "ok":true, "error":null }

Điện thoại → PC:
{ "type":"cmd", "id":"<uuid>", "action":"<tên>", "value":<tùy action> }
actions: media.playPause, media.prev, media.next, media.seek(sec), media.selectSource(name),
         audio.setVolume(0–100), audio.toggleMute, audio.setBrightness(0–100),
         audio.toggleMic, audio.setOutput(id),
         system.screenshot, system.fullscreen, system.lock, system.power("sleep|restart|shutdown"),
         app.launch("browser"),
         timer.start(sec), timer.pause, timer.resume, timer.reset, timer.addSec(60),
         timer.setOnDone(value), timer.setFade(bool)

Hẹn giờ chạy ở PC (để máy vẫn ngủ hoặc tắt đúng giờ dù điện thoại mất kết nối); UI chỉ hiển thị
và tự nội suy giây giữa 2 lần cập nhật. "Bấm giờ" và "Màn hình tối" là tính năng cục bộ của
điện thoại, không gửi lên PC.

mock.js phải giả lập sát thực tế: CPU, mạng đi ngẫu nhiên có quán tính (random walk), nhạc chạy
tiến độ và tự sang bài, hẹn giờ đếm ngược, phản hồi đúng mọi command (kèm ack, trễ 50–150ms),
và các scenario ở mục C.2.

############################################################
D. VUỐT NGANG GIỮA CÁC TRANG
############################################################
- Container cuộn ngang với scroll-snap-type: x mandatory; mỗi trang rộng 100vw, cao 100dvh;
  ẩn thanh cuộn; overscroll-behavior: contain.
- Chấm chỉ báo cập nhật theo trang đang hiển thị (IntersectionObserver); bấm chấm để chuyển.
- Trên máy tính: kéo chuột để vuốt (pointer events, có quán tính rồi snap), phím ← → để chuyển.
- Thanh trượt dọc, vòng hẹn giờ, nút giữ: đặt touch-action: none và dùng pointer capture để
  thao tác KHÔNG kích hoạt vuốt trang.
- Nhớ trang cuối cùng (localStorage, bọc try/catch).

############################################################
E. THIẾT KẾ CHUNG
############################################################
Màu (chỉ dùng các biến này):
  --bg #000000 · --card #121212 · --text #E6E6E6 · --text-2 #8C8C8C · --line #3A3A3A
  --accent #8AB4F8 · --warn #D9A55B · --danger #D96C6C · --placeholder #2A2A2A
Quy tắc: gần như đơn sắc; màu nhấn chỉ cho phần lấp đầy/tiến trình/lựa chọn đang chọn/công tắc
bật/chấm trang; vàng/đỏ chỉ khi vượt ngưỡng hoặc trạng thái nguy hiểm. Card bo góc 16px,
không viền, không bóng. Font không chân, chữ số tabular. Icon nét đơn sắc, không logo hãng.
Chữ nhỏ nhất 12px. Vùng chạm tối thiểu 48px.
Ngưỡng (cấu hình được trong một file config): CPU temp ≥ 80°C cảnh báo, ≥ 90°C nguy hiểm.

Thanh trạng thái (mọi trang): giờ bên trái · tên máy ở giữa · chấm + "Online" bên phải.
Trang Đồng hồ không hiện giờ ở thanh trạng thái. Chạm vào thanh trạng thái = bật/tắt toàn màn hình.
Chấm chỉ báo trang nằm trong dải riêng ở đáy, không đè nội dung.

############################################################
F. NỘI DUNG 3 TRANG
############################################################
TRANG 1 – TỔNG QUAN (2 cột ~40/60)
- Trái: ô linh vật, không tiêu đề. Robot line-art bằng SVG, màu --text-2, mắt và đèn ăn-ten
  màu --accent, chiếm 60–70% chiều cao ô. Trạng thái = class CSS, mỗi trạng thái một hoạt cảnh
  keyframes nhẹ (8–12 nhịp/giây cảm giác, chỉ transform/opacity):
    idle (ngủ, "z z z" bay lên) · music (đeo tai nghe, lắc lư, nốt nhạc bay)
    video (ôm bỏng ngô) · hot (mồ hôi, vệt hơi nóng, tự quạt; viền ô --warn)
    timerDone (rung chuông) · offline (ngồi buồn, dấu "?")
  Trạng thái do UI tự suy ra từ state theo thứ tự ưu tiên:
    offline > timerDone > hot > video > music > idle.
  Dưới linh vật: 1 dòng mô tả trạng thái.
- Phải: lưới 2×2 cùng một khuôn (nhãn trên, số lớn, dòng phụ, đồ họa bám đáy; số thẳng hàng):
  CPU (% + nhiệt độ cỡ ~1/3 số lớn + sparkline 60 điểm) · RAM (% + "9.9 / 16 GB" + thanh) ·
  Mạng (↓ số lớn, ↑ dòng phụ, sparkline 60 điểm) · Thời gian bật máy ("5 giờ 12 phút", "từ 16:25").
  Sparkline vẽ bằng SVG path hoặc canvas, nét 1.5px --text-2, vùng dưới độ mờ 8%.

TRANG 2 – ĐIỀU KHIỂN
- Hàng trên (~22% chiều cao): media thu gọn: ảnh bìa nhỏ (placeholder ô --placeholder + icon nốt
  nhạc) · tên bài + nghệ sĩ · tên nguồn phát dạng chữ nhỏ (bấm để mở danh sách nguồn) ·
  thanh tiến trình ngay dưới tên bài, bấm để tua · Prev / Pause-Play (nút giữa nền --accent,
  icon pause là hai vạch đứng) / Next. Không có media: trạng thái trống gọn gàng.
- Phần dưới: lưới 6 cột × 2 hàng:
  Cột 1 ÂM LƯỢNG, cột 2 ĐỘ SÁNG: thanh trượt dọc cao 2 hàng, phần lấp đầy dâng từ dưới lên
  (--accent độ mờ 40%), mép trên là vạch --accent dày 4px, icon ở đáy, % ở trên.
  Bấm icon loa = Mute. Nếu brightness = null thì ô độ sáng hiển thị trạng thái "không hỗ trợ".
  Cột 3–6: 8 nút: Mic Off (bật → nền/icon --danger) · Loa/Tai nghe (mở danh sách thiết bị) ·
  Chụp màn hình · Toàn màn hình · Khóa máy · Nguồn (nhấn giữ 1.5s mới mở menu
  Ngủ / Khởi động lại / Tắt máy; có vòng tiến trình khi đang giữ) · Trình duyệt ·
  ô "+" viền nét đứt (để sau cho người dùng tự gán, giờ chỉ là chỗ trống).

TRANG 3 – ĐỒNG HỒ & HẸN GIỜ (2 cột ~55/45)
- Trái: giờ:phút cực lớn (weight 300–400), giây nhỏ màu --text-2; ngày "Thứ Sáu, 27 tháng 11"
  (Intl.DateTimeFormat 'vi-VN', giờ lấy từ điện thoại); 1 dòng "đang phát" nhỏ + nút play/pause.
- Phải: ô hẹn giờ:
  segmented "Hẹn giờ | Bấm giờ" · vòng tròn tiến trình (SVG, nét 8px, phần còn lại --accent,
  phần đã qua --line), giữa là thời gian còn lại lớn và "/ 30:00" nhỏ · chip 5/15/30/45/60 phút
  và "+1 phút" · nút Bắt đầu/Tạm dừng (nền --accent) + Đặt lại · segmented "Khi hết giờ":
  Chuông / Dừng nhạc / Cho máy ngủ / Tắt máy · công tắc "Giảm dần âm lượng 5 phút cuối" ·
  công tắc "Màn hình tối khi hẹn giờ" (khi bật và đang hẹn giờ: làm tối cả app, chỉ còn đồng hồ
  mờ; chạm để sáng lại 10 giây).
  Chế độ Bấm giờ: số chạy mm:ss.d, nút Bắt đầu/Dừng, Vòng, Đặt lại (chạy cục bộ).
  Khi hết giờ với "Chuông": rung nhẹ (navigator.vibrate nếu có) + linh vật timerDone.

############################################################
G. RESPONSIVE
############################################################
Lưu ý: viewport CSS thật của điện thoại khi xoay ngang thường chỉ khoảng 640–930 × 320–430 px,
không phải độ phân giải vật lý. Chiều CAO là giới hạn chính khi xoay ngang.
- Mọi kích thước (cỡ chữ, khoảng cách, bo góc) tính bằng clamp() theo vh/vmin, ví dụ cỡ số lớn
  clamp(40px, 14vh, 140px); khai báo tập trung trong tokens.css.
- Chế độ gọn khi max-height ≤ 420px: giảm khoảng cách, ẩn dòng phụ ít quan trọng
  (ví dụ "từ 16:25", "/ 30:00"), giữ nguyên số lớn và vùng chạm ≥ 48px.
- Màn hình hẹp hơn 20:9 (16:9, 16:10, 4:3 tablet): lưới tự co lại, không có phần tử bị cắt.
- Xoay dọc: mỗi trang chuyển sang bố cục một cột (các khối xếp chồng), cho phép cuộn dọc BÊN
  TRONG trang; vuốt ngang vẫn chuyển trang.
- Nội dung mỗi trang khi xoay ngang phải vừa khít, không cuộn dọc, không tràn.
Ma trận kiểm tra bắt buộc (DevTools Device Mode):
  ngang: 1600×720 · 915×412 · 851×393 · 800×360 · 640×360 · 1280×800 · 1024×768 · 1920×1080
  dọc:   412×915 · 360×800

############################################################
H. TIỆN ÍCH CHO THIẾT BỊ CHẠY 24/7
############################################################
- Screen Wake Lock API khi khả dụng (cần secure context: localhost hoặc https); xin lại sau
  visibilitychange; lỗi thì bỏ qua im lặng.
- Chống lưu ảnh màn OLED: mỗi 3 phút dịch toàn bộ nội dung 1–2px theo vòng tròn nhỏ.
- manifest để "Thêm vào màn hình chính" chạy toàn màn hình, khóa ngang.

############################################################
I. TIÊU CHÍ HOÀN THÀNH
############################################################
- Mở bằng http.server, mặc định chạy với mock, cả 3 trang có dữ liệu chuyển động.
- Vuốt/kéo chuột/phím mũi tên đều chuyển trang; kéo thanh trượt không làm chuyển trang.
- Mọi nút gửi đúng command (in ra console khi ?debug=1) và UI phản hồi qua ack của mock.
- ?scenario=offline, hot, video, idle, timerDone đều hiển thị đúng trạng thái.
- Không có phần tử bị cắt/tràn ở toàn bộ ma trận kích thước mục G.
- Đổi sang ?source=ws&url=... không cần sửa file UI nào.
- Kèm README (cách chạy, cách test, cách thêm nguồn dữ liệu) và docs/protocol.md.

Làm theo thứ tự: tokens + pager + khung 3 trang với ô trống → store + mock + protocol →
từng trang → linh vật → responsive theo ma trận → tiện ích mục H → README/docs.
Sau mỗi bước, báo lại những gì đã xong và cách kiểm tra.
