// environment.js — đồ hoạ bối cảnh nét đơn nghệ thuật (mây, cây cối hữu cơ tự nhiên, cột đèn, biển báo, đá).
// Mọi vật thể mặt đất lấy gốc (0, 0) tại chân đế để bám khớp lên mặt đường / địa hình gồ ghề.

/** Các mẫu mây nét đơn thanh thoát (tâm gần 0, 0) */
export const CLOUD_SHAPES = [
  '<path class="v-cloud" d="M-54 6 H52 A12 12 0 0 0 46 -16 A18 18 0 0 0 14 -24 A24 24 0 0 0 -24 -22 A16 16 0 0 0 -44 -10 A10 10 0 0 0 -54 6 Z"/>' +
    '<path class="v-cloud-line" d="M-36 0 H38"/>',
  '<path class="v-cloud" d="M-40 4 H38 A10 10 0 0 0 32 -14 A16 16 0 0 0 0 -20 A14 14 0 0 0 -28 -8 A8 8 0 0 0 -40 4 Z"/>',
  '<path class="v-cloud" d="M-68 6 H66 A11 11 0 0 0 58 -14 A20 20 0 0 0 22 -24 A22 22 0 0 0 -18 -26 A18 18 0 0 0 -52 -12 A10 10 0 0 0 -68 6 Z"/>' +
    '<path class="v-cloud-line" d="M-46 0 H48"/>',
];

/**
 * Tạo cây thông / vân sam vẽ kiểu khắc nét bút mực thực vật (botanical engraving):
 * thân gỗ thuôn cong nhẹ + nhiều tầng cành rủ bất đối xứng + các chùm lá kim mảnh rủ tự nhiên.
 */
