// mechanical/engine.js — 3 hoạt cảnh Cơ khí phức tạp, tinh xảo kiểu bản vẽ chế tác đồng hồ & CAD:
//   1. tourbillon: Bộ máy đồng hồ Skeleton Haute Horlogerie (10 bánh răng ăn khớp, cầu máy cắt lộng,
//                  lồng Tourbillon tự quay chứa bánh lắc dây tóc dao động, đồng hồ báo cót & kim giây phụ)
//   2. engine:     Động cơ V-Engine 60° Twin-Turbo cắt lớp (2 dãy xi-lanh nghiêng ±30°, 4 trục cam + xích cam chuyển động,
//                  xupap lò xo, bugi đánh lửa luân phiên, 2 bộ tăng áp Turbo quay tốc độ cao, đồng hồ vòng tua theo % CPU)
//   3. planetary:  Cỗ máy Hành tinh & Dây đai hỗn hợp (hộp số hành tinh 2 tầng, dây đai răng chạy vòng kín hai bên,
//                  bánh đà giảm tốc bên trái & cơ cấu tay quay - con trượt Scotch-Yoke bên phải)

import { observeSize, clamp } from '../../../dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TAU = Math.PI * 2;

function svgEl(tag, attrs, html) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i++) el.setAttribute(keys[i], String(attrs[keys[i]]));
  }
  if (html) el.innerHTML = html;
  return el;
}

/** Tạo bánh răng ngoài hình thang tinh xảo */
function gearToothPath(teeth, pitchR, mod) {
  const rOut = pitchR + mod * 0.92;
  const rIn = pitchR - mod * 1.05;
  const step = TAU / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.62;
    const a4 = a0 + step * 0.78;
    d += (i === 0 ? 'M' : 'L') + (Math.cos(a0) * rIn).toFixed(1) + ' ' + (Math.sin(a0) * rIn).toFixed(1) +
      'L' + (Math.cos(a1) * rIn).toFixed(1) + ' ' + (Math.sin(a1) * rIn).toFixed(1) +
      'L' + (Math.cos(a2) * rOut).toFixed(1) + ' ' + (Math.sin(a2) * rOut).toFixed(1) +
      'L' + (Math.cos(a3) * rOut).toFixed(1) + ' ' + (Math.sin(a3) * rOut).toFixed(1) +
      'L' + (Math.cos(a4) * rIn).toFixed(1) + ' ' + (Math.sin(a4) * rIn).toFixed(1);
  }
  return d + 'Z';
}

/** Tạo vòng răng trong (internal ring gear) */
function internalGearPath(teeth, pitchR, mod) {
  const rTip = pitchR - mod * 0.85;
  const rRoot = pitchR + mod * 1.05;
  const step = TAU / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.62;
    const a4 = a0 + step * 0.78;
    d += (i === 0 ? 'M' : 'L') + (Math.cos(a0) * rRoot).toFixed(1) + ' ' + (Math.sin(a0) * rRoot).toFixed(1) +
      'L' + (Math.cos(a1) * rRoot).toFixed(1) + ' ' + (Math.sin(a1) * rRoot).toFixed(1) +
      'L' + (Math.cos(a2) * rTip).toFixed(1) + ' ' + (Math.sin(a2) * rTip).toFixed(1) +
      'L' + (Math.cos(a3) * rTip).toFixed(1) + ' ' + (Math.sin(a3) * rTip).toFixed(1) +
      'L' + (Math.cos(a4) * rRoot).toFixed(1) + ' ' + (Math.sin(a4) * rRoot).toFixed(1);
  }
  return d + 'Z';
}

/** Bánh răng chế tác cao cấp: nan cong / lỗ khoét giảm trọng lượng + chân kính hồng ngọc viền vàng */
function buildFineGear(teeth, pitchR, mod, spokes, cls, style) {
  const rRim = Math.max(8, pitchR - mod * 2.0);
  const rInnerRim = Math.max(6, rRim - 4.5);
  const rHub = Math.max(7, Math.min(18, pitchR * 0.24));
  let inner = '';
  if (style === 'holes' && rRim > 22) {
    const holeR = (rRim - rHub) * 0.32;
    const midR = (rRim + rHub) * 0.52;
    for (let i = 0; i < spokes; i++) {
      const a = (i * TAU) / spokes;
      inner += '<circle class="v-fine" cx="' + (Math.cos(a) * midR).toFixed(1) + '" cy="' + (Math.sin(a) * midR).toFixed(1) + '" r="' + holeR.toFixed(1) + '"/>';
    }
  } else {
    let sp = '';
    for (let i = 0; i < spokes; i++) {
      const a = (i * TAU) / spokes;
      const midA = a + (style === 'curved' ? 0.28 : 0);
      const midR = (rHub + rInnerRim) * 0.52;
      sp += 'M' + (Math.cos(a) * rHub).toFixed(1) + ' ' + (Math.sin(a) * rHub).toFixed(1) +
        'Q' + (Math.cos(midA) * midR).toFixed(1) + ' ' + (Math.sin(midA) * midR).toFixed(1) +
        ' ' + (Math.cos(a) * rInnerRim).toFixed(1) + ' ' + (Math.sin(a) * rInnerRim).toFixed(1);
    }
    inner = '<path class="v-stroke" d="' + sp + '"/>';
  }
  const jewel =
    '<circle class="v-warn-stroke" cx="0" cy="0" r="' + Math.max(4.5, rHub * 0.56).toFixed(1) + '"/>' +
    '<circle class="m-jewel" cx="0" cy="0" r="' + Math.max(2.6, rHub * 0.34).toFixed(1) + '"/>';
  return (
    '<path class="v-solid ' + (cls || 'v-stroke') + '" d="' + gearToothPath(teeth, pitchR, mod) + '"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="' + rRim.toFixed(1) + '"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="' + rInnerRim.toFixed(1) + '"/>' +
    inner +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="' + rHub.toFixed(1) + '"/>' +
    jewel
  );
}

