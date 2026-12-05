// dim.js — "Màn hình tối khi hẹn giờ" (tính năng cục bộ của điện thoại).
// Khi công tắc bật VÀ hẹn giờ đang chạy: sau 10 giây không chạm, làm tối cả app,
// chỉ còn đồng hồ mờ. Chạm → sáng lại 10 giây rồi tối tiếp.

import { CONFIG } from '../config.js';
import { timerRemaining } from '../data/selectors.js';
import { refs, setText } from './dom.js';
import { fmtClock, fmtCountdown, fmtPomodoroPhase } from './format.js';
import { createTicker } from './ticker.js';
import { isSheetOpen } from './components/sheet.js';

/**
 * @param {HTMLElement} el  #dim
 * @param {ReturnType<import('../data/store.js').createStore>} store
 */
export function mountDim(el, store) {
  const r = refs(el);
  let wanted = false; // điều kiện bật
  let on = false; // đang tối
  let wakeTimer = 0;
  let timer = null;

  function render() {
    setText(r.clock, fmtClock(new Date()));
    const running = !!timer && timer.state === 'running';
    const label = running && timer.pomodoro ? fmtPomodoroPhase(timer.pomodoro) + ' · ' : 'Remaining ';
    setText(r.timer, running ? label + fmtCountdown(timerRemaining(timer)) : '');
  }
  const ticker = createTicker(render, 1000, { align: true });

  function setOn(v) {
    if (v === on) return;
    on = v;
    el.classList.toggle('is-on', v);
    el.setAttribute('aria-hidden', String(!v));
    ticker.set(v);
  }

  function arm() {
    clearTimeout(wakeTimer);
    if (!wanted) return;
    wakeTimer = setTimeout(() => {
      if (wanted && !isSheetOpen()) setOn(true);
      else arm();
    }, CONFIG.dimWakeMs);
  }

  // Bất kỳ lần chạm nào cũng "đánh thức" và hẹn tối lại sau 10 giây
  window.addEventListener(
    'pointerdown',
    () => {
      if (!wanted) return;
      arm();
    },
    { capture: true, passive: true }
  );
  // Chạm lên lớp tối: chỉ để làm sáng, không lọt xuống nút bên dưới
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    setOn(false);
    arm();
  });
  el.addEventListener('click', (e) => e.stopPropagation());

  store.subscribe(
    (s) => ({ enabled: !!s.local.dimDuringTimer, running: !!(s.timer && s.timer.state === 'running'), timer: s.timer }),
    (v) => {
      timer = v.timer;
      const w = v.enabled && v.running;
      if (w !== wanted) {
        wanted = w;
        if (w) arm();
        else {
          clearTimeout(wakeTimer);
          setOn(false);
        }
      }
      if (on) render();
    },
    { equal: (a, b) => !!b && a.enabled === b.enabled && a.running === b.running && a.timer === b.timer }
  );
}
