// format.js — định dạng số, thời gian theo kiểu Việt Nam.

export const pad2 = (n) => (n < 10 ? '0' : '') + n;

/** 84 → "1:24"; 3725 → "1:02:05" */
export function fmtDuration(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? h + ':' + pad2(m) + ':' + pad2(s) : m + ':' + pad2(s);
}

/** Đồng hồ đếm ngược: luôn mm:ss (cho phép > 60 phút: "61:00"). Làm tròn lên. */
export function fmtCountdown(sec) {
  sec = Math.max(0, Math.ceil(sec || 0));
  const m = Math.floor(sec / 60);
  return pad2(m) + ':' + pad2(sec % 60);
}

/** Bấm giờ: mm:ss.d (quá 1 giờ: h:mm:ss.d) */
export function fmtStopwatch(ms) {
  const totalDs = Math.floor(ms / 100);
  const d = totalDs % 10;
  const totalS = Math.floor(totalDs / 10);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  if (totalM >= 60) return Math.floor(totalM / 60) + ':' + pad2(totalM % 60) + ':' + pad2(s) + '.' + d;
  return pad2(totalM) + ':' + pad2(s) + '.' + d;
}

/** Số có 1 chữ số thập phân khi nhỏ, số nguyên khi lớn: 0.8, 12.4, 128 */
export function fmtRate(v) {
  if (v == null || isNaN(v)) return '--';
  if (v >= 100) return String(Math.round(v));
  return (Math.round(v * 10) / 10).toFixed(1);
}

export function fmtInt(v) {
  return v == null || isNaN(v) ? '--' : String(Math.round(v));
}

/** Thời gian bật máy → { parts: [[số, đơn vị], ...] } ("5 giờ 12 phút", "2 ngày 3 giờ") */
export function uptimeParts(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return [[d, 'd'], [h, 'h']];
  if (h > 0) return [[h, 'h'], [m, 'min']];
  return [[m, 'min']];
}

export function fmtClock(date) {
  return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
}

let dateFmt = null;
/** "Thứ Sáu, 27 tháng 11" — theo giờ điện thoại */
export function fmtDate(date) {
  if (!dateFmt) {
    try {
      dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
    } catch (e) {
      dateFmt = { format: (d) => d.toDateString() };
    }
  }
  const s = dateFmt.format(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Thời điểm bật máy: "từ 16:25" / "từ hôm qua 16:25" / "từ 25/11 16:25" */
export function fmtSince(bootDate, now) {
  const t = fmtClock(bootDate);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = bootDate.getTime();
  if (b >= startOfToday) return 'since ' + t;
  if (b >= startOfToday - 86400000) return 'since yesterday ' + t;
  return 'since ' + (bootDate.getMonth() + 1) + '/' + bootDate.getDate() + ' ' + t;
}

/** Tên các pha pomodoro */
export const POMODORO_LABEL = Object.freeze({ focus: 'Focus', short: 'Short break', long: 'Long break' });

/** "Focus 2/4" · "Short break" · "Long break" */
export function fmtPomodoroPhase(p) {
  return p.phase === 'focus' ? POMODORO_LABEL.focus + ' ' + p.round + '/' + p.rounds : POMODORO_LABEL[p.phase] || '';
}
