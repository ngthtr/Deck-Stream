// screensaver.js — TRANG 6 (tab cuối): bộ sưu tập màn hình chờ (Vehicles, Aquarium…).
// Cho phép chọn màn hình chờ theo từng list (mở bằng sheet có tiêu đề nhóm) hoặc chuyển nhanh < >.
// Góc dưới trái: trình phát nhạc cục bộ (list nhạc, vd. GTA VI) — ĐỘC LẬP với hoạt cảnh:
// đổi hoạt cảnh không dừng nhạc, và list nào cũng phát được ở hoạt cảnh nào.
// Nút loa cạnh tên hoạt cảnh: bật/tắt âm thanh môi trường (mưa, gió, sấm… theo mùa của hoạt cảnh).

import { CONFIG } from '../../config.js';
import { icon, refs, setText, setIcon, toggleClass, storage } from '../dom.js';
import { openSheet } from '../components/sheet.js';
import { COLLECTIONS, ALL_SCREENSAVERS, findScreensaver } from '../components/screensavers/registry.js';
import { PLAYLISTS } from '../components/screensavers/music/playlists.js';
import { createMusicPlayer } from '../components/screensavers/music/player.js';
import { createAmbience } from '../components/screensavers/ambience/player.js';

const TEMPLATE =
  '<div class="ss">' +
    '<div class="ss__stage" data-ref="stage"></div>' +
    '<div class="ss__bar ssm" data-ref="music">' +
      '<button type="button" class="ss__pick ssm__pick" data-ref="mpick" aria-label="Choose music">' +
        icon('note', 'ssm__note') +
        '<span class="ss__label ssm__label" data-ref="mlabel">Music</span>' +
      '</button>' +
      '<span class="ssm__ctl" data-ref="mctl">' +
        '<button type="button" class="ss__nav" data-ref="mprev" aria-label="Previous track">' + icon('prev') + '</button>' +
        '<button type="button" class="ss__nav ssm__play" data-ref="mplay" aria-label="Play / pause music">' + icon('play') + '</button>' +
        '<button type="button" class="ss__nav" data-ref="mnext" aria-label="Next track">' + icon('next') + '</button>' +
      '</span>' +
    '</div>' +
    '<div class="ss__bar" data-ref="bar">' +
      '<button type="button" class="ss__nav" data-ref="sound" aria-label="Scene sounds">' + icon('volume') + '</button>' +
      '<button type="button" class="ss__nav" data-ref="prev" aria-label="Previous screensaver">' + icon('chevron-left') + '</button>' +
      '<button type="button" class="ss__pick" data-ref="pick" aria-label="Choose screensaver">' +
        '<span class="ss__label" data-ref="label"></span>' +
        icon('chevron-down', 'ss__chev') +
      '</button>' +
      '<button type="button" class="ss__nav" data-ref="next" aria-label="Next screensaver">' + icon('chevron-right') + '</button>' +
    '</div>' +
  '</div>';

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountScreensaver(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);

  let active = false;
  let current = null;
  let mounted = null;

  const ambience = createAmbience();
  let muted = !!storage.get(CONFIG.storageKeys.ambienceMuted, false);

  function setMuted(on) {
    muted = on;
    ambience.setMuted(on);
    setIcon(r.sound.firstElementChild, on ? 'volume-off' : 'volume');
    r.sound.setAttribute('aria-pressed', String(!on));
  }

  function select(id, persist) {
    const next = findScreensaver(id);
    if (current && current.id === next.id && mounted) return;

    if (mounted) {
      mounted.setActive(false);
      mounted.destroy();
      mounted = null;
    }

    current = next;
    setText(r.label, next.name);
    ambience.reset();
    r.sound.hidden = !next.ambience;
    mounted = next.mount(r.stage, store, ambience);
    if (active) mounted.setActive(true);
    if (persist) storage.set(CONFIG.storageKeys.screensaver, next.id);
  }

  function stepBy(delta) {
    const idx = ALL_SCREENSAVERS.indexOf(current);
    const nextIdx = (idx + delta + ALL_SCREENSAVERS.length) % ALL_SCREENSAVERS.length;
    select(ALL_SCREENSAVERS[nextIdx].id, true);
  }

  function openPicker() {
    const items = [];
    COLLECTIONS.forEach((col) => {
      items.push({ header: col.name });
      col.items.forEach((it) => {
        items.push({
          id: it.id,
          label: it.name,
          checked: current && current.id === it.id,
        });
      });
    });
    openSheet({
      title: 'Screensavers',
      cols: true,
      items,
      onSelect(id) {
        select(id, true);
      },
    });
  }

  // ---------------------------------------------------------------- Nhạc (độc lập với hoạt cảnh)
  const music = createMusicPlayer();

  function trackLabel(tr) {
    return tr.title + ' · ' + tr.artist;
  }

  function musicItems() {
    const st = music.getState();
    const items = [];
    PLAYLISTS.forEach((pl) => {
      let group = null;
      pl.tracks.forEach((tr, i) => {
        const g = tr.group ? pl.name + ' · ' + tr.group : pl.name;
        if (g !== group) {
          group = g;
          items.push({ header: g });
        }
        items.push({
          id: pl.id + ':' + i,
          label: trackLabel(tr) + (music.isMissing(pl.id, tr.id) ? '  (no file)' : ''),
          checked: st.playlistId === pl.id && st.index === i,
        });
      });
    });
    if (st.playlistId) {
      items.push({ header: 'Playback' });
      items.push({ id: 'stop', label: 'Stop music', icon: 'stop' });
    }
    return items;
  }

  function openMusic() {
    openSheet({
      title: 'Music',
      cols: true,
      items: musicItems(),
      onSelect(id) {
        if (id === 'stop') {
          music.stop();
          return;
        }
        const k = id.lastIndexOf(':');
        music.play(id.slice(0, k), Number(id.slice(k + 1)));
      },
    });
  }

  music.subscribe((st) => {
    const tr = music.track();
    setText(r.mlabel, st.error === 'noFiles' ? 'No audio files' : tr ? trackLabel(tr) : 'Music');
    toggleClass(r.music, 'has-track', !!tr);
    toggleClass(r.music, 'is-playing', st.playing);
    toggleClass(r.music, 'is-loading', st.loading && !st.playing);
    setIcon(r.mplay.firstElementChild, st.playing || st.loading ? 'pause' : 'play');
    if (tr) storage.set(CONFIG.storageKeys.music, { playlist: st.playlistId, track: tr.id });
    else if (!st.error) storage.set(CONFIG.storageKeys.music, null);
  });

  r.mpick.addEventListener('click', openMusic);
  r.mplay.addEventListener('click', () => {
    const st = music.getState();
    music.toggle(!(st.playing || st.loading));
  });
  r.mprev.addEventListener('click', () => music.prev());
  r.mnext.addEventListener('click', () => music.next());

  // Nhớ bài đang chọn (không tự phát: trình duyệt cần thao tác chạm trước khi phát tiếng)
  const savedMusic = storage.get(CONFIG.storageKeys.music, null);
  if (savedMusic && savedMusic.playlist) {
    PLAYLISTS.forEach((pl) => {
      if (pl.id !== savedMusic.playlist) return;
      pl.tracks.forEach((tr, i) => {
        if (tr.id === savedMusic.track) music.cue(pl.id, i);
      });
    });
  }

  // Không để chạm vào thanh chọn / thanh nhạc lan xuống màn hình chờ bên dưới
  [r.bar, r.music].forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
  });

  r.prev.addEventListener('click', () => stepBy(-1));
  r.next.addEventListener('click', () => stepBy(1));
  r.pick.addEventListener('click', openPicker);
  r.sound.addEventListener('click', () => {
    setMuted(!muted);
    storage.set(CONFIG.storageKeys.ambienceMuted, muted);
  });
  setMuted(muted);

  // Khôi phục màn hình chờ đã chọn lần trước (mặc định: 911 GT3 RS · Highway)
  const saved = storage.get(CONFIG.storageKeys.screensaver, ALL_SCREENSAVERS[0].id);
  select(saved, false);

  return {
    setActive(on) {
      active = !!on;
      if (mounted) mounted.setActive(active);
      ambience.setActive(active);
    },
    get active() {
      return active;
    },
  };
}
