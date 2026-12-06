// trains/engine.js — hoạt cảnh tàu hỏa nét đơn chi tiết cao:
//   1. Shinkansen N700S: mũi Aero-Double-Wing sắc nét, dải kính liền mạch, tấm che gầm thiết bị,
//      pantograph + dây điện võng catenary + giàn cột thép mắt cáo, hậu cảnh Núi Phú Sĩ & chùa 5 tầng.
//   2. Đầu máy hơi nước 4-6-4: buồng khói tán đinh, chuông đồng, hành lang hông, ống dẫn hơi,
//      cabin cửa vòm, toa than 2 giá chuyển hướng, bánh nan hoa có đối trọng + cơ cấu thanh truyền & con trượt thực.

import { observeSize } from '../../../dom.js';
import { CLOUD_SHAPES, PROP_SHAPES, buildMountainPath } from '../vehicles/environment.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIND_COUNT = 16;
const PUFF_COUNT = 26;
const RAIN_COUNT = 38;

function svgEl(tag, attrs, html) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i++) el.setAttribute(keys[i], String(attrs[keys[i]]));
  }
  if (html) el.innerHTML = html;
  return el;
}

function makeBolt(startX, startY, endY) {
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
      const dir = i === 2 ? -1 : 1;
      branch += ' M' + x.toFixed(1) + ' ' + y.toFixed(1) +
        ' L' + (x + dir * 24).toFixed(1) + ' ' + (y + dy * 0.7).toFixed(1) +
        ' L' + (x + dir * 42).toFixed(1) + ' ' + (y + dy * 1.3).toFixed(1);
    }
  }
  return { main, branch };
}

/** Bánh xe đầu máy hơi nước có nan hoa mịn + khối đối trọng hình trăng khuyết (counterweight) */
function steamWheelSvg(r, spokes, hasCounterweight) {
  let sp = '';
  for (let i = 0; i < spokes; i++) {
    const a = (i * 360 / spokes) * Math.PI / 180;
    sp += 'M' + (Math.cos(a) * 6).toFixed(1) + ' ' + (Math.sin(a) * 6).toFixed(1) +
      'L' + (Math.cos(a) * (r - 4.5)).toFixed(1) + ' ' + (Math.sin(a) * (r - 4.5)).toFixed(1);
  }
  const cw = hasCounterweight
    ? '<path class="v-solid v-sub" d="M' + (-r * 0.68).toFixed(1) + ' ' + (-r * 0.42).toFixed(1) +
      ' A' + (r * 0.82).toFixed(1) + ' ' + (r * 0.82).toFixed(1) + ' 0 0 1 ' + (r * 0.68).toFixed(1) + ' ' + (-r * 0.42).toFixed(1) +
      ' L' + (r * 0.44).toFixed(1) + ' ' + (-r * 0.24).toFixed(1) +
      ' A' + (r * 0.52).toFixed(1) + ' ' + (r * 0.52).toFixed(1) + ' 0 0 0 ' + (-r * 0.44).toFixed(1) + ' ' + (-r * 0.24).toFixed(1) + ' Z"/>'
    : '';
  return (
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + r + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + (r - 4.2).toFixed(1) + '"/>' +
    '<path class="v-fine" d="' + sp + '"/>' +
    cw +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + (hasCounterweight ? 8 : 5.5) + '"/>' +
    '<circle class="v-dot" cx="0" cy="0" r="2.2"/>'
  );
}

/** Bánh xe tàu cao tốc Shinkansen có đĩa phanh thông gió */
function bulletWheelSvg(r) {
  return (
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + r + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + (r * 0.68).toFixed(1) + '"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="' + (r * 0.44).toFixed(1) + '"/>' +
    '<path class="v-fine" d="M-' + (r * 0.66).toFixed(1) + ' 0 H' + (r * 0.66).toFixed(1) +
      ' M0 -' + (r * 0.66).toFixed(1) + ' V' + (r * 0.66).toFixed(1) + '"/>' +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="4"/>'
  );
}

