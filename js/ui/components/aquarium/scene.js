// scene.js — cảnh bể cá "giống thật": nước, đáy cát, rạn xa, tia nắng, rong biển, san hô, đá, hải quỳ, rương báu,
// máy sưởi, sao biển, vỏ sò. Dựng một lần mỗi khi đổi kích thước (sinh ngẫu nhiên có hạt giống → cảnh cố định).
//
// Hiệu năng: nền là một <svg> tĩnh (vẽ một lần). Rong / hải quỳ / tia nắng là phần tử riêng, lắc bằng CSS
// transform (skew / rotate quanh gốc) → chỉ compositor làm, không vẽ lại nền.

function lg(id, stops, horizontal) {
  return '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (horizontal ? 1 : 0) + '" y2="' + (horizontal ? 0 : 1) + '">' +
    stops.map((s) => '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' +
      (s[2] != null ? ' stop-opacity="' + s[2] + '"' : '') + '/>').join('') + '</linearGradient>';
}

export const SCENE_DEFS =
  '<defs>' +
  lg('aqg-water', [[0, '#2a8fc0'], [0.35, '#1468a0'], [0.75, '#0b4672'], [1, '#062e4c']]) +
  lg('aqg-surface', [[0, '#d8f4ff', 0.35], [1, '#d8f4ff', 0]]) +
  lg('aqg-sand', [[0, '#d9c08a'], [0.5, '#c4a66c'], [1, '#97794a']]) +
  lg('aqg-rock', [[0, '#a59a8c'], [0.5, '#6f665b'], [1, '#3e3832']]) +
  lg('aqg-rockFar', [[0, '#5a7d92'], [1, '#2c4a5e']]) +
  lg('aqg-kelp', [[0, '#9be05a'], [0.5, '#4c9e2f'], [1, '#2a6b1e']]) +
  lg('aqg-kelp2', [[0, '#d5e05a'], [0.5, '#8fae2c'], [1, '#556f1a']]) +
  lg('aqg-grass', [[0, '#4caf50'], [1, '#1b4d1f']]) +
  lg('aqg-algae', [[0, '#ff6f61'], [1, '#a3123a']]) +
  lg('aqg-coral', [[0, '#ffab73'], [1, '#e2531c']]) +
  lg('aqg-fan', [[0, '#c9a2ff', 0.55], [1, '#7b2fbe', 0.4]]) +
  lg('aqg-brain', [[0, '#efd38a'], [1, '#a9813a']]) +
  lg('aqg-anemone', [[0, '#ffd1e6'], [1, '#ff4f9a']]) +
  lg('aqg-anemBase', [[0, '#ff8fb5'], [1, '#b0305f']]) +
  lg('aqg-ray', [[0, '#e9fbff', 0.28], [1, '#e9fbff', 0]]) +
  lg('aqg-wood', [[0, '#a8643a'], [1, '#4e2810']]) +
  lg('aqg-glass', [[0, '#e8fbff', 0.55], [1, '#a8e9f2', 0.3]], true) +
  lg('aqg-star', [[0, '#ffab73'], [1, '#e64a19']]) +
  lg('aqg-shell', [[0, '#fff3e0'], [1, '#e8b98a']]) +
  '</defs>';

/** Ngẫu nhiên có hạt giống (cảnh giống nhau mỗi lần dựng) */
function seeded(seed) {
  let s = seed >>> 0;
  return (a, b) => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return a + (s / 4294967296) * (b - a);
  };
}
const f1 = (v) => (Math.round(v * 10) / 10).toString();

// ---------------------------------------------------------------- rong: dải lá thuôn theo một đường cong
function ribbon(rnd, x0, h, wMax, curl, H) {
  const pts = [];
  const ph = rnd(0, 6.28);
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + Math.sin(t * 3.2 + ph) * curl * t;
    const w = wMax * (t < 0.08 ? 0.35 : Math.pow(Math.sin(Math.PI * Math.min(t, 0.97)), 0.7)) * (1 - 0.35 * t);
    pts.push([x, H - h * t, Math.max(0.8, w)]);
  }
  let d = 'M' + f1(pts[0][0] - pts[0][2] / 2) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) d += 'L' + f1(pts[i][0] - pts[i][2] / 2) + ' ' + f1(pts[i][1]);
  for (let i = pts.length - 1; i >= 0; i--) d += 'L' + f1(pts[i][0] + pts[i][2] / 2) + ' ' + f1(pts[i][1]);
  let mid = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) mid += 'L' + f1(pts[i][0]) + ' ' + f1(pts[i][1]);
  return { d: d + 'Z', mid, tip: pts[pts.length - 1] };
}

