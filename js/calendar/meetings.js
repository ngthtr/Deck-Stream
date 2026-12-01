// meetings.js — hàm thuần cho lịch họp (dùng chung bởi trang Meetings và phần nhắc họp).
// Thời gian trong message "meetings" là epoch GIÂY.

/** Cuộc họp "thật" để đếm ngược / nhắc: bỏ họp đã huỷ, đã từ chối, sự kiện cả ngày, lịch "free". */
export function isRealMeeting(m) {
  return !!m && !m.cancelled && !m.allDay && m.response !== 'declined' && m.showAs !== 'free';
}

/**
 * Cuộc họp đang diễn ra (nếu có) và cuộc họp kế tiếp.
 * @param {import('../data/protocol.js').Meeting[]} items
 * @param {number} nowSec
 * @returns {{ current: object|null, next: object|null }}
 */
export function currentAndNext(items, nowSec) {
  let current = null;
  let next = null;
  for (let i = 0; i < (items || []).length; i++) {
    const m = items[i];
    if (!isRealMeeting(m) || m.end <= nowSec) continue;
    if (m.start <= nowSec) {
      if (!current || m.start > current.start) current = m; // chồng giờ → cuộc vừa bắt đầu sau cùng
    } else if (!next || m.start < next.start) {
      next = m;
    }
  }
  return { current, next };
}

/** "in 14 min" / "in 2 h 05 min" / "tomorrow 09:00" / "Wed 09:00" */
export function fmtUntil(startSec, nowSec) {
  const min = Math.max(0, Math.ceil((startSec - nowSec) / 60));
  if (min < 1) return 'now';
  if (min < 60) return 'in ' + min + ' min';
  if (min < 12 * 60) return 'in ' + Math.floor(min / 60) + ' h ' + pad2(min % 60) + ' min';
  return dayLabel(startSec, nowSec, true) + ' ' + hm(startSec);
}

/** "09:00" theo giờ điện thoại */
export function hm(sec) {
  const d = new Date(sec * 1000);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

let wdFmt = null;
let dayFmt = null;
/** "Today" / "Tomorrow" / "Wed, Dec 3" (lower=true → "today", "tomorrow", "Wed") */
export function dayLabel(sec, nowSec, lower) {
  const d = new Date(sec * 1000);
  const n = new Date(nowSec * 1000);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) -
    new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 86400000);
  if (diff === 0) return lower ? 'today' : 'Today';
  if (diff === 1) return lower ? 'tomorrow' : 'Tomorrow';
  if (lower) {
    if (!wdFmt) wdFmt = safeFmt({ weekday: 'short' });
    return wdFmt.format(d);
  }
  if (!dayFmt) dayFmt = safeFmt({ weekday: 'short', month: 'short', day: 'numeric' });
  return dayFmt.format(d);
}

function safeFmt(o) {
  try {
    return new Intl.DateTimeFormat('en-US', o);
  } catch (e) {
    return { format: (x) => x.toDateString() };
  }
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}
