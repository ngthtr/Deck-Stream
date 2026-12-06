// models.js — 3 mẫu xe nét đơn (monoline SVG) lấy cảm hứng thiết kế thật:
//   1. Porsche 911 GT3 RS (992)  — xe thể thao
//   2. Ford F-150 Raptor R       — xe bán tải địa hình hầm hố
//   3. Peterbilt 389 Long-Nose   — xe đầu kéo Mỹ ngầu
//
// Quy ước hệ toạ độ chung cho cả 3 xe:
//   - Gốc (0, 0) nằm ở tâm ngang xe, ngay mặt đất (đáy lốp chạm y = 0).
//   - Xe hướng sang PHẢI (+x là đầu xe, -x là đuôi xe, -y là hướng lên).
//   - Mọi bánh xe là <g> riêng xoay quanh (0, 0) cục bộ để engine điều khiển
//     vị trí nhún theo địa hình và góc quay lốp chính xác.

/** Tạo SVG bánh xe thể thao 10 chấu chữ Y + khóa tâm (Porsche 911 GT3 RS) */
function sportWheelRim(r) {
  const rim = r * 0.72;
  const hub = r * 0.22;
  let spokes = '';
  for (let i = 0; i < 5; i++) {
    const a = (i * 72 - 90) * Math.PI / 180;
    const a1 = a - 0.24;
    const a2 = a + 0.24;
    const mx = Math.cos(a) * (r * 0.44);
    const my = Math.sin(a) * (r * 0.44);
    const x0 = Math.cos(a) * hub;
    const y0 = Math.sin(a) * hub;
    const x1 = Math.cos(a1) * rim;
    const y1 = Math.sin(a1) * rim;
    const x2 = Math.cos(a2) * rim;
    const y2 = Math.sin(a2) * rim;
    spokes +=
      '<path class="v-fine" d="M' + x0.toFixed(1) + ' ' + y0.toFixed(1) +
      'L' + mx.toFixed(1) + ' ' + my.toFixed(1) +
      'L' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
      'M' + mx.toFixed(1) + ' ' + my.toFixed(1) +
      'L' + x2.toFixed(1) + ' ' + y2.toFixed(1) + '"/>';
  }
  return (
    '<circle class="v-stroke" cx="0" cy="0" r="' + r + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + (r * 0.82).toFixed(1) + '"/>' +
    '<circle class="v-stroke" cx="0" cy="0" r="' + rim.toFixed(1) + '"/>' +
    spokes +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + hub.toFixed(1) + '"/>' +
    '<circle class="v-accent-stroke" cx="0" cy="0" r="' + (hub * 0.48).toFixed(1) + '"/>'
  );
}

/** Cụm đĩa phanh + kẹp phanh đứng yên sau mâm xe thể thao (kèm nền che thân xe) */
function sportBrake(r, rear) {
  const br = (r * 0.56).toFixed(1);
  // Kẹp phanh đặt lệch (trước xe hướng sau, sau xe hướng trước giống 911 thật)
  const cal = rear
    ? '<path class="v-caliper" d="M' + (r * 0.34).toFixed(1) + ' ' + (-r * 0.36).toFixed(1) +
      'A' + (r * 0.5).toFixed(1) + ' ' + (r * 0.5).toFixed(1) + ' 0 0 1 ' + (r * 0.44).toFixed(1) + ' ' + (r * 0.24).toFixed(1) + '"/>'
    : '<path class="v-caliper" d="M' + (-r * 0.44).toFixed(1) + ' ' + (-r * 0.24).toFixed(1) +
      'A' + (r * 0.5).toFixed(1) + ' ' + (r * 0.5).toFixed(1) + ' 0 0 1 ' + (-r * 0.34).toFixed(1) + ' ' + (r * 0.36).toFixed(1) + '"/>';
  return '<circle class="v-solid" cx="0" cy="0" r="' + r + '"/>' +
    '<circle class="v-rotor" cx="0" cy="0" r="' + br + '"/>' + cal;
}