function kelpSvg(rnd, grad, blades, bulbs) {
  const W = 100;
  const H = 300;
  let s = '';
  for (let i = 0; i < blades; i++) {
    const r = ribbon(rnd, W / 2 + (i - (blades - 1) / 2) * rnd(10, 16), H * rnd(0.55, 1), rnd(10, 16), rnd(8, 18), H);
    s += '<path d="' + r.d + '" fill="url(#' + grad + ')" stroke="rgba(0,40,0,.35)" stroke-width="1"/>' +
      '<path d="' + r.mid + '" stroke="rgba(20,60,10,.45)" stroke-width="1.2" fill="none"/>';
    if (bulbs) s += '<circle cx="' + f1(r.tip[0]) + '" cy="' + f1(r.tip[1] + 12) + '" r="4" fill="#9ccc65" stroke="#33691e"/>';
  }
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + s + '</svg>';
}

function grassSvg(rnd, grad, blades) {
  const W = 100;
  const H = 100;
  let s = '';
  for (let i = 0; i < blades; i++) {
    const x = rnd(15, 85);
    const h = rnd(45, 98);
    const bend = rnd(-22, 22);
    s += '<path d="M' + f1(x - 2.5) + ' 100Q' + f1(x + bend * 0.4) + ' ' + f1(100 - h * 0.6) + ' ' + f1(x + bend) + ' ' +
      f1(100 - h) + 'Q' + f1(x + bend * 0.4 + 2) + ' ' + f1(100 - h * 0.55) + ' ' + f1(x + 2.5) + ' 100Z" fill="url(#' + grad + ')"/>';
  }
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + s + '</svg>';
}

/** rong đỏ / san hô nhánh: cây phân nhánh, nét bo tròn, ngọn sáng */
function branchSvg(rnd, grad, tip, depth, thick) {
  let s = '';
  let tips = '';
  function br(x, y, a, len, w, d) {
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    const cx = x + Math.cos(a + rnd(-0.3, 0.3)) * len * 0.5;
    const cy = y + Math.sin(a + rnd(-0.3, 0.3)) * len * 0.5;
    s += '<path d="M' + f1(x) + ' ' + f1(y) + 'Q' + f1(cx) + ' ' + f1(cy) + ' ' + f1(x2) + ' ' + f1(y2) + '" stroke-width="' + f1(w) + '"/>';
    if (d <= 0) {
      tips += '<circle cx="' + f1(x2) + '" cy="' + f1(y2) + '" r="' + f1(w * 0.55) + '"/>';
      return;
    }
    const k = d === depth ? 3 : 2;
    for (let i = 0; i < k; i++) {
      const spread = k === 3 ? (i - 1) * rnd(0.45, 0.7) : (i ? 1 : -1) * rnd(0.3, 0.6);
      br(x2, y2, a + spread, len * rnd(0.62, 0.8), w * 0.72, d - 1);
    }
  }
  br(50, 100, -Math.PI / 2 + rnd(-0.1, 0.1), 30, thick, depth);
  return '<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="url(#' + grad + ')" stroke-linecap="round">' + s +
    '</g><g fill="' + tip + '">' + tips + '</g></svg>';
}

