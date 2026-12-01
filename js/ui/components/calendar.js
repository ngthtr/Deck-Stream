// calendar.js — lịch tháng (tuần bắt đầu thứ Hai) có ngày âm lịch Việt Nam trong từng ô.
// Ô: số ngày dương lớn + ngày âm nhỏ (mùng 1 hiện "1/11"). Tô: hôm nay · ngày nghỉ lễ · sinh nhật.
// 42 ô dựng MỘT lần; đổi tháng / qua ngày mới chỉ cập nhật chữ + class. Tháng 4–5 tuần ẩn bớt hàng.
//
// createCalendar(el, { getMarks(from, to) → Map, onDay(date), onAdd() })
//   → { setToday(date), refresh(), goToday() }

import { icon, setText, setAttr, toggleClass } from '../dom.js';
import { solarToLunar, canChi } from '../../calendar/lunar.js';
import { dateKey, startOfDay } from '../../calendar/events.js';

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let monthFmt = null;
let dayFmt = null;

function fmtMonth(d) {
  if (!monthFmt) {
    try {
      monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
    } catch (e) {
      monthFmt = { format: (x) => (x.getMonth() + 1) + '/' + x.getFullYear() };
    }
  }
  return monthFmt.format(d);
}

/** "Tuesday, December 1, 2026" — nhãn trợ năng của ô */
function fmtDay(d) {
  if (!dayFmt) {
    try {
      dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    } catch (e) {
      dayFmt = { format: (x) => x.toDateString() };
    }
  }
  return dayFmt.format(d);
}

/**
 * @param {HTMLElement} el
 * @param {{ getMarks: (from:Date, to:Date) => Map<string, {kind:string,name:string,off:boolean}[]>,
 *           onDay: (d:Date) => void, onAdd: () => void }} opts
 */
export function createCalendar(el, opts) {
  el.classList.add('cal');
  el.innerHTML =
    '<div class="cal__head">' +
    '<button class="cal__title" type="button" data-k="title" aria-label="Back to this month"></button>' +
    '<button class="cal__nav" type="button" data-k="prev" aria-label="Previous month">' + icon('chevron-left') + '</button>' +
    '<button class="cal__nav" type="button" data-k="next" aria-label="Next month">' + icon('chevron-right') + '</button>' +
    '<button class="cal__nav cal__add" type="button" data-k="add" aria-label="Add birthday">' + icon('cake') + '</button>' +
    '</div>' +
    '<div class="cal__dow">' + DOW.map((d, i) => '<span' + (i === 6 ? ' class="is-sun"' : '') + '>' + d.charAt(0) + '</span>').join('') + '</div>' +
    '<div class="cal__grid" role="grid"></div>';

  const q = (k) => el.querySelector('[data-k="' + k + '"]');
  const titleEl = q('title');
  const grid = el.querySelector('.cal__grid');
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const c = document.createElement('div');
    c.className = 'cal__day';
    c.setAttribute('role', 'gridcell');
    c.innerHTML = '<span class="cal__n"></span><span class="cal__l"></span><span class="cal__dot"></span>';
    grid.appendChild(c);
    cells.push({ el: c, n: c.firstChild, l: c.children[1], date: null });
  }

  let today = startOfDay(new Date());
  let view = new Date(today.getFullYear(), today.getMonth(), 1);

  function render() {
    const y = view.getFullYear();
    const m = view.getMonth();
    const offset = (new Date(y, m, 1).getDay() + 6) % 7; // thứ Hai = 0
    const first = new Date(y, m, 1 - offset);
    const daysIn = new Date(y, m + 1, 0).getDate();
    const rows = Math.ceil((offset + daysIn) / 7);
    const last = new Date(y, m, 1 - offset + rows * 7 - 1);
    const marks = opts.getMarks(first, last);
    const lunarMid = solarToLunar(15, m + 1, y);
    setText(titleEl, fmtMonth(view) + ' · ' + canChi(lunarMid.year));
    setAttr(grid, 'data-rows', rows);

    for (let i = 0; i < 42; i++) {
      const c = cells[i];
      const d = new Date(y, m, 1 - offset + i);
      c.date = d;
      const hidden = i >= rows * 7;
      toggleClass(c.el, 'is-hidden', hidden);
      if (hidden) continue;
      const L = solarToLunar(d.getDate(), d.getMonth() + 1, d.getFullYear());
      setText(c.n, d.getDate());
      setText(c.l, L.day === 1 ? '1/' + L.month + (L.leap ? '*' : '') : L.day);
      const list = marks.get(dateKey(d)) || [];
      const off = list.some((x) => x.kind === 'holiday' && x.off);
      const bday = list.some((x) => x.kind === 'birthday');
      toggleClass(c.el, 'is-out', d.getMonth() !== m);
      toggleClass(c.el, 'is-today', d.getTime() === today.getTime());
      toggleClass(c.el, 'is-off', off);
      toggleClass(c.el, 'is-bday', bday);
      toggleClass(c.el, 'is-l1', L.day === 1);
      toggleClass(c.el, 'is-sun', i % 7 === 6);
      setAttr(c.el, 'aria-label', fmtDay(d) + ', lunar ' + L.day + '/' + L.month +
        (list.length ? ', ' + list.map((x) => x.name).join(', ') : ''));
    }
  }

  function shift(n) {
    view = new Date(view.getFullYear(), view.getMonth() + n, 1);
    render();
  }

  q('prev').addEventListener('click', () => shift(-1));
  q('next').addEventListener('click', () => shift(1));
  titleEl.addEventListener('click', () => api.goToday());
  q('add').addEventListener('click', () => opts.onAdd());
  grid.addEventListener('click', (e) => {
    const cellEl = e.target.closest && e.target.closest('.cal__day');
    if (!cellEl) return;
    const c = cells[cells.findIndex((x) => x.el === cellEl)];
    if (c && c.date) opts.onDay(c.date);
  });

  const api = {
    /** Qua ngày mới: đổi ô "hôm nay"; đang xem tháng cũ thì nhảy theo sang tháng mới */
    setToday(d) {
      const t = startOfDay(d);
      if (t.getTime() === today.getTime()) return;
      const sameView = view.getFullYear() === today.getFullYear() && view.getMonth() === today.getMonth();
      today = t;
      if (sameView) view = new Date(t.getFullYear(), t.getMonth(), 1);
      render();
    },
    goToday() {
      view = new Date(today.getFullYear(), today.getMonth(), 1);
      render();
    },
    refresh: render,
  };
  render();
  return api;
}
