// protocol.js — hằng số loại message / command + JSDoc typedef.
// Mô tả đầy đủ: docs/protocol.md. File này KHÔNG phụ thuộc UI hay nguồn dữ liệu.

export const PROTOCOL_VERSION = 1;

/** Loại message */
export const MSG = Object.freeze({
  HELLO: 'hello',
  STATS: 'stats',
  MEDIA: 'media',
  AUDIO: 'audio',
  TIMER: 'timer',
  WEATHER: 'weather', // thời tiết nơi đặt PC (server lấy từ Open-Meteo, ~15 phút/lần)
  VIZ: 'viz', // sóng âm: { bands: number[0–100] } ~25 lần/giây, chỉ gửi khi điện thoại đăng ký
  LYRICS: 'lyrics', // lời bài hát: { title, source, lines: [[giây, câu], ...] } — lines rỗng = không có lời
  ANDROID: 'android', // thiết bị Android nối với PC (adb): { available, error, fastboot, devices[] } — chỉ khi đã đăng ký
  ANDROID_JOB: 'androidJob', // tiến độ / kết quả một lệnh đồng loạt: { id, op, arg, at, done, results[] }
  AI_USAGE: 'aiUsage', // mức dùng AI trên PC (Claude Code, Copilot CLI) — chỉ khi đã đăng ký, xem AiUsageMsg
  KEYS: 'keys', // tốc độ gõ: { n } số lần nhấn trong ~50 ms, hoặc { available, error } — chỉ khi đã đăng ký
  ACK: 'ack',
  CMD: 'cmd',
});

/** Trạng thái kết nối do DataSource báo qua onStatus */
export const STATUS = Object.freeze({
  ONLINE: 'online',
  CONNECTING: 'connecting',
  OFFLINE: 'offline',
});

/** Tên các action của command (điện thoại → PC) */
export const ACTION = Object.freeze({
  MEDIA_PLAY_PAUSE: 'media.playPause',
  MEDIA_PREV: 'media.prev',
  MEDIA_NEXT: 'media.next',
  MEDIA_SEEK: 'media.seek', // value: giây (number)
  MEDIA_SELECT_SOURCE: 'media.selectSource', // value: tên nguồn (string)
  MEDIA_SET_SHUFFLE: 'media.setShuffle', // value: boolean
  MEDIA_SET_LOOP: 'media.setLoop', // value: "none" | "playlist" | "track"

  AUDIO_SET_VOLUME: 'audio.setVolume', // value: 0–100
  AUDIO_TOGGLE_MUTE: 'audio.toggleMute',
  AUDIO_SET_BRIGHTNESS: 'audio.setBrightness', // value: 0–100
  AUDIO_TOGGLE_MIC: 'audio.toggleMic',
  AUDIO_SET_OUTPUT: 'audio.setOutput', // value: id thiết bị

  SYSTEM_SCREENSHOT: 'system.screenshot',
  SYSTEM_FULLSCREEN: 'system.fullscreen',
  SYSTEM_LOCK: 'system.lock',

  APP_LAUNCH: 'app.launch', // value: "browser"

  TIMER_START: 'timer.start', // value: giây
  TIMER_PAUSE: 'timer.pause',
  TIMER_RESUME: 'timer.resume',
  TIMER_RESET: 'timer.reset',
  TIMER_ADD_SEC: 'timer.addSec', // value: giây (vd. 60)
  TIMER_SET_ON_DONE: 'timer.setOnDone', // value: "bell" | "stopMedia"
  TIMER_SET_FADE: 'timer.setFade', // value: boolean
  TIMER_POMODORO: 'timer.pomodoro', // value: { focusSec, shortSec, longSec, rounds, autoStart } — bắt đầu phiên
  TIMER_SKIP: 'timer.skip', // pomodoro: sang pha kế ngay
  TIMER_SET_AUTO_START: 'timer.setAutoStart', // value: boolean — pomodoro: tự chạy pha kế

  KEYS_SUBSCRIBE: 'keys.subscribe', // value: boolean — bật/tắt luồng đếm phím (PC chỉ đọc bàn phím khi có người xem)
  VIZ_SUBSCRIBE: 'viz.subscribe', // value: boolean — bật/tắt luồng sóng âm (PC chỉ thu âm khi có người xem)

  AI_SUBSCRIBE: 'ai.subscribe', // value: boolean — PC chỉ đọc log AI khi trang AI đang hiển thị

  ANDROID_SUBSCRIBE: 'android.subscribe', // value: boolean — PC chỉ quét adb khi trang Thiết bị đang hiển thị
  ANDROID_RUN: 'android.run', // value: { op: ANDROID_OP, serials: string[], arg? } — ack = đã nhận việc
});