function buildBotanicalPine(height, maxW, tiers, snowy) {
  let trunk = '<path class="v-tree-trunk" d="M-4 4 Q-2 ' + (-height * 0.45).toFixed(1) + ' 0 ' + (-height + 8).toFixed(1) +
    ' M4 4 Q2 ' + (-height * 0.45).toFixed(1) + ' 0 ' + (-height + 8).toFixed(1) +
    ' M-11 4 Q-4 0 -2 -6 M11 4 Q4 0 2 -6"/>';
  let boughs = '';
  let needles = '';
  let snow = '';

  // Ngọn cây thanh mảnh có chùm lá kim
  boughs += 'M0 ' + (-height) + ' L-5 ' + (-height + 12) + ' M0 ' + (-height) + ' L5 ' + (-height + 11) +
    ' M0 ' + (-height + 6) + ' L-9 ' + (-height + 18) + ' M0 ' + (-height + 6) + ' L9 ' + (-height + 17);

  for (let i = 0; i < tiers; i++) {
    const t = (i + 1) / (tiers + 0.6); // 0 ở ngọn → 1 ở tán đáy
    const y = -height + 14 + t * (height - 30);
    // Độ rộng tán mở tự nhiên có chút bất đối xứng theo từng tầng
    const asymL = 0.85 + ((i * 37) % 30) / 100;
    const asymR = 0.85 + ((i * 53 + 11) % 30) / 100;
    const wL = maxW * Math.pow(t, 0.85) * asymL;
    const wR = maxW * Math.pow(t, 0.85) * asymR;
    const droop = 5 + t * 13;

    // Cành chính bên trái & phải uốn cong rủ tự nhiên (càng gần ngọn càng hơi vểnh, càng thấp càng rủ)
    const tipYL = y + droop - (1 - t) * 4;
    const tipYR = y + droop + ((i % 2) ? 2 : -2) - (1 - t) * 4;
    boughs +=
      'M-1 ' + y.toFixed(1) + ' Q' + (-wL * 0.52).toFixed(1) + ' ' + (y + droop * 0.72).toFixed(1) + ' ' + (-wL).toFixed(1) + ' ' + tipYL.toFixed(1) + ' ' +
      'M1 ' + (y + 2).toFixed(1) + ' Q' + (wR * 0.52).toFixed(1) + ' ' + (y + droop * 0.72 + 2).toFixed(1) + ' ' + wR.toFixed(1) + ' ' + tipYR.toFixed(1) + ' ';

    // Các chùm lá kim mảnh rủ xuống dọc theo mỗi cành tạo độ dày thực vật chân thực
    const subCount = Math.max(2, Math.round(2 + t * 4));
    for (let s = 1; s <= subCount; s++) {
      const f = s / (subCount + 0.35);
      const sxL = -wL * f;
      const syL = y + droop * f * 0.8;
      const sxR = wR * f;
      const syR = y + 2 + droop * f * 0.8;
      const nLen = 5 + (1 - f * 0.4) * (4 + t * 6);
      needles +=
        'M' + sxL.toFixed(1) + ' ' + syL.toFixed(1) + ' Q' + (sxL - 2).toFixed(1) + ' ' + (syL + nLen * 0.6).toFixed(1) + ' ' + (sxL - 5).toFixed(1) + ' ' + (syL + nLen).toFixed(1) + ' ' +
        'M' + sxL.toFixed(1) + ' ' + syL.toFixed(1) + ' L' + (sxL + 2).toFixed(1) + ' ' + (syL + nLen * 0.85).toFixed(1) + ' ' +
        'M' + sxR.toFixed(1) + ' ' + syR.toFixed(1) + ' Q' + (sxR + 2).toFixed(1) + ' ' + (syR + nLen * 0.6).toFixed(1) + ' ' + (sxR + 5).toFixed(1) + ' ' + (syR + nLen).toFixed(1) + ' ' +
        'M' + sxR.toFixed(1) + ' ' + syR.toFixed(1) + ' L' + (sxR - 2).toFixed(1) + ' ' + (syR + nLen * 0.85).toFixed(1) + ' ';
    }

    if (snowy && i % 2 === 0) {
      snow +=
        'M' + (-wL * 0.15).toFixed(1) + ' ' + (y - 1.5).toFixed(1) + ' Q' + (-wL * 0.55).toFixed(1) + ' ' + (y + droop * 0.45 - 2).toFixed(1) + ' ' + (-wL * 0.92).toFixed(1) + ' ' + (tipYL - 2).toFixed(1) + ' ' +
        'M' + (wR * 0.15).toFixed(1) + ' ' + (y + 0.5).toFixed(1) + ' Q' + (wR * 0.55).toFixed(1) + ' ' + (y + droop * 0.45).toFixed(1) + ' ' + (wR * 0.92).toFixed(1) + ' ' + (tipYR - 2).toFixed(1) + ' ';
    }
  }

  return (
    '<g class="v-prop-sway">' +
      trunk +
      '<path class="v-tree-bough" d="' + boughs + '"/>' +
      '<path class="v-tree-detail" d="' + needles + '"/>' +
      (snowy ? '<path class="v-snow-cap" d="' + snow + '"/>' : '') +
    '</g>'
  );
}

