// debug.js — bảng debug nhỏ góc dưới (chỉ khi ?debug=1).
// Ép trạng thái linh vật (qua store.local), và nếu nguồn dữ liệu có cung cấp
// `debug` (mock có) thì thêm các nút ép mất kết nối, CPU nóng, lỗi ack…
// File này KHÔNG import nguồn dữ liệu nào: main.js truyền `sourceDebug` vào.

import { MASCOT_STATES } from './components/mascot.js';
import { ACTION } from '../data/protocol.js';

/**
 * @param {ReturnType<import('../data/store.js').createStore>} store
 * @param {object|null} sourceDebug  source.debug nếu có
 */
export function mountDebug(store, sourceDebug) {
  const root = document.createElement('div');
  root.className = 'debug';
  root.setAttribute('data-noswipe', '');
  root.innerHTML =
    '<div class="debug__panel">' +
    '<div class="debug__row"><b>Mascot</b><select data-k="mascot"><option value="">auto</option>' +
    MASCOT_STATES.map((s) => '<option value="' + s + '">' + s + '</option>').join('') +
    '</select></div>' +
    (sourceDebug
      ? '<div class="debug__row"><b>Source</b>' +
        '<button data-k="drop">Drop connection 8s</button>' +
        '<button data-k="hot">CPU hot</button>' +
        '<button data-k="fail">Ack errors 50%</button></div>' +
        '<div class="debug__row"><b>Data</b>' +
        '<button data-k="bri">Has brightness</button>' +
        '<button data-k="media">Has media</button>' +
        '<button data-k="done">Timer done in 5s</button></div>' +
        '<div class="debug__row"><b>Scenario</b>' +
        (sourceDebug.scenarios || [])
          .map((s) => '<button data-scn="' + s + '"' + (s === sourceDebug.scenario ? ' class="is-on"' : '') + '>' + s + '</button>')
          .join('') +
        '</div>'
      : '<div class="debug__row">The current data source has no debug tools.</div>') +
    '<div class="debug__log" data-k="log"><span>Sent commands + acks appear here (and in the console).</span></div>' +
    '</div>' +
    '<button class="debug__toggle" type="button">DEBUG</button>';
  document.body.appendChild(root);

  const $ = (k) => root.querySelector('[data-k="' + k + '"]');
  const toggleBtn = root.querySelector('.debug__toggle');
  toggleBtn.addEventListener('click', () => root.classList.toggle('is-open'));
  // không để click trong bảng debug lọt ra (vd. thanh trạng thái → toàn màn hình)
  root.addEventListener('click', (e) => e.stopPropagation());

  $('mascot').addEventListener('change', (e) => store.setLocal({ mascotOverride: e.target.value || null }));

  // Nhật ký lệnh/ack ngay trên màn hình (để test trực tiếp trên điện thoại, không cần DevTools)
  const logEl = $('log');
  const MAX = 8;
  window.addEventListener('ssc:log', (e) => {
    const d = e.detail;
    const line = document.createElement('div');
    line.className = 'debug__line is-' + d.kind;
    const tm = new Date(d.t);
    line.textContent = ('0' + tm.getMinutes()).slice(-2) + ':' + ('0' + tm.getSeconds()).slice(-2) + ' ' + d.text;
    logEl.insertBefore(line, logEl.firstChild);
    while (logEl.childNodes.length > MAX) logEl.removeChild(logEl.lastChild);
    // nháy nút DEBUG khi panel đóng để biết có lệnh mới
    toggleBtn.classList.remove('is-ping');
    void toggleBtn.offsetWidth;
    toggleBtn.classList.add('is-ping');
  });

  if (!sourceDebug) return;
  const d = sourceDebug;
  const flag = (btn, on) => btn.classList.toggle('is-on', !!on);

  $('drop').addEventListener('click', () => d.dropConnection(8000));
  $('hot').addEventListener('click', (e) => {
    d.setHot(!d.isHot());
    flag(e.currentTarget, d.isHot());
  });
  flag($('hot'), d.isHot());
  $('fail').addEventListener('click', (e) => {
    d.setFailRate(d.getFailRate() > 0 ? 0 : 0.5);
    flag(e.currentTarget, d.getFailRate() > 0);
  });
  flag($('fail'), d.getFailRate() > 0);

  let bri = true;
  flag($('bri'), bri);
  $('bri').addEventListener('click', (e) => {
    bri = !bri;
    d.setBrightnessSupported(bri);
    flag(e.currentTarget, bri);
  });
  store.subscribe((s) => !!(s.media && s.media.available), (on) => flag($('media'), on));
  $('media').addEventListener('click', () => {
    const s = store.getState();
    d.setMediaAvailable(!(s.media && s.media.available));
  });
  $('done').addEventListener('click', () => {
    const t = store.getState().timer;
    if (t && t.onDone !== 'bell') store.dispatch(ACTION.TIMER_SET_ON_DONE, 'bell');
    d.finishTimerIn(5);
  });

  root.querySelectorAll('[data-scn]').forEach((b) =>
    b.addEventListener('click', () => {
      const u = new URL(location.href);
      u.searchParams.set('scenario', b.getAttribute('data-scn'));
      location.href = u.toString();
    })
  );
}
