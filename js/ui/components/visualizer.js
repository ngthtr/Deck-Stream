// visualizer.js — sóng âm dạng cột LED trên canvas (trang trí ô media).
//
// Dữ liệu: getFrame() trả khung thật PC gửi ({bands: 0–100[], at}) — còn mới thì vẽ theo nó;
// không có / cũ quá CONFIG.viz.staleMs → tự giả lập (nhịp trống + giai điệu tổng hợp, lặp vô hạn)
// khi đang phát; dừng phát → các cột hạ dần về 0 rồi vòng vẽ tự dừng.
//
// Màu theo độ cao: mỗi đốt LED lấy màu theo vị trí của nó (CONFIG.viz.tiers: xám → sáng → vàng → đỏ),
// nên cột càng cao càng "nóng". Đỉnh (peak) giữ một lúc rồi rơi chậm.
//
// Hiệu năng (máy Android cũ): ≤ 30 khung/giây, mỗi khung ~N×5 lệnh fillRect + 1 drawImage;
// khe giữa các đốt là một lớp mặt nạ vẽ sẵn (chỉ dựng lại khi đổi kích thước).
// Chỉ chạy khi trang đang hiển thị; prefers-reduced-motion → một khung tĩnh.

import { CONFIG } from '../../config.js';
import { observeSize, reducedMotion } from '../dom.js';

const ATTACK = 0.55; // tỉ lệ tiến về giá trị mới mỗi khung khi cột dâng lên
const FALL_PER_SEC = 1.8; // cột hạ tối đa bấy nhiêu (phần chiều cao) mỗi giây
const PEAK_HOLD_MS = 450;
const PEAK_FALL_PER_SEC = 0.9;

/**
 * @param {HTMLElement} el  khung chứa (canvas phủ kín)
 * @param {{ getFrame: () => ({bands:number[], at:number}|null) }} opts
 */
