// train-list.js — Bộ sưu tập màn hình chờ Tàu hỏa nét đơn (Shinkansen N700S & Tàu hơi nước 4-6-4).

import { CONFIG } from '../../../config.js';
import { refs, toggleClass, reducedMotion } from '../../dom.js';
import { createTrainScene } from './trains/engine.js';

const TRAIN_SCENES = [
  {
    id: 'train.shinkansen.fuji',
    name: 'Shinkansen N700S · Mt. Fuji',
    hint: 'Tap for bullet boost & pantograph spark',
    train: 'shinkansen',
    fuji: true,
    baseSpeed: 1220,
    windSpeed: 1450,
    mountainKind: 'hills',
    mountainAmp: 80,
    props: ['pine', 'oak', 'cypress', 'pineSmall', 'oak'],
  },
  {
    id: 'train.shinkansen.storm',
    name: 'Shinkansen N700S · Storm Viaduct',
    hint: 'Tap for lightning & hyper boost',
    train: 'shinkansen',
    storm: true,
    baseSpeed: 1180,
    windSpeed: 1520,
    mountainKind: 'alpine',
    mountainAmp: 135,
    props: ['pine', 'pineSmall', 'cypress', 'pine'],
  },
  {
    id: 'train.steam.viaduct',
    name: 'Steam 4-6-4 · Stone Viaduct',
    hint: 'Tap for steam whistle & smoke burst',
    train: 'steam',
    baseSpeed: 560,
    windSpeed: 760,
    mountainKind: 'alpine',
    mountainAmp: 140,
    props: ['pine', 'winterPine', 'oak', 'pine', 'cypress', 'pineSmall'],
  },
];

function createTrainItem(scene) {
  return {
    id: scene.id,
    name: scene.name,
    mount(stage) {
      stage.innerHTML =
        '<div class="vss-stage" data-ref="box" role="button" tabindex="0" aria-label="' + scene.name + ' — tap to interact">' +
        '<div class="vss__hint" data-ref="hint"></div>' +
        '</div>';
      const r = refs(stage);
      r.hint.textContent = scene.hint || 'Tap to interact';

      const fps = (CONFIG.screensaver && CONFIG.screensaver.fps) || 45;
      const hintMs = (CONFIG.screensaver && CONFIG.screensaver.hintMs) || 5000;
      const engine = createTrainScene(r.box, scene, { fps });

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
          engine.destroy();
          stage.innerHTML = '';
        },
      };
    },
  };
}

export const TRAIN_COLLECTION = {
  id: 'trains',
  name: 'Trains',
  items: TRAIN_SCENES.map(createTrainItem),
};
