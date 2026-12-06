// engine.js — bộ máy hoạt cảnh xe nét đơn (SVG + requestAnimationFrame).
//
// Đặc điểm:
// - Hạ thấp mặt đường sát đáy (~87% chiều cao) để bầu trời rộng thoáng với nhiều mây, gió, trăng sao.
// - Địa hình gồ ghề + vật lý bay bật khỏi gò đất (jumpPhysics) cho xe bán tải: xe thực sự nhấc bổng
//   khỏi mặt đất khi băng qua đỉnh gò, giãn phuộc lò xo rồi tiếp đất nén giảm chấn + tung bụi đá.
// - Chế độ mưa bão giông (storm): mưa xiên dày đặc, sấm chớp phân nhánh đánh xé trời + chớp sáng,
//   gió bão quật nghiêng cây cối, đèn pha bật xuyên mưa, nước bắn từ bánh sau.

import { observeSize, clamp } from '../../../dom.js';
import { VEHICLE_MODELS } from './models.js';
import { CLOUD_SHAPES, PROP_SHAPES, buildMountainPath, buildBridgeSpan } from './environment.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIND_COUNT = 18;
const PARTICLE_COUNT = 22;
const PEBBLE_COUNT = 14;
const FG_TICK_COUNT = 9;
const RAIN_COUNT = 38;
const SNOW_COUNT = 42;

function svgEl(tag, attrs, html) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i++) el.setAttribute(keys[i], String(attrs[keys[i]]));
  }
  if (html) el.innerHTML = html;
  return el;
}

