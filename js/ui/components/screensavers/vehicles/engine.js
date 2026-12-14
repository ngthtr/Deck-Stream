// engine.js — bộ máy hoạt cảnh xe nét đơn (SVG + requestAnimationFrame).
//
// Đặc điểm:
// - Hạ thấp mặt đường sát đáy (~87% chiều cao) để bầu trời rộng thoáng với nhiều mây, gió, trăng sao.
// - Địa hình gồ ghề + vật lý bay bật khỏi gò đất (jumpPhysics) cho xe bán tải: xe thực sự nhấc bổng
//   khỏi mặt đất khi băng qua đỉnh gò, giãn phuộc lò xo rồi tiếp đất nén giảm chấn + tung bụi đá.
// - Chế độ mưa bão giông (storm): mưa xiên dày đặc, sấm chớp phân nhánh đánh xé trời + chớp sáng,
//   gió bão quật nghiêng cây cối, đèn pha bật xuyên mưa, nước bắn từ bánh sau.

import { observeSize, clamp } from '../../../dom.js';
import { CONFIG } from '../../../../config.js';
import { VEHICLE_MODELS } from './models.js';
import {
  CLOUD_SHAPES,
  SUN_MARKUP,
  BIRD_PATH,
  PROP_SHAPES,
  buildMountainPath,
  buildSnowCapPath,
  buildBridgeStructure,
  buildWaterLayer,
} from './environment.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIND_COUNT = 18;
const PARTICLE_COUNT = 22;
const PEBBLE_COUNT = 14;
const FG_TICK_COUNT = 9;
const RAIN_COUNT = 72;
const SNOW_COUNT = 78;
const LEAF_COUNT = 18;
const PETAL_COUNT = 20;
const BIRD_COUNT = 5;

function svgEl(tag, attrs, html) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i++) el.setAttribute(keys[i], String(attrs[keys[i]]));
  }
  if (html) el.innerHTML = html;
  return el;
}

/** Tạo đường tia sét phân nhánh ziczac gắt nhiều nhánh từ đám mây xuống chân trời */
function makeLightningPath(startX, startY, endY) {
  let x = startX;
  let y = startY;
  const segs = 9;
  const dy = (endY - startY) / segs;
  let main = 'M' + x.toFixed(1) + ' ' + y.toFixed(1);
  let branch = '';
  for (let i = 1; i <= segs; i++) {
    x += (Math.random() - 0.48) * 64;
    y = startY + i * dy;
    main += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
    if (i === 2 || i === 4 || i === 6) {
      const dir = i === 4 ? 1 : -1;
      const bx1 = x + dir * (24 + Math.random() * 34);
      const by1 = y + dy * 0.8;
      const bx2 = bx1 + dir * (20 + Math.random() * 28);
      const by2 = by1 + dy * 0.75;
      branch += ' M' + x.toFixed(1) + ' ' + y.toFixed(1) +
        ' L' + bx1.toFixed(1) + ' ' + by1.toFixed(1) +
        ' L' + bx2.toFixed(1) + ' ' + by2.toFixed(1);
      if (i === 2 || i === 4) {
        const sx = bx1 - dir * (14 + Math.random() * 18);
        const sy = by1 + dy * 0.7;
        branch += ' M' + bx1.toFixed(1) + ' ' + by1.toFixed(1) + ' L' + sx.toFixed(1) + ' ' + sy.toFixed(1);
      }
    }
  }
  return { main, branch };
}

/**
 * @param {HTMLElement} el   khung chứa toàn màn hình
 * @param {object} scene     cấu hình hoạt cảnh từ scenes.js
 * @param {{ fps?: number }} [opts]
 */
