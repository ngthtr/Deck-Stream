// knob.js — núm xoay tròn (âm lượng, độ sáng). Bố cục dọc gọn: tên (+ chữ trạng thái như
// "Muted" / "Not supported") ở trên, núm ở giữa với % nằm trong thân núm, nút/icon ở dưới. Cung 270° (từ 7 giờ tới 5 giờ), phần đã chọn tô --accent,
// thân núm (đĩa --placeholder) đứng yên, vạch chỉ hướng xoay bằng transform.
// Kéo XOAY TƯƠNG ĐỐI quanh tâm: chạm vào không làm nhảy giá trị, chỉ góc xoay thêm mới đổi giá trị.
// Cả ô núm (không chỉ hình tròn) là vùng xoay: touch-action:none + data-noswipe + pointer capture,
// nên chạm lệch ra ngoài vòng tròn vẫn là xoay núm, không bị hiểu thành vuốt chuyển trang.
// limit()/onLimit(): chặn TĂNG vượt một mức (vd. âm lượng > 20% cần xác nhận) — núm dừng ở mức đó,
// thả tay và gọi onLimit() một lần; giảm thì luôn được.
// Gửi throttle trong khi xoay, gửi giá trị cuối khi thả (giống vslider cũ).

import { icon, clamp, setIcon, setText, toggleClass, setAttr, observeSize } from '../dom.js';

const NS = 'http://www.w3.org/2000/svg';
const SWEEP = 270; // độ
const START = -135; // độ, 0 = đỉnh, chiều kim đồng hồ
const STROKE = 8;
const TICKS = 11; // mỗi 10%

