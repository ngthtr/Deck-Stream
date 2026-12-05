// aquarium.js — TRANG 6: bể cá làm cảnh nhiều màu (riêng trang này không theo phong cách tối giản), "sống" theo số liệu PC.
//   cá bơi nhanh / chậm theo % CPU · bọt khí theo lưu lượng mạng · nhạc đang phát → cá nhún, nốt nhạc nổi
//   CPU nóng → máy sưởi bốc hơi (vàng / đỏ) · mất kết nối → cá lờ đờ, tắt sục khí
//   Chạm vào bể = thả thức ăn. Chỉ chạy hoạt cảnh khi trang đang hiển thị; giảm chuyển động → cảnh tĩnh.

import { CONFIG } from '../../config.js';
import { STATUS } from '../../data/protocol.js';
import { level } from '../../data/selectors.js';
import { refs, setText, toggleClass, reducedMotion } from '../dom.js';
import { fmtRate } from '../format.js';
import { createFishTank } from '../components/fishtank.js';

const TEMPLATE =
  '<div class="aq" data-ref="tank" role="button" tabindex="0" aria-label="Aquarium — tap to feed the fish">' +
  '<div class="aq__hud" aria-hidden="true"><span data-ref="cpu">CPU --</span><span data-ref="net">↓ --</span></div>' +
  '<div class="aq__hint" data-ref="hint">Tap to feed</div>' +
  '</div>';

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountAquarium(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  const cfg = CONFIG.aquarium;
  const tank = createFishTank(r.tank, { fps: cfg.fps, fishMin: cfg.fishMin, fishMax: cfg.fishMax });
  let active = false;

  // ---------------------------------------------------------------- dữ liệu → bể
  store.subscribe(
    (s) => {
      const st = s.stats;
      const m = s.media;
      return {
        cpu: st && st.cpu ? st.cpu.load || 0 : 0,
        temp: st && st.cpu ? st.cpu.temp : null,
        net: st && st.net ? (st.net.downMBps || 0) + (st.net.upMBps || 0) : 0,
        down: st && st.net ? st.net.downMBps : null,
        playing: !!(m && m.available && m.state === 'playing'),
        online: s.conn.status === STATUS.ONLINE,
      };
    },
    (d) => {
      tank.setData({
        cpu: d.cpu,
        net: d.net,
        playing: d.playing,
        online: d.online,
        hot: level(d.temp, CONFIG.thresholds.cpuTemp),
      });
      setText(r.cpu, 'CPU ' + (d.online ? Math.round(d.cpu) + '%' : '--'));
      setText(r.net, '↓ ' + (d.online && d.down != null ? fmtRate(d.down) + ' MB/s' : '--'));
      toggleClass(r.cpu, 'is-warn', level(d.temp, CONFIG.thresholds.cpuTemp) !== '');
    },
    { equal: sameData }
  );

  // ---------------------------------------------------------------- cho ăn
  let hinted = false;
  function hideHint() {
    if (hinted) return;
    hinted = true;
    toggleClass(r.hint, 'is-gone', true);
  }
  r.tank.addEventListener('click', (e) => {
    const b = r.tank.getBoundingClientRect();
    tank.feed(e.clientX - b.left, e.clientY - b.top);
    hideHint();
  });
  r.tank.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tank.feed();
      hideHint();
    }
  });
  let hintTimer = 0;

  return {
    setActive(on) {
      active = on;
      tank.setRunning(on && !reducedMotion());
      clearTimeout(hintTimer);
      if (on && !hinted) hintTimer = setTimeout(hideHint, cfg.hintMs);
    },
    get active() {
      return active;
    },
  };
}

function sameData(a, b) {
  return !!b && a.cpu === b.cpu && a.temp === b.temp && a.net === b.net && a.down === b.down &&
    a.playing === b.playing && a.online === b.online;
}