export function createVehicleScene(el, scene, opts) {
  opts = opts || {};
  const fps = opts.fps || 45;
  const sound = opts.sound || null; // âm thanh môi trường: nhận thời tiết (setEnv) + tia sét (thunder)
  const model = VEHICLE_MODELS[scene.vehicle];
  if (!model) throw new Error('Unknown vehicle model: ' + scene.vehicle);

  el.classList.add('vss', 'vss--' + scene.vehicle);
  if (scene.className) el.classList.add(scene.className);

  // ---------------------------------------------------------------- Hành trình nhiều chặng (Địa hình + Mùa + Thời tiết)
  const rawJourney = (scene.journey && scene.journey.length)
    ? scene.journey
    : [{
        id: 'default',
        label: scene.name || '',
        season: 'summer',
        weather: scene.storm ? 'storm' : (scene.snow ? 'snow' : 'clear'),
        sky: scene.storm ? 'storm' : 'moon',
        length: 8000,
        mountainKind: scene.mountainKind || 'hills',
        mountainAmp: scene.mountainAmp || 110,
        water: 'none',
        bridge: scene.bridge ? 'suspension' : null,
        props: scene.props || ['pine', 'pineSmall'],
      }];

  const stageSpeed = scene.baseSpeed || 620;
  let journeyAcc = 0;
  const stages = rawJourney.map((st, idx) => {
    // `length` trong cấu hình là quãng đường gốc (quyết định độ dài cầu); chặng thực tế kéo dài
    // tối thiểu CONFIG.screensaver.journey.stageSec giây ở tốc độ gốc để mùa / thời tiết không đổi quá nhanh
    const baseLen = st.length || 6000;
    const len = Math.max(baseLen, Math.round((st.durationSec || CONFIG.screensaver.journey.stageSec) * stageSpeed));
    const start = journeyAcc;
    // Cầu giữ nguyên nhịp gốc, đặt giữa chặng
    const bridgeStart = start + (len - baseLen * 0.72) * 0.5;
    journeyAcc += len;
    return {
      id: st.id || ('stage-' + idx),
      label: st.label || '',
      season: st.season || 'summer',
      weather: st.weather || 'clear',
      sky: st.sky || (st.weather === 'storm' || st.weather === 'rain' ? 'storm' : 'moon'),
      snowCap: !!st.snowCap,
      birds: !!st.birds,
      index: idx,
      start,
      end: journeyAcc,
      length: len,
      mountainKind: st.mountainKind || scene.mountainKind || 'hills',
      mountainAmp: st.mountainAmp || scene.mountainAmp || 100,
      water: st.water || 'none',
      bridge: st.bridge || null,
      bridgeStart: st.bridge ? bridgeStart : -1,
      bridgeEnd: st.bridge ? bridgeStart + baseLen * 0.72 : -1,
      props: (st.props && st.props.length) ? st.props : (scene.props || ['pine', 'pineSmall']),
    };
  });
  const journeyTotal = journeyAcc;
  const stageCount = stages.length;

  let hasRain = false;
  let hasStorm = false;
  let hasSnow = false;
  let hasAutumn = false;
  let hasSpring = false;
  let hasBirds = false;
  for (let i = 0; i < stageCount; i++) {
    const st = stages[i];
    if (st.weather === 'rain' || st.weather === 'storm') hasRain = true;
    if (st.weather === 'storm') hasStorm = true;
    if (st.weather === 'snow') hasSnow = true;
    if (st.season === 'autumn') hasAutumn = true;
    if (st.season === 'spring') hasSpring = true;
    if (st.birds) hasBirds = true;
  }

  function smoothstep(t) {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  }

  function wrapMod(x, period) {
    return ((x % period) + period) % period;
  }

  function wrapSigned(dx, period) {
    let d = wrapMod(dx + period * 0.5, period) - period * 0.5;
    return d;
  }

  function stageAt(wx) {
    if (stageCount === 1) return stages[0];
    const m = wrapMod(wx, journeyTotal);
    for (let i = 0; i < stageCount; i++) {
      if (m < stages[i].end) return stages[i];
    }
    return stages[stageCount - 1];
  }

  /** Trả về hệ số [0..1] độ phẳng của mặt đường khi xe tiến vào / đi trên / rời khỏi cầu */
  function bridgeFactor(wx) {
    const m = wrapMod(wx, journeyTotal);
    const ramp = 460;
    let best = 0;
    for (let i = 0; i < stageCount; i++) {
      const st = stages[i];
      if (!st.bridge) continue;
      if (m >= st.bridgeStart && m <= st.bridgeEnd) return 1;
      if (m >= st.bridgeStart - ramp && m < st.bridgeStart) {
        best = Math.max(best, smoothstep((m - (st.bridgeStart - ramp)) / ramp));
      } else if (m > st.bridgeEnd && m <= st.bridgeEnd + ramp) {
        best = Math.max(best, 1 - smoothstep((m - st.bridgeEnd) / ramp));
      }
    }
    return best;
  }

  /** Tính trọng số pha trộn mượt giữa chặng hiện tại và chặng kề bên tại vị trí wx */
  const stageWeightBuf = new Array(stageCount);
  function computeStageWeights(wx) {
    for (let i = 0; i < stageCount; i++) stageWeightBuf[i] = 0;
    if (stageCount === 1) {
      stageWeightBuf[0] = 1;
      return;
    }
    const m = wrapMod(wx, journeyTotal);
    let idx = stageCount - 1;
    for (let i = 0; i < stageCount; i++) {
      if (m < stages[i].end) {
        idx = i;
        break;
      }
    }
    const st = stages[idx];
    const fadeHalf = Math.min(stageSpeed * CONFIG.screensaver.journey.stageFadeSec, st.length * 0.22);
    const distFromStart = m - st.start;
    const distToEnd = st.end - m;
    if (distFromStart < fadeHalf) {
      const prevIdx = (idx - 1 + stageCount) % stageCount;
      const t = smoothstep(0.5 + (distFromStart / (fadeHalf * 2)));
      stageWeightBuf[idx] = t;
      stageWeightBuf[prevIdx] = 1 - t;
    } else if (distToEnd < fadeHalf) {
      const nextIdx = (idx + 1) % stageCount;
      const t = smoothstep(0.5 - (distToEnd / (fadeHalf * 2)));
      stageWeightBuf[idx] = 1 - t;
      stageWeightBuf[nextIdx] = t;
    } else {
      stageWeightBuf[idx] = 1;
    }
  }

  // ---------------------------------------------------------------- Dựng cây SVG một lần
  const svg = svgEl('svg', {
    class: 'vss__svg',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  // Lớp 0: Bầu trời động — Mặt trời tỏa tia (Hè/Xuân/Thu) · Trăng khuyết & sao (Đông/Đêm) · Đàn chim trời
  const skyLayer = svgEl('g', { class: 'vss__sky' });

  const sunGroup = svgEl('g', { class: 'vss__sun', opacity: 0 });
  const sunSpin = svgEl('g', null, SUN_MARKUP);
  sunGroup.appendChild(sunSpin);
  skyLayer.appendChild(sunGroup);

  const moonGroup = svgEl('g', { class: 'vss__moon-sky', opacity: 0 });
  const moonEl = svgEl('path', {
    class: 'v-moon',
    d: 'M8 -14 A14 14 0 1 0 14 8 A11 11 0 1 1 8 -14 Z',
  });
  moonGroup.appendChild(moonEl);
  const stars = [];
  const starSeeds = [
    [-0.42, 0.12], [-0.28, 0.22], [-0.14, 0.09], [0.04, 0.18],
    [0.19, 0.11], [0.34, 0.24], [-0.36, 0.31], [0.12, 0.28],
    [-0.04, 0.26], [0.42, 0.14],
  ];
  for (let i = 0; i < starSeeds.length; i++) {
    const st = svgEl('circle', { class: 'v-star', cx: 0, cy: 0, r: i % 3 === 0 ? 1.6 : 1.1 });
    moonGroup.appendChild(st);
    stars.push({ el: st, fx: starSeeds[i][0], fy: starSeeds[i][1] });
  }
  skyLayer.appendChild(moonGroup);

  const birdsLayer = hasBirds ? svgEl('g', { class: 'vss__birds', opacity: 0 }) : null;
  const birds = [];
  if (hasBirds) {
    for (let i = 0; i < BIRD_COUNT; i++) {
      const b = svgEl('path', { class: 'v-bird', d: BIRD_PATH });
      birdsLayer.appendChild(b);
      birds.push({
        el: b,
        x: -420 + i * 210 + (i % 2) * 45,
        band: 0.18 + (i % 3) * 0.1,
        y: -220,
        speed: 55 + (i % 3) * 18,
        scale: 0.72 + (i % 3) * 0.2,
        phase: i * 1.4,
      });
    }
    skyLayer.appendChild(birdsLayer);
  }
  svg.appendChild(skyLayer);

  // Lớp 1: Sấm chớp (hoạt động ở các chặng mưa bão giông)
  const lightningLayer = hasStorm ? svgEl('g', { class: 'vss__lightning' }) : null;
  const boltMain = hasStorm ? svgEl('path', { class: 'v-bolt-main', opacity: 0 }) : null;
  const boltBranch = hasStorm ? svgEl('path', { class: 'v-bolt-branch', opacity: 0 }) : null;
  if (hasStorm) {
    lightningLayer.appendChild(boltBranch);
    lightningLayer.appendChild(boltMain);
    svg.appendChild(lightningLayer);
  }

  // Lớp 2: Mây trôi nhiều tầng rộng khắp bầu trời
  const cloudsLayer = svgEl('g', { class: 'vss__clouds' });
  const clouds = [];
  const cloudCount = scene.clouds || 7;
  for (let i = 0; i < cloudCount; i++) {
    const g = svgEl('g', null, CLOUD_SHAPES[i % CLOUD_SHAPES.length]);
    cloudsLayer.appendChild(g);
    clouds.push({
      el: g,
      x: -600 + i * (1200 / cloudCount) + (i % 2) * 55,
      y: -280,
      band: i % 4,
      scale: 0.78 + (i % 3) * 0.24,
      speed: (scene.cloudSpeed || 32) * (0.7 + (i % 4) * 0.22),
    });
  }
  svg.appendChild(cloudsLayer);

  // Lớp 3: Dãy núi / đường chân trời xa cho từng chặng (pha mờ mượt + phủ đỉnh tuyết mùa đông)
  const mtnPeriod = 900;
  const mtnLayer = svgEl('g', { class: 'vss__mountains' });
  const mtnGroups = [];
  const mtnKeyMap = Object.create(null);
  const stageMtnIdx = [];
  for (let i = 0; i < stageCount; i++) {
    const st = stages[i];
    const key = st.mountainKind + ':' + st.mountainAmp + ':' + (st.snowCap ? 1 : 0);
    if (mtnKeyMap[key] == null) {
      const g = svgEl('g', { class: 'vss__mtn-biome', opacity: i === 0 ? 1 : 0 });
      const farGroup = svgEl('g', null);
      farGroup.appendChild(svgEl('path', {
        class: 'v-mtn-far',
        d: buildMountainPath(st.mountainKind, mtnPeriod, -46, st.mountainAmp),
      }));
      if (st.snowCap) {
        const capD = buildSnowCapPath(st.mountainKind, mtnPeriod, -46, st.mountainAmp);
        if (capD) farGroup.appendChild(svgEl('path', { class: 'v-snow-cap', d: capD }));
      }
      const near = svgEl('path', {
        class: 'v-mtn-near',
        d: buildMountainPath(st.mountainKind, mtnPeriod, -20, st.mountainAmp * 0.56),
      });
      g.appendChild(farGroup);
      g.appendChild(near);
      mtnLayer.appendChild(g);
      mtnKeyMap[key] = mtnGroups.length;
      mtnGroups.push({ el: g, far: farGroup, near, weight: 0 });
    }
    stageMtnIdx.push(mtnKeyMap[key]);
  }
  svg.appendChild(mtnLayer);

  // Lớp 3.2: Mặt nước (đại dương có sóng + thuyền buồm, hoặc dòng sông êm ả)
  const waterPeriod = 920;
  const waterLayer = svgEl('g', { class: 'vss__water' });
  let hasOcean = false;
  let hasRiver = false;
  for (let i = 0; i < stageCount; i++) {
    if (stages[i].water === 'ocean') hasOcean = true;
    if (stages[i].water === 'river') hasRiver = true;
  }
  function makeWaterGroup(kind) {
    const w = buildWaterLayer(waterPeriod, kind);
    const g = svgEl('g', { class: 'vss__water-' + kind, opacity: 0 });
    g.appendChild(svgEl('path', { class: 'v-water-horizon', d: w.dHorizon }));
    const waves = svgEl('path', { class: 'v-water-wave', d: w.dWaves });
    g.appendChild(waves);
    let boats = null;
    if (w.dBoats) {
      boats = svgEl('path', { class: 'v-water-boat', d: w.dBoats });
      g.appendChild(boats);
    }
    waterLayer.appendChild(g);
    return { el: g, waves, boats };
  }
  const oceanWater = hasOcean ? makeWaterGroup('ocean') : null;
  const riverWater = hasRiver ? makeWaterGroup('river') : null;
  svg.appendChild(waterLayer);

  // Lớp thế giới nghiêng theo độ dốc (đường đèo / leo dốc)
  const worldGroup = svgEl('g', { class: 'vss__world' });
  const slopeDeg = scene.slopeDeg || 0;
  if (slopeDeg) worldGroup.setAttribute('transform', 'rotate(' + slopeDeg + ')');
  svg.appendChild(worldGroup);

  // Lớp 3.5: Các cây cầu hữu hạn trong hành trình (cầu treo, cầu vòm qua sông, cầu giàn thép)
  const bridgesLayer = svgEl('g', { class: 'vss__bridges' });
  const journeyBridges = [];
  for (let i = 0; i < stageCount; i++) {
    const st = stages[i];
    if (!st.bridge) continue;
    const spanLen = st.bridgeEnd - st.bridgeStart;
    const built = buildBridgeStructure(st.bridge, spanLen);
    const g = svgEl('g', { class: 'vss__bridge vss__bridge--' + st.bridge, opacity: 0 });
    g.appendChild(svgEl('path', { class: 'v-bridge-susp', d: built.dSuspenders }));
    g.appendChild(svgEl('path', { class: 'v-bridge-cable', d: built.dCables }));
    g.appendChild(svgEl('path', { class: 'v-bridge-tower', d: built.dTower }));
    bridgesLayer.appendChild(g);
    // Cập nhật lại bridgeEnd khớp chính xác với chiều dài kết cấu cầu đã dựng
    st.bridgeEnd = st.bridgeStart + built.totalWidth;
    journeyBridges.push({
      el: g,
      stage: st,
      start: st.bridgeStart,
      totalWidth: built.totalWidth,
      visible: false,
    });
  }
  worldGroup.appendChild(bridgesLayer);

  // Lớp 4: Cây cối / cột đèn / biển báo / đá ven đường (tự đổi theo từng địa điểm khi cuộn qua)
  const bgPropsLayer = svgEl('g', { class: 'vss__props' });
  const propTemplates = Object.create(null);
  function getPropTemplate(kind) {
    if (!propTemplates[kind]) {
      propTemplates[kind] = svgEl('g', null, PROP_SHAPES[kind] || PROP_SHAPES.pine);
    }
    return propTemplates[kind];
  }
  function isRoadsideKind(kind) {
    return kind === 'lamp' || kind === 'lampDouble' || kind === 'bridgeLamp' ||
      kind === 'signGantry' || kind === 'chevron' || kind === 'guardpost' || kind === 'milepost';
  }
  function applyPropKind(p, kind, slotIdx) {
    if (p.kind === kind && p.el.firstChild) return;
    p.kind = kind;
    while (p.el.firstChild) p.el.removeChild(p.el.firstChild);
    p.el.appendChild(getPropTemplate(kind).cloneNode(true));
    p.swayEl = p.el.querySelector('.v-prop-sway');
    const roadside = isRoadsideKind(kind);
    if (kind === 'lighthouse') {
      p.scale = 1.02;
      p.depth = 0.78;
    } else if (kind === 'windmill') {
      p.scale = 0.96;
      p.depth = 0.82;
    } else if (roadside) {
      p.scale = 0.92;
      p.depth = 1.0;
    } else {
      p.scale = 0.72 + ((slotIdx * 29) % 42) / 100;
      p.depth = 0.8 + (slotIdx % 3) * 0.06;
    }
  }

  // Nếu chặng đầu tiên là cầu (vd: Suspension Bridge), bắt đầu ngay trên mặt cầu cho khung hình đầu ấn tượng
  let worldX = stages[0].bridge ? stages[0].bridgeStart + 420 : 0;

  const propCount = scene.propCount || 11;
  const propSpan = 1700;
  const props = [];
  let propPickCursor = 0;
  const bridgePropsFallback = ['bridgeLamp', 'guardpost'];
  for (let i = 0; i < propCount; i++) {
    const outer = svgEl('g', null);
    bgPropsLayer.appendChild(outer);
    const spacing = propSpan / propCount;
    const x = -propSpan / 2 + i * spacing + ((i * 47) % 50) - 25;
    const wx = worldX + x;
    const st = stageAt(wx);
    const onBridge = bridgeFactor(wx) > 0.35;
    const pool = onBridge ? bridgePropsFallback : st.props;
    const kind = pool[propPickCursor++ % pool.length];
    const slot = {
      el: outer,
      swayEl: null,
      kind: '',
      x,
      scale: 0.9,
      phase: i * 1.37,
      depth: 0.9,
    };
    applyPropKind(slot, kind, i);
    props.push(slot);
  }
  worldGroup.appendChild(bgPropsLayer);

  // Lớp 4.5: Hộ lan ven đường (cho cảnh cao tốc / đường đèo)
  const hasGuardrail = scene.roadStyle === 'highway' || scene.roadStyle === 'touge';
  const railLine = hasGuardrail ? svgEl('path', { class: 'v-guardrail' }) : null;
  const railPosts = hasGuardrail ? svgEl('path', { class: 'v-guardrail-posts' }) : null;
  if (hasGuardrail) {
    worldGroup.appendChild(railPosts);
    worldGroup.appendChild(railLine);
  }

  // Lớp 5: Mặt đường / địa hình gồ ghề + vạch kẻ đường + kết cấu mặt đất
  const terrainLayer = svgEl('g', { class: 'vss__terrain' });
  const roadFill = svgEl('path', { class: 'v-road-fill' });
  const roadLine = svgEl('path', { class: 'v-road-line' });
  const roadSub = svgEl('path', { class: 'v-road-sub' });
  const roadDash = svgEl('path', { class: 'v-road-dash' });
  const roadTexture = svgEl('path', { class: 'v-road-tex' });
  terrainLayer.appendChild(roadFill);
  terrainLayer.appendChild(roadLine);
  terrainLayer.appendChild(roadSub);
  if (scene.roadStyle !== 'offroad') terrainLayer.appendChild(roadDash);
  terrainLayer.appendChild(roadTexture);
  worldGroup.appendChild(terrainLayer);

  // Lớp 6: Hạt khói / bụi / nước bắn / khí thải (pool cố định)
  const particleLayer = svgEl('g', { class: 'vss__particles' });
  const particles = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const c = svgEl('circle', { class: 'v-puff', cx: 0, cy: 0, r: 6, opacity: 0 });
    particleLayer.appendChild(c);
    particles.push({ el: c, life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, r0: 4, r1: 18, kind: 'dust' });
  }
  const pebbles = [];
  for (let i = 0; i < PEBBLE_COUNT; i++) {
    const p = svgEl('path', { class: 'v-pebble', d: 'M-3 0 L3 -1', opacity: 0 });
    particleLayer.appendChild(p);
    pebbles.push({ el: p, life: 0, maxLife: 0.6, x: 0, y: 0, vx: 0, vy: 0, rot: 0, vrot: 0 });
  }
  worldGroup.appendChild(particleLayer);

  // Lớp 7: Chiếc xe chính (bóng gầm + phuộc nhún + thân xe + các bánh xe xoay độc lập)
  const carRoot = svgEl('g', { class: 'vss__car' });
  const shadowLine = scene.roadStyle === 'highway'
    ? svgEl('line', {
        class: 'v-shadow',
        x1: -model.width * 0.42,
        y1: 2,
        x2: model.width * 0.42,
        y2: 2,
      })
    : null;
  if (shadowLine) carRoot.appendChild(shadowLine);

  const strutEls = [];
  const strutsGroup = svgEl('g', { class: 'vss__struts' });
  if (model.hasSuspensionStruts) {
    model.wheels.forEach((w) => {
      const arm = svgEl('line', { class: 'v-strut-arm' });
      const spring = svgEl('path', { class: 'v-strut-coil' });
      strutsGroup.appendChild(arm);
      strutsGroup.appendChild(spring);
      strutEls.push({ w, arm, spring });
    });
  }
  carRoot.appendChild(strutsGroup);

  const bodyGroup = svgEl('g', { class: 'vss__body' }, model.buildBody());
  carRoot.appendChild(bodyGroup);

  const wheelObjs = model.wheels.map((w) => {
    const built = model.buildWheel(w);
    const holder = svgEl('g', { class: 'vss__wheel' });
    if (built.staticMarkup) {
      holder.appendChild(svgEl('g', { class: 'vss__brake' }, built.staticMarkup));
    }
    const spin = svgEl('g', { class: 'vss__wheel-spin' }, built.spinMarkup);
    holder.appendChild(spin);
    carRoot.appendChild(holder);
    return {
      spec: w,
      holder,
      spin,
      y: -w.r,
      angle: 0,
    };
  });
  worldGroup.appendChild(carRoot);

  // Lớp 8: Vệt gió bầu trời + vệt tiền cảnh tốc độ + mưa bão xiên
  const windLayer = svgEl('g', { class: 'vss__wind' });
  const winds = [];
  for (let i = 0; i < WIND_COUNT; i++) {
    const len = 52 + (i % 4) * 38;
    const line = svgEl('line', { class: 'v-wind', x1: 0, y1: 0, x2: len, y2: 0 });
    windLayer.appendChild(line);
    winds.push({
      el: line,
      x: -580 + (i * 97) % 1160,
      y: -320 + (i * 39) % 300,
      len,
      speed: (scene.windSpeed || 780) * (0.68 + (i % 4) * 0.22),
      alpha: 0.18 + (i % 3) * 0.14,
    });
  }
  const fgTicks = [];
  for (let i = 0; i < FG_TICK_COUNT; i++) {
    const len = 24 + (i % 3) * 20;
    const line = svgEl('line', { class: 'v-fg-tick', x1: 0, y1: 0, x2: len, y2: 0 });
    windLayer.appendChild(line);
    fgTicks.push({
      el: line,
      x: -600 + i * 165,
      yOff: 18 + (i % 3) * 10,
      len,
    });
  }
  worldGroup.appendChild(windLayer);

  // Lớp thời tiết & theo mùa (mưa, tuyết, lá thu rơi, cánh hoa anh đào mùa xuân)
  const rainLayer = hasRain ? svgEl('g', { class: 'vss__rain', opacity: 0 }) : null;
  const rains = [];
  if (hasRain) {
    for (let i = 0; i < RAIN_COUNT; i++) {
      const len = 42 + (i % 4) * 14;
      const line = svgEl('line', {
        class: i % 3 === 0 ? 'v-rain v-rain--heavy' : 'v-rain',
        x1: 0,
        y1: 0,
        x2: (-len * 0.62).toFixed(1),
        y2: len,
      });
      rainLayer.appendChild(line);
      rains.push({
        el: line,
        x: -640 + ((i * 59) % 1280),
        y: -380 + ((i * 37) % 460),
        speed: 1080 + (i % 4) * 190,
      });
    }
    svg.appendChild(rainLayer);
  }

  const snowLayer = hasSnow ? svgEl('g', { class: 'vss__snow', opacity: 0 }) : null;
  const snows = [];
  if (hasSnow) {
    for (let i = 0; i < SNOW_COUNT; i++) {
      const r = 1.8 + (i % 4) * 0.85;
      const flake = svgEl('circle', { class: i % 2 === 0 ? 'v-snow v-snow--bright' : 'v-snow', cx: 0, cy: 0, r: r.toFixed(1) });
      snowLayer.appendChild(flake);
      snows.push({
        el: flake,
        x: -640 + ((i * 53) % 1280),
        y: -380 + ((i * 31) % 460),
        vx: 520 + (i % 5) * 105,
        vy: 215 + (i % 4) * 65,
        phase: i * 0.85,
      });
    }
    svg.appendChild(snowLayer);
  }

  const leavesLayer = hasAutumn ? svgEl('g', { class: 'vss__leaves', opacity: 0 }) : null;
  const leaves = [];
  if (hasAutumn) {
    for (let i = 0; i < LEAF_COUNT; i++) {
      const leaf = svgEl('path', {
        class: i % 3 === 0 ? 'v-leaf v-leaf--bright' : 'v-leaf',
        d: 'M-6 0 Q0 -5 7 0 Q0 5 -6 0 Z',
      });
      leavesLayer.appendChild(leaf);
      leaves.push({
        el: leaf,
        x: -600 + ((i * 83) % 1200),
        y: -340 + ((i * 53) % 360),
        vx: 260 + (i % 4) * 65,
        vy: 68 + (i % 4) * 26,
        rot: (i * 47) % 360,
        vrot: (i % 2 === 0 ? 1 : -1) * (120 + (i % 4) * 45),
        phase: i * 1.1,
      });
    }
    svg.appendChild(leavesLayer);
  }

  const petalsLayer = hasSpring ? svgEl('g', { class: 'vss__petals', opacity: 0 }) : null;
  const petals = [];
  if (hasSpring) {
    for (let i = 0; i < PETAL_COUNT; i++) {
      const petal = svgEl('path', {
        class: i % 3 === 0 ? 'v-petal v-petal--bright' : 'v-petal',
        d: 'M-4 -1 Q0 -4 5 0 Q0 4 -4 -1 Z',
      });
      petalsLayer.appendChild(petal);
      petals.push({
        el: petal,
        x: -600 + ((i * 71) % 1200),
        y: -340 + ((i * 43) % 360),
        vx: 210 + (i % 4) * 55,
        vy: 52 + (i % 3) * 22,
        rot: (i * 39) % 360,
        vrot: (i % 2 === 0 ? 1 : -1) * (90 + (i % 3) * 40),
        phase: i * 1.3,
      });
    }
    svg.appendChild(petalsLayer);
  }

  el.appendChild(svg);

  // Nhãn hành trình tinh gọn góc trên trái (hiển thị mùa + địa điểm hiện tại)
  const badgeEl = document.createElement('div');
  badgeEl.className = 'vss__badge';
  badgeEl.setAttribute('aria-hidden', 'true');
  el.appendChild(badgeEl);
  let activeStageId = '';
  let badgePulseTimer = 0;

  // ---------------------------------------------------------------- Kích thước & viewBox responsive
  let viewW = 920;
  let viewH = 420;
  let topY = -365;

  function onResize(w, h) {
    if (!w || !h) return;
    const aspect = w / h;
    const fillRatio = aspect < 1 ? 0.86 : aspect > 1.9 ? 0.66 : 0.74;
    let vw = model.width / fillRatio;
    let vh = vw / aspect;
    const minVh = model.height * 1.65;
    if (vh < minVh) {
      vh = minVh;
      vw = vh * aspect;
    }
    viewW = vw;
    viewH = vh;
    // Hạ thấp mặt đường xuống sát đáy (~87% chiều cao) để bầu trời phía trên rộng thoáng
    topY = -vh * 0.87;

    const celX = (-vw * 0.34).toFixed(1);
    const celY = (topY + 46).toFixed(1);
    sunGroup.setAttribute('transform', 'translate(' + celX + ',' + celY + ')');
    moonEl.setAttribute('transform', 'translate(' + celX + ',' + celY + ')');
    for (let i = 0; i < stars.length; i++) {
      stars[i].el.setAttribute('cx', (stars[i].fx * vw).toFixed(1));
      stars[i].el.setAttribute('cy', (topY + stars[i].fy * vh * 0.62).toFixed(1));
    }
    for (let i = 0; i < birds.length; i++) {
      birds[i].y = topY + birds[i].band * vh * 0.65;
    }
    // Trải mây nhiều tầng khắp phần bầu trời phía trên xe
    const skySpan = Math.max(85, vh * 0.4);
    for (let i = 0; i < clouds.length; i++) {
      clouds[i].y = topY + 54 + (clouds[i].band / 3.2) * skySpan;
    }
    svg.setAttribute('viewBox', (-vw / 2).toFixed(1) + ' ' + topY.toFixed(1) + ' ' + vw.toFixed(1) + ' ' + vh.toFixed(1));
    if (!running) render();
  }

  const stopResize = observeSize(el, onResize);

  // ---------------------------------------------------------------- Địa hình toán học liên tục
  const bumps = scene.bumps || [{ freq: 0.008, amp: 2, phase: 0 }];
  function terrainY(wx) {
    const bf = bridgeFactor(wx);
    const bumpScale = 1 - bf * 0.88;
    let y = 0;
    for (let i = 0; i < bumps.length; i++) {
      const b = bumps[i];
      y += Math.sin(wx * b.freq + (b.phase || 0)) * b.amp * bumpScale;
    }
    if (scene.moundAmp && bf < 0.99) {
      // Gò đất dốc cao gắt (dạng đỉnh nhọn) để xe bán tải băng qua và nhấc bổng khỏi mặt đất
      const m = Math.sin(wx * (scene.moundFreq || 0.0072));
      if (m > 0) y -= Math.pow(m, 2.2) * scene.moundAmp * (1 - bf);
    }
    if (scene.rockiness && bf < 0.99) {
      y += (Math.abs(Math.sin(wx * 0.025)) * scene.rockiness - scene.rockiness * 0.5) * (1 - bf);
    }
    return y;
  }

  // ---------------------------------------------------------------- Trạng thái vật lý & hiệu ứng
  let time = 0;
  let speed = scene.baseSpeed || 620;
  let carX = 0;
  let chassisY = 0;
  let chassisVy = 0;
  let chassisPitch = 0;
  let chassisVpitch = 0;

  // Vật lý bay bật khỏi mặt đất khi qua đỉnh gò đất (Raptor off-road)
  let airY = 0;        // <= 0: khoảng cách nhấc khỏi mặt đất
  let airVy = 0;       // vận tốc dọc khi đang bay
  let prevAvgGy = 0;
  let prevGroundVy = 0;
  let jumpCooldown = 0;

  let boostT = 0;
  let flashT = 0;
  let lightningT = 0;
  let nextBoltIn = 1.4;

  // Trọng số thời tiết & mùa hiện tại (cập nhật mỗi bước từ vị trí worldX)
  const env = {
    sunW: 0,
    moonW: 0,
    birdsW: 0,
    rainW: 0,
    stormW: 0,
    snowW: 0,
    autumnW: 0,
    springW: 0,
    summerW: 0,
    oceanW: 0,
    riverW: 0,
    engine: scene.engineSound || null, // tiếng động cơ cho âm thanh môi trường
    throttle: 1,
  };
  function updateEnvWeights() {
    computeStageWeights(worldX);
    env.sunW = 0;
    env.moonW = 0;
    env.birdsW = 0;
    env.rainW = 0;
    env.stormW = 0;
    env.snowW = 0;
    env.autumnW = 0;
    env.springW = 0;
    env.summerW = 0;
    env.oceanW = 0;
    env.riverW = 0;
    for (let i = 0; i < mtnGroups.length; i++) mtnGroups[i].weight = 0;
    for (let i = 0; i < stageCount; i++) {
      const w = stageWeightBuf[i];
      if (w <= 0) continue;
      const st = stages[i];
      mtnGroups[stageMtnIdx[i]].weight += w;
      if (st.sky === 'sun') env.sunW += w;
      else if (st.sky === 'moon') env.moonW += w;
      if (st.birds) env.birdsW += w;
      if (st.weather === 'rain' || st.weather === 'storm') env.rainW += w;
      if (st.weather === 'storm') env.stormW += w;
      if (st.weather === 'snow') env.snowW += w;
      if (st.season === 'autumn') env.autumnW += w;
      if (st.season === 'spring') env.springW += w;
      if (st.season === 'summer') env.summerW += w;
      if (st.water === 'ocean') env.oceanW += w;
      else if (st.water === 'river') env.riverW += w;
    }
  }

  let particleAcc = 0;
  let exhaustAcc = 0;
  let particleIdx = 0;
  let pebbleIdx = 0;

  function spawnParticle(x, y, vx, vy, r0, r1, maxLife, kind) {
    const p = particles[particleIdx];
    particleIdx = (particleIdx + 1) % PARTICLE_COUNT;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.r0 = r0;
    p.r1 = r1;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.kind = kind;
    p.el.setAttribute(
      'class',
      kind === 'diesel' ? 'v-puff v-puff--diesel'
        : kind === 'drift' ? 'v-puff v-puff--drift'
        : kind === 'spray' ? 'v-puff v-puff--spray'
        : 'v-puff'
    );
  }

  function spawnPebble(x, y, vx, vy) {
    const p = pebbles[pebbleIdx];
    pebbleIdx = (pebbleIdx + 1) % PEBBLE_COUNT;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.rot = Math.random() * 360;
    p.vrot = (Math.random() - 0.5) * 820;
    p.life = 0.5;
    p.maxLife = 0.5;
  }

  function triggerLightning() {
    if (!hasStorm || !boltMain) return;
    const bx = (Math.random() - 0.5) * viewW * 0.76;
    const bolt = makeLightningPath(bx, topY + 18, -14);
    let mainD = bolt.main;
    let branchD = bolt.branch;
    // 45% xác suất sét đánh kép 2 tia cùng lúc cho cơn bão thêm dữ dội
    if (Math.random() < 0.45) {
      const bx2 = bx + (bx > 0 ? -1 : 1) * (140 + Math.random() * 180);
      const bolt2 = makeLightningPath(bx2, topY + 26, -24);
      mainD += ' ' + bolt2.main;
      branchD += ' ' + bolt2.branch;
    }
    boltMain.setAttribute('d', mainD);
    boltBranch.setAttribute('d', branchD);
    lightningT = 0.44;
    if (sound) sound.thunder();
    nextBoltIn = 0.65 + Math.random() * 1.35;
    chassisVy += 26;
  }

  function spawnLandingBurst() {
    const wet = env.rainW > 0.35;
    for (let w = 0; w < wheelObjs.length; w++) {
      const wo = wheelObjs[w];
      const gy = terrainY(worldX + carX + wo.spec.x);
      for (let i = 0; i < 4; i++) {
        spawnParticle(
          carX + wo.spec.x - 16,
          gy - 4,
          -speed * 0.45 - Math.random() * 140,
          -35 - Math.random() * 65,
          6,
          25,
          0.75,
          wet ? 'spray' : (env.snowW > 0.35 ? 'drift' : 'dust')
        );
      }
      if (!wet && env.snowW <= 0.35) {
        for (let i = 0; i < 4; i++) {
          spawnPebble(
            carX + wo.spec.x - 10,
            gy - 3,
            -speed * 0.5 - Math.random() * 150,
            -110 - Math.random() * 110
          );
        }
      }
    }
  }

  /** Tương tác chạm từ người dùng: normX (0..1) từ trái sang phải */
  function interact(normX) {
    if (normX == null) normX = 0.4;
    const isStormNow = env.rainW > 0.35;
    if (env.stormW > 0.35) triggerLightning();
    if (normX > 0.56) {
      flashT = 1.45;
      chassisVy -= 56;
      if (model.id === 'peterbilt389') {
        for (let i = 0; i < 4; i++) {
          spawnParticle(
            carX + model.exhaustPos.x,
            chassisY + model.exhaustPos.y - i * 8,
            -140 - i * 32,
            -105 - i * 18,
            7,
            28,
            1.15,
            'diesel'
          );
        }
      }
    } else {
      boostT = 1.85;
      flashT = Math.max(flashT, 0.6);
      chassisVpitch -= 1.45;
      if (model.id === 'f150Raptor') {
        airVy = -275;
        chassisVpitch -= 0.75;
        spawnLandingBurst();
      } else if (model.id === 'aventadorSvj') {
        for (let i = 0; i < 6; i++) {
          spawnParticle(
            carX + model.wheels[0].x - 20,
            terrainY(worldX + carX + model.wheels[0].x) - 4,
            -260 - Math.random() * 150,
            -22 - Math.random() * 44,
            6,
            24,
            0.8,
            isStormNow ? 'spray' : 'drift'
          );
        }
        for (let i = 0; i < 6; i++) {
          spawnPebble(
            carX + model.exhaustPos.x - 10,
            chassisY + model.exhaustPos.y,
            -340 - Math.random() * 180,
            -45 + Math.random() * 90
          );
        }
      } else if (model.id === 'peterbilt389') {
        for (let i = 0; i < 6; i++) {
          spawnParticle(
            carX + model.exhaustPos.x,
            chassisY + model.exhaustPos.y - i * 6,
            -160 - i * 35,
            -120 - i * 20,
            8,
            32,
            1.3,
            'diesel'
          );
        }
      }
    }
    if (!running) render();
  }

  // ---------------------------------------------------------------- Bước mô phỏng (dt giây)
  function step(dt) {
    time += dt;
    if (boostT > 0) boostT = Math.max(0, boostT - dt);
    if (flashT > 0) flashT = Math.max(0, flashT - dt);
    if (jumpCooldown > 0) jumpCooldown = Math.max(0, jumpCooldown - dt);

    // Cập nhật trọng số thời tiết & mùa theo vị trí hành trình
    updateEnvWeights();
    if (sound) sound.setEnv(env);

    // Sấm chớp ngẫu nhiên khi đang ở chặng mưa bão
    if (hasStorm) {
      if (lightningT > 0) lightningT = Math.max(0, lightningT - dt);
      if (env.stormW > 0.35) {
        nextBoltIn -= dt;
        if (nextBoltIn <= 0) triggerLightning();
      } else {
        nextBoltIn = Math.min(nextBoltIn, 0.9);
      }
    }

    const boosting = boostT > 0;
    const targetSpeed = (scene.baseSpeed || 620) *
      (1 + Math.sin(time * (scene.speedWaveFreq || 0.55)) * (scene.speedWaveAmp || 0.1)) *
      (boosting ? 1.55 : 1);
    speed += (targetSpeed - speed) * Math.min(1, dt * 5.2);
    worldX += speed * dt;
    env.throttle = speed / stageSpeed;

    const cornerWave = scene.cornering ? Math.sin(time * 0.95) * 30 : Math.sin(time * 0.65) * 14;
    const targetCarX = cornerWave + (boosting ? 34 : 0);
    carX += (targetCarX - carX) * Math.min(1, dt * 4.2);

    // Tính cao độ địa hình tại các bánh xe
    let sumY = 0;
    for (let i = 0; i < wheelObjs.length; i++) {
      sumY += terrainY(worldX + carX + wheelObjs[i].spec.x);
    }
    const avgGy = sumY / wheelObjs.length;
    const groundVy = dt > 0.001 ? (avgGy - prevAvgGy) / dt : 0;

    // Vật lý bay bật tự động khi xe bán tải băng qua đỉnh gò đất cao (jumpPhysics)
    if (scene.jumpPhysics && airY === 0 && airVy === 0 && jumpCooldown <= 0) {
      // Vừa leo dốc lên mạnh (prevGroundVy < -105) rồi chạm đỉnh gò bắt đầu đổ dốc xuống → nhấc bổng xe!
      if (prevGroundVy < -105 && groundVy > prevGroundVy + 38) {
        airVy = clamp(prevGroundVy * 1.18, -320, -175);
        chassisVpitch -= 0.72; // hếch nhẹ mũi xe lúc bay khỏi đỉnh gò
        jumpCooldown = 0.7;
      }
    }
    prevAvgGy = avgGy;
    prevGroundVy = groundVy;

    // Cập nhật quỹ đạo bay trên không & tiếp đất
    if (airY < 0 || airVy < 0) {
      airVy += 740 * dt;
      airY += airVy * dt;
      if (airY >= 0) {
        airY = 0;
        if (airVy > 110) {
          chassisVy += Math.min(260, airVy * 0.62); // nén mạnh phuộc khi tiếp đất
          spawnLandingBurst();
        }
        airVy = 0;
      }
    }

    // Bánh xe bám mặt đất hoặc thõng xuống (giãn phuộc) khi đang bay trên không
    const wheelDroop = airY < 0 ? Math.min(26, -airY * 0.42) : 0;
    for (let i = 0; i < wheelObjs.length; i++) {
      const wo = wheelObjs[i];
      const gy = terrainY(worldX + carX + wo.spec.x);
      if (airY < 0) {
        // Khi đang bay, bánh xe nhấc khỏi mặt đất theo thân xe + giãn nhẹ phuộc xuống dưới
        wo.y = Math.min(gy - wo.spec.r, avgGy + airY - wo.spec.r + wheelDroop);
      } else {
        wo.y = gy - wo.spec.r;
      }
      wo.angle = (wo.angle + (speed * dt / wo.spec.r) * (180 / Math.PI)) % 360;
    }

    const firstW = wheelObjs[0];
    const lastW = wheelObjs[wheelObjs.length - 1];
    const groundPitch = Math.atan2(
      (lastW.y + lastW.spec.r) - (firstW.y + firstW.spec.r),
      lastW.spec.x - firstW.spec.x
    );

    const targetY = avgGy + airY + (boosting ? 3.5 : 0);
    const airPitch = airY < 0 ? clamp(airVy * 0.00055, -0.14, 0.14) : 0;
    const cornerPitch = scene.cornering ? Math.sin(time * 0.95 + 0.6) * 0.032 : 0;
    const targetPitch = (airY < 0 ? airPitch : groundPitch) + cornerPitch + (boosting ? -0.048 : 0);

    chassisVy += ((targetY - chassisY) * model.suspensionStiffness - chassisVy * model.suspensionDamping) * dt;
    chassisY += chassisVy * dt;
    chassisY = clamp(chassisY, avgGy + airY - model.maxTravel, avgGy + airY + model.maxTravel * 0.78);

    chassisVpitch += ((targetPitch - chassisPitch) * model.pitchStiffness - chassisVpitch * model.pitchDamping) * dt;
    chassisPitch += chassisVpitch * dt;

    // Cập nhật mây trôi
    const cloudWrap = Math.max(viewW * 0.74, 640);
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x -= (c.speed + speed * 0.045) * dt;
      if (c.x < -cloudWrap) c.x = cloudWrap + 60;
    }

    // Cập nhật cây cối / cột đèn / biển báo / đá ven đường (tự đổi sang cảnh vật của chặng mới khi cuộn vào)
    const propHalf = Math.max(viewW * 0.7, 780);
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      p.x -= speed * p.depth * dt;
      if (p.x < -propHalf) {
        p.x += propHalf * 2 + (i * 23) % 80;
        const spawnWx = worldX + p.x;
        const st = stageAt(spawnWx);
        const onBridge = bridgeFactor(spawnWx) > 0.35;
        const pool = onBridge ? bridgePropsFallback : st.props;
        const nextKind = pool[propPickCursor++ % pool.length];
        applyPropKind(p, nextKind, i);
      }
    }

    // Cập nhật vệt gió & vệt tiền cảnh tốc độ cao
    const windHalf = Math.max(viewW * 0.64, 620);
    const windMul = (boosting ? 1.8 : 1) * (1 + env.stormW * 0.72 + env.rainW * 0.28 + env.snowW * 0.35);
    for (let i = 0; i < winds.length; i++) {
      const w = winds[i];
      w.x -= (w.speed + speed * 0.85) * windMul * dt;
      if (w.x + w.len < -windHalf) {
        w.x = windHalf + Math.random() * 140;
        w.y = topY + 20 + Math.random() * (viewH * 0.78);
      }
    }
    for (let i = 0; i < fgTicks.length; i++) {
      const ft = fgTicks[i];
      ft.x -= speed * 1.48 * dt;
      if (ft.x + ft.len < -windHalf) {
        ft.x = windHalf + Math.random() * 160;
      }
    }

    // Cập nhật đàn chim trời (biển / mùa xuân / mùa thu)
    if (hasBirds && env.birdsW > 0.02) {
      const birdWrap = Math.max(viewW * 0.65, 620);
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        b.x -= (b.speed + speed * 0.06) * dt;
        if (b.x < -birdWrap) b.x = birdWrap + 40 + (i * 31) % 90;
      }
    }

    // Cập nhật hạt mưa / tuyết / lá thu / hoa anh đào theo mùa & thời tiết hiện tại
    const halfWEnv = viewW * 0.64;
    const botYEnv = topY + viewH + 40;
    if (hasRain && env.rainW > 0.02) {
      const rBoost = 1 + env.stormW * 0.32;
      for (let i = 0; i < rains.length; i++) {
        const rn = rains[i];
        rn.x -= rn.speed * 0.66 * rBoost * dt;
        rn.y += rn.speed * rBoost * dt;
        if (rn.y > botYEnv || rn.x < -halfWEnv) {
          rn.x = -halfWEnv * 0.35 + Math.random() * (halfWEnv * 2.5);
          rn.y = topY - 40 - Math.random() * 140;
        }
      }
    }
    if (hasSnow && env.snowW > 0.02) {
      for (let i = 0; i < snows.length; i++) {
        const sn = snows[i];
        sn.x -= (sn.vx + speed * 0.45) * dt;
        sn.y += (sn.vy + Math.sin(time * 4.5 + sn.phase) * 48) * dt;
        if (sn.y > botYEnv || sn.x < -halfWEnv) {
          sn.x = -halfWEnv * 0.2 + Math.random() * (halfWEnv * 2.3);
          sn.y = topY - 20 - Math.random() * 120;
        }
      }
    }
    if (hasAutumn && env.autumnW > 0.02) {
      for (let i = 0; i < leaves.length; i++) {
        const lf = leaves[i];
        lf.x -= (lf.vx + speed * 0.36) * dt;
        lf.y += (lf.vy + Math.sin(time * 2.8 + lf.phase) * 32) * dt;
        lf.rot = (lf.rot + lf.vrot * dt) % 360;
        if (lf.y > botYEnv || lf.x < -halfWEnv) {
          lf.x = -halfWEnv * 0.2 + Math.random() * (halfWEnv * 2.0);
          lf.y = topY - 20 - Math.random() * 110;
        }
      }
    }
    if (hasSpring && env.springW > 0.02) {
      for (let i = 0; i < petals.length; i++) {
        const pt = petals[i];
        pt.x -= (pt.vx + speed * 0.28) * dt;
        pt.y += (pt.vy + Math.sin(time * 2.4 + pt.phase) * 26) * dt;
        pt.rot = (pt.rot + pt.vrot * dt) % 360;
        if (pt.y > botYEnv || pt.x < -halfWEnv) {
          pt.x = -halfWEnv * 0.2 + Math.random() * (halfWEnv * 2.0);
          pt.y = topY - 20 - Math.random() * 110;
        }
      }
    }

    // Sinh hạt bụi / nước bắn / khói lốp thích ứng thời tiết & mặt cầu
    const grounded = airY > -4;
    if (grounded) {
      const wetNow = env.rainW > 0.35;
      const snowNow = env.snowW > 0.35;
      const pRate = (wetNow ? (18 + env.stormW * 8) : snowNow ? 18 : (scene.particleRate || 8)) * (boosting ? 2.2 : 1);
      particleAcc += dt * pRate;
      while (particleAcc >= 1) {
        particleAcc -= 1;
        const rearW = wheelObjs[0];
        const gy = terrainY(worldX + carX + rearW.spec.x);
        if (wetNow) {
          spawnParticle(
            carX + rearW.spec.x - rearW.spec.r * 0.5,
            gy - 4,
            -speed * 0.52 - Math.random() * 60,
            -26 - Math.random() * 44,
            4,
            18,
            0.55,
            'spray'
          );
        } else if (snowNow) {
          spawnParticle(
            carX + rearW.spec.x - rearW.spec.r * 0.45,
            gy - 3,
            -speed * 0.46 - Math.random() * 45,
            -18 - Math.random() * 32,
            5,
            23,
            0.72,
            'drift'
          );
        } else if (scene.particleKind === 'dust' && bridgeFactor(worldX + carX) < 0.5) {
          spawnParticle(
            carX + rearW.spec.x - rearW.spec.r * 0.5,
            gy - 4,
            -speed * 0.48 - Math.random() * 55,
            -20 - Math.random() * 38,
            5,
            22,
            0.7,
            'dust'
          );
          if (Math.random() < 0.55) {
            spawnPebble(
              carX + rearW.spec.x - rearW.spec.r * 0.4,
              gy - 2,
              -speed * 0.58 - Math.random() * 90,
              -80 - Math.random() * 90
            );
          }
        } else if (scene.particleKind === 'drift') {
          const drifting = Math.abs(Math.sin(time * 0.95)) > 0.52 || boosting;
          if (drifting) {
            spawnParticle(
              carX + rearW.spec.x - rearW.spec.r * 0.45,
              gy - 3,
              -speed * 0.44,
              -16 - Math.random() * 28,
              5,
              24,
              0.75,
              'drift'
            );
          }
        }
      }
    }

    // Khói diesel từ ống pô đứng (Peterbilt 389)
    if (model.id === 'peterbilt389') {
      exhaustAcc += dt * (scene.exhaustRate || 6) * (boosting ? 2.1 : 1);
      while (exhaustAcc >= 1) {
        exhaustAcc -= 1;
        spawnParticle(
          carX + model.exhaustPos.x,
          chassisY + model.exhaustPos.y,
          -speed * 0.42 - Math.random() * 35,
          -72 - Math.random() * 30,
          6,
          26,
          1.05,
          'diesel'
        );
      }
    }

    // Cập nhật hạt khói / bụi / đá
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.95;
      p.vy *= 0.96;
    }
    for (let i = 0; i < pebbles.length; i++) {
      const p = pebbles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy += 480 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }
  }

  // ---------------------------------------------------------------- Ghi DOM (chỉ transform / opacity / d)
  function render() {
    updateEnvWeights();
    const curStage = stageAt(worldX);
    if (curStage.id !== activeStageId) {
      activeStageId = curStage.id;
      badgeEl.textContent = curStage.label || '';
      badgeEl.classList.add('is-changing');
      clearTimeout(badgePulseTimer);
      badgePulseTimer = setTimeout(() => {
        badgeEl.classList.remove('is-changing');
      }, 2400);
    }

    el.classList.toggle('is-boost', boostT > 0);
    el.classList.toggle('is-flash', flashT > 0);
    el.classList.toggle('vss--storm', env.stormW > 0.35 || env.rainW > 0.5);
    el.classList.toggle('is-weather-beams', (env.rainW + env.snowW) > 0.35);

    // Chớp sét nhấp nháy 3 nhịp gắt (nháy sáng liên hồi)
    if (hasStorm) {
      const lit = env.stormW > 0.25 && lightningT > 0 && (
        lightningT > 0.31 ||
        (lightningT < 0.25 && lightningT > 0.14) ||
        (lightningT < 0.09 && lightningT > 0.02)
      );
      el.classList.toggle('is-lightning', lit);
      const bOp = lit ? (lightningT > 0.31 ? '1' : '0.88') : '0';
      if (boltMain.getAttribute('opacity') !== bOp) {
        boltMain.setAttribute('opacity', bOp);
        boltBranch.setAttribute('opacity', lit ? '0.86' : '0');
      }
    }

    // 0. Bầu trời (Mặt trời xoay nhẹ / Trăng sao / Đàn chim trời)
    const sunOp = env.sunW < 0.01 ? '0' : env.sunW.toFixed(2);
    if (sunGroup.getAttribute('opacity') !== sunOp) sunGroup.setAttribute('opacity', sunOp);
    if (env.sunW >= 0.01) {
      sunSpin.setAttribute('transform', 'rotate(' + ((time * 7) % 360).toFixed(1) + ')');
    }
    const moonOp = env.moonW < 0.01 ? '0' : env.moonW.toFixed(2);
    if (moonGroup.getAttribute('opacity') !== moonOp) moonGroup.setAttribute('opacity', moonOp);

    if (birdsLayer) {
      const bOp = env.birdsW < 0.01 ? '0' : (env.birdsW * 0.85).toFixed(2);
      if (birdsLayer.getAttribute('opacity') !== bOp) birdsLayer.setAttribute('opacity', bOp);
      if (env.birdsW >= 0.01) {
        for (let i = 0; i < birds.length; i++) {
          const b = birds[i];
          const bob = Math.sin(time * 4.2 + b.phase) * 6;
          const flap = 0.72 + Math.sin(time * 7.5 + b.phase) * 0.28;
          b.el.setAttribute(
            'transform',
            'translate(' + b.x.toFixed(1) + ',' + (b.y + bob).toFixed(1) + ') scale(' + b.scale.toFixed(2) + ',' + (b.scale * flap).toFixed(2) + ')'
          );
        }
      }
    }

    // 1. Mây
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.el.setAttribute('transform', 'translate(' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ') scale(' + c.scale.toFixed(2) + ')');
    }

    // 2. Đường chân trời / dãy núi theo từng chặng hành trình (pha mờ mượt)
    const farOff = -(wrapMod(worldX * 0.06, mtnPeriod)) - mtnPeriod * 0.5;
    const nearOff = -(wrapMod(worldX * 0.16, mtnPeriod)) - mtnPeriod * 0.5;
    for (let i = 0; i < mtnGroups.length; i++) {
      const mg = mtnGroups[i];
      const op = mg.weight < 0.01 ? '0' : mg.weight.toFixed(2);
      if (mg.el.getAttribute('opacity') !== op) mg.el.setAttribute('opacity', op);
      if (mg.weight >= 0.01) {
        mg.far.setAttribute('transform', 'translate(' + farOff.toFixed(1) + ',0)');
        mg.near.setAttribute('transform', 'translate(' + nearOff.toFixed(1) + ',0)');
      }
    }

    // 2.2 Mặt nước (biển có sóng & thuyền buồm / sông chảy êm ả)
    if (oceanWater) {
      const op = env.oceanW < 0.01 ? '0' : env.oceanW.toFixed(2);
      if (oceanWater.el.getAttribute('opacity') !== op) oceanWater.el.setAttribute('opacity', op);
      if (env.oceanW >= 0.01) {
        const wOff = -(wrapMod(worldX * 0.24, waterPeriod)) - waterPeriod * 0.5;
        const bOff = -(wrapMod(worldX * 0.1, waterPeriod)) - waterPeriod * 0.5;
        oceanWater.waves.setAttribute('transform', 'translate(' + wOff.toFixed(1) + ',0)');
        if (oceanWater.boats) oceanWater.boats.setAttribute('transform', 'translate(' + bOff.toFixed(1) + ',0)');
      }
    }
    if (riverWater) {
      const op = env.riverW < 0.01 ? '0' : env.riverW.toFixed(2);
      if (riverWater.el.getAttribute('opacity') !== op) riverWater.el.setAttribute('opacity', op);
      if (env.riverW >= 0.01) {
        const wOff = -(wrapMod(worldX * 0.32, waterPeriod)) - waterPeriod * 0.5;
        riverWater.waves.setAttribute('transform', 'translate(' + wOff.toFixed(1) + ',0)');
      }
    }

    // 2.5 Các cây cầu hữu hạn (cuộn vào từ bên phải, xe chạy qua rồi rời cầu)
    const bridgeMargin = viewW * 0.85;
    for (let i = 0; i < journeyBridges.length; i++) {
      const jb = journeyBridges[i];
      const relX = wrapSigned(jb.start - worldX, journeyTotal);
      const onScreen = relX < bridgeMargin && (relX + jb.totalWidth) > -bridgeMargin;
      if (onScreen) {
        if (!jb.visible) {
          jb.visible = true;
          jb.el.setAttribute('opacity', '1');
        }
        jb.el.setAttribute('transform', 'translate(' + relX.toFixed(1) + ',0)');
      } else if (jb.visible) {
        jb.visible = false;
        jb.el.setAttribute('opacity', '0');
      }
    }

    // 3. Cây cối / cột đèn / biển báo ven đường (gió bão/mưa/tuyết quật nghiêng dữ dội hơn)
    const windSwayBase = -7 - env.stormW * 18 - env.rainW * 7 - env.snowW * 12 - (boostT > 0 ? 7 : 0);
    const swayAmp = 4.2 + env.stormW * 5.8 + env.rainW * 2.2 + env.snowW * 3.2;
    const swayFreq = 3.8 + env.stormW * 4.8 + env.snowW * 2.2;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const gy = terrainY(worldX + p.x) + (p.depth < 0.95 ? -6 : -2);
      p.el.setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + gy.toFixed(1) + ') scale(' + p.scale.toFixed(2) + ')');
      if (p.swayEl) {
        const sway = windSwayBase + Math.sin(time * swayFreq + p.phase) * swayAmp;
        p.swayEl.setAttribute('transform', 'skewX(' + sway.toFixed(1) + ')');
      }
    }

    // 4. Đường / địa hình gồ ghề + hộ lan + vạch kẻ + kết cấu mặt đất
    const halfW = viewW * 0.65;
    const segs = 48;
    const stepX = (halfW * 2) / segs;
    let dLine = '';
    let dSub = '';
    let dRail = '';
    for (let i = 0; i <= segs; i++) {
      const sx = -halfW + i * stepX;
      const sy = terrainY(worldX + sx);
      const cmd = i === 0 ? 'M' : 'L';
      dLine += cmd + sx.toFixed(1) + ' ' + sy.toFixed(1);
      const subY = sy + (scene.roadStyle === 'offroad' ? 16 + Math.sin((worldX + sx) * 0.032) * 3 : 18);
      dSub += cmd + sx.toFixed(1) + ' ' + subY.toFixed(1);
      if (hasGuardrail) {
        dRail += cmd + sx.toFixed(1) + ' ' + (sy - 20).toFixed(1);
      }
    }
    const bottomY = topY + viewH + 150;
    roadFill.setAttribute('d', dLine + ' L' + halfW.toFixed(1) + ' ' + bottomY.toFixed(1) + ' L' + (-halfW).toFixed(1) + ' ' + bottomY.toFixed(1) + ' Z');
    roadLine.setAttribute('d', dLine);
    roadSub.setAttribute('d', dSub);

    if (hasGuardrail) {
      railLine.setAttribute('d', dRail);
      const postPeriod = 84;
      const postOffset = -(worldX % postPeriod);
      let dPosts = '';
      for (let x = -halfW - postPeriod + postOffset; x < halfW + postPeriod; x += postPeriod) {
        const py = terrainY(worldX + x);
        dPosts += 'M' + x.toFixed(1) + ' ' + (py - 22).toFixed(1) + 'V' + (py + 1).toFixed(1);
      }
      railPosts.setAttribute('d', dPosts);
    }

    if (scene.roadStyle !== 'offroad') {
      const dashPeriod = 128;
      const dashLen = 58;
      const dashOffset = -(worldX % dashPeriod);
      let dDash = '';
      let dTex = '';
      for (let x = -halfW - dashPeriod + dashOffset; x < halfW + dashPeriod; x += dashPeriod) {
        const y1 = terrainY(worldX + x) + 9;
        const y2 = terrainY(worldX + x + dashLen) + 9;
        dDash += 'M' + x.toFixed(1) + ' ' + y1.toFixed(1) + 'L' + (x + dashLen).toFixed(1) + ' ' + y2.toFixed(1);
        const tx = x + 64;
        const ty = terrainY(worldX + tx) + 25;
        dTex += 'M' + tx.toFixed(1) + ' ' + ty.toFixed(1) + 'H' + (tx + 22).toFixed(1);
      }
      roadDash.setAttribute('d', dDash);
      roadTexture.setAttribute('d', dTex);
    } else {
      const texPeriod = 76;
      const texOffset = -(worldX % texPeriod);
      let dTex = '';
      for (let x = -halfW - texPeriod + texOffset; x < halfW + texPeriod; x += texPeriod) {
        const gy = terrainY(worldX + x);
        dTex += 'M' + x.toFixed(1) + ' ' + (gy + 8).toFixed(1) + 'L' + (x + 14).toFixed(1) + ' ' + (gy + 7).toFixed(1);
        dTex += 'M' + (x + 34).toFixed(1) + ' ' + (gy + 14).toFixed(1) + 'L' + (x + 44).toFixed(1) + ' ' + (gy + 16).toFixed(1);
      }
      roadTexture.setAttribute('d', dTex);
    }

    // 5. Chiếc xe: bóng, thân xe, phuộc nhún, các bánh xe
    carRoot.setAttribute('transform', 'translate(' + carX.toFixed(1) + ',0)');
    if (shadowLine) {
      const centerGy = terrainY(worldX + carX);
      shadowLine.setAttribute('transform', 'translate(0,' + (centerGy + 2).toFixed(1) + ')');
    }

    const pitchDeg = (chassisPitch * 180) / Math.PI;
    bodyGroup.setAttribute(
      'transform',
      'translate(0,' + chassisY.toFixed(1) + ') rotate(' + pitchDeg.toFixed(2) + ',0,-60)'
    );

    for (let i = 0; i < wheelObjs.length; i++) {
      const wo = wheelObjs[i];
      wo.holder.setAttribute('transform', 'translate(' + wo.spec.x + ',' + wo.y.toFixed(1) + ')');
      wo.spin.setAttribute('transform', 'rotate(' + wo.angle.toFixed(1) + ')');
    }

    if (strutEls.length) {
      for (let i = 0; i < strutEls.length; i++) {
        const st = strutEls[i];
        const wo = wheelObjs[i];
        const topX = st.w.x + (st.w.rear ? 8 : -8);
        const topStrutY = chassisY - 122;
        const botX = st.w.x;
        const botY = wo.y;
        st.arm.setAttribute('x1', topX.toFixed(1));
        st.arm.setAttribute('y1', topStrutY.toFixed(1));
        st.arm.setAttribute('x2', botX.toFixed(1));
        st.arm.setAttribute('y2', botY.toFixed(1));

        const coils = 5;
        let dCoil = 'M' + topX.toFixed(1) + ' ' + (topStrutY + 8).toFixed(1);
        for (let c = 1; c <= coils; c++) {
          const t = c / (coils + 1);
          const cx = topX + (botX - topX) * t + (c % 2 ? 7 : -7);
          const cy = topStrutY + 8 + (botY - topStrutY - 18) * t;
          dCoil += 'L' + cx.toFixed(1) + ' ' + cy.toFixed(1);
        }
        dCoil += 'L' + botX.toFixed(1) + ' ' + (botY - 8).toFixed(1);
        st.spring.setAttribute('d', dCoil);
      }
    }

    // 6. Hạt bụi / khói / nước bắn / đá
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.life <= 0) {
        if (p.el.getAttribute('opacity') !== '0') p.el.setAttribute('opacity', '0');
        continue;
      }
      const prog = 1 - p.life / p.maxLife;
      const r = p.r0 + (p.r1 - p.r0) * prog;
      const op = (1 - prog) * (p.kind === 'diesel' ? 0.58 : 0.5);
      p.el.setAttribute('cx', p.x.toFixed(1));
      p.el.setAttribute('cy', p.y.toFixed(1));
      p.el.setAttribute('r', r.toFixed(1));
      p.el.setAttribute('opacity', op.toFixed(2));
    }
    for (let i = 0; i < pebbles.length; i++) {
      const p = pebbles[i];
      if (p.life <= 0) {
        if (p.el.getAttribute('opacity') !== '0') p.el.setAttribute('opacity', '0');
        continue;
      }
      const op = clamp(p.life / p.maxLife, 0, 1) * 0.78;
      p.el.setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ') rotate(' + p.rot.toFixed(0) + ')');
      p.el.setAttribute('opacity', op.toFixed(2));
    }

    // 7. Vệt gió + vệt tiền cảnh + mưa bão
    for (let i = 0; i < winds.length; i++) {
      const w = winds[i];
      w.el.setAttribute('transform', 'translate(' + w.x.toFixed(1) + ',' + w.y.toFixed(1) + ')');
      w.el.setAttribute('opacity', (w.alpha * (boostT > 0 ? 1.7 : 1)).toFixed(2));
    }
    for (let i = 0; i < fgTicks.length; i++) {
      const ft = fgTicks[i];
      const gy = terrainY(worldX + ft.x) + ft.yOff;
      ft.el.setAttribute('transform', 'translate(' + ft.x.toFixed(1) + ',' + gy.toFixed(1) + ')');
    }
    if (rainLayer) {
      const rOp = env.rainW < 0.01 ? '0' : env.rainW.toFixed(2);
      if (rainLayer.getAttribute('opacity') !== rOp) rainLayer.setAttribute('opacity', rOp);
      if (env.rainW >= 0.01) {
        for (let i = 0; i < rains.length; i++) {
          const rn = rains[i];
          rn.el.setAttribute('transform', 'translate(' + rn.x.toFixed(1) + ',' + rn.y.toFixed(1) + ')');
        }
      }
    }
    if (snowLayer) {
      const sOp = env.snowW < 0.01 ? '0' : env.snowW.toFixed(2);
      if (snowLayer.getAttribute('opacity') !== sOp) snowLayer.setAttribute('opacity', sOp);
      if (env.snowW >= 0.01) {
        for (let i = 0; i < snows.length; i++) {
          const sn = snows[i];
          sn.el.setAttribute('transform', 'translate(' + sn.x.toFixed(1) + ',' + sn.y.toFixed(1) + ')');
        }
      }
    }
    if (leavesLayer) {
      const lOp = env.autumnW < 0.01 ? '0' : env.autumnW.toFixed(2);
      if (leavesLayer.getAttribute('opacity') !== lOp) leavesLayer.setAttribute('opacity', lOp);
      if (env.autumnW >= 0.01) {
        for (let i = 0; i < leaves.length; i++) {
          const lf = leaves[i];
          lf.el.setAttribute('transform', 'translate(' + lf.x.toFixed(1) + ',' + lf.y.toFixed(1) + ') rotate(' + lf.rot.toFixed(0) + ')');
        }
      }
    }
    if (petalsLayer) {
      const pOp = env.springW < 0.01 ? '0' : env.springW.toFixed(2);
      if (petalsLayer.getAttribute('opacity') !== pOp) petalsLayer.setAttribute('opacity', pOp);
      if (env.springW >= 0.01) {
        for (let i = 0; i < petals.length; i++) {
          const pt = petals[i];
          pt.el.setAttribute('transform', 'translate(' + pt.x.toFixed(1) + ',' + pt.y.toFixed(1) + ') rotate(' + pt.rot.toFixed(0) + ')');
        }
      }
    }
  }

  // ---------------------------------------------------------------- Vòng lặp rAF
  let running = false;
  let raf = 0;
  let last = 0;
  const minGap = 1000 / fps - 2;

  function frame(now) {
    raf = 0;
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (last && now - last < minGap) return;
    const dt = last ? Math.min(0.08, (now - last) / 1000) : 0.016;
    last = now;
    step(dt);
    render();
  }

  step(0.016);
  render();

  return {
    interact,
    setRunning(on) {
      on = !!on;
      if (on === running) return;
      running = on;
      last = 0;
      if (on && !raf) raf = requestAnimationFrame(frame);
      if (!on && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    destroy() {
      running = false;
      clearTimeout(badgePulseTimer);
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      stopResize();
      svg.remove();
      badgeEl.remove();
      el.classList.remove(
        'vss',
        'vss--' + scene.vehicle,
        'vss--storm',
        'vss--snow',
        'is-weather-beams',
        'is-boost',
        'is-flash',
        'is-lightning'
      );
      if (scene.className) el.classList.remove(scene.className);
    },
  };
}
