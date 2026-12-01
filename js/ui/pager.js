// pager.js — vuốt ngang giữa các trang.
// - Cảm ứng: cuộn gốc của trình duyệt + scroll-snap (mượt nhất trên máy yếu).
// - Chuột: kéo bằng pointer events, có quán tính rồi snap về trang gần nhất.
// - Bàn phím: ← →.  Chấm chỉ báo: IntersectionObserver, bấm để chuyển.
// - Phần tử có [data-noswipe] (slider, vòng hẹn giờ, nút giữ…) không khởi động kéo trang.

import { clamp, reducedMotion, storage } from './dom.js';

/**
 * @param {HTMLElement} container  .pager (con trực tiếp là các .page)
 * @param {HTMLElement} dotsEl     dải chấm chỉ báo
 * @param {{
 *   storageKey?: string,
 *   onChange?: (index:number, page:HTMLElement) => void,
 *   onVisibility?: (index:number, visible:boolean) => void,
 * }} [opts]
 */
export function createPager(container, dotsEl, opts) {
  opts = opts || {};
  const pages = Array.prototype.slice.call(container.children);
  const n = pages.length;
  const dots = [];
  const visible = pages.map(() => false);
  let current = -1;
  let anim = 0;
  let drag = null;
  let suppressClick = false;
  let lockedIndex = -1; // trang được chốt trong lúc đổi kích thước

  // ---------------------------------------------------------------- Chấm chỉ báo
  pages.forEach((page, i) => {
    const b = document.createElement('button');
    b.className = 'dot';
    b.type = 'button';
    b.setAttribute('aria-label', 'Page ' + (i + 1) + ': ' + (page.getAttribute('aria-label') || ''));
    b.addEventListener('click', () => goTo(i));
    dotsEl.appendChild(b);
    dots.push(b);
  });

  function setCurrent(i) {
    if (i === current) return;
    current = i;
    dots.forEach((d, k) => {
      d.classList.toggle('is-active', k === i);
      if (k === i) d.setAttribute('aria-current', 'page');
      else d.removeAttribute('aria-current');
    });
    if (opts.storageKey) storage.set(opts.storageKey, i);
    if (opts.onChange) opts.onChange(i, pages[i]);
  }

  // ---------------------------------------------------------------- Theo dõi trang hiển thị
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        const i = pages.indexOf(e.target);
        const vis = e.isIntersecting && e.intersectionRatio > 0;
        if (vis !== visible[i]) {
          visible[i] = vis;
          if (opts.onVisibility) opts.onVisibility(i, vis);
        }
        // Không đổi trang hiện tại khi đang kéo/hoạt cảnh (tránh nhấp nháy chấm)
        if (e.intersectionRatio >= 0.6 && !drag && !anim && lockedIndex < 0) setCurrent(i);
      });
    },
    { root: container, threshold: [0, 0.6, 1] }
  );
  pages.forEach((p) => io.observe(p));

  // ---------------------------------------------------------------- Chuyển trang có hoạt cảnh
  const width = () => container.clientWidth || window.innerWidth;

  function cancelAnim() {
    if (anim) cancelAnimationFrame(anim);
    anim = 0;
  }

  function goTo(i, instant) {
    i = clamp(i, 0, n - 1);
    cancelAnim();
    const target = i * width();
    const from = container.scrollLeft;
    const dist = target - from;
    if (instant || reducedMotion() || Math.abs(dist) < 1) {
      container.classList.add('is-animating');
      container.scrollLeft = target;
      // bật lại snap ở khung kế tiếp để trình duyệt không "giật" về vị trí cũ
      requestAnimationFrame(() => {
        container.classList.remove('is-animating');
        setCurrent(i);
      });
      return;
    }
    const dur = clamp((Math.abs(dist) / width()) * 380, 180, 520);
    const t0 = performance.now();
    container.classList.add('is-animating');
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3); // ease-out cubic
      container.scrollLeft = from + dist * e;
      if (p < 1) {
        anim = requestAnimationFrame(step);
      } else {
        anim = 0;
        container.classList.remove('is-animating');
        setCurrent(i);
      }
    };
    anim = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- Kéo bằng chuột
  container.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest && e.target.closest('[data-noswipe], input, select, textarea')) return;
    cancelAnim();
    drag = {
      x0: e.clientX,
      left0: container.scrollLeft,
      index0: Math.round(container.scrollLeft / width()),
      moved: false,
      samples: [{ x: e.clientX, t: performance.now() }],
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });

  function onMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return;
      drag.moved = true;
      container.classList.add('is-dragging');
    }
    const max = (n - 1) * width();
    let left = drag.left0 - dx;
    // cản ở hai đầu
    if (left < 0) left = left / 3;
    if (left > max) left = max + (left - max) / 3;
    container.scrollLeft = left;
    const t = performance.now();
    drag.samples.push({ x: e.clientX, t });
    while (drag.samples.length > 2 && t - drag.samples[0].t > 100) drag.samples.shift();
  }

  function onUp() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    const d = drag;
    drag = null;
    if (!d || !d.moved) return;
    container.classList.remove('is-dragging');
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    // vận tốc (px/ms) trong ~100ms cuối → quán tính
    const a = d.samples[0];
    const b = d.samples[d.samples.length - 1];
    const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const projected = container.scrollLeft - v * 220;
    let target = Math.round(projected / width());
    target = clamp(target, d.index0 - 1, d.index0 + 1);
    goTo(target);
  }

  // Sau khi kéo, nhả chuột trên một nút sẽ không kích hoạt nút đó
  container.addEventListener(
    'click',
    (e) => {
      if (suppressClick) {
        e.stopPropagation();
        e.preventDefault();
        suppressClick = false;
      }
    },
    true
  );
  container.addEventListener('dragstart', (e) => e.preventDefault());

  // ---------------------------------------------------------------- Bàn phím
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(current - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(current + 1);
    }
  });

  // ---------------------------------------------------------------- Giữ đúng trang khi xoay / đổi kích thước
  // Vào/thoát toàn màn hình, xoay máy: kích thước đổi qua vài khung hình, scrollLeft cũ trỏ
  // sai chỗ → IntersectionObserver có thể báo nhầm trang khác. Chốt trang trước khi đổi,
  // khóa cập nhật trang cho tới khi kích thước ổn định, rồi cuộn lại đúng trang đã chốt.
  let resizeRaf = 0;
  let settleTimer = 0;
  function onResize() {
    if (lockedIndex < 0) lockedIndex = current;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      const i = lockedIndex;
      lockedIndex = -1;
      if (!drag && i >= 0) goTo(i, true);
    }, 350);
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      if (!drag && lockedIndex >= 0) {
        cancelAnim();
        container.scrollLeft = lockedIndex * width();
      }
    });
  }
  window.addEventListener('resize', onResize);
  document.addEventListener('fullscreenchange', onResize);
  document.addEventListener('webkitfullscreenchange', onResize);

  // ---------------------------------------------------------------- Khởi tạo: nhớ trang cuối
  const saved = opts.storageKey ? storage.get(opts.storageKey, 0) : 0;
  const start = clamp(typeof saved === 'number' ? saved : 0, 0, n - 1);
  goTo(start, true);
  setCurrent(start);

  return {
    goTo,
    get index() {
      return current;
    },
    get count() {
      return n;
    },
    isVisible: (i) => visible[i],
  };
}
