// typing.js — ô gõ phím (trang Điều khiển, dưới núm Âm lượng / Độ sáng).
//
// Trái: linh vật robot CHẠY mô phỏng tốc độ gõ (kiểu RunCat) với 5 nấc rõ rệt:
//   • Mức 0 (0 WPM — Nghỉ): ngồi nghỉ / ngủ gật zZz / uống cà phê / vươn vai, đường đứng yên
//   • Mức 1 (1–25 WPM — Đi bộ): bước đi thong thả, vạch đường trôi chậm dưới chân
//   • Mức 2 (25–55 WPM — Chạy bộ): chạy nhịp nhàng, hơi ngả người, mắt sáng --accent, nhảy qua đá nhỏ
//   • Mức 3 (55–85 WPM — Nước rút): chúi người kiểu Naruto (hai tay vung ra sau), chân guồng nhanh,
//                                    tung bụi + vệt gió lướt ngang, mắt tập trung > <
//   • Mức 4 (85+ WPM — Phản lực): đeo kính râm, nhấc chân bay lướt trên không với lửa phản lực
//                                 --warn / --danger + tia sét ⚡ phía sau!
// Chạm vào ô linh vật trên điện thoại → robot nhảy bật lên vui nhộn!
// Phải: đồ thị nhịp gõ trôi từ phải sang trái (giữ nguyên đường mượt, chấm nhịp, vòng sóng).

import { CONFIG } from '../../config.js';
import { observeSize, reducedMotion, toggleClass } from '../dom.js';

const SAMPLE_MS = 50;
const SPREAD_MAX_MS = 100;
const PULSE_MS = 180;
const RING_MS = 650;
const MAX_RINGS = 5;
const FADE_STEPS = 8;

const IDLE_ACTS = ['nap', 'coffee', 'look', 'stretch'];
const JUMP_MS = 520;

/**
 * @param {HTMLElement} el  ô (card) rỗng
 * @param {{ getKeys: () => {total:number, available:(boolean|null), error:(string|null)},
 *           onKeys: (cb: (state: object, n: number) => void) => Function }} opts
 */