/** Ốc vít xẻ rãnh cơ khí (slotted screw) */
function screwSvg(x, y, r, angle) {
  const rad = (angle || 35) * Math.PI / 180;
  const dx = Math.cos(rad) * r * 0.72;
  const dy = Math.sin(rad) * r * 0.72;
  return '<circle class="v-solid v-sub" cx="' + x + '" cy="' + y + '" r="' + r + '"/>' +
    '<line class="v-fine" x1="' + (x - dx).toFixed(1) + '" y1="' + (y - dy).toFixed(1) +
    '" x2="' + (x + dx).toFixed(1) + '" y2="' + (y + dy).toFixed(1) + '"/>';
}

/** Dây tóc xoắn ốc (hairspring) */
function spiralPath(turns, r0, r1) {
  const steps = turns * 28;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * TAU;
    const r = r0 + (r1 - r0) * t;
    d += (i === 0 ? 'M' : 'L') + (Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * r).toFixed(1);
  }
  return d;
}

/** Cánh tuabin tăng áp cong xoáy (turbo compressor impeller) */
function turboWheelSvg(r, blades) {
  let d = '';
  for (let i = 0; i < blades; i++) {
    const a = (i * TAU) / blades;
    const aMid = a + 0.36;
    const aTip = a + 0.16;
    d += 'M' + (Math.cos(a) * 6).toFixed(1) + ' ' + (Math.sin(a) * 6).toFixed(1) +
      'Q' + (Math.cos(aMid) * r * 0.56).toFixed(1) + ' ' + (Math.sin(aMid) * r * 0.56).toFixed(1) +
      ' ' + (Math.cos(aTip) * r).toFixed(1) + ' ' + (Math.sin(aTip) * r).toFixed(1);
  }
  return (
    '<path class="v-accent-stroke" d="' + d + '"/>' +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="6.5"/>' +
    '<circle class="v-dot" cx="0" cy="0" r="2.2"/>'
  );
}