export function createVisualizer(el, opts) {
  const cfg = CONFIG.viz;
  const canvas = document.createElement('canvas');
  canvas.className = 'viz__canvas';
  el.appendChild(canvas);
  const ctx = canvas.getContext('2d', { alpha: false });
  let mask = null; // canvas khe giữa các đốt (màu nền ô)

  let W = 0;
  let H = 0;
  let dpr = 1;
  let geo = null; // { n, segs, barW, gapX, segH, x0, y0 }
  let levels = [];
  let peaks = [];
  let peakAt = [];
  let colors = null; // { bg, off, tiers: [{at, fill}] }

  let playing = false;
  let active = false;
  let raf = 0;
  let idle = 0; // hẹn kiểm tra thưa khi vòng vẽ nghỉ (dữ liệu thật có thể tới bất cứ lúc nào)
  let lastDraw = 0;
  let lastT = 0;

  function readColors() {
    const cs = getComputedStyle(el);
    const v = (name) => cs.getPropertyValue(name).trim() || '#888';
    colors = {
      bg: v('--card'),
      off: v('--placeholder'),
      tiers: cfg.tiers.map((t) => ({ at: t.at, fill: v(t.color) })),
    };
  }

  function layout(w, h) {
    if (!w || !h) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(w * dpr);
    H = Math.round(h * dpr);
    canvas.width = W;
    canvas.height = H;
    if (!colors) readColors();

    const n = Math.max(6, Math.min(cfg.barsMax, Math.floor(w / cfg.barMinPx)));
    const segs = Math.max(6, Math.min(cfg.segsMax, Math.floor(h / cfg.segMinPx)));
    const pitchX = W / n;
    const gapX = Math.max(1, Math.round(pitchX * 0.28));
    const segPitch = Math.floor(H / segs);
    const gapY = Math.max(1, Math.round(segPitch * 0.3));
    const y0 = H - (H - segPitch * segs) / 2; // canh giữa theo chiều dọc phần dư
    geo = { n, segs, pitchX, gapX, segPitch, gapY, y0 };

    if (levels.length !== n) {
      levels = resample(levels, n);
      peaks = resample(peaks, n);
      peakAt = new Array(n).fill(0);
    }

    // mặt nạ: khe ngang giữa các đốt + dải trên/dưới phần dư, tô màu nền ô
    mask = document.createElement('canvas');
    mask.width = W;
    mask.height = H;
    const m = mask.getContext('2d');
    m.fillStyle = colors.bg;
    for (let k = 0; k <= segs; k++) {
      const yb = y0 - k * segPitch; // đáy của đốt k
      m.fillRect(0, yb - gapY, W, gapY);
    }
    m.fillRect(0, y0, W, H - y0);
    m.fillRect(0, 0, W, Math.max(0, y0 - segs * segPitch));

    draw();
    kick();
  }

  /** Mức 0–1 → số đốt sáng */
  function litSegs(v) {
    return Math.max(0, Math.min(geo.segs, Math.round(v * geo.segs)));
  }

  function draw() {
    if (!geo || !colors) return;
    const g = geo;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, W, H);
    const barW = Math.max(1, Math.round(g.pitchX - g.gapX));
    const full = g.segs * g.segPitch;
    const top = g.y0 - full;
    const tiers = colors.tiers;

    for (let i = 0; i < g.n; i++) {
      const x = Math.round(i * g.pitchX + g.gapX / 2);
      // cột tắt (nền LED)
      ctx.fillStyle = colors.off;
      ctx.fillRect(x, top, barW, full);
      // phần sáng: tô theo từng dải màu
      const lit = litSegs(levels[i]);
      for (let t = 0; t < tiers.length && lit > 0; t++) {
        const from = Math.round(tiers[t].at * g.segs);
        const to = Math.min(lit, t + 1 < tiers.length ? Math.round(tiers[t + 1].at * g.segs) : g.segs);
        if (to <= from) continue;
        ctx.fillStyle = tiers[t].fill;
        ctx.fillRect(x, g.y0 - to * g.segPitch, barW, (to - from) * g.segPitch);
      }
      // đỉnh: 1 đốt, màu theo vị trí
      const pk = litSegs(peaks[i]);
      if (pk > lit && pk > 0) {
        const pos = (pk - 1) / g.segs;
        let fill = tiers[0].fill;
        for (let t = 0; t < tiers.length; t++) if (pos >= tiers[t].at) fill = tiers[t].fill;
        ctx.fillStyle = fill;
        ctx.fillRect(x, g.y0 - pk * g.segPitch, barW, g.segPitch);
      }
    }
    ctx.drawImage(mask, 0, 0);
  }

  // ---------------------------------------------------------------- mục tiêu mỗi khung
  function targets(t) {
    const n = geo.n;
    const f = opts.getFrame();
    if (f && f.bands && f.bands.length && t - f.at < cfg.staleMs) {
      const out = resample(f.bands, n);
      for (let i = 0; i < n; i++) out[i] = clamp01(out[i] / 100);
      return out;
    }
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = playing ? simulate(t / 1000, i / (n - 1 || 1), i) : 0;
    return out;
  }

  function step(t) {
    const dt = Math.min(0.1, Math.max(0, (t - (lastT || t)) / 1000));
    lastT = t;
    const tg = targets(t);
    let moving = false;
    for (let i = 0; i < geo.n; i++) {
      const cur = levels[i] || 0;
      const want = tg[i];
      const next = want > cur ? cur + (want - cur) * ATTACK : Math.max(want, cur - FALL_PER_SEC * dt);
      levels[i] = next;
      if (next >= (peaks[i] || 0)) {
        peaks[i] = next;
        peakAt[i] = t;
      } else if (t - peakAt[i] > PEAK_HOLD_MS) {
        peaks[i] = Math.max(next, peaks[i] - PEAK_FALL_PER_SEC * dt);
      }
      if (next > 0.001 || peaks[i] > 0.001 || want > 0.001) moving = true;
    }
    return moving;
  }

  function frame(t) {
    raf = 0;
    if (!active || document.hidden || !geo) return;
    if (t - lastDraw >= 1000 / cfg.fps - 2) {
      lastDraw = t;
      const moving = step(t);
      draw();
      // không phát, không có dữ liệu thật, mọi cột đã về 0 → nghỉ, 0.5 giây xem lại một lần
      if (!moving && !playing && !hasLiveData(t)) {
        idle = setTimeout(kick, 500);
        return;
      }
    }
    raf = requestAnimationFrame(frame);
  }

  function hasLiveData(t) {
    const f = opts.getFrame();
    return !!(f && t - f.at < cfg.staleMs);
  }

  function kick() {
    clearTimeout(idle);
    idle = 0;
    if (!geo) return;
    if (reducedMotion()) {
      // khung tĩnh: một "ảnh chụp" của sóng giả lập khi đang phát, phẳng khi dừng
      const t = 12.34;
      for (let i = 0; i < geo.n; i++) {
        levels[i] = playing ? simulate(t, i / (geo.n - 1 || 1), i) : 0;
        peaks[i] = levels[i];
      }
      draw();
      return;
    }
    if (active && !document.hidden && !raf) {
      lastT = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  observeSize(el, layout);
  document.addEventListener('visibilitychange', kick);

  return {
    /** Đang phát nhạc/video (để sóng giả lập chạy hoặc hạ xuống). */
    setPlaying(on) {
      if (playing === !!on) return;
      playing = !!on;
      kick();
    },
    /** Trang đang hiển thị trên màn hình. */
    setActive(on) {
      active = !!on;
      if (!active) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        clearTimeout(idle);
        return;
      }
      kick();
    },
  };
}

