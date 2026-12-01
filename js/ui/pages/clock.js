// clock.js — TRANG 3: đồng hồ + lịch + ô hẹn giờ gọn bên phải.
//  • Bình thường: hàng trên = đồng hồ · ngày dương / âm · đang phát; dưới = lịch tháng (có âm lịch,
//    ngày nghỉ lễ, sinh nhật) + ô đếm ngược tới 2 sự kiện gần nhất (ngày lễ / sinh nhật).
//  • Chạm vào đồng hồ = ẩn/hiện ô hẹn giờ và lịch ("chỉ đồng hồ": đồng hồ chiếm cả trang).
//  • Chạm một ngày trên lịch: xem ngày âm, ngày lễ, sinh nhật của ngày đó; thêm / sửa sinh nhật.
//  • Ô hẹn giờ chỉ giữ thứ dùng thường xuyên: vòng tròn (kéo quanh vòng để chọn 1–60 phút),
//    3 chip, nút Bắt đầu/Tạm dừng, Đặt lại, ⚙. Các tuỳ chọn còn lại nằm trong menu ⚙:
//    Hẹn giờ/Bấm giờ, Khi hết giờ, Giảm dần âm lượng, Màn hình tối, Chỉ hiện đồng hồ.
// Hẹn giờ chạy ở PC: UI chỉ hiển thị và nội suy giây giữa 2 lần cập nhật.
// Bấm giờ, "Màn hình tối" và "Chỉ hiện đồng hồ" là tính năng cục bộ của điện thoại.

import { ACTION } from '../../data/protocol.js';
import { timerRemaining } from '../../data/selectors.js';
import { CONFIG } from '../../config.js';
import { icon, refs, setIcon, setText, toggleClass, storage, vibrate } from '../dom.js';
import { fmtClock, fmtDate, fmtCountdown, fmtStopwatch, pad2 } from '../format.js';
import { createTicker } from '../ticker.js';
import { createRing } from '../components/ring.js';
import { openSheet } from '../components/sheet.js';
import { createCalendar } from '../components/calendar.js';
import { openBirthdayForm } from '../components/birthday-form.js';
import { solarToLunar, canChi } from '../../calendar/lunar.js';
import { dayMarks, upcoming } from '../../calendar/events.js';
import { getBirthdays, onBirthdaysChange, saveBirthday, deleteBirthday } from '../../calendar/birthdays.js';

const ON_DONE = [
  { value: 'bell', label: 'Bell', icon: 'bell' },
  { value: 'stopMedia', label: 'Stop media', icon: 'stop' },
  { value: 'sleep', label: 'Sleep PC', icon: 'moon', warn: true },
  { value: 'shutdown', label: 'Shut down', icon: 'power', warn: true },
];
const onDoneInfo = (v) => ON_DONE.filter((o) => o.value === v)[0] || ON_DONE[0];