// ============================================================================
// 1. HAUTE HORLOGERIE · SKELETON TOURBILLON (10 bánh răng + lồng Tourbillon tự quay)
// ============================================================================
function buildTourbillon(svg) {
  const root = svgEl('g', { class: 'mech-root' });
  const mod = 5.4;

  // Khung thân máy đồng hồ Tonneau / Skeleton cỡ lớn trải rộng toàn màn hình + vạch chia 60 giây
  let ticks = '';
  for (let i = 0; i < 60; i++) {
    const a = (i * TAU) / 60 - Math.PI / 2;
    const major = i % 5 === 0;
    const r1 = major ? 170 : 178;
    const r2 = 186;
    ticks += 'M' + (Math.cos(a) * r1).toFixed(1) + ' ' + (Math.sin(a) * r1).toFixed(1) +
      'L' + (Math.cos(a) * r2).toFixed(1) + ' ' + (Math.sin(a) * r2).toFixed(1);
  }
  // Khung sườn bộ máy mở rộng sang 2 cánh trái/phải với cầu giữ cơ khí & ốc vít
  root.appendChild(svgEl('g', { class: 'mech-frame' },
    '<rect class="v-fine" x="-354" y="-194" width="708" height="388" rx="36"/>' +
    '<rect class="v-fine" x="-344" y="-184" width="688" height="368" rx="30"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="194"/>' +
    '<circle class="v-sub" cx="0" cy="0" r="186"/>' +
    '<path class="v-sub" d="' + ticks + '"/>' +
    // Cầu máy cắt lộng (openworked skeleton bridges) nối giữa các cụm
    '<path class="v-sub" d="M-336 -110 H-210 L-145 -45 M-336 110 H-210 L-145 45 M336 -110 H210 L145 -45 M336 110 H210 L145 45"/>' +
    '<path class="v-fine" d="M-264 -176 V-110 M264 -176 V-110 M-264 110 V176 M264 110 V176"/>' +
    screwSvg(-324, -162, 6, 30) + screwSvg(324, -162, 6, -40) +
    screwSvg(-324, 162, 6, -20) + screwSvg(324, 162, 6, 55) +
    screwSvg(-210, -110, 5, 15) + screwSvg(210, -110, 5, -25) +
    screwSvg(-210, 110, 5, 70) + screwSvg(210, 110, 5, -60)
  ));

  // Chuỗi 9 bánh răng ăn khớp chính xác toán học (d = r1 + r2) trải khắp bề ngang
  const rOf = (z) => (z * mod) / 2;
  const gCenter = { x: 0, y: 0, z: 24, r: rOf(24), ratio: 1, spokes: 6, cls: 'v-accent-stroke', style: 'curved', phase: 0 };

  const place = (base, z, ang, spokes, cls, style, phase) => {
    const r = rOf(z);
    return {
      x: base.x + Math.cos(ang) * (base.r + r),
      y: base.y + Math.sin(ang) * (base.r + r),
      z, r,
      ratio: -base.ratio * (base.z / z),
      spokes, cls, style, phase: phase || 0,
    };
  };

  // Nhánh trái: ổ cót đôi + bánh cóc (ratchet)
  const gL1 = place(gCenter, 30, Math.PI + 0.18, 6, 'v-stroke', 'holes', 7);
  const gL2 = place(gL1, 16, Math.PI - 0.58, 5, 'v-warn-stroke', 'curved', 4);
  const gL3 = place(gL1, 18, Math.PI + 0.62, 5, 'v-sub', 'curved', 10);
  // Nhánh trên & dưới trung tâm
  const gTop = place(gCenter, 14, -Math.PI / 2 - 0.12, 4, 'v-stroke', 'curved', 5);
  const gBot = place(gCenter, 16, Math.PI / 2 + 0.35, 5, 'v-warn-stroke', 'holes', 3);
  // Nhánh phải: truyền động sang cụm Tourbillon & đồng hồ giây phụ
  const gR1 = place(gCenter, 18, -0.22, 5, 'v-stroke', 'curved', 9);
  const gR2 = place(gR1, 22, 0.38, 6, 'v-stroke', 'holes', 6);
  const gR3 = place(gR1, 14, -1.08, 4, 'v-sub', 'curved', 2);

  const gears = [gL3, gL2, gL1, gTop, gBot, gR3, gR2, gR1, gCenter];
  const gearEls = gears.map((g) => {
    const h = svgEl('g', { transform: 'translate(' + g.x.toFixed(1) + ',' + g.y.toFixed(1) + ')' });
    const sp = svgEl('g', null, buildFineGear(g.z, g.r, mod, g.spokes, g.cls, g.style));
    h.appendChild(sp);
    root.appendChild(h);
    return { g, sp };
  });

  // Đồng hồ báo mức cót (Power Reserve Fan) ở góc trên trái
  const prGroup = svgEl('g', { transform: 'translate(-276,-126)' },
    '<path class="v-sub" d="M-44 26 A52 52 0 0 1 44 26"/>' +
    '<path class="v-fine" d="M-38 22 A45 45 0 0 1 38 22"/>' +
    '<path class="v-warn-stroke" d="M22 -14 A48 48 0 0 1 44 26"/>' +
    '<circle class="v-solid v-stroke" cx="0" cy="26" r="5"/>'
  );
  const prNeedle = svgEl('line', { class: 'v-accent-stroke', x1: 0, y1: 26, x2: 0, y2: -18 });
  prGroup.appendChild(prNeedle);
  root.appendChild(prGroup);

  // Lồng Tourbillon TỰ QUAY ở góc dưới phải (cả lồng quay chậm + bánh lắc & dây tóc dao động mạnh bên trong!)
  const tourbHolder = svgEl('g', { transform: 'translate(238,88)' });
  // Vòng khung tĩnh của cửa sổ Tourbillon
  tourbHolder.appendChild(svgEl('g', null,
    '<circle class="v-sub" cx="0" cy="0" r="78"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="71"/>'
  ));
  const tourbCage = svgEl('g', { class: 'tourb-cage' });
  const hairspring = svgEl('path', { class: 'v-warn-stroke', d: spiralPath(4.8, 7, 38) });
  const balWheel = svgEl('g', null,
    '<circle class="v-stroke" cx="0" cy="0" r="56"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="49"/>' +
    '<path class="v-stroke" d="M-49 0 H49 M0 -49 V49"/>' +
    '<circle class="v-accent-dot" cx="56" cy="0" r="2.8"/><circle class="v-accent-dot" cx="-56" cy="0" r="2.8"/>' +
    '<circle class="v-accent-dot" cx="0" cy="56" r="2.8"/><circle class="v-accent-dot" cx="0" cy="-56" r="2.8"/>' +
    '<circle class="v-accent-dot" cx="39.6" cy="39.6" r="2.4"/><circle class="v-accent-dot" cx="-39.6" cy="-39.6" r="2.4"/>' +
    '<circle class="v-accent-dot" cx="-39.6" cy="39.6" r="2.4"/><circle class="v-accent-dot" cx="39.6" cy="-39.6" r="2.4"/>'
  );
  // Cầu lồng Tourbillon 3 nhánh tinh xảo
  const cageBridge = svgEl('g', null,
    '<path class="v-accent-stroke" d="M0 -68 L-10 -14 L-59 34 M0 -68 L10 -14 L59 34 M-59 34 L0 12 L59 34"/>' +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="11"/>' +
    '<circle class="v-warn-stroke" cx="0" cy="0" r="7"/>' +
    '<circle class="m-jewel" cx="0" cy="0" r="4"/>'
  );
  tourbCage.appendChild(hairspring);
  tourbCage.appendChild(balWheel);
  tourbCage.appendChild(cageBridge);
  tourbHolder.appendChild(tourbCage);
  root.appendChild(tourbHolder);

  // Cầu giữ trung tâm & cặp kim Skeleton (kim giờ + kim giây mảnh)
  const minHand = svgEl('g', null,
    '<path class="v-solid v-stroke" d="M-5 24 L-3 -116 L0 -128 L3 -116 L5 24 Z"/>' +
    '<line class="v-fine" x1="0" y1="-108" x2="0" y2="-20"/>'
  );
  const secHand = svgEl('g', null,
    '<line class="v-accent-stroke" x1="0" y1="36" x2="0" y2="-174"/>' +
    '<circle class="v-solid v-accent-stroke" cx="0" cy="0" r="6"/>' +
    '<circle class="m-jewel" cx="0" cy="0" r="2.5"/>'
  );
  root.appendChild(minHand);
  root.appendChild(secHand);
  svg.appendChild(root);

  let baseAngle = 0;
  let beatTime = 0;
  let boostT = 0;
  let reserve = 0.65;

  return {
    viewW: 750,
    viewH: 420,
    interact() {
      boostT = 2.1;
      reserve = Math.min(1, reserve + 0.28);
    },
    step(dt, cpu) {
      if (boostT > 0) boostT = Math.max(0, boostT - dt);
      reserve = Math.max(0.25, reserve - dt * 0.015);
      const mul = (1 + (cpu || 20) / 110) * (boostT > 0 ? 3.2 : 1);
      baseAngle = (baseAngle + 34 * mul * dt) % 36000;
      beatTime += dt * (boostT > 0 ? 1.8 : 1);
    },
    render() {
      for (let i = 0; i < gearEls.length; i++) {
        const it = gearEls[i];
        it.sp.setAttribute('transform', 'rotate(' + (baseAngle * it.g.ratio + it.g.phase).toFixed(1) + ')');
      }
      // Lồng Tourbillon tự quay liên tục + bánh lắc bên trong dao động 4Hz
      tourbCage.setAttribute('transform', 'rotate(' + (beatTime * 22).toFixed(1) + ')');
      const swing = Math.sin(beatTime * 13) * 82;
      const pulse = 1 + Math.sin(beatTime * 13) * 0.09;
      balWheel.setAttribute('transform', 'rotate(' + swing.toFixed(1) + ')');
      hairspring.setAttribute('transform', 'scale(' + pulse.toFixed(3) + ')');

      // Kim báo cót
      const prDeg = -52 + reserve * 104;
      prNeedle.setAttribute('transform', 'rotate(' + prDeg.toFixed(1) + ',0,26)');

      // Kim trung tâm
      minHand.setAttribute('transform', 'rotate(' + ((beatTime * 3.5 + 32) % 360).toFixed(1) + ')');
      secHand.setAttribute('transform', 'rotate(' + ((beatTime * 24) % 360).toFixed(1) + ')');
    },
  };
}

