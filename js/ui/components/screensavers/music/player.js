// player.js — Trình phát nhạc cục bộ trên điện thoại cho tab màn hình chờ.
// Thuộc về trang, KHÔNG thuộc về hoạt cảnh: đổi hoạt cảnh không dừng/đổi nhạc và ngược lại.
// Không gửi gì lên PC (khác với điều khiển media ở trang Controls).

import { findPlaylist } from './playlists.js';

const BASE = 'assets/music/';
/** Bấm "bài trước" khi đã phát quá bấy nhiêu giây thì quay lại đầu bài */
const RESTART_SEC = 3;

/**
 * @typedef {{
 *   playlistId: string|null, index: number, playing: boolean, loading: boolean,
 *   error: null|'noFiles'
 * }} MusicState
 */

export function createMusicPlayer() {
  const audio = new Audio();
  audio.preload = 'none';

  /** @type {MusicState} */
  const state = { playlistId: null, index: -1, playing: false, loading: false, error: null };
  const listeners = [];
  const missing = {}; // "playlist/trackId" → true: file không mở được trong phiên này
  let loaded = false; // audio đang giữ một bài (để bỏ qua sự kiện error khi tự xoá src)
  let failStreak = 0; // số bài lỗi liên tiếp — bằng số bài trong list thì dừng hẳn
  let dir = 1; // hướng đi khi gặp bài lỗi

  function emit() {
    for (let i = 0; i < listeners.length; i++) listeners[i](state);
  }
  function set(patch) {
    let changed = false;
    for (const k in patch) {
      if (state[k] !== patch[k]) {
        state[k] = patch[k];
        changed = true;
      }
    }
    if (changed) emit();
  }

  function playlist() {
    return state.playlistId ? findPlaylist(state.playlistId) : null;
  }
  function track() {
    const pl = playlist();
    return pl && pl.tracks[state.index] ? pl.tracks[state.index] : null;
  }

  function load(playlistId, index, autoplay) {
    const pl = findPlaylist(playlistId);
    if (!pl || !pl.tracks.length) return;
    const i = ((index % pl.tracks.length) + pl.tracks.length) % pl.tracks.length;
    const tr = pl.tracks[i];
    loaded = true;
    audio.src = BASE + pl.dir + '/' + encodeURIComponent(tr.file);
    set({ playlistId: pl.id, index: i, error: null, loading: autoplay, playing: false });
    updateSession();
    if (autoplay) start();
  }

  function start() {
    if (!loaded) {
      if (state.playlistId) load(state.playlistId, Math.max(0, state.index), true);
      return;
    }
    set({ loading: true });
    const p = audio.play();
    if (p && p.catch) {
      p.catch((e) => {
        // NotAllowedError (chưa có thao tác người dùng) / AbortError (đổi bài giữa chừng): chỉ hạ cờ
        if (e && e.name !== 'AbortError') set({ loading: false, playing: false });
      });
    }
  }

  function step(delta, autoplay) {
    const pl = playlist();
    if (!pl) return;
    dir = delta < 0 ? -1 : 1;
    load(pl.id, state.index + delta, autoplay);
  }

  audio.addEventListener('playing', () => {
    failStreak = 0;
    set({ playing: true, loading: false, error: null });
  });
  audio.addEventListener('pause', () => set({ playing: false, loading: false }));
  audio.addEventListener('waiting', () => set({ loading: true }));
  audio.addEventListener('ended', () => {
    dir = 1;
    step(1, true);
  });
  audio.addEventListener('error', () => {
    if (!loaded) return;
    const pl = playlist();
    const tr = track();
    if (!pl || !tr) return;
    missing[pl.id + '/' + tr.id] = true;
    failStreak++;
    if (failStreak >= pl.tracks.length) {
      // Không bài nào mở được: dừng hẳn, báo thiếu file
      failStreak = 0;
      loaded = false;
      audio.removeAttribute('src');
      set({ playing: false, loading: false, error: 'noFiles' });
      return;
    }
    step(dir, true); // bỏ qua bài thiếu file
  });

  // Nút điều khiển trên màn hình khoá / tai nghe Bluetooth (Media Session, Chrome ≥ 73)
  const ms = navigator.mediaSession;
  function updateSession() {
    if (!ms || typeof window.MediaMetadata !== 'function') return;
    const tr = track();
    const pl = playlist();
    try {
      ms.metadata = tr ? new window.MediaMetadata({ title: tr.title, artist: tr.artist, album: pl ? pl.name : '' }) : null;
    } catch (e) { /* bỏ qua */ }
  }
  if (ms && ms.setActionHandler) {
    const on = (name, fn) => {
      try {
        ms.setActionHandler(name, fn);
      } catch (e) { /* trình duyệt không hỗ trợ action này */ }
    };
    on('play', () => api.toggle(true));
    on('pause', () => api.toggle(false));
    on('previoustrack', () => api.prev());
    on('nexttrack', () => api.next());
  }

  const api = {
    /** @returns {MusicState} */
    getState: () => state,
    track,
    playlist,
    isMissing: (playlistId, trackId) => !!missing[playlistId + '/' + trackId],

    /** @param {(s:MusicState)=>void} cb @returns {()=>void} */
    subscribe(cb) {
      listeners.push(cb);
      return () => {
        const i = listeners.indexOf(cb);
        if (i >= 0) listeners.splice(i, 1);
      };
    },

    /** Chọn bài và phát ngay (gọi từ thao tác chạm để trình duyệt cho phép phát tiếng). */
    play(playlistId, index) {
      failStreak = 0;
      dir = 1;
      load(playlistId, index, true);
    },

    /** Chỉ ghi nhớ bài (khôi phục khi mở app), không phát. */
    cue(playlistId, index) {
      const pl = findPlaylist(playlistId);
      if (!pl || !pl.tracks[index]) return;
      set({ playlistId: pl.id, index, playing: false, loading: false, error: null });
      updateSession();
    },

    /** Bật/tắt; force = true → phát, false → dừng tạm. */
    toggle(force) {
      const want = force == null ? audio.paused : !!force;
      if (want) {
        failStreak = 0;
        start();
      } else {
        audio.pause();
      }
    },

    next() {
      failStreak = 0;
      step(1, true);
    },

    prev() {
      failStreak = 0;
      if (loaded && audio.currentTime > RESTART_SEC) {
        audio.currentTime = 0;
        if (audio.paused) start();
        return;
      }
      step(-1, true);
    },

    /** Tắt nhạc và bỏ chọn bài. */
    stop() {
      loaded = false;
      audio.pause();
      audio.removeAttribute('src');
      try {
        audio.load();
      } catch (e) { /* bỏ qua */ }
      set({ playlistId: null, index: -1, playing: false, loading: false, error: null });
      updateSession();
    },
  };
  return api;
}
