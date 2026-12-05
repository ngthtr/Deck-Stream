// selectors.js — các hàm thuần đọc/suy ra từ state (dùng chung cho store và UI).

/** Đồng hồ đơn điệu dùng để đóng dấu thời điểm nhận dữ liệu (_at). */
export const now = () => performance.now();

/** Số giây còn lại của hẹn giờ, nội suy giữa 2 lần PC cập nhật. */
export function timerRemaining(timer, at) {
  if (!timer) return 0;
  const r = Math.max(0, timer.remainingSec || 0);
  if (timer.state !== 'running') return r;
  return Math.max(0, r - ((at == null ? now() : at) - (timer._at || 0)) / 1000);
}

/** Pha kế tiếp của pomodoro: focus → short (long sau lượt cuối) → focus lượt sau. */
export function pomodoroNext(p) {
  if (p.phase === 'focus') return { phase: p.round >= p.rounds ? 'long' : 'short', round: p.round };
  return { phase: 'focus', round: p.phase === 'long' ? 1 : p.round + 1 };
}

/** Thời lượng (giây) của một pha theo cấu hình pomodoro. */
export const pomodoroPhaseSec = (p, phase) => p[(phase || p.phase) + 'Sec'] || 0;

/** Vị trí phát hiện tại (giây), nội suy khi đang phát. */
export function mediaPosition(media, at) {
  if (!media || !media.available) return 0;
  let p = media.positionSec || 0;
  if (media.state === 'playing') p += ((at == null ? now() : at) - (media._at || 0)) / 1000;
  const d = media.durationSec || 0;
  return d > 0 ? Math.min(d, Math.max(0, p)) : Math.max(0, p);
}

export function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (let i = 0; i < ka.length; i++) if (!Object.is(a[ka[i]], b[ka[i]])) return false;
  return true;
}

/** Mức cảnh báo theo ngưỡng: '' | 'warn' | 'danger' */
export function level(value, t) {
  if (value == null || !t) return '';
  if (value >= t.danger) return 'danger';
  if (value >= t.warn) return 'warn';
  return '';
}
