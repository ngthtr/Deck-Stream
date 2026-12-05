// mascot.js — robot line-art bằng SVG. Trạng thái = class CSS trên phần tử gốc,
// mỗi trạng thái có hoạt cảnh keyframes riêng (xem phần "Linh vật" trong components.css).
// Thứ tự ưu tiên: offline > timerDone > hot > lowBattery > birthday > video > music > busy >
//                 rain > snow > sunny > night > idle.
// Hỗ trợ tương tác chạm (.is-happy): nhảy vui, cười tít mắt (^ ^), bắn tim / sao + câu chào theo ngữ cảnh.

import { CONFIG } from '../../config.js';
import { getBirthdays } from '../../calendar/birthdays.js';
import { upcoming } from '../../calendar/events.js';

export const MASCOT_STATES = [
  'idle', 'music', 'video', 'hot', 'timerDone', 'offline',
  'lowBattery', 'birthday', 'busy', 'rain', 'snow', 'sunny', 'night',
];

const SVG =
  '<svg class="mascot__svg" viewBox="14 12 176 176" aria-hidden="true" focusable="false">' +
  // ---- đạo cụ phía sau
  '<g class="m-prop m-heat">' +
  '<path d="M78 30q-4-5 0-10t0-10"/><path d="M100 24q-4-5 0-10t0-10"/><path d="M122 30q-4-5 0-10t0-10"/>' +
  '</g>' +
  '<g class="m-prop m-zzz">' +
  '<text class="m-txt m-z m-z1" x="140" y="56" font-size="16">z</text>' +
  '<text class="m-txt m-z m-z2" x="140" y="56" font-size="21">z</text>' +
  '<text class="m-txt m-z m-z3" x="140" y="56" font-size="26">Z</text>' +
  '</g>' +
  '<g class="m-prop m-notes">' +
  '<g class="m-note m-note1"><path d="M40 70V52l11 3"/><ellipse class="m-dot" cx="36.5" cy="70" rx="4.5" ry="3.6"/></g>' +
  '<g class="m-note m-note2"><path d="M160 62V44l11 3"/><ellipse class="m-dot" cx="156.5" cy="62" rx="4.5" ry="3.6"/></g>' +
  '</g>' +
  '<g class="m-prop m-question"><text class="m-txt" x="146" y="44" font-size="32">?</text></g>' +
  // ---- đạo cụ mới: mưa (giọt rơi), tuyết, nắng, trăng đêm, pháo giấy sinh nhật, tia làm việc, pin yếu, tim khi chạm
  '<g class="m-prop m-rain">' +
  '<path class="m-rdrop m-r1" d="M36 36l-4 12"/><path class="m-rdrop m-r2" d="M56 26l-4 12"/>' +
  '<path class="m-rdrop m-r3" d="M150 30l-4 12"/><path class="m-rdrop m-r4" d="M168 44l-4 12"/>' +
  '</g>' +
  '<g class="m-prop m-snow">' +
  '<circle class="m-dot m-flake m-f1" cx="42" cy="36" r="3.5"/><circle class="m-dot m-flake m-f2" cx="68" cy="24" r="2.8"/>' +
  '<circle class="m-dot m-flake m-f3" cx="146" cy="32" r="3.5"/><circle class="m-dot m-flake m-f4" cx="164" cy="52" r="2.8"/>' +
  '</g>' +
  '<g class="m-prop m-sun">' +
  '<circle cx="156" cy="38" r="10"/><path d="M156 21v-5M156 60v-5M139 38h-5M178 38h-5M144 26l-3.5-3.5M171.5 53.5L168 50M168 26l3.5-3.5M140.5 53.5L144 50"/>' +
  '</g>' +
  '<g class="m-prop m-moon">' +
  '<path d="M154 28a14 14 0 1 0 14 18 11 11 0 1 1-14-18z"/>' +
  '<path class="m-star" d="M44 42l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>' +
  '</g>' +
  '<g class="m-prop m-confetti">' +
  '<circle class="m-dot m-cf m-cf1" cx="44" cy="48" r="3.5"/><rect class="m-dot m-cf m-cf2" x="152" y="42" width="6" height="6" rx="1"/>' +
  '<path class="m-cf m-cf3" d="M54 32l6 4"/><path class="m-cf m-cf4" d="M144 28l-6 5"/>' +
  '</g>' +
  '<g class="m-prop m-sparks">' +
  '<path class="m-sp m-sp1" d="M46 58l8-10h-5l6-9"/><path class="m-sp m-sp2" d="M154 54l8-10h-5l6-9"/>' +
  '</g>' +
  '<g class="m-prop m-lowbat">' +
  '<rect class="m-solid" x="138" y="30" width="28" height="16" rx="3"/><path d="M169 35v6"/>' +
  '<rect class="m-batbar" x="142" y="34" width="6" height="8" rx="1"/>' +
  '</g>' +
  '<g class="m-prop m-hearts">' +
  '<text class="m-txt m-ht m-ht1" x="42" y="58" font-size="18">♥</text>' +
  '<text class="m-txt m-ht m-ht2" x="146" y="54" font-size="20">✦</text>' +
  '</g>' +
  // ---- thân robot
  '<g class="m-all">' +
  '<g class="m-legs"><path d="M88 162v16h-9M112 162v16h9"/></g>' +
  '<g class="m-legs-sit"><path d="M86 162h-18v6M114 162h18v6"/></g>' +
  '<g class="m-arm-l"><path d="M70 128q-14 6-17 22"/></g>' +
  '<g class="m-arm-r"><path d="M130 128q14 6 17 22"/>' +
  '<g class="m-prop m-fan"><path class="m-solid" d="M147 150l-16-24a30 30 0 0 1 30-6z"/><path d="M147 150l-8-27M147 150l4-29"/></g>' +
  '<g class="m-prop m-umbrella"><path d="M147 150V88"/><path class="m-solid" d="M114 90a34 24 0 0 1 66 0z"/></g>' +
  '</g>' +
  '<g class="m-body"><rect class="m-solid" x="70" y="116" width="60" height="46" rx="11"/><path d="M89 132h22M89 141h13"/></g>' +
  '<g class="m-head">' +
  '<path class="m-ant" d="M100 52V40"/><circle class="m-light" cx="100" cy="34" r="5.5"/>' +
  '<g class="m-prop m-partyhat"><path class="m-solid" d="M82 54L100 18l18 36z"/><circle class="m-light" cx="100" cy="17" r="4.5"/></g>' +
  '<rect class="m-solid" x="62" y="52" width="76" height="58" rx="17"/>' +
  '<path d="M100 110v6"/>' +
  '<g class="m-eyes"><circle class="m-eye" cx="84" cy="80" r="6.5"/><circle class="m-eye" cx="116" cy="80" r="6.5"/></g>' +
  '<path class="m-eyes-closed" d="M77 81q7 5 14 0M109 81q7 5 14 0"/>' +
  '<path class="m-eyes-happy" d="M77 82q7-7 14 0M109 82q7-7 14 0"/>' +
  '<g class="m-prop m-shades"><rect class="m-eye" x="71" y="73" width="24" height="14" rx="4"/><rect class="m-eye" x="105" y="73" width="24" height="14" rx="4"/><path d="M95 79h10"/></g>' +
  '<path class="m-mouth m-mouth-smile" d="M92 96q8 6 16 0"/>' +
  '<path class="m-mouth m-mouth-sad" d="M92 100q8-6 16 0"/>' +
  '<ellipse class="m-mouth m-mouth-o" cx="100" cy="98" rx="4" ry="5"/>' +
  '<path class="m-mouth m-mouth-chew" d="M93 98h14"/>' +
  '<g class="m-prop m-headphones"><path d="M57 80v-8a43 34 0 0 1 86 0v8"/>' +
  '<rect class="m-solid" x="51" y="67" width="12" height="26" rx="5"/><rect class="m-solid" x="137" y="67" width="12" height="26" rx="5"/></g>' +
  '<g class="m-prop m-sweat"><path class="m-drop" d="M146 60q6 9 0 13q-6-4 0-13z"/></g>' +
  '</g>' +
  '<g class="m-prop m-popcorn">' +
  '<circle class="m-solid m-kernel" cx="100" cy="122" r="5"/>' +
  '<circle class="m-solid" cx="87" cy="128" r="6"/><circle class="m-solid" cx="97" cy="125" r="6"/>' +
  '<circle class="m-solid" cx="107" cy="126" r="6"/><circle class="m-solid" cx="115" cy="129" r="5.5"/>' +
  '<path class="m-solid" d="M80 131h40l-6 34H86z"/><path d="M93 131l1.5 34M107 131l-1.5 34"/>' +
  '</g>' +
  '</g>' +
  // ---- chuông (hết giờ)
  '<g class="m-prop m-bell">' +
  '<g class="m-bell-body"><path class="m-solid" d="M148 74v-9a11 11 0 0 1 22 0v9l4 4h-30z"/><path d="M156 82a3 3 0 0 0 6 0M159 54v-3"/></g>' +
  '<path class="m-ring-lines" d="M178 56l6-4M180 67h7M140 56l-6-4"/>' +
  '</g>' +
  '</svg>';

