// shell.js — phần khung dùng chung mọi trang: thanh trạng thái + lớp phủ mất kết nối.

import { refs, setText, setIcon } from './dom.js';
import { CONFIG } from '../config.js';
import { fmtClock } from './format.js';
import { createTicker } from './ticker.js';
import { toggleFullscreen, setupFullscreen } from './device.js';

const CONN_LABEL = { online: 'Online', connecting: 'Connecting', offline: 'Offline' };

/**
 * @param {HTMLElement} app  #app
 * @param {ReturnType<import('../data/store.js').createStore>} store
 */
export function mountShell(app, store) {
  const bar = app.querySelector('#statusbar');
  const r = refs(bar);

  // Giờ ở thanh trạng thái (trang Đồng hồ ẩn bằng CSS: .app[data-page="clock"])
  const tick = createTicker(() => setText(r.time, fmtClock(new Date())), 1000, { align: true });
  tick.start();

  // Chạm vào thanh trạng thái = bật/tắt toàn màn hình (icon ở góc phải cho biết trạng thái)
  bar.addEventListener('click', toggleFullscreen);
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFullscreen();
    }
  });
  setupFullscreen(app, {
    auto: CONFIG.autoFullscreen,
    onChange: (on) => setIcon(r.fs, on ? 'fullscreen-exit' : 'fullscreen'),
  });

  store.subscribe((s) => s.conn.host, (host) => {
    setText(r.host, host || 'Looking for PC…');
  });

  // Pin laptop (chỉ hiện khi PC có pin; desktop trả null → ẩn)
  store.subscribe(
    (s) => {
      const b = s.stats && s.stats.battery;
      return b ? b.pct + '|' + (b.charging ? 1 : 0) : '';
    },
    () => {
      const b = store.getState().stats && store.getState().stats.battery;
      if (!b || b.pct == null) {
        r.bat.hidden = true;
        return;
      }
      r.bat.hidden = false;
      setText(r.batPct, b.pct + '%');
      setIcon(r.batIc, b.charging ? 'battery-charging' : 'battery');
      r.bat.classList.toggle('is-charging', !!b.charging);
      r.bat.classList.toggle('is-warn', !b.charging && b.pct <= 20 && b.pct > 10);
      r.bat.classList.toggle('is-danger', !b.charging && b.pct <= 10);
    }
  );

  // Trạng thái kết nối + lớp phủ "Đang kết nối lại…" (giữ nguyên số liệu cuối bên dưới)
  // Lần kết nối đầu tiên (chưa từng online) chỉ báo ở thanh trạng thái, chưa phủ mờ;
  // trừ khi nguồn báo hẳn "offline".
  store.subscribe(
    (s) => s.conn.status + '|' + s.conn.everOnline,
    () => {
      const c = store.getState().conn;
      app.setAttribute('data-conn', c.status);
      setText(r.conn, CONN_LABEL[c.status] || c.status);
      app.classList.toggle('is-offline', c.status !== 'online' && (c.everOnline || c.status === 'offline'));
    }
  );
}

/** Ghi trang hiện tại lên #app để CSS ẩn giờ ở trang Đồng hồ. */
export function setShellPage(app, pageName) {
  app.setAttribute('data-page', pageName);
}