/** Tạo SVG bánh xe địa hình gai lớn + vành beadlock (Ford F-150 Raptor) */
function offroadWheelRim(r) {
  const rim = r * 0.56;
  const bead = r * 0.63;
  const hub = r * 0.19;
  let lugs = '';
  const nLugs = 24;
  for (let i = 0; i < nLugs; i++) {
    const a = (i * 360 / nLugs) * Math.PI / 180;
    const x1 = Math.cos(a) * (r - 1.5);
    const y1 = Math.sin(a) * (r - 1.5);
    const x2 = Math.cos(a) * (r + 3.2);
    const y2 = Math.sin(a) * (r + 3.2);
    lugs += 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + 'L' + x2.toFixed(1) + ' ' + y2.toFixed(1);
  }
  let spokes = '';
  for (let i = 0; i < 6; i++) {
    const a = (i * 60) * Math.PI / 180;
    const x1 = Math.cos(a) * hub;
    const y1 = Math.sin(a) * hub;
    const x2 = Math.cos(a) * rim;
    const y2 = Math.sin(a) * rim;
    spokes += 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + 'L' + x2.toFixed(1) + ' ' + y2.toFixed(1);
  }
  let bolts = '';
  for (let i = 0; i < 12; i++) {
    const a = (i * 30) * Math.PI / 180;
    const bx = Math.cos(a) * ((rim + bead) * 0.5);
    const by = Math.sin(a) * ((rim + bead) * 0.5);
    bolts += '<circle class="v-dot" cx="' + bx.toFixed(1) + '" cy="' + by.toFixed(1) + '" r="1.2"/>';
  }
  return (
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + r + '"/>' +
    '<path class="v-tread" d="' + lugs + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + (r * 0.8).toFixed(1) + '"/>' +
    '<circle class="v-stroke" cx="0" cy="0" r="' + bead.toFixed(1) + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + rim.toFixed(1) + '"/>' +
    bolts +
    '<path class="v-stroke" d="' + spokes + '"/>' +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + hub.toFixed(1) + '"/>' +
    '<circle class="v-dot" cx="0" cy="0" r="3"/>'
  );
}

/** Tạo SVG bánh xe đầu kéo 10 bu-lông vành sâu (Peterbilt 389) */
function semiWheelRim(r, front) {
  const rim = r * 0.62;
  const dish = r * 0.48;
  const hub = r * (front ? 0.24 : 0.28);
  let holes = '';
  for (let i = 0; i < 10; i++) {
    const a = (i * 36) * Math.PI / 180;
    const hx = Math.cos(a) * (r * 0.54);
    const hy = Math.sin(a) * (r * 0.54);
    holes += '<circle class="v-fine" cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="2.6"/>';
  }
  let treads = '';
  for (let i = 0; i < 20; i++) {
    const a = (i * 18) * Math.PI / 180;
    const x1 = Math.cos(a) * (r - 1);
    const y1 = Math.sin(a) * (r - 1);
    const x2 = Math.cos(a) * (r + 1.8);
    const y2 = Math.sin(a) * (r + 1.8);
    treads += 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + 'L' + x2.toFixed(1) + ' ' + y2.toFixed(1);
  }
  return (
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + r + '"/>' +
    '<path class="v-tread" d="' + treads + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + (r * 0.78).toFixed(1) + '"/>' +
    '<circle class="v-stroke" cx="0" cy="0" r="' + rim.toFixed(1) + '"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="' + dish.toFixed(1) + '"/>' +
    holes +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + hub.toFixed(1) + '"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="' + (hub * 0.5).toFixed(1) + '"/>'
  );
}

/**
 * 1. LAMBORGHINI AVENTADOR SVJ
 *    Siêu xe góc cạnh sắc xảo: mũi nhọn sát đất có cánh chia gió (splitter & canard),
 *    đèn pha LED chữ Y đặc trưng, kính lái dốc đứng nối liền mui thấp, nắp động cơ xẻ khe tản nhiệt,
 *    hốc hút gió hông hình lục giác lớn, cánh gió SVJ hai trụ, mâm khóa tâm 10 chấu lộ phanh gốm-carbon.
 */
