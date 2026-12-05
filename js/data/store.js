// store.js — state trung tâm.
// Luồng: DataSource → store.receive() → state → subscribe(selector, cb) → UI.
// UI chỉ nói chuyện với store (subscribe / dispatch), không bao giờ chạm vào DataSource.
//
// Cập nhật "lạc quan": dispatch() ghi đè ngay các trường liên quan (pending) lên bản
// sao dữ liệu PC gửi về (server), gửi lệnh qua source; ack lỗi → bỏ pending (hoàn tác).
// Trong lúc chờ ack, bản tin cũ từ PC không làm giá trị "nhảy ngược".

import { MSG, STATUS, ACTION, makeCommand } from './protocol.js';
import { now, timerRemaining, mediaPosition, pomodoroNext, pomodoroPhaseSec } from './selectors.js';
import { CONFIG } from '../config.js';

const BRANCHES = ['stats', 'media', 'audio', 'timer', 'weather'];

export function initialState() {
  return {
    conn: { status: STATUS.CONNECTING, host: null, protocol: null, everOnline: false },
    stats: null,
    media: null,
    audio: null,
    timer: null,
    weather: null,
    /** lời bài hát của bài đang phát: { title, source, lines: [[giây, câu], ...] } | null */
    lyrics: null,
    /** thiết bị Android nối với PC (chỉ có khi trang Thiết bị đã đăng ký): AndroidMsg không có type | null */
    android: null,
    /** các lệnh đồng loạt gần đây (mới nhất trước, tối đa CONFIG.adb.jobsKept): AndroidJobMsg[] */
    androidJobs: [],
    /** mức dùng AI trên PC (chỉ có khi trang AI đã đăng ký): AiUsageMsg không có type | null */
    ai: null,
    history: { cpu: [], down: [], gpu: [] },
    local: { mascotOverride: null },
  };
}

/**
 * Bảng cập nhật lạc quan: (state, value) → { nhánh: {trường: giá trị} } hoặc null.
 * Các trường thời gian (positionSec/remainingSec) luôn đi kèm _at để nội suy đúng.
 */