export function createTypingMeter(el, opts) {
  const cfg = CONFIG.typing;
  const K = cfg.kernel;
  const RISE = K.riseSec * 1000;
  const HOLD = K.holdSec * 1000;
  const END = K.endSec * 1000;
  const AREA = (K.riseSec / 2 + (K.holdSec - K.riseSec) + (K.endSec - K.holdSec) / 2);

  el.classList.add('typing');
  el.innerHTML =
    '<div class="typing__pet" role="button" tabindex="0" aria-label="Running robot companion">' +
    '<canvas class="typing__petcanvas"></canvas>' +
    '</div>' +
    '<div class="typing__strip"><canvas class="typing__canvas"></canvas></div>';

  const petWrap = el.querySelector('.typing__pet');
  const petCanvas = el.querySelector('.typing__petcanvas');
  const pctx = petCanvas.getContext('2d', { alpha: false });
  const strip = el.querySelector('.typing__strip');
  const canvas = el.querySelector('.typing__canvas');
  const ctx = canvas.getContext('2d', { alpha: false });

  let W = 0;
  let H = 0;
  let PW = 0;
  let PH = 0;
  let dpr = 1;
  let colors = null;

  let active = false;
  let raf = 0;
  let lastDraw = 0;
  let lastPetT = 0;
  let lastMsgAt = -1e9;
  let lastKeyAt = -1e9;

  // Dữ liệu đồ thị
  let keys = [];
  let rings = [];
  let curve = [];
  let sampleT = 0;
  let scale = cfg.minScaleWpm;

  // Trạng thái linh vật chạy
  let smoothWpm = 0;
  let stride = 0;       // pha bước chân (tăng tỷ lệ với tốc độ chạy)
  let roadOff = 0;      // vị trí vạch đường trôi (px)
  let obsX = 1.6;       // vị trí hòn đá nhỏ (tỷ lệ theo PW, trôi từ phải sang trái)
  let jumpStart = -1e9; // thời điểm bắt đầu nhảy (né đá hoặc người dùng chạm)
  let idleAct = 'look';
  let idleSince = performance.now();
  let idleDur = 9000;
  let blinkAt = performance.now() + 2600;
  let dust = [];        // { x, y, vx, vy, born, life, kind, col }

  function readColors() {
    const cs = getComputedStyle(el);
    const v = (name, fb) => cs.getPropertyValue(name).trim() || fb;
    colors = {
      bg: v('--card', '#121212'),
      line: v('--line', '#3A3A3A'),
      fill: v('--text', '#E6E6E6'),
      text: v('--text', '#E6E6E6'),
      text2: v('--text-2', '#8C8C8C'),
      accent: v('--accent', '#8AB4F8'),
      warn: v('--warn', '#D9A55B'),
      danger: v('--danger', '#D96C6C'),
      tiers: cfg.tiers.map((t) => v(t.color, '#888')),
    };
  }

  function tierOf(w) {
    let k = 0;
    for (let i = 0; i < cfg.tiers.length; i++) if (w >= cfg.tiers[i].at) k = i;
    return k;
  }

  // 5 nấc tốc độ rõ rệt: 0 nghỉ · 1 đi bộ · 2 chạy bộ · 3 nước rút · 4 phản lực
  function levelOf(w, t) {
    if (w < 1 && t - lastKeyAt > 900) return 0;
    if (w < 25) return 1;
    if (w < 55) return 2;
    if (w < 85) return 3;
    return 4;
  }

  function layoutGraph(w, h) {
    if (!w || !h) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(w * dpr);
    H = Math.round(h * dpr);
    canvas.width = W;
    canvas.height = H;
    readColors();
    drawGraph(performance.now());
    kick();
  }

  function layoutPet(w, h) {
    if (!w || !h) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    PW = Math.round(w * dpr);
    PH = Math.round(h * dpr);
    petCanvas.width = PW;
    petCanvas.height = PH;
    readColors();
    drawPet(wpmAt(performance.now()), performance.now());
    kick();
  }

  function spawnDust(x, y, vx, vy, kind, col, life) {
    dust.push({ x, y, vx, vy, born: performance.now(), life: life || 550, kind, col });
    if (dust.length > 20) dust.shift();
  }

  function nextIdle(now) {
    const pool = IDLE_ACTS.filter((a) => a !== idleAct);
    idleAct = pool[Math.floor(Math.random() * pool.length)];
    idleSince = now;
    idleDur = 8000 + Math.random() * 6000;
  }

  function triggerJump(now, withSpark) {
    if (now - jumpStart < JUMP_MS * 0.75) return;
    jumpStart = now;
    if (withSpark && PW && PH && colors && !reducedMotion()) {
      for (let i = 0; i < 3; i++) {
        spawnDust(
          PW * 0.45 + (Math.random() - 0.5) * 16 * dpr,
          PH * 0.4,
          (Math.random() - 0.5) * 40 * dpr,
          -(28 + Math.random() * 24) * dpr,
          i === 0 ? '★' : '✦',
          colors.accent,
          750
        );
      }
      if (smoothWpm < 1) nextIdle(now);
    }
    kick();
  }

  petWrap.addEventListener('click', () => triggerJump(performance.now(), true));
  petWrap.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerJump(performance.now(), true);
    }
  });

  // ---------------------------------------------------------------- tốc độ (giữ nguyên kernel mượt)
  function kern(d) {
    if (d < 0 || d >= END) return 0;
    if (d < RISE) return smooth(d / RISE);
    if (d < HOLD) return 1;
    return smooth((END - d) / (END - HOLD));
  }

  function wpmAt(t) {
    let s = 0;
    for (let i = keys.length - 1; i >= 0; i--) {
      const d = t - keys[i].t;
      if (d >= END) break;
      s += kern(d);
    }
    const w = (s / AREA) * 12;
    return w < 0.5 ? 0 : w;
  }

  function onKeyMsg(n) {
    const now = performance.now();
    const gap = Math.min(SPREAD_MAX_MS, Math.max(0, now - lastMsgAt));
    lastMsgAt = now;
    for (let i = 0; i < n; i++) {
      const t = now - gap * (1 - (i + 1) / n);
      keys.push({ t, w: 0 });
    }
    for (let i = keys.length - n; i < keys.length; i++) keys[i].w = wpmAt(keys[i].t + RISE);
    lastKeyAt = now;
    if (!reducedMotion()) {
      rings.push(now);
      if (rings.length > MAX_RINGS) rings.shift();
    }
    kick();
  }

  function step(t) {
    const win = cfg.windowSec * 1000;
    if (!curve.length || t - sampleT > win + SAMPLE_MS) {
      sampleT = Math.floor((t - win - SAMPLE_MS) / SAMPLE_MS) * SAMPLE_MS;
      curve = [];
    }
    while (sampleT + SAMPLE_MS <= t) {
      sampleT += SAMPLE_MS;
      curve.push({ t: sampleT, w: wpmAt(sampleT) });
    }
    const from = t - win;
    let b = 0;
    while (b + 1 < curve.length && curve[b + 1].t < from) b++;
    if (b) curve = curve.slice(b);
    let a = 0;
    while (a < keys.length && keys[a].t < from - END) a++;
    if (a) keys = keys.slice(a);
    let r = 0;
    while (r < rings.length && t - rings[r] > RING_MS) r++;
    if (r) rings = rings.slice(r);

    let top = cfg.minScaleWpm;
    for (let i = 0; i < curve.length; i++) if (curve[i].w * 1.25 > top) top = curve[i].w * 1.25;
    scale += (top - scale) * (top > scale ? 0.3 : 0.03);
    return wpmAt(t);
  }

  // ---------------------------------------------------------------- vẽ linh vật chạy bên trái
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function drawPet(wpm, now) {
    if (!PW || !PH || !colors) return;
    const C = colors;
    const rm = reducedMotion();
    const dt = lastPetT ? Math.min(0.1, (now - lastPetT) * 0.001) : 0.033;
    lastPetT = now;
    const t = now * 0.001;

    // Làm mượt tốc độ chạy để chuyển nấc êm
    smoothWpm += (wpm - smoothWpm) * (wpm > smoothWpm ? 0.25 : 0.12);
    if (smoothWpm < 0.4) smoothWpm = 0;
    const lv = levelOf(smoothWpm, now);

    if (lv === 0 && now - idleSince > idleDur) nextIdle(now);

    const blinking = !rm && now > blinkAt && now < blinkAt + 130;
    if (now > blinkAt + 130) blinkAt = now + 2200 + Math.random() * 3400;

    // Cập nhật pha chân & đường trôi theo tốc độ
    const pxSpeed = lv === 0 ? 0 : (28 + smoothWpm * 2.4) * dpr;
    if (!rm && lv > 0) {
      stride += dt * (5.5 + Math.min(130, smoothWpm) * 0.22);
      roadOff = (roadOff + pxSpeed * dt) % (22 * dpr);
      // Hòn đá nhỏ trôi ngang từ mức 2 trở lên — tự nhảy qua khi tới gần!
      if (lv >= 2) {
        obsX -= (pxSpeed * dt) / PW;
        if (obsX < -0.15) obsX = 1.3 + Math.random() * 1.4;
        if (lv < 4 && obsX > 0.46 && obsX < 0.64) triggerJump(now, false);
      } else {
        obsX = 1.6;
      }
      // Hạt bụi (mức 2–3) hoặc tia sét (mức 4)
      if (lv >= 3 && Math.random() < (lv === 4 ? 0.45 : 0.28)) {
        const isRocket = lv === 4;
        spawnDust(
          PW * 0.36,
          PH * (isRocket ? 0.56 : 0.80) + (Math.random() - 0.5) * 6 * dpr,
          -(45 + smoothWpm * 0.8) * dpr,
          -(4 + Math.random() * 14) * dpr,
          isRocket ? '⚡' : 'dot',
          isRocket ? (Math.random() < 0.5 ? C.warn : C.danger) : C.text2,
          isRocket ? 420 : 480
        );
      }
    }

    pctx.globalAlpha = 1;
    pctx.fillStyle = C.bg;
    pctx.fillRect(0, 0, PW, PH);

    const s = Math.min(PH * 0.0118, PW * 0.0108);
    const floorY = Math.round(PH * 0.85);
    const cx = PW * (lv >= 3 ? 0.52 : 0.46);

    // ---- Mặt đường + vạch trôi từ phải sang trái
    pctx.strokeStyle = C.line;
    pctx.lineWidth = Math.max(1, Math.round(dpr));
    pctx.beginPath();
    pctx.moveTo(4 * dpr, floorY);
    pctx.lineTo(PW - 4 * dpr, floorY);
    pctx.stroke();

    const stepPx = 22 * dpr;
    pctx.fillStyle = C.line;
    for (let x = PW - roadOff; x > 0; x -= stepPx) {
      pctx.fillRect(Math.round(x), floorY + Math.round(3 * dpr), Math.round(6 * dpr), Math.max(1, Math.round(1.5 * dpr)));
    }

    // Hòn đá nhỏ trên đường (mức 2–4)
    if (lv >= 2 && obsX > -0.1 && obsX < 1.1) {
      const ox = obsX * PW;
      pctx.fillStyle = C.line;
      pctx.beginPath();
      pctx.moveTo(ox - 5 * s, floorY);
      pctx.lineTo(ox - 2 * s, floorY - 6 * s);
      pctx.lineTo(ox + 3 * s, floorY - 5 * s);
      pctx.lineTo(ox + 6 * s, floorY);
      pctx.closePath();
      pctx.fill();
    }

    // 4 chấm cường độ nhỏ ở đáy
    const dotR = Math.max(1.4, 1.7 * s);
    const dotGap = 7 * s;
    const dotY = Math.round(PH * 0.94);
    for (let i = 1; i <= 4; i++) {
      pctx.fillStyle = i <= lv ? (lv >= 4 ? C.warn : lv >= 2 ? C.accent : C.text) : C.line;
      pctx.beginPath();
      pctx.arc(PW * 0.5 + (i - 2.5) * dotGap, dotY, dotR, 0, Math.PI * 2);
      pctx.fill();
    }

    // ---- Vệt gió ngang khi chạy nhanh (mức 3–4)
    if (lv >= 3 && !rm) {
      pctx.strokeStyle = lv === 4 ? C.warn : C.accent;
      pctx.globalAlpha = 0.45;
      pctx.lineWidth = Math.max(1, 1.2 * dpr);
      for (let i = 0; i < 3; i++) {
        const wy = PH * (0.24 + i * 0.22);
        const wx = PW - ((now * (lv === 4 ? 0.35 : 0.22) + i * 57) % (PW + 30 * dpr));
        pctx.beginPath();
        pctx.moveTo(wx, wy);
        pctx.lineTo(wx + (lv === 4 ? 18 : 11) * dpr, wy);
        pctx.stroke();
      }
      pctx.globalAlpha = 1;
    }

    // ---- Quỹ đạo nhảy + độ nhún + góc nghiêng theo từng mức
    const jp = (now - jumpStart) / JUMP_MS;
    const jumpY = jp >= 0 && jp < 1 ? -Math.sin(jp * Math.PI) * 18 * s : 0;

    let bob = 0;
    let lean = 0;
    if (lv === 0) {
      if (!rm) {
        if (idleAct === 'nap') bob = 4 * s + Math.sin(t * 1.7) * 1.2 * s;
        else if (idleAct === 'stretch') bob = -Math.max(0, Math.sin(t * 2.2)) * 3 * s;
        else bob = Math.sin(t * 2.2) * 1.2 * s;
      }
    } else if (lv === 1) {
      bob = rm ? 0 : -Math.abs(Math.sin(stride)) * 2.5 * s;
      lean = 0.05;
    } else if (lv === 2) {
      bob = rm ? 0 : -Math.abs(Math.sin(stride)) * 5 * s;
      lean = 0.16;
    } else if (lv === 3) {
      bob = rm ? 0 : -Math.abs(Math.sin(stride)) * 4 * s;
      lean = 0.34; // chạy nước rút chúi người mạnh kiểu Naruto
    } else {
      // Mức 4: bay lướt phản lực khỏi mặt đất!
      bob = -11 * s + (rm ? 0 : Math.sin(t * 16) * 2.2 * s);
      lean = 0.48;
    }

    const bodyCol = lv >= 4 ? C.warn : lv >= 3 ? C.accent : lv >= 1 ? C.text : C.text2;

    pctx.save();
    pctx.translate(cx, floorY + bob + jumpY);
    pctx.rotate(lean);
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    pctx.lineWidth = Math.max(1.4, 2.1 * s);

    // ---- Lửa phản lực sau chân/lưng (mức 4)
    if (lv === 4) {
      const fl = rm ? 12 * s : (11 + Math.sin(t * 40) * 5) * s;
      pctx.strokeStyle = C.danger;
      pctx.beginPath();
      pctx.moveTo(-12 * s, -16 * s);
      pctx.lineTo(-14 * s - fl, -13 * s);
      pctx.moveTo(-11 * s, -10 * s);
      pctx.lineTo(-14 * s - fl * 0.8, -8 * s);
      pctx.stroke();
      pctx.strokeStyle = C.warn;
      pctx.beginPath();
      pctx.moveTo(-12 * s, -13 * s);
      pctx.lineTo(-14 * s - fl * 1.15, -11 * s);
      pctx.stroke();
    }

    // ---- Chữ zZz khi nghỉ ngủ gật
    if (lv === 0 && idleAct === 'nap') {
      pctx.fillStyle = C.text2;
      for (let i = 0; i < 3; i++) {
        const p = rm ? i * 0.3 : (t * 0.45 + i / 3) % 1;
        pctx.globalAlpha = Math.sin(p * Math.PI) * 0.85;
        pctx.font = Math.round((7 + i * 2) * s) + 'px sans-serif';
        pctx.fillText(i === 2 ? 'Z' : 'z', 14 * s + p * 10 * s, -44 * s - p * 13 * s);
      }
      pctx.globalAlpha = 1;
    }

    // ---- Chân (đứng yên / đi bộ / chạy / guồng tít / bay duỗi chân)
    pctx.strokeStyle = bodyCol;
    if (lv === 0 && idleAct === 'nap') {
      pctx.beginPath();
      pctx.moveTo(-6 * s, -10 * s);
      pctx.lineTo(-13 * s, -2 * s);
      pctx.moveTo(6 * s, -10 * s);
      pctx.lineTo(13 * s, -2 * s);
      pctx.stroke();
    } else if (lv === 0) {
      pctx.beginPath();
      pctx.moveTo(-5 * s, -12 * s);
      pctx.lineTo(-5 * s, -1 * s);
      pctx.moveTo(5 * s, -12 * s);
      pctx.lineTo(5 * s, -1 * s);
      pctx.stroke();
    } else if (lv === 4) {
      // Bay duỗi chân về sau
      pctx.beginPath();
      pctx.moveTo(-4 * s, -12 * s);
      pctx.lineTo(-16 * s, -5 * s);
      pctx.moveTo(4 * s, -12 * s);
      pctx.lineTo(-10 * s, -2 * s);
      pctx.stroke();
    } else {
      // Chuyển động 2 chân theo pha stride
      const swing = (lv === 1 ? 7 : lv === 2 ? 11 : 14) * s;
      const lift = (lv === 1 ? 2.5 : lv === 2 ? 5 : 7) * s;
      const a1 = Math.sin(stride);
      const a2 = Math.sin(stride + Math.PI);
      pctx.beginPath();
      pctx.moveTo(-4 * s, -12 * s);
      pctx.lineTo(-4 * s + a1 * swing, -1 * s - Math.max(0, a1) * lift);
      pctx.moveTo(4 * s, -12 * s);
      pctx.lineTo(4 * s + a2 * swing, -1 * s - Math.max(0, a2) * lift);
      pctx.stroke();
    }

    // ---- Thân
    pctx.fillStyle = C.bg;
    pctx.strokeStyle = bodyCol;
    roundRect(pctx, -11 * s, -28 * s, 22 * s, 17 * s, 5 * s);
    pctx.fill();
    pctx.stroke();

    // ---- Tay theo từng mức
    pctx.strokeStyle = bodyCol;
    if (lv === 0 && idleAct === 'stretch') {
      pctx.beginPath();
      pctx.moveTo(-11 * s, -23 * s);
      pctx.lineTo(-18 * s, -35 * s);
      pctx.moveTo(11 * s, -23 * s);
      pctx.lineTo(18 * s, -35 * s);
      pctx.stroke();
    } else if (lv === 0 && idleAct === 'coffee') {
      const ry = -23 * s + (rm ? 0 : Math.sin(t * 2.2) * 2.5 * s);
      pctx.beginPath();
      pctx.moveTo(-11 * s, -23 * s);
      pctx.lineTo(-16 * s, -14 * s);
      pctx.moveTo(11 * s, -23 * s);
      pctx.lineTo(17 * s, ry);
      pctx.stroke();
      pctx.fillStyle = C.bg;
      pctx.strokeStyle = C.text;
      roundRect(pctx, 14 * s, ry - 4 * s, 8 * s, 8 * s, 2 * s);
      pctx.fill();
      pctx.stroke();
      pctx.strokeStyle = C.accent;
      pctx.beginPath();
      pctx.moveTo(18 * s, ry - 7 * s);
      pctx.quadraticCurveTo(18 * s + (rm ? 0 : Math.sin(t * 4) * 2 * s), ry - 11 * s, 18 * s, ry - 14 * s);
      pctx.stroke();
    } else if (lv === 0) {
      pctx.beginPath();
      pctx.moveTo(-11 * s, -23 * s);
      pctx.lineTo(-16 * s, -14 * s);
      pctx.moveTo(11 * s, -23 * s);
      pctx.lineTo(16 * s, -14 * s);
      pctx.stroke();
    } else if (lv === 3) {
      // Kiểu chạy Naruto: hai tay duỗi thẳng về phía sau!
      pctx.beginPath();
      pctx.moveTo(-11 * s, -23 * s);
      pctx.lineTo(-24 * s, -17 * s);
      pctx.moveTo(8 * s, -23 * s);
      pctx.lineTo(-18 * s, -13 * s);
      pctx.stroke();
    } else if (lv === 4) {
      // Kiểu siêu nhân bay: một tay vươn tới trước!
      pctx.beginPath();
      pctx.moveTo(11 * s, -24 * s);
      pctx.lineTo(25 * s, -30 * s);
      pctx.moveTo(-11 * s, -22 * s);
      pctx.lineTo(-21 * s, -17 * s);
      pctx.stroke();
    } else {
      // Đi bộ / chạy bộ: đánh tay ngược pha với chân
      const sw = (lv === 1 ? 6 : 10) * s;
      const a1 = Math.sin(stride + Math.PI);
      const a2 = Math.sin(stride);
      pctx.beginPath();
      pctx.moveTo(-11 * s, -23 * s);
      pctx.lineTo(-11 * s + a1 * sw, -14 * s);
      pctx.moveTo(11 * s, -23 * s);
      pctx.lineTo(11 * s + a2 * sw, -14 * s);
      pctx.stroke();
    }

    // ---- Đầu & ăn-ten
    const headY = -52 * s;
    const antCol = lv >= 4 ? C.danger : lv >= 2 ? C.accent : lv === 1 ? C.text : C.text2;
    pctx.strokeStyle = bodyCol;
    pctx.beginPath();
    pctx.moveTo(0, headY);
    pctx.lineTo(-lv * 1.2 * s, headY - 6 * s); // ăn-ten bẻ ngược ra sau theo gió!
    pctx.stroke();
    pctx.fillStyle = antCol;
    pctx.beginPath();
    pctx.arc(-lv * 1.2 * s, headY - 8.5 * s, (lv >= 3 ? 3.2 : 2.5) * s, 0, Math.PI * 2);
    pctx.fill();

    pctx.fillStyle = C.bg;
    pctx.strokeStyle = bodyCol;
    roundRect(pctx, -16 * s, headY, 32 * s, 23 * s, 7 * s);
    pctx.fill();
    pctx.stroke();

    // ---- Mắt (hướng về bên phải khi chạy, khác biệt rõ ở 5 mức)
    const eyeY = headY + 10.5 * s;
    const lookX = lv >= 1 ? 3 * s : (rm ? 0 : Math.sin(t * 1.1) * 2 * s);
    if (lv === 4) {
      // Kính râm siêu tốc
      pctx.fillStyle = C.warn;
      roundRect(pctx, -10 * s + lookX, eyeY - 3 * s, 9.5 * s, 6 * s, 2 * s);
      pctx.fill();
      roundRect(pctx, 2 * s + lookX, eyeY - 3 * s, 9.5 * s, 6 * s, 2 * s);
      pctx.fill();
    } else if (lv === 3) {
      // Mắt tập trung > <
      pctx.strokeStyle = C.accent;
      pctx.beginPath();
      pctx.moveTo(-8 * s + lookX, eyeY - 2.5 * s);
      pctx.lineTo(-3 * s + lookX, eyeY);
      pctx.lineTo(-8 * s + lookX, eyeY + 2.5 * s);
      pctx.moveTo(10 * s + lookX, eyeY - 2.5 * s);
      pctx.lineTo(5 * s + lookX, eyeY);
      pctx.lineTo(10 * s + lookX, eyeY + 2.5 * s);
      pctx.stroke();
    } else if (lv === 0 && (idleAct === 'nap' || blinking)) {
      pctx.strokeStyle = C.text2;
      pctx.beginPath();
      pctx.moveTo(-9 * s, eyeY);
      pctx.lineTo(-3 * s, eyeY);
      pctx.moveTo(3 * s, eyeY);
      pctx.lineTo(9 * s, eyeY);
      pctx.stroke();
    } else if (jp >= 0 && jp < 1) {
      // Đang nhảy: mắt cười ^ ^
      pctx.strokeStyle = C.accent;
      pctx.beginPath();
      pctx.moveTo(-9 * s + lookX, eyeY + 1 * s);
      pctx.quadraticCurveTo(-6 * s + lookX, eyeY - 3.5 * s, -3 * s + lookX, eyeY + 1 * s);
      pctx.moveTo(3 * s + lookX, eyeY + 1 * s);
      pctx.quadraticCurveTo(6 * s + lookX, eyeY - 3.5 * s, 9 * s + lookX, eyeY + 1 * s);
      pctx.stroke();
    } else {
      pctx.fillStyle = lv >= 2 ? C.accent : lv === 1 ? C.text : C.accent;
      const er = (lv === 2 ? 3.2 : 2.5) * s;
      pctx.beginPath();
      pctx.arc(-6 * s + lookX, eyeY, er, 0, Math.PI * 2);
      pctx.arc(6 * s + lookX, eyeY, er, 0, Math.PI * 2);
      pctx.fill();
    }

    // ---- Miệng
    const mouthY = headY + 17.5 * s;
    pctx.strokeStyle = bodyCol;
    pctx.beginPath();
    if (lv >= 2 || (jp >= 0 && jp < 1)) {
      pctx.moveTo(-3 * s + lookX, mouthY - 0.5 * s);
      pctx.quadraticCurveTo(1 * s + lookX, mouthY + 3.5 * s, 5 * s + lookX, mouthY - 0.5 * s);
    } else if (lv === 0 && idleAct === 'nap') {
      pctx.arc(0, mouthY, 1.8 * s, 0, Math.PI * 2);
    } else {
      pctx.moveTo(-3 * s + lookX, mouthY + 0.5 * s);
      pctx.lineTo(3 * s + lookX, mouthY + 0.5 * s);
    }
    pctx.stroke();

    pctx.restore();

    // ---- Bụi chân / tia sét / sao
    const alive = [];
    for (let i = 0; i < dust.length; i++) {
      const p = dust[i];
      const age = (now - p.born) / p.life;
      if (age >= 1) continue;
      alive.push(p);
      const px = p.x + p.vx * (age * p.life * 0.001);
      const py = p.y + p.vy * (age * p.life * 0.001);
      pctx.globalAlpha = 1 - age;
      pctx.fillStyle = p.col;
      if (p.kind === 'dot') {
        pctx.beginPath();
        pctx.arc(px, py, (1.8 + age * 2.2) * dpr, 0, Math.PI * 2);
        pctx.fill();
      } else {
        pctx.font = Math.round(10 * dpr) + 'px sans-serif';
        pctx.fillText(p.kind, px, py);
      }
    }
    dust = alive;
    pctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- vẽ đồ thị bên phải (giữ nguyên)
  function drawGraph(t) {
    if (!W || !H || !colors) return;
    const win = cfg.windowSec * 1000;
    const wNow = wpmAt(t);
    const railH = Math.round(10 * dpr);
    const padTop = Math.round(8 * dpr);
    const headR = 3 * dpr;
    const right = W - Math.round(headR + 1.5 * dpr);
    const base = H - railH - Math.round(1 * dpr);
    const span = base - padTop;
    const xOf = (tt) => right - ((t - tt) / win) * right;
    const yOf = (w) => base - Math.min(1, w / scale) * span;
    const tiers = colors.tiers;

    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, W, H);

    const n = curve.length;
    const xs = new Array(n + 1);
    const ys = new Array(n + 1);
    const ws = new Array(n + 1);
    for (let i = 0; i < n; i++) {
      xs[i] = xOf(curve[i].t);
      ys[i] = yOf(curve[i].w);
      ws[i] = curve[i].w;
    }
    xs[n] = right;
    ys[n] = yOf(wNow);
    ws[n] = wNow;
    const m = n + 1;

    ctx.fillStyle = colors.line;
    const x0 = m > 1 ? Math.max(0, xs[0]) : right;
    if (x0 > 0) ctx.fillRect(0, base, x0, Math.max(1, Math.round(dpr)));

    if (m > 1) {
      ctx.beginPath();
      ctx.moveTo(xs[0], base);
      for (let i = 0; i < m; i++) ctx.lineTo(xs[i], ys[i]);
      ctx.lineTo(xs[m - 1], base);
      ctx.closePath();
      ctx.globalAlpha = 0.07;
      ctx.fillStyle = colors.fill;
      ctx.fill();

      ctx.lineWidth = 2 * dpr;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'butt';
      let i = 0;
      while (i < m - 1) {
        const key = segKey(i);
        const s = i;
        while (i < m - 1 && segKey(i) === key) i++;
        ctx.beginPath();
        ctx.moveTo(xs[s], ys[s]);
        for (let j = s + 1; j <= i; j++) ctx.lineTo(xs[j], ys[j]);
        const fade = key % 10;
        ctx.globalAlpha = 1 - (fade / FADE_STEPS) * 0.75;
        ctx.strokeStyle = tiers[(key - fade) / 10];
        ctx.stroke();
      }
    }

    const dot = Math.max(2, Math.round(2 * dpr));
    const railY = H - Math.round(railH / 2) - Math.round(dot / 2);
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      const age = (t - key.t) / win;
      if (age < 0 || age > 1) continue;
      ctx.globalAlpha = 0.15 + 0.75 * (1 - age);
      ctx.fillStyle = tiers[tierOf(key.w)];
      ctx.fillRect(Math.round(xOf(key.t)) - (dot >> 1), railY, dot, dot);
    }

    const headY = ys[m - 1];
    const headColor = tiers[tierOf(wNow)];
    ctx.strokeStyle = headColor;
    ctx.lineWidth = Math.max(1, dpr);
    for (let k = 0; k < rings.length; k++) {
      const e = (t - rings[k]) / RING_MS;
      if (e < 0 || e >= 1) continue;
      ctx.globalAlpha = 0.5 * (1 - e) * (1 - e);
      ctx.beginPath();
      ctx.arc(right, headY, headR + 9 * dpr * easeOut(e), 0, Math.PI * 2);
      ctx.stroke();
    }
    const pulse = reducedMotion() ? 0 : Math.max(0, 1 - (t - lastKeyAt) / PULSE_MS);
    ctx.globalAlpha = 1;
    ctx.fillStyle = headColor;
    ctx.beginPath();
    ctx.arc(right, headY, headR + 1.5 * dpr * pulse, 0, Math.PI * 2);
    ctx.fill();

    function segKey(i) {
      const tr = tierOf(Math.max(ws[i], ws[i + 1]));
      const age = (right - (xs[i] + xs[i + 1]) / 2) / right;
      const fade = Math.min(FADE_STEPS - 1, Math.max(0, Math.floor(age * FADE_STEPS)));
      return tr * 10 + fade;
    }
  }

  // ---------------------------------------------------------------- vòng vẽ
  function frame(t) {
    raf = 0;
    if (!active || document.hidden) return;
    const rm = reducedMotion();
    const minGap = rm ? 500 : 1000 / cfg.fps - 2;
    if (t - lastDraw >= minGap) {
      lastDraw = t;
      const wpm = step(t);
      drawPet(wpm, t);
      drawGraph(t);
    }
    raf = requestAnimationFrame(frame);
  }

  function kick() {
    if (active && !document.hidden && !raf) raf = requestAnimationFrame(frame);
  }

  opts.onKeys((k, n) => {
    toggleClass(el, 'is-off', k.available === false);
    if (n > 0 && active) onKeyMsg(n);
    else kick();
  });
  observeSize(strip, layoutGraph);
  observeSize(petWrap, layoutPet);
  document.addEventListener('visibilitychange', kick);

  return {
    setActive(on) {
      active = !!on;
      if (!active) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        lastPetT = 0;
        return;
      }
      lastPetT = performance.now();
      kick();
    },
    setServerError() {},
  };
}

function smooth(x) {
  return x * x * (3 - 2 * x);
}

function easeOut(x) {
  return 1 - (1 - x) * (1 - x);
}