/**
 * @param {HTMLElement} container
 */
export function createMascot(container) {
  container.classList.add('mascot');
  container.innerHTML = SVG;
  let state = null;
  let happyTimer = 0;

  return {
    /** @param {string} s một trong MASCOT_STATES */
    setState(s) {
      if (MASCOT_STATES.indexOf(s) < 0) s = 'idle';
      if (s === state) return;
      if (state) container.classList.remove('is-' + state);
      state = s;
      container.classList.add('is-' + s);
      container.setAttribute('data-state', s);
    },
    /** Phản ứng vui khi người dùng chạm vào linh vật (kéo dài ms). */
    poke(ms) {
      clearTimeout(happyTimer);
      container.classList.remove('is-happy');
      void container.offsetWidth; // khởi động lại animation nhảy
      container.classList.add('is-happy');
      happyTimer = setTimeout(() => container.classList.remove('is-happy'), ms || 1800);
    },
    get state() {
      return state;
    },
  };
}

function todayBirthday() {
  try {
    const evs = upcoming(new Date(), getBirthdays(), 3);
    const b = evs.find((e) => e.kind === 'birthday' && e.days === 0);
    return b ? b.name : null;
  } catch (e) {
    return null;
  }
}

/**
 * Suy ra trạng thái linh vật + dòng mô tả từ state của store (+ sinh nhật, thời tiết, pin, giờ).
 * @returns {{state:string, caption:string}}
 */