const AVENTADOR_SVJ = {
  id: 'aventadorSvj',
  name: 'Lamborghini Aventador SVJ',
  width: 620,
  height: 146,
  rideHeight: 0,
  wheels: [
    { x: -176, r: 46, rear: true },
    { x: 174, r: 46, rear: false },
  ],
  exhaustPos: { x: -288, y: -42 },
  headlightPos: { x: 274, y: -54 },
  suspensionStiffness: 38,
  suspensionDamping: 9.0,
  pitchStiffness: 46,
  pitchDamping: 9.5,
  maxTravel: 18,
  buildBody() {
    return (
      // ---- Tia đèn pha sắc lạnh (bật sáng khi chạm hoặc trong mưa bão)
      '<g class="v-fx v-headlight-beam">' +
        '<path class="v-beam-bright" d="M276 -58 L480 -96 M280 -52 L510 -56 M276 -46 L480 -14"/>' +
        '<path class="v-beam-soft" d="M280 -55 L420 -76 M280 -49 L430 -34"/>' +
      '</g>' +
      // ---- Lửa ống xả đôi V12 backfire (bật khi chạm boost)
      '<g class="v-fx v-exhaust-flame">' +
        '<path class="v-flame-outer" d="M-288 -45 L-332 -54 L-320 -44 L-358 -42 L-322 -38 L-334 -30 L-288 -38"/>' +
        '<path class="v-flame-inner" d="M-288 -43 L-322 -42 L-288 -40"/>' +
      '</g>' +
      // ---- Cánh gió sau SVJ sắc cạnh (twin-pylon GT wing + endplate góc cạnh)
      '<g class="v-wing">' +
        '<path class="v-stroke" d="M-236 -88 L-248 -134 M-254 -84 L-266 -132"/>' +
        '<path class="v-solid v-stroke" d="M-306 -130 L-220 -138 L-226 -128 L-300 -122 Z"/>' +
        '<path class="v-solid v-stroke" d="M-308 -142 L-292 -140 L-286 -114 L-304 -118 Z"/>' +
      '</g>' +
      // ---- Thân xe chính hình nêm siêu sắc cạnh (wedge silhouette)
      '<path class="v-solid v-stroke" d="' +
        'M-288 -26 L-294 -46 L-284 -76 L-262 -86 ' +
        'L-218 -92 L-142 -118 L-76 -134 L16 -134 ' +
        'L114 -88 L236 -70 L282 -54 L298 -34 ' +
        'L304 -24 L292 -19 L232 -19 ' +
        'A55 55 0 0 0 116 -19 ' +
        'L-118 -19 ' +
        'A55 55 0 0 0 -234 -19 ' +
        'L-276 -19 Z"/>' +
      // ---- Cánh chia gió trước (front splitter) + vây khí động học (canard)
      '<path class="v-stroke" d="M254 -19 L308 -19 L302 -14 L248 -14"/>' +
      '<path class="v-stroke" d="M270 -38 L294 -42 L292 -34"/>' +
      // ---- Bộ khuếch tán sau cỡ lớn (rear diffuser) + ống xả đặt cao kiểu SVJ
      '<path class="v-stroke" d="M-292 -28 L-272 -14 L-234 -14"/>' +
      '<path class="v-sub" d="M-276 -22 L-252 -22 M-270 -17 L-244 -17"/>' +
      '<path class="v-solid v-stroke" d="M-292 -48 L-280 -48 L-280 -36 L-292 -36 Z"/>' +
      // ---- Kính chắn gió dốc & cửa sổ tam giác sắc cạnh đặc trưng Lamborghini
      '<path class="v-glass" d="M-94 -94 L-62 -125 L12 -125 L94 -88 L-94 -88 Z"/>' +
      '<path class="v-sub" d="M-94 -94 L-62 -125 L12 -125 L94 -88 L-94 -88 Z"/>' +
      '<path class="v-stroke" d="M-14 -125 L-28 -88"/>' +
      // ---- Nắp động cơ V12 phía sau với 4 khe tản nhiệt xếp tầng sắc nét
      '<path class="v-sub" d="M-212 -92 L-144 -116 M-194 -96 L-170 -96 M-178 -102 L-152 -102 M-162 -108 L-136 -108 M-146 -114 L-120 -114"/>' +
      // ---- Đường gân cắt xẻ hình học dọc thân + cửa cắt kéo (scissor door)
      '<path class="v-sub" d="M-96 -88 L-108 -56 L-94 -26 L88 -26 L104 -86"/>' +
      '<path class="v-stroke" d="M-112 -24 L112 -24"/>' +
      '<path class="v-fine" d="M-92 -66 L96 -62"/>' +
      // ---- Hốc hút gió hông hình lục giác sắc cạnh (iconic Aventador side intake)
      '<path class="v-glass v-stroke" d="M-116 -82 L-146 -72 L-142 -36 L-112 -34 L-102 -56 Z"/>' +
      '<path class="v-sub" d="M-144 -58 L-106 -56 M-142 -46 L-108 -45"/>' +
      // Khe gió hông trên vai sau (upper intake scoop)
      '<path class="v-sub" d="M-136 -96 L-114 -96 L-110 -86 L-140 -86 Z"/>' +
      // Khe thoát gió sau bánh trước
      '<path class="v-sub" d="M104 -70 L114 -70 L108 -30 L98 -30 Z"/>' +
      // Gương chiếu hậu vát nhọn khí động học
      '<path class="v-solid v-stroke" d="M72 -88 L78 -101 L100 -100 L94 -91 L80 -88 Z"/>' +
      // ---- Đèn pha góc cạnh chữ Y đặc trưng Lamborghini (Y-DRL)
      '<path class="v-solid v-accent-stroke" d="M226 -69 L274 -58 L266 -49 L222 -56 Z"/>' +
      '<path class="v-accent-stroke" d="M234 -62 L254 -57 M254 -57 L266 -61 M254 -57 L264 -52"/>' +
      // Hốc gió cản trước góc cạnh
      '<path class="v-sub" d="M242 -42 L286 -40 L292 -27 L240 -27 Z"/>' +
      '<path class="v-fine" d="M248 -34 L286 -34"/>' +
      // ---- Đèn hậu LED chữ Y màu đỏ
      '<path class="v-tail" d="M-288 -68 L-258 -68 L-262 -61 L-290 -61 Z"/>' +
      '<path class="v-fine" d="M-258 -64 L-232 -66"/>' +
      // ---- Viền vòm bánh xe sắc nét
      '<path class="v-sub" d="M114 -24 A60 60 0 0 1 234 -24"/>' +
      '<path class="v-sub" d="M-236 -24 A60 60 0 0 1 -116 -24"/>'
    );
  },
  buildWheel(w) {
    return {
      staticMarkup: sportBrake(w.r, w.rear),
      spinMarkup: sportWheelRim(w.r),
    };
  },
};

