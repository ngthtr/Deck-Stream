// mechanical-list.js — Bộ sưu tập màn hình chờ Chuyển động Cơ khí (Tourbillon, Động cơ 4 xi-lanh, Hộp số hành tinh).

import { CONFIG } from '../../../config.js';
import { refs, toggleClass, reducedMotion } from '../../dom.js';
import { createMechanicalScene } from './mechanical/engine.js';

const MECH_SCENES = [
  {
    id: 'mech.tourbillon',
    name: 'Skeleton Watch · Tourbillon',
    hint: 'Tap to wind mainspring',
    kind: 'tourbillon',
  },
  {
    id: 'mech.engine',
    name: 'V-Engine · Twin-Turbo',
    hint: 'Tap to redline · synced to PC CPU',
    kind: 'engine',
  },
  {
    id: 'mech.planetary',
    name: 'Planetary Gearbox · Epicyclic',
    hint: 'Tap to shift & reverse drive',
    kind: 'planetary',
  },
];

function createMechItem(scene) {
  return {
    id: scene.id,
    name: scene.name,
    mount(stage, store) {
      stage.innerHTML =
        '<div class="vss-stage" data-ref="box" role="button" tabindex="0" aria-label="' + scene.name + ' — tap to interact">' +
        '<div class="vss__hint" data-ref="hint"></div>' +
        '</div>';
      const r = refs(stage);
      r.hint.textContent = scene.hint || 'Tap to interact';

      const fps = (CONFIG.screensaver && CONFIG.screensaver.fps) || 45;
      const hintMs = (CONFIG.screensaver && CONFIG.screensaver.hintMs) || 5000;
      const engine = createMechanicalScene(r.box, scene, { fps });

      // Gắn tốc độ cơ khí theo % CPU thực của PC
      const unsub = store && store.subscribe
        ? store.subscribe(
            (s) => (s.stats && s.stats.cpu ? s.stats.cpu.load || 0 : 20),
            (cpu) => engine.setCpu(cpu)
          )
        : null;

      let hinted = false;
      let hintTimer = 0;
      function hideHint() {
        if (hinted) return;
        hinted = true;
        toggleClass(r.hint, 'is-gone', true);
      }

      function onClick() {
        engine.interact();
        hideHint();
      }
      function onKey(e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          engine.interact();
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
          if (typeof unsub === 'function') unsub();
          engine.destroy();
          stage.innerHTML = '';
        },
      };
    },
  };
}

export const MECHANICAL_COLLECTION = {
  id: 'mechanical',
  name: 'Mechanical',
  items: MECH_SCENES.map(createMechItem),
};
