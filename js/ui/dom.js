// dom.js — tiện ích DOM dùng chung cho UI.

const SPRITE = 'assets/icons.svg';

/** Chuỗi HTML của một icon trong sprite (chỉ dùng khi dựng khung trang lần đầu). */
export function icon(name, cls) {
  return '<svg class="icon' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false">' +
    '<use href="' + SPRITE + '#i-' + name + '"></use></svg>';
}

/** Đổi icon của một <svg class="icon"> đã có (chỉ đổi thuộc tính). */
export function setIcon(svg, name) {
  if (!svg) return;
  const use = svg.firstElementChild;
  const href = SPRITE + '#i-' + name;
  if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
}

/** Thu thập các phần tử có data-ref trong root thành object. */
export function refs(root) {
  const out = {};
  const list = root.querySelectorAll('[data-ref]');
  for (let i = 0; i < list.length; i++) out[list[i].getAttribute('data-ref')] = list[i];
  return out;
}

/** Chỉ ghi textContent khi khác giá trị cũ (tránh layout thừa). */
export function setText(el, text) {
  const s = String(text);
  if (el && el.textContent !== s) el.textContent = s;
}

export function setAttr(el, name, value) {
  const s = String(value);
  if (el && el.getAttribute(name) !== s) el.setAttribute(name, s);
}

export function toggleClass(el, cls, on) {
  if (el && el.classList.contains(cls) !== !!on) el.classList.toggle(cls, !!on);
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** localStorage bọc try/catch (chế độ riêng tư / bị chặn). */
export const storage = {
  get(key, fallback) {
    try {
      const v = window.localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* bỏ qua */ }
  },
};

/** Rung nhẹ nếu thiết bị hỗ trợ. */
export function vibrate(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) { /* bỏ qua */ }
}

export const reducedMotion = () =>
  !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/**
 * Gọi cb(width, height) khi kích thước phần tử thay đổi (gom theo rAF).
 * Trả về hàm huỷ.
 */
export function observeSize(el, cb) {
  let raf = 0;
  const run = () => {
    raf = 0;
    cb(el.clientWidth, el.clientHeight);
  };
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      if (!raf) raf = requestAnimationFrame(run);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }
  const onResize = () => {
    if (!raf) raf = requestAnimationFrame(run);
  };
  window.addEventListener('resize', onResize);
  run();
  return () => window.removeEventListener('resize', onResize);
}