/**
 * 2. FORD F-150 RAPTOR R
 *    Bán tải địa hình hầm hố: nắp capo vuông gân guốc, khoảng sáng gầm cực lớn lộ phuộc nhún lò xo,
 *    vòm bánh loe rộng, lốp gai 37 inch, thanh thể thao thùng sau + dàn đèn LED nóc.
 */
const F150_RAPTOR = {
  id: 'f150Raptor',
  name: 'Ford F-150 Raptor R',
  width: 610,
  height: 230,
  rideHeight: 0,
  wheels: [
    { x: -172, r: 58, rear: true },
    { x: 178, r: 58, rear: false },
  ],
  exhaustPos: { x: -272, y: -56 },
  headlightPos: { x: 288, y: -116 },
  suspensionStiffness: 20,
  suspensionDamping: 5.2,
  pitchStiffness: 24,
  pitchDamping: 5.8,
  maxTravel: 34,
  hasSuspensionStruts: true,
  buildBody() {
    return (
      // ---- Tia đèn pha + dàn đèn LED nóc (bật rực khi chạm)
      '<g class="v-fx v-headlight-beam">' +
        '<path class="v-beam" d="M294 -120 L480 -144 M296 -112 L500 -112 M294 -104 L480 -72"/>' +
      '</g>' +
      '<g class="v-fx v-lightbar-beam">' +
        '<path class="v-beam-bright" d="M78 -216 L360 -256 M80 -212 L420 -208 M80 -208 L400 -150"/>' +
        '<path class="v-beam-soft" d="M80 -214 L320 -232 M80 -210 L350 -178"/>' +
      '</g>' +
      // ---- Gầm khung chassis lộ ra giữa 2 bánh + ống xả
      '<path class="v-sub" d="M-252 -66 L246 -66"/>' +
      '<path class="v-stroke" d="M-256 -64 L-278 -54 L-274 -48 L-248 -58"/>' +
      // ---- Giá nóc + dàn đèn LED bar trên nóc
      '<path class="v-stroke" d="M-84 -206 L64 -206 L74 -216 L-78 -216 Z"/>' +
      '<rect class="v-solid v-accent-stroke" x="64" y="-218" width="14" height="10" rx="2"/>' +
      '<circle class="v-accent-dot" cx="73" cy="-213" r="2.2"/>' +
      // ---- Khung ống thể thao (chase rack / roll bar) trong thùng sau
      '<path class="v-stroke" d="M-104 -144 L-108 -198 L-134 -198 L-214 -144"/>' +
      '<path class="v-sub" d="M-112 -192 L-132 -192 L-198 -144 M-142 -192 L-142 -144"/>' +
      '<rect class="v-solid v-warn-stroke" x="-132" y="-205" width="14" height="7" rx="1.5"/>' +
      // ---- Thân xe bán tải Raptor R (khung bao vuông vức, gầm cao, vòm bánh khoét sâu)
      '<path class="v-solid v-stroke" d="' +
        'M-288 -74 L-292 -88 L-286 -144 L-100 -144 ' +
        'L-96 -204 L74 -204 L132 -144 ' +
        'L162 -148 L272 -140 Q288 -138 292 -124 ' +
        'L294 -84 L302 -78 L296 -64 L268 -64 L244 -72 ' +
        'A68 68 0 0 0 112 -72 ' +
        'L-106 -72 ' +
        'A68 68 0 0 0 -238 -72 ' +
        'L-284 -72 Z"/>' +
      // ---- Tấm bảo vệ gầm trước (steel skid plate) + móc kéo đỏ/vàng
      '<path class="v-solid v-stroke" d="M294 -66 L264 -48 L244 -48 L254 -66 Z"/>' +
      '<path class="v-warn-stroke" d="M286 -66 L296 -60 L290 -54"/>' +
      // ---- Bệ bước chân rock-slider
      '<path class="v-solid v-stroke" d="M-98 -68 L104 -68 L100 -58 L-94 -58 Z"/>' +
      // ---- Chắn bùn sau (mud flap)
      '<path class="v-stroke" d="M-244 -72 L-248 -42 L-238 -42"/>' +
      // ---- Cửa sổ SuperCrew 4 cửa + trụ B + trụ C
      '<path class="v-glass" d="M-84 -194 L66 -194 L112 -144 L-84 -144 Z"/>' +
      '<path class="v-sub" d="M-84 -194 L66 -194 L112 -144 L-84 -144 Z"/>' +
      '<path class="v-stroke" d="M-6 -194 L-6 -144"/>' +
      // ---- Khe cửa trước/sau, khe thùng sau, tay nắm cửa vuông
      '<path class="v-sub" d="M-96 -144 L-96 -74 M-6 -144 L-6 -74 M102 -144 L102 -74"/>' +
      '<path class="v-stroke" d="M-80 -128 L-64 -128 M8 -128 L24 -128"/>' +
      // Đường gân cơ bắp dọc hông xe
      '<path class="v-fine" d="M-282 -130 L282 -128 M-278 -98 L-242 -98 M-96 -98 L100 -98"/>' +
      // Khe gió vè trước Raptor + gù nắp capo
      '<path class="v-sub" d="M110 -124 L126 -124 L122 -106 L108 -106 Z"/>' +
      '<path class="v-sub" d="M162 -148 L220 -145 L228 -140"/>' +
      // Gương chiếu hậu vuông to bản
      '<path class="v-solid v-stroke" d="M84 -146 L94 -156 L112 -156 L112 -136 L94 -136 Z"/>' +
      // ---- Vòm bánh xe loe rộng (wide fender flares)
      '<path class="v-stroke" d="M104 -72 A74 74 0 0 1 252 -72"/>' +
      '<path class="v-stroke" d="M-246 -72 A74 74 0 0 1 -98 -72"/>' +
      // Đèn định vị màu hổ phách trên vè (Raptor signature)
      '<circle class="v-warn-dot" cx="248" cy="-102" r="2.2"/>' +
      '<circle class="v-warn-dot" cx="288" cy="-134" r="2"/>' +
      // ---- Đèn pha C-clamp đặc trưng Ford F-150
      '<path class="v-accent-stroke" d="M276 -128 L292 -128 L292 -102 L276 -102"/>' +
      '<path class="v-sub" d="M276 -120 L288 -120 L288 -110 L276 -110 Z"/>' +
      // ---- Đèn hậu C-clamp màu đỏ
      '<path class="v-tail" d="M-274 -134 L-286 -134 L-286 -102 L-274 -102"/>' +
      '<path class="v-sub" d="M-292 -82 L-276 -82"/>'
    );
  },
  buildWheel(w) {
    return {
      staticMarkup: '',
      spinMarkup: offroadWheelRim(w.r),
    };
  },
};