function fanSvg(rnd) {
  let s = '<path d="M50 100L50 80" stroke="#6a1b9a" stroke-width="4"/>' +
    '<path d="M50 82C16 74 6 38 18 18C32 2 68 2 82 18C94 38 84 74 50 82Z" fill="url(#aqg-fan)"/>';
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI * (1.08 + i * 0.07);
    s += '<path d="M50 82L' + f1(50 + Math.cos(a) * 62) + ' ' + f1(82 + Math.sin(a) * 66) + '" stroke="#8e24aa" stroke-width="1.6"/>';
  }
  for (let k = 1; k <= 4; k++) {
    const r = k / 4.4;
    s += '<path d="M' + f1(50 - 36 * r) + ' ' + f1(82 - 50 * r) + 'Q50 ' + f1(82 - 80 * r) + ' ' + f1(50 + 36 * r) + ' ' +
      f1(82 - 50 * r) + '" stroke="#ab47bc" stroke-width="1.4" fill="none"/>';
  }
  s += '<path d="M50 82C16 74 6 38 18 18C32 2 68 2 82 18C94 38 84 74 50 82Z" fill="none" stroke="#7b1fa2" stroke-width="2"/>';
  return '<svg viewBox="0 0 100 100" aria-hidden="true">' + s + '</svg>';
}

function brainSvg(rnd) {
  const dome = 'M4 62C4 30 24 10 50 10C76 10 96 30 96 62Z';
  let g = '';
  for (let i = 0; i < 7; i++) {
    const y = 18 + i * 7;
    let d = 'M0 ' + y;
    for (let x = 0; x <= 100; x += 10) d += 'Q' + (x + 5) + ' ' + f1(y + rnd(-5, 5)) + ' ' + (x + 10) + ' ' + y;
    g += '<path d="' + d + '"/>';
  }
  return '<svg viewBox="0 0 100 64" aria-hidden="true"><defs><clipPath id="aqc-brain"><path d="' + dome + '"/></clipPath></defs>' +
    '<path d="' + dome + '" fill="url(#aqg-brain)" stroke="#7a5a22" stroke-width="1.2"/>' +
    '<g clip-path="url(#aqc-brain)" fill="none" stroke="rgba(110,75,25,.6)" stroke-width="2.2">' + g + '</g>' +
    '<path d="M18 30C28 18 44 14 58 16" stroke="rgba(255,255,255,.3)" stroke-width="3" fill="none" stroke-linecap="round"/></svg>';
}

function anemoneSvg(rnd) {
  let t = '';
  let tips = '';
  for (let i = 0; i < 18; i++) {
    const bx = 26 + (i / 17) * 48;
    const ang = -Math.PI / 2 + (i / 17 - 0.5) * 2.2 + rnd(-0.15, 0.15);
    const len = rnd(26, 40);
    const ex = bx + Math.cos(ang) * len;
    const ey = 56 + Math.sin(ang) * len;
    const cx = bx + Math.cos(ang - 0.4) * len * 0.6;
    const cy = 56 + Math.sin(ang - 0.4) * len * 0.6;
    t += '<path d="M' + f1(bx) + ' 56Q' + f1(cx) + ' ' + f1(cy) + ' ' + f1(ex) + ' ' + f1(ey) + '"/>';
    tips += '<circle cx="' + f1(ex) + '" cy="' + f1(ey) + '" r="3"/>';
  }
  return '<svg viewBox="0 0 100 90" aria-hidden="true">' +
    '<g fill="none" stroke="url(#aqg-anemone)" stroke-width="5.5" stroke-linecap="round">' + t + '</g>' +
    '<g fill="#ffe1ef">' + tips + '</g>' +
    '<path d="M24 90C24 70 30 56 50 56C70 56 76 70 76 90Z" fill="url(#aqg-anemBase)" stroke="#8e244d" stroke-width="1.2"/>' +
    '<path d="M34 66C40 62 60 62 66 66" stroke="rgba(255,255,255,.3)" stroke-width="2" fill="none"/></svg>';
}

