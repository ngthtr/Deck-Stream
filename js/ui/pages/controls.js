// controls.js — TRANG 2, hai cột:
//   trái (~60%): ô media (ảnh bìa · tên bài / nghệ sĩ / nguồn · thanh tiến trình · nút nhỏ ngay dưới
//                · 1 dòng lời bài hát nếu PC tìm được lời có mốc thời gian, không thì ẩn)
//                + 4 ô nút nhỏ 2×2 (Mic · Âm thanh ra · Khóa máy · ô "+" để trống)
//   phải (~40%): sóng âm (dữ liệu thật từ PC nếu có, không thì giả lập — xem visualizer.js)
//                + ngay dưới: núm Âm lượng · Độ sáng
//                + dưới cùng: tốc độ gõ phím trên PC (typing.js; PC chỉ gửi số lần nhấn)
// Nút media: Prev / Play-Pause / Next + 2 nút phụ theo ngữ cảnh:
//   nhạc có hỗ trợ (shuffle/loop ≠ null) → Trộn bài · Lặp lại (tắt → danh sách → 1 bài)
//   video, hoặc trình phát không hỗ trợ → Tua lùi / tới 10 giây

import { ACTION, LOOP_MODES, SEEK_STEP_SEC, STATUS } from '../../data/protocol.js';
import { mediaPosition } from '../../data/selectors.js';
import { CONFIG } from '../../config.js';
import { icon, refs, setIcon, setText, toggleClass, clamp, storage } from '../dom.js';
import { fmtDuration } from '../format.js';
import { createTicker } from '../ticker.js';
import { createKnob } from '../components/knob.js';
import { openSheet } from '../components/sheet.js';
import { createVisualizer } from '../components/visualizer.js';
import { openConfirm } from '../components/confirm.js';
import { createTypingMeter } from '../components/typing.js';

const TEMPLATE =
  '<div class="ctl" data-ref="ctl">' +
  // ---- media (chạm vào ảnh bìa / tiêu đề / lời bài hát để phóng to chiếm cả cột trái)
  '<section class="card media is-empty" data-ref="media">' +
  '<div class="media__main">' +
  '<div class="media__head" data-ref="mediaHead">' +
  '<div class="media__art" data-ref="art">' + icon('note') + '<img data-ref="artImg" alt="" hidden></div>' +
  '<div class="media__info">' +
  '<div class="media__title" data-ref="title"></div>' +
  '<div class="media__meta"><span class="media__artist" data-ref="artist"></span>' +
  '<button class="media__source" type="button" data-ref="source" aria-haspopup="dialog">' +
  '<span data-ref="sourceName"></span>' + icon('chevron-down') + '</button></div>' +
  '<div class="media__empty">Nothing playing</div>' +
  '</div>' +
  '</div>' +
  '<div class="media__seek" data-ref="seek" data-noswipe role="slider" aria-label="Progress" tabindex="0">' +
  '<div class="hbar"><div class="hbar__fill" data-ref="progress"></div></div>' +
  '<span class="media__time" data-ref="time">0:00 / 0:00</span></div>' +
  '<div class="media__btns">' +
  '<button class="btn-round media__mode" type="button" data-ref="shuffle" aria-label="Shuffle" aria-pressed="false">' + icon('shuffle') + '</button>' +
  '<button class="btn-round media__skip" type="button" data-ref="back" aria-label="Back ' + SEEK_STEP_SEC + ' seconds">' + icon('back-10') + '</button>' +
  '<button class="btn-round" type="button" data-ref="prev" aria-label="Previous">' + icon('prev') + '</button>' +
  '<button class="btn-round btn-round--accent" type="button" data-ref="play" aria-label="Play / Pause">' + icon('play') + '</button>' +
  '<button class="btn-round" type="button" data-ref="next" aria-label="Next">' + icon('next') + '</button>' +
  '<button class="btn-round media__skip" type="button" data-ref="fwd" aria-label="Forward ' + SEEK_STEP_SEC + ' seconds">' + icon('fwd-10') + '</button>' +
  '<button class="btn-round media__mode" type="button" data-ref="loop" aria-label="Repeat: off">' + icon('repeat') + '</button>' +
  '</div>' +
  '<div class="media__lyric" data-ref="lyric" aria-hidden="true"></div>' +
  '<div class="media__lyrics" data-ref="lyrics" aria-hidden="true">' +
  '<div class="media__ll is-far" data-ref="ll0"></div>' +
  '<div class="media__ll is-near" data-ref="ll1"></div>' +
  '<div class="media__ll is-cur" data-ref="ll2"></div>' +
  '<div class="media__ll is-near" data-ref="ll3"></div>' +
  '<div class="media__ll is-far" data-ref="ll4"></div>' +
  '</div>' +
  '</div>' +
  '</section>' +
  // ---- sóng âm + núm xoay (cột phải)
  '<section class="card ctl__viz" aria-hidden="true"><div class="viz" data-ref="viz"></div></section>' +
  '<div class="ctl__knobs">' +
  '<div data-ref="vol"></div>' +
  '<div data-ref="bri"></div>' +
  '</div>' +
  '<section class="card ctl__type" data-ref="typing" aria-label="Typing speed"></section>' +
  // ---- 4 ô nút (cột trái, dưới ô media)
  '<div class="ctl__tiles">' +
  tile('mic', 'mic-off', 'Mic') +
  tile('output', 'headphones', 'Audio output', 'aria-haspopup="dialog"') +
  tile('lock', 'lock', 'Lock PC') +
  '<div class="tile tile--dashed" aria-label="Empty slot — assignable later">' + icon('plus') + '</div>' +
  '</div>' +
  '</div>';

