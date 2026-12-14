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

  /** Lời bài hát: hiện câu sớm hơn mốc thời gian bấy nhiêu giây (bù độ trễ đọc + nội suy vị trí) */
  lyricLeadSec: 0.25,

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

  /** Hẹn giờ */
  /** Chip khi chưa chạy (phút); số phút khác: kéo quanh vòng (1–60) */
  timerPresetsMin: Object.freeze([15, 30, 60]),
  /** Chip khi đang chạy: cộng thêm (phút) */
  timerAddMin: Object.freeze([1, 5, 10]),
  defaultTimerSec: 30 * 60,

  /** Pomodoro (chạy ở PC). Chip khi chưa chạy = các bộ thời lượng (phút); số lượt tập trung trước nghỉ dài. */
  pomodoro: Object.freeze({
    presets: Object.freeze([
      Object.freeze({ focus: 25, short: 5, long: 15 }),
      Object.freeze({ focus: 50, short: 10, long: 20 }),
      Object.freeze({ focus: 90, short: 20, long: 30 }),
    ]),
    rounds: 4,
    /** Chip khi đang chạy: cộng thêm (phút); chip thứ ba là "Skip" */
    addMin: Object.freeze([1, 5]),
    /** Hết pha thì tự chạy pha kế (đổi được trong menu ⚙) */
    autoStart: true,
  }),

  /** Màn hình chờ (tab cuối — bộ sưu tập) */
  screensaver: Object.freeze({
    fps: 45,
    hintMs: 5000,
    /** Âm thanh môi trường (mưa, gió, sấm, bão tuyết…) của hoạt cảnh xe / tàu */
    ambience: Object.freeze({
      volume: 0.8, // 0–1
      thunderGapMs: 1700, // hai tiếng sấm cách nhau ít nhất
      engineVolume: 0.35, // tiếng động cơ / đoàn tàu, so với các lớp mùa / thời tiết (0–1)
    }),
    /** Hoạt cảnh xe / tàu: mỗi chặng (mùa + thời tiết + địa hình) kéo dài bấy nhiêu giây ở tốc độ gốc,
     *  chuyển chặng pha trộn mượt trong khoảng 2 × stageFadeSec giây */
    journey: Object.freeze({ stageSec: 300, stageFadeSec: 4 }),
  }),

  /** Bể cá (trong bộ sưu tập màn hình chờ): số cá tự theo diện tích màn hình trong khoảng [fishMin, fishMax] */
  aquarium: Object.freeze({
    fps: 30, // máy yếu: giảm xuống 20
    fishMin: 5,
    fishMax: 12,
    hintMs: 6000, // dòng "Tap to feed" ẩn sau bấy nhiêu ms
  }),

  /** Màn hình tối khi hẹn giờ: chạm để sáng lại trong ... */
  dimWakeMs: 10000,

  /** Màn cảm ứng: lần chạm đầu tiên tự vào toàn màn hình (mỗi lần tải trang) */
  autoFullscreen: true,

  /** Chống lưu ảnh màn OLED */
  burnInIntervalMs: 3 * 60 * 1000,
  burnInRadiusPx: 2,

  /** Ô Disk hiện tối đa bấy nhiêu ổ cùng lúc; chạm ô để xem hết và chọn ổ nào được hiện */
  diskRowsMax: 3,

  storageKeys: Object.freeze({
    page: 'ssc.page',
    disks: 'ssc.disks', // id (điểm mount) các ổ được chọn hiện trên ô Disk
    screensaver: 'ssc.screensaver', // màn hình chờ đang chọn ở tab cuối
    ambienceMuted: 'ssc.ambienceMuted', // tắt âm thanh môi trường của màn hình chờ
    music: 'ssc.music', // bài nhạc đang chọn ở tab màn hình chờ { playlist, track }
    dimDuringTimer: 'ssc.dimDuringTimer',
    timerMode: 'ssc.timerMode',
    pomodoroPreset: 'ssc.pomodoroPreset', // chỉ số bộ thời lượng đang chọn
    pomodoroAuto: 'ssc.pomodoroAuto', // tự chạy pha kế (cho phiên sau)
    clockOnly: 'ssc.clockOnly',
    mediaExpanded: 'ssc.mediaExpanded',
    birthdays: 'ssc.birthdays', // sinh nhật thêm trên lịch (chỉ lưu trên điện thoại)
    adbSelected: 'ssc.adb.selected', // serial các thiết bị Android đang chọn
    adbCommands: 'ssc.adb.commands', // lệnh adb shell gần đây
    adbWifi: 'ssc.adb.wifi', // Wi-Fi điền lần trước { ssid, password, security }
    adbUrl: 'ssc.adb.url',
    adbConnect: 'ssc.adb.connect', // ip:port lần trước
  }),

  /** Trang Thiết bị Android (adb trên PC) */
  adb: Object.freeze({
    /** Wi-Fi điền sẵn trong hộp "Kết nối Wi-Fi" (lần sau dùng giá trị người dùng nhập gần nhất) */
    wifiDefault: Object.freeze({ ssid: 'Datalogic-RD01', password: 'Mc2Sol25!!', security: 'wpa2' }),
    /** lệnh mẫu trong hộp "Chạy lệnh" */
    presets: Object.freeze([
      'getprop ro.build.display.id',
      'dumpsys battery | grep level',
      'logcat -c',
      'pm list packages -3',
      'settings put system screen_off_timeout 1800000',
      'cmd wifi status | head -4',
      'df -h /data',
      'uptime',
    ]),
    recentKept: 8,
    jobsKept: 10,
  }),
});