const TEMPLATE =
  '<div class="clk" data-ref="clk">' +
  // ---- trái: đồng hồ (chạm để vào/thoát "chỉ đồng hồ") + lịch + đếm ngược
  '<div class="clk__left">' +
  '<div class="clk__face" data-ref="left" role="button" tabindex="0" aria-label="Tap to focus the clock">' +
  '<div class="clock" aria-live="off"><span data-ref="hm">--:--</span><span class="clock__s" data-ref="sec">--</span></div>' +
  '<div class="clk__info">' +
  '<div class="clock__date" data-ref="date"></div>' +
  '<div class="clock__wx" data-ref="wx">' + icon('cloud') + '<span class="wx__t" data-ref="wxT"></span>' +
  '<span class="wx__d" data-ref="wxD"></span><span class="wx__r" data-ref="wxR"></span></div>' +
  '<div class="clock__lunar" data-ref="lunar"></div>' +
  '<div class="clock__timer" data-ref="mini">' + icon('timer') + '<span data-ref="miniText"></span></div>' +
  '<div class="np"><button class="np__btn" type="button" data-ref="npBtn" aria-label="Play / Pause">' + icon('play') + '</button>' +
  '<span class="np__text" data-ref="npText">Nothing playing</span></div>' +
  '</div>' +
  '</div>' +
  '<div class="clk__cal">' +
  '<section class="card" data-ref="cal" aria-label="Calendar"></section>' +
  '<section class="card cd" data-ref="cd" role="button" tabindex="0" aria-label="Upcoming holidays and birthdays">' +
  '<div class="cd__label">Coming up</div>' +
  '<div class="cd__main"><span class="cd__num" data-ref="cdNum">--</span><span class="cd__unit" data-ref="cdUnit"></span></div>' +
  '<div class="cd__name" data-ref="cdName">' + icon('flag') + '<span data-ref="cdNameText"></span></div>' +
  '<div class="cd__date" data-ref="cdDate"></div>' +
  '<div class="cd__next" data-ref="cdNext">' + icon('flag') + '<span class="cd__next-name" data-ref="cdNextName"></span>' +
  '<span class="cd__next-days" data-ref="cdNextDays"></span></div>' +
  '</section>' +
  '</div>' +
  '</div>' +
  // ---- phải: hẹn giờ / bấm giờ
  '<section class="card timer" data-ref="card" aria-label="Timer">' +
  '<div class="timer__main">' +
  '<div class="timer__ringcell" data-ref="ringCell"></div>' +
  '<div class="sw" data-ref="sw">' +
  '<div class="sw__label">Stopwatch</div>' +
  '<div class="sw__time" data-ref="swTime">00:00.0</div>' +
  '<div class="sw__laps" data-ref="swLaps"></div>' +
  '</div>' +
  '</div>' +
  '<div class="chips" data-ref="chips"></div>' +
  '<div class="timer__actions">' +
  '<button class="btn btn--accent" type="button" data-ref="primary">Start</button>' +
  '<button class="btn btn--icon" type="button" data-ref="secondary" aria-label="Reset">' + icon('restart') + '</button>' +
  '<button class="btn btn--icon" type="button" data-ref="settings" aria-label="Timer options" aria-haspopup="dialog">' +
  icon('sliders') + '</button>' +
  '</div>' +
  '</section>' +
  '</div>';

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountClock(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  const dispatch = store.dispatch;
  let active = false;

  // ================================================================ ĐỒNG HỒ
  let lastDateKey = '';
  let cal = null;
  let wx = null; // message "weather" gần nhất (khai báo sớm: renderClock dùng tới)
  function renderClock() {
    const d = new Date();
    setText(r.hm, fmtClock(d));
    setText(r.sec, pad2(d.getSeconds()));
    if (d.getSeconds() === 0 && wx) renderWeather();
    const key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    if (key !== lastDateKey) {
      lastDateKey = key;
      setText(r.date, fmtDate(d));
      const L = solarToLunar(d.getDate(), d.getMonth() + 1, d.getFullYear());
      setText(r.lunar, 'Lunar ' + L.day + '/' + L.month + (L.leap ? ' (leap)' : '') + ' · ' + canChi(L.year));
      if (cal) cal.setToday(d);
      renderCountdown();
    }
  }
  const clockTicker = createTicker(renderClock, 1000, { align: true });

  // ================================================================ LỊCH + ĐẾM NGƯỢC
  cal = createCalendar(r.cal, {
    getMarks: (from, to) => dayMarks(from, to, getBirthdays()),
    onDay: openDaySheet,
    onAdd: () => {
      const t = new Date();
      addBirthday(t.getDate(), t.getMonth() + 1, false);
    },
  });

  function renderCountdown() {
    const list = upcoming(new Date(), getBirthdays(), 2);
    const a = list[0];
    const b = list[1];
    toggleClass(r.cd, 'is-empty', !a);
    toggleClass(r.cd, 'is-today', !!a && a.days === 0);
    if (a) {
      setText(r.cdNum, a.days === 0 ? 'Today' : a.days);
      setText(r.cdUnit, a.days === 0 ? '' : a.days === 1 ? 'day' : 'days');
      setText(r.cdNameText, eventName(a));
      setIcon(r.cdName.querySelector('.icon'), a.kind === 'birthday' ? 'cake' : 'flag');
      toggleClass(r.cd, 'is-bday', a.kind === 'birthday');
      setText(r.cdDate, fmtShortDate(a.start));
    }
    toggleClass(r.cdNext, 'is-on', !!b);
    if (b) {
      setText(r.cdNextName, eventName(b));
      setText(r.cdNextDays, b.days === 0 ? 'today' : b.days + (b.days === 1 ? ' day' : ' days'));
      setIcon(r.cdNext.querySelector('.icon'), b.kind === 'birthday' ? 'cake' : 'flag');
      toggleClass(r.cdNext, 'is-bday', b.kind === 'birthday');
    }
  }

  function openUpcomingSheet() {
    const list = upcoming(new Date(), getBirthdays(), 8);
    openSheet({
      title: 'Coming up',
      items: list.map((e, i) => ({
        id: String(i),
        label: eventName(e) + ' — ' + fmtShortDate(e.start) + ' · ' +
          (e.days === 0 ? 'today' : e.days + (e.days === 1 ? ' day' : ' days')),
        icon: e.kind === 'birthday' ? 'cake' : 'flag',
      })),
      onSelect: () => {},
    });
  }
  r.cd.addEventListener('click', openUpcomingSheet);
  r.cd.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openUpcomingSheet();
    }
  });

  function openDaySheet(d) {
    const L = solarToLunar(d.getDate(), d.getMonth() + 1, d.getFullYear());
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const marks = dayMarks(end, end, getBirthdays()).get(
      d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())) || [];
    const bdays = getBirthdays();
    const items = [];
    marks.forEach((m, i) => {
      if (m.kind === 'holiday') items.push({ id: 'h' + i, label: m.name + (m.off ? ' — day off' : ''), icon: 'flag' });
    });
    marks.forEach((m) => {
      if (m.kind === 'birthday') items.push({ id: 'b:' + m.id, label: m.name + "'s birthday", icon: 'cake' });
    });
    items.push({ id: 'add', label: 'Add birthday on this day…', icon: 'plus' });
    if (!L.leap) items.push({ id: 'addLunar', label: 'Add lunar birthday (' + L.day + '/' + L.month + ')…', icon: 'plus' });
    openSheet({
      title: fmtLongDate(d) + ' · Lunar ' + L.day + '/' + L.month + (L.leap ? ' (leap)' : ''),
      items,
      onSelect: (id) => {
        if (id === 'add') addBirthday(d.getDate(), d.getMonth() + 1, false);
        else if (id === 'addLunar') addBirthday(L.day, L.month, true);
        else if (id.indexOf('b:') === 0) {
          const b = bdays.filter((x) => x.id === id.slice(2))[0];
          if (b) openBirthdayForm({ birthday: b, onSave: saveBirthday, onDelete: deleteBirthday });
        }
      },
    });
  }

  function addBirthday(day, month, lunar) {
    openBirthdayForm({ day, month, lunar, onSave: saveBirthday, onDelete: deleteBirthday });
  }

  onBirthdaysChange(() => {
    cal.refresh();
    renderCountdown();
  });
  renderClock();

  // ---------------------------------------------------------------- chỉ đồng hồ
  let clockOnly = storage.get(CONFIG.storageKeys.clockOnly, false) === true;
  function setClockOnly(on) {
    clockOnly = !!on;
    storage.set(CONFIG.storageKeys.clockOnly, clockOnly);
    toggleClass(r.clk, 'is-clock-only', clockOnly);
    syncTickers();
    renderTimer();
    refreshSheet();
  }
  r.left.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.np__btn')) return;
    setClockOnly(!clockOnly);
  });
  r.left.addEventListener('keydown', (e) => {
    if (e.target === r.left && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setClockOnly(!clockOnly);
    }
  });

  // ---------------------------------------------------------------- thời tiết (PC gửi; không có / cũ quá 3 giờ → ẩn)
  const wxIcon = r.wx.querySelector('.icon');
  function renderWeather() {
    const ok = !!(wx && wx.tempC != null && Date.now() / 1000 - (wx.updatedAt || 0) < 3 * 3600);
    toggleClass(r.wx, 'is-on', ok);
    if (!ok) return;
    setIcon(wxIcon, wx.icon || 'cloud');
    setText(r.wxT, wx.tempC + '°');
    setText(r.wxD, wx.desc || '');
    setText(r.wxR, wx.hiC != null && wx.loC != null ? wx.loC + '–' + wx.hiC + '°' : '');
    r.wx.setAttribute('aria-label', (wx.place ? wx.place + ': ' : '') + wx.tempC + '°C, ' + (wx.desc || '') +
      (wx.humidity != null ? ', humidity ' + wx.humidity + '%' : ''));
  }
  store.subscribe((s) => s.weather, (w) => {
    wx = w;
    renderWeather();
  });

  // ---------------------------------------------------------------- dòng "đang phát"
  const npIcon = r.npBtn.querySelector('.icon');
  r.npBtn.addEventListener('click', () => dispatch(ACTION.MEDIA_PLAY_PAUSE));
  store.subscribe((s) => s.media, (m) => {
    const ok = !!(m && m.available);
    r.npBtn.disabled = !ok;
    setText(r.npText, ok ? (m.title || '') + (m.artist ? ' — ' + m.artist : '') : 'Nothing playing');
    setIcon(npIcon, ok && m.state === 'playing' ? 'pause' : 'play');
  });

  // ================================================================ CHẾ ĐỘ
  let mode = storage.get(CONFIG.storageKeys.timerMode, 'timer') === 'stopwatch' ? 'stopwatch' : 'timer';
  function setMode(v) {
    mode = v === 'stopwatch' ? 'stopwatch' : 'timer';
    storage.set(CONFIG.storageKeys.timerMode, mode);
    applyMode();
    refreshSheet();
  }

  // ================================================================ HẸN GIỜ
  let timer = null;
  let draftSec = CONFIG.defaultTimerSec;

  const ring = createRing(r.ringCell, {
    onDial: (minutes) => {
      draftSec = minutes * 60;
      renderTimer();
    },
  });
  ring.center.innerHTML =
    '<div class="timer__remain" data-ref="remain">30:00</div>' +
    '<div class="timer__sub" data-ref="sub">' + icon('bell') + '<span data-ref="subText">Bell</span></div>';
  const rc = refs(ring.center);
  const subIcon = rc.sub.querySelector('.icon');

  // chip: chưa chạy → chọn nhanh thời lượng; đang chạy → cộng thêm phút
  const chips = [0, 1, 2].map(() => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    r.chips.appendChild(b);
    return b;
  });
  let chipMode = '';
  function renderChips() {
    const running = isActive(timer);
    const list = running ? CONFIG.timerAddMin : CONFIG.timerPresetsMin;
    const key = (running ? '+' : '') + list.join(',');
    if (key !== chipMode) {
      chipMode = key;
      chips.forEach((b, i) => {
        const m = list[i];
        b.hidden = m == null;
        if (m == null) return;
        b.textContent = (running ? '+' : '') + m + ' min';
        b.setAttribute('aria-label', running ? 'Add ' + m + ' min' : 'Set ' + m + ' min');
      });
    }
    chips.forEach((b, i) => toggleClass(b, 'is-selected', !running && list[i] * 60 === draftSec));
  }
  chips.forEach((b, i) => {
    b.addEventListener('click', () => {
      if (isActive(timer)) {
        dispatch(ACTION.TIMER_ADD_SEC, CONFIG.timerAddMin[i] * 60);
      } else {
        draftSec = CONFIG.timerPresetsMin[i] * 60;
        renderTimer();
      }
    });
  });

  // nút hành động dùng chung cho 2 chế độ
  r.primary.addEventListener('click', () => {
    if (mode === 'stopwatch') return swToggle();
    const st = timer ? timer.state : 'idle';
    if (st === 'running') dispatch(ACTION.TIMER_PAUSE);
    else if (st === 'paused') dispatch(ACTION.TIMER_RESUME);
    else if (st === 'done') dispatch(ACTION.TIMER_RESET);
    else dispatch(ACTION.TIMER_START, draftSec);
  });
  r.secondary.addEventListener('click', () => {
    if (mode === 'stopwatch') return sw.running ? swLap() : swReset();
    dispatch(ACTION.TIMER_RESET);
  });

  // ---------------------------------------------------------------- menu ⚙
  let sheet = null;
  function sheetItems() {
    const od = timer ? timer.onDone : 'bell';
    const items = [{ header: 'When time is up' }];
    ON_DONE.forEach((o) => items.push({ id: 'done:' + o.value, label: o.label, icon: o.icon, warn: o.warn, checked: od === o.value }));
    items.push(
      { header: 'Mode' },
      { id: 'mode:timer', label: 'Timer', icon: 'timer', checked: mode === 'timer' },
      { id: 'mode:stopwatch', label: 'Stopwatch', icon: 'stopwatch', checked: mode === 'stopwatch' },
      { header: 'Options' },
      { id: 'fade', label: 'Fade volume', icon: 'fade', switch: true, checked: !!(timer && timer.fadeVolume) },
      { id: 'dim', label: 'Dim screen', icon: 'dim', switch: true, checked: !!store.getState().local.dimDuringTimer },
      { id: 'clockOnly', label: 'Clock only', icon: 'clock', switch: true, checked: clockOnly }
    );
    return items;
  }
  function refreshSheet() {
    if (sheet && sheet.isOpen()) sheet.update(sheetItems());
  }
  r.settings.addEventListener('click', () => {
    sheet = openSheet({
      title: 'Timer',
      cols: true,
      keepOpen: true,
      items: sheetItems(),
      onSelect: (id) => {
        if (id.indexOf('done:') === 0) dispatch(ACTION.TIMER_SET_ON_DONE, id.slice(5));
        else if (id.indexOf('mode:') === 0) setMode(id.slice(5));
        else if (id === 'fade') dispatch(ACTION.TIMER_SET_FADE, !(timer && timer.fadeVolume));
        else if (id === 'dim') setDim(!store.getState().local.dimDuringTimer);
        else if (id === 'clockOnly') {
          setClockOnly(!clockOnly);
          if (sheet) sheet.close();
        }
      },
      onClose: () => {
        sheet = null;
      },
    });
  });

  // "Màn hình tối khi hẹn giờ" — cục bộ, lưu localStorage, dim.js đọc qua store.local
  function setDim(on) {
    storage.set(CONFIG.storageKeys.dimDuringTimer, on);
    store.setLocal({ dimDuringTimer: on });
  }
  store.subscribe((s) => !!s.local.dimDuringTimer, refreshSheet);

  // ---------------------------------------------------------------- vẽ
  function isActive(t) {
    return !!t && (t.state === 'running' || t.state === 'paused');
  }

  function renderTimer() {
    const st = timer ? timer.state : 'idle';
    const remain = st === 'running' || st === 'paused' ? timerRemaining(timer) : st === 'done' ? 0 : draftSec;
    setText(rc.remain, fmtCountdown(remain));
    // mặt núm = 60 phút (như hẹn giờ nhà bếp): cung = thời gian còn lại, vượt 60 phút thì đầy
    ring.setProgress(Math.min(remain, 3600) / 3600);
    renderChips();

    // dòng nhỏ dưới đồng hồ khi ẩn ô hẹn giờ
    const showMini = clockOnly && st !== 'idle';
    toggleClass(r.mini, 'is-on', showMini);
    if (showMini) {
      setText(r.miniText, st === 'done' ? "Time's up" : fmtCountdown(remain) + (st === 'paused' ? ' · paused' : ''));
    }
  }
  const timerTicker = createTicker(renderTimer, 250);

  // ================================================================ BẤM GIỜ (cục bộ)
  const sw = { running: false, startAt: 0, base: 0, laps: [] };
  const swElapsed = () => sw.base + (sw.running ? performance.now() - sw.startAt : 0);
  function renderSw() {
    setText(r.swTime, fmtStopwatch(swElapsed()));
  }
  const swTicker = createTicker(renderSw, 100);

  function renderLaps() {
    r.swLaps.textContent = '';
    const frag = document.createDocumentFragment();
    // 3 vòng gần nhất (mới nhất ở trên)
    for (let i = sw.laps.length - 1; i >= Math.max(0, sw.laps.length - 3); i--) {
      const lap = sw.laps[i];
      const prevTotal = i > 0 ? sw.laps[i - 1] : 0;
      ['Lap ' + (i + 1), fmtStopwatch(lap - prevTotal)].forEach((txt) => {
        const s = document.createElement('span');
        s.textContent = txt;
        frag.appendChild(s);
      });
    }
    r.swLaps.appendChild(frag);
  }
  function swToggle() {
    if (sw.running) {
      sw.base = swElapsed();
      sw.running = false;
    } else {
      sw.startAt = performance.now();
      sw.running = true;
    }
    renderSw();
    renderButtons();
    syncTickers();
  }
  function swLap() {
    if (!sw.running) return;
    sw.laps.push(swElapsed());
    renderLaps();
  }
  function swReset() {
    if (sw.running) return;
    sw.base = 0;
    sw.laps = [];
    renderSw();
    renderLaps();
    renderButtons();
  }

  // ================================================================ chung
  const secIcon = r.secondary.querySelector('.icon');
  function renderButtons() {
    if (mode === 'stopwatch') {
      setText(r.primary, sw.running ? 'Stop' : swElapsed() > 0 ? 'Resume' : 'Start');
      setIcon(secIcon, sw.running ? 'flag' : 'restart');
      r.secondary.setAttribute('aria-label', sw.running ? 'Lap' : 'Reset');
      r.secondary.disabled = !sw.running && swElapsed() === 0;
      return;
    }
    const st = timer ? timer.state : 'idle';
    setText(r.primary, st === 'running' ? 'Pause' : st === 'paused' ? 'Resume' : st === 'done' ? 'Stop bell' : 'Start');
    setIcon(secIcon, 'restart');
    r.secondary.setAttribute('aria-label', 'Reset');
    r.secondary.disabled = st === 'idle';
  }

  function syncTickers() {
    const running = !!timer && timer.state === 'running';
    // ô hẹn giờ đang hiện, hoặc dòng nhỏ dưới đồng hồ đang hiện
    timerTicker.set(active && running && (mode === 'timer' || clockOnly));
    swTicker.set(active && sw.running && mode === 'stopwatch' && !clockOnly);
  }

  function applyMode() {
    toggleClass(r.card, 'is-stopwatch', mode === 'stopwatch');
    r.card.setAttribute('aria-label', mode === 'stopwatch' ? 'Stopwatch' : 'Timer');
    renderButtons();
    renderSw();
    syncTickers();
  }

  // đăng ký sau cùng: callback có thể chạy ngay lúc đăng ký và dùng các hàm/biến ở trên
  store.subscribe((s) => s.timer, (t, prev) => {
    timer = t;
    const st = t ? t.state : 'idle';
    // về trạng thái idle (lần đầu hoặc sau reset) → nháp = thời lượng PC đang nhớ
    if (t && st === 'idle' && (!prev || prev.state !== 'idle')) draftSec = t.durationSec || draftSec;

    ring.setInteractive(st === 'idle' || st === 'done');
    toggleClass(r.card, 'is-done', st === 'done');
    toggleClass(r.mini, 'is-done', st === 'done');

    const od = onDoneInfo(t ? t.onDone : 'bell');
    setText(rc.subText, st === 'done' ? "Time's up" : od.label);
    setIcon(subIcon, st === 'done' ? 'bell' : od.icon);
    toggleClass(rc.sub, 'is-warn', st !== 'done' && !!od.warn);

    // hết giờ với "Chuông": rung nhẹ (linh vật tự chuyển timerDone)
    if (t && st === 'done' && prev && prev.state === 'running' && t.onDone === 'bell') {
      vibrate([250, 120, 250, 120, 250]);
    }

    renderButtons();
    renderTimer();
    syncTickers();
    refreshSheet();
  });

  toggleClass(r.clk, 'is-clock-only', clockOnly);
  renderSw();
  applyMode();
  renderTimer();

  return {
    setActive(on) {
      active = on;
      clockTicker.set(on);
      syncTickers();
      if (on) {
        renderSw();
        renderTimer();
      }
    },
  };
}

// ---------------------------------------------------------------- lịch: định dạng
function eventName(e) {
  return e.kind === 'birthday' ? e.name + "'s birthday" : e.name;
}

let shortFmt = null;
/** "Fri, Jan 1" */
function fmtShortDate(d) {
  if (!shortFmt) {
    try {
      shortFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    } catch (e) {
      shortFmt = { format: (x) => x.toDateString() };
    }
  }
  return shortFmt.format(d);
}

let longFmt = null;
/** "Tue, December 1, 2026" */
function fmtLongDate(d) {
  if (!longFmt) {
    try {
      longFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
    } catch (e) {
      longFmt = { format: (x) => x.toDateString() };
    }
  }
  return longFmt.format(d);
}
