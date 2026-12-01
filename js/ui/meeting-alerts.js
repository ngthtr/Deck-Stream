// meeting-alerts.js — nhắc họp trên MỌI trang: thông báo nổi ở đầu màn hình + rung.
// Nhắc trước CONFIG.meetings.remindMin phút (mặc định 5 phút và lúc bắt đầu); bỏ qua họp đã huỷ,
// đã từ chối, cả ngày. Chạm để tắt; tự ẩn sau giờ bắt đầu alertHoldMin phút.
// Lần nhắc đã hiện được nhớ trong localStorage → tải lại trang không nhắc lại.
// Kiểm tra mỗi 10 giây (chỉ khi trang đang hiển thị) và ngay khi lịch đổi.

import { CONFIG } from '../config.js';
import { icon, setText, storage, vibrate } from './dom.js';
import { createTicker } from './ticker.js';
import { isRealMeeting, hm } from '../calendar/meetings.js';

/**
 * @param {HTMLElement} app  #app
 * @param {ReturnType<import('../data/store.js').createStore>} store
 */
export function mountMeetingAlerts(app, store) {
  const cfg = CONFIG.meetings;
  const key = CONFIG.storageKeys.meetingAlerts;
  const el = document.createElement('div');
  el.className = 'mtalert';
  el.setAttribute('role', 'alert');
  el.innerHTML = icon('calendar') +
    '<div class="mtalert__body"><div class="mtalert__title"></div><div class="mtalert__sub"></div></div>' +
    '<span class="mtalert__x" aria-hidden="true">×</span>';
  document.body.appendChild(el);
  const titleEl = el.querySelector('.mtalert__title');
  const subEl = el.querySelector('.mtalert__sub');

  let items = [];
  let shown = null; // { m, until }
  /** id:start:phút → epoch giây lúc nhắc (dọn bớt mục cũ hơn 1 ngày) */
  let fired = storage.get(key, {}) || {};

  function hide() {
    shown = null;
    el.classList.remove('is-on');
  }
  el.addEventListener('click', hide);

  function check() {
    const now = Date.now() / 1000;
    if (shown && now >= shown.until) hide();
    if (shown) setTitle(shown.m, now); // "Meeting in 4 min" → "3 min" → "starting now"
    let pick = null;
    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      if (!isRealMeeting(m)) continue;
      for (let j = 0; j < cfg.remindMin.length; j++) {
        const before = cfg.remindMin[j] * 60;
        const k = m.id + ':' + m.start + ':' + cfg.remindMin[j];
        if (fired[k]) continue;
        // cửa sổ nhắc: từ (giờ họp − before) tới giờ họp; nhắc "lúc bắt đầu" kéo dài tới hết thời gian giữ
        const from = m.start - before;
        const to = before > 0 ? m.start : m.start + cfg.alertHoldMin * 60;
        if (now >= from && now < to && (!pick || m.start < pick.m.start || before < pick.before)) {
          pick = { m, before, k };
        }
      }
    }
    if (!pick) return;
    // cùng lúc nhiều mốc của một cuộc (vd. tải trang lúc còn 2 phút): chỉ nhắc mốc gần nhất, đánh dấu cả mốc xa hơn
    cfg.remindMin.forEach((mn) => {
      if (mn * 60 >= pick.before) fired[pick.m.id + ':' + pick.m.start + ':' + mn] = Math.floor(now);
    });
    prune(now);
    storage.set(key, fired);
    show(pick.m, now);
  }

  function setTitle(m, now) {
    const mins = Math.ceil((m.start - now) / 60);
    setText(titleEl, mins <= 0 ? (now < m.start + 60 ? 'Meeting starting now' : 'Meeting started') : 'Meeting in ' + mins + ' min');
  }

  function show(m, now) {
    setTitle(m, now);
    setText(subEl, m.subject + ' · ' + hm(m.start) + '–' + hm(m.end));
    shown = { m, until: m.start + cfg.alertHoldMin * 60 };
    el.classList.add('is-on');
    vibrate([220, 120, 220]);
  }

  function prune(now) {
    Object.keys(fired).forEach((k) => {
      if (fired[k] < now - 86400) delete fired[k];
    });
  }

  store.subscribe((s) => s.meetings, (v) => {
    items = (v && v.items) || [];
    check();
  });
  const ticker = createTicker(check, 10000);
  ticker.set(true);
}
