// main.js — khởi động: tạo store, chọn nguồn dữ liệu theo URL, gắn UI.
//
//   ?source=mock (mặc định) | ?source=ws&url=ws://localhost:8765
//   ?scenario=normal|idle|video|hot|offline|timerDone|pomodoro   (chỉ cho mock)
//   ?fail=0.3                                         (mock: tỉ lệ ack lỗi, để thử hoàn tác)
//   ?viz=1                                            (mock: gửi khung sóng âm như PC thật)
//   ?keys=noaccess                                    (mock: PC không có quyền đọc bàn phím)
//   ?debug=1                                          (bảng debug + log command)
//
// Đây là NƠI DUY NHẤT biết đến các DataSource. Thêm nguồn mới: thêm 1 dòng vào SOURCES.

import { CONFIG } from './config.js';
import { createStore } from './data/store.js';
import { storage } from './ui/dom.js';
import { createPager } from './ui/pager.js';
import { mountShell, setShellPage } from './ui/shell.js';
import { mountOverview } from './ui/pages/overview.js';
import { mountControls } from './ui/pages/controls.js';
import { mountAi } from './ui/pages/ai.js';
import { mountClock } from './ui/pages/clock.js';
import { mountDevices } from './ui/pages/devices.js';
import { mountScreensaver } from './ui/pages/screensaver.js';
import { mountDim } from './ui/dim.js';
import { setupWakeLock, setupBurnInShift, setupVisibilityClass, setupViewportUnits } from './ui/device.js';

/** Bảng nguồn dữ liệu: tên → (params) => Promise<DataSource> */
const SOURCES = {
  mock: (p) =>
    import('./data/sources/mock.js').then((m) =>
      m.createSource({
        scenario: p.get('scenario') || 'normal',
        failRate: Number(p.get('fail')) || 0,
        vizFrames: p.get('viz') === '1',
        keys: p.get('keys') || null,
      })
    ),
  ws: (p) =>
    import('./data/sources/websocket.js').then((m) =>
      m.createSource({
        url: p.get('url') || CONFIG.defaultWsUrl,
        ackTimeoutMs: CONFIG.ackTimeoutMs,
        reconnectDelaysMs: CONFIG.reconnectDelaysMs,
        staleAfterMs: CONFIG.staleAfterMs,
      })
    ),
};

function boot() {
  setupViewportUnits(); // trước khi dựng UI: các kích thước CSS phụ thuộc --vh
  const params = new URLSearchParams(location.search);
  const debug = params.get('debug') === '1';
  const store = createStore({ debug });
  store.setLocal({ dimDuringTimer: !!storage.get(CONFIG.storageKeys.dimDuringTimer, false) });

  // ---------------------------------------------------------------- UI
  const app = document.getElementById('app');
  const pageEls = Array.prototype.slice.call(document.querySelectorAll('.page'));
  const mounts = { overview: mountOverview, controls: mountControls, ai: mountAi, clock: mountClock, devices: mountDevices,
    screensaver: mountScreensaver };
  const pages = pageEls.map((el) => mounts[el.getAttribute('data-page')](el, store));

  mountShell(app, store);
  mountDim(document.getElementById('dim'), store);
  setupVisibilityClass();

  // Trang chỉ "hoạt động" (chạy ticker / hoạt cảnh) khi đang nằm trong màn hình
  const visible = pageEls.map(() => false);
  function syncActive() {
    pageEls.forEach((el, i) => {
      const on = visible[i] && !document.hidden;
      el.classList.toggle('is-inactive', !on);
      pages[i].setActive(on);
    });
  }
  document.addEventListener('visibilitychange', syncActive);

  createPager(document.getElementById('pager'), document.getElementById('dots'), {
    storageKey: CONFIG.storageKeys.page,
    onChange: (i, el) => setShellPage(app, el.getAttribute('data-page')),
    onVisibility: (i, vis) => {
      visible[i] = vis;
      syncActive();
    },
  });
  syncActive();

  setupWakeLock();
  setupBurnInShift(app);

  // ---------------------------------------------------------------- dữ liệu
  const kind = SOURCES[params.get('source')] ? params.get('source') : 'mock';
  SOURCES[kind](params)
    .then((source) => {
      store.attachSource(source);
      if (debug) {
        import('./ui/debug.js').then((m) => m.mountDebug(store, source.debug || null));
        window.__store = store;
        console.info('[debug] data source:', kind, '— store: window.__store');
      }
    })
    .catch((err) => {
      console.error('Could not load data source', kind, err);
      store.setStatus('offline');
    });
}

boot();
