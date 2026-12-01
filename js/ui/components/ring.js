// ring.js — núm xoay hẹn giờ: vòng tiến trình SVG (nét 8px: phần còn lại --accent, phần đã qua
// --line) + 60 vạch phút + tay nắm ở đầu cung + thân núm (đĩa) có vạch chỉ hướng xoay theo.
// Kích thước = cạnh ngắn của ô chứa (đo bằng ResizeObserver vì Chrome 80 chưa có
// aspect-ratio). Khi bật tương tác: xoay núm (kéo quanh vòng) để chọn số phút (1–60).

import { observeSize, clamp } from '../dom.js';

const NS = 'http://www.w3.org/2000/svg';
const STROKE = 8;

/**
 * @param {HTMLElement} cell  ô lưới chứa vòng (vòng sẽ là phần tử con căn giữa)
 * @param {{
 *   maxShare?: number,               // tỉ lệ tối đa so với chiều rộng ô cha của cell
 *   onDial?: (minutes:number, done:boolean)=>void
 * }} [opts]
 */
export function createRing(cell, opts) {
  opts = opts || {};
  const wrap = document.createElement('div');
  wrap.className = 'ring';
  wrap.setAttribute('data-noswipe', '');

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ring__svg');
  svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(NS, 'circle');
  track.setAttribute('class', 'ring__track');
  const bar = document.createElementNS(NS, 'circle');
  bar.setAttribute('class', 'ring__bar');
  const ticks = document.createElementNS(NS, 'g');
  ticks.setAttribute('class', 'ring__ticks');
  svg.appendChild(ticks);
  [track, bar].forEach((c) => {
    c.setAttribute('stroke-width', String(STROKE));
    svg.appendChild(c);
  });
  const handle = document.createElementNS(NS, 'circle');
  handle.setAttribute('class', 'ring__handle');
  svg.appendChild(handle);
  const body = document.createElement('div');
  body.className = 'ring__body';
  const arm = document.createElement('div'); // trục kích thước 0 ở tâm: chỉ trục xoay
  arm.className = 'ring__arm';
  arm.innerHTML = '<div class="ring__mark"></div>';
  const mark = arm.firstChild;
  const center = document.createElement('div');
  center.className = 'ring__center';
  wrap.appendChild(body);
  wrap.appendChild(arm);
  wrap.appendChild(svg);
  wrap.appendChild(center);
  cell.appendChild(wrap);

  let size = 0;
  let circ = 1;
  let frac = 1;
  let interactive = false;
  let dial = null;

  function layout(w, h) {
    const s = Math.floor(Math.max(0, Math.min(w, h)));
    if (s === size || s <= 0) return;
    size = s;
    wrap.style.width = s + 'px';
    wrap.style.height = s + 'px';
    const r = s / 2 - STROKE / 2 - 1;
    circ = 2 * Math.PI * Math.max(1, r);
    svg.setAttribute('viewBox', '0 0 ' + s + ' ' + s);
    [track, bar].forEach((c) => {
      c.setAttribute('cx', String(s / 2));
      c.setAttribute('cy', String(s / 2));
      c.setAttribute('r', String(Math.max(1, r)));
    });
    bar.setAttribute('stroke-dasharray', circ.toFixed(2) + ' ' + circ.toFixed(2));
    handle.setAttribute('r', String(STROKE));
    // 60 vạch phút phía trong vòng (vạch dài mỗi 5 phút)
    ticks.textContent = '';
    const c = s / 2;
    const r1 = r - STROKE - 3;
    const minor = Math.max(3, s * 0.025);
    const major = Math.max(6, s * 0.05);
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2; // svg đã xoay -90° → góc 0 ở đỉnh
      const len = i % 5 ? minor : major;
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', (c + r1 * Math.cos(a)).toFixed(2));
      l.setAttribute('y1', (c + r1 * Math.sin(a)).toFixed(2));
      l.setAttribute('x2', (c + (r1 - len) * Math.cos(a)).toFixed(2));
      l.setAttribute('y2', (c + (r1 - len) * Math.sin(a)).toFixed(2));
      if (i % 5 === 0) l.setAttribute('class', 'is-major');
      ticks.appendChild(l);
    }
    // thân núm: đĩa bên trong vạch
    const d = Math.max(0, Math.round(2 * (r1 - major - 5)));
    body.style.width = d + 'px';
    body.style.height = d + 'px';
    body.style.marginLeft = -d / 2 + 'px';
    body.style.marginTop = -d / 2 + 'px';
    mark.style.top = -Math.round(d * 0.44) + 'px';
    mark.style.height = Math.round(d * 0.1) + 'px';
    paint();
  }

  function paint() {
    const f = clamp(frac, 0, 1);
    bar.setAttribute('stroke-dashoffset', (circ * (1 - f)).toFixed(2));
    bar.style.opacity = f <= 0.0005 ? '0' : '1';
    // tay nắm ở đầu cung + thân núm xoay theo
    if (size) {
      const r = size / 2 - STROKE / 2 - 1;
      const a = f * Math.PI * 2;
      handle.setAttribute('cx', (size / 2 + r * Math.cos(a)).toFixed(2));
      handle.setAttribute('cy', (size / 2 + r * Math.sin(a)).toFixed(2));
    }
    arm.style.transform = 'rotate(' + (f * 360).toFixed(1) + 'deg)';
  }

  observeSize(cell, layout);

  // ---------------------------------------------------------------- kéo quanh vòng
  function minutesAt(e) {
    const r = wrap.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    let a = Math.atan2(x, -y); // 0 = đỉnh, theo chiều kim đồng hồ
    if (a < 0) a += Math.PI * 2;
    let m = Math.round((a / (Math.PI * 2)) * 60);
    if (m <= 0) m = 60;
    return m;
  }
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button > 0) return;
    // luôn bắt pointer để thao tác trên vòng không vuốt trang
    try {
      wrap.setPointerCapture(e.pointerId);
    } catch (err) { /* bỏ qua */ }
    if (!interactive) return;
    dial = { id: e.pointerId, last: 0 };
    move(e);
  });
  function move(e) {
    if (!dial || e.pointerId !== dial.id) return;
    const m = minutesAt(e);
    if (m !== dial.last) {
      dial.last = m;
      if (opts.onDial) opts.onDial(m, false);
    }
  }
  wrap.addEventListener('pointermove', move);
  function end(e) {
    if (!dial || e.pointerId !== dial.id) return;
    const m = dial.last;
    dial = null;
    if (m && opts.onDial) opts.onDial(m, true);
  }
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
  wrap.addEventListener('lostpointercapture', end);

  return {
    center,
    setProgress(f) {
      if (Math.abs(f - frac) < 0.0005) return;
      frac = f;
      paint();
    },
    setInteractive(on) {
      interactive = !!on;
      wrap.classList.toggle('is-interactive', interactive);
    },
    isDialing: () => !!dial,
  };
}