function rockSvg(rnd, far) {
  const pts = [];
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = 4 + t * 92;
    const y = 64 - Math.sin(Math.PI * t) * rnd(40, 58) - rnd(0, 6);
    pts.push([x, Math.min(60, y)]);
  }
  let d = 'M2 66L' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    d += 'Q' + f1(p[0] + rnd(2, 6)) + ' ' + f1(Math.min(p[1], q[1]) - rnd(1, 5)) + ' ' + f1(q[0]) + ' ' + f1(q[1]);
  }
  d += 'L98 66Z';
  let extra = '';
  if (!far) {
    extra += '<path d="M' + f1(pts[2][0]) + ' ' + f1(pts[2][1] + 6) + 'Q' + f1(pts[4][0]) + ' ' + f1(pts[4][1] + 2) + ' ' +
      f1(pts[6][0]) + ' ' + f1(pts[6][1] + 6) + '" stroke="rgba(255,255,255,.28)" stroke-width="3" fill="none" stroke-linecap="round"/>';
    extra += '<path d="M' + f1(rnd(30, 50)) + ' 66L' + f1(rnd(40, 60)) + ' ' + f1(rnd(36, 46)) + 'L' + f1(rnd(52, 66)) + ' ' +
      f1(rnd(26, 34)) + '" stroke="rgba(20,15,10,.45)" stroke-width="1.4" fill="none"/>';
    for (let i = 0; i < 5; i++) {
      const p = pts[1 + Math.floor(rnd(0, 7))];
      extra += '<ellipse cx="' + f1(p[0] + rnd(-4, 4)) + '" cy="' + f1(p[1] + rnd(2, 8)) + '" rx="' + f1(rnd(4, 9)) + '" ry="' +
        f1(rnd(2, 4)) + '" fill="#66bb6a" opacity=".55"/>';
    }
    for (let i = 0; i < 6; i++) {
      extra += '<circle cx="' + f1(rnd(15, 85)) + '" cy="' + f1(rnd(40, 62)) + '" r="' + f1(rnd(1, 2.2)) +
        '" fill="#e0d6c8" opacity=".7"/>';
    }
  }
  return '<svg viewBox="0 0 100 66" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="url(#' +
    (far ? 'aqg-rockFar' : 'aqg-rock') + ')" stroke="' + (far ? 'none' : 'rgba(30,25,20,.5)') + '" stroke-width="1.2"/>' +
    extra + '</svg>';
}

const CHEST_SVG =
  '<svg viewBox="0 0 100 80" aria-hidden="true">' +
  '<path d="M16 40L6 14C28 4 58 2 80 8L90 40Z" fill="url(#aqg-wood)" stroke="#3b1d0a" stroke-width="1.4"/>' +
  '<path d="M12 26C34 18 60 16 84 22M9 18C32 10 58 8 81 13" stroke="#3b1d0a" stroke-width="1" fill="none"/>' +
  '<path d="M14 40H90V42L14 42Z" fill="#2b1607"/>' +
  '<g fill="#ffd54f" stroke="#b8860b" stroke-width=".8"><circle cx="30" cy="40" r="5"/><circle cx="40" cy="38" r="5"/>' +
  '<circle cx="52" cy="40" r="5"/><circle cx="62" cy="38" r="5"/><circle cx="72" cy="40" r="5"/><circle cx="46" cy="35" r="4"/></g>' +
  '<path d="M10 42H92V78H10Z" fill="url(#aqg-wood)" stroke="#3b1d0a" stroke-width="1.4"/>' +
  '<path d="M10 54H92M10 66H92" stroke="#3b1d0a" stroke-width="1"/>' +
  '<path d="M24 42V78M78 42V78" stroke="#d4a017" stroke-width="5"/>' +
  '<rect x="44" y="46" width="14" height="14" rx="2" fill="#ffca28" stroke="#8d6e00"/>' +
  '<circle cx="51" cy="53" r="2.4" fill="#4e342e"/></svg>';

function starSvg() {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 7 : 18;
    d += (i ? 'L' : 'M') + f1(20 + Math.cos(a) * r) + ' ' + f1(20 + Math.sin(a) * r);
  }
  return '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="' + d + 'Z" fill="url(#aqg-star)" stroke="#bf360c" ' +
    'stroke-width="1" stroke-linejoin="round"/><g fill="#ffe0b2"><circle cx="20" cy="12" r="1.2"/><circle cx="27" cy="18" r="1.2"/>' +
    '<circle cx="13" cy="18" r="1.2"/><circle cx="24" cy="26" r="1.2"/><circle cx="16" cy="26" r="1.2"/><circle cx="20" cy="20" r="1.6"/></g></svg>';
}

