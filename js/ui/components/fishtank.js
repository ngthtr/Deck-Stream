// fishtank.js — bể cá "giống thật", nhiều màu (riêng tab này không theo phong cách tối giản của app).
//
// Cảnh: aquarium/scene.js (nước, cát, rạn xa, tia nắng, rong, san hô, đá, hải quỳ, rương báu, máy sưởi…).
// Sinh vật: aquarium/species.js — 12 loài cá (cá hề ở quanh hải quỳ, đàn cá neon / cá bảy màu bơi theo đàn,
// cá nóc thỉnh thoảng phồng lên…) + cua bò dưới đáy, cá ngựa, sứa.
// Chiều sâu: mỗi con cá có độ sâu z cố định → xa thì nhỏ, nhạt (lẫn vào màu nước), chậm; gần thì to, rõ, nhanh.
// Quay đầu = co scaleX qua 0 (trông như cá xoay người).
//
// Bể "sống" theo dữ liệu (setData): cpu → tốc độ bơi; net (MB/s) → bọt khí từ rương báu + máy sục khí;
// playing → cá nhún theo nhịp + nốt nhạc nhiều màu; hot ('' | 'warn' | 'danger') → máy sưởi đỏ rực, bốc hơi;
// online=false → nước tối lại, cá lờ đờ, tắt sục khí. feed(x, y) → thả thức ăn, cá (và cua) tới ăn.
//
// Hiệu năng (máy Android cũ): gradient chỉ nằm trong hình tĩnh vẽ một lần; mỗi khung (≤ fps) chỉ ghi
// style.transform / style.opacity; rong / tia nắng / mặt nước lắc bằng CSS transform.

import { observeSize, clamp } from '../dom.js';
import { DEFS, SPECIES, SOLO_ORDER, fishSvg, CRAB, SEAHORSE, JELLY } from './aquarium/species.js';
import { SCENE_DEFS, buildScene } from './aquarium/scene.js';

const SPRITE = 'assets/icons.svg';
const BUBBLE_POOL = 36;
const NOTE_POOL = 8;
const FLAKE_POOL = 20;
const TAU = Math.PI * 2;
const NOTE_COLORS = ['#ffd740', '#ff6e9c', '#69f0ae', '#80d8ff', '#ea80fc', '#ffab40'];
const FLAKE_COLORS = ['#ff5252', '#ffd740', '#69f0ae', '#ff9100', '#ff80ab', '#b2ff59'];

const rnd = (a, b) => a + Math.random() * (b - a);

function div(cls, html) {
  const d = document.createElement('div');
  d.className = cls;
  if (html) d.innerHTML = html;
  return d;
}

/**
 * @param {HTMLElement} el  khung bể (position: relative; overflow: hidden)
 * @param {{fps?: number, fishMin?: number, fishMax?: number, schoolMax?: number}} [opts]
 */