/** Shinkansen N700S chi tiết cao — mũi Aero-Double-Wing, dải cửa sổ liền mạch, gầm thiết bị, pantograph chống ồn */
function buildShinkansenBody() {
  let mullions = '';
  for (let x = -530; x <= 96; x += 34) {
    if (x > -248 && x < -176) continue;
    mullions += '<line class="v-sub" x1="' + x + '" y1="-98" x2="' + x + '" y2="-74"/>';
  }
  return (
    // Tia đèn pha siêu tốc
    '<g class="v-fx v-headlight-beam">' +
      '<path class="v-beam-bright" d="M368 -48 L590 -84 M372 -42 L610 -42 M368 -36 L590 -6"/>' +
      '<path class="v-beam-soft" d="M372 -45 L510 -62 M372 -39 L510 -24"/>' +
    '</g>' +
    // Tia lửa điện pantograph
    '<g class="v-fx v-panto-spark">' +
      '<path class="v-flame-outer" d="M-92 -164 L-110 -184 M-92 -164 L-74 -186 M-92 -164 L-118 -158 M-92 -164 L-68 -154"/>' +
      '<circle class="v-accent-dot" cx="-92" cy="-164" r="4.5"/>' +
    '</g>' +
    // Khung giá chuyển hướng (bogie) & giảm chấn khí nén
    '<path class="v-solid v-sub" d="M-470 -26 H-314 V-10 H-470 Z M-164 -26 H-18 V-10 H-164 Z M74 -26 H220 V-10 H74 Z"/>' +
    '<path class="v-fine" d="M-445 -20 H-339 M-140 -20 H-42 M98 -20 H196"/>' +
    // Thân tàu khí động học N700S (đường mái vuốt dài + mũi vịt Aero-Double-Wing + váy gầm chắn tuyết)
    '<path class="v-solid v-stroke" d="' +
      'M-560 -20 V-128 H108 ' +
      'C158 -128 202 -118 252 -94 ' +
      'C294 -74 344 -60 374 -44 ' +
      'C386 -38 386 -26 368 -20 ' +
      'L344 -15 H232 L222 -24 H70 L60 -15 H-174 L-184 -24 H-308 L-318 -15 H-560 Z"/>' +
    // Đường gân nổi Aero-Double-Wing đặc trưng trên mũi N700S
    '<path class="v-sub" d="M168 -118 C222 -106 276 -84 334 -62 Q358 -52 372 -40"/>' +
    '<path class="v-fine" d="M266 -40 Q320 -36 370 -30"/>' +
    // Nắp khớp nối đầu mũi (nose coupler seam)
    '<path class="v-fine" d="M336 -56 Q346 -38 340 -18"/>' +
    // Đường sọc kép xanh/sáng đặc trưng Shinkansen N700S chạy dọc thân
    '<path class="v-accent-stroke" d="M-560 -66 H254 Q306 -64 352 -46"/>' +
    '<path class="v-sub" d="M-560 -58 H266 Q314 -56 358 -40"/>' +
    '<path class="v-fine" d="M-560 -48 H282"/>' +
    // Dải cửa sổ kính đen liền mạch (flush ribbon window) + khung chia ô
    '<rect class="v-glass v-sub" x="-558" y="-98" width="306" height="24" rx="4"/>' +
    '<rect class="v-glass v-sub" x="-176" y="-98" width="284" height="24" rx="4"/>' +
    mullions +
    // Cửa hành khách + đèn báo trạng thái cửa + khớp nối đàn hồi giữa 2 toa (articulated bellows)
    '<rect class="v-solid v-stroke" x="-236" y="-128" width="16" height="108"/>' +
    '<path class="v-fine" d="M-232 -124 V-24 M-228 -124 V-24 M-224 -124 V-24"/>' +
    '<rect class="v-sub" x="-214" y="-106" width="26" height="82" rx="3"/>' +
    '<rect class="v-glass v-fine" x="-208" y="-98" width="14" height="28" rx="2"/>' +
    '<rect class="v-sub" x="-268" y="-106" width="26" height="82" rx="3"/>' +
    '<rect class="v-glass v-fine" x="-262" y="-98" width="14" height="28" rx="2"/>' +
    // Buồng lái kính vát sắc sảo
    '<path class="v-glass v-stroke" d="M160 -116 C188 -114 216 -104 238 -92 L214 -80 L146 -94 Z"/>' +
    '<path class="v-fine" d="M192 -106 L180 -88"/>' +
    // Cụm đèn pha LED chữ nhật chìm + đèn hậu/định vị
    '<path class="v-solid v-accent-stroke" d="M312 -58 L350 -46 L342 -39 L304 -49 Z"/>' +
    '<path class="v-accent-stroke" d="M316 -52 L340 -44"/>' +
    '<circle class="v-warn-dot" cx="-192" cy="-112" r="2"/>' +
    // Thiết bị điều hòa gầm & cánh chắn tiếng ồn pantograph trên nóc
    '<path class="v-fine" d="M-40 -128 H40 V-134 H-40 Z M-460 -128 H-360 V-134 H-460 Z"/>' +
    '<path class="v-sub" d="M-150 -28 H-30 M-450 -28 H-320"/>' +
    // Tấm chắn khí động học (acoustic shield) + cần tiếp điện Pantograph
    '<path class="v-solid v-stroke" d="M-144 -128 L-132 -140 H-52 L-40 -128 Z"/>' +
    '<path class="v-stroke" d="M-104 -140 L-76 -153 L-96 -164 M-114 -164 H-70"/>' +
    '<circle class="v-accent-dot" cx="-92" cy="-164" r="2"/>'
  );
}