/** Các mẫu cây cối hữu cơ, cột đèn cao tốc, biển báo, tảng đá nét đơn (chân ở y = 0, hướng lên -y) */
export const PROP_SHAPES = {
  // Cây thông / vân sam vẽ bằng cành rủ & chùm lá kim mảnh (không hình tam giác, không khối tròn rời)
  pine: buildBotanicalPine(168, 52, 11, false),

  // Cây thông nhỏ hữu cơ
  pineSmall: buildBotanicalPine(114, 36, 8, false),

  // Cây thông phủ tuyết mùa đông
  winterPine: buildBotanicalPine(162, 50, 10, true),

  // Cây cổ thụ / cây sồi phân nhánh chi tiết nhiều chạc cành + cụm lá nhiều tầng sâu
  oak:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-10 4 Q-4 -12 -4 -48 Q-6 -64 -24 -80 M10 4 Q4 -12 4 -46 Q6 -62 22 -76 M-2 -52 Q0 -70 -4 -88 M-14 -68 L-28 -62 M12 -64 L28 -58"/>' +
      '<path class="v-tree" d="M-46 -64 C-54 -76 -44 -94 -28 -94 C-24 -110 -4 -118 14 -110 C30 -116 50 -102 46 -84 C56 -72 48 -54 32 -52 C20 -46 -18 -46 -32 -52 C-40 -52 -44 -58 -46 -64 Z"/>' +
      '<path class="v-tree" d="M-36 -84 C-42 -96 -26 -106 -12 -100 C-4 -112 16 -110 22 -96 C34 -96 42 -82 32 -72 C18 -64 -20 -66 -36 -84 Z"/>' +
      '<path class="v-tree-detail" d="M-26 -86 C-16 -96 -2 -96 8 -88 M4 -76 C16 -84 28 -82 34 -72 M-32 -64 C-20 -70 -6 -68 4 -60 M-8 -102 C4 -108 16 -106 24 -98"/>' +
    '</g>',

  // Cây bách / bạch dương ven đại lộ dáng mềm mại lay gió
  cypress:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-3 4 Q-1 -14 0 -30 M3 4 Q1 -14 0 -30"/>' +
      '<path class="v-tree" d="' +
        'M2 -148 C-6 -128 -16 -108 -18 -82 ' +
        'C-22 -64 -20 -42 -12 -28 ' +
        'C-4 -22 6 -22 14 -28 ' +
        'C22 -44 20 -68 16 -88 ' +
        'C14 -112 8 -130 2 -148 Z"/>' +
      '<path class="v-tree-detail" d="M0 -132 Q-4 -90 -2 -32 M-10 -94 Q-2 -104 6 -92 M-12 -64 Q0 -74 10 -62 M-8 -40 Q2 -48 9 -38"/>' +
    '</g>',

  // Cây thông ven biển uốn cong theo gió (dùng cho cảnh Cầu treo / ven biển)
  coastalPine:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-4 4 Q-12 -32 4 -78 Q12 -102 26 -116 M2 4 Q-6 -32 10 -76 Q16 -96 28 -110"/>' +
      '<path class="v-tree" d="' +
        'M-8 -88 C-16 -102 4 -114 20 -106 ' +
        'C28 -124 54 -126 62 -110 ' +
        'C72 -102 64 -86 48 -86 ' +
        'C36 -80 8 -78 -8 -88 Z"/>' +
      '<path class="v-tree" d="M-24 -64 C-32 -76 -14 -84 2 -78 C12 -74 8 -60 -6 -60 C-14 -58 -20 -60 -24 -64 Z"/>' +
      '<path class="v-tree-detail" d="M12 -104 Q28 -112 46 -104 M24 -94 Q40 -98 52 -92"/>' +
    '</g>',

  // Xương rồng sa mạc Saguaro chi tiết có gân dọc + đá chân gốc
  cactus:
    '<g class="v-prop-sway">' +
      '<path class="v-tree" d="M-8 4 V-98 A8 8 0 0 1 8 -98 V4"/>' +
      '<path class="v-tree" d="M-8 -46 H-24 A6 6 0 0 1 -30 -52 V-74 A6 6 0 0 1 -18 -74 V-56 H-8"/>' +
      '<path class="v-tree" d="M8 -60 H22 A6 6 0 0 0 28 -66 V-84 A6 6 0 0 0 16 -84 V-70 H8"/>' +
      '<path class="v-tree-detail" d="M-3 -94 V-4 M3 -94 V-4 M-24 -72 V-54 M22 -82 V-66"/>' +
      '<path class="v-rock" d="M-22 4 L-16 -4 L-6 -2 L0 4 M8 4 L14 -5 L24 4"/>' +
    '</g>',

  // Bụi cây hữu cơ mềm mại
  scrub:
    '<g class="v-prop-sway">' +
      '<path class="v-tree" d="M-30 4 C-34 -10 -22 -20 -12 -16 C-8 -30 8 -30 14 -18 C24 -22 34 -12 30 4 Z"/>' +
      '<path class="v-tree-detail" d="M-16 2 Q-18 -8 -12 -12 M0 2 Q2 -12 4 -18 M14 2 Q18 -6 20 -10"/>' +
    '</g>',

  // Tảng đá đa diện có đường gân góc cạnh
  boulder:
    '<path class="v-rock" d="M-38 4 L-30 -20 L-10 -34 L16 -28 L34 -12 L40 4 Z"/>' +
    '<path class="v-tree-detail" d="M-10 -34 L-14 -12 L10 -6 L34 -12 M-14 -12 L-30 -20 M16 -28 L10 -6"/>' +
    '<path class="v-rock" d="M36 4 L44 -8 L54 4 Z"/>',

  // Cột đèn cao tốc cần cong cổ ngỗng + chụp đèn LED + tia sáng dịu
  lamp:
    '<path class="v-pole" d="M-6 4 H6 M-3 4 L-2 -184 Q-2 -204 18 -204 H44 M3 4 L2 -184"/>' +
    '<path class="v-pole-head" d="M32 -204 H50 L46 -197 H34 Z"/>' +
    '<path class="v-pole-glow" d="M41 -193 L18 -134 M41 -193 L41 -130 M41 -193 L64 -134"/>',

  // Cột đèn đôi cao tốc
  lampDouble:
    '<path class="v-pole" d="M-7 4 H7 M-2 4 V-196 M2 4 V-196 M-2 -188 Q-12 -204 -34 -204 M2 -188 Q12 -204 34 -204"/>' +
    '<path class="v-pole-head" d="M-40 -204 H-24 L-27 -198 H-38 Z M24 -204 H40 L38 -198 H27 Z"/>' +
    '<path class="v-pole-glow" d="M-32 -194 L-48 -144 M-32 -194 L-18 -144 M32 -194 L18 -144 M32 -194 L48 -144"/>',

  // Cổng biển chỉ dẫn cao tốc
  signGantry:
    '<path class="v-pole" d="M-4 4 V-154 M4 4 V-154 M-4 -144 H64 M-4 -132 H64"/>' +
    '<rect class="v-rock" x="10" y="-158" width="56" height="32" rx="3"/>' +
    '<path class="v-tree-detail" d="M18 -146 H46 M18 -136 H36"/>' +
    '<path class="v-pole-head" d="M52 -142 L58 -138 L52 -134"/>',

  // Cột tiêu phản quang ven đường
  guardpost:
    '<path class="v-pole" d="M-3 4 V-32 H3 V4"/>' +
    '<path class="v-pole-head" d="M-3 -25 H3"/>',

  // Biển báo cua gấp đường đèo
  chevron:
    '<path class="v-pole" d="M0 4 V-52"/>' +
    '<rect class="v-rock" x="-16" y="-80" width="32" height="28" rx="3"/>' +
    '<path class="v-sign-warn" d="M-8 -72 L-1 -66 L-8 -60 M2 -72 L9 -66 L2 -60"/>',
};

