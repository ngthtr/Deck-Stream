// mock.js — nguồn dữ liệu giả lập một "PC" chạy thật:
//  • CPU / RAM / mạng đi ngẫu nhiên có quán tính (random walk + kéo về mục tiêu)
//  • nhạc chạy tiến độ, hết bài tự sang bài; đổi nguồn phát (Spotify ↔ Chrome/video)
//  • hẹn giờ đếm ngược ở "PC" (giảm dần âm lượng 5 phút cuối, hết giờ: chuông /
//    dừng nhạc / ngủ / tắt máy → mô phỏng mất kết nối rồi kết nối lại)
//  • phản hồi mọi command: gửi trạng thái mới rồi ack, trễ 50–150ms
//  • pomodoro ở "PC": tập trung → nghỉ ngắn → … → nghỉ dài; hết pha thì tự chạy pha kế
//    (hoặc đứng ở "done" chờ timer.skip nếu autoStart = false); không giảm âm lượng
//  • scenario: normal | idle | video | hot | offline | timerDone | pomodoro
//  • sóng âm: luôn nhận lệnh viz.subscribe; chỉ phát khung "viz" khi options.vizFrames (?viz=1),
//    mặc định im lặng như PC không thu được âm → giao diện tự dùng sóng giả lập của nó
//  • lời bài hát: message "lyrics" khi đổi bài (lời TỰ VIẾT cho 2 bài mẫu, bài khác không có lời)
//  • tốc độ gõ: khi có keys.subscribe, giả lập người gõ theo từng đợt (nhanh/chậm, có lúc nghỉ);
//    scenario idle → không gõ; options.keys = 'noaccess' → báo PC không có quyền đọc bàn phím
//  • thiết bị Android (adb): xem mock-android.js
//  • mức dùng AI (Claude Code / Copilot): xem mock-ai.js
//
// Cùng giao diện với websocket.js: createSource(options) → { connect, send, disconnect }.

import { MSG, STATUS, ACTION, PROTOCOL_VERSION, makeAck, TIMER_ON_DONE, LOOP_MODES } from '../protocol.js';
import { pomodoroNext, pomodoroPhaseSec } from '../selectors.js';
import { createMockAndroid } from './mock-android.js';
import { createMockAi } from './mock-ai.js';

const PLAYLISTS = {
  Spotify: {
    kind: 'music',
    tracks: [
      { title: 'Better Days', artist: 'Imagine Dragons', durationSec: 217 },
      { title: 'City Lights at Midnight', artist: 'The Northern Wind Ensemble', durationSec: 198 },
      { title: 'Morning Lofi', artist: 'Little Coffee Shop', durationSec: 164 },
      { title: 'Blue Sky', artist: 'White Clouds', durationSec: 241 },
    ],
  },
  Chrome: {
    kind: 'video',
    tracks: [
      { title: 'How to Make Beef Pho at Home', artist: 'Home Kitchen', durationSec: 742 },
      { title: 'Documentary: Ha Long Bay', artist: 'Travel Channel', durationSec: 1580 },
    ],
  },
};
const SOURCES = Object.keys(PLAYLISTS);

/** Lời giả (tự viết, KHÔNG phải lời bài hát thật) để thử dòng lời dưới nút nhạc. Bài khác: không có lời. */
const LYRIC_TEXT = {
  'Better Days': [
    'Paper boats are sailing down the gutter',
    'Every window hums a different song',
    'Morning comes and finds us on the rooftop',
    'Counting all the ways we got it wrong',
    'Hold the light a little longer',
    'Let the old days drift away',
    'We were made of something stronger',
    'Better days are on their way',
  ],
  'City Lights at Midnight': [
    'Neon rivers running through the avenue',
    'Taxis whisper secrets to the rain',
    'I keep your number written on my sleeve',
    'Every corner calls me back again',
    'City lights, carry me home',
    'Midnight hearts are never alone',
  ],
};

/** → [[giây, câu], ...]: một câu mỗi ~4 giây, cứ 10 câu có một khoảng nhạc dạo (câu rỗng) */
function fakeLyrics(t) {
  const words = t && LYRIC_TEXT[t.title];
  if (!words) return [];
  const out = [];
  let i = 0;
  for (let sec = 12; sec < t.durationSec - 8; sec += 4.2) {
    if (i && i % 10 === 0) {
      out.push([Math.round(sec * 100) / 100, '']);
      sec += 8;
    }
    out.push([Math.round(sec * 100) / 100, words[i % words.length]]);
    i++;
  }
  return out;
}

