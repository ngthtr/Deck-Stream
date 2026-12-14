// train-list.js — Bộ sưu tập màn hình chờ Tàu hỏa nét đơn (2 hành trình lớn cho Shinkansen N700S & Tàu hơi nước 4-6-4).
// Mỗi tàu có 1 hoạt cảnh duy nhất đi qua đủ 4 mùa, các kiểu thời tiết và nhiều địa hình (Núi Phú Sĩ, sa mạc, cầu vượt sông/biển, ven biển, núi tuyết).

import { CONFIG } from '../../../config.js';
import { refs, toggleClass, reducedMotion } from '../../dom.js';
import { createTrainScene } from './trains/engine.js';

export const TRAIN_SCENES = [
  {
    id: 'train.shinkansen.journey',
    name: 'Shinkansen N700S · Japan Tour',
    hint: 'Tap for bullet boost & pantograph spark',
    train: 'shinkansen',
    baseSpeed: 1180,
    engineSound: { file: 'train-hsr', pitch: 1 },
    windSpeed: 1480,
    journey: [
      {
        id: 'spring-fuji',
        label: 'Spring · Mt. Fuji & Sakura',
        season: 'spring',
        weather: 'clear',
        sky: 'sun',
        fuji: true,
        birds: true,
        length: 8400,
        mountainKind: 'hills',
        mountainAmp: 82,
        water: 'none',
        bridge: null,
        props: ['sakura', 'pine', 'sakura', 'cypress', 'sakura', 'pineSmall'],
      },
      {
        id: 'summer-coast',
        label: 'Summer · Pacific Coast',
        season: 'summer',
        weather: 'clear',
        sky: 'sun',
        birds: true,
        length: 8200,
        mountainKind: 'coast',
        mountainAmp: 80,
        water: 'ocean',
        bridge: null,
        props: ['palm', 'lighthouse', 'coastalPine', 'palm', 'coastalPine'],
      },
      {
        id: 'storm-bridge',
        label: 'Storm · Seto Bay Bridge',
        season: 'autumn',
        weather: 'storm',
        sky: 'storm',
        birds: false,
        length: 6800,
        mountainKind: 'islands',
        mountainAmp: 84,
        water: 'ocean',
        bridge: 'suspension',
        props: ['bridgeLamp', 'guardpost', 'bridgeLamp'],
      },
      {
        id: 'autumn-river',
        label: 'Autumn · Kyoto River Valley',
        season: 'autumn',
        weather: 'clear',
        sky: 'sun',
        birds: true,
        length: 8000,
        mountainKind: 'valley',
        mountainAmp: 96,
        water: 'river',
        bridge: null,
        props: ['maple', 'willow', 'reed', 'maple', 'cypress', 'willow'],
      },
      {
        id: 'winter-hokkaido',
        label: 'Winter · Hokkaido Blizzard',
        season: 'winter',
        weather: 'snow',
        sky: 'moon',
        snowCap: true,
        birds: false,
        length: 8000,
        mountainKind: 'alpine',
        mountainAmp: 152,
        water: 'none',
        bridge: null,
        props: ['winterPine', 'snowBoulder', 'winterPine', 'winterPine', 'snowBoulder'],
      },
      {
        id: 'spring-arch',
        label: 'Spring · River Arch Viaduct',
        season: 'spring',
        weather: 'rain',
        sky: 'storm',
        birds: false,
        length: 6800,
        mountainKind: 'canyon',
        mountainAmp: 124,
        water: 'river',
        bridge: 'arch',
        props: ['sakura', 'willow', 'reed', 'sakura'],
      },
    ],
  },
  {
    id: 'train.steam.journey',
    name: 'Steam 4-6-4 · Continental Express',
    hint: 'Tap for steam whistle & smoke burst',
    train: 'steam',
    baseSpeed: 560,
    engineSound: { file: 'train-steam', pitch: 1 },
    windSpeed: 820,
    journey: [
      {
        id: 'summer-desert',
        label: 'Summer · Desert Canyon',
        season: 'summer',
        weather: 'clear',
        sky: 'sun',
        birds: false,
        length: 5200,
        mountainKind: 'mesa',
        mountainAmp: 122,
        water: 'none',
        bridge: null,
        props: ['cactus', 'desertArch', 'desertRock', 'windmill', 'cactus', 'deadTree'],
      },
      {
        id: 'summer-truss',
        label: 'Summer · River Truss Bridge',
        season: 'summer',
        weather: 'clear',
        sky: 'sun',
        birds: true,
        length: 4400,
        mountainKind: 'valley',
        mountainAmp: 96,
        water: 'river',
        bridge: 'truss',
        props: ['willow', 'reed', 'oak', 'willow'],
      },
      {
        id: 'summer-coast',
        label: 'Summer · Coastal Railway',
        season: 'summer',
        weather: 'clear',
        sky: 'sun',
        birds: true,
        length: 5200,
        mountainKind: 'coast',
        mountainAmp: 84,
        water: 'ocean',
        bridge: null,
        props: ['palm', 'lighthouse', 'coastalPine', 'palm', 'coastalPine'],
      },
      {
        id: 'autumn-valley',
        label: 'Autumn · Maple River Valley',
        season: 'autumn',
        weather: 'clear',
        sky: 'sun',
        birds: true,
        length: 5000,
        mountainKind: 'hills',
        mountainAmp: 112,
        water: 'river',
        bridge: null,
        props: ['maple', 'willow', 'oak', 'reed', 'maple', 'cypress'],
      },
      {
        id: 'winter-alps',
        label: 'Winter · Alpine Snow Express',
        season: 'winter',
        weather: 'snow',
        sky: 'moon',
        snowCap: true,
        birds: false,
        length: 5200,
        mountainKind: 'alpine',
        mountainAmp: 168,
        water: 'none',
        bridge: null,
        props: ['winterPine', 'snowBoulder', 'winterPine', 'winterPine', 'snowBoulder'],
      },
      {
        id: 'storm-gorge',
        label: 'Storm · Gorge Arch Bridge',
        season: 'spring',
        weather: 'storm',
        sky: 'storm',
        birds: false,
        length: 4600,
        mountainKind: 'canyon',
        mountainAmp: 145,
        water: 'river',
        bridge: 'arch',
        props: ['sakura', 'pine', 'boulder', 'sakura', 'pineSmall'],
      },
    ],
  },
];

function createTrainItem(scene) {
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

      const fps = (CONFIG.screensaver && CONFIG.screensaver.fps) || 45;
      const hintMs = (CONFIG.screensaver && CONFIG.screensaver.hintMs) || 5000;
      const engine = createTrainScene(r.box, scene, { fps, sound });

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