/**
 * Tạo đường dãy núi / đường chân trời lặp tuần hoàn theo chu kỳ `period` (px).
 */
export function buildMountainPath(kind, period, baseY, amp) {
  const steps = 48;
  const dx = period / steps;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    let h = 0;
    if (kind === 'alpine') {
      h = Math.abs(Math.sin(t * 2 + 0.4)) * 0.62 +
          Math.abs(Math.sin(t * 5 - 1.1)) * 0.34 +
          Math.sin(t * 3 + 0.8) * 0.14;
    } else if (kind === 'mesa') {
      const s = Math.sin(t * 2 + 0.3) + 0.45 * Math.sin(t * 4 - 0.8);
      h = Math.max(0.08, Math.min(0.88, Math.round((s + 1.2) * 2.4) / 5));
    } else if (kind === 'islands') {
      // Đảo xa thoai thoải trên mặt biển cho cảnh Cầu treo
      const s = Math.sin(t * 2 + 0.5) * 0.45 + Math.sin(t * 3 - 0.9) * 0.28;
      h = Math.max(0.02, s * 0.55);
    } else {
      h = (Math.sin(t * 2) * 0.45 + Math.sin(t * 3 + 1.2) * 0.3 + 0.78) * 0.52;
    }
    pts.push(baseY - h * amp);
  }

  let d = 'M0 ' + pts[0].toFixed(1);
  for (let cycle = 0; cycle < 2; cycle++) {
    const offset = cycle * period;
    for (let i = 1; i <= steps; i++) {
      d += ' L' + (offset + i * dx).toFixed(1) + ' ' + pts[i].toFixed(1);
    }
  }
  return d;
}

