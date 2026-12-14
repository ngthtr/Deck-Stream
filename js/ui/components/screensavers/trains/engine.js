// trains/engine.js — hoạt cảnh tàu hỏa nét đơn chi tiết cao:
//   1. Shinkansen N700S: mũi Aero-Double-Wing sắc nét, dải kính liền mạch, tấm che gầm thiết bị,
//      pantograph + dây điện võng catenary + giàn cột thép mắt cáo, hậu cảnh Núi Phú Sĩ & chùa 5 tầng.
//   2. Đầu máy hơi nước 4-6-4: buồng khói tán đinh, chuông đồng, hành lang hông, ống dẫn hơi,
//      cabin cửa vòm, toa than 2 giá chuyển hướng, bánh nan hoa có đối trọng + cơ cấu thanh truyền & con trượt thực.

import { observeSize, clamp } from '../../../dom.js';
import { CONFIG } from '../../../../config.js';
import {
  CLOUD_SHAPES,
  SUN_MARKUP,
  BIRD_PATH,
  PROP_SHAPES,
  buildMountainPath,
  buildSnowCapPath,
  buildBridgeStructure,
  buildWaterLayer,
} from '../vehicles/environment.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIND_COUNT = 16;
const PUFF_COUNT = 26;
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

function makeBolt(startX, startY, endY) {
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
        branch += ' M' + bx1.toFixed(1) + ' ' + by1.toFixed(1) +
          ' L' + (bx1 - dir * (14 + Math.random() * 18)).toFixed(1) + ' ' + (by1 + dy * 0.7).toFixed(1);
      }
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
  const sound = opts.sound || null; // âm thanh môi trường: nhận thời tiết (setEnv) + tia sét (thunder)
  const isSteam = scene.train === 'steam';

  el.classList.add('vss', 'vss--train');

  // ---------------------------------------------------------------- Hành trình nhiều chặng (Địa hình + Mùa + Thời tiết)
  const rawJourney = (scene.journey && scene.journey.length)
    ? scene.journey
    : [{
        id: 'default',
        label: scene.name || '',
        season: 'summer',
        weather: scene.storm ? 'storm' : 'clear',
        sky: scene.storm ? 'storm' : 'moon',
        fuji: !!scene.fuji,
        length: 8000,
        mountainKind: scene.mountainKind || 'alpine',
        mountainAmp: scene.mountainAmp || 125,
        water: 'none',
        bridge: null,
        props: scene.props || ['pine', 'oak', 'pineSmall', 'cypress'],
      }];

  const stageSpeed = scene.baseSpeed || 1200;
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
      fuji: !!st.fuji,
      snowCap: !!st.snowCap,
      birds: !!st.birds,
      index: idx,
      start,
      end: journeyAcc,
      length: len,
      mountainKind: st.mountainKind || scene.mountainKind || 'alpine',
      mountainAmp: st.mountainAmp || scene.mountainAmp || 120,
      water: st.water || 'none',
      bridge: st.bridge || null,
      bridgeStart: st.bridge ? bridgeStart : -1,
      bridgeEnd: st.bridge ? bridgeStart + baseLen * 0.72 : -1,
      props: (st.props && st.props.length) ? st.props : (scene.props || ['pine', 'oak', 'pineSmall', 'cypress']),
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
  let hasFuji = false;
  let hasOcean = false;
  let hasRiver = false;
  for (let i = 0; i < stageCount; i++) {
    const st = stages[i];
    if (st.weather === 'rain' || st.weather === 'storm') hasRain = true;
    if (st.weather === 'storm') hasStorm = true;
    if (st.weather === 'snow') hasSnow = true;
    if (st.season === 'autumn') hasAutumn = true;
    if (st.season === 'spring') hasSpring = true;
    if (st.birds) hasBirds = true;
    if (st.fuji) hasFuji = true;
    if (st.water === 'ocean') hasOcean = true;
    if (st.water === 'river') hasRiver = true;
  }

  function smoothstep(t) {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  }
  function wrapMod(x, period) {
    return ((x % period) + period) % period;
  }
  function wrapSigned(dx, period) {
    return wrapMod(dx + period * 0.5, period) - period * 0.5;
  }
  function stageAt(wx) {
    if (stageCount === 1) return stages[0];
    const m = wrapMod(wx, journeyTotal);
    for (let i = 0; i < stageCount; i++) {
      if (m < stages[i].end) return stages[i];
    }
    return stages[stageCount - 1];
  }
  function isOnBridge(wx) {
    const m = wrapMod(wx, journeyTotal);
    for (let i = 0; i < stageCount; i++) {
      const st = stages[i];
      if (st.bridge && m >= st.bridgeStart - 120 && m <= st.bridgeEnd + 120) return true;
    }
    return false;
  }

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

  const svg = svgEl('svg', {
    class: 'vss__svg',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  // Lớp 0: Bầu trời động — Mặt trời · Trăng sao · Đàn chim trời
  const skyLayer = svgEl('g', { class: 'vss__sky' });
  const sunGroup = svgEl('g', { class: 'vss__sun', opacity: 0 });
  const sunSpin = svgEl('g', null, SUN_MARKUP);
  sunGroup.appendChild(sunSpin);
  skyLayer.appendChild(sunGroup);

  const moonGroup = svgEl('g', { class: 'vss__moon-sky', opacity: 0 });
  const moonEl = svgEl('path', { class: 'v-moon', d: 'M8 -14 A14 14 0 1 0 14 8 A11 11 0 1 1 8 -14 Z' });
  moonGroup.appendChild(moonEl);
  const stars = [];
  const seeds = [[-0.42, 0.13], [-0.26, 0.21], [-0.1, 0.1], [0.06, 0.17], [0.22, 0.11], [0.38, 0.22], [-0.34, 0.28], [0.16, 0.26]];
  for (let i = 0; i < seeds.length; i++) {
    const s = svgEl('circle', { class: 'v-star', cx: 0, cy: 0, r: i % 2 ? 1.1 : 1.6 });
    moonGroup.appendChild(s);
    stars.push({ el: s, fx: seeds[i][0], fy: seeds[i][1] });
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

  // Sấm chớp (hoạt động ở các chặng bão giông)
  const boltMain = hasStorm ? svgEl('path', { class: 'v-bolt-main', opacity: 0 }) : null;
  const boltBranch = hasStorm ? svgEl('path', { class: 'v-bolt-branch', opacity: 0 }) : null;
  if (hasStorm) {
    const lg = svgEl('g', { class: 'vss__lightning' });
    lg.appendChild(boltBranch);
    lg.appendChild(boltMain);
    svg.appendChild(lg);
  }

  // Mây nhiều tầng
  const cloudsLayer = svgEl('g', { class: 'vss__clouds' });
  const clouds = [];
  const cloudCount = 7;
  for (let i = 0; i < cloudCount; i++) {
    const g = svgEl('g', null, CLOUD_SHAPES[i % CLOUD_SHAPES.length]);
    cloudsLayer.appendChild(g);
    clouds.push({
      el: g,
      x: -600 + i * (1200 / cloudCount),
      y: -260,
      band: i % 4,
      scale: 0.8 + (i % 3) * 0.2,
      speed: 30 * (0.75 + (i % 3) * 0.2),
    });
  }
  svg.appendChild(cloudsLayer);

  // Hậu cảnh núi từng chặng (pha mờ mượt + đỉnh tuyết mùa đông + Núi Phú Sĩ & chùa 5 tầng)
  const mtnLayer = svgEl('g', { class: 'vss__mountains' });
  const mtnPeriod = 900;
  const mtnGroups = [];
  const mtnKeyMap = Object.create(null);
  const stageMtnIdx = [];
  for (let i = 0; i < stageCount; i++) {
    const st = stages[i];
    const key = st.mountainKind + ':' + st.mountainAmp + ':' + (st.snowCap ? 1 : 0) + ':' + (st.fuji ? 1 : 0);
    if (mtnKeyMap[key] == null) {
      const g = svgEl('g', { class: 'vss__mtn-biome', opacity: i === 0 ? 1 : 0 });
      const farBaseY = isSteam ? -96 : -46;
      const farGroup = svgEl('g', null);
      farGroup.appendChild(svgEl('path', {
        class: 'v-mtn-far',
        d: buildMountainPath(st.mountainKind, mtnPeriod, farBaseY, st.mountainAmp),
      }));
      if (st.snowCap) {
        const capD = buildSnowCapPath(st.mountainKind, mtnPeriod, farBaseY, st.mountainAmp);
        if (capD) farGroup.appendChild(svgEl('path', { class: 'v-snow-cap', d: capD }));
      }
      g.appendChild(farGroup);
      let near = null;
      if (!st.fuji) {
        near = svgEl('path', {
          class: 'v-mtn-near',
          d: buildMountainPath(st.mountainKind, mtnPeriod, isSteam ? -46 : -18, st.mountainAmp * 0.55),
        });
        g.appendChild(near);
      }
      mtnLayer.appendChild(g);
      mtnKeyMap[key] = mtnGroups.length;
      mtnGroups.push({ el: g, far: farGroup, near, weight: 0 });
    }
    stageMtnIdx.push(mtnKeyMap[key]);
  }

  let fujiGroup = null;
  if (hasFuji) {
    fujiGroup = svgEl('g', { class: 'v-fuji', opacity: 0 },
      '<path class="v-mtn-near" d="M-420 -12 C-240 -26 -130 -96 -46 -222 Q0 -230 46 -222 C130 -96 240 -26 420 -12 Z"/>' +
      '<path class="v-fuji-snow" d="M-84 -168 C-68 -188 -56 -206 -46 -222 Q0 -230 46 -222 C56 -206 68 -188 84 -168 L58 -178 L42 -156 L18 -174 L0 -150 L-22 -174 L-44 -158 L-62 -178 Z"/>' +
      '<path class="v-fuji-ridge" d="M-28 -216 Q-20 -192 -34 -168 M22 -218 Q18 -190 36 -166 M0 -224 V-162"/>' +
      '<path class="v-cloud-line" d="M-280 -64 H-120 M100 -82 H290 M-160 -42 H80"/>' +
      '<g transform="translate(-265,-34) scale(0.75)">' +
        '<path class="v-pole" d="M0 -116 V-104 M-10 -104 H10 L14 -96 H-14 Z M-12 -96 V-84 H12 V-96 M-16 -84 H16 L20 -76 H-20 Z M-14 -76 V-64 H14 V-76 M-20 -64 H20 L24 -56 H-24 Z M-16 -56 V-44 H16 V-56 M-24 -44 H24 L28 -36 H-28 Z M-18 -36 V-22 H18 V-36 M-28 -22 H28 L32 -14 H-32 Z M-20 -14 V4 H20 V-14"/>' +
      '</g>'
    );
    mtnLayer.appendChild(fujiGroup);
  }
  svg.appendChild(mtnLayer);

  // Mặt nước (biển có sóng + thuyền buồm / dòng sông êm ả)
  const waterPeriod = 920;
  const waterLayer = svgEl('g', { class: 'vss__water' });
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

  // Các cây cầu hữu hạn dọc tuyến đường sắt (cầu treo, cầu vòm qua sông, cầu giàn thép)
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
    st.bridgeEnd = st.bridgeStart + built.totalWidth;
    journeyBridges.push({ el: g, stage: st, start: st.bridgeStart, totalWidth: built.totalWidth, visible: false });
  }
  svg.appendChild(bridgesLayer);

  // Cây cối & cảnh vật ven đường sắt (tự động đổi theo mùa & địa điểm khi cuộn vào)
  const propsLayer = svgEl('g', { class: 'vss__props' });
  const propTemplates = Object.create(null);
  function getPropTemplate(kind) {
    if (!propTemplates[kind]) {
      propTemplates[kind] = svgEl('g', null, PROP_SHAPES[kind] || PROP_SHAPES.pine);
    }
    return propTemplates[kind];
  }
  function applyPropKind(p, kind, slotIdx) {
    if (p.kind === kind && p.el.firstChild) return;
    p.kind = kind;
    while (p.el.firstChild) p.el.removeChild(p.el.firstChild);
    p.el.appendChild(getPropTemplate(kind).cloneNode(true));
    p.swayEl = p.el.querySelector('.v-prop-sway');
    if (kind === 'lighthouse') {
      p.scale = 1.05;
      p.depth = 0.52;
    } else if (kind === 'windmill' || kind === 'desertArch') {
      p.scale = 0.96;
      p.depth = 0.56;
    } else {
      p.scale = isSteam ? (1.02 + ((slotIdx * 29) % 44) / 100) : (0.76 + ((slotIdx * 29) % 38) / 100);
      p.depth = isSteam ? (0.48 + (slotIdx % 3) * 0.14) : (0.62 + (slotIdx % 3) * 0.1);
    }
  }

  let worldX = 0;
  const propCount = isSteam ? 15 : 13;
  const propSpan = 1820;
  const props = [];
  let propPickCursor = 0;
  const bridgePropsFallback = ['bridgeLamp', 'guardpost'];
  for (let i = 0; i < propCount; i++) {
    const outer = svgEl('g', null);
    propsLayer.appendChild(outer);
    const x = -propSpan / 2 + i * (propSpan / propCount) + ((i * 43) % 50) - 25;
    const baseY = isSteam ? (-22 - (i % 3) * 20) : 14;
    const st = stageAt(worldX + x);
    const pool = isOnBridge(worldX + x) ? bridgePropsFallback : st.props;
    const kind = pool[propPickCursor++ % pool.length];
    const slot = {
      el: outer,
      swayEl: null,
      kind: '',
      x,
      y: baseY,
      scale: 0.9,
      phase: i * 1.4,
      depth: 0.6,
    };
    applyPropKind(slot, kind, i);
    props.push(slot);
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

  // Lớp thời tiết & theo mùa (mưa, tuyết, lá thu rơi, cánh hoa anh đào mùa xuân)
  const rainLayer = hasRain ? svgEl('g', { class: 'vss__rain', opacity: 0 }) : null;
  const rains = [];
  if (hasRain) {
    for (let i = 0; i < RAIN_COUNT; i++) {
      const len = 42 + (i % 4) * 14;
      const line = svgEl('line', {
        class: i % 3 === 0 ? 'v-rain v-rain--heavy' : 'v-rain',
        x1: 0, y1: 0, x2: (-len * 0.62).toFixed(1), y2: len,
      });
      rainLayer.appendChild(line);
      rains.push({ el: line, x: -640 + ((i * 59) % 1280), y: -380 + ((i * 37) % 460), speed: 1120 + (i % 4) * 190 });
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

  // Nhãn hành trình tinh gọn góc trên trái
  const badgeEl = document.createElement('div');
  badgeEl.className = 'vss__badge';
  badgeEl.setAttribute('aria-hidden', 'true');
  el.appendChild(badgeEl);
  let activeStageId = '';
  let badgePulseTimer = 0;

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

    const celX = (-vw * 0.34).toFixed(1);
    const celY = (topY + 46).toFixed(1);
    sunGroup.setAttribute('transform', 'translate(' + celX + ',' + celY + ')');
    moonEl.setAttribute('transform', 'translate(' + celX + ',' + celY + ')');
    for (let i = 0; i < stars.length; i++) {
      stars[i].el.setAttribute('cx', (stars[i].fx * vw).toFixed(1));
      stars[i].el.setAttribute('cy', (topY + stars[i].fy * vh * 0.55).toFixed(1));
    }
    for (let i = 0; i < birds.length; i++) {
      birds[i].y = topY + birds[i].band * vh * 0.62;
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
  let speed = scene.baseSpeed || 1200;
  let boostT = 0;
  let flashT = 0;
  let sparkT = 0;
  let lightningT = 0;
  let nextBoltIn = 1.4;
  let puffAcc = 0;
  let puffIdx = 0;
  let driveAngle = 0;

  const env = {
    sunW: 0,
    moonW: 0,
    birdsW: 0,
    fujiW: 0,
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
    env.fujiW = 0;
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
      if (st.fuji) env.fujiW += w;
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

  function spawnPuff(x, y, vx, vy, r0, r1, maxLife) {
    const p = puffs[puffIdx];
    puffIdx = (puffIdx + 1) % PUFF_COUNT;
    p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.r0 = r0; p.r1 = r1; p.life = maxLife; p.maxLife = maxLife;
  }

  function triggerLightning() {
    if (!hasStorm || !boltMain) return;
    const bx = (Math.random() - 0.5) * viewW * 0.76;
    const b = makeBolt(bx, topY + 18, -14);
    let mainD = b.main;
    let branchD = b.branch;
    if (Math.random() < 0.45) {
      const bx2 = bx + (bx > 0 ? -1 : 1) * (140 + Math.random() * 180);
      const b2 = makeBolt(bx2, topY + 26, -24);
      mainD += ' ' + b2.main;
      branchD += ' ' + b2.branch;
    }
    boltMain.setAttribute('d', mainD);
    boltBranch.setAttribute('d', branchD);
    lightningT = 0.44;
    if (sound) sound.thunder();
    nextBoltIn = 0.65 + Math.random() * 1.35;
  }

  function interact() {
    boostT = 1.9;
    flashT = 1.5;
    if (env.stormW > 0.35) triggerLightning();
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

    updateEnvWeights();
    if (sound) sound.setEnv(env);

    if (hasStorm) {
      if (lightningT > 0) lightningT = Math.max(0, lightningT - dt);
      if (env.stormW > 0.35) {
        nextBoltIn -= dt;
        if (nextBoltIn <= 0) triggerLightning();
      } else {
        nextBoltIn = Math.min(nextBoltIn, 0.9);
      }
    }
    if (!isSteam && Math.random() < dt * 0.6) {
      sparkT = 0.18;
    }

    const targetSpeed = (scene.baseSpeed || 1200) * (boostT > 0 ? 1.45 : 1);
    speed += (targetSpeed - speed) * Math.min(1, dt * 4.5);
    worldX += speed * dt;
    env.throttle = speed / stageSpeed;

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
      if (p.x < -propHalf) {
        p.x += propHalf * 2 + (i * 29) % 70;
        const spawnWx = worldX + p.x;
        const st = stageAt(spawnWx);
        const pool = isOnBridge(spawnWx) ? bridgePropsFallback : st.props;
        const nextKind = pool[propPickCursor++ % pool.length];
        applyPropKind(p, nextKind, i);
      }
    }

    const windHalf = Math.max(viewW * 0.65, 640);
    const windMul = (boostT > 0 ? 1.6 : 1) * (1 + env.stormW * 0.7 + env.rainW * 0.25 + env.snowW * 0.35);
    for (let i = 0; i < winds.length; i++) {
      const w = winds[i];
      w.x -= (w.speed + speed * 0.72) * windMul * dt;
      if (w.x + w.len < -windHalf) {
        w.x = windHalf + Math.random() * 140;
        w.y = topY + 24 + Math.random() * (viewH * 0.74);
      }
    }

    if (hasBirds && env.birdsW > 0.02) {
      const birdWrap = Math.max(viewW * 0.65, 620);
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        b.x -= (b.speed + speed * 0.04) * dt;
        if (b.x < -birdWrap) b.x = birdWrap + 40 + (i * 31) % 90;
      }
    }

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
        sn.x -= (sn.vx + speed * 0.36) * dt;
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
        lf.x -= (lf.vx + speed * 0.3) * dt;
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
        pt.x -= (pt.vx + speed * 0.24) * dt;
        pt.y += (pt.vy + Math.sin(time * 2.4 + pt.phase) * 26) * dt;
        pt.rot = (pt.rot + pt.vrot * dt) % 360;
        if (pt.y > botYEnv || pt.x < -halfWEnv) {
          pt.x = -halfWEnv * 0.2 + Math.random() * (halfWEnv * 2.0);
          pt.y = topY - 20 - Math.random() * 110;
        }
      }
    }

    if (isSteam) {
      puffAcc += dt * (boostT > 0 ? 16 : 11);
      while (puffAcc >= 1) {
        puffAcc -= 1;
        spawnPuff(224, -210, -speed * 0.44 - Math.random() * 45, -76 - Math.random() * 36, 8, 38, 1.3);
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
    el.classList.toggle('is-spark', sparkT > 0);
    el.classList.toggle('vss--storm', env.stormW > 0.35 || env.rainW > 0.5);
    el.classList.toggle('is-weather-beams', (env.rainW + env.snowW) > 0.35);

    if (hasStorm) {
      const lit = env.stormW > 0.25 && lightningT > 0 && (
        lightningT > 0.31 ||
        (lightningT < 0.25 && lightningT > 0.14) ||
        (lightningT < 0.09 && lightningT > 0.02)
      );
      el.classList.toggle('is-lightning', lit);
      boltMain.setAttribute('opacity', lit ? '1' : '0');
      boltBranch.setAttribute('opacity', lit ? '0.86' : '0');
    }

    // 0. Bầu trời (Mặt trời / Trăng sao / Đàn chim trời)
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

    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.el.setAttribute('transform', 'translate(' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ') scale(' + c.scale.toFixed(2) + ')');
    }

    // 2. Đường chân trời / dãy núi & Núi Phú Sĩ
    const farOff = -(wrapMod(worldX * 0.045, mtnPeriod)) - mtnPeriod * 0.5;
    const nearOff = -(wrapMod(worldX * 0.11, mtnPeriod)) - mtnPeriod * 0.5;
    for (let i = 0; i < mtnGroups.length; i++) {
      const mg = mtnGroups[i];
      const op = mg.weight < 0.01 ? '0' : mg.weight.toFixed(2);
      if (mg.el.getAttribute('opacity') !== op) mg.el.setAttribute('opacity', op);
      if (mg.weight >= 0.01) {
        mg.far.setAttribute('transform', 'translate(' + farOff.toFixed(1) + ',0)');
        if (mg.near) mg.near.setAttribute('transform', 'translate(' + nearOff.toFixed(1) + ',0)');
      }
    }
    if (fujiGroup) {
      const fOp = env.fujiW < 0.01 ? '0' : env.fujiW.toFixed(2);
      if (fujiGroup.getAttribute('opacity') !== fOp) fujiGroup.setAttribute('opacity', fOp);
    }

    // 2.2 Mặt nước (biển & sông)
    if (oceanWater) {
      const op = env.oceanW < 0.01 ? '0' : env.oceanW.toFixed(2);
      if (oceanWater.el.getAttribute('opacity') !== op) oceanWater.el.setAttribute('opacity', op);
      if (env.oceanW >= 0.01) {
        const wOff = -(wrapMod(worldX * 0.22, waterPeriod)) - waterPeriod * 0.5;
        const bOff = -(wrapMod(worldX * 0.09, waterPeriod)) - waterPeriod * 0.5;
        oceanWater.waves.setAttribute('transform', 'translate(' + wOff.toFixed(1) + ',0)');
        if (oceanWater.boats) oceanWater.boats.setAttribute('transform', 'translate(' + bOff.toFixed(1) + ',0)');
      }
    }
    if (riverWater) {
      const op = env.riverW < 0.01 ? '0' : env.riverW.toFixed(2);
      if (riverWater.el.getAttribute('opacity') !== op) riverWater.el.setAttribute('opacity', op);
      if (env.riverW >= 0.01) {
        const wOff = -(wrapMod(worldX * 0.28, waterPeriod)) - waterPeriod * 0.5;
        riverWater.waves.setAttribute('transform', 'translate(' + wOff.toFixed(1) + ',0)');
      }
    }

    // 2.5 Các cây cầu hữu hạn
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

    const swayBase = -8 - env.stormW * 18 - env.rainW * 7 - env.snowW * 12;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      p.el.setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + p.y + ') scale(' + p.scale.toFixed(2) + ')');
      if (p.swayEl) {
        const sw = swayBase + Math.sin(time * (4 + env.stormW * 4.5 + env.snowW * 2.2) + p.phase) * (4 + env.stormW * 5.6 + env.snowW * 3);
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
    if (rainLayer) {
      const rOp = env.rainW < 0.01 ? '0' : env.rainW.toFixed(2);
      if (rainLayer.getAttribute('opacity') !== rOp) rainLayer.setAttribute('opacity', rOp);
      if (env.rainW >= 0.01) {
        for (let i = 0; i < rains.length; i++) {
          rains[i].el.setAttribute('transform', 'translate(' + rains[i].x.toFixed(1) + ',' + rains[i].y.toFixed(1) + ')');
        }
      }
    }
    if (snowLayer) {
      const sOp = env.snowW < 0.01 ? '0' : env.snowW.toFixed(2);
      if (snowLayer.getAttribute('opacity') !== sOp) snowLayer.setAttribute('opacity', sOp);
      if (env.snowW >= 0.01) {
        for (let i = 0; i < snows.length; i++) {
          snows[i].el.setAttribute('transform', 'translate(' + snows[i].x.toFixed(1) + ',' + snows[i].y.toFixed(1) + ')');
        }
      }
    }
    if (leavesLayer) {
      const lOp = env.autumnW < 0.01 ? '0' : env.autumnW.toFixed(2);
      if (leavesLayer.getAttribute('opacity') !== lOp) leavesLayer.setAttribute('opacity', lOp);
      if (env.autumnW >= 0.01) {
        for (let i = 0; i < leaves.length; i++) {
          leaves[i].el.setAttribute('transform', 'translate(' + leaves[i].x.toFixed(1) + ',' + leaves[i].y.toFixed(1) + ') rotate(' + leaves[i].rot.toFixed(0) + ')');
        }
      }
    }
    if (petalsLayer) {
      const pOp = env.springW < 0.01 ? '0' : env.springW.toFixed(2);
      if (petalsLayer.getAttribute('opacity') !== pOp) petalsLayer.setAttribute('opacity', pOp);
      if (env.springW >= 0.01) {
        for (let i = 0; i < petals.length; i++) {
          petals[i].el.setAttribute('transform', 'translate(' + petals[i].x.toFixed(1) + ',' + petals[i].y.toFixed(1) + ') rotate(' + petals[i].rot.toFixed(0) + ')');
        }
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
      clearTimeout(badgePulseTimer);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      stopResize();
      svg.remove();
      badgeEl.remove();
      el.classList.remove('vss', 'vss--train', 'vss--storm', 'is-weather-beams', 'is-boost', 'is-flash', 'is-spark', 'is-lightning');
    },
  };
}
