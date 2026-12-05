// species.js — các loài cá + sinh vật của bể (SVG vẽ tay, nhiều màu, nhìn ngang, đầu bên PHẢI).
// Tab Bể cá cố ý KHÔNG theo phong cách tối giản / bảng màu chung của app (người dùng yêu cầu "giống thật").
// Gradient / clipPath dùng chung nằm trong DEFS (một <svg> ẩn của bể), cá chỉ tham chiếu url(#…).
// Hiệu năng: mỗi con cá là một lớp riêng chỉ đổi transform; gradient vẽ một lần khi dựng.

const OL = ' stroke="rgba(0,0,0,.35)" stroke-width="1.2" stroke-linejoin="round"';

function eye(cx, cy, r, iris) {
  return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#fff" stroke="rgba(0,0,0,.45)" stroke-width=".6"/>' +
    '<circle cx="' + (cx + r * 0.15).toFixed(2) + '" cy="' + cy + '" r="' + (r * 0.62).toFixed(2) + '" fill="' + iris + '"/>' +
    '<circle cx="' + (cx + r * 0.38).toFixed(2) + '" cy="' + (cy - r * 0.32).toFixed(2) + '" r="' + (r * 0.22).toFixed(2) +
    '" fill="#fff"/>';
}
const fin = (s) => '<g class="fish__fin">' + s + '</g>';

function lg(id, stops, horizontal) {
  return '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (horizontal ? 1 : 0) + '" y2="' + (horizontal ? 0 : 1) + '">' +
    stops.map((s) => '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' +
      (s[2] != null ? ' stop-opacity="' + s[2] + '"' : '') + '/>').join('') + '</linearGradient>';
}

// ---------------------------------------------------------------- thân các loài (dùng cả cho clipPath)
const B = {
  clown: 'M18 31C24 15 54 10 76 17C88 21 95 27 95 31C95 36 88 41 76 45C54 51 24 47 18 31Z',
  tang: 'M16 31C22 13 52 6 78 15C89 19 96 26 96 31C96 37 89 43 78 47C52 56 22 49 16 31Z',
  ytang: 'M20 40C22 20 44 8 66 14C78 18 88 28 96 36C97 38 97 42 96 44C88 52 78 62 66 66C44 72 22 60 20 40Z',
  tetra: 'M16 20C30 10 64 8 86 17C90 19 90 21 86 23C64 32 30 30 16 20Z',
  angel: 'M24 50C34 34 58 30 80 44C86 48 87 52 81 56C58 70 34 66 24 50Z',
  angelD: 'M40 38C44 20 52 6 60 1C61 16 63 30 68 37Z',
  angelA: 'M40 62C44 80 52 94 60 99C61 84 63 70 68 63Z',
  betta: 'M32 40C40 31 62 29 82 35C89 37 90 43 82 45C62 51 40 49 32 40Z',
  gold: 'M30 35C32 16 62 11 80 22C89 28 90 41 80 47C62 58 32 54 30 35Z',
  discus: 'M18 45C20 18 52 6 78 18C92 26 96 38 96 45C96 52 92 64 78 72C52 84 20 72 18 45Z',
  guppy: 'M28 25C36 18 62 16 84 22C89 24 89 27 84 29C62 34 36 32 28 25Z',
  butterfly: 'M18 42C20 18 48 6 70 14C80 18 86 26 92 34L98 38C98 40 98 42 96 44L92 46C86 56 78 64 68 68C46 76 20 66 18 42Z',
  puffer: 'M22 36C22 16 46 8 66 12C82 15 94 26 94 36C94 47 82 58 64 60C44 62 22 54 22 36Z',
  mandarin: 'M18 30C24 18 50 12 74 17C86 20 94 26 94 31C94 37 86 42 74 45C50 50 24 44 18 30Z',
};

