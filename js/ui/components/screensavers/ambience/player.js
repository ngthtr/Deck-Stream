// player.js — phát âm thanh môi trường (mưa, gió, sấm, bão tuyết…) theo hoạt cảnh, bằng Web Audio.
// Thuộc về trang, độc lập với trình phát nhạc. Engine chỉ báo thời tiết (setEnv) và tia sét (thunder).
// File chỉ tải khi lần đầu cần đến; đang tắt tiếng / trang khuất thì không tải, không phát.

import { CONFIG } from '../../../../config.js';
import { LAYERS, THUNDERS, engineLevel, engineRate } from './mix.js';

const BASE = 'assets/sounds/';
const LAYER_IDS = Object.keys(LAYERS);
const UPDATE_MS = 200; // engine gọi setEnv mỗi khung hình; âm lượng chỉ cần chỉnh vài lần mỗi giây
const FADE_SEC = 0.5; // hằng số thời gian khi đổi độ to từng lớp
const SILENT = 0.01; // dưới mức này coi như tắt hẳn lớp đó
const RETRY_MS = 10000; // tải file lỗi thì chờ bấy lâu mới thử lại
const GESTURES = ['pointerup', 'click', 'keydown'];

export function createAmbience() {
  const cfg = CONFIG.screensaver.ambience;
  const Ctx = window.AudioContext || window.webkitAudioContext;

  let ctx = null;
  let master = null;
  let active = false;
  let muted = false;
  let env = null; // null = hoạt cảnh hiện tại không có âm thanh môi trường
  let lastUpdate = 0;
  let suspendTimer = 0;
  let lastThunder = 0;
  let lastThunderId = '';
  let engineName = ''; // file động cơ đang phát

  const buffers = {}; // tên file → AudioBuffer
  const pending = {}; // tên file → đang tải
  const retryAt = {}; // tên file → thời điểm được thử tải lại
  const layers = {}; // tên lớp → { src, gain, level, stopTimer }
  const strikes = []; // tiếng sấm đang phát: { src, gain }

  const audible = () => active && !muted && !!env;

  function load(name) {
    if (buffers[name] || pending[name] || Date.now() < (retryAt[name] || 0)) return;
    pending[name] = true;
    fetch(BASE + name + '.ogg')
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buf) => {
        buffers[name] = buf;
        pending[name] = false;
        apply();
      })
      .catch((err) => {
        pending[name] = false;
        retryAt[name] = Date.now() + RETRY_MS;
        console.warn('Ambience: could not load', name, err);
      });
  }

  /** Dừng một nguồn đang phát, nhỏ dần thật nhanh để không nghe tiếng "tách". */
  function fadeOut(src, gain) {
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    src.stop(ctx.currentTime + 0.25);
  }

  // ---------------------------------------------------------------- Các lớp lặp
  function startLayer(name) {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(master);
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.loop = true;
    if (env && env.engine && name === env.engine.file) src.playbackRate.value = engineRate(env);
    src.connect(gain);
    src.start(0, Math.random() * src.buffer.duration);
    layers[name] = { src, gain, level: 0, stopTimer: 0 };
  }

  function stopLayer(name) {
    const l = layers[name];
    if (!l) return;
    clearTimeout(l.stopTimer);
    fadeOut(l.src, l.gain);
    delete layers[name];
  }

  function setLevel(name, level) {
    if (level < SILENT) level = 0;
    if (level > 0 && !layers[name]) {
      if (buffers[name]) startLayer(name);
      else load(name);
    }
    const l = layers[name];
    if (!l || l.level === level || (level > 0 && Math.abs(l.level - level) < SILENT)) return;
    l.level = level;
    l.gain.gain.setTargetAtTime(level, ctx.currentTime, FADE_SEC);
    clearTimeout(l.stopTimer);
    // Nhỏ dần hết rồi mới dừng hẳn để khỏi tốn CPU
    l.stopTimer = level ? 0 : setTimeout(() => stopLayer(name), FADE_SEC * 6000);
  }

  function apply() {
    if (!ctx || !audible()) return;
    for (let i = 0; i < LAYER_IDS.length; i++) setLevel(LAYER_IDS[i], Math.min(1, LAYERS[LAYER_IDS[i]](env)));
    applyEngine();
    // Sắp vào chặng bão: tải sẵn tiếng sấm cho kịp tia sét đầu tiên
    if (env.stormW > 0) THUNDERS.forEach(load);
  }

  function applyEngine() {
    const name = env.engine ? env.engine.file : '';
    if (engineName && engineName !== name) setLevel(engineName, 0);
    engineName = name;
    if (!name) return;
    setLevel(name, Math.min(1, cfg.engineVolume * engineLevel(env)));
    const l = layers[name];
    if (l) l.src.playbackRate.setTargetAtTime(engineRate(env), ctx.currentTime, 0.3);
  }

  function stopStrikes() {
    strikes.splice(0).forEach((s) => fadeOut(s.src, s.gain));
  }

  // ---------------------------------------------------------------- Bật / tắt cả bộ
  function unlock() {
    // Trình duyệt chỉ cho phát tiếng sau thao tác chạm đầu tiên
    if (ctx && audible() && ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  function sync() {
    const on = audible();
    if (on && !ctx) {
      if (!Ctx) return;
      // 32 kHz đủ cho loa điện thoại, bớt 1/3 bộ nhớ so với 48 kHz (file được giải nén hẳn vào RAM)
      ctx = new Ctx({ sampleRate: 32000, latencyHint: 'playback' });
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      GESTURES.forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));
    }
    if (!ctx) return;
    clearTimeout(suspendTimer);
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(on ? cfg.volume : 0, ctx.currentTime, on ? 0.4 : 0.08);
    if (on) {
      unlock();
      apply();
    } else {
      suspendTimer = setTimeout(() => {
        stopStrikes();
        ctx.suspend().catch(() => {});
      }, 500);
    }
  }

  return {
    /** Trang đang hiển thị hay không. */
    setActive(on) {
      active = !!on;
      sync();
    },

    setMuted(on) {
      muted = !!on;
      sync();
    },

    /** Gọi khi đổi hoạt cảnh: im lặng cho tới khi hoạt cảnh mới báo thời tiết. */
    reset() {
      env = null;
      lastUpdate = 0;
      LAYER_IDS.forEach(stopLayer);
      if (engineName) stopLayer(engineName);
      engineName = '';
      stopStrikes();
      sync();
    },

    /** @param {import('./mix.js').SceneEnv} e — engine sửa tại chỗ chính object này qua từng khung hình */
    setEnv(e) {
      const first = !env;
      env = e;
      if (first) {
        sync();
        return;
      }
      const now = performance.now();
      if (now - lastUpdate < UPDATE_MS) return;
      lastUpdate = now;
      apply();
    },

    /** Một tia sét vừa đánh. Sét dày hơn tiếng sấm nhiều, nên tia quá sát tiếng trước thì bỏ qua. */
    thunder() {
      if (!ctx || ctx.state !== 'running' || !audible()) return;
      const now = performance.now();
      if (now - lastThunder < cfg.thunderGapMs || strikes.length >= 3) return;
      const ready = THUNDERS.filter((n) => buffers[n] && n !== lastThunderId);
      if (!ready.length) return;
      lastThunder = now;
      lastThunderId = ready[Math.floor(Math.random() * ready.length)];

      const src = ctx.createBufferSource();
      src.buffer = buffers[lastThunderId];
      src.playbackRate.value = 0.88 + Math.random() * 0.24;
      const gain = ctx.createGain();
      gain.gain.value = 0.45 + Math.random() * 0.35;
      src.connect(gain);
      gain.connect(master);
      const strike = { src, gain };
      strikes.push(strike);
      src.onended = () => {
        const i = strikes.indexOf(strike);
        if (i >= 0) strikes.splice(i, 1);
        gain.disconnect();
      };
      src.start(ctx.currentTime + 0.08 + Math.random() * 0.35); // thấy chớp trước, nghe sấm sau
    },
  };
}