/** Đầu máy hơi nước FEF-3 / Hudson 4-6-4 siêu chi tiết kiểu bản vẽ kỹ thuật cổ điển */
function buildSteamBody() {
  // Đinh tán dọc đai nồi hơi & thùng toa than
  let tenderRivets = '';
  for (let x = -526; x <= -224; x += 28) {
    tenderRivets += '<circle class="v-dot" cx="' + x + '" cy="-126" r="1.1"/><circle class="v-dot" cx="' + x + '" cy="-44" r="1.1"/>';
  }
  return (
    // Tia đèn pha tròn cổ điển rọi xa
    '<g class="v-fx v-headlight-beam">' +
      '<path class="v-beam-bright" d="M318 -130 L560 -184 M320 -118 L580 -118 M318 -106 L560 -58"/>' +
      '<path class="v-beam-soft" d="M320 -124 L470 -152 M320 -112 L470 -86"/>' +
    '</g>' +
    // Sóng âm còi đồng trên nóc nồi hơi
    '<g class="v-fx v-horn-waves">' +
      '<path class="v-horn-arc" d="M54 -202 A16 16 0 0 1 54 -176"/>' +
      '<path class="v-horn-arc" d="M68 -212 A28 28 0 0 1 68 -166"/>' +
      '<path class="v-horn-arc" d="M82 -220 A38 38 0 0 1 82 -158"/>' +
    '</g>' +
    // ---- TOA CHỞ THAN & NƯỚC (Riveted Coal Tender) chi tiết cao
    '<path class="v-solid v-stroke" d="M-544 -34 V-134 H-398 L-382 -148 H-206 V-34 Z"/>' +
    // Nắp tiếp nước phía sau + khung viền + tấm chia vách tán đinh
    '<rect class="v-solid v-sub" x="-522" y="-142" width="32" height="8" rx="2"/>' +
    '<path class="v-sub" d="M-544 -120 H-206 M-544 -48 H-206 M-488 -120 V-48 M-432 -120 V-48 M-376 -134 V-48 M-320 -134 V-48 M-264 -134 V-48"/>' +
    tenderRivets +
    // Bảng tên/số hiệu giữa thân toa than
    '<rect class="v-fine" x="-424" y="-96" width="128" height="26" rx="2"/>' +
    '<path class="v-fine" d="M-412 -83 H-308"/>' +
    // Đống than nổi phía trên toa
    '<path class="v-stroke" d="M-380 -148 Q-344 -168 -302 -156 Q-254 -172 -214 -148"/>' +
    '<path class="v-fine" d="M-356 -152 Q-316 -160 -278 -150 M-262 -154 Q-236 -160 -220 -150"/>' +
    // Đèn hậu toa than + thang leo thép + khớp nối
    '<rect class="v-tail" x="-549" y="-128" width="5" height="9" rx="1"/>' +
    '<path class="v-sub" d="M-552 -134 V-34 M-552 -118 H-544 M-552 -100 H-544 M-552 -82 H-544 M-552 -64 H-544"/>' +
    // 2 giá chuyển hướng kiểu Arch-bar có hộp dầu & lò xo giảm chấn
    '<path class="v-solid v-sub" d="M-516 -34 H-388 V-20 L-402 -12 H-502 L-516 -20 Z M-358 -34 H-230 V-20 L-244 -12 H-344 L-358 -20 Z"/>' +
    '<path class="v-fine" d="M-460 -30 V-14 M-444 -30 V-14 M-302 -30 V-14 M-286 -30 V-14"/>' +
    // Khớp nối + dây ống phanh hơi giữa đầu máy & toa than
    '<path class="v-stroke" d="M-206 -44 H-184 M-206 -134 H-184"/>' +
    '<path class="v-fine" d="M-206 -38 Q-195 -28 -184 -38"/>' +
    // ---- CABIN LÁI TÀU + BUỒNG ĐỐT (Firebox) có ánh lửa hắt nhẹ bên dưới
    '<path class="v-solid v-stroke" d="M-186 -36 V-172 Q-186 -188 -164 -188 H-80 Q-68 -188 -68 -172 V-36 Z"/>' +
    // Mái cabin cong có gờ thoát nước & cửa thông gió nóc
    '<path class="v-stroke" d="M-200 -176 Q-128 -196 -58 -176"/>' +
    '<path class="v-solid v-sub" d="M-150 -192 H-104 L-100 -186 H-154 Z"/>' +
    // Cửa sổ vòm đôi có khung chia ô + tấm che mưa + tay vịn leo cabin
    '<path class="v-glass v-sub" d="M-168 -122 V-160 A13 13 0 0 1 -142 -160 V-122 Z"/>' +
    '<path class="v-glass v-sub" d="M-128 -122 V-160 A13 13 0 0 1 -102 -160 V-122 Z"/>' +
    '<path class="v-glass v-sub" d="M-92 -126 V-162 H-76 V-126 Z"/>' +
    '<path class="v-fine" d="M-168 -142 H-142 M-128 -142 H-102"/>' +
    '<path class="v-sub" d="M-182 -118 V-46 M-72 -118 V-46"/>' +
    // Biển số đầu máy viền vàng + ánh lửa lò đốt hắt nhẹ dưới gầm cabin
    '<rect class="v-warn-stroke" x="-160" y="-108" width="58" height="22" rx="2"/>' +
    '<path class="v-fine" d="M-150 -97 H-112"/>' +
    '<path class="v-warn-stroke" d="M-142 -42 H-88 M-136 -37 H-94" style="opacity:.65"/>' +
    // ---- NỒI HƠI THUÔN CÔN (Conical Tapered Boiler) + BUỒNG KHÓI + ỐNG DẪN HƠI PHỨC TẠP
    '<path class="v-solid v-stroke" d="M-68 -66 V-162 L64 -158 L274 -152 Q292 -152 296 -138 V-78 Q292 -66 274 -66 Z"/>' +
    // Cửa buồng khói lồi có khóa tâm + bộ hâm nước cấp (Feedwater Heater) phía trên mũi
    '<path class="v-stroke" d="M296 -140 Q310 -110 296 -78"/>' +
    '<circle class="v-sub" cx="303" cy="-109" r="5"/>' +
    '<path class="v-solid v-stroke" d="M250 -154 H284 Q292 -154 292 -146 V-138 H250 Z"/>' +
    // Các đai nồi hơi (boiler bands) + đường gân vỏ bọc thép
    '<path class="v-sub" d="M-24 -160 V-66 M26 -159 V-66 M78 -157 V-66 M132 -156 V-66 M186 -154 V-66 M240 -152 V-66 M270 -152 V-66"/>' +
    // Tay vịn dọc thân nồi hơi có trụ đỡ (handrail + stanchions)
    '<path class="v-sub" d="M-68 -134 H288"/>' +
    '<path class="v-fine" d="M-40 -134 V-128 M12 -134 V-128 M64 -134 V-128 M116 -134 V-128 M168 -134 V-128 M220 -134 V-128 M268 -134 V-128"/>' +
    // Ống dẫn cát từ vòm cát uốn cong xuống bánh xe + ống dẫn hơi chính ra xi-lanh
    '<path class="v-fine" d="M96 -156 Q88 -114 78 -72 M106 -156 Q120 -114 132 -72"/>' +
    '<path class="v-sub" d="M226 -152 Q226 -110 218 -72 M234 -152 Q234 -110 226 -72"/>' +
    // Hành lang hông giật cấp (stepped running board) + bình khí nén + bơm hơi Westinghouse + ống làm mát có gân
    '<path class="v-stroke" d="M-72 -84 H156 L172 -76 H292 L298 -58 H-72"/>' +
    '<rect class="v-solid v-sub" x="-52" y="-82" width="42" height="20" rx="4"/>' +
    '<path class="v-fine" d="M-46 -76 H-16 M-46 -70 H-16"/>' +
    '<rect class="v-solid v-sub" x="2" y="-80" width="76" height="16" rx="7"/>' +
    '<path class="v-fine" d="M18 -80 V-64 M40 -80 V-64 M62 -80 V-64"/>' +
    '<rect class="v-solid v-sub" x="88" y="-80" width="56" height="16" rx="7"/>' +
    // Bơm hơi nén đôi gắn bên hông buồng khói
    '<rect class="v-solid v-sub" x="158" y="-120" width="18" height="36" rx="3"/>' +
    '<path class="v-fine" d="M161 -112 H173 M161 -104 H173 M161 -96 H173"/>' +
    // Vòm hơi (steam dome), van an toàn kép, còi đồng, vòm cát (sand dome), chuông đồng treo giá
    '<path class="v-solid v-stroke" d="M-24 -160 V-182 A24 19 0 0 1 24 -182 V-159"/>' +
    '<path class="v-fine" d="M-20 -174 H20"/>' +
    '<path class="v-warn-stroke" d="M40 -158 V-184 M35 -184 H45 M50 -158 V-176 M56 -158 V-174"/>' +
    '<path class="v-solid v-stroke" d="M76 -157 V-178 A21 16 0 0 1 118 -178 V-156"/>' +
    '<path class="v-fine" d="M80 -170 H114"/>' +
    // Chuông đồng cổ điển + đèn định vị trên mũi
    '<path class="v-sub" d="M150 -155 V-178 H168 V-155"/>' +
    '<path class="v-warn-stroke" d="M152 -161 Q159 -178 166 -161 Z"/>' +
    // Ống khói loe có vành vương miện kép
    '<path class="v-solid v-stroke" d="M214 -154 L204 -206 H244 L234 -153 Z"/>' +
    '<path class="v-stroke" d="M198 -206 H250 M202 -200 H246"/>' +
    // Đèn pha tròn lớn có mái che + đèn phân loại (classification lamp) màu vàng
    '<rect class="v-solid v-accent-stroke" x="292" y="-132" width="24" height="26" rx="4"/>' +
    '<path class="v-stroke" d="M290 -132 H322"/>' +
    '<circle class="v-accent-dot" cx="309" cy="-119" r="4"/>' +
    '<circle class="v-warn-dot" cx="288" cy="-152" r="2.6"/>' +
    // ---- KHUNG GẦM, LÒ XO NHÍP, XI-LANH HƠI KÉP & CẢN BÒ (Cowcatcher)
    '<path class="v-solid v-stroke" d="M-192 -38 H296 V-58 H-192 Z"/>' +
    // Nhíp lá (leaf springs) phía trên 3 bánh chủ động
    '<path class="v-sub" d="M-64 -64 Q-38 -74 -12 -64 M20 -64 Q46 -74 72 -64 M104 -64 Q130 -74 156 -64"/>' +
    // Khối xi-lanh hơi nước lớn + buồng van trượt phía trên + van xả hơi đáy xi-lanh
    '<rect class="v-solid v-stroke" x="192" y="-76" width="62" height="42" rx="4"/>' +
    '<rect class="v-solid v-sub" x="198" y="-82" width="50" height="14" rx="4"/>' +
    '<path class="v-fine" d="M202 -62 H244 M202 -50 H244 M202 -38 H244"/>' +
    // Ray trượt con trượt kép (alligator crosshead guide bars)
    '<path class="v-sub" d="M126 -62 H194 M126 -44 H194 M126 -62 V-44"/>' +
    // Bậc thang mũi + cản bò nan dày + móc nối đầu tàu
    '<path class="v-sub" d="M276 -58 V-74 H296"/>' +
    '<path class="v-solid v-stroke" d="M296 -58 L344 -8 H268 V-38 Z"/>' +
    '<path class="v-sub" d="M278 -8 L296 -48 M290 -8 L306 -42 M302 -8 L316 -34 M314 -8 L324 -26 M326 -8 L334 -18"/>' +
    '<path class="v-stroke" d="M318 -38 H338 L342 -32 H324"/>'
  );
}