/**
 * 3. PETERBILT 389 LONG-NOSE SEMI
 *    Xe đầu kéo Mỹ kinh điển: mũi dài phẳng có khe gió, 2 ống pô đứng cao ngất phía sau cabin,
 *    bầu lọc gió ngoài hình trụ, cabin giường nằm (sleeper) + 5 đèn nóc + còi hơi đôi,
 *    3 trục bánh (1 lái + 2 cầu sau kép).
 */
const PETERBILT_389 = {
  id: 'peterbilt389',
  name: 'Peterbilt 389',
  width: 660,
  height: 256,
  rideHeight: 0,
  wheels: [
    { x: -242, r: 48, rear: true },
    { x: -132, r: 48, rear: true },
    { x: 222, r: 48, rear: false },
  ],
  exhaustPos: { x: 8, y: -248 },
  headlightPos: { x: 288, y: -96 },
  suspensionStiffness: 26,
  suspensionDamping: 7.4,
  pitchStiffness: 32,
  pitchDamping: 8.2,
  maxTravel: 22,
  buildBody() {
    return (
      // ---- Tia đèn pha kép (bật sáng khi chạm)
      '<g class="v-fx v-headlight-beam">' +
        '<path class="v-beam" d="M292 -102 L480 -132 M294 -94 L500 -94 M292 -86 L480 -54"/>' +
      '</g>' +
      // ---- Sóng âm còi hơi trên nóc (bật khi chạm)
      '<g class="v-fx v-horn-waves">' +
        '<path class="v-horn-arc v-horn-1" d="M114 -234 A16 16 0 0 1 114 -212"/>' +
        '<path class="v-horn-arc v-horn-2" d="M126 -242 A28 28 0 0 1 126 -204"/>' +
        '<path class="v-horn-arc v-horn-3" d="M138 -250 A40 40 0 0 1 138 -196"/>' +
      '</g>' +
      // ---- Khung chassis phía sau + mâm kéo sơ-mi (fifth wheel) + chắn bùn
      '<path class="v-solid v-stroke" d="M-304 -92 L-108 -92 L-108 -72 L-304 -72 Z"/>' +
      '<path class="v-solid v-stroke" d="M-216 -92 L-204 -106 L-160 -106 L-152 -92 Z"/>' +
      '<path class="v-sub" d="M-196 -106 L-170 -106"/>' +
      // Chắn bùn bánh sau (quarter fender + rear mudflap)
      '<path class="v-stroke" d="M-108 -100 Q-132 -104 -158 -92"/>' +
      '<path class="v-stroke" d="M-296 -72 L-302 -28 L-292 -28"/>' +
      '<path class="v-tail" d="M-306 -86 L-300 -86 L-300 -76 L-306 -76 Z"/>' +
      // ---- Khoang giường nằm (sleeper berth) + mui gió khí động học
      '<path class="v-solid v-stroke" d="M-112 -80 L-112 -214 Q-108 -226 -90 -226 L12 -226 L12 -80 Z"/>' +
      '<path class="v-sub" d="M-112 -204 L12 -204 M-112 -118 L12 -118"/>' +
      '<rect class="v-glass v-sub" x="-86" y="-190" width="38" height="30" rx="4"/>' +
      '<rect class="v-sub" x="-92" y="-110" width="44" height="24" rx="2"/>' +
      // ---- Cabin lái (day cab) + tấm che nắng kính lái + còi hơi + 5 đèn nóc
      '<path class="v-solid v-stroke" d="M12 -80 L12 -216 L112 -216 L120 -154 L120 -80 Z"/>' +
      // Còi hơi kép trên nóc
      '<path class="v-stroke" d="M62 -216 L62 -224 L98 -224 L106 -228 L106 -220 L98 -224"/>' +
      // Đèn nóc màu hổ phách (amber cab marker lights)
      '<circle class="v-warn-dot" cx="30" cy="-220" r="2.2"/>' +
      '<circle class="v-warn-dot" cx="54" cy="-220" r="2.2"/>' +
      '<circle class="v-warn-dot" cx="82" cy="-220" r="2.2"/>' +
      '<circle class="v-warn-dot" cx="104" cy="-220" r="2.4"/>' +
      // Tấm che nắng kính lái (drop visor)
      '<path class="v-solid v-stroke" d="M106 -216 L124 -210 L122 -198 L108 -204 Z"/>' +
      // Cửa sổ cabin + khe cửa + tay nắm
      '<path class="v-glass" d="M28 -202 L106 -202 L112 -156 L28 -156 Z"/>' +
      '<path class="v-sub" d="M28 -202 L106 -202 L112 -156 L28 -156 Z"/>' +
      '<path class="v-sub" d="M22 -208 L22 -84 L112 -84 L112 -156"/>' +
      '<path class="v-stroke" d="M36 -136 L52 -136"/>' +
      // ---- Ống xả đứng kép (vertical chrome stacks) lắp nổi bên hông sau cửa cabin
      '<g class="v-stacks">' +
        '<path class="v-solid v-stroke" d="M2 -78 L2 -242 L14 -250 L14 -78 Z"/>' +
        '<path class="v-sub" d="M14 -232 L21 -237 L21 -216"/>' +
        // Tấm chống bỏng đục lỗ dọc thân ống pô
        '<path class="v-fine" d="M5 -108 L11 -108 M5 -120 L11 -120 M5 -132 L11 -132 M5 -144 L11 -144 M5 -156 L11 -156 M5 -168 L11 -168 M5 -180 L11 -180 M5 -192 L11 -192"/>' +
      '</g>' +
      // Gương West-Coast vuông lớn + giá đỡ thép
      '<path class="v-sub" d="M106 -196 L122 -196 M108 -162 L122 -162"/>' +
      '<rect class="v-solid v-stroke" x="116" y="-198" width="10" height="38" rx="2"/>' +
      // ---- Bầu lọc gió ngoài hình trụ (external stainless air cleaner)
      '<rect class="v-solid v-stroke" x="118" y="-154" width="22" height="52" rx="4"/>' +
      '<path class="v-fine" d="M122 -144 L136 -144 M122 -112 L136 -112 M129 -154 L129 -164 L116 -164"/>' +
      // ---- Nắp capo dài kinh điển của Peterbilt 389 + lưới tản nhiệt đứng
      '<path class="v-solid v-stroke" d="' +
        'M140 -154 L300 -148 Q308 -146 308 -136 ' +
        'L308 -68 L280 -68 ' +
        'A58 58 0 0 0 164 -68 ' +
        'L140 -68 Z"/>' +
      // Biểu tượng mũi capo + khe gió hông capo + nan lưới tản nhiệt
      '<path class="v-stroke" d="M302 -148 L312 -152 L308 -146"/>' +
      '<path class="v-fine" d="M140 -142 L304 -138"/>' +
      '<path class="v-sub" d="M158 -134 L218 -132 M158 -126 L218 -124 M158 -118 L218 -116"/>' +
      '<path class="v-sub" d="M302 -138 L302 -74 M296 -138 L296 -74"/>' +
      // Vè trước uốn cong + cụm đèn pha chữ nhật đôi
      '<path class="v-stroke" d="M152 -70 Q158 -118 222 -118 Q276 -118 292 -76"/>' +
      '<rect class="v-solid v-accent-stroke" x="276" y="-104" width="16" height="16" rx="2"/>' +
      '<path class="v-accent-stroke" d="M279 -96 L289 -96"/>' +
      '<circle class="v-warn-dot" cx="264" cy="-104" r="2.2"/>' +
      // Cản trước thép bản lớn (deep drop bumper)
      '<path class="v-solid v-stroke" d="M294 -70 L322 -70 L322 -38 L294 -38 Z"/>' +
      '<path class="v-fine" d="M304 -54 L316 -54"/>' +
      // ---- Bình dầu hình trụ lớn dưới cabin + đai kẹp + bậc lên xuống
      '<rect class="v-solid v-stroke" x="-102" y="-76" width="212" height="36" rx="16"/>' +
      '<path class="v-sub" d="M-74 -76 L-74 -40 M-20 -76 L-20 -40 M36 -76 L36 -40 M82 -76 L82 -40"/>' +
      '<path class="v-stroke" d="M26 -60 L92 -60 M32 -46 L86 -46"/>'
    );
  },
  buildWheel(w) {
    return {
      staticMarkup: '',
      spinMarkup: semiWheelRim(w.r, !w.rear),
    };
  },
};

export const VEHICLE_MODELS = {
  aventadorSvj: AVENTADOR_SVJ,
  f150Raptor: F150_RAPTOR,
  peterbilt389: PETERBILT_389,
};
