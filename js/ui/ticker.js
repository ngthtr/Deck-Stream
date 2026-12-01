// ticker.js — bộ hẹn nhịp nhẹ cho đồng hồ / nội suy thời gian.
// Ghi DOM trong requestAnimationFrame; tự dừng khi tab bị ẩn
// (rAF không chạy khi ẩn, và ta cũng bỏ hẹn setTimeout).

const tickers = new Set();

document.addEventListener('visibilitychange', () => {
  tickers.forEach((t) => t._sync());
});

/**
 * @param {() => void} fn       hàm vẽ
 * @param {number} intervalMs   chu kỳ
 * @param {{align?: boolean}} [opts] align=true: canh theo mốc tròn (vd. đầu mỗi giây)
 */
export function createTicker(fn, intervalMs, opts) {
  const align = !!(opts && opts.align);
  let wanted = false;
  let timer = 0;
  let raf = 0;

  function frame() {
    raf = 0;
    if (wanted && !document.hidden) fn();
  }
  function loop() {
    timer = 0;
    if (!wanted || document.hidden) return;
    if (!raf) raf = requestAnimationFrame(frame);
    schedule();
  }
  function schedule() {
    const delay = align ? intervalMs - (Date.now() % intervalMs) + 4 : intervalMs;
    timer = setTimeout(loop, delay);
  }
  function stopTimers() {
    if (timer) clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
    timer = 0;
    raf = 0;
  }

  const t = {
    start() {
      if (wanted) return;
      wanted = true;
      t._sync();
    },
    stop() {
      wanted = false;
      stopTimers();
    },
    set(on) {
      if (on) t.start();
      else t.stop();
    },
    get running() {
      return wanted;
    },
    _sync() {
      stopTimers();
      if (wanted && !document.hidden) {
        fn();
        schedule();
      }
    },
  };
  tickers.add(t);
  return t;
}
