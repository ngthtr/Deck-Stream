// aquarium-list.js — Bộ sưu tập màn hình chờ Bể cá (tách riêng từ trang bể cá cũ).

import { CONFIG } from '../../../config.js';
import { STATUS } from '../../../data/protocol.js';
import { level } from '../../../data/selectors.js';
import { refs, setText, toggleClass, reducedMotion } from '../../dom.js';
import { fmtRate } from '../../format.js';
import { createFishTank } from '../fishtank.js';

const TEMPLATE =
  '<div class="aq" data-ref="tank" role="button" tabindex="0" aria-label="Aquarium — tap to feed the fish">' +
  '<div class="aq__hud" aria-hidden="true"><span data-ref="cpu">CPU --</span><span data-ref="net">↓ --</span></div>' +
  '<div class="aq__hint" data-ref="hint">Tap to feed</div>' +
  '</div>';

function sameData(a, b) {
  return !!b && a.cpu === b.cpu && a.temp === b.temp && a.net === b.net && a.down === b.down &&
    a.playing === b.playing && a.online === b.online;
}

function mountCoralReef(stage, store) {
  stage.innerHTML = TEMPLATE;
  const r = refs(stage);
  const cfg = CONFIG.aquarium;
  const tank = createFishTank(r.tank, { fps: cfg.fps, fishMin: cfg.fishMin, fishMax: cfg.fishMax });

  const unsub = store.subscribe(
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

  let hinted = false;
  let hintTimer = 0;
  function hideHint() {
    if (hinted) return;
    hinted = true;
    toggleClass(r.hint, 'is-gone', true);
  }
  function onClick(e) {
    const b = r.tank.getBoundingClientRect();
    tank.feed(e.clientX - b.left, e.clientY - b.top);
    hideHint();
  }
  function onKey(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tank.feed();
      hideHint();
    }
  }
  r.tank.addEventListener('click', onClick);
  r.tank.addEventListener('keydown', onKey);

  return {
    setActive(on) {
      tank.setRunning(on && !reducedMotion());
      clearTimeout(hintTimer);
      if (on && !hinted) hintTimer = setTimeout(hideHint, cfg.hintMs);
    },
    destroy() {
      clearTimeout(hintTimer);
      r.tank.removeEventListener('click', onClick);
      r.tank.removeEventListener('keydown', onKey);
      if (typeof unsub === 'function') unsub();
      tank.destroy();
      stage.innerHTML = '';
    },
  };
}

export const AQUARIUM_COLLECTION = {
  id: 'aquarium',
  name: 'Aquarium',
  items: [
    {
      id: 'aquarium.reef',
      name: 'Coral Reef Tank',
      mount: mountCoralReef,
    },
  ],
};