/** Toạ độ điểm trên đường tròn (góc độ, 0 = đỉnh). */
function pt(cx, cy, r, deg) {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}
function arcPath(cx, cy, r, a0, a1) {
  if (a1 - a0 < 0.01) return '';
  const p0 = pt(cx, cy, r, a0);
  const p1 = pt(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + 'A' + r.toFixed(2) + ' ' + r.toFixed(2) +
    ' 0 ' + large + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
}

/**
 * @param {HTMLElement} el  phần tử rỗng sẽ trở thành ô núm xoay
 * @param {{
 *   name: string, icon: string, value?: number, throttleMs?: number,
 *   onInput?: (v:number)=>void, onChange?: (v:number)=>void, onButton?: ()=>void,
 *   buttonLabel?: string, limit?: ()=>(number|null), onLimit?: ()=>void
 * }} opts
 */
export function createKnob(el, opts) {
  el.classList.add('knob', 'card');
  el.setAttribute('data-noswipe', '');
  const hasBtn = !!opts.onButton;
  el.innerHTML =
    '<div class="knob__top"><span class="knob__name"></span><span class="knob__label"></span></div>' +
    '<div class="knob__cell">' +
    '<div class="knob__dial" role="slider" tabindex="0" data-noswipe aria-valuemin="0" aria-valuemax="100">' +
    '<svg class="knob__svg" aria-hidden="true"><g class="knob__ticks"></g>' +
    '<path class="knob__track"/><path class="knob__fill"/></svg>' +
    '<div class="knob__body"></div><div class="knob__arm"><div class="knob__mark"></div></div>' +
    '<span class="knob__value"></span>' +
    '</div></div>' +
    (hasBtn
      ? '<button class="knob__btn" type="button">' + icon(opts.icon) + '</button>'
      : '<span class="knob__btn knob__btn--static" aria-hidden="true">' + icon(opts.icon) + '</span>');

  const nameEl = el.querySelector('.knob__name');
  const btn = el.querySelector('.knob__btn');
  const btnIcon = btn.querySelector('.icon');
  const cell = el.querySelector('.knob__cell');
  const dialEl = el.querySelector('.knob__dial');
  const svg = el.querySelector('.knob__svg');
  const ticksG = el.querySelector('.knob__ticks');
  const track = el.querySelector('.knob__track');
  const fill = el.querySelector('.knob__fill');
  const body = el.querySelector('.knob__body');
  const arm = el.querySelector('.knob__arm'); // trục kích thước 0 ở tâm, chỉ trục xoay (khung bao không phình)
  const mark = el.querySelector('.knob__mark');
  const valueEl = el.querySelector('.knob__value');
  const labelEl = el.querySelector('.knob__label');
  setText(nameEl, opts.name);
  dialEl.setAttribute('aria-label', opts.name);
  if (hasBtn) btn.setAttribute('aria-label', opts.buttonLabel || opts.name);
  [track, fill].forEach((p) => p.setAttribute('stroke-width', String(STROKE)));

  const throttleMs = opts.throttleMs || 80;
  let value = opts.value == null ? 0 : opts.value;
  let label = null;
  let disabled = false;
  let drag = null;
  let lastSent = 0;
  let lastValue = null;
  let trailing = 0;
  let geo = null; // { s, cx, cy, r }

  // ---------------------------------------------------------------- kích thước (cạnh ngắn của ô)
  function layout(w, h) {
    const s = Math.floor(Math.max(0, Math.min(w, h)));
    if (s <= 0 || (geo && geo.s === s)) return;
    const cx = s / 2;
    const cy = s / 2;
    const r = s / 2 - STROKE / 2 - 2;
    geo = { s, cx, cy, r };
    dialEl.style.width = s + 'px';
    dialEl.style.height = s + 'px';
    svg.setAttribute('viewBox', '0 0 ' + s + ' ' + s);
    track.setAttribute('d', arcPath(cx, cy, r, START, START + SWEEP));
    // vạch chia phía trong cung
    ticksG.textContent = '';
    const r1 = r - STROKE / 2 - 4;
    const r2 = r1 - Math.max(4, s * 0.035);
    for (let i = 0; i < TICKS; i++) {
      const a = START + (SWEEP * i) / (TICKS - 1);
      const p1 = pt(cx, cy, r1, a);
      const p2 = pt(cx, cy, r2, a);
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', p1[0].toFixed(2));
      l.setAttribute('y1', p1[1].toFixed(2));
      l.setAttribute('x2', p2[0].toFixed(2));
      l.setAttribute('y2', p2[1].toFixed(2));
      ticksG.appendChild(l);
    }
    // thân núm: đĩa bên trong vạch chia
    const d = Math.max(0, Math.round(2 * (r2 - 6)));
    body.style.width = d + 'px';
    body.style.height = d + 'px';
    body.style.marginLeft = -d / 2 + 'px';
    body.style.marginTop = -d / 2 + 'px';
    mark.style.top = -Math.round(d * 0.42) + 'px';
    mark.style.height = Math.round(d * 0.16) + 'px';
    // % trong lòng núm: nằm gọn trong bán kính ~0.24d (vạch chỉ hướng chạy từ 0.26d ra 0.42d)
    valueEl.style.fontSize = Math.max(12, Math.round(d * 0.17)) + 'px';
    paint();
  }
  observeSize(cell, layout);

  function paint() {
    const v = clamp(value, 0, 100);
    if (geo) fill.setAttribute('d', arcPath(geo.cx, geo.cy, geo.r, START, START + (SWEEP * v) / 100));
    arm.style.transform = 'rotate(' + (START + (SWEEP * v) / 100).toFixed(1) + 'deg)';
    setText(valueEl, disabled ? '' : Math.round(v) + '%');
    setText(labelEl, label || '');
    toggleClass(el, 'has-label', !!label);
    setAttr(dialEl, 'aria-valuenow', Math.round(v));
  }

  // ---------------------------------------------------------------- gửi giá trị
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

  // ---------------------------------------------------------------- xoay
  function angleAt(e) {
    const r = dialEl.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    return { a: (Math.atan2(x, -y) * 180) / Math.PI, d: Math.sqrt(x * x + y * y), r: r.width / 2 };
  }

  /** Mức cao nhất được phép TĂNG tới lúc này (null = không giới hạn) */
  function cap() {
    const lim = opts.limit ? opts.limit() : null;
    return lim == null ? null : Math.max(lim, Math.round(value));
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button > 0) return;
    if (e.target.closest && e.target.closest('.knob__btn')) return; // nút tắt tiếng giữ hành vi bấm
    e.preventDefault();
    if (disabled) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) { /* bỏ qua */ }
    const p = angleAt(e);
    drag = { id: e.pointerId, prev: p.a, acc: 0, v0: value, moved: false, cap: cap() };
    el.classList.add('is-dragging');
  });

  el.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = angleAt(e);
    // sát tâm thì góc nhảy lung tung → bỏ qua
    if (p.d < p.r * 0.18) {
      drag.prev = p.a;
      return;
    }
    let da = p.a - drag.prev;
    if (da > 180) da -= 360;
    else if (da < -180) da += 360;
    drag.prev = p.a;
    drag.acc += da;
    if (!drag.moved && Math.abs(drag.acc) < 3) return;
    drag.moved = true;
    let v = Math.round(clamp(drag.v0 + (drag.acc / SWEEP) * 100, 0, 100));
    // chạm biên thì "neo" lại để xoay ngược là đổi ngay
    if (v === 0 || v === 100) {
      drag.v0 = v;
      drag.acc = 0;
    }
    // vượt mức cần xác nhận → dừng ở mức đó, kết thúc thao tác, hỏi người dùng
    if (drag.cap != null && v > drag.cap) {
      v = drag.cap;
      if (v !== Math.round(value)) {
        value = v;
        paint();
        emitInput(v);
      }
      end(e);
      if (opts.onLimit) opts.onLimit();
      return;
    }
    if (v === Math.round(value)) return;
    value = v;
    paint();
    emitInput(v);
  });

  function end(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag;
    drag = null;
    try {
      if (el.hasPointerCapture && el.hasPointerCapture(d.id)) el.releasePointerCapture(d.id);
    } catch (err) { /* bỏ qua */ }
    clearTimeout(trailing);
    el.classList.remove('is-dragging');
    if (d.moved && opts.onChange && Math.round(value) !== lastValue) opts.onChange(Math.round(value));
    lastValue = null;
  }
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);

  function step(dv) {
    if (disabled) return;
    let v = clamp(Math.round(value + dv), 0, 100);
    const c = dv > 0 ? cap() : null;
    const blocked = c != null && v > c;
    if (blocked) v = c;
    if (v !== Math.round(value)) {
      value = v;
      paint();
      if (opts.onChange) opts.onChange(value);
    }
    if (blocked && opts.onLimit) opts.onLimit();
  }
  dialEl.addEventListener('keydown', (e) => {
    const k = e.key;
    const dv = k === 'ArrowUp' || k === 'ArrowRight' ? 5 : k === 'ArrowDown' || k === 'ArrowLeft' ? -5 :
      k === 'PageUp' ? 20 : k === 'PageDown' ? -20 : 0;
    if (!dv) return;
    e.preventDefault();
    e.stopPropagation(); // không để pager nhận ← →
    step(dv);
  });
  // con lăn chuột (máy tính phát triển)
  let wheelAt = 0;
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const t = performance.now();
    if (t - wheelAt < 60) return;
    wheelAt = t;
    step(e.deltaY < 0 ? 2 : -2);
  }, { passive: false });

  if (hasBtn) {
    btn.addEventListener('click', () => {
      if (!disabled) opts.onButton();
    });
  }

  paint();

  return {
    el,
    /** Cập nhật từ store — bỏ qua khi người dùng đang xoay. */
    set(v) {
      if (drag || v == null) return;
      v = clamp(Math.round(v), 0, 100);
      if (v === value) return;
      value = v;
      paint();
    },
    setLabel(text) {
      if (label === text) return;
      label = text;
      paint();
    },
    setIcon(name) {
      setIcon(btnIcon, name);
    },
    setMuted(on) {
      toggleClass(el, 'is-muted', on);
    },
    /** Không hỗ trợ (vd. độ sáng = null): khoá thao tác, làm mờ. */
    setDisabled(on) {
      on = !!on;
      if (on === disabled) return;
      disabled = on;
      toggleClass(el, 'is-disabled', on);
      setAttr(dialEl, 'aria-disabled', on);
      if (hasBtn) btn.disabled = on;
      paint();
    },
    isDragging: () => !!drag,
  };
}
