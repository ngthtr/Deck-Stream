// config.js — các thông số có thể chỉnh mà không phải sửa mã giao diện.

export const CONFIG = Object.freeze({
  /** Ngưỡng cảnh báo (vàng) / nguy hiểm (đỏ) */
  thresholds: Object.freeze({
    cpuTemp: Object.freeze({ warn: 80, danger: 90 }), // °C
    gpuTemp: Object.freeze({ warn: 80, danger: 90 }), // °C
    diskUsed: Object.freeze({ warn: 90, danger: 95 }), // % dung lượng đã dùng
  }),

  /** Số điểm của sparkline (mỗi điểm = 1 bản tin stats) */
  historyLength: 60,

  /** Âm lượng: tăng vượt mức này (%) phải xác nhận; đồng ý thì được tăng tiếp cho tới khi âm lượng
   *  hạ lại ≤ mức này. null = tắt tính năng. */
  volumeConfirmAbove: 20,

  /** Thanh trượt: gửi tối đa 1 lệnh / 80ms trong khi kéo */
  sliderThrottleMs: 80,

  /** WebSocket */
  defaultWsUrl: 'ws://localhost:8765',
  ackTimeoutMs: 5000,
  reconnectDelaysMs: Object.freeze([1000, 2000, 5000]),
  /** Không nhận được message nào trong khoảng này → coi như mất kết nối */
  staleAfterMs: 10000,

  /** Sóng âm (trang Điều khiển) */
  /** Ô tốc độ gõ (trang Điều khiển). WPM = số lần nhấn / 5 mỗi phút (gồm cả Backspace). */
  typing: Object.freeze({
    fps: 30,
    windowSec: 10, // dải vạch hiển thị bấy nhiêu giây gần nhất
    /** Cửa sổ trượt tính tốc độ: mỗi phím được tính dần vào trong riseSec, giữ nguyên tới holdSec rồi
     *  giảm êm về 0 tại endSec → ngừng gõ thì tốc độ về đúng 0 sau endSec. Dài hơn = êm hơn, chậm hơn. */
    kernel: Object.freeze({ riseSec: 0.2, holdSec: 0.8, endSec: 1.4 }),
    minScaleWpm: 60, // trục dọc tối thiểu; gõ nhanh hơn thì tự giãn
    idleSec: 2, // không gõ bấy nhiêu giây → "Idle"
    /** Màu theo tốc độ (WPM): từ mức `at` trở lên dùng biến màu `color` — chỉ 3 tông */
    tiers: Object.freeze([
      Object.freeze({ at: 0, color: '--type-1' }),
      Object.freeze({ at: 35, color: '--type-2' }),
      Object.freeze({ at: 70, color: '--type-3' }),
    ]),
  }),
  viz: Object.freeze({
    fps: 30, // vẽ tối đa bấy nhiêu khung/giây (máy yếu: giảm xuống 20)
    barMinPx: 12, // bề rộng tối thiểu một cột (gồm khe) → số cột tự theo bề rộng ô
    barsMax: 32,
    segMinPx: 7, // chiều cao tối thiểu một đốt LED (gồm khe)
    segsMax: 16,
    /** Dữ liệu thật từ PC cũ hơn bấy nhiêu ms → chuyển sang sóng giả lập */
    staleMs: 1500,
    /** Màu theo độ cao: từ mức `at` (0–1) trở lên dùng biến màu `color` */
    tiers: Object.freeze([
      Object.freeze({ at: 0, color: '--viz-1' }),
      Object.freeze({ at: 0.5, color: '--viz-2' }),
      Object.freeze({ at: 0.72, color: '--viz-3' }),
      Object.freeze({ at: 0.88, color: '--viz-4' }),
    ]),
  }),

  /** Lịch (trang Đồng hồ) */
  calendar: Object.freeze({
    /**
     * Ngày nghỉ lễ chính thức của Việt Nam (Bộ luật Lao động 2019, Điều 112).
     * solar / lunar: "MM-DD" (dương / âm lịch). from / to: số ngày trước / sau ngày chính
     * (Tết: 30 Tết → mùng 4 = 5 ngày). off: false → chỉ tô nhẹ, không tính là ngày nghỉ, không đếm ngược.
     */
    holidays: Object.freeze([
      Object.freeze({ name: "New Year's Day", solar: '01-01' }),
      Object.freeze({ name: 'Tết (Lunar New Year)', lunar: '01-01', from: -1, to: 3 }),
      Object.freeze({ name: "Hung Kings' Day", lunar: '03-10' }),
      Object.freeze({ name: 'Reunification Day', solar: '04-30' }),
      Object.freeze({ name: 'Labour Day', solar: '05-01' }),
      Object.freeze({ name: 'National Day', solar: '09-02' }),
    ]),
    /**
     * Ngày nghỉ thêm / nghỉ bù Chính phủ công bố từng năm (vd. ngày liền kề Quốc khánh, Tết kéo dài):
     * { date: 'YYYY-MM-DD', name: '...' }
     */
    extraDaysOff: Object.freeze([]),
  }),

  /** Lịch họp (trang Meetings) */
  meetings: Object.freeze({
    /** Nhắc trước giờ họp bao nhiêu phút (0 = lúc bắt đầu). Bỏ qua họp đã huỷ / đã từ chối / cả ngày. */
    remindMin: Object.freeze([5, 0]),
    /** Thông báo tự ẩn sau giờ bắt đầu bấy nhiêu phút (nếu chưa chạm để tắt) */
    alertHoldMin: 3,
  }),

  /** Nút Nguồn: giữ bao lâu mới mở menu */
  holdMs: 1500,

  /** Hẹn giờ */
  /** Chip khi chưa chạy (phút); số phút khác: kéo quanh vòng (1–60) */
  timerPresetsMin: Object.freeze([15, 30, 60]),
  /** Chip khi đang chạy: cộng thêm (phút) */
  timerAddMin: Object.freeze([1, 5, 10]),
  defaultTimerSec: 30 * 60,

  /** Màn hình tối khi hẹn giờ: chạm để sáng lại trong ... */
  dimWakeMs: 10000,

  /** Màn cảm ứng: lần chạm đầu tiên tự vào toàn màn hình (mỗi lần tải trang) */
  autoFullscreen: true,

  /** Chống lưu ảnh màn OLED */
  burnInIntervalMs: 3 * 60 * 1000,
  burnInRadiusPx: 2,

  /** Ô Disk hiện tối đa bấy nhiêu ổ cùng lúc; thừa thì "+N", chạm ô để xem hết */
  diskRowsMax: 3,

  storageKeys: Object.freeze({
    page: 'ssc.page',
    dimDuringTimer: 'ssc.dimDuringTimer',
    timerMode: 'ssc.timerMode',
    clockOnly: 'ssc.clockOnly',
    birthdays: 'ssc.birthdays',
    meetingAlerts: 'ssc.meetingAlerts', // các lần nhắc họp đã hiện (để tải lại trang không nhắc lại) // sinh nhật thêm trên lịch (chỉ lưu trên điện thoại)
  }),
});
