// typing.js — ô "tốc độ gõ" (trang Điều khiển, dưới núm Âm lượng / Độ sáng).
//
// Trái: số WPM lớn (nảy nhẹ theo từng phím) + dòng phụ (đỉnh hôm nay / trạng thái).
// Phải: canvas trôi từ phải sang trái trong CONFIG.typing.windowSec giây:
//   • đường tốc độ mượt, nét đổi tông theo mức tốc độ, phần cũ mờ dần về bên trái; vùng dưới tô phẳng;
//   • "đường nhịp" dưới đáy: mỗi lần nhấn phím là một chấm nhỏ, cho thấy nhịp gõ;
//   • chấm đầu đường + vòng sóng lan ra mỗi khi có phím.
// Màu chỉ 3 tông theo tốc độ (CONFIG.typing.tiers: xám → trắng → xanh sáng).
//
// Dữ liệu: PC chỉ gửi SỐ LẦN nhấn mỗi ~50–100 ms — không có phím nào. Mỗi bản tin được rải thành các
// mốc thời gian phím trong khoảng giữa hai bản tin.
// Tốc độ = tổng "nhân" K(t − tᵢ) trên các phím gần đây (cửa sổ trượt mượt, xem CONFIG.typing.kernel):
// K tăng êm 0→1 trong riseSec (không có bậc nhảy khi một phím tới → đường không răng cưa), giữ 1
// tới holdSec rồi giảm êm về 0 tại endSec. Diện tích K = A nên Σ K / A = phím/giây; WPM = × 60 / 5.
// Ngừng gõ → tốc độ về ĐÚNG 0 sau endSec.
// Hiệu năng: ≤ 30 khung/giây, chỉ chạy khi trang hiển thị và đang có chuyển động; đứng yên → dừng
// hẳn, bản tin phím kế tiếp đánh thức lại. prefers-reduced-motion → vẽ 2 khung/giây, không nảy / sóng.

import { CONFIG } from '../../config.js';
import { observeSize, reducedMotion, setText, toggleClass } from '../dom.js';

