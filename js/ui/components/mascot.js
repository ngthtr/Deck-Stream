// mascot.js — robot line-art bằng SVG. Trạng thái = class CSS trên phần tử gốc,
// mỗi trạng thái có hoạt cảnh keyframes riêng (xem phần "Linh vật" trong components.css).
// Thứ tự ưu tiên (UI tự suy ra): offline > timerDone > hot > video > music > idle.

import { CONFIG } from '../../config.js';

export const MASCOT_STATES = ['idle', 'music', 'video', 'hot', 'timerDone', 'offline'];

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
  // ---- thân robot
  '<g class="m-all">' +
  '<g class="m-legs"><path d="M88 162v16h-9M112 162v16h9"/></g>' +
  '<g class="m-legs-sit"><path d="M86 162h-18v6M114 162h18v6"/></g>' +
  '<g class="m-arm-l"><path d="M70 128q-14 6-17 22"/></g>' +
  '<g class="m-arm-r"><path d="M130 128q14 6 17 22"/>' +
  '<g class="m-prop m-fan"><path class="m-solid" d="M147 150l-16-24a30 30 0 0 1 30-6z"/><path d="M147 150l-8-27M147 150l4-29"/></g>' +
  '</g>' +
  '<g class="m-body"><rect class="m-solid" x="70" y="116" width="60" height="46" rx="11"/><path d="M89 132h22M89 141h13"/></g>' +
  '<g class="m-head">' +
  '<path d="M100 52V40"/><circle class="m-light" cx="100" cy="34" r="5.5"/>' +
  '<rect class="m-solid" x="62" y="52" width="76" height="58" rx="17"/>' +
  '<path d="M100 110v6"/>' +
  '<g class="m-eyes"><circle class="m-eye" cx="84" cy="80" r="6.5"/><circle class="m-eye" cx="116" cy="80" r="6.5"/></g>' +
  '<path class="m-eyes-closed" d="M77 81q7 5 14 0M109 81q7 5 14 0"/>' +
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
    get state() {
      return state;
    },
  };
}

/**
 * Suy ra trạng thái linh vật + dòng mô tả từ state của store.
 * @returns {{state:string, caption:string}}
 */
export function deriveMascot(s) {
  const forced = s.local && s.local.mascotOverride;
  const m = s.media;
  const t = s.timer;
  const st = s.stats;
  const temp = st && st.cpu ? st.cpu.temp : null;
  const playing = !!(m && m.available && m.state === 'playing');

  let state = 'idle';
  if (s.conn.status !== 'online') state = 'offline';
  else if (t && t.state === 'done') state = 'timerDone';
  else if (temp != null && temp >= CONFIG.thresholds.cpuTemp.warn) state = 'hot';
  else if (playing && m.kind === 'video') state = 'video';
  else if (playing) state = 'music';
  if (forced) state = forced;

  let caption;
  switch (state) {
    case 'offline':
      caption = s.conn.status === 'connecting' ? 'Looking for PC…' : 'Lost connection to PC';
      break;
    case 'timerDone':
      caption = "Time's up!";
      break;
    case 'hot':
      caption = 'CPU is hot' + (temp != null ? ': ' + Math.round(temp) + '°C' : '');
      break;
    case 'video':
      caption = 'Watching' + (m && m.source ? ' on ' + m.source : ' a video');
      break;
    case 'music':
      caption = 'Listening' + (m && m.title ? ': ' + m.title : ' to music');
      break;
    default:
      caption = 'PC is resting';
  }
  return { state, caption };
}