export function createFishTank(el, opts) {
  opts = opts || {};
  const fps = opts.fps || 30;
  el.classList.add('tank');

  // gradient / clipPath dùng chung (svg 0×0, không display:none — Chrome cần nó được "vẽ")
  const defs = div('aqs__defs');
  defs.innerHTML = '<svg width="0" height="0" aria-hidden="true" focusable="false">' + DEFS + SCENE_DEFS + '</svg>';
  el.appendChild(defs);
  const sceneBox = div('aqs__scene'); // nền + vật trang trí (dựng lại khi đổi kích thước)
  el.appendChild(sceneBox);
  const dim = div('aqs__dim'); // mất kết nối: nước tối lại
  el.appendChild(dim);

  // ---------------------------------------------------------------- dữ liệu → mục tiêu
  const data = { cpu: 0, net: 0, playing: false, hot: '', online: true };
  let activity = 0.8;
  let music = 0;

  // ---------------------------------------------------------------- kích thước + cảnh
  let W = 0;
  let H = 0;
  let A = null; // anchors của cảnh
  let fishLen = 80;

  // ---------------------------------------------------------------- sinh vật
  let fish = []; // cá đơn + thành viên đàn (đều được vẽ)
  let leaders = []; // con đầu đàn ảo (không vẽ)
  let crab = null;
  let horse = null;
  let jelly = null;

  function makeFish(key, z, extra) {
    const sp = SPECIES[key];
    const node = div('fish fish--' + key, fishSvg(key));
    el.appendChild(node);
    const f = Object.assign({
      key, sp, node, z,
      tail: node.querySelector('.fish__tail'),
      size: rnd(0.85, 1.15),
      x: 0, y: 0, ty: 0, vy: 0, vx: 0,
      dir: Math.random() < 0.5 ? 1 : -1,
      face: 1,
      turn: -1,
      pace: rnd(0.8, 1.2),
      wander: rnd(1, 4),
      phase: rnd(0, TAU),
      ph2: rnd(0, TAU),
      wagKey: '',
      puff: 0, puffT: rnd(15, 40),
      len: 0, w: 0, h: 0,
    }, extra || {});
    f.face = f.dir;
    node.style.zIndex = String(6 + Math.round(z * 20));
    node.style.opacity = (0.55 + 0.45 * z).toFixed(2);
    return f;
  }

  function clearCreatures() {
    fish.forEach((f) => f.node.remove());
    [crab, horse, jelly].forEach((c) => c && c.node.remove());
    fish = [];
    leaders = [];
    crab = horse = jelly = null;
  }

  function populate() {
    clearCreatures();
    const area = W * H;
    const nSolo = clamp(Math.round(area / 38000), opts.fishMin || 5, opts.fishMax || 13);
    for (let i = 0; i < nSolo; i++) {
      const key = SOLO_ORDER[i % SOLO_ORDER.length];
      fish.push(makeFish(key, ((i * 7) % nSolo + 0.5) / nSolo));
    }
    // đàn cá neon (+ nhóm cá bảy màu khi bể đủ rộng)
    const groups = [['tetra', clamp(Math.round(area / 45000), 4, opts.schoolMax || 10), 0.55]];
    if (area > 260000) groups.push(['guppy', clamp(Math.round(area / 150000), 2, 5), 0.8]);
    groups.forEach((g) => {
      const leader = { key: g[0], sp: SPECIES[g[0]], z: g[2], size: 1, x: 0, y: 0, ty: 0, vy: 0, dir: 1, face: 1, turn: -1,
        pace: 1, wander: 1, phase: 0, puff: 0, len: 0, virtual: true };
      leaders.push(leader);
      for (let i = 0; i < g[1]; i++) {
        fish.push(makeFish(g[0], clamp(g[2] + rnd(-0.15, 0.15), 0.05, 0.95), {
          leader, ox: rnd(-1.6, 1.6), oy: rnd(-1.1, 1.1), lag: rnd(1.6, 3.2),
        }));
      }
    });
    crab = { node: div('crab', CRAB.svg), x: W * 0.4, dir: 1, walk: true, t: rnd(2, 5), w: 0, h: 0 };
    horse = { node: div('seahorse', SEAHORSE.svg), x: 0, y: 0, face: 1, phase: rnd(0, TAU), w: 0, h: 0 };
    jelly = { node: div('jelly', JELLY.svg), x: W * 0.55, y: 0, vx: rnd(-6, 6), vy: 0, t: 0, w: 0, h: 0 };
    [crab, horse, jelly].forEach((c) => el.appendChild(c.node));
  }

  const scaleOf = (f) => (0.6 + 0.5 * f.z) * f.size * (1 + 0.35 * (f.puff || 0));

  function sizeFish(f) {
    const sp = f.sp;
    f.len = fishLen * sp.len * f.size;
    f.w = f.len;
    f.h = f.len * (sp.vb[1] / sp.vb[0]);
    if (f.node) {
      f.node.style.width = f.w.toFixed(1) + 'px';
      f.node.style.height = f.h.toFixed(1) + 'px';
    }
  }

  function bounds(f) {
    const s = (0.6 + 0.5 * f.z) * f.size;
    const halfH = f.h * 0.5 * s;
    const col = A.sandY - A.waterY;
    let top = A.waterY + halfH + 4;
    const bottom = A.sandY + (H - A.sandY) * 0.25 - halfH;
    const bt = A.waterY + col * f.sp.band[0];
    const bb = A.waterY + col * f.sp.band[1];
    const margin = f.len * s * 0.62;
    let left = margin;
    let right = W - margin;
    if (f.sp.home === 'anemone') {
      left = Math.max(margin, A.anemoneX - A.u * 1.4);
      right = Math.min(W - margin, A.anemoneX + A.u * 1.4);
      top = Math.max(top, A.anemoneY - A.u * 1.2);
    }
    return {
      top: Math.min(Math.max(top, bt), bottom), bottom: Math.max(top, Math.min(bottom, bb)), margin, left, right,
      hardTop: top, hardBottom: Math.max(top, bottom),
    };
  }
  function place(f) {
    const b = bounds(f);
    f.x = rnd(b.left, Math.max(b.left, b.right));
    f.y = f.ty = rnd(b.top, Math.max(b.top, b.bottom));
  }

  // ---------------------------------------------------------------- bọt, nốt nhạc, thức ăn (pool)
  function pool(n, cls, html) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const d = div(cls, html);
      d.style.opacity = '0';
      el.appendChild(d);
      out.push({ node: d, live: false, x: 0, y: 0, x0: 0, vy: 0, amp: 0, freq: 0, ph: 0, age: 0, size: 0, landed: 0 });
    }
    return out;
  }
  const bubbles = pool(BUBBLE_POOL, 'aqs__bubble');
  const notes = pool(NOTE_POOL, 'aqs__note',
    '<svg class="icon" aria-hidden="true" focusable="false"><use href="' + SPRITE + '#i-note"></use></svg>');
  const flakes = pool(FLAKE_POOL, 'aqs__flake');
  const take = (list) => list.filter((p) => !p.live)[0] || null;
  let bubbleAcc = 0;
  let noteAcc = 0;
  let burst = 0;

  function spawnBubble(src, big) {
    const b = take(bubbles);
    if (!b) return;
    b.live = true;
    b.size = big ? rnd(6, 13) : rnd(3, 8);
    b.node.style.width = b.node.style.height = b.size.toFixed(1) + 'px';
    b.x0 = src[0] + rnd(-5, 5);
    b.y = src[1];
    b.vy = -((A.sandY - A.waterY) * 0.32 + b.size * 7) * rnd(0.85, 1.15);
    b.amp = rnd(2, 6);
    b.freq = rnd(2, 4);
    b.ph = rnd(0, TAU);
    b.age = 0;
  }
  function spawnNote() {
    const n = take(notes);
    if (!n) return;
    n.live = true;
    n.x0 = rnd(W * 0.12, W * 0.88);
    n.y = A.sandY - 10;
    n.vy = -(A.sandY - A.waterY) * rnd(0.12, 0.18);
    n.amp = rnd(6, 14);
    n.freq = rnd(0.8, 1.4);
    n.ph = rnd(0, TAU);
    n.age = 0;
    n.node.style.color = NOTE_COLORS[Math.floor(rnd(0, NOTE_COLORS.length))];
  }

  /** Thả thức ăn quanh điểm (x, y) trong bể (px). Không truyền → chỗ ngẫu nhiên gần mặt nước. */
  function feed(x, y) {
    if (!W) return;
    if (x == null) {
      x = rnd(W * 0.2, W * 0.8);
      y = A.waterY + 4;
    }
    x = clamp(x, 16, W - 16);
    y = clamp(y, A.waterY + 2, A.sandY - 20);
    for (let i = 0; i < 5; i++) {
      const fl = take(flakes);
      if (!fl) break;
      fl.live = true;
      fl.landed = 0;
      fl.x0 = clamp(x + rnd(-22, 22), 8, W - 8);
      fl.x = fl.x0;
      fl.y = y + rnd(-6, 6);
      fl.vy = (A.sandY - A.waterY) * rnd(0.06, 0.09);
      fl.amp = rnd(2, 5);
      fl.freq = rnd(1, 2);
      fl.ph = rnd(0, TAU);
      fl.age = 0;
      fl.node.style.background = FLAKE_COLORS[Math.floor(rnd(0, FLAKE_COLORS.length))];
      fl.node.style.opacity = '1';
    }
    if (!running) render();
  }

  // ---------------------------------------------------------------- dựng cảnh
  function layout(w, h) {
    if (!w || !h || (w === W && h === H)) return;
    W = w;
    H = h;
    const sc = buildScene(W, H);
    A = sc.anchors;
    fishLen = clamp(Math.min((A.sandY - A.waterY) * 0.38, W * (A.portrait ? 0.27 : 0.19)), 56, 180);

    let html = sc.back + '<div class="aqs__surface">' + sc.surface + '</div>';
    sc.items.forEach((it) => {
      html += '<div class="aqs__item ' + it.cls + '" style="left:' + (it.x - it.w / 2).toFixed(1) + 'px;top:' +
        (it.bottom - it.h).toFixed(1) + 'px;width:' + it.w.toFixed(1) + 'px;height:' + it.h.toFixed(1) + 'px;z-index:' + it.z +
        '">' + it.html + '</div>';
    });
    // hơi nóng bốc lên cạnh máy sưởi (chỉ hiện khi CPU nóng)
    html += '<div class="aqs__heat" style="left:' + (A.heaterX - 18).toFixed(1) + 'px;top:' +
      ((A.heaterTop + A.heaterBottom) / 2).toFixed(1) + 'px"><svg width="16" height="60" viewBox="0 0 16 60" aria-hidden="true">' +
      '<path d="M4 60q5 -7 0 -14t0 -14t0 -14t0 -14"/><path d="M12 56q5 -7 0 -14t0 -14t0 -14"/></svg></div>';
    sceneBox.innerHTML = html;

    populate();
    fish.forEach(sizeFish);
    leaders.forEach(sizeFish);
    leaders.forEach(place);
    fish.forEach((f) => {
      if (f.leader) {
        f.x = clamp(f.leader.x + f.ox * f.len, f.len, W - f.len);
        f.y = clamp(f.leader.y + f.oy * f.len * 0.6, A.waterY + f.h, A.sandY - f.h);
      } else place(f);
    });
    crab.w = A.u * 0.62;
    crab.h = crab.w * (CRAB.vb[1] / CRAB.vb[0]);
    horse.w = A.u * 0.42;
    horse.h = horse.w * (SEAHORSE.vb[1] / SEAHORSE.vb[0]);
    horse.x = clamp(A.kelpX + A.u * 0.9, horse.w, W - horse.w);
    jelly.w = A.u * 0.55;
    jelly.h = jelly.w * (JELLY.vb[1] / JELLY.vb[0]);
    jelly.y = A.waterY + (A.sandY - A.waterY) * 0.3;
    [crab, horse, jelly].forEach((c) => {
      c.node.style.width = c.w.toFixed(1) + 'px';
      c.node.style.height = c.h.toFixed(1) + 'px';
    });
    t = 0;
    step(0);
    render();
  }

  // ---------------------------------------------------------------- mô phỏng
  let t = 0;

  function swim(f, dt, food) {
    const s = scaleOf(f);
    const b = bounds(f);
    let speed = W * 0.05 * f.sp.speed * f.pace * activity * (0.6 + 0.4 * f.z);

    // thức ăn gần nhất
    let meal = null;
    let best = W * 0.6;
    food.forEach((p) => {
      const d = Math.abs(p.x - f.x) + Math.abs(p.y - f.y);
      if (d < best) {
        best = d;
        meal = p;
      }
    });
    f.hungry = !!meal;

    f.wander -= dt;
    if (meal) {
      speed *= 1.9;
      f.ty = clamp(meal.y, b.hardTop, b.hardBottom);
      const want = meal.x >= f.x ? 1 : -1;
      if (want !== f.dir && f.turn < 0 && Math.abs(meal.x - f.x) > f.len * s * 0.3) f.turn = 0;
    } else if (f.wander <= 0) {
      f.wander = rnd(3, 8) / Math.max(0.5, activity);
      f.ty = rnd(b.top, Math.max(b.top, b.bottom));
      if (Math.random() < 0.2 && f.turn < 0) f.turn = 0;
    }
    const left = meal ? b.margin : b.left;
    const right = meal ? W - b.margin : b.right;
    if (f.turn < 0 && ((f.dir > 0 && f.x > right) || (f.dir < 0 && f.x < left))) f.turn = 0;

    let face = f.dir;
    let vx = f.dir * speed;
    if (f.turn >= 0) {
      f.turn += dt / (0.55 / clamp(activity, 0.6, 1.6));
      if (f.turn >= 1) {
        f.turn = -1;
        f.dir = -f.dir;
        face = f.dir;
        vx = f.dir * speed * 0.3;
      } else {
        const c = Math.cos(Math.PI * f.turn);
        face = f.dir * c;
        vx = f.dir * speed * c * 0.6;
      }
    }
    f.x = clamp(f.x + vx * dt, b.margin * 0.5, W - b.margin * 0.5);
    f.vy = clamp((f.ty - f.y) * 0.8, -speed * 0.6, speed * 0.6);
    f.y = clamp(f.y + f.vy * dt, b.hardTop, b.hardBottom);
    f.vx = vx;
    f.face = face;
    f.speed = speed;
  }

  function follow(f, dt) {
    const L = f.leader;
    const tx = L.x - L.face * f.ox * f.len * 1.2 + Math.sin(t * 0.9 + f.ph2) * f.len * 0.3;
    const ty = L.y + f.oy * f.len * 0.7 + Math.cos(t * 1.1 + f.ph2) * f.len * 0.2;
    const k = Math.min(1, dt * f.lag);
    const nx = clamp(f.x + (tx - f.x) * k, f.len * 0.4, W - f.len * 0.4);
    f.vx = dt ? (nx - f.x) / dt : 0;
    f.x = nx;
    const ny = clamp(f.y + (ty - f.y) * k, A.waterY + f.h * 0.4, A.sandY - f.h * 0.4);
    f.vy = dt ? (ny - f.y) / dt : 0;
    f.y = ny;
    const want = Math.abs(f.vx) > 2 ? Math.sign(f.vx) : Math.sign(L.face) || 1;
    f.face += (want - f.face) * Math.min(1, dt * 5);
    f.speed = Math.max(Math.abs(f.vx), 8);
    f.hungry = L.hungry;
  }

  function step(dt) {
    t += dt;
    const target = !data.online ? 0.25 :
      0.55 + 1.3 * clamp(data.cpu, 0, 100) / 100 + (data.hot === 'danger' ? 0.5 : data.hot === 'warn' ? 0.3 : 0);
    activity += (target - activity) * Math.min(1, dt * 0.8);
    music += ((data.playing && data.online ? 1 : 0) - music) * Math.min(1, dt * 1.5);

    const food = flakes.filter((p) => p.live && !p.landed);
    leaders.forEach((L) => swim(L, dt, food));
    fish.forEach((f) => {
      if (f.leader) follow(f, dt);
      else swim(f, dt, food);
      // cá nóc: thỉnh thoảng phồng lên vài giây
      if (f.sp.puffer) {
        f.puffT -= dt;
        if (f.puffT <= 0) f.puffT = rnd(25, 50);
        f.puff += ((f.puffT < 3 ? 1 : 0) - f.puff) * Math.min(1, dt * 3);
      }
      // ăn: miệng chạm hạt thức ăn
      const s = scaleOf(f);
      const head = f.x + Math.sign(f.face || 1) * f.len * s * 0.42;
      food.forEach((p) => {
        if (p.live && Math.abs(head - p.x) < f.len * s * 0.25 + 3 && Math.abs(f.y - p.y) < f.h * s * 0.4 + 3) {
          p.live = false;
          p.node.style.opacity = '0';
        }
      });
    });

    // cua: bò qua lại trên cát, dừng nghỉ; có thức ăn rơi xuống cát thì bò tới ăn
    if (crab) {
      const landed = flakes.filter((p) => p.live && p.landed)[0];
      crab.t -= dt;
      if (landed) {
        crab.walk = true;
        crab.dir = landed.x > crab.x ? 1 : -1;
        if (Math.abs(landed.x - crab.x) < crab.w * 0.3) {
          landed.live = false;
          landed.node.style.opacity = '0';
        }
      } else if (crab.t <= 0) {
        crab.walk = !crab.walk;
        crab.t = crab.walk ? rnd(2, 6) : rnd(2, 5);
        if (crab.walk && Math.random() < 0.5) crab.dir = -crab.dir;
      }
      if (crab.walk) crab.x += crab.dir * W * 0.03 * Math.max(0.5, activity) * dt;
      if (crab.x < crab.w * 0.6) crab.dir = 1;
      if (crab.x > W - crab.w * 0.6) crab.dir = -1;
      crab.x = clamp(crab.x, crab.w / 2, W - crab.w / 2);
    }
    // cá ngựa: lơ lửng gần đám rong, nhấp nhô
    if (horse) {
      const home = clamp(A.kelpX + A.u * 0.9, horse.w, W - horse.w);
      const nx = clamp(home + Math.sin(t * 0.12 + horse.phase) * A.u * 0.9, horse.w / 2, W - horse.w / 2);
      const dx = nx - horse.x;
      horse.x = nx;
      if (Math.abs(dx) > 0.01) horse.face += ((dx > 0 ? 1 : -1) - horse.face) * Math.min(1, dt * 2);
      horse.y = A.waterY + (A.sandY - A.waterY) * 0.55 + Math.sin(t * 0.7 + horse.phase) * A.u * 0.35;
    }
    // sứa: co bóp mỗi 2.8 s để nhích lên, rồi chìm dần; trôi ngang chậm
    if (jelly) {
      jelly.t += dt;
      const ph = (jelly.t % 2.8) / 2.8;
      jelly.vy = ph < 0.25 ? -(A.sandY - A.waterY) * 0.09 : (A.sandY - A.waterY) * 0.018;
      jelly.y += jelly.vy * dt * Math.max(0.4, activity * 0.8);
      jelly.x += jelly.vx * dt;
      const top = A.waterY + jelly.h * 0.45;
      const bot = A.waterY + (A.sandY - A.waterY) * 0.7;
      jelly.y = clamp(jelly.y, top, Math.max(top, bot));
      if (jelly.x < jelly.w || jelly.x > W - jelly.w) jelly.vx = -jelly.vx;
      jelly.x = clamp(jelly.x, jelly.w / 2, W - jelly.w / 2);
    }

    // bọt khí theo lưu lượng mạng (thang log): máy sục khí đều đặn, rương báu "ợ" từng đợt
    const rate = data.online ? clamp(Math.log(1 + data.net * 4) / Math.LN2 * 1.6, 0.5, 14) : 0;
    bubbleAcc += rate * dt;
    while (bubbleAcc >= 1) {
      bubbleAcc -= 1;
      spawnBubble(A.stone, false);
    }
    burst -= dt;
    if (data.online && burst <= 0 && dt > 0) {
      burst = rnd(3, 7) / Math.max(0.6, Math.log(2 + data.net));
      const n = Math.round(rnd(2, 5));
      for (let i = 0; i < n; i++) spawnBubble(A.chest, true);
    }
    if (music > 0.5) {
      noteAcc += 0.6 * dt;
      while (noteAcc >= 1) {
        noteAcc -= 1;
        spawnNote();
      }
    }
    bubbles.forEach((p) => {
      if (!p.live) return;
      p.age += dt;
      p.y += p.vy * dt;
      p.x = p.x0 + Math.sin(p.age * p.freq * Math.PI + p.ph) * p.amp * Math.min(1, p.age * 2);
      if (p.y < A.waterY + 2) p.live = false;
    });
    notes.forEach((p) => {
      if (!p.live) return;
      p.age += dt;
      p.y += p.vy * dt;
      p.x = p.x0 + Math.sin(p.age * p.freq * Math.PI + p.ph) * p.amp;
      if (p.y < A.waterY + (A.sandY - A.waterY) * 0.1) p.live = false;
    });
    flakes.forEach((p) => {
      if (!p.live) return;
      p.age += dt;
      if (!p.landed) {
        p.y += p.vy * dt;
        p.x = p.x0 + Math.sin(p.age * p.freq * Math.PI + p.ph) * p.amp;
        if (p.y >= A.crabY - 2) {
          p.y = A.crabY - 2;
          p.landed = t;
        }
      } else if (t - p.landed > 8) {
        p.live = false;
      }
    });
  }

  // ---------------------------------------------------------------- vẽ
  function render() {
    if (!A) return;
    const col = A.sandY - A.waterY;
    fish.forEach((f) => {
      const s = scaleOf(f);
      const bob = Math.sin(t * TAU * 1.6 + f.phase) * col * 0.012 * music + Math.sin(t * 1.3 + f.phase) * 1.5;
      const sp = Math.max(1, f.speed || 1);
      const tilt = clamp(Math.sign(f.face || 1) * Math.atan2(f.vy || 0, sp) * 57.3, -20, 20);
      f.node.style.transform = 'translate3d(' + (f.x - f.w / 2).toFixed(1) + 'px,' + (f.y + bob - f.h / 2).toFixed(1) +
        'px,0) rotate(' + tilt.toFixed(1) + 'deg) scale(' + (s * f.face).toFixed(3) + ',' + s.toFixed(3) + ')';
      const wag = clamp(Math.round((0.8 / Math.max(0.3, activity * (f.hungry ? 1.9 : 1) * f.sp.speed)) * 10) / 10, 0.25, 2);
      const key = String(wag);
      if (key !== f.wagKey) {
        f.wagKey = key;
        f.tail.style.animationDuration = key + 's';
      }
    });
    if (crab) {
      crab.node.style.transform = 'translate3d(' + (crab.x - crab.w / 2).toFixed(1) + 'px,' + (A.crabY - crab.h).toFixed(1) + 'px,0)';
      if (crab.walking !== crab.walk) {
        crab.walking = crab.walk;
        crab.node.classList.toggle('is-walking', crab.walk);
      }
    }
    if (horse) {
      horse.node.style.transform = 'translate3d(' + (horse.x - horse.w / 2).toFixed(1) + 'px,' + (horse.y - horse.h / 2).toFixed(1) +
        'px,0) rotate(' + (Math.sin(t * 0.7 + horse.phase) * 6).toFixed(1) + 'deg) scale(' + horse.face.toFixed(3) + ',1)';
    }
    if (jelly) {
      jelly.node.style.transform = 'translate3d(' + (jelly.x - jelly.w / 2).toFixed(1) + 'px,' + (jelly.y - jelly.h / 2).toFixed(1) +
        'px,0) rotate(' + (Math.sin(t * 0.5) * 8).toFixed(1) + 'deg)';
    }
    bubbles.forEach((p) => {
      if (!p.live) {
        if (p.node.style.opacity !== '0') p.node.style.opacity = '0';
        return;
      }
      const fade = clamp((p.y - A.waterY) / (col * 0.1), 0, 1);
      p.node.style.opacity = (0.9 * fade).toFixed(2);
      p.node.style.transform = 'translate3d(' + (p.x - p.size / 2).toFixed(1) + 'px,' + (p.y - p.size / 2).toFixed(1) + 'px,0)';
    });
    notes.forEach((p) => {
      if (!p.live) {
        if (p.node.style.opacity !== '0') p.node.style.opacity = '0';
        return;
      }
      const fade = Math.min(1, p.age * 1.5) * clamp((p.y - A.waterY - col * 0.1) / (col * 0.2), 0, 1);
      p.node.style.opacity = (0.95 * fade * music).toFixed(2);
      p.node.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0) rotate(' +
        (Math.sin(p.age * 2 + p.ph) * 14).toFixed(1) + 'deg)';
    });
    flakes.forEach((p) => {
      if (!p.live) {
        if (p.node.style.opacity !== '0') p.node.style.opacity = '0';
        return;
      }
      const op = p.landed ? clamp(1 - (t - p.landed) / 8, 0, 1) : 1;
      p.node.style.opacity = op.toFixed(2);
      p.node.style.transform = 'translate3d(' + (p.x - 3.5).toFixed(1) + 'px,' + (p.y - 3.5).toFixed(1) + 'px,0)';
    });
  }

  // ---------------------------------------------------------------- vòng lặp
  let running = false;
  let raf = 0;
  let last = 0;
  const minGap = 1000 / fps - 2;
  function frame(now) {
    raf = 0;
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (last && now - last < minGap) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (!W) return;
    step(dt);
    render();
  }

  const stopResize = observeSize(el, layout);

  return {
    /** Dữ liệu điều khiển bể (chỉ đổi mục tiêu; chuyển động nội suy dần) */
    setData(d) {
      Object.assign(data, d);
      el.classList.toggle('is-hot', data.hot === 'warn');
      el.classList.toggle('is-danger', data.hot === 'danger');
      el.classList.toggle('is-offline', !data.online);
      if (!running) render();
    },
    feed,
    /** Chạy / dừng vòng vẽ (dừng khi trang không hiển thị hoặc giảm chuyển động) */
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
      clearCreatures();
      el.innerHTML = '';
      el.classList.remove('tank', 'is-hot', 'is-danger', 'is-offline');
    },
  };
}