function tile(ref, ic, label, extra) {
  return '<button class="tile" type="button" data-ref="' + ref + '" ' + (extra || '') + '>' +
    icon(ic) + '<span class="tile__label" data-ref="' + ref + 'Label">' + label + '</span></button>';
}

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountControls(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  const dispatch = store.dispatch;
  let active = false;

  // ---------------------------------------------------------------- sóng âm + tốc độ gõ
  // PC chỉ thu âm / đọc bàn phím khi có điện thoại đăng ký (trang này đang hiển thị);
  // đăng ký lại sau mỗi lần kết nối.
  const viz = createVisualizer(r.viz, { getFrame: store.viz });
  const typing = createTypingMeter(r.typing, { getKeys: store.keys, onKeys: store.onKeys });
  let liveWanted = false;
  let liveSent = null;
  function syncLiveSubs() {
    const online = store.getState().conn.status === STATUS.ONLINE;
    if (!online) {
      liveSent = null; // kết nối lại → PC đã quên đăng ký
      return;
    }
    if (liveSent === liveWanted) return;
    liveSent = liveWanted;
    dispatch(ACTION.VIZ_SUBSCRIBE, liveWanted);
    dispatch(ACTION.KEYS_SUBSCRIBE, liveWanted).then((ack) => {
      // server cũ chưa có tính năng này → báo trong ô thay vì chờ mãi
      if (liveWanted) typing.setServerError(ack.ok ? null : ack.error || 'error');
    });
  }
  store.subscribe((s) => s.conn.status, syncLiveSubs);

  // ---------------------------------------------------------------- media
  const playIcon = r.play.querySelector('.icon');
  let media = null;
  let scrub = null; // đang kéo thanh tiến trình: phân số 0..1

  r.play.addEventListener('click', () => dispatch(ACTION.MEDIA_PLAY_PAUSE));
  r.prev.addEventListener('click', () => dispatch(ACTION.MEDIA_PREV));
  r.next.addEventListener('click', () => dispatch(ACTION.MEDIA_NEXT));
  r.shuffle.addEventListener('click', () => {
    if (media && media.shuffle != null) dispatch(ACTION.MEDIA_SET_SHUFFLE, !media.shuffle);
  });
  r.loop.addEventListener('click', () => {
    if (!media || media.loop == null) return;
    const i = LOOP_MODES.indexOf(media.loop);
    dispatch(ACTION.MEDIA_SET_LOOP, LOOP_MODES[(i + 1) % LOOP_MODES.length]);
  });
  function skip(step) {
    if (!media || !media.available || !media.durationSec) return;
    dispatch(ACTION.MEDIA_SEEK, clamp(Math.round(mediaPosition(media) + step), 0, media.durationSec));
  }
  r.back.addEventListener('click', () => skip(-SEEK_STEP_SEC));
  r.fwd.addEventListener('click', () => skip(SEEK_STEP_SEC));
  r.source.addEventListener('click', () => {
    if (!media || !media.available) return;
    const list = media.sources && media.sources.length ? media.sources : [media.source];
    openSheet({
      title: 'Playback source',
      items: list.map((name) => ({ id: name, label: name, icon: 'note', checked: name === media.source })),
      onSelect: (name) => dispatch(ACTION.MEDIA_SELECT_SOURCE, name),
    });
  });

  // bấm/kéo để tua
  function fracAt(e) {
    const rect = r.seek.querySelector('.hbar').getBoundingClientRect();
    return clamp((e.clientX - rect.left) / (rect.width || 1), 0, 1);
  }
  r.seek.addEventListener('pointerdown', (e) => {
    if (!media || !media.available || !media.durationSec) return;
    try {
      r.seek.setPointerCapture(e.pointerId);
    } catch (err) { /* bỏ qua */ }
    scrub = { id: e.pointerId, f: fracAt(e) };
    renderProgress();
  });
  r.seek.addEventListener('pointermove', (e) => {
    if (!scrub || e.pointerId !== scrub.id) return;
    scrub.f = fracAt(e);
    renderProgress();
  });
  function endScrub(e) {
    if (!scrub || e.pointerId !== scrub.id) return;
    const f = scrub.f;
    scrub = null;
    if (media && media.durationSec) dispatch(ACTION.MEDIA_SEEK, Math.round(f * media.durationSec));
  }
  r.seek.addEventListener('pointerup', endScrub);
  r.seek.addEventListener('pointercancel', (e) => {
    if (scrub && e.pointerId === scrub.id) scrub = null;
    renderProgress();
  });
  r.seek.addEventListener('keydown', (e) => {
    if (!media || !media.available) return;
    const step = e.key === 'ArrowRight' ? SEEK_STEP_SEC : e.key === 'ArrowLeft' ? -SEEK_STEP_SEC : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    skip(step);
  });

  function renderProgress() {
    if (!media || !media.available) return;
    const d = media.durationSec || 0;
    const pos = scrub ? scrub.f * d : mediaPosition(media);
    const f = d > 0 ? pos / d : 0;
    r.progress.style.transform = 'scaleX(' + clamp(f, 0, 1).toFixed(4) + ')';
    setText(r.time, fmtDuration(pos) + ' / ' + fmtDuration(d));
    if (scrub) renderLyric(); // kéo thanh tua: lời chạy theo
  }
  const progressTicker = createTicker(renderProgress, 500);

  // ---------------------------------------------------------------- phóng to ô media (giống "chỉ đồng hồ")
  let mediaExpanded = storage.get(CONFIG.storageKeys.mediaExpanded, false) === true;
  function setMediaExpanded(on) {
    mediaExpanded = !!on;
    storage.set(CONFIG.storageKeys.mediaExpanded, mediaExpanded);
    toggleClass(r.ctl, 'is-media-expanded', mediaExpanded);
    lyricIdx = -2;
    if (lyricLines) renderLyric();
  }
  r.media.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('button, .media__seek')) return;
    setMediaExpanded(!mediaExpanded);
  });

  // ---------------------------------------------------------------- lời bài hát (1 dòng khi gọn, 5 dòng khi phóng to)
  // Chỉ hiện khi lời thuộc đúng bài đang phát (cùng tên bài + nguồn) và có mốc thời gian.
  const lyricSlots = [r.ll0, r.ll1, r.ll2, r.ll3, r.ll4];
  let lyricLines = null; // [[giây, câu], ...] của bài hiện tại, hoặc null
  let lyricIdx = -2;
  function findLine(lines, pos) {
    // câu cuối cùng có mốc ≤ vị trí (tìm nhị phân); -1 = chưa tới câu đầu
    let lo = 0;
    let hi = lines.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid][0] <= pos) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }
  function renderLyric() {
    if (!lyricLines || !media || !media.available) return;
    const d = media.durationSec || 0;
    const pos = scrub ? scrub.f * d : mediaPosition(media);
    const i = findLine(lyricLines, pos + CONFIG.lyricLeadSec);
    if (i === lyricIdx) return;
    lyricIdx = i;
    const text = i >= 0 ? String(lyricLines[i][1] || '') : '';
    setText(r.lyric, text || '♪'); // nhạc dạo / chưa tới câu đầu
    toggleClass(r.lyric, 'is-gap', !text);
    for (let k = 0; k < 5; k++) {
      const idx = i + (k - 2);
      const t = idx >= 0 && idx < lyricLines.length ? String(lyricLines[idx][1] || '') : '';
      setText(lyricSlots[k], k === 2 ? (t || '♪') : t);
      if (k === 2) toggleClass(lyricSlots[k], 'is-gap', !t);
    }
  }
  setMediaExpanded(mediaExpanded);
  const lyricTicker = createTicker(renderLyric, 200);
  function syncLyric() {
    const L = store.getState().lyrics;
    const ok = !!(media && media.available && L && L.lines.length &&
      L.title === media.title && (L.source == null || L.source === media.source));
    const lines = ok ? L.lines : null;
    if (lines !== lyricLines) {
      lyricLines = lines;
      lyricIdx = -2;
    }
    toggleClass(r.media, 'has-lyric', ok);
    if (ok) renderLyric();
    lyricTicker.set(ok && active && media.state === 'playing');
  }
  store.subscribe((s) => s.lyrics, syncLyric, { immediate: false });

  let lastArt = null;
  r.artImg.addEventListener('error', () => {
    r.artImg.hidden = true;
  });

  store.subscribe((s) => s.media, (m) => {
    media = m;
    const ok = !!(m && m.available);
    toggleClass(r.media, 'is-empty', !ok);
    r.play.disabled = r.prev.disabled = r.next.disabled = !ok;
    // nút phụ: trộn/lặp khi trình phát hỗ trợ (thường là nhạc), ngược lại tua ±10s
    const modes = ok && m.kind !== 'video' && (m.shuffle != null || m.loop != null);
    toggleClass(r.media, 'has-modes', modes);
    r.back.disabled = r.fwd.disabled = !ok || !m.durationSec; // luồng trực tiếp: không tua được
    if (modes) {
      r.shuffle.disabled = m.shuffle == null;
      toggleClass(r.shuffle, 'is-on', !!m.shuffle);
      r.shuffle.setAttribute('aria-pressed', String(!!m.shuffle));
      const loop = m.loop || 'none';
      r.loop.disabled = m.loop == null;
      toggleClass(r.loop, 'is-on', loop !== 'none');
      setIcon(r.loop.querySelector('.icon'), loop === 'track' ? 'repeat-one' : 'repeat');
      r.loop.setAttribute('aria-label', 'Repeat: ' + (loop === 'track' ? 'one' : loop === 'playlist' ? 'all' : 'off'));
    }
    viz.setPlaying(ok && m.state === 'playing');
    syncLyric();
    if (!ok) {
      if (lastArt) {
        lastArt = null;
        r.artImg.hidden = true;
        r.artImg.removeAttribute('src');
      }
      progressTicker.stop();
      return;
    }
    setText(r.title, m.title || 'Unknown title');
    setText(r.artist, m.artist || '');
    setText(r.sourceName, m.source || '');
    r.source.setAttribute('aria-label', 'Source: ' + (m.source || '') + '. Tap to change');
    setIcon(r.art.querySelector('.icon'), m.kind === 'video' ? 'film' : 'note');
    const art = m.artUrl || null;
    if (art !== lastArt) {
      lastArt = art;
      if (art) {
        r.artImg.src = art;
        r.artImg.hidden = false;
      } else {
        r.artImg.hidden = true;
        r.artImg.removeAttribute('src');
      }
    }
    setIcon(playIcon, m.state === 'playing' ? 'pause' : 'play');
    r.play.setAttribute('aria-label', m.state === 'playing' ? 'Pause' : 'Play');
    renderProgress();
    progressTicker.set(active && m.state === 'playing');
  });

  // ---------------------------------------------------------------- âm lượng (núm xoay)
  // Tăng vượt CONFIG.volumeConfirmAbove (20%) phải xác nhận; đồng ý → tăng tiếp được cho tới khi
  // âm lượng hạ lại ≤ mức đó (từ điện thoại hay từ PC). Bật lại tiếng ở mức cao cũng hỏi.
  const LOUD = CONFIG.volumeConfirmAbove;
  const LOUD_GRACE_MS = 60000; // đồng ý mà chưa tăng trong 60s thì lần sau hỏi lại
  let loudOkAt = 0; // 0 = chưa đồng ý
  let lastVol = null;
  function loudAllowed() {
    if (LOUD == null) return true;
    if (!loudOkAt) return false;
    return (lastVol != null && lastVol > LOUD) || performance.now() - loudOkAt < LOUD_GRACE_MS;
  }
  function askLoud(then) {
    openConfirm({
      title: 'Raise volume above ' + LOUD + '%?',
      message: 'Loud audio can hurt your hearing, especially with headphones.',
      confirmLabel: 'Allow',
      cancelLabel: 'Cancel',
      icon: 'volume',
      onConfirm: () => {
        loudOkAt = performance.now();
        if (then) then();
      },
    });
  }
  const vol = createKnob(r.vol, {
    name: 'Volume',
    icon: 'volume',
    buttonLabel: 'Mute / unmute',
    throttleMs: CONFIG.sliderThrottleMs,
    onInput: (v) => dispatch(ACTION.AUDIO_SET_VOLUME, v),
    onChange: (v) => dispatch(ACTION.AUDIO_SET_VOLUME, v),
    onButton: () => {
      const unmuteLoud = !loudAllowed() && audio && audio.muted && audio.volume > LOUD;
      if (unmuteLoud) askLoud(() => dispatch(ACTION.AUDIO_TOGGLE_MUTE));
      else dispatch(ACTION.AUDIO_TOGGLE_MUTE);
    },
    limit: () => (loudAllowed() ? null : LOUD),
    onLimit: () => askLoud(null),
  });

  const bri = createKnob(r.bri, {
    name: 'Brightness',
    icon: 'sun',
    throttleMs: CONFIG.sliderThrottleMs,
    onInput: (v) => dispatch(ACTION.AUDIO_SET_BRIGHTNESS, v),
    onChange: (v) => dispatch(ACTION.AUDIO_SET_BRIGHTNESS, v),
  });

  let audio = null;
  store.subscribe((s) => s.audio, (a) => {
    audio = a;
    if (!a) return;
    // vừa hạ từ trên mức an toàn xuống ≤ mức đó → lần sau tăng lại phải hỏi
    if (LOUD != null && lastVol != null && lastVol > LOUD && a.volume <= LOUD) loudOkAt = 0;
    lastVol = a.volume;
    vol.set(a.volume);
    vol.setMuted(a.muted);
    vol.setLabel(a.muted ? 'Muted' : null);
    vol.setIcon(a.muted || a.volume === 0 ? 'volume-off' : 'volume');

    // độ sáng = null → PC không hỗ trợ (máy bàn chưa cài ddcutil…)
    const noBri = a.brightness == null;
    bri.setDisabled(noBri);
    bri.setLabel(noBri ? 'Not supported' : null);
    bri.setIcon(noBri ? 'sun-off' : 'sun');
    if (!noBri) bri.set(a.brightness);

    // Mic: đang tắt → màu --danger
    toggleClass(r.mic, 'is-danger', a.micMuted);
    setIcon(r.mic.querySelector('.icon'), a.micMuted ? 'mic-off' : 'mic');
    setText(r.micLabel, a.micMuted ? 'Mic off' : 'Mic on');
    r.mic.setAttribute('aria-pressed', String(!!a.micMuted));

    const out = (a.outputs || []).filter((o) => o.id === a.output)[0];
    setText(r.outputLabel, out ? out.name : 'Audio output');
    setIcon(r.output.querySelector('.icon'), outputIcon(out));
  });

  // ---------------------------------------------------------------- các nút
  function run(btn, action, value) {
    btn.classList.add('is-busy');
    btn.classList.remove('is-error', 'is-done');
    return dispatch(action, value).then((ack) => {
      btn.classList.remove('is-busy');
      if (ack.ok) {
        void btn.offsetWidth;
        btn.classList.add('is-done');
        setTimeout(() => btn.classList.remove('is-done'), 500);
      } else {
        btn.classList.add('is-error');
        setTimeout(() => btn.classList.remove('is-error'), 1200);
      }
      return ack;
    });
  }

  r.mic.addEventListener('click', () => run(r.mic, ACTION.AUDIO_TOGGLE_MIC));
  r.output.addEventListener('click', () => {
    if (!audio || !audio.outputs) return;
    openSheet({
      title: 'Audio device',
      items: audio.outputs.map((o) => ({ id: o.id, label: o.name, icon: outputIcon(o), checked: o.id === audio.output })),
      onSelect: (id) => run(r.output, ACTION.AUDIO_SET_OUTPUT, id),
    });
  });
  r.lock.addEventListener('click', () => run(r.lock, ACTION.SYSTEM_LOCK));

  return {
    setActive(on) {
      active = on;
      viz.setActive(on);
      typing.setActive(on);
      liveWanted = on;
      syncLiveSubs();
      progressTicker.set(on && !!(media && media.available && media.state === 'playing'));
      syncLyric();
    },
  };
}

function outputIcon(o) {
  if (!o) return 'speaker';
  const s = (o.id + ' ' + o.name).toLowerCase();
  return /hp|head|tai nghe|phone/.test(s) ? 'headphones' : 'speaker';
}