/** Trộn bài / lặp lại theo nguồn. Trình duyệt (Chrome) không hỗ trợ qua MPRIS → null, giống PC thật. */
function makeModes() {
  return {
    Spotify: { shuffle: false, loop: 'playlist' },
    Chrome: { shuffle: null, loop: null },
  };
}

const SCENARIOS = {
  normal: { cpu: 22, net: 6, ram: 9.9, source: 'Spotify', playing: true },
  idle: { cpu: 4, net: 0.05, ram: 6.1, source: null, playing: false },
  video: { cpu: 18, net: 4.5, ram: 10.8, source: 'Chrome', playing: true },
  hot: { cpu: 90, net: 2, ram: 13.4, source: 'Spotify', playing: true, hot: true },
  offline: { cpu: 22, net: 6, ram: 9.9, source: 'Spotify', playing: true },
  timerDone: { cpu: 12, net: 1, ram: 8.7, source: 'Spotify', playing: false },
  pomodoro: { cpu: 30, net: 2, ram: 10.2, source: 'Spotify', playing: true },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const round1 = (v) => Math.round(v * 10) / 10;

/**
 * @param {{scenario?: string, failRate?: number, host?: string, vizFrames?: boolean, keys?: 'noaccess'}} [options]
 * @returns {import('../protocol.js').DataSource}
 */
export function createSource(options) {
  options = options || {};
  const scenarioName = SCENARIOS[options.scenario] ? options.scenario : 'normal';
  const sc = SCENARIOS[scenarioName];
  let failRate = clamp(Number(options.failRate) || 0, 0, 1);

  let onMessage = null;
  let onStatus = null;
  let connected = false;
  let tickTimer = 0;
  let offlineTimer = 0;
  let retryTimer = 0;
  let tickCount = 0;
  let lastTick = Date.now();
  let vizSub = false;
  let vizTimer = 0;
  let vizLastSent = 0;
  const vizBands = new Array(24).fill(0);
  let keysSub = false;
  let keysTimer = 0;
  // người gõ giả: đợt gõ (tốc độ mục tiêu kps, kéo dài vài giây) xen kẽ khoảng nghỉ
  const typist = { kps: 0, target: 0, until: 0, typing: false };

  // ------------------------------------------------------------------ trạng thái "PC"
  const pc = {
    host: options.host || 'My-PC',
    bootAt: Date.now() - (scenarioName === 'idle' ? 2 * 86400 + 3 * 3600 : 18720) * 1000,
    hot: !!sc.hot,
    cpuTarget: sc.cpu,
    netTarget: sc.net,
    cpu: { x: sc.cpu, v: 0 },
    temp: 40,
    ram: { x: sc.ram, v: 0 },
    gpu: { x: sc.source === 'Chrome' ? 35 : 8, v: 0 },
    gpuTemp: 45,
    diskUsedGB: 312,
    // ổ phụ: ổ dữ liệu + ổ USB gần đầy (để thấy màu cảnh báo)
    disks: [
      { id: '/mnt/data', name: 'Data', mount: '/mnt/data', usedGB: 1342, totalGB: 1863 },
      { id: '/media/backup', name: 'Backup', mount: '/media/backup', usedGB: 893, totalGB: 931 },
      { id: '/mnt/games', name: 'Games', mount: '/mnt/games', usedGB: 610, totalGB: 931 },
      { id: '/media/usb', name: 'USB', mount: '/media/usb', usedGB: 21, totalGB: 58 },
    ],
    down: { x: sc.net, v: 0 },
    up: { x: 0.6, v: 0 },
    media: makeMedia(sc),
    modes: makeModes(),
    audio: {
      volume: 70,
      baseVolume: 70,
      muted: false,
      brightness: 60,
      micMuted: true,
      output: 'hp',
      outputs: [
        { id: 'hp', name: 'Headphones' },
        { id: 'spk', name: 'Speakers' },
        { id: 'hdmi', name: 'HDMI display' },
      ],
    },
    timer: {
      state: 'idle',
      durationSec: 1800,
      remainingSec: 1800,
      endsAt: 0,
      onDone: 'bell',
      fadeVolume: true,
      pomodoro: null,
      plainDurationSec: null,
    },
  };
  pc.temp = tempTarget();
  const android = createMockAndroid((msg) => emit(msg), { rnd });
  const ai = createMockAi((msg) => emit(msg), { rnd, idle: scenarioName === 'idle' });

  if (scenarioName === 'timerDone') {
    // đếm ngược 3 giây cuối để thấy chuyển trạng thái → done (chuông)
    pc.timer.state = 'running';
    pc.timer.durationSec = 1800;
    pc.timer.remainingSec = 3;
    pc.timer.endsAt = Date.now() + 3000;
    pc.timer.fadeVolume = false;
  }
  if (scenarioName === 'pomodoro') {
    // pha tập trung 25 phút sắp hết (lượt 4/4, còn 5 giây) → tự sang nghỉ dài
    const t = pc.timer;
    t.pomodoro = { focusSec: 1500, shortSec: 300, longSec: 900, rounds: 4, autoStart: true, phase: 'focus', round: 4 };
    t.plainDurationSec = t.durationSec;
    t.state = 'running';
    t.durationSec = 1500;
    t.endsAt = Date.now() + 5000;
  }

  function makeMedia(s) {
    if (!s.source) {
      return { available: false, source: null, index: 0, state: 'stopped', positionSec: 0 };
    }
    return {
      available: true,
      source: s.source,
      index: 0,
      state: s.playing ? 'playing' : 'paused',
      positionSec: s.source === 'Spotify' ? 84 : 312,
    };
  }

  function tempTarget() {
    return 36 + pc.cpu.x * 0.42 + (pc.hot ? 14 : 0);
  }

  // ------------------------------------------------------------------ random walk có quán tính
  function walk(w, target, jitter, pull, min, max) {
    w.v = w.v * 0.75 + (Math.random() - 0.5) * jitter + (target - w.x) * pull;
    w.x = clamp(w.x + w.v, min, max);
    if (w.x === min || w.x === max) w.v *= -0.3;
  }

  function stepStats() {
    const cpuTarget = pc.hot ? Math.max(pc.cpuTarget, 88) : pc.cpuTarget;
    walk(pc.cpu, cpuTarget, pc.hot ? 6 : 7, 0.06, 1, 100);
    if (!pc.hot && Math.random() < 0.03) pc.cpu.v += rnd(10, 30); // thỉnh thoảng có đột biến
    pc.temp += (tempTarget() - pc.temp) * 0.12 + rnd(-0.4, 0.4);
    walk(pc.ram, sc.ram + (pc.hot ? 2 : 0), 0.08, 0.02, 1.5, 15.6);
    const video = pc.media.available && pc.media.state === 'playing' && PLAYLISTS[pc.media.source].kind === 'video';
    walk(pc.gpu, video ? 32 : pc.hot ? 55 : 6, 4, 0.08, 0, 100);
    pc.gpuTemp += (38 + pc.gpu.x * 0.4 - pc.gpuTemp) * 0.1 + rnd(-0.3, 0.3);

    let netT = pc.netTarget;
    if (pc.media.available && pc.media.state === 'playing') netT = Math.max(netT, PLAYLISTS[pc.media.source].kind === 'video' ? 4.5 : 0.4);
    walk(pc.down, netT, Math.max(0.15, netT * 0.5), 0.05, 0, 120);
    if (Math.random() < 0.02 && netT > 0.1) pc.down.v += rnd(10, 40); // tải file đột xuất
    walk(pc.up, netT > 0.1 ? 0.7 : 0.03, 0.25, 0.08, 0, 30);
  }

  function statsMsg() {
    return {
      type: MSG.STATS,
      cpu: {
        load: Math.round(pc.cpu.x),
        temp: Math.round(pc.temp),
        freqGHz: round1(1.2 + pc.cpu.x * 0.032),
        fanRpm: Math.round(800 + pc.cpu.x * 18),
      },
      ram: { usedGB: round1(pc.ram.x), totalGB: 16 },
      gpu: {
        name: 'RTX 3060',
        load: Math.round(pc.gpu.x),
        temp: Math.round(pc.gpuTemp),
        memUsedGB: round1(1.1 + pc.gpu.x * 0.05),
        memTotalGB: 12,
      },
      disk: { usedGB: pc.diskUsedGB, totalGB: 476 },
      disks: [{ id: '/', name: 'System', mount: '/', usedGB: pc.diskUsedGB, totalGB: 476 }]
        .concat(pc.disks.map((d) => Object.assign({}, d))),
      net: { downMBps: round1(pc.down.x), upMBps: round1(pc.up.x) },
      uptimeSec: Math.floor((Date.now() - pc.bootAt) / 1000),
    };
  }

  // ------------------------------------------------------------------ media
  function track() {
    const pl = PLAYLISTS[pc.media.source];
    return pl ? pl.tracks[pc.media.index % pl.tracks.length] : null;
  }

  function mediaMsg() {
    const m = pc.media;
    if (!m.available) return { type: MSG.MEDIA, available: false };
    const t = track();
    return {
      type: MSG.MEDIA,
      available: true,
      kind: PLAYLISTS[m.source].kind,
      source: m.source,
      sources: SOURCES.slice(),
      title: t.title,
      artist: t.artist,
      artUrl: null,
      state: m.state,
      positionSec: Math.floor(m.positionSec),
      durationSec: t.durationSec,
      shuffle: pc.modes[m.source].shuffle,
      loop: pc.modes[m.source].loop,
    };
  }

  /** Chỉ số bài kế tiếp theo chế độ trộn bài (dir = 1 tới, -1 lùi) */
  function nextIndex(dir) {
    const m = pc.media;
    const len = PLAYLISTS[m.source].tracks.length;
    if (dir > 0 && pc.modes[m.source].shuffle && len > 1) {
      return (m.index + 1 + Math.floor(Math.random() * (len - 1))) % len; // bài ngẫu nhiên, khác bài hiện tại
    }
    return (m.index + (dir > 0 ? 1 : len - 1)) % len;
  }

  function stepMedia(dt) {
    const m = pc.media;
    if (!m.available || m.state !== 'playing') return false;
    m.positionSec += dt;
    if (m.positionSec >= track().durationSec) {
      const modes = pc.modes[m.source];
      const last = m.index % PLAYLISTS[m.source].tracks.length === PLAYLISTS[m.source].tracks.length - 1;
      m.positionSec = 0;
      if (modes.loop === 'track') return true; // phát lại bài này
      if (modes.loop === 'none' && !modes.shuffle && last) {
        m.state = 'paused'; // hết danh sách, không lặp → dừng ở đầu bài cuối
        return true;
      }
      m.index = nextIndex(1);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ audio / timer
  function audioMsg() {
    const a = pc.audio;
    return {
      type: MSG.AUDIO,
      volume: Math.round(a.volume),
      muted: a.muted,
      brightness: a.brightness,
      micMuted: a.micMuted,
      output: a.output,
      outputs: a.outputs.map((o) => ({ id: o.id, name: o.name })),
    };
  }

  function timerRemainingNow() {
    const t = pc.timer;
    if (t.state === 'running') return Math.max(0, (t.endsAt - Date.now()) / 1000);
    return t.remainingSec;
  }

  function timerMsg() {
    const t = pc.timer;
    return {
      type: MSG.TIMER,
      state: t.state,
      durationSec: t.durationSec,
      remainingSec: Math.round(timerRemainingNow() * 10) / 10,
      onDone: t.onDone,
      fadeVolume: t.fadeVolume,
      pomodoro: t.pomodoro ? Object.assign({}, t.pomodoro) : null,
    };
  }

  function runPhase() {
    const t = pc.timer;
    t.durationSec = pomodoroPhaseSec(t.pomodoro);
    t.remainingSec = t.durationSec;
    t.endsAt = Date.now() + t.durationSec * 1000;
    t.state = 'running';
  }

  function endPomodoro() {
    const t = pc.timer;
    if (t.pomodoro && t.plainDurationSec != null) t.durationSec = t.plainDurationSec;
    t.pomodoro = null;
    t.plainDurationSec = null;
  }

  /** Pomodoro: hết pha → chuông (PC) + tự chạy pha kế, hoặc chờ timer.skip */
  function pomodoroPhaseDone() {
    const t = pc.timer;
    if (t.pomodoro.autoStart) {
      Object.assign(t.pomodoro, pomodoroNext(t.pomodoro));
      runPhase();
    } else {
      t.state = 'done';
      t.remainingSec = 0;
    }
  }

  /** @returns {{timer:boolean, audio:boolean, media:boolean}} các nhánh thay đổi */
  function stepTimer() {
    const t = pc.timer;
    const ch = { timer: false, audio: false, media: false };
    if (t.state !== 'running') return ch;
    const rem = timerRemainingNow();
    if (t.pomodoro) {
      if (rem <= 0) {
        pomodoroPhaseDone();
        ch.timer = true;
      }
      return ch;
    }

    // giảm dần âm lượng trong 5 phút cuối
    if (t.fadeVolume && rem <= 300) {
      const v = Math.round(pc.audio.baseVolume * (rem / 300));
      if (v !== Math.round(pc.audio.volume)) {
        pc.audio.volume = v;
        ch.audio = true;
      }
    }

    if (rem <= 0) {
      t.state = 'done';
      t.remainingSec = 0;
      ch.timer = true;
      if (pc.audio.volume !== pc.audio.baseVolume && t.onDone === 'bell') {
        pc.audio.volume = pc.audio.baseVolume;
        ch.audio = true;
      }
      if (t.onDone === 'stopMedia') {
        if (pc.media.available) pc.media.state = 'paused';
        pc.audio.volume = pc.audio.baseVolume;
        ch.media = ch.audio = true;
        setTimeout(() => resetTimer(true), 4000);
      }
    }
    return ch;
  }

  function resetTimer(emitNow) {
    const t = pc.timer;
    const wasFading = t.fadeVolume && t.state !== 'idle' && !t.pomodoro;
    endPomodoro();
    t.state = 'idle';
    t.remainingSec = t.durationSec;
    t.endsAt = 0;
    if (wasFading && pc.audio.volume !== pc.audio.baseVolume) {
      pc.audio.volume = pc.audio.baseVolume;
      if (emitNow) emit(audioMsg());
    }
    if (emitNow) emit(timerMsg());
  }

  // ------------------------------------------------------------------ vòng lặp "PC"
  function tick() {
    const nowMs = Date.now();
    const dt = Math.min(5, (nowMs - lastTick) / 1000);
    lastTick = nowMs;
    tickCount++;

    stepStats();
    const trackChanged = stepMedia(dt);
    const tch = stepTimer();

    emit(statsMsg());
    if (trackChanged || tch.media || tickCount % 5 === 0) emit(mediaMsg());
    if (tch.audio || tickCount % 10 === 0) emit(audioMsg());
    if (tch.timer || (pc.timer.state === 'running' && tickCount % 5 === 0)) emit(timerMsg());
    if (tickCount % 900 === 0) emit(weatherMsg());
  }

  // ------------------------------------------------------------------ sóng âm (?viz=1)
  /** ~25 khung/giây khi có đăng ký; im lặng (đang dừng) → chỉ gửi khung 0 mỗi 500ms làm nhịp sống */
  function syncViz() {
    const want = !!options.vizFrames && vizSub && connected;
    if (want && !vizTimer) vizTimer = setInterval(stepViz, 40);
    if (!want && vizTimer) {
      clearInterval(vizTimer);
      vizTimer = 0;
    }
  }
  function stepViz() {
    const playing = pc.media.available && pc.media.state === 'playing';
    const t = Date.now() / 1000;
    const kick = Math.exp(-((t * 2) % 1) * 6);
    let any = false;
    for (let i = 0; i < vizBands.length; i++) {
      const x = i / (vizBands.length - 1);
      const target = playing
        ? clamp((1 - x * 0.55) * (35 + 45 * Math.random()) + (x < 0.25 ? 30 * kick : 0) - 10, 0, 100)
        : 0;
      vizBands[i] = Math.round(vizBands[i] + (target - vizBands[i]) * 0.5);
      if (vizBands[i] > 0) any = true;
    }
    const nowMs = Date.now();
    if (!any && nowMs - vizLastSent < 500) return;
    vizLastSent = nowMs;
    emit({ type: MSG.VIZ, bands: vizBands.slice() });
  }

  // ------------------------------------------------------------------ tốc độ gõ
  function syncKeys() {
    const want = keysSub && connected;
    if (want && !keysTimer) {
      const err = options.keys === 'noaccess' ? 'no-access' : null;
      emit({ type: MSG.KEYS, available: !err, error: err, devices: err ? 0 : 1 });
      if (!err) keysTimer = setInterval(stepKeys, 50); // như PC: bản tin mỗi 50 ms
    }
    if (!want && keysTimer) {
      clearInterval(keysTimer);
      keysTimer = 0;
    }
  }
  function stepKeys() {
    if (scenarioName === 'idle') return;
    const nowMs = Date.now();
    if (nowMs >= typist.until) {
      typist.typing = !typist.typing || Math.random() < 0.25; // thỉnh thoảng hai đợt liền nhau
      if (typist.typing) {
        // đa số 3–6 phím/giây (36–72 WPM), đôi khi bứt lên 7–10 phím/giây
        typist.target = Math.random() < 0.2 ? 7 + Math.random() * 3 : 2.5 + Math.random() * 3.5;
        typist.until = nowMs + 2500 + Math.random() * 9000;
      } else {
        typist.target = 0;
        typist.until = nowMs + (Math.random() < 0.2 ? 8000 + Math.random() * 10000 : 900 + Math.random() * 4000);
      }
    }
    typist.kps += (typist.target - typist.kps) * 0.13;
    // phân phối Poisson cho số phím trong 50 ms, có "ngập ngừng" ngắn giữa các từ
    const lambda = typist.kps * 0.05 * (Math.random() < 0.12 ? 0.2 : 1.1);
    let n = 0;
    let p = Math.exp(-lambda);
    let acc = p;
    const u = Math.random();
    while (u > acc && n < 6) {
      n++;
      p *= lambda / n;
      acc += p;
    }
    if (n > 0) emit({ type: MSG.KEYS, n });
  }

  function emit(msg) {
    if (!connected || !onMessage) return;
    onMessage(msg);
    if (msg.type === MSG.MEDIA) syncLyrics(msg);
  }

  // Lời bài hát: như server — bài đổi → "lyrics" rỗng ngay, có kết quả tra cứu sau ~0.4 giây
  let lyricsKey = null;
  function syncLyrics(m) {
    const key = m.available ? m.source + '\n' + m.title : null;
    if (key === lyricsKey) return;
    lyricsKey = key;
    const head = { type: MSG.LYRICS, title: m.available ? m.title : null, source: m.available ? m.source : null };
    onMessage(Object.assign({ lines: [] }, head));
    const lines = m.available ? fakeLyrics(track()) : [];
    if (!lines.length) return;
    setTimeout(() => {
      if (connected && onMessage && lyricsKey === key) onMessage(Object.assign({ lines }, head));
    }, 400);
  }

  /** Thời tiết giả: nhiệt độ theo giờ trong ngày, trời đổi mỗi giờ (như server lấy Open-Meteo 15 phút/lần) */
  function weatherMsg() {
    const d = new Date();
    const h = d.getHours() + d.getMinutes() / 60;
    const isDay = h >= 6 && h < 18;
    const kinds = [
      { code: 2, desc: 'Partly cloudy', icon: isDay ? 'cloud-sun' : 'cloud-moon' },
      { code: 3, desc: 'Overcast', icon: 'cloud' },
      { code: 61, desc: 'Rain', icon: 'rain' },
      { code: 0, desc: 'Clear', icon: isDay ? 'sun' : 'moon' },
    ];
    const k = kinds[d.getHours() % kinds.length];
    return {
      type: MSG.WEATHER,
      place: 'Hanoi',
      tempC: Math.round(22 + 5 * Math.sin(((h - 9) / 24) * 2 * Math.PI)),
      code: k.code,
      desc: k.desc,
      icon: k.icon,
      isDay,
      hiC: 27,
      loC: 18,
      humidity: 78,
      updatedAt: Math.floor(Date.now() / 1000),
    };
  }

  function sendSnapshot() {
    lyricsKey = null;
    emit({ type: MSG.HELLO, host: pc.host, protocol: PROTOCOL_VERSION });
    emit(statsMsg());
    emit(mediaMsg());
    emit(audioMsg());
    emit(timerMsg());
    emit(weatherMsg());
  }

  function goOnline() {
    clearTimeout(retryTimer);
    connected = true;
    vizSub = false; // như server thật: kết nối mới chưa đăng ký sóng âm
    keysSub = false;
    android.reset();
    ai.reset();
    lastTick = Date.now();
    if (onStatus) onStatus(STATUS.ONLINE);
    sendSnapshot();
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, 1000);
  }

  /** Mất kết nối trong `ms` (Infinity = mãi mãi), có mô phỏng các lần thử kết nối lại. */
  function goOffline(ms, onBack) {
    connected = false;
    android.reset();
    ai.reset();
    syncViz();
    syncKeys();
    clearInterval(tickTimer);
    clearTimeout(offlineTimer);
    clearTimeout(retryTimer);
    if (onStatus) onStatus(STATUS.OFFLINE);
    const until = Date.now() + ms;
    const delays = [1000, 2000, 5000];
    let attempt = 0;
    const retry = () => {
      if (!onStatus) return;
      onStatus(STATUS.CONNECTING);
      retryTimer = setTimeout(() => {
        if (Date.now() >= until) {
          if (onBack) onBack();
          goOnline();
          return;
        }
        onStatus(STATUS.OFFLINE);
        retryTimer = setTimeout(retry, delays[Math.min(attempt++, delays.length - 1)]);
      }, 600);
    };
    retryTimer = setTimeout(retry, delays[attempt++]);
  }

  // ------------------------------------------------------------------ xử lý command
  /** @returns {string|null} lỗi, null nếu OK */
  function handle(cmd) {
    const m = pc.media;
    const a = pc.audio;
    const t = pc.timer;
    const v = cmd.value;
    switch (cmd.action) {
      case ACTION.VIZ_SUBSCRIBE:
        vizSub = !!v;
        syncViz();
        return null;
      case ACTION.AI_SUBSCRIBE:
        ai.subscribe(v);
        return null;
      case ACTION.ANDROID_SUBSCRIBE:
        android.subscribe(v);
        return null;
      case ACTION.ANDROID_RUN:
        return android.run(cmd.id, v);
      case ACTION.KEYS_SUBSCRIBE:
        keysSub = !!v;
        syncKeys();
        return null;
      case ACTION.MEDIA_PLAY_PAUSE:
        if (!m.available) return 'no-media';
        m.state = m.state === 'playing' ? 'paused' : 'playing';
        emit(mediaMsg());
        return null;
      case ACTION.MEDIA_NEXT:
      case ACTION.MEDIA_PREV:
        if (!m.available) return 'no-media';
        if (cmd.action === ACTION.MEDIA_PREV && m.positionSec > 3) m.positionSec = 0;
        else {
          m.index = nextIndex(cmd.action === ACTION.MEDIA_NEXT ? 1 : -1);
          m.positionSec = 0;
        }
        emit(mediaMsg());
        return null;
      case ACTION.MEDIA_SEEK:
        if (!m.available) return 'no-media';
        if (typeof v !== 'number' || !isFinite(v)) return 'bad-value';
        m.positionSec = clamp(v, 0, track().durationSec - 1);
        emit(mediaMsg());
        return null;
      case ACTION.MEDIA_SET_SHUFFLE:
        if (!m.available) return 'no-media';
        if (typeof v !== 'boolean') return 'bad-value';
        if (pc.modes[m.source].shuffle == null) return 'not-supported';
        pc.modes[m.source].shuffle = v;
        emit(mediaMsg());
        return null;
      case ACTION.MEDIA_SET_LOOP:
        if (!m.available) return 'no-media';
        if (LOOP_MODES.indexOf(v) < 0) return 'bad-value';
        if (pc.modes[m.source].loop == null) return 'not-supported';
        pc.modes[m.source].loop = v;
        emit(mediaMsg());
        return null;
      case ACTION.MEDIA_SELECT_SOURCE:
        if (!PLAYLISTS[v]) return 'unknown-source';
        if (!m.available || m.source !== v) {
          pc.media = { available: true, source: v, index: 0, state: 'playing', positionSec: 0 };
        }
        emit(mediaMsg());
        return null;

      case ACTION.AUDIO_SET_VOLUME:
        if (typeof v !== 'number') return 'bad-value';
        a.volume = a.baseVolume = clamp(Math.round(v), 0, 100);
        if (a.muted && a.volume > 0) a.muted = false;
        emit(audioMsg());
        return null;
      case ACTION.AUDIO_TOGGLE_MUTE:
        a.muted = !a.muted;
        emit(audioMsg());
        return null;
      case ACTION.AUDIO_SET_BRIGHTNESS:
        if (a.brightness == null) return 'unsupported';
        if (typeof v !== 'number') return 'bad-value';
        a.brightness = clamp(Math.round(v), 0, 100);
        emit(audioMsg());
        return null;
      case ACTION.AUDIO_TOGGLE_MIC:
        a.micMuted = !a.micMuted;
        emit(audioMsg());
        return null;
      case ACTION.AUDIO_SET_OUTPUT:
        if (!a.outputs.some((o) => o.id === v)) return 'unknown-output';
        a.output = v;
        emit(audioMsg());
        return null;

      case ACTION.SYSTEM_SCREENSHOT:
      case ACTION.SYSTEM_FULLSCREEN:
      case ACTION.SYSTEM_LOCK:
        return null;
      case ACTION.APP_LAUNCH:
        return v === 'browser' ? null : 'unknown-app';

      case ACTION.TIMER_START:
        if (typeof v !== 'number' || v <= 0) return 'bad-value';
        if (t.state !== 'idle' && !t.pomodoro) a.volume = a.baseVolume;
        endPomodoro();
        t.durationSec = Math.round(v);
        t.remainingSec = t.durationSec;
        t.endsAt = Date.now() + t.durationSec * 1000;
        t.state = 'running';
        emit(timerMsg());
        return null;
      case ACTION.TIMER_PAUSE:
        if (t.state !== 'running') return 'not-running';
        t.remainingSec = timerRemainingNow();
        t.state = 'paused';
        emit(timerMsg());
        return null;
      case ACTION.TIMER_RESUME:
        if (t.state !== 'paused') return 'not-paused';
        t.endsAt = Date.now() + t.remainingSec * 1000;
        t.state = 'running';
        emit(timerMsg());
        return null;
      case ACTION.TIMER_RESET:
        resetTimer(true);
        return null;
      case ACTION.TIMER_ADD_SEC: {
        if (typeof v !== 'number') return 'bad-value';
        if (t.state === 'idle' || t.state === 'done') return 'not-running';
        t.durationSec += v;
        if (t.state === 'running') t.endsAt += v * 1000;
        else t.remainingSec += v;
        emit(timerMsg());
        return null;
      }
      case ACTION.TIMER_SET_ON_DONE:
        if (TIMER_ON_DONE.indexOf(v) < 0) return 'bad-value';
        t.onDone = v;
        emit(timerMsg());
        return null;
      case ACTION.TIMER_POMODORO: {
        const cfg = parsePomodoro(v);
        if (!cfg) return 'bad-value';
        if (!t.pomodoro) {
          if (t.state !== 'idle' && a.volume !== a.baseVolume) {
            a.volume = a.baseVolume;
            emit(audioMsg());
          }
          t.plainDurationSec = t.durationSec;
        }
        t.pomodoro = Object.assign(cfg, { phase: 'focus', round: 1 });
        runPhase();
        emit(timerMsg());
        return null;
      }
      case ACTION.TIMER_SKIP:
        if (!t.pomodoro) return 'not-pomodoro';
        if (t.state === 'idle') return 'not-running';
        Object.assign(t.pomodoro, pomodoroNext(t.pomodoro));
        runPhase();
        emit(timerMsg());
        return null;
      case ACTION.TIMER_SET_AUTO_START:
        if (typeof v !== 'boolean') return 'bad-value';
        if (!t.pomodoro) return 'not-pomodoro';
        t.pomodoro.autoStart = v;
        emit(timerMsg());
        return null;
      case ACTION.TIMER_SET_FADE:
        t.fadeVolume = !!v;
        if (!t.fadeVolume && a.volume !== a.baseVolume) {
          a.volume = a.baseVolume;
          emit(audioMsg());
        }
        emit(timerMsg());
        return null;
      default:
        return 'unknown-action';
    }
  }

  // ------------------------------------------------------------------ giao diện DataSource
  return {
    connect(onMsg, onStat) {
      onMessage = onMsg;
      onStatus = onStat;
      onStatus(STATUS.CONNECTING);
      setTimeout(() => {
        goOnline();
        if (scenarioName === 'offline') {
          // có dữ liệu một lúc rồi mất kết nối (UI phải giữ số liệu cuối)
          setTimeout(() => goOffline(Infinity), 1500);
        }
      }, 300);
    },

    send(cmd) {
      return new Promise((resolve, reject) => {
        if (!connected) {
          reject(new Error('offline'));
          return;
        }
        setTimeout(() => {
          if (!connected) {
            reject(new Error('offline'));
            return;
          }
          if (failRate > 0 && Math.random() < failRate) {
            resolve(makeAck(cmd.id, false, 'mock-failure'));
            return;
          }
          const err = handle(cmd);
          resolve(makeAck(cmd.id, !err, err));
        }, rnd(50, 150));
      });
    },

    disconnect() {
      connected = false;
      android.reset();
    ai.reset();
      syncViz();
      syncKeys();
      clearInterval(tickTimer);
      clearTimeout(offlineTimer);
      clearTimeout(retryTimer);
      onMessage = null;
      onStatus = null;
    },

    /** Chỉ dành cho bảng debug (?debug=1). UI không phụ thuộc vào phần này. */
    debug: {
      scenario: scenarioName,
      scenarios: Object.keys(SCENARIOS),
      setHot(on) {
        pc.hot = !!on;
      },
      isHot: () => pc.hot,
      dropConnection(ms) {
        goOffline(ms || 8000);
      },
      setFailRate(r) {
        failRate = clamp(Number(r) || 0, 0, 1);
      },
      getFailRate: () => failRate,
      setBrightnessSupported(on) {
        pc.audio.brightness = on ? 60 : null;
        emit(audioMsg());
      },
      setMediaAvailable(on) {
        pc.media = on ? makeMedia({ source: 'Spotify', playing: true }) : makeMedia({ source: null });
        emit(mediaMsg());
      },
      finishTimerIn(sec) {
        const t = pc.timer;
        t.durationSec = Math.max(t.durationSec, sec);
        t.endsAt = Date.now() + sec * 1000;
        t.state = 'running';
        emit(timerMsg());
      },
    },
  };
}

/** value của timer.pomodoro → cấu hình, hoặc null nếu sai (giống server/sscpc/core/timer.py) */
function parsePomodoro(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  const keys = ['focusSec', 'shortSec', 'longSec'];
  for (let i = 0; i < keys.length; i++) {
    const x = v[keys[i]];
    if (typeof x !== 'number' || !(x >= 60 && x <= 4 * 3600)) return null;
    out[keys[i]] = Math.round(x);
  }
  const r = v.rounds == null ? 4 : v.rounds;
  if (typeof r !== 'number' || Math.floor(r) !== r || r < 1 || r > 12) return null;
  out.rounds = r;
  const auto = v.autoStart == null ? true : v.autoStart;
  if (typeof auto !== 'boolean') return null;
  out.autoStart = auto;
  return out;
}