export const DEFS =
  '<defs>' +
  lg('aqg-clown', [[0, '#ffb347'], [0.55, '#ff7a00'], [1, '#d94f00']]) +
  lg('aqg-clownFin', [[0, '#ff9a2e'], [1, '#c43e00']]) +
  lg('aqg-tang', [[0, '#5c9bff'], [0.5, '#1f56e0'], [1, '#0f2f8f']]) +
  lg('aqg-tangTail', [[0, '#ffe14d'], [1, '#f5b000']]) +
  lg('aqg-ytang', [[0, '#fff47e'], [0.5, '#ffd600'], [1, '#f2a900']]) +
  lg('aqg-ytangFin', [[0, '#ffe55c'], [1, '#e8a200']]) +
  lg('aqg-tetra', [[0, '#eef5f8', 0.95], [1, '#94a9b5', 0.9]]) +
  lg('aqg-neon', [[0, '#1f7bff'], [1, '#3ef6ff']], true) +
  lg('aqg-angel', [[0, '#f7fafc'], [0.6, '#c5d0d8'], [1, '#93a4b0']]) +
  lg('aqg-angelFin', [[0, '#e9eef2', 0.75], [1, '#a9b7c1', 0.55]]) +
  lg('aqg-betta', [[0, '#ff3d7f'], [0.5, '#b1124f'], [1, '#5b1a8f']]) +
  lg('aqg-bettaFin', [[0, '#3a1fa0', 0.8], [0.5, '#9c1aa6', 0.85], [1, '#ff1f6b', 0.9]], true) +
  lg('aqg-gold', [[0, '#ffd27a'], [0.5, '#ff9a3c'], [1, '#ff6a1f']]) +
  lg('aqg-goldTail', [[0, '#ffcc80', 0.45], [1, '#ff8a3c', 0.9]], true) +
  lg('aqg-discus', [[0, '#ff9a5c'], [0.5, '#e8501f'], [1, '#a8321a']]) +
  lg('aqg-guppy', [[0, '#e4e8cf'], [1, '#97a074']]) +
  lg('aqg-guppyTail', [[0, '#ff4081', 0.9], [0.5, '#7c4dff', 0.85], [1, '#00e5ff', 0.8]], true) +
  lg('aqg-butterfly', [[0, '#ffd21a'], [0.35, '#fff6c2'], [1, '#ffffff']], true) +
  lg('aqg-puffer', [[0, '#f9ef9f'], [1, '#d4bb5e']]) +
  lg('aqg-mandarin', [[0, '#1fb6ff'], [0.5, '#0a7fd6'], [1, '#064e9c']]) +
  lg('aqg-crab', [[0, '#ff7a5c'], [1, '#c62828']]) +
  lg('aqg-seahorse', [[0, '#ffd54f'], [1, '#ff8f00']], true) +
  lg('aqg-jelly', [[0, '#ffd3ec', 0.8], [1, '#ff7eb6', 0.35]]) +
  '<clipPath id="aqc-clown"><path d="' + B.clown + '"/></clipPath>' +
  '<clipPath id="aqc-tang"><path d="' + B.tang + '"/></clipPath>' +
  '<clipPath id="aqc-ytang"><path d="' + B.ytang + '"/></clipPath>' +
  '<clipPath id="aqc-tetra"><path d="' + B.tetra + '"/></clipPath>' +
  '<clipPath id="aqc-angel"><path d="' + B.angel + '"/><path d="' + B.angelD + '"/><path d="' + B.angelA + '"/></clipPath>' +
  '<clipPath id="aqc-betta"><path d="' + B.betta + '"/></clipPath>' +
  '<clipPath id="aqc-gold"><path d="' + B.gold + '"/></clipPath>' +
  '<clipPath id="aqc-discus"><path d="' + B.discus + '"/></clipPath>' +
  '<clipPath id="aqc-butterfly"><path d="' + B.butterfly + '"/></clipPath>' +
  '<clipPath id="aqc-puffer"><path d="' + B.puffer + '"/></clipPath>' +
  '<clipPath id="aqc-mandarin"><path d="' + B.mandarin + '"/></clipPath>' +
  '</defs>';