const SAMPLE_MS = 50; // lưới mẫu của đường tốc độ
const SPREAD_MAX_MS = 100; // rải các phím của một bản tin trong tối đa bấy nhiêu ms
const PULSE_MS = 180;
const RING_MS = 650; // vòng sóng ở đầu đường
const MAX_RINGS = 5;
const FADE_STEPS = 8; // nét cũ mờ dần theo bậc (mỗi bậc một path)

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
  const AREA = (K.riseSec / 2 + (K.holdSec - K.riseSec) + (K.endSec - K.holdSec) / 2); // giây

  el.classList.add('typing');
  el.innerHTML =
    '<div class="typing__read">' +
    '<div class="typing__label">Typing speed</div>' +
    '<div class="typing__num"><span class="typing__wpm">0</span><span class="typing__unit">WPM</span></div>' +
    '<div class="typing__sub">Type on the PC</div>' +
    '</div>' +
    '<div class="typing__strip"><canvas class="typing__canvas"></canvas></div>';
  const wpmEl = el.querySelector('.typing__wpm');
  const subEl = el.querySelector('.typing__sub');
  const strip = el.querySelector('.typing__strip');
  const canvas = el.querySelector('.typing__canvas');
  const ctx = canvas.getContext('2d', { alpha: false });

  let W = 0;
  let H = 0;
  let dpr = 1;
  let colors = null;

  let active = false;
  let raf = 0;
  let lastDraw = 0;
  let lastShow = 0;
  let lastMsgAt = -1e9;
  let lastKeyAt = -1e9;

  /** mốc phím: { t, w (WPM lúc nhấn — tô màu chấm nhịp) } */
  let keys = [];
  /** vòng sóng: thời điểm bắt đầu */
  let rings = [];
  /** đường tốc độ: { t, w } trên lưới SAMPLE_MS */
  let curve = [];
  let sampleT = 0;
  let scale = cfg.minScaleWpm;
  let shown = -1;
  let tier = -1;
  let peak = 0;
  let peakDay = dayKey();
  let bump = 1;
  let serverErr = null; // PC từ chối keys.subscribe (server cũ: "unknown-action")

  function readColors() {
    const cs = getComputedStyle(el);
    const v = (name) => cs.getPropertyValue(name).trim() || '#888';
    colors = {
      bg: v('--card'),
      line: v('--line'),
      fill: v('--text'),
      tiers: cfg.tiers.map((t) => v(t.color)),
    };
  }

  function tierOf(w) {
    let k = 0;
    for (let i = 0; i < cfg.tiers.length; i++) if (w >= cfg.tiers[i].at) k = i;
    return k;
  }

  function layout(w, h) {
    if (!w || !h) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(w * dpr);
    H = Math.round(h * dpr);
    canvas.width = W;
    canvas.height = H;
    readColors();
    draw(performance.now());
    kick();
  }

  // ---------------------------------------------------------------- tốc độ
  function kern(d) {
    if (d < 0 || d >= END) return 0;
    if (d < RISE) return smooth(d / RISE);
    if (d < HOLD) return 1;
    return smooth((END - d) / (END - HOLD));
  }

  /** WPM tại thời điểm t (chỉ tính phím ≤ t). */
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
    // các phím trong một bản tin rải đều trong khoảng từ bản tin trước tới giờ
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

  // ---------------------------------------------------------------- một bước
  function step(t) {
    const win = cfg.windowSec * 1000;
    // mẫu mới trên lưới; sau một lúc nghỉ thì bù mẫu (tối đa một dải) để đường luôn liền
    if (!curve.length || t - sampleT > win + SAMPLE_MS) {
      sampleT = Math.floor((t - win - SAMPLE_MS) / SAMPLE_MS) * SAMPLE_MS;
      curve = [];
    }
    while (sampleT + SAMPLE_MS <= t) {
      sampleT += SAMPLE_MS;
      curve.push({ t: sampleT, w: wpmAt(sampleT) });
    }

    // bỏ phần đã trôi khỏi dải (giữ 1 mẫu ngoài mép trái để đường chạm mép)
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

    // trục dọc tự giãn theo đỉnh đang hiển thị, co lại từ từ
    let top = cfg.minScaleWpm;
    for (let i = 0; i < curve.length; i++) if (curve[i].w * 1.25 > top) top = curve[i].w * 1.25;
    scale += (top - scale) * (top > scale ? 0.3 : 0.03);

    return wpmAt(t);
  }

  // ---------------------------------------------------------------- số + chữ
  function showNumber(wpm, t) {
    const k = opts.getKeys();
    if (k.available === false || (serverErr && k.available !== true)) {
      shown = -1;
      setText(wpmEl, '—');
      setText(subEl, serverErr ? 'Update the PC server'
        : k.error === 'no-keyboard' ? 'No keyboard found'
          : k.error === 'unsupported' ? 'Not supported on this PC' : 'No keyboard access on PC');
      toggleClass(el, 'is-off', true);
      return;
    }
    toggleClass(el, 'is-off', false);
    const today = dayKey();
    if (today !== peakDay) {
      peakDay = today;
      peak = 0;
    }
    const v = Math.round(wpm);
    if (v > peak) peak = v;
    if (v !== shown) {
      shown = v;
      setText(wpmEl, String(v));
    }
    const idle = t - lastKeyAt > cfg.idleSec * 1000;
    setText(subEl, peak > 0 ? (idle ? 'Idle · ' : '') + 'Peak ' + peak + ' today' : 'Type on the PC');
    const tr = v > 0 ? tierOf(v) : 0;
    if (tr !== tier) {
      for (let i = 0; i < cfg.tiers.length; i++) toggleClass(el, 'is-t' + i, i === tr);
      tier = tr;
    }
  }

  // ---------------------------------------------------------------- vẽ
  function draw(t) {
    if (!W || !H || !colors) return;
    const win = cfg.windowSec * 1000;
    const wNow = wpmAt(t);
    const railH = Math.round(10 * dpr); // dải chấm nhịp dưới đáy
    const padTop = Math.round(8 * dpr);
    const headR = 3 * dpr;
    const right = W - Math.round(headR + 1.5 * dpr);
    const base = H - railH - Math.round(1 * dpr); // đường 0 WPM
    const span = base - padTop;
    const xOf = (tt) => right - ((t - tt) / win) * right;
    const yOf = (w) => base - Math.min(1, w / scale) * span;
    const tiers = colors.tiers;

    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, W, H);

    // điểm của đường: mẫu trên lưới + điểm "bây giờ" ở mép phải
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

    // mốc 0 khi chưa có mẫu nào bên trái
    ctx.fillStyle = colors.line;
    const x0 = m > 1 ? Math.max(0, xs[0]) : right;
    if (x0 > 0) ctx.fillRect(0, base, x0, Math.max(1, Math.round(dpr)));

    if (m > 1) {
      // vùng dưới: một màu phẳng, rất mờ
      ctx.beginPath();
      ctx.moveTo(xs[0], base);
      for (let i = 0; i < m; i++) ctx.lineTo(xs[i], ys[i]);
      ctx.lineTo(xs[m - 1], base);
      ctx.closePath();
      ctx.globalAlpha = 0.07;
      ctx.fillStyle = colors.fill;
      ctx.fill();

      // nét: chia đoạn theo tông tốc độ và bậc mờ theo tuổi (cũ → mờ)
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

    // chấm nhịp: mỗi phím một chấm nhỏ dưới đáy, mờ dần khi trôi đi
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

    // đầu đường: vòng sóng lan ra theo từng bản tin phím + chấm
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
      if (t - lastShow >= 150 || lastShow === 0) {
        lastShow = t;
        showNumber(wpm, t);
      }
      const p = rm ? 0 : Math.max(0, 1 - (t - lastKeyAt) / PULSE_MS);
      const b = 1 + 0.06 * p;
      if (Math.abs(b - bump) > 0.004 || (b === 1 && bump !== 1)) {
        bump = b;
        wpmEl.style.transform = b === 1 ? '' : 'scale(' + b.toFixed(3) + ')';
      }
      draw(t);
      // đứng yên hẳn: không phím trong dải, không sóng, đường đã phẳng → nghỉ tới phím kế tiếp
      if (wpm === 0 && !rings.length && p === 0 && !keysInWindow(t) && curveFlat()) {
        showNumber(0, t);
        return;
      }
    }
    raf = requestAnimationFrame(frame);
  }

  function keysInWindow(t) {
    return keys.length > 0 && t - keys[keys.length - 1].t < cfg.windowSec * 1000;
  }

  function curveFlat() {
    for (let i = 0; i < curve.length; i++) if (curve[i].w > 0) return false;
    return true;
  }

  function kick() {
    if (active && !document.hidden && !raf) raf = requestAnimationFrame(frame);
  }

  opts.onKeys((k, n) => {
    if (n > 0) {
      if (active) onKeyMsg(n);
      return;
    }
    showNumber(wpmAt(performance.now()), performance.now());
    kick();
  });
  observeSize(strip, layout);
  document.addEventListener('visibilitychange', kick);

  return {
    /** Trang đang hiển thị trên màn hình. */
    setActive(on) {
      active = !!on;
      if (!active) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        return;
      }
      const now = performance.now();
      showNumber(wpmAt(now), now);
      kick();
    },
    /** Lỗi khi đăng ký với PC (null = ổn). */
    setServerError(err) {
      serverErr = err === 'unknown-action' ? err : null;
      showNumber(wpmAt(performance.now()), performance.now());
    },
  };
}

function smooth(x) {
  return x * x * (3 - 2 * x);
}

function easeOut(x) {
  return 1 - (1 - x) * (1 - x);
}

function dayKey() {
  const d = new Date();
  return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
}