/**
 * Tạo 1 nhịp cầu treo lặp tuần hoàn theo chu kỳ `span` (px):
 * 2 trụ tháp cao chót vót + dây cáp võng (catenary) + các dây treo đứng + đèn đỉnh tháp.
 */
export function buildBridgeSpan(span, towerH) {
  let dTower = '';
  let dCables = '';
  let dSuspenders = '';
  const half = span / 2;
  // Lặp 2 nhịp liền mạch [0..span*2] để cuộn vô hạn bằng translateX
  for (let c = 0; c < 2; c++) {
    const x0 = c * span;
    const xMid = x0 + half;
    const x1 = x0 + span;

    // Trụ tháp cầu treo kiểu Golden Gate / Akashi tại x0
    dTower +=
      'M' + (x0 - 16) + ' 24 V' + (-towerH) + ' H' + (x0 + 16) + ' V24 ' +
      'M' + (x0 - 10) + ' 24 V' + (-towerH + 14) + ' M' + (x0 + 10) + ' 24 V' + (-towerH + 14) + ' ' +
      'M' + (x0 - 16) + ' ' + (-towerH + 28) + ' H' + (x0 + 16) + ' ' +
      'M' + (x0 - 16) + ' ' + (-towerH * 0.62) + ' H' + (x0 + 16) + ' ' +
      'M' + (x0 - 16) + ' ' + (-towerH * 0.34) + ' H' + (x0 + 16) + ' ' +
      // Thanh giằng chéo X giữa các tầng tháp
      'M' + (x0 - 10) + ' ' + (-towerH + 28) + ' L' + (x0 + 10) + ' ' + (-towerH * 0.62) + ' ' +
      'M' + (x0 + 10) + ' ' + (-towerH + 28) + ' L' + (x0 - 10) + ' ' + (-towerH * 0.62) + ' ';

    // Dây cáp chính võng hình parabol từ đỉnh tháp x0 sang x1
    const sagY = -28;
    dCables += 'M' + x0 + ' ' + (-towerH + 8) + ' Q' + xMid + ' ' + (towerH - 12 + sagY * 2) + ' ' + x1 + ' ' + (-towerH + 8) + ' ';

    // Các dây treo đứng nối cáp chính xuống mặt cầu (y = -18)
    const nSusp = 14;
    for (let i = 1; i < nSusp; i++) {
      const t = i / nSusp;
      const sx = x0 + t * span;
      // Giá trị đường cong Quadratic Bezier tại t: (1-t)^2*y0 + 2(1-t)t*yc + t^2*y0
      const y0 = -towerH + 8;
      const yc = towerH - 12 + sagY * 2;
      const cy = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yc + t * t * y0;
      dSuspenders += 'M' + sx.toFixed(1) + ' ' + cy.toFixed(1) + ' V-16 ';
    }
  }
  return { dTower, dCables, dSuspenders };
}
