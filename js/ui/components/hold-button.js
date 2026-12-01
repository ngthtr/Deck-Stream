// hold-button.js — nút phải nhấn giữ (mặc định 1.5s) mới kích hoạt.
// Vòng tiến trình vẽ bằng 2 nửa vòng xoay (chỉ transform) quanh icon.

import { icon, vibrate } from '../dom.js';

/**
 * @param {HTMLButtonElement} btn
 * @param {{icon: string, label: string, holdMs?: number, hint?: string, onHold: ()=>void}} opts
 */
export function createHoldButton(btn, opts) {
  const holdMs = opts.holdMs || 1500;
  btn.setAttribute('data-noswipe', '');
  btn.style.touchAction = 'none';
  btn.style.setProperty('--hold-ms', holdMs + 'ms');
  btn.innerHTML =
    '<span class="hold__icon">' +
    '<span class="hring"><span class="hring__half hring__half--l"><span class="hring__arc"></span></span>' +
    '<span class="hring__half hring__half--r"><span class="hring__arc"></span></span></span>' +
    icon(opts.icon) +
    '</span><span class="tile__label">' + opts.label + '</span>';
  const labelEl = btn.querySelector('.tile__label');
  btn.setAttribute('aria-label', opts.label + ' (press and hold)');

  let timer = 0;
  let hintTimer = 0;
  let pointerId = null;
  let fired = false;

  function start(id) {
    cancel();
    fired = false;
    pointerId = id;
    // khởi động lại hoạt cảnh
    btn.classList.remove('is-holding');
    void btn.offsetWidth;
    btn.classList.add('is-holding');
    timer = setTimeout(() => {
      timer = 0;
      fired = true;
      btn.classList.remove('is-holding');
      vibrate(20);
      opts.onHold();
    }, holdMs);
  }

  function cancel(showHint) {
    const wasHolding = !!timer;
    if (timer) clearTimeout(timer);
    timer = 0;
    pointerId = null;
    btn.classList.remove('is-holding');
    if (showHint && wasHolding && !fired && opts.hint) {
      labelEl.textContent = opts.hint;
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => (labelEl.textContent = opts.label), 1500);
    }
  }

  btn.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button > 0) return;
    try {
      btn.setPointerCapture(e.pointerId);
    } catch (err) { /* bỏ qua */ }
    start(e.pointerId);
  });
  btn.addEventListener('pointerup', (e) => {
    if (e.pointerId === pointerId) cancel(true);
  });
  btn.addEventListener('pointercancel', () => cancel(false));
  btn.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === pointerId) cancel(false);
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());

  // Bàn phím: giữ Enter / Space
  btn.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      e.preventDefault();
      start('key');
    }
  });
  btn.addEventListener('keyup', (e) => {
    if (e.key === 'Enter' || e.key === ' ') cancel(true);
  });

  return { cancel: () => cancel(false) };
}