export function deriveMascot(s) {
  const forced = s.local && s.local.mascotOverride;
  const m = s.media;
  const t = s.timer;
  const st = s.stats;
  const wx = s.weather;
  const temp = st && st.cpu ? st.cpu.temp : null;
  const cpuLoad = st && st.cpu ? st.cpu.load : 0;
  const gpuLoad = st && st.gpu ? st.gpu.load : 0;
  const bat = st && st.battery ? st.battery : null;
  const playing = !!(m && m.available && m.state === 'playing');
  const wxFresh = !!(wx && wx.tempC != null && Date.now() / 1000 - (wx.updatedAt || 0) < 3 * 3600);
  const wxIcon = wxFresh ? (wx.icon || '') : '';
  const bday = todayBirthday();
  const hour = new Date().getHours();

  let state = 'idle';
  if (s.conn.status !== 'online') state = 'offline';
  else if (t && t.state === 'done') state = 'timerDone';
  else if (temp != null && temp >= CONFIG.thresholds.cpuTemp.warn) state = 'hot';
  else if (bat && !bat.charging && bat.pct <= 15) state = 'lowBattery';
  else if (bday) state = 'birthday';
  else if (playing && m.kind === 'video') state = 'video';
  else if (playing) state = 'music';
  else if (cpuLoad >= 70 || gpuLoad >= 70) state = 'busy';
  else if (wxIcon === 'rain' || wxIcon === 'drizzle' || wxIcon === 'storm') state = 'rain';
  else if (wxIcon === 'snow') state = 'snow';
  else if ((wxIcon === 'sun' || wxIcon === 'cloud-sun') && hour >= 6 && hour < 19) state = 'sunny';
  else if (hour >= 23 || hour < 5) state = 'night';
  if (forced) state = forced;

  let caption;
  switch (state) {
    case 'offline':
      caption = s.conn.status === 'connecting' ? 'Looking for PC…' : 'Lost connection to PC';
      break;
    case 'timerDone':
      caption = t && t.pomodoro
        ? t.pomodoro.phase === 'focus' ? 'Focus done — take a break' : "Break's over — back to focus"
        : "Time's up!";
      break;
    case 'hot':
      caption = 'CPU is hot' + (temp != null ? ': ' + Math.round(temp) + '°C' : '');
      break;
    case 'lowBattery':
      caption = 'Low battery: ' + (bat ? bat.pct + '%' : 'plug in');
      break;
    case 'birthday':
      caption = 'Happy Birthday' + (bday ? ', ' + bday + '!' : '!');
      break;
    case 'video':
      caption = 'Watching' + (m && m.source ? ' on ' + m.source : ' a video');
      break;
    case 'music':
      caption = 'Listening' + (m && m.title ? ': ' + m.title : ' to music');
      break;
    case 'busy':
      caption = 'Working hard (' + Math.max(cpuLoad || 0, gpuLoad || 0) + '%)';
      break;
    case 'rain':
      caption = (wx && wx.desc ? wx.desc : 'Rainy') + (wxFresh ? ' · ' + wx.tempC + '°C' : '');
      break;
    case 'snow':
      caption = 'Snowing' + (wxFresh ? ' · ' + wx.tempC + '°C' : '');
      break;
    case 'sunny':
      caption = (wx && wx.desc ? wx.desc : 'Sunny') + (wxFresh ? ' · ' + wx.tempC + '°C' : '');
      break;
    case 'night':
      caption = 'Late night — time to rest';
      break;
    default:
      caption = 'PC is resting';
  }
  return { state, caption };
}

/** Câu phản hồi vui khi người dùng chạm vào linh vật. */
export function pokeMessage(s, idx) {
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning!' : h < 18 ? 'Good afternoon!' : h < 22 ? 'Good evening!' : 'Still up?';
  const pool = [
    greet,
    'Hey there!',
    'Don’t forget water!',
    'Stretch your shoulders!',
    'Doing great!',
  ];
  const wx = s && s.weather;
  if (wx && wx.tempC != null) pool.push('Outside: ' + wx.tempC + '°C');
  return pool[idx % pool.length];
}