// ============================================================================
// 2. 60° V-ENGINE TWIN-TURBO CUTAWAY (Xích cam chuyển động + 2 Turbo quay + Đồng hồ vòng tua)
// ============================================================================
function buildEngineCutaway(svg) {
  const root = svgEl('g', { class: 'mech-root' });
  const crankY = 92;
  const crankR = 34;
  const rodLen = 104;

  // Khung lốc máy hình chữ V cắt lớp + cánh tản nhiệt + cổ hút trung tâm + ống xả 2 bên
  root.appendChild(svgEl('g', { class: 'mech-block' },
    // Vỏ các-te dầu (oil pan) dưới trục khuỷu
    '<path class="v-sub" d="M-128 118 L-96 172 H96 L128 118"/>' +
    '<path class="v-fine" d="M-84 164 H84 M-68 156 H68"/>' +
    // Vỏ lốc máy chữ V lớn + đường ống khí nạp từ 2 Turbo lên cổ hút trung tâm
    '<path class="v-fine" d="M-238 -42 Q-180 -144 -56 -136 L0 -106 L56 -136 Q180 -144 238 -42"/>' +
    '<path class="v-sub" d="M-246 -26 Q-186 -128 -60 -122 L0 -92 L60 -122 Q186 -128 246 -26"/>' +
    // Vòng cung đồng hồ vòng tua (Tachometer) tinh tế phía trên cùng
    '<path class="v-fine" d="M-132 -148 A190 190 0 0 1 132 -148"/>' +
    '<path class="v-tail" d="M76 -170 A190 190 0 0 1 132 -148" style="fill:none;stroke-width:3"/>'
  ));

  // Xích cam (animated dashed timing chain) nối trục khuỷu lên 4 bánh răng trục cam 2 bên!
  const chainPath = svgEl('path', {
    class: 'v-chain',
    d: 'M-24 92 L-168 -68 L-106 -112 L0 -12 L106 -112 L168 -68 L24 92 A24 24 0 0 1 -24 92 Z',
  });
  root.appendChild(chainPath);

  // 2 cụm xi-lanh nghiêng ±30° (Left Bank = -32°, Right Bank = +32°)
  function makeBank(deg) {
    const bank = svgEl('g', { transform: 'translate(0,' + crankY + ') rotate(' + deg + ')' });
    // Lòng xi-lanh + cánh tản nhiệt bên ngoài + nắp quy-lát + bugi
    bank.appendChild(svgEl('g', null,
      '<path class="v-stroke" d="M-44 -58 V-184 H44 V-58"/>' +
      '<path class="v-sub" d="M-56 -174 H-44 M-56 -158 H-44 M-56 -142 H-44 M-56 -126 H-44 M44 -174 H56 M44 -158 H56 M44 -142 H56 M44 -126 H56"/>' +
      '<path class="v-sub" d="M-5 -216 V-184 M5 -216 V-184 M-10 -216 H10 M0 -184 V-176"/>'
    ));

    // Xupap nạp & xả + lò xo xupap
    const vIn = svgEl('path', { class: 'v-stroke', d: 'M-22 -210 V-180 M-32 -180 H-12' });
    const vEx = svgEl('path', { class: 'v-stroke', d: 'M22 -210 V-180 M12 -180 H32' });
    bank.appendChild(vIn);
    bank.appendChild(vEx);

    // Tia lửa bugi + sóng cháy buồng đốt
    const spark = svgEl('g', { opacity: 0 },
      '<path class="v-flame-outer" d="M0 -178 L-14 -160 L-2 -164 L-12 -146 L6 -160 L15 -150 L8 -168 Z"/>' +
      '<circle class="v-warn-stroke" cx="0" cy="-164" r="22"/>'
    );
    bank.appendChild(spark);

    // 2 bánh răng trục cam DOHC trên đỉnh xi-lanh
    const c1 = svgEl('g', { transform: 'translate(-34,-216)' });
    const c1Spin = svgEl('g', null, buildFineGear(12, 18, 2.8, 4, 'v-accent-stroke', 'curved'));
    c1.appendChild(c1Spin);
    const c2 = svgEl('g', { transform: 'translate(34,-216)' });
    const c2Spin = svgEl('g', null, buildFineGear(12, 18, 2.8, 4, 'v-accent-stroke', 'curved'));
    c2.appendChild(c2Spin);
    bank.appendChild(c1);
    bank.appendChild(c2);

    // Thanh truyền & Piston
    const rod = svgEl('line', { class: 'v-rod', x1: 0, y1: 0, x2: 0, y2: -104 });
    const piston = svgEl('g', null,
      '<rect class="v-solid v-stroke" x="-40" y="-26" width="80" height="44" rx="4"/>' +
      '<path class="v-sub" d="M-40 -16 H40 M-40 -9 H40 M-40 -2 H40"/>' +
      '<circle class="v-solid v-stroke" cx="0" cy="8" r="6.5"/>'
    );
    bank.appendChild(rod);
    bank.appendChild(piston);

    root.appendChild(bank);
    return { deg, rad: (deg * Math.PI) / 180, vIn, vEx, spark, c1Spin, c2Spin, rod, piston };
  }

  const bankL = makeBank(-34);
  const bankR = makeBank(34);

  // Cụm trục khuỷu đối trọng trung tâm (central counterweighted crankshaft)
  const crankGroup = svgEl('g', { transform: 'translate(0,' + crankY + ')' });
  const crankSpin = svgEl('g', null,
    '<path class="v-solid v-stroke" d="M-26 -14 A46 46 0 1 0 26 -14 L14 -34 A14 14 0 0 0 -14 -34 Z"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="28"/>' +
    '<circle class="v-solid v-stroke" cx="0" cy="0" r="14"/>' +
    '<circle class="v-accent-dot" cx="0" cy="0" r="4"/>' +
    '<circle class="v-solid v-accent-stroke" cx="0" cy="' + (-crankR) + '" r="8"/>'
  );
  crankGroup.appendChild(crankSpin);
  root.appendChild(crankGroup);

  // 2 Bộ tăng áp Twin-Turbo hai bên hông (ốc sên + cánh tuabin quay cực nhanh!)
  function makeTurbo(x, y, flip) {
    const g = svgEl('g', { transform: 'translate(' + x + ',' + y + ')' });
    const s = flip ? -1 : 1;
    // Vỏ ốc sên tăng áp (volute housing)
    g.appendChild(svgEl('g', null,
      '<circle class="v-solid v-stroke" cx="0" cy="0" r="52"/>' +
      '<circle class="v-sub" cx="0" cy="0" r="40"/>' +
      '<path class="v-stroke" d="M' + (s * 24) + ' -46 V-74 M' + (s * 44) + ' -28 V-74"/>' +
      '<path class="v-fine" d="M' + (-s * 52) + ' 10 H' + (-s * 74) + ' M' + (-s * 46) + ' 26 H' + (-s * 74) + '"/>'
    ));
    const impeller = svgEl('g', null, turboWheelSvg(35, 9));
    g.appendChild(impeller);
    root.appendChild(g);
    return impeller;
  }
  const turboL = makeTurbo(-252, 22, false);
  const turboR = makeTurbo(252, 22, true);

  // Kim vòng tua RPM ở phía trên
  const rpmNeedle = svgEl('line', { class: 'v-warn-stroke', x1: 0, y1: -120, x2: 0, y2: -176 });
  root.appendChild(rpmNeedle);

  svg.appendChild(root);

  let crankRad = 0;
  let turboDeg = 0;
  let chainOff = 0;
  let boostT = 0;
  let rpmVal = 0.25;

  return {
    viewW: 690,
    viewH: 405,
    interact() { boostT = 2.0; },
    step(dt, cpu) {
      if (boostT > 0) boostT = Math.max(0, boostT - dt);
      const targetRpm = clamp((cpu || 22) / 100 + (boostT > 0 ? 0.72 : 0), 0.12, 1);
      rpmVal += (targetRpm - rpmVal) * Math.min(1, dt * 6);
      const omega = 5.0 + rpmVal * 17;
      crankRad = (crankRad + omega * dt) % (TAU * 2);
      turboDeg = (turboDeg + omega * 110 * dt) % 36000;
      chainOff = (chainOff - omega * 24 * dt) % 24;
    },
    render() {
      const crankDeg = (crankRad * 180) / Math.PI;
      crankSpin.setAttribute('transform', 'rotate(' + crankDeg.toFixed(1) + ')');
      chainPath.setAttribute('stroke-dashoffset', chainOff.toFixed(1));
      turboL.setAttribute('transform', 'rotate(' + turboDeg.toFixed(1) + ')');
      turboR.setAttribute('transform', 'rotate(' + (-turboDeg).toFixed(1) + ')');

      const rpmDeg = -38 + rpmVal * 76;
      rpmNeedle.setAttribute('transform', 'rotate(' + rpmDeg.toFixed(1) + ',0,-120)');

      const banks = [
        { b: bankL, fireOff: 0 },
        { b: bankR, fireOff: Math.PI },
      ];
      for (let i = 0; i < banks.length; i++) {
        const b = banks[i].b;
        // Góc tay quay tương đối theo trục xi-lanh nghiêng
        const relA = crankRad - b.rad;
        const px = Math.sin(relA) * crankR;
        const py = -Math.cos(relA) * crankR;
        const wristY = py - Math.sqrt(Math.max(1, rodLen * rodLen - px * px));

        b.rod.setAttribute('x1', px.toFixed(1));
        b.rod.setAttribute('y1', py.toFixed(1));
        b.rod.setAttribute('x2', '0');
        b.rod.setAttribute('y2', (wristY + 8).toFixed(1));
        b.piston.setAttribute('transform', 'translate(0,' + wristY.toFixed(1) + ')');

        const camDeg = (crankDeg * 0.5).toFixed(1);
        b.c1Spin.setAttribute('transform', 'rotate(' + camDeg + ')');
        b.c2Spin.setAttribute('transform', 'rotate(' + camDeg + ')');

        const cyc = ((relA + banks[i].fireOff) % (TAU * 2) + TAU * 2) % (TAU * 2);
        const spOp = cyc < 0.55 ? (1 - cyc / 0.55) : 0;
        b.spark.setAttribute('opacity', spOp.toFixed(2));
        const exLift = cyc > Math.PI && cyc < TAU ? Math.sin(cyc - Math.PI) * 11 : 0;
        const inLift = cyc > TAU && cyc < TAU * 1.5 ? Math.sin(cyc - TAU) * 11 : 0;
        b.vEx.setAttribute('transform', 'translate(0,' + exLift.toFixed(1) + ')');
        b.vIn.setAttribute('transform', 'translate(0,' + inLift.toFixed(1) + ')');
      }
    },
  };
}