/**
 * @param {HTMLElement} el
 * @param {object} scene
 * @param {{ fps?: number }} [opts]
 */
export function createTrainScene(el, scene, opts) {
  opts = opts || {};
  const fps = opts.fps || 45;
  const isSteam = scene.train === 'steam';
  const isStorm = !!scene.storm;

  el.classList.add('vss', 'vss--train');
  if (isStorm) el.classList.add('vss--storm');

  const svg = svgEl('svg', {
    class: 'vss__svg',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  // Lớp 0: Trăng sao
  const skyLayer = svgEl('g', { class: 'vss__sky' });
  const moonEl = !isStorm
    ? svgEl('path', { class: 'v-moon', d: 'M8 -14 A14 14 0 1 0 14 8 A11 11 0 1 1 8 -14 Z' })
    : null;
  if (moonEl) skyLayer.appendChild(moonEl);
  const stars = [];
  if (!isStorm) {
    const seeds = [[-0.42, 0.13], [-0.26, 0.21], [-0.1, 0.1], [0.06, 0.17], [0.22, 0.11], [0.38, 0.22], [-0.34, 0.28], [0.16, 0.26]];
    for (let i = 0; i < seeds.length; i++) {
      const s = svgEl('circle', { class: 'v-star', cx: 0, cy: 0, r: i % 2 ? 1.0 : 1.5 });
      skyLayer.appendChild(s);
      stars.push({ el: s, fx: seeds[i][0], fy: seeds[i][1] });
    }
  }
  svg.appendChild(skyLayer);

  // Sấm chớp (nếu là cảnh bão)
  const boltMain = isStorm ? svgEl('path', { class: 'v-bolt-main', opacity: 0 }) : null;
  const boltBranch = isStorm ? svgEl('path', { class: 'v-bolt-branch', opacity: 0 }) : null;
  if (isStorm) {
    const lg = svgEl('g', { class: 'vss__lightning' });
    lg.appendChild(boltBranch);
    lg.appendChild(boltMain);
    svg.appendChild(lg);
  }

  // Mây nhiều tầng
  const cloudsLayer = svgEl('g', { class: 'vss__clouds' });
  const clouds = [];
  const cloudCount = isStorm ? 8 : 6;
  for (let i = 0; i < cloudCount; i++) {
    const g = svgEl('g', null, CLOUD_SHAPES[i % CLOUD_SHAPES.length]);
    cloudsLayer.appendChild(g);
    clouds.push({
      el: g,
      x: -600 + i * (1200 / cloudCount),
      y: -260,
      band: i % 4,
      scale: (isStorm ? 0.95 : 0.78) + (i % 3) * 0.2,
      speed: (isStorm ? 58 : 26) * (0.75 + (i % 3) * 0.2),
    });
  }
  svg.appendChild(cloudsLayer);

  // Hậu cảnh núi hùng vĩ: Núi Phú Sĩ & chùa 5 tầng (Shinkansen) HOẶC Dãy Alps tuyết phủ hùng vĩ (Tàu hơi nước)
  const mtnLayer = svgEl('g', { class: 'vss__mountains' });
  const mtnPeriod = 900;
  let fujiGroup = null;
  let alpsSnow = null;
  if (scene.fuji) {
    fujiGroup = svgEl('g', { class: 'v-fuji' },
      // Sườn núi Phú Sĩ cong lõm mềm mại kinh điển
      '<path class="v-mtn-near" d="M-420 -12 C-240 -26 -130 -96 -46 -222 Q0 -230 46 -222 C130 -96 240 -26 420 -12 Z"/>' +
      // Chỏm tuyết phủ đặc màu trắng (solid) với các rãnh sườn núi khắc mảnh
      '<path class="v-fuji-snow" d="M-84 -168 C-68 -188 -56 -206 -46 -222 Q0 -230 46 -222 C56 -206 68 -188 84 -168 L58 -178 L42 -156 L18 -174 L0 -150 L-22 -174 L-44 -158 L-62 -178 Z"/>' +
      '<path class="v-fuji-ridge" d="M-28 -216 Q-20 -192 -34 -168 M22 -218 Q18 -190 36 -166 M0 -224 V-162"/>' +
      // Dải sương mù ngang lưng chừng núi
      '<path class="v-cloud-line" d="M-280 -64 H-120 M100 -82 H290 M-160 -42 H80"/>' +
      // Bóng chùa 5 tầng Nhật Bản (Chureito Pagoda) trên đồi xa bên trái núi
      '<g transform="translate(-265,-34) scale(0.75)">' +
        '<path class="v-pole" d="M0 -116 V-104 M-10 -104 H10 L14 -96 H-14 Z M-12 -96 V-84 H12 V-96 M-16 -84 H16 L20 -76 H-20 Z M-14 -76 V-64 H14 V-76 M-20 -64 H20 L24 -56 H-24 Z M-16 -56 V-44 H16 V-56 M-24 -44 H24 L28 -36 H-28 Z M-18 -36 V-22 H18 V-36 M-28 -22 H28 L32 -14 H-32 Z M-20 -14 V4 H20 V-14"/>' +
      '</g>'
    );
    mtnLayer.appendChild(fujiGroup);
  }
  const mtnFar = svgEl('path', {
    class: 'v-mtn-far',
    d: buildMountainPath(scene.mountainKind || 'alpine', mtnPeriod, isSteam ? -110 : -44, isSteam ? 175 : (scene.mountainAmp || 125)),
  });
  const mtnNear = svgEl('path', {
    class: 'v-mtn-near',
    d: buildMountainPath(isSteam ? 'alpine' : (scene.mountainKind || 'hills'), mtnPeriod, isSteam ? -52 : -16, isSteam ? 118 : (scene.mountainAmp || 125) * 0.45),
  });
  mtnLayer.appendChild(mtnFar);
  if (!scene.fuji) mtnLayer.appendChild(mtnNear);
  // Đỉnh tuyết & đường sống núi sắc nét cho dãy Alps phía sau tàu hơi nước
  if (isSteam) {
    let dAlps = '';
    for (let c = 0; c < 2; c++) {
      const ox = c * mtnPeriod;
      dAlps +=
        'M' + (ox + 150) + ' -220 L' + (ox + 188) + ' -278 L' + (ox + 226) + ' -216 ' +
        'M' + (ox + 170) + ' -250 L' + (ox + 188) + ' -240 L' + (ox + 206) + ' -248 ' +
        'M' + (ox + 560) + ' -212 L' + (ox + 615) + ' -286 L' + (ox + 668) + ' -208 ' +
        'M' + (ox + 592) + ' -254 L' + (ox + 615) + ' -242 L' + (ox + 638) + ' -252 ';
    }
    alpsSnow = svgEl('path', { class: 'v-snow-cap', d: dAlps, style: 'opacity:.52' });
    mtnLayer.appendChild(alpsSnow);
  }
  svg.appendChild(mtnLayer);

  // Cây cối hữu cơ phía sau cầu cạn (với tàu hơi nước: rừng thông cao mọc trên triền đồi sau tàu để lộ rõ tán đẹp)
  const propsLayer = svgEl('g', { class: 'vss__props' });
  const propList = scene.props || ['pine', 'oak', 'pineSmall', 'cypress'];
  const propCount = isSteam ? 16 : 13;
  const propSpan = 1820;
  const props = [];
  for (let i = 0; i < propCount; i++) {
    const kind = propList[i % propList.length];
    const outer = svgEl('g', null, PROP_SHAPES[kind] || PROP_SHAPES.pine);
    const swayEl = outer.querySelector('.v-prop-sway');
    propsLayer.appendChild(outer);
    const baseY = isSteam ? (-28 - (i % 3) * 26) : 18;
    const sc = isSteam ? (1.08 + ((i * 29) % 48) / 100) : (0.74 + ((i * 29) % 40) / 100);
    props.push({
      el: outer,
      swayEl,
      x: -propSpan / 2 + i * (propSpan / propCount) + ((i * 43) % 50) - 25,
      y: baseY,
      scale: sc,
      phase: i * 1.4,
      depth: isSteam ? (0.48 + (i % 3) * 0.14) : (0.62 + (i % 3) * 0.1),
    });
  }
  svg.appendChild(propsLayer);

  // Cột điện báo gỗ cổ điển + dây điện báo võng + cột tín hiệu đường sắt (semaphore) cho tàu hơi nước
  const telegraphPeriod = 460;
  const telegraphGroup = isSteam ? svgEl('g', { class: 'vss__telegraph' }) : null;
  if (telegraphGroup) {
    let dTel = '';
    let dWire = '';
    let dSig = '';
    for (let x = -920; x <= 1380; x += telegraphPeriod) {
      // Cột điện báo gỗ 2 xà ngang cổ điển
      dTel += 'M' + x + ' 10 V-224 M' + (x - 18) + ' -214 H' + (x + 18) + ' M' + (x - 14) + ' -198 H' + (x + 14) + ' ' +
        'M' + (x - 14) + ' -214 V-219 M' + (x + 14) + ' -214 V-219 M' + (x - 10) + ' -198 V-203 M' + (x + 10) + ' -198 V-203 ';
      const nx = x + telegraphPeriod;
      const mx = x + telegraphPeriod * 0.5;
      dWire += 'M' + x + ' -214 Q' + mx + ' -190 ' + nx + ' -214 M' + x + ' -198 Q' + mx + ' -176 ' + nx + ' -198 ';
      // Xen kẽ cột tín hiệu đường sắt cổ điển (semaphore signal) ở giữa nhịp
      const sx = x + 230;
      dTel += 'M' + sx + ' 10 V-236 M' + (sx - 5) + ' 10 V-210 M' + (sx - 5) + ' -190 H' + sx + ' M' + (sx - 5) + ' -166 H' + sx + ' ';
      dSig += 'M' + sx + ' -228 L' + (sx + 28) + ' -236 L' + (sx + 26) + ' -226 L' + sx + ' -220 Z ';
    }
    telegraphGroup.appendChild(svgEl('path', { class: 'v-pole', d: dTel }));
    telegraphGroup.appendChild(svgEl('path', { class: 'v-catenary', d: dWire }));
    telegraphGroup.appendChild(svgEl('path', { class: 'v-sign-warn', d: dSig }));
    svg.appendChild(telegraphGroup);
  }

  // Giàn cột điện thép mắt cáo (lattice truss masts) & dây điện cao thế võng (catenary) cho Shinkansen
  const mastPeriod = 360;
  const mastGroup = !isSteam ? svgEl('g', { class: 'vss__masts' }) : null;
  if (mastGroup) {
    let dMast = '';
    let dCat = '';
    for (let x = -720; x <= 1080; x += mastPeriod) {
      // Cột thép mắt cáo giằng chéo X
      dMast += 'M' + (x - 5) + ' 4 V-214 H' + (x + 5) + ' V4 ' +
        'M' + (x - 5) + ' -200 L' + (x + 5) + ' -174 M' + (x + 5) + ' -200 L' + (x - 5) + ' -174 ' +
        'M' + (x - 5) + ' -160 L' + (x + 5) + ' -134 M' + (x + 5) + ' -160 L' + (x - 5) + ' -134 ' +
        'M' + (x - 5) + ' -120 L' + (x + 5) + ' -94 M' + (x + 5) + ' -120 L' + (x - 5) + ' -94 ' +
        // Tay đỡ sứ cách điện
        'M' + (x + 5) + ' -198 H' + (x + 38) + ' M' + (x + 5) + ' -166 H' + (x + 32) + ' M' + (x + 5) + ' -198 L' + (x + 32) + ' -166 ';
      // Dây treo võng (messenger wire) + các dây giằng đứng (droppers) nối xuống dây tiếp xúc (y = -165)
      const nx = x + mastPeriod;
      const mx = x + mastPeriod * 0.5;
      dCat += 'M' + x + ' -196 Q' + mx + ' -172 ' + nx + ' -196 ';
      for (let d = 1; d < 6; d++) {
        const t = d / 6;
        const dx = x + t * mastPeriod;
        const dy = (1 - t) * (1 - t) * (-196) + 2 * (1 - t) * t * (-172) + t * t * (-196);
        dCat += 'M' + dx.toFixed(1) + ' ' + dy.toFixed(1) + ' V-165 ';
      }
    }
    mastGroup.appendChild(svgEl('path', { class: 'v-pole', d: dMast }));
    mastGroup.appendChild(svgEl('path', { class: 'v-catenary', d: dCat }));
    svg.appendChild(mastGroup);
  }
  const wireLine = !isSteam ? svgEl('line', { class: 'v-catenary', x1: -900, y1: -165, x2: 900, y2: -165 }) : null;
  if (wireLine) svg.appendChild(wireLine);

  // Cầu vòm đá / cầu cạn bê tông + đường ray chi tiết
  const trackLayer = svgEl('g', { class: 'vss__track' });
  const deckFill = svgEl('path', { class: 'v-road-fill' });
  const railTop = svgEl('line', { class: 'v-road-line', x1: -900, y1: 0, x2: 900, y2: 0 });
  const railSub = svgEl('line', { class: 'v-road-sub', x1: -900, y1: 11, x2: 900, y2: 11 });
  const sleepers = svgEl('path', { class: 'v-road-tex' });
  const arches = svgEl('path', { class: 'v-viaduct' });
  trackLayer.appendChild(deckFill);
  trackLayer.appendChild(arches);
  trackLayer.appendChild(railTop);
  trackLayer.appendChild(railSub);
  trackLayer.appendChild(sleepers);
  svg.appendChild(trackLayer);

  // Hạt khói hơi nước cuồn cuộn
  const puffLayer = svgEl('g', { class: 'vss__particles' });
  const puffs = [];
  for (let i = 0; i < PUFF_COUNT; i++) {
    const c = svgEl('circle', { class: 'v-puff v-puff--diesel', cx: 0, cy: 0, r: 6, opacity: 0 });
    puffLayer.appendChild(c);
    puffs.push({ el: c, life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, r0: 6, r1: 36 });
  }
  svg.appendChild(puffLayer);

  // Chiếc tàu chính
  const trainGroup = svgEl('g', { class: 'vss__train' });
  const bodyEl = svgEl('g', { class: 'vss__body' }, isSteam ? buildSteamBody() : buildShinkansenBody());
  trainGroup.appendChild(bodyEl);

  const wheelSpecs = isSteam
    ? [
        { x: -484, r: 21, drive: false },
        { x: -418, r: 21, drive: false },
        { x: -326, r: 21, drive: false },
        { x: -260, r: 21, drive: false },
        { x: -136, r: 24, drive: false },
        { x: -38, r: 37, drive: true },
        { x: 46, r: 37, drive: true },
        { x: 130, r: 37, drive: true },
        { x: 222, r: 20, drive: false },
        { x: 268, r: 20, drive: false },
      ]
    : [
        { x: -434, r: 16 }, { x: -350, r: 16 },
        { x: -132, r: 16 }, { x: -50, r: 16 },
        { x: 106, r: 16 }, { x: 188, r: 16 },
      ];

  const wheels = wheelSpecs.map((ws) => {
    const holder = svgEl('g', { transform: 'translate(' + ws.x + ',' + (-ws.r) + ')' });
    const spin = svgEl('g', null, isSteam ? steamWheelSvg(ws.r, ws.drive ? 14 : 8, ws.drive) : bulletWheelSvg(ws.r));
    holder.appendChild(spin);
    trainGroup.appendChild(holder);
    return { spec: ws, spin, angle: 0 };
  });

  // Hệ cơ cấu thanh truyền Walschaerts cho đầu máy hơi nước (siderod + main rod + con trượt crosshead + thanh van)
  let sideRod = null;
  let mainRod = null;
  let crosshead = null;
  let valveRod = null;
  if (isSteam) {
    sideRod = svgEl('line', { class: 'v-rod' });
    mainRod = svgEl('line', { class: 'v-rod' });
    valveRod = svgEl('line', { class: 'v-sub' });
    crosshead = svgEl('rect', { class: 'v-solid v-accent-stroke', x: 0, y: -57, width: 16, height: 12, rx: 2 });
    trainGroup.appendChild(valveRod);
    trainGroup.appendChild(sideRod);
    trainGroup.appendChild(mainRod);
    trainGroup.appendChild(crosshead);
  }
  svg.appendChild(trainGroup);

  // Vệt gió tốc độ
  const windLayer = svgEl('g', { class: 'vss__wind' });
  const winds = [];
  for (let i = 0; i < WIND_COUNT; i++) {
    const len = 58 + (i % 4) * 44;
    const line = svgEl('line', { class: 'v-wind', x1: 0, y1: 0, x2: len, y2: 0 });
    windLayer.appendChild(line);
    winds.push({
      el: line,
      x: -560 + (i * 103) % 1120,
      y: -300 + (i * 41) % 280,
      len,
      speed: (scene.windSpeed || 1250) * (0.7 + (i % 4) * 0.2),
      alpha: 0.2 + (i % 3) * 0.14,
    });
  }
  svg.appendChild(windLayer);

  const rains = [];
  if (isStorm) {
    const rl = svgEl('g', { class: 'vss__rain' });
    for (let i = 0; i < RAIN_COUNT; i++) {
      const len = 36 + (i % 3) * 18;
      const line = svgEl('line', {
        class: i % 4 === 0 ? 'v-rain v-rain--heavy' : 'v-rain',
        x1: 0, y1: 0, x2: -len * 0.52, y2: len,
      });
      rl.appendChild(line);
      rains.push({ el: line, x: -600 + ((i * 73) % 1200), y: -360 + ((i * 41) % 440), speed: 820 + (i % 4) * 150 });
    }
    svg.appendChild(rl);
  }

  el.appendChild(svg);

  // ---------------------------------------------------------------- Kích thước responsive (hạ đường ray sát đáy 87%)
  let viewW = 920;
  let viewH = 420;
  let topY = -365;

  function onResize(w, h) {
    if (!w || !h) return;
    const aspect = w / h;
    let vw = aspect < 1 ? 680 : 940;
    let vh = vw / aspect;
    if (vh < 330) {
      vh = 330;
      vw = vh * aspect;
    }
    viewW = vw;
    viewH = vh;
    topY = -vh * 0.87;

    if (moonEl) moonEl.setAttribute('transform', 'translate(' + (-vw * 0.36).toFixed(1) + ',' + (topY + 42).toFixed(1) + ')');
    for (let i = 0; i < stars.length; i++) {
      stars[i].el.setAttribute('cx', (stars[i].fx * vw).toFixed(1));
      stars[i].el.setAttribute('cy', (topY + stars[i].fy * vh * 0.55).toFixed(1));
    }
    if (fujiGroup) fujiGroup.setAttribute('transform', 'translate(' + (vw * 0.14).toFixed(1) + ',0)');
    const skySpan = Math.max(85, vh * 0.36);
    for (let i = 0; i < clouds.length; i++) {
      clouds[i].y = topY + 52 + (clouds[i].band / 3.2) * skySpan;
    }
    const halfW = vw * 0.65;
    deckFill.setAttribute('d', 'M' + (-halfW) + ' 0 H' + halfW + ' V' + (topY + vh + 80) + ' H' + (-halfW) + ' Z');
    svg.setAttribute('viewBox', (-vw / 2).toFixed(1) + ' ' + topY.toFixed(1) + ' ' + vw.toFixed(1) + ' ' + vh.toFixed(1));
    if (!running) render();
  }

  const stopResize = observeSize(el, onResize);

  // ---------------------------------------------------------------- Mô phỏng
  let time = 0;
  let worldX = 0;
  let speed = scene.baseSpeed || 1200;
  let boostT = 0;
  let flashT = 0;
  let sparkT = 0;
  let lightningT = 0;
  let nextBoltIn = isStorm ? 1.2 : 999;
  let puffAcc = 0;
  let puffIdx = 0;
  let driveAngle = 0;

  function spawnPuff(x, y, vx, vy, r0, r1, maxLife) {
    const p = puffs[puffIdx];
    puffIdx = (puffIdx + 1) % PUFF_COUNT;
    p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.r0 = r0; p.r1 = r1; p.life = maxLife; p.maxLife = maxLife;
  }

  function triggerLightning() {
    if (!isStorm) return;
    const b = makeBolt((Math.random() - 0.5) * viewW * 0.7, topY + 24, -18);
    boltMain.setAttribute('d', b.main);
    boltBranch.setAttribute('d', b.branch);
    lightningT = 0.34;
    nextBoltIn = 1.6 + Math.random() * 2.4;
  }

  function interact() {
    boostT = 1.9;
    flashT = 1.5;
    if (isStorm) triggerLightning();
    if (isSteam) {
      for (let i = 0; i < 7; i++) {
        spawnPuff(224, -206 - i * 8, -145 - i * 30, -112 - i * 18, 9, 40, 1.35);
      }
      for (let i = 0; i < 4; i++) {
        spawnPuff(44, -180 - i * 6, -95 - i * 22, -138 - i * 20, 5, 24, 0.9);
      }
    } else {
      sparkT = 0.7;
    }
    if (!running) render();
  }

  function step(dt) {
    time += dt;
    if (boostT > 0) boostT = Math.max(0, boostT - dt);
    if (flashT > 0) flashT = Math.max(0, flashT - dt);
    if (sparkT > 0) sparkT = Math.max(0, sparkT - dt);
    if (isStorm) {
      if (lightningT > 0) lightningT = Math.max(0, lightningT - dt);
      nextBoltIn -= dt;
      if (nextBoltIn <= 0) triggerLightning();
    } else if (!isSteam && Math.random() < dt * 0.6) {
      sparkT = 0.18;
    }

    const targetSpeed = (scene.baseSpeed || 1200) * (boostT > 0 ? 1.45 : 1);
    speed += (targetSpeed - speed) * Math.min(1, dt * 4.5);
    worldX += speed * dt;

    for (let i = 0; i < wheels.length; i++) {
      const wo = wheels[i];
      const dAng = (speed * dt / wo.spec.r) * (180 / Math.PI);
      wo.angle = (wo.angle + dAng) % 360;
      if (isSteam && wo.spec.drive && i === 5) driveAngle = (wo.angle * Math.PI) / 180;
    }

    const cloudWrap = Math.max(viewW * 0.74, 640);
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x -= (c.speed + speed * 0.025) * dt;
      if (c.x < -cloudWrap) c.x = cloudWrap + 60;
    }
    const propHalf = Math.max(viewW * 0.7, 780);
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      p.x -= speed * p.depth * dt;
      if (p.x < -propHalf) p.x += propHalf * 2 + (i * 29) % 70;
    }
    const windHalf = Math.max(viewW * 0.65, 640);
    for (let i = 0; i < winds.length; i++) {
      const w = winds[i];
      w.x -= (w.speed + speed * 0.72) * (boostT > 0 ? 1.6 : 1) * dt;
      if (w.x + w.len < -windHalf) {
        w.x = windHalf + Math.random() * 140;
        w.y = topY + 24 + Math.random() * (viewH * 0.74);
      }
    }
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

    if (isSteam) {
      puffAcc += dt * (boostT > 0 ? 16 : 11);
      while (puffAcc >= 1) {
        puffAcc -= 1;
        spawnPuff(224, -210, -speed * 0.44 - Math.random() * 45, -76 - Math.random() * 36, 8, 38, 1.3);
        // Xả hơi trắng nhẹ từ van đáy xi-lanh hơi phía trước
        if (Math.random() < 0.35) {
          spawnPuff(218, -32, -speed * 0.52 - Math.random() * 40, -10 - Math.random() * 18, 4, 18, 0.55);
        }
      }
    }
    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.97;
    }
  }

  function render() {
    el.classList.toggle('is-boost', boostT > 0);
    el.classList.toggle('is-flash', flashT > 0);
    el.classList.toggle('is-spark', sparkT > 0);
    if (isStorm) {
      const lit = lightningT > 0 && (lightningT > 0.22 || (lightningT < 0.14 && lightningT > 0.04));
      el.classList.toggle('is-lightning', lit);
      boltMain.setAttribute('opacity', lit ? '1' : '0');
      boltBranch.setAttribute('opacity', lit ? '0.68' : '0');
    }

    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.el.setAttribute('transform', 'translate(' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ') scale(' + c.scale.toFixed(2) + ')');
    }
    const farOff = -((worldX * 0.045) % mtnPeriod) - mtnPeriod * 0.5;
    mtnFar.setAttribute('transform', 'translate(' + farOff.toFixed(1) + ',0)');
    if (alpsSnow) alpsSnow.setAttribute('transform', 'translate(' + farOff.toFixed(1) + ',0)');
    if (!scene.fuji) {
      const nearOff = -((worldX * 0.11) % mtnPeriod) - mtnPeriod * 0.5;
      mtnNear.setAttribute('transform', 'translate(' + nearOff.toFixed(1) + ',0)');
    }

    const swayBase = isStorm ? -16 : -8;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      p.el.setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + p.y + ') scale(' + p.scale.toFixed(2) + ')');
      if (p.swayEl) {
        const sw = swayBase + Math.sin(time * 4 + p.phase) * 4;
        p.swayEl.setAttribute('transform', 'skewX(' + sw.toFixed(1) + ')');
      }
    }

    if (mastGroup) {
      const mOff = -(worldX % mastPeriod);
      mastGroup.setAttribute('transform', 'translate(' + mOff.toFixed(1) + ',0)');
    }
    if (telegraphGroup) {
      const tOff = -((worldX * 0.85) % telegraphPeriod);
      telegraphGroup.setAttribute('transform', 'translate(' + tOff.toFixed(1) + ',0)');
    }

    const halfW = viewW * 0.65;
    const slPeriod = 34;
    const slOff = -(worldX % slPeriod);
    let dSl = '';
    for (let x = -halfW - slPeriod + slOff; x < halfW + slPeriod; x += slPeriod) {
      dSl += 'M' + x.toFixed(1) + ' 2 V10 ';
    }
    sleepers.setAttribute('d', dSl);

    const archPeriod = isSteam ? 200 : 280;
    const archOff = -(worldX % archPeriod);
    let dArch = '';
    for (let x = -halfW - archPeriod + archOff; x < halfW + archPeriod; x += archPeriod) {
      if (isSteam) {
        dArch += 'M' + x.toFixed(1) + ' 80 V24 A76 42 0 0 1 ' + (x + 152).toFixed(1) + ' 24 V80 ' +
          'M' + (x + 76).toFixed(1) + ' 11 V22 ';
      } else {
        dArch += 'M' + x.toFixed(1) + ' 11 V80 M' + (x + 28).toFixed(1) + ' 11 V80 M' + (x - 8).toFixed(1) + ' 18 H' + (x + 36).toFixed(1) + ' ';
      }
    }
    arches.setAttribute('d', dArch);

    const bob = Math.sin(time * (isSteam ? 14 : 20)) * (isSteam ? 1.8 : 0.8);
    const surge = boostT > 0 ? 18 : 0;
    trainGroup.setAttribute('transform', 'translate(' + surge.toFixed(1) + ',' + bob.toFixed(1) + ')');

    for (let i = 0; i < wheels.length; i++) {
      wheels[i].spin.setAttribute('transform', 'rotate(' + wheels[i].angle.toFixed(1) + ')');
    }

    // Cập nhật cơ cấu thanh truyền Walschaerts (thanh nối 3 bánh + thanh biên + con trượt + thanh van)
    if (isSteam) {
      const crankR = 18;
      const dx = Math.cos(driveAngle) * crankR;
      const dy = Math.sin(driveAngle) * crankR;
      const cy = -37 + dy;
      const chX = 160 + dx * 0.72;
      sideRod.setAttribute('x1', (-38 + dx).toFixed(1));
      sideRod.setAttribute('y1', cy.toFixed(1));
      sideRod.setAttribute('x2', (130 + dx).toFixed(1));
      sideRod.setAttribute('y2', cy.toFixed(1));
      mainRod.setAttribute('x1', (46 + dx).toFixed(1));
      mainRod.setAttribute('y1', cy.toFixed(1));
      mainRod.setAttribute('x2', (chX + 8).toFixed(1));
      mainRod.setAttribute('y2', '-51');
      crosshead.setAttribute('x', chX.toFixed(1));
      valveRod.setAttribute('x1', (130 + dx * 0.5).toFixed(1));
      valveRod.setAttribute('y1', (-37 + dy * 0.5).toFixed(1));
      valveRod.setAttribute('x2', (196 + dx * 0.35).toFixed(1));
      valveRod.setAttribute('y2', '-64');
    }

    for (let i = 0; i < puffs.length; i++) {
      const p = puffs[i];
      if (p.life <= 0) {
        if (p.el.getAttribute('opacity') !== '0') p.el.setAttribute('opacity', '0');
        continue;
      }
      const prog = 1 - p.life / p.maxLife;
      p.el.setAttribute('cx', p.x.toFixed(1));
      p.el.setAttribute('cy', p.y.toFixed(1));
      p.el.setAttribute('r', (p.r0 + (p.r1 - p.r0) * prog).toFixed(1));
      p.el.setAttribute('opacity', ((1 - prog) * 0.56).toFixed(2));
    }

    for (let i = 0; i < winds.length; i++) {
      const w = winds[i];
      w.el.setAttribute('transform', 'translate(' + w.x.toFixed(1) + ',' + w.y.toFixed(1) + ')');
      w.el.setAttribute('opacity', (w.alpha * (boostT > 0 ? 1.6 : 1)).toFixed(2));
    }
    if (isStorm) {
      for (let i = 0; i < rains.length; i++) {
        rains[i].el.setAttribute('transform', 'translate(' + rains[i].x.toFixed(1) + ',' + rains[i].y.toFixed(1) + ')');
      }
    }
  }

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
      if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    },
    destroy() {
      running = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      stopResize();
      svg.remove();
      el.classList.remove('vss', 'vss--train', 'vss--storm', 'is-boost', 'is-flash', 'is-spark', 'is-lightning');
    },
  };
}