const OPTIMISTIC = {
  [ACTION.MEDIA_PLAY_PAUSE]: (s) => {
    const m = s.media;
    if (!m || !m.available) return null;
    return {
      media: {
        state: m.state === 'playing' ? 'paused' : 'playing',
        positionSec: mediaPosition(m),
        _at: now(),
      },
    };
  },
  [ACTION.MEDIA_SEEK]: (s, v) => (s.media ? { media: { positionSec: Number(v) || 0, _at: now() } } : null),
  [ACTION.MEDIA_SELECT_SOURCE]: (s, v) => (s.media ? { media: { source: v } } : null),
  [ACTION.MEDIA_SET_SHUFFLE]: (s, v) => (s.media && s.media.shuffle != null ? { media: { shuffle: !!v } } : null),
  [ACTION.MEDIA_SET_LOOP]: (s, v) => (s.media && s.media.loop != null ? { media: { loop: v } } : null),

  [ACTION.AUDIO_SET_VOLUME]: (s, v) => (s.audio ? { audio: { volume: v } } : null),
  [ACTION.AUDIO_TOGGLE_MUTE]: (s) => (s.audio ? { audio: { muted: !s.audio.muted } } : null),
  [ACTION.AUDIO_SET_BRIGHTNESS]: (s, v) =>
    s.audio && s.audio.brightness != null ? { audio: { brightness: v } } : null,
  [ACTION.AUDIO_TOGGLE_MIC]: (s) => (s.audio ? { audio: { micMuted: !s.audio.micMuted } } : null),
  [ACTION.AUDIO_SET_OUTPUT]: (s, v) => (s.audio ? { audio: { output: v } } : null),

  [ACTION.TIMER_START]: (s, v) => ({
    timer: { state: 'running', durationSec: v, remainingSec: v, pomodoro: null, _at: now() },
  }),
  [ACTION.TIMER_PAUSE]: (s) =>
    s.timer ? { timer: { state: 'paused', remainingSec: timerRemaining(s.timer), _at: now() } } : null,
  [ACTION.TIMER_RESUME]: (s) =>
    s.timer ? { timer: { state: 'running', remainingSec: timerRemaining(s.timer), _at: now() } } : null,
  // pomodoro: PC trả lại thời lượng hẹn giờ thường → chờ bản tin của PC cho durationSec / remainingSec
  [ACTION.TIMER_RESET]: (s) =>
    s.timer
      ? s.timer.pomodoro
        ? { timer: { state: 'idle', pomodoro: null } }
        : { timer: { state: 'idle', remainingSec: s.timer.durationSec, _at: now() } }
      : null,
  [ACTION.TIMER_ADD_SEC]: (s, v) =>
    s.timer
      ? {
          timer: {
            remainingSec: timerRemaining(s.timer) + v,
            durationSec: (s.timer.durationSec || 0) + v,
            _at: now(),
          },
        }
      : null,
  [ACTION.TIMER_SET_ON_DONE]: (s, v) => (s.timer ? { timer: { onDone: v } } : null),
  [ACTION.TIMER_SET_FADE]: (s, v) => (s.timer ? { timer: { fadeVolume: !!v } } : null),
  [ACTION.TIMER_POMODORO]: (s, v) => {
    if (!s.timer || !v) return null;
    const p = Object.assign({}, v, { phase: 'focus', round: 1 });
    const d = pomodoroPhaseSec(p);
    return { timer: { state: 'running', durationSec: d, remainingSec: d, pomodoro: p, _at: now() } };
  },
  [ACTION.TIMER_SKIP]: (s) => {
    const t = s.timer;
    if (!t || !t.pomodoro || t.state === 'idle') return null;
    const p = Object.assign({}, t.pomodoro, pomodoroNext(t.pomodoro));
    const d = pomodoroPhaseSec(p);
    return { timer: { state: 'running', durationSec: d, remainingSec: d, pomodoro: p, _at: now() } };
  },
  [ACTION.TIMER_SET_AUTO_START]: (s, v) =>
    s.timer && s.timer.pomodoro
      ? { timer: { pomodoro: Object.assign({}, s.timer.pomodoro, { autoStart: !!v }) } }
      : null,
};

/**
 * @param {{debug?: boolean}} [opts]
 */