// ---------------------------------------------------------------- loài cá
// vb: [rộng, cao] viewBox · len: chiều dài so với cỡ cá chuẩn · speed: hệ số tốc độ · band: dải nước ưa thích
// (0 = mặt nước, 1 = đáy) · tail / body: SVG (đuôi nằm trong <g class="fish__tail"> để vẫy)
export const SPECIES = {
  clown: {
    name: 'Clownfish', vb: [100, 60], len: 0.72, speed: 0.9, band: [0.45, 0.95], home: 'anemone',
    tail: '<path d="M21 31C13 21 6 17 2 19C6 26 6 36 2 43C6 45 13 41 21 31Z" fill="url(#aqg-clownFin)"' + OL + '/>' +
      '<path d="M2 19C6 26 6 36 2 43" fill="none" stroke="#151515" stroke-width="2.2"/>',
    body: '<path d="M38 15C42 5 52 3 60 6C64 8 68 12 70 16Z" fill="url(#aqg-clownFin)"' + OL + '/>' +
      '<path d="M38 15C42 5 52 3 60 6C64 8 68 12 70 16" fill="none" stroke="#151515" stroke-width="1.8"/>' +
      '<path d="M44 46C48 55 56 57 62 52L64 45Z" fill="url(#aqg-clownFin)"' + OL + '/>' +
      '<path d="' + B.clown + '" fill="url(#aqg-clown)"' + OL + '/>' +
      '<g clip-path="url(#aqc-clown)">' +
      '<path d="M70 0C66 20 66 42 70 60L80 60C76 42 76 20 80 0Z" fill="#fff" stroke="#151515" stroke-width="2"/>' +
      '<path d="M44 0C40 20 40 42 44 60L55 60C51 42 51 20 55 0Z" fill="#fff" stroke="#151515" stroke-width="2"/>' +
      '<path d="M18 0C17 20 17 42 18 60L26 60C24 42 24 20 26 0Z" fill="#fff" stroke="#151515" stroke-width="2"/>' +
      '<path d="M30 40C50 46 70 46 90 38" stroke="rgba(255,255,255,.25)" stroke-width="3" fill="none"/></g>' +
      fin('<path d="M68 33C64 39 58 42 54 40C57 36 62 33 68 33Z" fill="url(#aqg-clownFin)"' + OL + '/>') +
      eye(84, 27, 3.4, '#1a1a1a') + '<path d="M94 33Q91 35 88 34" stroke="rgba(0,0,0,.5)" fill="none"/>',
  },
  tang: {
    name: 'Blue tang', vb: [100, 62], len: 1.0, speed: 1.15, band: [0.15, 0.7],
    tail: '<path d="M19 31L3 15C6 22 7 27 7 31C7 35 6 40 3 47Z" fill="url(#aqg-tangTail)"' + OL + '/>' +
      '<path d="M3 15L8 22M3 47L8 40" stroke="#111" stroke-width="2"/>',
    body: '<path d="M24 22C34 9 60 4 82 14L80 18C60 9 36 13 26 25Z" fill="#0d2a7a"' + OL + '/>' +
      '<path d="M30 42C44 53 64 55 80 47L78 44C62 50 44 48 32 39Z" fill="#0d2a7a"' + OL + '/>' +
      '<path d="' + B.tang + '" fill="url(#aqg-tang)"' + OL + '/>' +
      '<g clip-path="url(#aqc-tang)">' +
      '<path d="M26 21C42 12 66 13 84 20C72 24 60 28 52 33C62 33 72 35 80 40C66 46 44 44 30 37C40 33 44 28 26 21Z" fill="#0a1238"/>' +
      '<path d="M20 24L28 31L20 38Z" fill="#ffd51a"/></g>' +
      fin('<path d="M66 32C62 38 56 41 52 39C55 35 60 32 66 32Z" fill="#ffd51a" opacity=".9"/>') +
      eye(86, 26, 3.3, '#111'),
  },
  ytang: {
    name: 'Yellow tang', vb: [100, 80], len: 0.85, speed: 1.0, band: [0.2, 0.75],
    tail: '<path d="M22 40L6 28C9 35 9 45 6 52Z" fill="url(#aqg-ytangFin)"' + OL + '/>',
    body: '<path d="M28 26C34 6 56 0 70 12L66 17C54 8 40 12 32 30Z" fill="url(#aqg-ytangFin)"' + OL + '/>' +
      '<path d="M28 54C34 74 56 80 70 68L66 63C54 72 40 68 32 50Z" fill="url(#aqg-ytangFin)"' + OL + '/>' +
      '<path d="' + B.ytang + '" fill="url(#aqg-ytang)"' + OL + '/>' +
      '<g clip-path="url(#aqc-ytang)" stroke="rgba(255,255,255,.3)" stroke-width="1.4" fill="none">' +
      '<path d="M30 30C46 26 62 26 78 32M28 40C46 36 64 36 84 40M30 50C46 54 62 54 78 48"/></g>' +
      '<path d="M24 38l7 -2v5z" fill="#fff"/>' +
      fin('<path d="M70 44C66 50 60 52 56 50C59 46 64 44 70 44Z" fill="#ffe55c"' + OL + '/>') +
      eye(80, 34, 3.6, '#222'),
  },
  tetra: {
    name: 'Neon tetra', vb: [100, 40], len: 0.42, speed: 1.25, band: [0.1, 0.6], school: true,
    tail: '<path d="M18 20L4 11C7 16 7 24 4 29Z" fill="rgba(220,235,245,.55)"' + OL + '/>',
    body: '<path d="M48 11L54 4L59 11Z" fill="rgba(220,235,245,.6)"/>' +
      '<path d="' + B.tetra + '" fill="url(#aqg-tetra)"' + OL + '/>' +
      '<g clip-path="url(#aqc-tetra)"><path d="M14 22C30 27 46 29 60 27L60 21C44 23 30 22 14 22Z" fill="#ff2d55"/></g>' +
      '<path d="M26 18C48 13 68 13 84 17" stroke="url(#aqg-neon)" stroke-width="3.8" fill="none" stroke-linecap="round"/>' +
      eye(80, 18.5, 2.8, '#111'),
  },
  angel: {
    name: 'Angelfish', vb: [100, 100], len: 0.9, speed: 0.75, band: [0.2, 0.7],
    tail: '<path d="M27 50L8 34C11 44 11 56 8 66Z" fill="url(#aqg-angelFin)"' + OL + '/>',
    body: '<path d="' + B.angelD + '" fill="url(#aqg-angelFin)"' + OL + '/>' +
      '<path d="' + B.angelA + '" fill="url(#aqg-angelFin)"' + OL + '/>' +
      '<path d="M60 60C58 72 54 84 50 96M64 60C64 72 62 84 60 94" stroke="#c9d3da" stroke-width="1.4" fill="none"/>' +
      '<path d="' + B.angel + '" fill="url(#aqg-angel)"' + OL + '/>' +
      '<g clip-path="url(#aqc-angel)"><path d="M46 0V100" stroke="#1d1d1d" stroke-width="5"/>' +
      '<path d="M62 0V100" stroke="#1d1d1d" stroke-width="4"/><path d="M76 30V70" stroke="#2b2b2b" stroke-width="3"/></g>' +
      eye(78, 47, 3.4, '#b71c1c'),
  },
  betta: {
    name: 'Betta', vb: [100, 80], len: 0.85, speed: 0.65, band: [0.05, 0.45],
    tail: '<path d="M34 40C20 16 8 6 2 10C6 26 3 52 2 70C10 74 22 62 34 40Z" fill="url(#aqg-bettaFin)"/>' +
      '<path d="M30 40L6 14M30 40L4 30M30 40L4 48M30 40L6 64" stroke="rgba(255,255,255,.2)" stroke-width="1" fill="none"/>',
    body: '<path d="M44 34C46 20 56 12 70 14L66 33Z" fill="url(#aqg-bettaFin)"/>' +
      '<path d="M38 46C40 62 50 76 66 76C62 64 62 54 70 47Z" fill="url(#aqg-bettaFin)"/>' +
      '<path d="' + B.betta + '" fill="url(#aqg-betta)"' + OL + '/>' +
      '<g clip-path="url(#aqc-betta)"><path d="M40 37C54 34 68 34 84 38" stroke="rgba(120,200,255,.35)" stroke-width="2" fill="none"/></g>' +
      fin('<path d="M70 42C66 48 60 50 58 48C60 45 64 42 70 42Z" fill="#ff5c9a" opacity=".85"/>') +
      eye(80, 38, 2.8, '#111'),
  },
  gold: {
    name: 'Goldfish', vb: [100, 70], len: 0.85, speed: 0.8, band: [0.1, 0.85],
    tail: '<path d="M32 35C18 14 6 10 2 16C10 26 10 32 6 35C10 38 10 44 2 54C6 60 18 56 32 35Z" fill="url(#aqg-goldTail)"/>' +
      '<path d="M28 35L6 18M28 35L4 52M28 35L8 35" stroke="rgba(255,255,255,.25)" stroke-width="1" fill="none"/>',
    body: '<path d="M46 16C50 6 60 4 68 10L66 19Z" fill="url(#aqg-goldTail)"/>' +
      '<path d="M50 52C52 60 58 62 62 58L62 51Z" fill="url(#aqg-goldTail)"/>' +
      '<path d="' + B.gold + '" fill="url(#aqg-gold)"' + OL + '/>' +
      '<g clip-path="url(#aqc-gold)" stroke="rgba(255,255,255,.22)" stroke-width="1" fill="none">' +
      '<path d="M40 22a6 6 0 0 1 0 12M50 18a6 6 0 0 1 0 12M60 18a6 6 0 0 1 0 12M45 30a6 6 0 0 1 0 12M55 30a6 6 0 0 1 0 12' +
      'M65 30a6 6 0 0 1 0 12M50 42a6 6 0 0 1 0 10M60 42a6 6 0 0 1 0 10"/>' +
      '<path d="M40 46C52 52 66 52 78 45" stroke="rgba(255,240,200,.55)" stroke-width="3"/></g>' +
      fin('<path d="M70 40C66 46 60 48 57 46C60 42 64 40 70 40Z" fill="#ffb066"' + OL + '/>') +
      eye(80, 29, 3.8, '#222'),
  },
  discus: {
    name: 'Discus', vb: [100, 90], len: 0.95, speed: 0.6, band: [0.25, 0.8],
    tail: '<path d="M20 45L6 35C8 42 8 48 6 55Z" fill="#c2491f"' + OL + '/>',
    body: '<path d="' + B.discus + '" fill="url(#aqg-discus)"' + OL + '/>' +
      '<g clip-path="url(#aqc-discus)" fill="none">' +
      '<path d="M18 30C34 26 44 34 58 28S84 26 94 32M16 42C34 38 44 46 60 40S86 38 98 44M18 54C34 50 44 58 60 52S84 50 96 56' +
      'M24 66C40 62 50 70 64 64S82 62 90 66M30 20C44 16 54 22 66 18" stroke="#4dd0e1" stroke-width="2.4"/>' +
      '<path d="M38 0V90M58 0V90M76 0V90" stroke="rgba(60,20,10,.25)" stroke-width="3"/></g>' +
      fin('<path d="M74 50C70 56 64 58 61 56C64 52 68 50 74 50Z" fill="#ff8a50" opacity=".9"/>') +
      eye(84, 40, 3.4, '#d32f2f'),
  },
  guppy: {
    name: 'Guppy', vb: [100, 50], len: 0.5, speed: 1.1, band: [0.05, 0.55],
    tail: '<path d="M30 25C20 8 8 2 2 6C6 16 6 34 2 44C8 48 20 42 30 25Z" fill="url(#aqg-guppyTail)"/>' +
      '<circle cx="12" cy="18" r="2" fill="#111" opacity=".55"/><circle cx="10" cy="32" r="2.4" fill="#111" opacity=".5"/>' +
      '<circle cx="18" cy="26" r="1.6" fill="#fff" opacity=".6"/>',
    body: '<path d="M50 19L58 10L64 19Z" fill="#ff4081" opacity=".8"/>' +
      '<path d="' + B.guppy + '" fill="url(#aqg-guppy)"' + OL + '/>' + eye(80, 24, 2.6, '#111'),
  },
  butterfly: {
    name: 'Butterflyfish', vb: [100, 80], len: 0.8, speed: 0.85, band: [0.3, 0.85],
    tail: '<path d="M20 42L6 32C8 38 8 46 6 52Z" fill="#fff6c2"' + OL + '/>',
    body: '<path d="M26 26C34 10 52 4 66 10L62 16C50 12 38 16 30 30Z" fill="#ffd21a"' + OL + '/>' +
      '<path d="M26 58C34 74 52 78 66 72L62 66C50 70 38 66 30 54Z" fill="#ffd21a"' + OL + '/>' +
      '<path d="' + B.butterfly + '" fill="url(#aqg-butterfly)"' + OL + '/>' +
      '<g clip-path="url(#aqc-butterfly)"><path d="M80 0L72 80H81L89 0Z" fill="#111"/>' +
      '<path d="M30 30L60 60M38 22L70 54M48 18L76 46M26 44L48 66" stroke="rgba(120,90,0,.3)" stroke-width="1.5"/></g>' +
      '<circle cx="33" cy="34" r="5" fill="#111" stroke="#fff" stroke-width="1.6"/>' +
      eye(85, 37, 3, '#111'),
  },
  puffer: {
    name: 'Pufferfish', vb: [100, 70], len: 0.8, speed: 0.55, band: [0.4, 0.95], puffer: true,
    tail: '<path d="M24 36L10 28C12 33 12 39 10 44Z" fill="#d4bb5e"' + OL + '/>',
    body: '<path d="M34 16L40 8L46 15Z" fill="#d4bb5e"/>' +
      '<path d="' + B.puffer + '" fill="url(#aqg-puffer)"' + OL + '/>' +
      '<g clip-path="url(#aqc-puffer)"><path d="M18 44C40 50 70 52 98 42V70H18Z" fill="#fbf8e8"/>' +
      '<g fill="#7a5a2a" opacity=".7"><circle cx="40" cy="22" r="2.2"/><circle cx="50" cy="18" r="1.8"/><circle cx="60" cy="22" r="2.4"/>' +
      '<circle cx="46" cy="30" r="2"/><circle cx="56" cy="32" r="1.6"/><circle cx="68" cy="28" r="2"/><circle cx="34" cy="32" r="1.8"/>' +
      '<circle cx="74" cy="20" r="1.6"/><circle cx="62" cy="38" r="1.8"/><circle cx="40" cy="40" r="1.6"/></g></g>' +
      fin('<path d="M72 38C68 44 62 46 59 44C62 40 66 38 72 38Z" fill="#e8d27a"' + OL + '/>') +
      eye(80, 28, 4.6, '#1b5e20') + '<path d="M94 38Q91 40 88 39" stroke="rgba(0,0,0,.5)" fill="none"/>',
  },
  mandarin: {
    name: 'Mandarinfish', vb: [100, 60], len: 0.6, speed: 0.7, band: [0.6, 0.98],
    tail: '<path d="M21 30L5 20C8 26 8 34 5 40Z" fill="#ff7a1a"' + OL + '/>',
    body: '<path d="M40 18C44 6 56 4 64 12L60 18Z" fill="#ff7a1a"' + OL + '/>' +
      '<path d="' + B.mandarin + '" fill="url(#aqg-mandarin)"' + OL + '/>' +
      '<g clip-path="url(#aqc-mandarin)" fill="none" stroke="#ff8a1f" stroke-width="2.6">' +
      '<path d="M24 26C34 20 40 34 50 26S66 20 76 26M22 36C34 30 40 44 52 36S68 30 84 36M30 44C40 40 50 48 62 42"/></g>' +
      fin('<path d="M66 32C62 38 56 41 52 39C55 35 60 32 66 32Z" fill="#ffb347" opacity=".9"/>') +
      eye(84, 26, 3.2, '#e65100'),
  },
};

