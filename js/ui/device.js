// device.js — tiện ích cho thiết bị chạy 24/7:
//  • Screen Wake Lock (giữ màn hình sáng), xin lại sau visibilitychange, lỗi thì bỏ qua
//  • Chống lưu ảnh OLED: mỗi 3 phút dịch toàn bộ nội dung 1–2px theo vòng tròn nhỏ
//  • Toàn màn hình + khoá xoay ngang khi được phép
//  • Gắn class .doc-hidden khi tab ẩn (CSS tạm dừng mọi hoạt cảnh)

import { CONFIG } from '../config.js';

// ---------------------------------------------------------------- Đơn vị viewport thật
/**
 * Chrome Android tính 1vh theo khung nhìn lớn nhất (bỏ qua thanh địa chỉ), nên trong tab
 * Chrome 100vh có thể cao hơn vùng nhìn thấy ~20% → chữ/khoảng cách tính theo vh bị to,
 * nội dung tràn. Ghi --vh / --vmin (px) từ innerHeight/innerWidth thật; CSS dùng
 * calc(var(--vh) * N) thay cho Nvh. Cập nhật khi xoay / đổi kích thước.
 */
export function setupViewportUnits() {
  const root = document.documentElement;
  let raf = 0;
  function apply() {
    raf = 0;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!w || !h) return;
    root.style.setProperty('--vh', h / 100 + 'px');
    root.style.setProperty('--vmin', Math.min(w, h) / 100 + 'px');
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(apply);
  };
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  apply();
}

// ---------------------------------------------------------------- Wake Lock
export function setupWakeLock() {
  if (!('wakeLock' in navigator)) return;
  let sentinel = null;
  let pending = false;

  function request() {
    if (document.visibilityState !== 'visible' || sentinel || pending) return;
    pending = true;
    navigator.wakeLock
      .request('screen')
      .then((s) => {
        sentinel = s;
        s.addEventListener('release', () => {
          sentinel = null;
        });
      })
      .catch(() => { /* không hỗ trợ / không phải secure context → bỏ qua im lặng */ })
      .then(() => {
        pending = false;
      });
  }

  document.addEventListener('visibilitychange', request);
  // Một số trình duyệt yêu cầu có thao tác người dùng trước
  window.addEventListener('pointerdown', request, { passive: true });
  request();
}

// ---------------------------------------------------------------- Chống lưu ảnh
export function setupBurnInShift(el) {
  const R = CONFIG.burnInRadiusPx;
  const STEPS = 8;
  let i = 0;
  setInterval(() => {
    if (document.hidden) return;
    i = (i + 1) % STEPS;
    const a = (i / STEPS) * Math.PI * 2;
    const r = i % 2 ? R : R / 2; // xen kẽ 1px / 2px
    el.style.transform = 'translate(' + (Math.cos(a) * r).toFixed(2) + 'px,' + (Math.sin(a) * r).toFixed(2) + 'px)';
  }, CONFIG.burnInIntervalMs);
}

// ---------------------------------------------------------------- Toàn màn hình
function fsElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function fsSupported() {
  const el = document.documentElement;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}

function enterFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req || fsElement()) return;
  try {
    const p = req.call(el, { navigationUI: 'hide' });
    const lock = () => {
      try {
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
      } catch (e) { /* bỏ qua */ }
    };
    if (p && p.then) p.then(lock, () => {});
    else lock();
  } catch (e) { /* bỏ qua */ }
}

export function toggleFullscreen() {
  const d = document;
  if (fsElement()) {
    try {
      (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    } catch (e) { /* bỏ qua */ }
    return;
  }
  enterFullscreen();
}

/**
 * Đồng bộ class .is-fullscreen / .no-fullscreen lên app (icon ở thanh trạng thái) và
 * tự vào toàn màn hình ở LẦN CHẠM ĐẦU TIÊN trên màn cảm ứng (trình duyệt bắt buộc phải có
 * thao tác người dùng). Chỉ tự bật một lần mỗi lần tải trang: người dùng thoát thì thôi.
 * @param {HTMLElement} app
 * @param {{ auto?: boolean, onChange?: (on:boolean)=>void }} [opts]
 */
export function setupFullscreen(app, opts) {
  opts = opts || {};
  // Không hỗ trợ, hoặc đã chạy toàn màn hình sẵn từ màn hình chính (manifest display: fullscreen;
  // chỉ kiểm lúc khởi động vì Chrome cũng khớp display-mode: fullscreen khi đang requestFullscreen)
  const installed = !fsElement() && window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches;
  if (!fsSupported() || installed) {
    app.classList.add('no-fullscreen');
    return;
  }
  const sync = () => {
    const on = !!fsElement();
    app.classList.toggle('is-fullscreen', on);
    if (opts.onChange) opts.onChange(on);
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  sync();

  if (!opts.auto) return;
  let touch = false;
  const onDown = (e) => {
    touch = e.pointerType === 'touch';
  };
  const onClick = (e) => {
    if (!touch) return; // chuột (máy tính phát triển) → không tự bật
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('click', onClick, true);
    // chạm vào thanh trạng thái đã tự xử lý bật/tắt
    if (e.target && e.target.closest && e.target.closest('#statusbar')) return;
    enterFullscreen();
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('click', onClick, true);
}

// ---------------------------------------------------------------- Tab ẩn
export function setupVisibilityClass() {
  const root = document.documentElement;
  const sync = () => root.classList.toggle('doc-hidden', document.hidden);
  document.addEventListener('visibilitychange', sync);
  sync();
}