const SHELL_SVG =
  '<svg viewBox="0 0 40 30" aria-hidden="true"><path d="M20 28L4 14C6 6 14 2 20 2C26 2 34 6 36 14Z" fill="url(#aqg-shell)" ' +
  'stroke="#b07a4a" stroke-width="1"/><path d="M20 28L9 9M20 28L15 4M20 28L20 3M20 28L25 4M20 28L31 9" stroke="#c48b5a" ' +
  'stroke-width="1"/></svg>';

const STONE_SVG =
  '<svg viewBox="0 0 40 20" aria-hidden="true"><rect x="4" y="4" width="32" height="14" rx="7" fill="#b0bec5" stroke="#607d8b"/>' +
  '<g fill="#78909c"><circle cx="12" cy="11" r="1.2"/><circle cx="20" cy="9" r="1.2"/><circle cx="28" cy="12" r="1.2"/></g></svg>';

const HEATER_SVG =
  '<svg viewBox="0 0 24 200" preserveAspectRatio="none" aria-hidden="true">' +
  '<path d="M12 0V14" stroke="#263238" stroke-width="3"/>' +
  '<rect x="5" y="12" width="14" height="12" rx="2" fill="#37474f"/>' +
  '<rect x="4" y="22" width="16" height="170" rx="8" fill="url(#aqg-glass)" stroke="rgba(255,255,255,.6)" stroke-width="1"/>' +
  '<rect class="heater__coil" x="9" y="40" width="6" height="130" rx="3"/>' +
  '<path d="M8 30V184" stroke="rgba(255,255,255,.5)" stroke-width="1.4"/>' +
  '<circle cx="12" cy="60" r="4" fill="rgba(255,255,255,.35)"/><circle cx="12" cy="150" r="4" fill="rgba(255,255,255,.35)"/></svg>';

function raySvg() {
  return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="M38 0H62L100 100H0Z" fill="url(#aqg-ray)"/></svg>';
}

/**
 * Dựng cảnh cho bể W×H.
 * @returns {{back:string, surface:string, items:object[], anchors:object}}
 *   items: { html, x (tâm), bottom (y đáy), w, h, z, cls }
 */