/** Thứ tự thêm cá đơn khi bể đủ rộng (tetra / guppy bơi theo đàn, thêm riêng) */
export const SOLO_ORDER = ['clown', 'tang', 'ytang', 'angel', 'gold', 'clown', 'betta', 'discus', 'butterfly',
  'puffer', 'mandarin', 'tang', 'angel', 'ytang', 'gold'];

export function fishSvg(key) {
  const s = SPECIES[key];
  return '<svg class="fish__svg" viewBox="0 0 ' + s.vb[0] + ' ' + s.vb[1] + '" aria-hidden="true" focusable="false">' +
    '<g class="fish__tail">' + s.tail + '</g>' + s.body + '</svg>';
}

// ---------------------------------------------------------------- sinh vật khác
export const CRAB = {
  vb: [80, 50],
  svg: '<svg class="crab__svg" viewBox="0 0 80 50" aria-hidden="true" focusable="false">' +
    '<g class="crab__legs"><path d="M26 34L14 39L7 47M27 37L17 44L13 50M30 39L24 46L22 50" stroke="#c62828" stroke-width="2.6" ' +
    'fill="none" stroke-linecap="round"/></g>' +
    '<g class="crab__legs crab__legs--r"><path d="M54 34L66 39L73 47M53 37L63 44L67 50M50 39L56 46L58 50" stroke="#c62828" ' +
    'stroke-width="2.6" fill="none" stroke-linecap="round"/></g>' +
    '<path d="M24 27C15 22 8 15 10 8C13 9 16 13 18 16C18 10 22 8 25 11C26 17 26 22 24 27Z" fill="url(#aqg-crab)"' + OL + '/>' +
    '<path d="M56 27C65 22 72 15 70 8C67 9 64 13 62 16C62 10 58 8 55 11C54 17 54 22 56 27Z" fill="url(#aqg-crab)"' + OL + '/>' +
    '<path d="M34 21V13M46 21V13" stroke="#b71c1c" stroke-width="2"/>' +
    '<ellipse cx="40" cy="30" rx="20" ry="12" fill="url(#aqg-crab)"' + OL + '/>' +
    '<path d="M26 28C34 24 46 24 54 28" stroke="rgba(255,255,255,.3)" stroke-width="2" fill="none"/>' +
    '<circle cx="34" cy="12" r="2.6" fill="#111"/><circle cx="46" cy="12" r="2.6" fill="#111"/>' +
    '<circle cx="34.8" cy="11.2" r=".8" fill="#fff"/><circle cx="46.8" cy="11.2" r=".8" fill="#fff"/></svg>',
};