/** Tạo đường tia sét phân nhánh ziczac từ đám mây xuống chân trời */
function makeLightningPath(startX, startY, endY) {
  let x = startX;
  let y = startY;
  const segs = 7;
  const dy = (endY - startY) / segs;
  let main = 'M' + x.toFixed(1) + ' ' + y.toFixed(1);
  let branch = '';
  for (let i = 1; i <= segs; i++) {
    x += (Math.random() - 0.45) * 44;
    y = startY + i * dy;
    main += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
    if (i === 2 || i === 4) {
      // Nhánh sét phụ tẽ ra bên cạnh
      const dir = i === 2 ? -1 : 1;
      const bx1 = x + dir * (18 + Math.random() * 24);
      const by1 = y + dy * 0.75;
      const bx2 = bx1 + dir * (14 + Math.random() * 20);
      const by2 = by1 + dy * 0.65;
      branch += ' M' + x.toFixed(1) + ' ' + y.toFixed(1) +
        ' L' + bx1.toFixed(1) + ' ' + by1.toFixed(1) +
        ' L' + bx2.toFixed(1) + ' ' + by2.toFixed(1);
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
  const model = VEHICLE_MODELS[scene.vehicle];
  if (!model) throw new Error('Unknown vehicle model: ' + scene.vehicle);

  const isStorm = !!scene.storm;
  const isSnow = !!scene.snow;
  const isBridge = !!scene.bridge;
  el.classList.add('vss', 'vss--' + scene.vehicle);
  if (isStorm) el.classList.add('vss--storm');
  if (isSnow) el.classList.add('vss--snow');
  if (scene.className) el.classList.add(scene.className);

  // ---------------------------------------------------------------- Dựng cây SVG một lần
  const svg = svgEl('svg', {
    class: 'vss__svg',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  // Lớp 0: Trăng khuyết & sao (ẩn khi trời mưa bão)
  const skyLayer = svgEl('g', { class: 'vss__sky' });
  const moonEl = !isStorm
    ? svgEl('path', {
        class: 'v-moon',
        d: 'M8 -14 A14 14 0 1 0 14 8 A11 11 0 1 1 8 -14 Z',
      })
    : null;
  if (moonEl) skyLayer.appendChild(moonEl);

  const stars = [];
  if (!isStorm) {
    const starSeeds = [
      [-0.42, 0.12], [-0.28, 0.22], [-0.14, 0.09], [0.04, 0.18],
      [0.19, 0.11], [0.34, 0.24], [-0.36, 0.31], [0.12, 0.28],
      [-0.04, 0.26], [0.42, 0.14],
    ];
    for (let i = 0; i < starSeeds.length; i++) {
      const st = svgEl('circle', { class: 'v-star', cx: 0, cy: 0, r: i % 3 === 0 ? 1.5 : 1.0 });
      skyLayer.appendChild(st);
      stars.push({ el: st, fx: starSeeds[i][0], fy: starSeeds[i][1] });
    }
  }
  svg.appendChild(skyLayer);

  // Lớp 1: Sấm chớp (chỉ có ở cảnh mưa bão, nằm giữa mây và núi)
  const lightningLayer = isStorm ? svgEl('g', { class: 'vss__lightning' }) : null;
  const boltMain = isStorm ? svgEl('path', { class: 'v-bolt-main', opacity: 0 }) : null;
  const boltBranch = isStorm ? svgEl('path', { class: 'v-bolt-branch', opacity: 0 }) : null;
  if (isStorm) {
    lightningLayer.appendChild(boltBranch);
    lightningLayer.appendChild(boltMain);
    svg.appendChild(lightningLayer);
  }

  // Lớp 2: Mây trôi nhiều tầng rộng khắp bầu trời
  const cloudsLayer = svgEl('g', { class: 'vss__clouds' });
  const clouds = [];
  const cloudCount = scene.clouds || (isStorm ? 8 : 6);
  for (let i = 0; i < cloudCount; i++) {
    const g = svgEl('g', null, CLOUD_SHAPES[i % CLOUD_SHAPES.length]);
    cloudsLayer.appendChild(g);
    clouds.push({
      el: g,
      x: -600 + i * (1200 / cloudCount) + (i % 2) * 55,
      y: -280,
      band: i % 4,
      scale: (isStorm ? 0.95 : 0.72) + (i % 3) * 0.24,
      speed: (scene.cloudSpeed || 24) * (0.7 + (i % 4) * 0.22),
    });
  }
  svg.appendChild(cloudsLayer);

  // Lớp 3: Dãy núi / đường chân trời xa (cuộn vô hạn bằng 2 chu kỳ)
  const mtnPeriod = 900;
  const mtnLayer = svgEl('g', { class: 'vss__mountains' });
  const mtnFar = svgEl('path', {
    class: 'v-mtn-far',
    d: buildMountainPath(scene.mountainKind || 'hills', mtnPeriod, -46, scene.mountainAmp || 110),
  });
  const mtnNear = svgEl('path', {
    class: 'v-mtn-near',
    d: buildMountainPath(scene.mountainKind || 'hills', mtnPeriod, -20, (scene.mountainAmp || 110) * 0.56),
  });
  mtnLayer.appendChild(mtnFar);
  mtnLayer.appendChild(mtnNear);
  svg.appendChild(mtnLayer);

  // Lớp thế giới nghiêng theo độ dốc (đường đèo / leo dốc)
  const worldGroup = svgEl('g', { class: 'vss__world' });
  const slopeDeg = scene.slopeDeg || 0;
  if (slopeDeg) worldGroup.setAttribute('transform', 'rotate(' + slopeDeg + ')');
  svg.appendChild(worldGroup);

  // Lớp 3.5: Cầu treo dây văng (cho cảnh Cầu treo — cuộn vô hạn theo chu kỳ bridgeSpan)
  const bridgeSpan = 920;
  const bridgeGroup = isBridge ? svgEl('g', { class: 'vss__bridge' }) : null;
  if (isBridge) {
    const b = buildBridgeSpan(bridgeSpan, 285);
    bridgeGroup.appendChild(svgEl('path', { class: 'v-bridge-susp', d: b.dSuspenders }));
    bridgeGroup.appendChild(svgEl('path', { class: 'v-bridge-cable', d: b.dCables }));
    bridgeGroup.appendChild(svgEl('path', { class: 'v-bridge-tower', d: b.dTower }));
    worldGroup.appendChild(bridgeGroup);
  }

  // Lớp 4: Cây cối / cột đèn / biển báo / đá phía sau xe
  const bgPropsLayer = svgEl('g', { class: 'vss__props' });
  const propList = scene.props || ['pine', 'pineSmall'];
  const propCount = scene.propCount || 11;
  const propSpan = 1700;
  const props = [];
  for (let i = 0; i < propCount; i++) {
    const kind = propList[i % propList.length];
    const outer = svgEl('g', null, PROP_SHAPES[kind] || PROP_SHAPES.pine);
    const swayEl = outer.querySelector('.v-prop-sway');
    bgPropsLayer.appendChild(outer);
    const spacing = propSpan / propCount;
    const isRoadside = kind === 'lamp' || kind === 'lampDouble' || kind === 'signGantry' ||
      kind === 'chevron' || kind === 'guardpost';
    props.push({
      el: outer,
      swayEl,
      kind,
      x: -propSpan / 2 + i * spacing + ((i * 47) % 50) - 25,
      scale: isRoadside ? 0.92 : 0.72 + ((i * 29) % 42) / 100,
      phase: i * 1.37,
      depth: isRoadside ? 1.0 : 0.8 + (i % 3) * 0.06,
    });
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

  // Lớp mưa bão xiên / bão tuyết dày đặc (phủ đều toàn bầu trời)
  const rainLayer = isStorm ? svgEl('g', { class: 'vss__rain' }) : null;
  const rains = [];
  if (isStorm) {
    for (let i = 0; i < RAIN_COUNT; i++) {
      const len = 34 + (i % 3) * 18;
      const line = svgEl('line', {
        class: i % 4 === 0 ? 'v-rain v-rain--heavy' : 'v-rain',
        x1: 0,
        y1: 0,
        x2: -len * 0.52,
        y2: len,
      });
      rainLayer.appendChild(line);
      rains.push({
        el: line,
        x: -600 + ((i * 73) % 1200),
        y: -360 + ((i * 41) % 440),
        speed: 780 + (i % 4) * 160,
      });
    }
    svg.appendChild(rainLayer);
  }

  const snowLayer = isSnow ? svgEl('g', { class: 'vss__snow' }) : null;
  const snows = [];
  if (isSnow) {
    for (let i = 0; i < SNOW_COUNT; i++) {
      const r = 1.4 + (i % 3) * 1.05;
      const flake = svgEl('circle', { class: i % 3 === 0 ? 'v-snow v-snow--bright' : 'v-snow', cx: 0, cy: 0, r: r.toFixed(1) });
      snowLayer.appendChild(flake);
      snows.push({
        el: flake,
        x: -620 + ((i * 67) % 1240),
        y: -360 + ((i * 37) % 440),
        vx: 360 + (i % 5) * 85,
        vy: 155 + (i % 4) * 55,
        phase: i * 0.9,
      });
    }
    svg.appendChild(snowLayer);
  }

  el.appendChild(svg);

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

    if (moonEl) {
      moonEl.setAttribute('transform', 'translate(' + (-vw * 0.36).toFixed(1) + ',' + (topY + 42).toFixed(1) + ')');
    }
    for (let i = 0; i < stars.length; i++) {
      stars[i].el.setAttribute('cx', (stars[i].fx * vw).toFixed(1));
      stars[i].el.setAttribute('cy', (topY + stars[i].fy * vh * 0.62).toFixed(1));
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
    let y = 0;
    for (let i = 0; i < bumps.length; i++) {
      const b = bumps[i];
      y += Math.sin(wx * b.freq + (b.phase || 0)) * b.amp;
    }
    if (scene.moundAmp) {
      // Gò đất dốc cao gắt (dạng đỉnh nhọn) để xe bán tải băng qua và nhấc bổng khỏi mặt đất
      const m = Math.sin(wx * (scene.moundFreq || 0.0072));
      if (m > 0) y -= Math.pow(m, 2.2) * scene.moundAmp;
    }
    if (scene.rockiness) {
      y += Math.abs(Math.sin(wx * 0.025)) * scene.rockiness - scene.rockiness * 0.5;
    }
    return y;
  }

  // ---------------------------------------------------------------- Trạng thái vật lý & hiệu ứng
  let time = 0;
  let worldX = 0;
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
  let nextBoltIn = isStorm ? 1.1 : 999;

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
    if (!isStorm) return;
    const bx = (Math.random() - 0.5) * viewW * 0.72;
    const bolt = makeLightningPath(bx, topY + 24, -18);
    boltMain.setAttribute('d', bolt.main);
    boltBranch.setAttribute('d', bolt.branch);
    lightningT = 0.34;
    nextBoltIn = 1.6 + Math.random() * 2.4;
  }

  function spawnLandingBurst() {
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
          isStorm ? 'spray' : 'dust'
        );
      }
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

  /** Tương tác chạm từ người dùng: normX (0..1) từ trái sang phải */
  function interact(normX) {
    if (normX == null) normX = 0.4;
    if (isStorm) triggerLightning();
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
            isStorm ? 'spray' : 'drift'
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

    // Sấm chớp ngẫu nhiên trong mưa bão
    if (isStorm) {
      if (lightningT > 0) lightningT = Math.max(0, lightningT - dt);
      nextBoltIn -= dt;
      if (nextBoltIn <= 0) triggerLightning();
    }

    const boosting = boostT > 0;
    const targetSpeed = (scene.baseSpeed || 620) *
      (1 + Math.sin(time * (scene.speedWaveFreq || 0.55)) * (scene.speedWaveAmp || 0.1)) *
      (boosting ? 1.55 : 1);
    speed += (targetSpeed - speed) * Math.min(1, dt * 5.2);
    worldX += speed * dt;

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

    // Cập nhật cây cối / cột đèn / biển báo / đá ven đường
    const propHalf = Math.max(viewW * 0.7, 780);
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      p.x -= speed * p.depth * dt;
      if (p.x < -propHalf) {
        p.x += propHalf * 2 + (i * 23) % 80;
      }
    }

    // Cập nhật vệt gió & vệt tiền cảnh tốc độ cao
    const windHalf = Math.max(viewW * 0.64, 620);
    const windMul = (boosting ? 1.8 : 1) * (isStorm ? 1.35 : 1);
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

    // Cập nhật hạt mưa bão / bão tuyết
    if (isStorm) {
      const halfW = viewW * 0.62;
      const botY = topY + viewH + 40;
      for (let i = 0; i < rains.length; i++) {
        const rn = rains[i];
        rn.x -= rn.speed * 0.56 * dt;
        rn.y += rn.speed * dt;
        if (rn.y > botY || rn.x < -halfW) {
          rn.x = -halfW * 0.5 + Math.random() * (halfW * 2.2);
          rn.y = topY - 40 - Math.random() * 120;
        }
      }
    }
    if (isSnow) {
      const halfW = viewW * 0.64;
      const botY = topY + viewH + 20;
      for (let i = 0; i < snows.length; i++) {
        const sn = snows[i];
        sn.x -= (sn.vx + speed * 0.32) * dt;
        sn.y += (sn.vy + Math.sin(time * 3 + sn.phase) * 28) * dt;
        if (sn.y > botY || sn.x < -halfW) {
          sn.x = -halfW * 0.3 + Math.random() * (halfW * 2.1);
          sn.y = topY - 20 - Math.random() * 100;
        }
      }
    }

    // Sinh hạt bụi / nước bắn / khói lốp khi bánh đang chạm đất
    const grounded = airY > -4;
    if (grounded) {
      const pRate = (scene.particleRate || (isStorm ? 12 : 8)) * (boosting ? 2.2 : 1);
      particleAcc += dt * pRate;
      while (particleAcc >= 1) {
        particleAcc -= 1;
        const rearW = wheelObjs[0];
        const gy = terrainY(worldX + carX + rearW.spec.x);
        if (isStorm) {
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
        } else if (scene.particleKind === 'dust') {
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
          const drifting = Math.abs(Math.sin(time * 0.95)) > 0.48 || boosting;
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
    el.classList.toggle('is-boost', boostT > 0);
    el.classList.toggle('is-flash', flashT > 0);

    // Chớp sét nhấp nháy 2 nhịp ngắn
    if (isStorm) {
      const lit = lightningT > 0 && (lightningT > 0.22 || (lightningT < 0.14 && lightningT > 0.04));
      el.classList.toggle('is-lightning', lit);
      const bOp = lit ? (lightningT > 0.22 ? '1' : '0.78') : '0';
      if (boltMain.getAttribute('opacity') !== bOp) {
        boltMain.setAttribute('opacity', bOp);
        boltBranch.setAttribute('opacity', lit ? '0.68' : '0');
      }
    }

    // 1. Mây
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.el.setAttribute('transform', 'translate(' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ') scale(' + c.scale.toFixed(2) + ')');
    }

    // 2. Núi xa & Cầu treo
    const farOff = -((worldX * 0.06) % mtnPeriod) - mtnPeriod * 0.5;
    const nearOff = -((worldX * 0.16) % mtnPeriod) - mtnPeriod * 0.5;
    mtnFar.setAttribute('transform', 'translate(' + farOff.toFixed(1) + ',0)');
    mtnNear.setAttribute('transform', 'translate(' + nearOff.toFixed(1) + ',0)');
    if (bridgeGroup) {
      const bOff = -((worldX * 0.72) % bridgeSpan) - bridgeSpan * 0.5;
      bridgeGroup.setAttribute('transform', 'translate(' + bOff.toFixed(1) + ',0)');
    }

    // 3. Cây cối / cột đèn / biển báo ven đường (gió bão/tuyết quật nghiêng mạnh hơn)
    const windSwayBase = (isStorm ? -17 : isSnow ? -13 : -7) - (boostT > 0 ? 7 : 0);
    const swayAmp = isStorm ? 6.5 : 4.2;
    const swayFreq = isStorm ? 6.2 : 3.8;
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
    if (isStorm) {
      for (let i = 0; i < rains.length; i++) {
        const rn = rains[i];
        rn.el.setAttribute('transform', 'translate(' + rn.x.toFixed(1) + ',' + rn.y.toFixed(1) + ')');
      }
    }
    if (isSnow) {
      for (let i = 0; i < snows.length; i++) {
        const sn = snows[i];
        sn.el.setAttribute('transform', 'translate(' + sn.x.toFixed(1) + ',' + sn.y.toFixed(1) + ')');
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
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      stopResize();
      svg.remove();
      el.classList.remove('vss', 'vss--' + scene.vehicle, 'vss--storm', 'vss--snow', 'is-boost', 'is-flash', 'is-lightning');
      if (scene.className) el.classList.remove(scene.className);
    },
  };
}