// ============================================================================
// 3. COMPOUND PLANETARY CLOCKWORK MACHINE (Hành tinh + Dây đai răng + Con trượt Scotch-Yoke)
// ============================================================================
function buildPlanetary(svg) {
  const root = svgEl('g', { class: 'mech-root' });
  const mod = 6.0;
  const zSun = 16;
  const zPlanet = 14;
  const zRing = zSun + 2 * zPlanet; // 44 răng

  const rSun = (zSun * mod) / 2;       // 48
  const rPlanet = (zPlanet * mod) / 2; // 42
  const rRing = (zRing * mod) / 2;     // 132
  const orbitR = rSun + rPlanet;       // 90

  // Khung sườn cơ khí toàn màn hình nối 3 cụm: Giảm tốc trái ↔ Hành tinh giữa ↔ Con trượt Scotch-Yoke phải
  root.appendChild(svgEl('g', { class: 'mech-frame' },
    '<rect class="v-fine" x="-350" y="-186" width="700" height="372" rx="22"/>' +
    '<path class="v-sub" d="M-336 -122 H-180 M-336 122 H-180 M180 -122 H336 M180 122 H336"/>' +
    screwSvg(-332, -168, 5, 25) + screwSvg(332, -168, 5, -35) +
    screwSvg(-332, 168, 5, -15) + screwSvg(332, 168, 5, 45)
  ));

  // Dây đai răng chuyển động bên TRÁI nối 2 puly trên-dưới
  const beltL = svgEl('path', {
    class: 'v-chain',
    d: 'M-292 -92 A38 38 0 0 1 -216 -92 L-204 86 A50 50 0 0 1 -304 86 Z',
  });
  root.appendChild(beltL);

  const pulLTop = svgEl('g', { transform: 'translate(-254,-92)' });
  const pulLTopSpin = svgEl('g', null, buildFineGear(16, 36, 4.2, 5, 'v-stroke', 'curved'));
  pulLTop.appendChild(pulLTopSpin);
  const pulLBot = svgEl('g', { transform: 'translate(-254,86)' });
  const pulLBotSpin = svgEl('g', null, buildFineGear(22, 48, 4.2, 6, 'v-accent-stroke', 'holes'));
  pulLBot.appendChild(pulLBotSpin);
  root.appendChild(pulLTop);
  root.appendChild(pulLBot);

  // Bên PHẢI: Cơ cấu tay quay - con trượt (Scotch-Yoke reciprocating actuator) có ray trượt chính xác
  const syGroup = svgEl('g', { transform: 'translate(256,0)' },
    '<path class="v-sub" d="M-48 -144 H48 M-48 -134 H48 M-48 134 H48 M-48 144 H48"/>' +
    '<line class="v-fine" x1="0" y1="-158" x2="0" y2="158"/>'
  );
  const syDisk = svgEl('g', null, buildFineGear(20, 48, 4.4, 5, 'v-stroke', 'holes'));
  const syPin = svgEl('circle', { class: 'v-solid v-warn-stroke', cx: 34, cy: 0, r: 6.5 });
  syDisk.appendChild(syPin);
  // Khung chữ T trượt lên xuống khớp chốt quay
  const syYoke = svgEl('g', null,
    '<rect class="v-solid v-accent-stroke" x="-44" y="-9" width="88" height="18" rx="4"/>' +
    '<path class="v-stroke" d="M0 -9 V-138 M0 9 V138"/>' +
    '<rect class="v-solid v-stroke" x="-16" y="-146" width="32" height="14" rx="2"/>' +
    '<rect class="v-solid v-stroke" x="-16" y="132" width="32" height="14" rx="2"/>'
  );
  syGroup.appendChild(syDisk);
  syGroup.appendChild(syYoke);
  root.appendChild(syGroup);

  // TRUNG TÂM: Vòng răng trong + Hệ bánh răng hành tinh 3 nhánh
  root.appendChild(svgEl('g', { class: 'mech-ring' },
    '<circle class="v-stroke" cx="0" cy="0" r="' + (rRing + 24).toFixed(1) + '"/>' +
    '<circle class="v-fine" cx="0" cy="0" r="' + (rRing + 16).toFixed(1) + '"/>' +
    '<path class="v-stroke" d="' + internalGearPath(zRing, rRing, mod) + '"/>' +
    screwSvg(0, -(rRing + 20), 4, 0) + screwSvg(0, rRing + 20, 4, 90) +
    screwSvg(-(rRing + 20), 0, 4, 45) + screwSvg(rRing + 20, 0, 4, -45)
  ));

  const carrier = svgEl('g', { class: 'mech-carrier' });
  let armPath = '';
  const planets = [];
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 - Math.PI / 2;
    const px = Math.cos(a) * orbitR;
    const py = Math.sin(a) * orbitR;
    armPath += 'M0 0 L' + px.toFixed(1) + ' ' + py.toFixed(1) + ' ';
    const pHolder = svgEl('g', { transform: 'translate(' + px.toFixed(1) + ',' + py.toFixed(1) + ')' });
    const pSpin = svgEl('g', null, buildFineGear(zPlanet, rPlanet, mod, 5, 'v-stroke', 'curved'));
    pHolder.appendChild(pSpin);
    carrier.appendChild(pHolder);
    planets.push(pSpin);
  }
  carrier.insertBefore(svgEl('path', { class: 'v-warn-stroke', d: armPath }), carrier.firstChild);
  root.appendChild(carrier);

  const sunSpin = svgEl('g', null, buildFineGear(zSun, rSun, mod, 5, 'v-accent-stroke', 'holes'));
  root.appendChild(sunSpin);

  svg.appendChild(root);

  let sunDeg = 0;
  let dir = 1;
  let boostT = 0;
  let beltOff = 0;

  return {
    viewW: 740,
    viewH: 410,
    interact() {
      dir = -dir;
      boostT = 1.8;
    },
    step(dt, cpu) {
      if (boostT > 0) boostT = Math.max(0, boostT - dt);
      const spd = (62 + (cpu || 20) * 0.9) * (boostT > 0 ? 2.5 : 1);
      sunDeg = (sunDeg + spd * dir * dt) % 36000;
      beltOff = (beltOff - spd * 0.45 * dir * dt) % 24;
    },
    render() {
      const carrierDeg = sunDeg * (zSun / (zSun + zRing));
      const planetRelDeg = -sunDeg * (zRing / (zSun + zRing)) * (zSun / zPlanet) + 12;

      sunSpin.setAttribute('transform', 'rotate(' + sunDeg.toFixed(1) + ')');
      carrier.setAttribute('transform', 'rotate(' + carrierDeg.toFixed(1) + ')');
      for (let i = 0; i < planets.length; i++) {
        planets[i].setAttribute('transform', 'rotate(' + planetRelDeg.toFixed(1) + ')');
      }

      // Dây đai răng & 2 puly trái
      beltL.setAttribute('stroke-dashoffset', beltOff.toFixed(1));
      pulLBotSpin.setAttribute('transform', 'rotate(' + (sunDeg * 0.55).toFixed(1) + ')');
      pulLTopSpin.setAttribute('transform', 'rotate(' + (sunDeg * 0.55 * (22 / 16)).toFixed(1) + ')');

      // Cơ cấu Scotch-Yoke phải trượt nhịp nhàng theo hình sin
      const syDeg = sunDeg * 0.65;
      const syRad = (syDeg * Math.PI) / 180;
      syDisk.setAttribute('transform', 'rotate(' + syDeg.toFixed(1) + ')');
      syYoke.setAttribute('transform', 'translate(0,' + (Math.sin(syRad) * 34).toFixed(1) + ')');
    },
  };
}