export const SEAHORSE = {
  vb: [50, 100],
  svg: '<svg class="seahorse__svg" viewBox="0 0 50 100" aria-hidden="true" focusable="false">' +
    fin('<path d="M23 40C14 42 12 52 19 56C21 51 23 47 25 44Z" fill="rgba(255,230,140,.75)"/>') +
    '<path d="M28 6C36 2 44 8 42 14L50 16C51 18 50 20 48 20L41 20C40 26 36 30 34 32C42 38 44 50 38 60C34 66 30 68 28 74' +
    'L24 72C24 64 30 58 30 50C30 42 24 38 22 30C20 22 20 10 28 6Z" fill="url(#aqg-seahorse)"' + OL + '/>' +
    '<path d="M26 73C24 82 26 90 32 90C37 90 38 84 34 82C31 81 30 84 32 85" stroke="url(#aqg-seahorse)" stroke-width="4" ' +
    'fill="none" stroke-linecap="round"/>' +
    '<path d="M27 36L33 34M27 42L35 40M28 48L37 47M28 54L36 55M27 60L33 62M26 66L31 68M22 14L26 16M22 22L27 22M23 28L28 27" ' +
    'stroke="rgba(150,70,0,.45)" stroke-width="1.4"/>' +
    '<path d="M26 4L28 0L30 5" fill="#ffb300"/>' + eye(36, 12, 2.6, '#3e2723') + '</svg>',
};

