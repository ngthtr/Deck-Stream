// vehicle-list.js — Bộ sưu tập màn hình chờ Ô tô nét đơn (Sports Car, Bán tải, Xe tải đầu kéo).

import { CONFIG } from '../../../config.js';
import { refs, toggleClass, reducedMotion } from '../../dom.js';
import { VEHICLE_SCENES } from './vehicles/scenes.js';
import { createVehicleScene } from './vehicles/engine.js';

function createVehicleItem(scene) {
  return {
    id: scene.id,
    name: scene.name,
    ambience: true, // có âm thanh theo mùa / thời tiết
    mount(stage, store, sound) {
      stage.innerHTML =
        '<div class="vss-stage" data-ref="box" role="button" tabindex="0" aria-label="' + scene.name + ' — tap to interact">' +
        '<div class="vss__hint" data-ref="hint"></div>' +
        '</div>';
      const r = refs(stage);
      r.hint.textContent = scene.hint || 'Tap to interact';

      const fps = (CONFIG.screensaver && CONFIG.screensaver.fps) || 30;
      const hintMs = (CONFIG.screensaver && CONFIG.screensaver.hintMs) || 5000;
      const engine = createVehicleScene(r.box, scene, { fps, sound });

      let hinted = false;
      let hintTimer = 0;
      function hideHint() {
        if (hinted) return;
        hinted = true;
        toggleClass(r.hint, 'is-gone', true);
      }

      function onClick(e) {
        const b = r.box.getBoundingClientRect();
        const normX = b.width > 0 ? (e.clientX - b.left) / b.width : 0.4;
        engine.interact(normX);
        hideHint();
      }
      function onKey(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          engine.interact(0.35);
          hideHint();
        }
      }
      r.box.addEventListener('click', onClick);
      r.box.addEventListener('keydown', onKey);

      return {
        setActive(on) {
          engine.setRunning(on && !reducedMotion());
          clearTimeout(hintTimer);
          if (on && !hinted) hintTimer = setTimeout(hideHint, hintMs);
        },
        destroy() {
          clearTimeout(hintTimer);
          r.box.removeEventListener('click', onClick);
          r.box.removeEventListener('keydown', onKey);
          engine.destroy();
          stage.innerHTML = '';
        },
      };
    },
  };
}

export const VEHICLE_COLLECTION = {
  id: 'vehicles',
  name: 'Vehicles',
  items: VEHICLE_SCENES.map(createVehicleItem),
};