export function buildScene(W, H) {
  const rnd = seeded(20261205);
  const waterY = Math.max(10, Math.min(36, H * 0.06));
  const sandY = H - Math.max(34, Math.min(140, H * 0.17));
  const col = sandY - waterY;
  const portrait = H > W;
  // đơn vị kích thước vật trang trí; màn dọc (bể hẹp, cao) cho vật to hơn theo chiều ngang
  const u = Math.min(W * (portrait ? 0.21 : 0.16), col * 0.42);
  const onSand = (d) => sandY + (H - sandY) * d; // d: 0 = mép sau, 1 = sát kính

  // ---- nền tĩnh: nước, rạn xa, cát, gợn cát, sỏi màu, quầng sáng mặt nước
  let reef = 'M0 ' + f1(sandY);
  for (let x = 0; x <= W; x += W / 8) {
    reef += 'Q' + f1(x + W / 16) + ' ' + f1(sandY - col * rnd(0.12, 0.32)) + ' ' + f1(x + W / 8) + ' ' + f1(sandY - col * rnd(0, 0.1));
  }
  reef += 'L' + f1(W) + ' ' + f1(sandY) + 'Z';
  let reef2 = 'M0 ' + f1(sandY + 2);
  for (let x = 0; x <= W; x += W / 5) {
    reef2 += 'Q' + f1(x + W / 10) + ' ' + f1(sandY - col * rnd(0.04, 0.16)) + ' ' + f1(x + W / 5) + ' ' + f1(sandY + 2);
  }
  reef2 += 'Z';
  const sand = 'M0 ' + f1(sandY + 4) + 'C' + f1(W * 0.3) + ' ' + f1(sandY - 6) + ' ' + f1(W * 0.6) + ' ' + f1(sandY + 10) + ' ' +
    f1(W) + ' ' + f1(sandY) + 'V' + f1(H) + 'H0Z';
  let ripples = '';
  for (let i = 0; i < 6; i++) {
    const y = onSand(0.2 + i * 0.13);
    const x0 = rnd(0, W * 0.4);
    ripples += '<path d="M' + f1(x0) + ' ' + f1(y) + 'Q' + f1(x0 + W * 0.15) + ' ' + f1(y - 4) + ' ' + f1(x0 + W * 0.3) + ' ' + f1(y) +
      'T' + f1(x0 + W * 0.6) + ' ' + f1(y) + '"/>';
  }
  const PEB = ['#9e9e9e', '#8d6e63', '#bcaaa4', '#616161', '#d7ccc8', '#a1887f', '#4fc3f7', '#81c784', '#ffb74d', '#e0e0e0'];
  let pebbles = '';
  const np = Math.round(W / 9);
  for (let i = 0; i < np; i++) {
    const r = rnd(1.5, 4.5);
    pebbles += '<ellipse cx="' + f1(rnd(4, W - 4)) + '" cy="' + f1(onSand(rnd(0.15, 0.97))) + '" rx="' + f1(r * 1.3) + '" ry="' +
      f1(r) + '" fill="' + PEB[i % PEB.length] + '"/>';
  }
  const back =
    '<svg class="aqs__back" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' +
    '<rect width="' + W + '" height="' + H + '" fill="url(#aqg-water)"/>' +
    '<rect width="' + W + '" height="' + f1(waterY + col * 0.28) + '" fill="url(#aqg-surface)"/>' +
    '<path d="' + reef + '" fill="#0c4d70" opacity=".55"/>' +
    '<path d="' + reef2 + '" fill="#0a3b57" opacity=".7"/>' +
    '<path d="' + sand + '" fill="url(#aqg-sand)"/>' +
    '<g fill="none" stroke="rgba(255,245,220,.25)" stroke-width="1.6">' + ripples + '</g>' +
    '<g opacity=".9">' + pebbles + '</g>' +
    '</svg>';

  // ---- mặt nước: hai lớp sóng trượt ngang (dải mỏng trên cùng)
  let wave1 = 'M-160 ' + f1(waterY);
  let wave2 = 'M-160 ' + f1(waterY + 3);
  for (let x = -160; x < W + 160; x += 80) {
    wave1 += 'q20 -5 40 0t40 0';
    wave2 += 'q20 4 40 0t40 0';
  }
  const surfH = waterY + 10;
  const surface =
    '<svg width="' + W + '" height="' + f1(surfH) + '" viewBox="0 0 ' + W + ' ' + f1(surfH) + '" aria-hidden="true">' +
    '<path class="aqs__wave aqs__wave--2" d="' + wave2 + 'V0H-160Z" fill="rgba(190,235,255,.18)"/>' +
    '<path class="aqs__wave" d="' + wave1 + 'V0H-160Z" fill="rgba(210,245,255,.28)"/>' +
    '<path class="aqs__wave" d="' + wave1 + '" fill="none" stroke="rgba(240,252,255,.85)" stroke-width="1.6"/></svg>';

  // ---- vật trang trí
  const items = [];
  const add = (html, xf, depth, w, h, z, cls) => {
    // vật lắc lư (skew ±7°) cần chừa chỗ để ngọn không vượt khỏi vách bể
    const pad = w / 2 + (cls && cls.indexOf('aqs__sway') >= 0 ? h * 0.14 + 2 : 0);
    const x = Math.max(pad, Math.min(W - pad, W * xf));
    items.push({ html, x, bottom: onSand(depth), w, h, z, cls: cls || '' });
    return x;
  };
  const tall = (k) => Math.min(col * k, u * (portrait ? 5.5 : 3.4));

  // tia nắng (lớp 1)
  [0.14, 0.36, 0.6, 0.83].forEach((xf, i) => {
    const w = Math.max(40, W * 0.13);
    items.push({ html: raySvg(), x: Math.max(w / 2, Math.min(W - w / 2, W * xf)), bottom: sandY + 4, w, h: sandY + 4 - waterY,
      z: 1, cls: 'aqs__ray aqs__ray--' + i });
  });
  // lớp sau: rạn đá xa, rong cao, quạt biển, rong đỏ
  add(rockSvg(rnd, true), 0.7, 0.02, u * 2.6, u * 1.2, 2);
  add(rockSvg(rnd, true), 0.2, 0.02, u * 1.8, u * 0.8, 2);
  const kelpX = add(kelpSvg(rnd, 'aqg-kelp', 4, true), 0.07, 0.1, u * 1.1, tall(0.9), 3, 'aqs__sway aqs__sway--slow');
  add(kelpSvg(rnd, 'aqg-kelp2', 3, false), 0.9, 0.12, u * 0.95, tall(0.72), 3, 'aqs__sway');
  add(fanSvg(rnd), 0.46, 0.15, u * 1.15, u * 1.2, 3, 'aqs__sway aqs__sway--fan');
  add(branchSvg(rnd, 'aqg-algae', '#ffb3a7', 3, 5), 0.38, 0.2, u * 0.9, u * 1.1, 3, 'aqs__sway');
  add(grassSvg(rnd, 'aqg-kelp', 9), 0.27, 0.22, u * 1.1, u * 0.9, 3, 'aqs__sway aqs__sway--fast');
  // lớp giữa: đá lớn, san hô, hải quỳ, rương, máy sục khí
  add(rockSvg(rnd, false), 0.64, 0.3, u * 2.1, u * 1.15, 4);
  add(rockSvg(rnd, false), 0.24, 0.36, u * 1.2, u * 0.65, 4);
  add(branchSvg(rnd, 'aqg-coral', '#ffe0b2', 3, 7), 0.31, 0.5, u * 0.95, u * 0.95, 5);
  add(brainSvg(rnd), 0.57, 0.55, u * 0.95, u * 0.6, 5);
  const anemX = add(anemoneSvg(rnd), 0.77, 0.55, u * 1.0, u * 0.9, 5, 'aqs__sway aqs__sway--anem');
  const chestX = add(CHEST_SVG, 0.15, 0.6, u * 1.0, u * 0.8, 5);
  const stoneX = add(STONE_SVG, 0.86, 0.45, u * 0.4, u * 0.2, 5);
  add(grassSvg(rnd, 'aqg-kelp2', 7), 0.5, 0.6, u * 0.8, u * 0.55, 5, 'aqs__sway aqs__sway--fast');
  // máy sưởi sát vách phải (dây đi lên mặt nước)
  const hw = Math.max(12, u * 0.16);
  const hh = Math.max(60, Math.min(col * 0.62, u * 4.2));
  items.push({ html: HEATER_SVG, x: W - hw / 2 - Math.max(4, W * 0.012), bottom: waterY + hh, w: hw, h: hh + waterY - 2, z: 4,
    cls: 'aqs__heater' });
  // trên cát phía trước + rong sát kính
  add(starSvg(), 0.44, 0.82, u * 0.42, u * 0.42, 27);
  add(SHELL_SVG, 0.68, 0.9, u * 0.36, u * 0.27, 27);
  add(SHELL_SVG, 0.08, 0.86, u * 0.28, u * 0.21, 27);
  add(grassSvg(rnd, 'aqg-grass', 12), 0.03, 1, u * 1.1, Math.min(col * 0.55, u * 1.9), 40, 'aqs__sway aqs__sway--front');
  add(grassSvg(rnd, 'aqg-grass', 10), 0.96, 1, u * 1.0, Math.min(col * 0.45, u * 1.6), 40, 'aqs__sway aqs__sway--front');

  return {
    back,
    surface,
    items,
    anchors: {
      waterY, sandY, u, portrait,
      anemoneX: anemX, anemoneY: onSand(0.55) - u * 0.7,
      chest: [chestX, onSand(0.6) - u * 0.55],
      stone: [stoneX, onSand(0.45) - u * 0.12],
      kelpX,
      heaterX: W - hw - Math.max(4, W * 0.012),
      heaterTop: waterY + 2, heaterBottom: waterY + hh,
      crabY: onSand(0.7),
    },
  };
}