export function createStore(opts) {
  const debug = !!(opts && opts.debug);
  let state = initialState();
  /** bản sao gần nhất PC gửi về, theo nhánh */
  const server = { stats: null, media: null, audio: null, timer: null, weather: null };
  /** số thứ tự bản tin theo nhánh (để biết PC đã gửi trạng thái mới sau khi ra lệnh chưa) */
  const seq = { stats: 0, media: 0, audio: 0, timer: 0, weather: 0 };
  /** pending[branch][field] = { value, id } */
  const pending = { stats: {}, media: {}, audio: {}, timer: {}, weather: {} };
  const subs = [];
  let source = null;
  /** sóng âm: ~25 bản tin/giây → KHÔNG đi qua commit/subscribe; UI đọc bằng store.viz() trong vòng vẽ */
  let vizFrame = null;
  /** tốc độ gõ: tổng số lần nhấn đã nhận (cộng dồn) + lúc nhận gần nhất; cũng không qua commit.
   *  available: null = PC chưa báo, true / false (error: "no-access" | "no-keyboard" | "unsupported") */
  const keyState = { total: 0, at: 0, available: null, error: null };
  const keyListeners = [];
  let scheduled = 0;

  /** debug: in ra console + phát sự kiện 'ssc:log' cho bảng debug trên màn hình */
  function log(kind, text) {
    if (!debug) return;
    if (kind === 'err') console.warn('[ssc]', text);
    else console.log('[ssc]', text);
    try {
      window.dispatchEvent(new CustomEvent('ssc:log', { detail: { kind, text, t: Date.now() } }));
    } catch (e) { /* bỏ qua */ }
  }

  // ---------------------------------------------------------------- notify (gom theo rAF)
  function commit(patch) {
    state = Object.assign({}, state, patch);
    schedule();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = requestAnimationFrame(flush);
  }
  function flush() {
    scheduled = 0;
    const list = subs.slice();
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.dead) continue;
      const v = s.selector(state);
      if (!s.equal(v, s.last)) {
        const prev = s.last;
        s.last = v;
        try {
          s.cb(v, prev, state);
        } catch (err) {
          console.error('[store] subscriber error:', err);
        }
      }
    }
  }

  /**
   * Gọi cb(value, prev, state) khi selector(state) đổi.
   * @param {(s:any)=>any} selector
   * @param {(v:any, prev:any, s:any)=>void} cb
   * @param {{equal?: (a:any,b:any)=>boolean, immediate?: boolean}} [o]
   */
  function subscribe(selector, cb, o) {
    const s = {
      selector,
      cb,
      equal: (o && o.equal) || Object.is,
      last: selector(state),
      dead: false,
    };
    subs.push(s);
    if (!o || o.immediate !== false) cb(s.last, undefined, state);
    return () => {
      s.dead = true;
      const i = subs.indexOf(s);
      if (i >= 0) subs.splice(i, 1);
    };
  }

  // ---------------------------------------------------------------- dựng nhánh = server + pending
  function rebuild(branch) {
    const base = server[branch];
    if (!base) {
      commit({ [branch]: null });
      return;
    }
    const p = pending[branch];
    const keys = Object.keys(p);
    if (!keys.length) {
      commit({ [branch]: base });
      return;
    }
    const next = Object.assign({}, base);
    for (let i = 0; i < keys.length; i++) next[keys[i]] = p[keys[i]].value;
    commit({ [branch]: next });
  }

  // ---------------------------------------------------------------- nhận dữ liệu từ source
  function receive(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case MSG.HELLO:
        commit({
          conn: Object.assign({}, state.conn, { host: msg.host || null, protocol: msg.protocol || null }),
        });
        break;
      case MSG.STATS: {
        const b = stripType(msg);
        server.stats = b;
        seq.stats++;
        const L = CONFIG.historyLength;
        const h = state.history;
        commit({
          stats: b,
          history: {
            cpu: pushCapped(h.cpu, b.cpu ? b.cpu.load : 0, L),
            down: pushCapped(h.down, b.net ? b.net.downMBps : 0, L),
            gpu: pushCapped(h.gpu, b.gpu && b.gpu.load != null ? b.gpu.load : 0, L),
          },
        });
        break;
      }
      case MSG.MEDIA:
      case MSG.AUDIO:
      case MSG.TIMER:
      case MSG.WEATHER:
        server[msg.type] = stripType(msg);
        seq[msg.type]++;
        rebuild(msg.type);
        break;
      case MSG.LYRICS:
        commit({
          lyrics: {
            title: msg.title == null ? null : String(msg.title),
            source: msg.source == null ? null : String(msg.source),
            lines: Array.isArray(msg.lines) ? msg.lines : [],
          },
        });
        break;
      case MSG.AI_USAGE:
        commit({ ai: stripType(msg) });
        break;
      case MSG.ANDROID:
        commit({ android: stripType(msg) });
        break;
      case MSG.ANDROID_JOB: {
        if (!msg.id || !Array.isArray(msg.results)) break;
        const job = stripType(msg);
        const rest = state.androidJobs.filter((j) => j.id !== job.id);
        commit({ androidJobs: [job].concat(rest).slice(0, CONFIG.adb.jobsKept) });
        break;
      }
      case MSG.VIZ:
        if (Array.isArray(msg.bands)) vizFrame = { bands: msg.bands, at: now() };
        break;
      case MSG.KEYS:
        if (typeof msg.n === 'number' && msg.n > 0) {
          keyState.total += msg.n;
          keyState.at = now();
          keyState.available = true;
          keyState.error = null;
        } else if (typeof msg.available === 'boolean') {
          keyState.available = msg.available;
          keyState.error = msg.available ? null : msg.error || 'unavailable';
        }
        for (let i = 0; i < keyListeners.length; i++) keyListeners[i](keyState, msg.n || 0);
        break;
      default:
        // ack do source xử lý; loại lạ thì bỏ qua
        break;
    }
  }

  function setStatus(status) {
    if (state.conn.status === status) return;
    commit({
      conn: Object.assign({}, state.conn, {
        status,
        everOnline: state.conn.everOnline || status === STATUS.ONLINE,
      }),
    });
  }

  // ---------------------------------------------------------------- lệnh từ UI
  function applyPending(patch, id) {
    const touched = [];
    Object.keys(patch).forEach((branch) => {
      if (!server[branch] && !state[branch]) return;
      const fields = patch[branch];
      Object.keys(fields).forEach((f) => {
        pending[branch][f] = { value: fields[f], id };
      });
      touched.push(branch);
      rebuild(branch);
    });
    return touched;
  }

  function settle(id, ok, branches, seqAtSend) {
    branches.forEach((branch) => {
      const p = pending[branch];
      let changed = false;
      Object.keys(p).forEach((f) => {
        if (p[f].id !== id) return;
        // ack OK mà PC chưa gửi trạng thái mới → giữ giá trị lạc quan làm giá trị thật
        if (ok && seq[branch] === seqAtSend[branch] && server[branch]) {
          server[branch] = Object.assign({}, server[branch], { [f]: p[f].value });
        }
        delete p[f];
        changed = true;
      });
      if (changed) rebuild(branch);
    });
  }

  /**
   * Gửi một command. Luôn resolve (không reject) với ack {ok, error}.
   * @param {string} action
   * @param {any} [value]
   */
  function dispatch(action, value) {
    const cmd = makeCommand(action, value);
    log('cmd', '→ ' + cmd.action + (cmd.value != null ? ' ' + JSON.stringify(cmd.value) : '') + '  #' + cmd.id.slice(0, 8));
    const fn = OPTIMISTIC[action];
    const patch = fn ? fn(state, value) : null;
    const seqAtSend = Object.assign({}, seq);
    const touched = patch ? applyPending(patch, cmd.id) : [];

    const fail = (error) => {
      settle(cmd.id, false, touched, seqAtSend);
      const ack = { type: MSG.ACK, id: cmd.id, ok: false, error: String(error || 'error') };
      log('err', '← ack ERROR ' + action + ': ' + ack.error + ' (reverted)  #' + cmd.id.slice(0, 8));
      return ack;
    };

    if (!source || state.conn.status !== STATUS.ONLINE) return Promise.resolve(fail('offline'));

    let p;
    try {
      p = Promise.resolve(source.send(cmd));
    } catch (err) {
      return Promise.resolve(fail(err && err.message));
    }
    return p.then(
      (ack) => {
        if (!ack || !ack.ok) return fail(ack && ack.error);
        settle(cmd.id, true, touched, seqAtSend);
        log('ack', '← ack ok ' + action + '  #' + cmd.id.slice(0, 8));
        return ack;
      },
      (err) => fail(err && err.message)
    );
  }

  // ---------------------------------------------------------------- nguồn dữ liệu
  function attachSource(src) {
    if (source) source.disconnect();
    source = src;
    setStatus(STATUS.CONNECTING);
    src.connect(receive, setStatus);
  }

  function setLocal(patch) {
    commit({ local: Object.assign({}, state.local, patch) });
  }

  return {
    getState: () => state,
    /** Khung sóng âm mới nhất từ PC: { bands: number[] (0–100), at: ms } hoặc null */
    viz: () => vizFrame,
    /** Tốc độ gõ: { total, at, available, error } (đối tượng sống, đừng sửa) */
    keys: () => keyState,
    /** Gọi cb(keyState, n) mỗi bản tin "keys" (để đánh thức vòng vẽ). Trả về hàm huỷ. */
    onKeys(cb) {
      keyListeners.push(cb);
      return () => {
        const i = keyListeners.indexOf(cb);
        if (i >= 0) keyListeners.splice(i, 1);
      };
    },
    subscribe,
    dispatch,
    receive,
    setStatus,
    attachSource,
    setLocal,
  };
}

// ---------------------------------------------------------------- tiện ích
function stripType(msg) {
  const o = {};
  for (const k in msg) if (k !== 'type') o[k] = msg[k];
  o._at = now();
  return o;
}

function pushCapped(arr, v, cap) {
  const out = arr.length >= cap ? arr.slice(arr.length - cap + 1) : arr.slice();
  out.push(typeof v === 'number' && isFinite(v) ? v : 0);
  return out;
}

export { BRANCHES };