/** Lệnh đồng loạt cho thiết bị Android (value.op của android.run). arg: xem docs/protocol.md */
export const ANDROID_OP = Object.freeze({
  REBOOT: 'reboot',
  BOOTLOADER: 'bootloader',
  RECOVERY: 'recovery',
  SIDELOAD: 'sideload', // adb reboot sideload (recovery chờ `adb sideload <file.zip>`)
  SHELL: 'shell', // arg: lệnh (string), chạy bằng `adb shell`
  STAY_AWAKE: 'stayAwake', // arg: boolean
  WIFI: 'wifi', // arg: { ssid, password, security: 'wpa2'|'wpa3'|'open' } (Android 11+)
  WIFI_ON: 'wifiOn',
  WIFI_OFF: 'wifiOff',
  WAKE: 'wake',
  SLEEP: 'sleep',
  SCREENSHOT: 'screenshot', // lưu PNG trên PC
  SCRCPY: 'scrcpy', // mở cửa sổ scrcpy trên PC
  OPEN_URL: 'openUrl', // arg: URL
  ROOT: 'root',
  REMOUNT: 'remount',
  TCPIP: 'tcpip', // USB → adb qua Wi-Fi (cổng 5555)
  DISCONNECT: 'disconnect', // máy nối qua Wi-Fi
  CONNECT: 'connect', // serials: ["ip[:port]"]
});

export const ALL_ACTIONS = Object.freeze(Object.keys(ACTION).map((k) => ACTION[k]));

export const TIMER_ON_DONE = Object.freeze(['bell', 'stopMedia']);
/** Các pha của pomodoro */
export const POMODORO_PHASES = Object.freeze(['focus', 'short', 'long']);
/** Chế độ lặp, theo thứ tự nút "Lặp lại" xoay vòng */
export const LOOP_MODES = Object.freeze(['none', 'playlist', 'track']);
/** Bước tua nhanh của nút ±10 giây (giây) */
export const SEEK_STEP_SEC = 10;