export const JELLY = {
  vb: [60, 100],
  svg: '<svg class="jelly__svg" viewBox="0 0 60 100" aria-hidden="true" focusable="false">' +
    '<g class="jelly__tent"><path d="M14 34C10 50 18 62 12 80M24 35C22 54 30 66 24 92M36 35C38 54 30 66 36 90M46 34C50 50 42 64 48 82" ' +
    'stroke="rgba(255,170,210,.65)" stroke-width="1.4" fill="none"/>' +
    '<path d="M26 34C24 48 34 52 30 66M34 34C36 46 28 54 32 64" stroke="rgba(255,120,180,.6)" stroke-width="3.4" fill="none" ' +
    'stroke-linecap="round"/></g>' +
    '<g class="jelly__bell"><path d="M6 34C6 14 18 4 30 4C42 4 54 14 54 34C48 36 42 32 36 35C30 32 24 36 18 33C14 36 10 36 6 34Z" ' +
    'fill="url(#aqg-jelly)" stroke="rgba(255,190,225,.9)" stroke-width="1"/>' +
    '<path d="M16 22C20 13 38 12 44 20" stroke="rgba(255,255,255,.45)" stroke-width="3" fill="none" stroke-linecap="round"/>' +
    '<path d="M22 28C26 24 34 24 38 28" stroke="rgba(255,120,190,.6)" stroke-width="2" fill="none"/></g></svg>',
};