// ---------------------------------------------------------------- tiện ích
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Đổi số phần tử mảng bằng nội suy tuyến tính (giữ hình dạng phổ). */
function resample(src, n) {
  const out = new Array(n);
  const m = src ? src.length : 0;
  if (!m) return out.fill(0);
  if (m === n) {
    for (let i = 0; i < n; i++) out[i] = src[i] || 0;
    return out;
  }
  for (let i = 0; i < n; i++) {
    const p = n === 1 ? 0 : (i * (m - 1)) / (n - 1);
    const a = Math.floor(p);
    const b = Math.min(m - 1, a + 1);
    out[i] = (src[a] || 0) + ((src[b] || 0) - (src[a] || 0)) * (p - a);
  }
  return out;
}

/**
 * Sóng giả lập: x = vị trí dải (0 trầm → 1 bổng), t = giây.
 * Trống kick ở dải trầm theo nhịp 118 BPM, hi-hat ở dải bổng theo nửa phách,
 * giai điệu = tổng vài sóng sin lệch pha theo dải; cả bài lên xuống theo "đoạn" ~30 giây.
 */
function simulate(t, x, i) {
  const beat = (t * 118) / 60;
  const kick = Math.exp(-(beat % 1) * 4);
  const hat = Math.exp(-((beat * 2) % 1) * 7);
  const snare = Math.exp(-((beat + 0.5) % 2) * 3);
  const mel =
    0.5 +
    0.5 * Math.sin(t * (1.7 + i * 0.23) + i * 1.9) * Math.sin(t * (0.9 + i * 0.07) + i * 0.6);
  const jitter = 0.5 + 0.5 * Math.sin(t * (7.3 + i * 1.31) + i * 2.7);
  const section = 0.8 + 0.2 * Math.sin(t * 0.21);
  const bass = Math.max(0, 1 - x * 3);
  const high = Math.max(0, x * 1.6 - 0.6);
  const mid = 1 - bass * 0.6 - high * 0.5;
  const v =
    bass * (0.4 + 0.65 * kick) +
    mid * (0.22 + 0.5 * mel + 0.3 * snare) +
    high * (0.15 + 0.55 * hat + 0.2 * jitter);
  // trung bình ~0.5; ~10% thời gian lên vùng vàng, ~3% chạm vùng đỏ
  return clamp01((v * (1.05 - 0.2 * x) + 0.08 * jitter) * section * 1.08);
}
