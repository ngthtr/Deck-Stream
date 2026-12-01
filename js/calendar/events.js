// events.js — ngày lễ (CONFIG.calendar) + sinh nhật → các "sự kiện" theo ngày dương lịch.
//
//   dayMarks(from, to, birthdays)   → Map "YYYY-MM-DD" → [{kind, name, off}]   (tô màu ô lịch)
//   upcoming(today, birthdays, n)   → n sự kiện gần nhất: [{kind, name, start: Date, days}]
//
// kind: 'holiday' (ngày nghỉ lễ) | 'birthday'. Ngày lễ âm lịch đổi ra dương lịch theo từng năm;
// sinh nhật âm lịch rơi vào ngày 30 mà tháng đó chỉ có 29 ngày → lấy ngày 29.

import { CONFIG } from '../config.js';
import { lunarToSolar, lunarMonthLength } from './lunar.js';

const DAY_MS = 86400000;

export function dateKey(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function pad(n) {
  return n < 10 ? '0' + n : String(n);
}
/** Nửa đêm (giờ địa phương) của ngày chứa d */
export function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
/** Số ngày lịch giữa hai nửa đêm (an toàn với giờ mùa hè) */
export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
}

function parseMD(s) {
  const p = String(s).split('-');
  return { m: +p[0], d: +p[1] };
}

/** Ngày dương của ngày âm (d, m) trong năm âm ly; ngày 30 không có → 29 */
function lunarDate(d, m, ly) {
  const len = d > 29 ? lunarMonthLength(m, ly, false) : 30;
  const s = lunarToSolar(Math.min(d, len), m, ly, false);
  return s ? new Date(s.year, s.month - 1, s.day) : null;
}

/**
 * Mọi lần diễn ra của ngày lễ + sinh nhật có liên quan tới các năm dương [y0, y1].
 * @returns {{kind:string, name:string, off:boolean, start:Date, length:number}[]}
 */
function occurrences(y0, y1, birthdays) {
  const out = [];
  const cal = CONFIG.calendar;
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    cal.holidays.forEach((h) => {
      let base = null;
      if (h.solar) {
        const md = parseMD(h.solar);
        base = new Date(y, md.m - 1, md.d);
      } else if (h.lunar) {
        const md = parseMD(h.lunar);
        base = lunarDate(md.d, md.m, y);
      }
      if (!base) return;
      const from = h.from || 0;
      const to = h.to || 0;
      out.push({ kind: 'holiday', name: h.name, off: h.off !== false, start: addDays(base, from), length: to - from + 1 });
    });
    (birthdays || []).forEach((b) => {
      const start = b.lunar ? lunarDate(b.day, b.month, y) : validSolar(y, b.month, b.day);
      if (start) out.push({ kind: 'birthday', name: b.name, off: false, start, length: 1, id: b.id });
    });
  }
  (cal.extraDaysOff || []).forEach((x) => {
    const p = String(x.date).split('-');
    out.push({ kind: 'holiday', name: x.name, off: true, start: new Date(+p[0], +p[1] - 1, +p[2]), length: 1 });
  });
  return out;
}

/** Sinh nhật 29/2: năm không nhuận → 28/2 */
function validSolar(y, m, d) {
  const last = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(d, last));
}

/** Đánh dấu từng ngày trong [from, to] */
export function dayMarks(from, to, birthdays) {
  const map = new Map();
  occurrences(from.getFullYear(), to.getFullYear(), birthdays).forEach((o) => {
    for (let i = 0; i < o.length; i++) {
      const d = addDays(o.start, i);
      if (d < from || d > to) continue;
      const k = dateKey(d);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push({ kind: o.kind, name: o.name, off: o.off, id: o.id });
    }
  });
  return map;
}

/** n sự kiện gần nhất tính từ hôm nay (đang diễn ra → days = 0) */
export function upcoming(today, birthdays, n) {
  const t = startOfDay(today);
  const y = t.getFullYear();
  const list = occurrences(y, y + 1, birthdays)
    .filter((o) => o.kind === 'birthday' || o.off)
    .map((o) => ({
      kind: o.kind,
      name: o.name,
      start: o.start,
      days: Math.max(0, daysBetween(t, o.start)),
      end: addDays(o.start, o.length - 1),
    }))
    .filter((o) => o.end >= t)
    .sort((a, b) => a.start - b.start || (a.kind === 'holiday' ? -1 : 1));
  return list.slice(0, n);
}