/**
 * @typedef {'online'|'connecting'|'offline'} ConnStatus
 *
 * @typedef {{type:'hello', host:string, protocol:number}} HelloMsg
 *
 * @typedef {{id:string, name:string, mount:string, usedGB:number, totalGB:number}} DiskInfo
 *
 * @typedef {{
 *   type:'stats',
 *   cpu:{load:number, temp:number|null},
 *   ram:{usedGB:number, totalGB:number},
 *   disk?:{usedGB:number, totalGB:number},            // ổ hệ thống (giữ để tương thích)
 *   disks?:DiskInfo[],                                // mọi ổ thật; ổ hệ thống đứng đầu
 *   net:{downMBps:number, upMBps:number},
 *   uptimeSec:number
 * }} StatsMsg
 *
 * @typedef {{
 *   type:'media', available:boolean, kind?:'music'|'video', source?:string, sources?:string[],
 *   title?:string, artist?:string, artUrl?:string|null, state?:'playing'|'paused'|'stopped',
 *   positionSec?:number, durationSec?:number,
 *   shuffle?:boolean|null, loop?:'none'|'playlist'|'track'|null   // null/thiếu = trình phát không hỗ trợ
 * }} MediaMsg
 *
 * @typedef {{id:string, name:string}} OutputDevice
 * @typedef {{
 *   type:'audio', volume:number, muted:boolean, brightness:number|null,
 *   micMuted:boolean, output:string, outputs:OutputDevice[]
 * }} AudioMsg
 *
 * @typedef {{
 *   type:'timer', state:'idle'|'running'|'paused'|'done', durationSec:number,
 *   remainingSec:number, onDone:'bell'|'stopMedia', fadeVolume:boolean,
 *   pomodoro?:PomodoroInfo|null                       // null/thiếu = hẹn giờ thường
 * }} TimerMsg
 *
 * @typedef {{
 *   phase:'focus'|'short'|'long', round:number, rounds:number,
 *   focusSec:number, shortSec:number, longSec:number, autoStart:boolean
 * }} PomodoroInfo
 *
 * @typedef {{type:'ack', id:string, ok:boolean, error:string|null}} AckMsg
 *
 * @typedef {{
 *   serial:string, state:'device'|'offline'|'unauthorized'|'no-permissions'|'recovery'|'sideload'|'fastboot'|
 *     'connecting'|'rebooting'|'restarting', transport:'usb'|'wifi'|'emulator', model:string|null,
 *   android:string|null, sdk:number|null, build:string|null, battery:number|null, charging:boolean|null,
 *   stayAwake:boolean|null, wifi:{on:boolean|null, ssid:string|null}|null, ip:string|null,
 *   screenOn:boolean|null, root:boolean|null, self:boolean
 * }} AndroidDevice    self = chính điện thoại đang làm màn hình phụ
 * @typedef {{type:'android', available:boolean, error:string|null, fastboot:boolean, devices:AndroidDevice[]}} AndroidMsg
 * @typedef {{serial:string, name:string, state:'running'|'ok'|'error', output:string, error:string|null}} AndroidResult
 * @typedef {{type:'androidJob', id:string, op:string, arg:any, at:number, done:boolean, results:AndroidResult[]}} AndroidJobMsg
 *
 * @typedef {{
 *   type:'weather', place:string, tempC:number, code:number, desc:string, icon:string,
 *   isDay:boolean, hiC:number|null, loC:number|null, humidity:number|null, updatedAt:number
 * }} WeatherMsg   icon: sun|moon|cloud-sun|cloud-moon|cloud|fog|drizzle|rain|snow|storm; updatedAt: epoch giây
 *
 * @typedef {{tokens:number, requests:number}} AiBucket
 * @typedef {{
 *   available:boolean, lastAt:number|null,
 *   window:{start:number, end:number, tokens:number, requests:number}|null,   // phiên 5 giờ hiện tại
 *   today:AiBucket & {input:number, output:number, cacheWrite:number, cacheRead:number},
 *   week:AiBucket, month:AiBucket, days:(AiBucket & {date:string})[], models:(AiBucket & {name:string})[]
 * }} ClaudeUsage
 * @typedef {{premium:number, requests:number, tokens:number}} CopilotBucket
 * @typedef {{
 *   available:boolean, scope:'account'|'cli', api:null|'ok'|'no-gh'|'no-account'|'error', lastAt:number|null,
 *   today:CopilotBucket, week:CopilotBucket, month:CopilotBucket,
 *   days:(CopilotBucket & {date:string})[], models:(CopilotBucket & {name:string})[],
 *   quota:{limit:number|null, used:number, pct:number|null, at:number, estimated:boolean}|null, resetAt:number
 * }} CopilotUsage
 * @typedef {{type:'aiUsage', claude:ClaudeUsage, copilot:CopilotUsage}} AiUsageMsg   thời điểm: epoch giây
 */
/**
 * @typedef {HelloMsg|StatsMsg|MediaMsg|AudioMsg|TimerMsg|WeatherMsg} ServerMessage
 *
 * @typedef {{type:'cmd', id:string, action:string, value:any}} Command
 *
 * Giao diện chung của mọi nguồn dữ liệu (xem js/data/sources/*.js):
 * @typedef {{
 *   connect(onMessage:(msg:ServerMessage)=>void, onStatus:(s:ConnStatus)=>void):void,
 *   send(command:Command):Promise<AckMsg>,
 *   disconnect():void,
 *   debug?:object
 * }} DataSource
 */

/** id ngẫu nhiên dạng uuid v4 (không dùng crypto.randomUUID vì cần Chrome ≥ 92) */
export function makeId() {
  const b = new Uint8Array(16);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0;
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  let s = '';
  for (let i = 0; i < 16; i++) {
    s += (b[i] + 0x100).toString(16).slice(1);
    if (i === 3 || i === 5 || i === 7 || i === 9) s += '-';
  }
  return s;
}

/** @returns {Command} */
export function makeCommand(action, value) {
  return { type: MSG.CMD, id: makeId(), action, value: value === undefined ? null : value };
}

/** @returns {AckMsg} */
export function makeAck(id, ok, error) {
  return { type: MSG.ACK, id, ok: !!ok, error: ok ? null : error || 'error' };
}

/** Kiểm tra sơ bộ một message từ PC */
export function isServerMessage(m) {
  return !!m && typeof m === 'object' && typeof m.type === 'string';
}