const BUILDERS = {
  tourbillon: buildTourbillon,
  engine: buildEngineCutaway,
  planetary: buildPlanetary,
};

/**
 * @param {HTMLElement} el
 * @param {object} scene
 * @param {{ fps?: number }} [opts]
 */
export function createMechanicalScene(el, scene, opts) {
  opts = opts || {};
  const fps = opts.fps || 45;
  const builder = BUILDERS[scene.kind] || buildTourbillon;

  el.classList.add('vss', 'vss--mech');

  const svg = svgEl('svg', {
    class: 'vss__svg',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
  });

  const mech = builder(svg);
  el.appendChild(svg);

  function onResize(w, h) {
    if (!w || !h) return;
    const aspect = w / h;
    let vw = mech.viewW;
    let vh = vw / aspect;
    if (vh < mech.viewH) {
      vh = mech.viewH;
      vw = vh * aspect;
    }
    svg.setAttribute('viewBox', (-vw / 2).toFixed(1) + ' ' + (-vh / 2).toFixed(1) + ' ' + vw.toFixed(1) + ' ' + vh.toFixed(1));
  }
  const stopResize = observeSize(el, onResize);

  let cpuLoad = 22;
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
    mech.step(dt, cpuLoad);
    mech.render();
  }

  mech.step(0.016, cpuLoad);
  mech.render();

  return {
    setCpu(v) { cpuLoad = clamp(Number(v) || 0, 0, 100); },
    interact() { mech.interact(); if (!running) mech.render(); },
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
      el.classList.remove('vss', 'vss--mech');
    },
  };
}
