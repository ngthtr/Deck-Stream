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

/** Mặt trời mùa hè / trời quang nét đơn tỏa tia ấm (--warn) */
export const SUN_MARKUP =
  '<circle class="v-sun-core" cx="0" cy="0" r="14"/>' +
  '<path class="v-sun-rays" d="' +
    'M0 -20 V-28 M0 20 V28 M-20 0 H-28 M20 0 H28 ' +
    'M-14 -14 L-20 -20 M14 -14 L20 -20 M-14 14 L-20 20 M14 14 L20 20 ' +
    'M-7 -18 L-9 -23 M7 -18 L9 -23 M-7 18 L-9 23 M7 18 L9 23 ' +
    'M-18 -7 L-23 -9 M18 -7 L23 -9 M-18 7 L-23 9 M18 7 L23 9"/>';

/** Cánh chim hải âu / chim trời tối giản */
export const BIRD_PATH = 'M-11 2 Q-5 -5 0 0 Q5 -5 11 2';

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

  // Cây dừa ven biển cong mềm theo gió biển với tán lá xòe rộng
  palm:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-5 4 Q-14 -48 6 -108 Q10 -122 14 -132 M2 4 Q-7 -48 11 -106 Q15 -120 18 -130"/>' +
      '<path class="v-tree-detail" d="M-6 -22 L1 -24 M-7 -44 L0 -46 M-4 -66 L3 -68 M0 -88 L7 -89 M5 -108 L12 -109"/>' +
      '<path class="v-tree-bough" d="' +
        'M15 -131 Q-16 -148 -42 -124 M15 -131 Q-22 -134 -46 -104 ' +
        'M15 -131 Q-2 -162 -22 -166 M15 -131 Q38 -158 64 -132 ' +
        'M15 -131 Q46 -138 66 -106 M15 -131 Q26 -116 42 -94 ' +
        'M15 -131 Q-4 -118 -16 -96"/>' +
      '<path class="v-tree-detail" d="' +
        'M-8 -138 L-14 -128 M-24 -136 L-30 -124 M-18 -124 L-26 -114 ' +
        'M34 -144 L40 -132 M48 -136 L54 -124 M40 -124 L48 -112"/>' +
    '</g>',

  // Ngọn hải đăng ven biển trên mỏm đá kèm chùm đèn quét
  lighthouse:
    '<path class="v-rock" d="M-42 4 L-32 -14 L-12 -18 L14 -16 L34 -10 L44 4 Z"/>' +
    '<path class="v-pole" d="M-16 -16 L-10 -146 H10 L16 -16 Z"/>' +
    '<path class="v-tree-detail" d="M-14 -48 H14 M-13 -80 H13 M-12 -112 H12"/>' +
    '<path class="v-pole" d="M-15 -146 H15 M-11 -146 V-164 H11 V-146 M-13 -164 Q0 -180 13 -164 Z M0 -174 V-184"/>' +
    '<circle class="v-pole-head" cx="0" cy="-155" r="3.5"/>' +
    '<path class="v-pole-glow" d="M6 -156 L86 -178 M6 -154 L92 -152 M6 -152 L82 -128"/>',

  // Cây liễu rủ ven sông mềm mại
  willow:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-8 4 Q-4 -26 -2 -62 Q-12 -82 -26 -90 M8 4 Q4 -26 2 -60 Q14 -78 26 -86 M0 -62 Q0 -82 2 -96"/>' +
      '<path class="v-tree-bough" d="' +
        'M-26 -90 Q-42 -74 -44 -26 M-18 -94 Q-32 -70 -32 -18 ' +
        'M-8 -98 Q-18 -68 -18 -14 M2 -98 Q-4 -66 -4 -12 ' +
        'M12 -96 Q14 -64 12 -16 M22 -92 Q28 -64 26 -20 M28 -86 Q40 -66 40 -26"/>' +
      '<path class="v-tree-detail" d="' +
        'M-38 -56 L-40 -34 M-25 -52 L-26 -26 M-10 -50 L-11 -22 ' +
        'M6 -48 L5 -22 M20 -52 L19 -26 M34 -56 L33 -34"/>' +
    '</g>',

  // Bụi lau sậy ven sông
  reed:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-bough" d="M-14 4 Q-18 -20 -24 -44 M-6 4 Q-8 -24 -10 -56 M2 4 Q4 -28 8 -58 M10 4 Q16 -22 22 -46 M16 4 Q22 -14 28 -32"/>' +
      '<path class="v-pole-head" d="M-10 -48 V-56 M8 -50 V-58 M-23 -38 L-24 -44"/>' +
    '</g>',

  // Đá sa thạch / cột đá sa mạc (hoodoo / desert spire)
  desertRock:
    '<path class="v-rock" d="M-44 4 L-36 -28 L-24 -36 L-28 -64 L-14 -94 L12 -98 L24 -70 L18 -40 L34 -26 L44 4 Z"/>' +
    '<path class="v-tree-detail" d="M-24 -64 H20 M-20 -42 H18 M-32 -22 H32 M-14 -94 L-8 -64 L-12 -36 M12 -98 L10 -66"/>',

  // Cối xay gió sa mạc / thảo nguyên
  windmill:
    '<path class="v-pole" d="M-18 4 L-6 -144 H6 L18 4 M-14 -34 H14 M-11 -72 H11 M-8 -108 H8 ' +
      'M-14 -34 L11 -72 M14 -34 L-11 -72 M-11 -72 L8 -108 M11 -72 L-8 -108"/>' +
    '<circle class="v-pole" cx="0" cy="-148" r="24"/>' +
    '<path class="v-tree-detail" d="M0 -172 V-124 M-24 -148 H24 M-17 -165 L17 -131 M-17 -131 L17 -165"/>' +
    '<path class="v-pole-head" d="M10 -148 H34 L42 -156 V-140 L34 -148"/>',

  // Cây khô sa mạc / hẻm núi
  deadTree:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-5 4 Q-2 -24 -4 -54 L-22 -80 L-32 -84 M-16 -72 L-14 -92 ' +
        'M3 4 Q0 -26 4 -58 L24 -84 L34 -80 M16 -74 L22 -96 M-2 -56 L2 -86 L-6 -102"/>' +
    '</g>',

  // Tảng đá phủ tuyết (cảnh mùa đông / bão tuyết)
  snowBoulder:
    '<path class="v-rock" d="M-38 4 L-30 -22 L-10 -36 L16 -30 L34 -14 L40 4 Z"/>' +
    '<path class="v-snow-cap" d="M-26 -20 L-10 -34 L16 -28 L28 -16"/>' +
    '<path class="v-tree-detail" d="M-10 -34 L-14 -12 L10 -6 L34 -12"/>',

  // Cột đèn thanh mảnh trên thành cầu
  bridgeLamp:
    '<path class="v-pole" d="M-3 4 V-124 Q-3 -138 12 -138 H26 M2 4 V-124"/>' +
    '<path class="v-pole-head" d="M16 -138 H30 L27 -133 H18 Z"/>' +
    '<path class="v-pole-glow" d="M23 -130 L10 -92 M23 -130 L36 -92"/>',

  // Cọc mốc ven biển / đường đèo
  milepost:
    '<path class="v-pole" d="M-5 4 V-36 A5 5 0 0 1 5 -36 V4 Z"/>' +
    '<path class="v-sign-warn" d="M-5 -26 H5"/>',

  // Cây anh đào mùa xuân tán nở hoa thanh thoát (--accent)
  sakura:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-8 4 Q-4 -24 -8 -58 Q-14 -76 -32 -88 M8 4 Q2 -24 6 -56 Q16 -74 34 -82 M-2 -56 Q4 -74 8 -94"/>' +
      '<path class="v-blossom" d="' +
        'M-52 -74 C-60 -86 -48 -102 -32 -98 C-26 -116 -4 -122 14 -112 C32 -118 54 -104 48 -86 C58 -76 48 -60 32 -60 C18 -54 -22 -54 -36 -62 C-44 -62 -48 -68 -52 -74 Z"/>' +
      '<path class="v-blossom-soft" d="' +
        'M-38 -88 C-30 -98 -12 -98 -2 -90 M10 -94 C22 -102 36 -96 40 -84 M-26 -72 C-12 -78 6 -76 18 -68"/>' +
      '<circle class="v-blossom-dot" cx="-36" cy="-82" r="2"/>' +
      '<circle class="v-blossom-dot" cx="-10" cy="-102" r="2"/>' +
      '<circle class="v-blossom-dot" cx="22" cy="-98" r="2"/>' +
      '<circle class="v-blossom-dot" cx="38" cy="-76" r="1.8"/>' +
      '<circle class="v-blossom-dot" cx="4" cy="-76" r="1.8"/>' +
    '</g>',

  // Cây phong / sồi mùa thu lá vàng rực (--warn)
  maple:
    '<g class="v-prop-sway">' +
      '<path class="v-tree-trunk" d="M-9 4 Q-4 -18 -4 -52 Q-10 -68 -28 -82 M9 4 Q4 -18 4 -50 Q10 -66 28 -78 M0 -54 V-92"/>' +
      '<path class="v-autumn-leaf" d="' +
        'M-48 -66 C-56 -80 -44 -96 -28 -96 C-22 -114 -2 -120 16 -112 C34 -116 52 -100 46 -82 C56 -70 46 -54 30 -54 C16 -48 -20 -48 -34 -54 C-42 -56 -46 -60 -48 -66 Z"/>' +
      '<path class="v-autumn-detail" d="' +
        'M-34 -84 C-22 -94 -6 -94 6 -84 M8 -78 C20 -86 32 -84 38 -72 M-28 -64 C-14 -72 4 -70 16 -62 M-10 -104 C4 -110 18 -106 26 -96"/>' +
    '</g>',

  // Vòm đá sa thạch sa mạc (biểu tượng sa mạc cực rõ nét)
  desertArch:
    '<path class="v-rock" d="M-68 4 L-58 -52 L-38 -88 L-10 -102 L22 -96 L48 -72 L64 -34 L72 4 H36 L28 -36 C22 -64 -18 -66 -26 -38 L-34 4 Z"/>' +
    '<path class="v-tree-detail" d="M-54 -44 H-26 M30 -44 H60 M-34 -78 L-14 -72 L18 -74 L42 -66 M-48 -22 H-30 M32 -22 H66"/>',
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
    } else if (kind === 'dunes') {
      // Cồn cát sa mạc uốn lượn mềm mại bất đối xứng theo gió
      const s = Math.sin(t * 2 + 0.2) * 0.48 + Math.sin(t * 3 - 0.6) * 0.24 + 0.56;
      h = Math.max(0.06, Math.pow(Math.max(0, s), 1.25) * 0.72);
    } else if (kind === 'canyon') {
      // Hẻm núi đá bậc thang dốc đứng
      const s = Math.sin(t * 2 - 0.3) * 0.65 + Math.cos(t * 4 + 0.7) * 0.35;
      h = Math.max(0.14, Math.min(0.95, Math.round((s + 1.25) * 3.0) / 6));
    } else if (kind === 'coast') {
      // Mũi đá ven biển thoải dần xuống đường chân trời đại dương
      const s = Math.sin(t * 1 + 0.6) * 0.55 + Math.sin(t * 2 - 0.8) * 0.25;
      h = Math.max(0.01, s * 0.52);
    } else if (kind === 'valley') {
      // Thung lũng sông thoai thoải hai bên bờ
      h = (Math.sin(t * 2 + 0.5) * 0.35 + Math.sin(t * 3 - 0.4) * 0.18 + 0.58) * 0.46;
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
 * Tạo viền đỉnh tuyết trắng (.v-snow-cap) cho các đỉnh núi cao mùa đông.
 */
export function buildSnowCapPath(kind, period, baseY, amp) {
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
    } else {
      h = (Math.sin(t * 2) * 0.45 + Math.sin(t * 3 + 1.2) * 0.3 + 0.78) * 0.52;
    }
    pts.push({ h, y: baseY - h * amp });
  }
  const threshold = 0.56;
  let d = '';
  for (let cycle = 0; cycle < 2; cycle++) {
    const offset = cycle * period;
    let drawing = false;
    for (let i = 0; i <= steps; i++) {
      const p = pts[i];
      if (p.h >= threshold) {
        d += (drawing ? ' L' : ' M') + (offset + i * dx).toFixed(1) + ' ' + p.y.toFixed(1);
        drawing = true;
      } else {
        drawing = false;
      }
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

/**
 * Tạo kết cấu cầu hữu hạn (có đầu vào & đầu ra rõ ràng) để xe chạy lên cầu, vượt sông/vịnh rồi rời cầu:
 * - 'suspension': Cầu treo dây văng (trụ tháp cao, cáp võng, dây treo đứng, đầu cầu hai bên)
 * - 'arch':       Cầu vòm thép bắc qua sông (nhiều nhịp vòm parabol vươn cao + thanh treo đứng + trụ đá)
 * - 'truss':      Cầu giàn thép Warren công nghiệp (khung thép chéo chữ W/X xuyên suốt + trụ cầu lớn)
 * Trả về { totalWidth, dTower, dCables, dSuspenders }.
 */
export function buildBridgeStructure(kind, length) {
  let dTower = '';
  let dCables = '';
  let dSuspenders = '';

  if (kind === 'arch') {
    const span = 560;
    const count = Math.max(2, Math.round(length / span));
    const totalWidth = count * span;
    const archH = 188;

    // Dầm mặt cầu + lan can cầu chạy suốt chiều dài
    dTower += 'M0 -18 H' + totalWidth + ' M0 18 H' + totalWidth + ' ';

    for (let c = 0; c <= count; c++) {
      const px = c * span;
      // Trụ đá vững chãi tại mỗi khớp nhịp
      dTower +=
        'M' + (px - 14) + ' 56 V-22 H' + (px + 14) + ' V56 ' +
        'M' + (px - 18) + ' -22 H' + (px + 18) + ' ' +
        'M' + (px - 10) + ' 20 V56 M' + (px + 10) + ' 20 V56 ';

      if (c < count) {
        const x0 = px;
        const x1 = px + span;
        const xMid = x0 + span / 2;
        // Đôi đường vòm parabol vươn cao trên mặt cầu
        dCables +=
          'M' + x0 + ' -18 Q' + xMid + ' ' + (-archH * 2 + 18) + ' ' + x1 + ' -18 ' +
          'M' + (x0 + 8) + ' -18 Q' + xMid + ' ' + (-archH * 2 + 34) + ' ' + (x1 - 8) + ' -18 ';
        // Thanh treo đứng từ vòm xuống mặt cầu
        const nH = 10;
        for (let i = 1; i < nH; i++) {
          const t = i / nH;
          const hx = x0 + t * span;
          const yc = -archH * 2 + 18;
          const hy = (1 - t) * (1 - t) * (-18) + 2 * (1 - t) * t * yc + t * t * (-18);
          dSuspenders += 'M' + hx.toFixed(1) + ' ' + hy.toFixed(1) + ' V-18 ';
        }
      }
    }
    return { totalWidth, dTower, dCables, dSuspenders };
  }

  if (kind === 'truss') {
    const bay = 160;
    const count = Math.max(8, Math.round(length / bay));
    const totalWidth = count * bay;
    const h = 152;

    // Thanh giằng đỉnh & chân cầu (vát nghiêng ở 2 đầu vào/ra)
    dTower +=
      'M0 -16 L' + bay + ' ' + (-h) + ' H' + (totalWidth - bay) + ' L' + totalWidth + ' -16 ' +
      'M0 -16 H' + totalWidth + ' M0 18 H' + totalWidth + ' ';

    // Các nhịp giàn chéo Warren + thanh đứng phụ
    for (let i = 1; i < count; i++) {
      const x = i * bay;
      dSuspenders += 'M' + x + ' ' + (-h) + ' V-16 ';
      if (i < count - 1) {
        const xn = (i + 1) * bay;
        if (i % 2 === 1) {
          dCables += 'M' + x + ' ' + (-h) + ' L' + xn + ' -16 ';
        } else {
          dCables += 'M' + x + ' -16 L' + xn + ' ' + (-h) + ' ';
        }
      }
      // Trụ bê tông lớn dưới mặt cầu mỗi 4 nhịp
      if (i % 4 === 0) {
        dTower +=
          'M' + (x - 16) + ' 56 V18 H' + (x + 16) + ' V56 ' +
          'M' + (x - 10) + ' 24 V56 M' + (x + 10) + ' 24 V56 ';
      }
    }
    // Mố cầu 2 đầu
    dTower +=
      'M-18 56 V-20 H14 V56 ' +
      'M' + (totalWidth - 14) + ' 56 V-20 H' + (totalWidth + 18) + ' V56 ';
    return { totalWidth, dTower, dCables, dSuspenders };
  }

  // Mặc định: 'suspension' — Cầu treo dây văng hữu hạn có đầu cầu & nhịp dẫn 2 bên
  const approach = 340;
  const span = 820;
  const count = Math.max(2, Math.round((length - approach * 2) / span));
  const totalWidth = approach * 2 + count * span;
  const towerH = 268;
  const sagY = -28;

  // Mố neo cáp 2 đầu cầu + dầm mặt cầu
  dTower +=
    'M0 -18 H' + totalWidth + ' M0 18 H' + totalWidth + ' ' +
    'M-14 52 V-26 H16 V52 ' +
    'M' + (totalWidth - 16) + ' 52 V-26 H' + (totalWidth + 14) + ' V52 ';

  // Dây cáp dẫn đầu cầu bên trái & bên phải
  dCables +=
    'M0 -24 Q' + (approach * 0.55).toFixed(1) + ' -68 ' + approach + ' ' + (-towerH + 8) + ' ' +
    'M' + (totalWidth - approach) + ' ' + (-towerH + 8) + ' Q' + (totalWidth - approach * 0.55).toFixed(1) + ' -68 ' + totalWidth + ' -24 ';

  // Dây treo nhịp dẫn 2 bên
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const lx = t * approach;
    const ly = (1 - t) * (1 - t) * (-24) + 2 * (1 - t) * t * (-68) + t * t * (-towerH + 8);
    dSuspenders += 'M' + lx.toFixed(1) + ' ' + ly.toFixed(1) + ' V-18 ';
    const rx = totalWidth - lx;
    dSuspenders += 'M' + rx.toFixed(1) + ' ' + ly.toFixed(1) + ' V-18 ';
  }

  // Các trụ tháp chính + nhịp cáp võng ở giữa
  for (let c = 0; c <= count; c++) {
    const x0 = approach + c * span;
    dTower +=
      'M' + (x0 - 15) + ' 52 V' + (-towerH) + ' H' + (x0 + 15) + ' V52 ' +
      'M' + (x0 - 9) + ' 52 V' + (-towerH + 14) + ' M' + (x0 + 9) + ' 52 V' + (-towerH + 14) + ' ' +
      'M' + (x0 - 15) + ' ' + (-towerH + 28) + ' H' + (x0 + 15) + ' ' +
      'M' + (x0 - 15) + ' ' + (-towerH * 0.62) + ' H' + (x0 + 15) + ' ' +
      'M' + (x0 - 15) + ' ' + (-towerH * 0.34) + ' H' + (x0 + 15) + ' ' +
      'M' + (x0 - 9) + ' ' + (-towerH + 28) + ' L' + (x0 + 9) + ' ' + (-towerH * 0.62) + ' ' +
      'M' + (x0 + 9) + ' ' + (-towerH + 28) + ' L' + (x0 - 9) + ' ' + (-towerH * 0.62) + ' ';

    if (c < count) {
      const x1 = x0 + span;
      const xMid = x0 + span / 2;
      const y0 = -towerH + 8;
      const yc = towerH - 14 + sagY * 2;
      dCables += 'M' + x0 + ' ' + y0 + ' Q' + xMid + ' ' + yc + ' ' + x1 + ' ' + y0 + ' ';
      const nSusp = 13;
      for (let i = 1; i < nSusp; i++) {
        const t = i / nSusp;
        const sx = x0 + t * span;
        const cy = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yc + t * t * y0;
        dSuspenders += 'M' + sx.toFixed(1) + ' ' + cy.toFixed(1) + ' V-18 ';
      }
    }
  }
  return { totalWidth, dTower, dCables, dSuspenders };
}

/**
 * Tạo lớp mặt nước (biển hoặc sông) lặp tuần hoàn theo chu kỳ `period` (px):
 * - 'ocean': đường chân trời biển + sóng vỗ nhiều tầng + thuyền buồm xa
 * - 'river': đường bờ sông đối diện + gợn sóng dòng chảy êm ả
 */
export function buildWaterLayer(period, kind) {
  const isOcean = kind === 'ocean';
  const horizonY = isOcean ? -34 : -28;
  const dHorizon = 'M-1800 ' + horizonY + ' H1800';
  let dWaves = '';
  let dBoats = '';

  for (let cycle = 0; cycle < 2; cycle++) {
    const ox = cycle * period;
    // Các vệt sóng lấp lánh nhiều tầng
    const rows = isOcean ? 4 : 3;
    for (let r = 0; r < rows; r++) {
      const y = horizonY + 8 + r * 7;
      const count = 6 + r * 2;
      const step = period / count;
      for (let i = 0; i < count; i++) {
        const wx = ox + i * step + ((r * 37 + i * 23) % 40);
        const wLen = isOcean ? 26 + ((i + r) % 3) * 16 : 34 + ((i + r) % 3) * 20;
        if (isOcean && (i + r) % 3 === 0) {
          // Gợn sóng biển cong nhẹ
          dWaves += 'M' + wx.toFixed(1) + ' ' + y + ' Q' + (wx + wLen * 0.5).toFixed(1) + ' ' + (y - 3.5) + ' ' + (wx + wLen).toFixed(1) + ' ' + y + ' ';
        } else {
          dWaves += 'M' + wx.toFixed(1) + ' ' + y + ' H' + (wx + wLen).toFixed(1) + ' ';
        }
      }
    }

    // Thuyền buồm nét đơn trên đường chân trời biển
    if (isOcean) {
      const boatXs = [ox + period * 0.24, ox + period * 0.72];
      for (let b = 0; b < boatXs.length; b++) {
        const bx = boatXs[b];
        const by = horizonY;
        const sc = b === 0 ? 1.0 : 0.72;
        dBoats +=
          'M' + (bx - 16 * sc).toFixed(1) + ' ' + by + ' H' + (bx + 16 * sc).toFixed(1) +
          ' L' + (bx + 11 * sc).toFixed(1) + ' ' + (by + 5 * sc).toFixed(1) +
          ' H' + (bx - 11 * sc).toFixed(1) + ' Z ' +
          'M' + bx.toFixed(1) + ' ' + by + ' V' + (by - 32 * sc).toFixed(1) +
          ' L' + (bx + 14 * sc).toFixed(1) + ' ' + (by - 5 * sc).toFixed(1) + ' H' + bx.toFixed(1) + ' ' +
          'M' + (bx - 2 * sc).toFixed(1) + ' ' + (by - 26 * sc).toFixed(1) +
          ' L' + (bx - 12 * sc).toFixed(1) + ' ' + (by - 5 * sc).toFixed(1) + ' H' + (bx - 2 * sc).toFixed(1) + ' ';
      }
    }
  }

  return { dHorizon, dWaves, dBoats };
}
