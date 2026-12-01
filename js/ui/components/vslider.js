// vslider.js — thanh trượt dọc cỡ lớn (âm lượng, độ sáng).
// Phần lấp đầy dâng từ dưới lên bằng transform (translateY), không đổi height.
// Kéo tương đối (chạm nhầm không nhảy âm lượng), touch-action:none + pointer capture
// để không kích hoạt vuốt trang. Gửi throttle trong khi kéo, gửi giá trị cuối khi thả.

import { clamp, icon, setIcon, setText, toggleClass, setAttr } from '../dom.js';

/**
 * @param {HTMLElement} el  phần tử rỗng sẽ trở thành slider
 * @param {{
 *   name: string, icon: string, value?: number, throttleMs?: number,
 *   onInput?: (v:number)=>void, onChange?: (v:number)=>void, onButton?: ()=>void,
 *   buttonLabel?: string
 * }} opts
 */
export function createVSlider(el, opts) {
  el.classList.add('vslider', 'card');
  el.setAttribute('data-noswipe', '');
  el.setAttribute('role', 'slider');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-label', opts.name);
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.innerHTML =
    '<div class="vslider__level"><div class="vslider__fill"></div><div class="vslider__edge"></div></div>' +
    '<div class="vslider__top"><span class="vslider__value">--</span>' +
    '<span class="vslider__name"></span></div>' +
    '<button class="vslider__btn" type="button">' + icon(opts.icon) + '</button>';

  const level = el.querySelector('.vslider__level');
  const valueEl = el.querySelector('.vslider__value');
  const nameEl = el.querySelector('.vslider__name');
  const btn = el.querySelector('.vslider__btn');
  const btnIcon = btn.querySelector('.icon');
  setText(nameEl, opts.name);
  btn.setAttribute('aria-label', opts.buttonLabel || opts.name);

  const throttleMs = opts.throttleMs || 80;
  let value = opts.value == null ? 0 : opts.value;
  let disabled = false;
  let drag = null;
  let lastSent = 0;
  let lastValue = null; // giá trị gửi gần nhất (tránh gửi trùng khi thả)
  let trailing = 0;
  let label = null; // nhãn thay thế (vd. "Tắt tiếng")

  function render() {
    level.style.transform = 'translateY(' + (100 - value) + '%)';
    setText(valueEl, disabled ? label || '' : label || Math.round(value) + '%');
    setAttr(el, 'aria-valuenow', Math.round(value));
  }

  function emitInput(v) {
    const t = performance.now();
    clearTimeout(trailing);
    if (t - lastSent >= throttleMs) {
      lastSent = t;
      lastValue = v;
      if (opts.onInput) opts.onInput(v);
    } else {
      trailing = setTimeout(() => {
        lastSent = performance.now();
        lastValue = Math.round(value);
        if (drag && opts.onInput) opts.onInput(lastValue);
      }, throttleMs - (t - lastSent));
    }
  }

  el.addEventListener('pointerdown', (e) => {
    if (disabled || (e.target.closest && e.target.closest('.vslider__btn'))) return;
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) { /* bỏ qua */ }
    drag = { id: e.pointerId, y0: e.clientY, v0: value, h: el.clientHeight || 1, moved: false };
    el.classList.add('is-dragging');
  });

  el.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = drag.y0 - e.clientY;
    if (!drag.moved && Math.abs(dy) < 3) return;
    drag.moved = true;
    const v = Math.round(clamp(drag.v0 + (dy / drag.h) * 100, 0, 100));
    if (v === Math.round(value)) return;
    value = v;
    render();
    emitInput(v);
  });

  function end(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag;
    drag = null;
    clearTimeout(trailing);
    el.classList.remove('is-dragging');
    // gửi giá trị cuối khi thả (kể cả khi trùng lần throttle trước — đảm bảo PC nhận đúng giá trị chốt)
    if (d.moved && opts.onChange && Math.round(value) !== lastValue) opts.onChange(Math.round(value));
    lastValue = null;
  }
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);

  el.addEventListener('keydown', (e) => {
    if (disabled) return;
    let v = value;
    if (e.key === 'ArrowUp') v += 5;
    else if (e.key === 'ArrowDown') v -= 5;
    else if (e.key === 'PageUp') v += 20;
    else if (e.key === 'PageDown') v -= 20;
    else return;
    e.preventDefault();
    value = clamp(Math.round(v), 0, 100);
    render();
    if (opts.onChange) opts.onChange(value);
  });

  btn.addEventListener('click', () => {
    if (opts.onButton) opts.onButton();
  });

  render();

  return {
    el,
    /** Cập nhật từ store — bỏ qua khi người dùng đang kéo. */
    set(v) {
      if (drag || v == null) return;
      v = clamp(Math.round(v), 0, 100);
      if (v === value) return;
      value = v;
      render();
    },
    setLabel(text) {
      if (label === text) return;
      label = text;
      render();
    },
    setIcon(name) {
      setIcon(btnIcon, name);
    },
    setMuted(on) {
      toggleClass(el, 'is-muted', on);
    },
    setDisabled(on) {
      on = !!on;
      if (on === disabled) return;
      disabled = on;
      toggleClass(el, 'is-disabled', on);
      setAttr(el, 'aria-disabled', on);
      btn.disabled = on;
      render();
    },
    isDragging: () => !!drag,
  };
}
