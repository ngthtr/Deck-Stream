// devices.js — TRANG 4: điều khiển đồng loạt các thiết bị Android đang nối với PC (adb trên PC).
//   trái (~58%): danh sách thiết bị — chạm để chọn (ô tick); "Chọn tất cả" bỏ qua chính màn hình phụ;
//                mỗi dòng: tên máy · serial · Android · Wi-Fi | pin · trạng thái (unauthorized, bootloader…)
//   phải (~42%): 9 nút lệnh cho các máy đang chọn: Reboot · Bootloader · Sideload · Stay awake · Wi-Fi ·
//                Command · Screenshot · Screen off/on (bật tắt theo màn hình các máy đang chọn) · More (recovery, Wi-Fi bật/tắt, adb root/remount,
//                adb qua Wi-Fi, ngắt kết nối, mở URL) + dải kết quả lệnh gần nhất (chạm = xem đầu ra từng máy)
//   nút ⛓ ở đầu danh sách: nối thêm máy qua Wi-Fi (adb connect ip:port)
// PC chỉ quét adb khi trang này đang hiển thị (android.subscribe). Lệnh gây gián đoạn (khởi động lại,
// tắt Wi-Fi, adb root) luôn hỏi lại; có chính màn hình phụ trong danh sách thì nói rõ.

import { ACTION, ANDROID_OP, STATUS } from '../../data/protocol.js';
import { CONFIG } from '../../config.js';
import { icon, refs, setIcon, setText, setAttr, toggleClass, storage } from '../dom.js';
import { openSheet } from '../components/sheet.js';
import { openConfirm } from '../components/confirm.js';
import { openPrompt } from '../components/prompt.js';
import { openJobOutput } from '../components/job-output.js';

const K = CONFIG.storageKeys;

const OP_LABEL = {
  reboot: 'Reboot',
  bootloader: 'Reboot to bootloader',
  recovery: 'Reboot to recovery',
  sideload: 'Reboot to sideload',
  shell: 'Command',
  stayAwake: 'Stay awake',
  wifi: 'Wi-Fi',
  wifiOn: 'Wi-Fi on',
  wifiOff: 'Wi-Fi off',
  wake: 'Screen on',
  sleep: 'Screen off',
  screenshot: 'Screenshot',
  scrcpy: 'Scrcpy',
  openUrl: 'Open URL',
  root: 'adb root',
  remount: 'adb remount',
  tcpip: 'Wireless adb',
  disconnect: 'Disconnect',
  connect: 'Connect',
};

const STATE_LABEL = {
  offline: ['Offline', 'is-danger'],
  unauthorized: ['Unauthorized', 'is-warn'],
  'no-permissions': ['No USB permission', 'is-danger'],
  fastboot: ['Bootloader', 'is-warn'],
  recovery: ['Recovery', 'is-warn'],
  sideload: ['Sideload', 'is-warn'],
  connecting: ['Connecting…', 'is-busy'],
  rebooting: ['Rebooting…', 'is-busy'],
  restarting: ['Restarting adb…', 'is-busy'],
};

const ERROR_TEXT = {
  'unknown-action': 'The PC server is too old for this page — restart ssc_server.py with the new code.',
  'forbidden-origin': 'The PC refused this page (origin). Run the server with --allow-origin <this page origin>.',
  disabled: 'Android devices are turned off on the PC (--no-android).',
  'no-adb': 'adb was not found on the PC — install Android platform-tools and put adb in PATH.',
  offline: 'PC is offline.',
};

const TEMPLATE =
  '<div class="adb">' +
  '<section class="card adb__list" aria-label="Android devices">' +
  '<div class="adb__head">' +
  '<button class="adb__all" type="button" data-ref="all" role="checkbox" aria-checked="false">' +
  '<span class="adb__check">' + icon('check') + '</span><span data-ref="allLabel">Select all</span></button>' +
  '<span class="adb__count" data-ref="count"></span>' +
  '<button class="btn-round btn-round--soft adb__add" type="button" data-ref="add" aria-label="Connect a device over Wi-Fi" title="Connect over Wi-Fi (adb connect)">' +
  icon('link') + '</button>' +
  '</div>' +
  '<div class="adb__rows" data-ref="rows"></div>' +
  '<div class="adb__empty" data-ref="empty">' + icon('phone') +
  '<span class="adb__empty-title" data-ref="emptyTitle">Looking for devices…</span>' +
  '<span class="adb__empty-hint" data-ref="emptyHint"></span></div>' +
  '</section>' +
  '<div class="adb__actions">' +
  tile('scrcpy', 'cast', 'Scrcpy') +
  tile('shot', 'screenshot', 'Screenshot') +
  tile('sleep', 'moon', 'Screen off') +
  tile('stay', 'coffee', 'Stay awake') +
  tile('wifiToggle', 'wifi', 'Wi-Fi') +
  tile('reboot', 'restart', 'Reboot') +
  tile('bootloader', 'chip', 'Bootloader') +
  tile('recovery', 'wrench', 'Recovery') +
  tile('sideload', 'sideload', 'Sideload') +
  tile('root', 'terminal', 'adb root') +
  tile('remount', 'disk', 'Remount') +
  tile('tcpip', 'link', 'Wireless') +
  tile('disconnect', 'x', 'Disconnect') +
  tile('more', 'more', 'More') +
  '</div>' +
  '<button class="card adb__job" type="button" data-ref="job" aria-label="Last command result">' +
  '<span class="adb__jobicon" data-ref="jobIcon">' + icon('terminal') + '</span>' +
  '<span class="adb__jobtext"><span class="adb__jobtitle" data-ref="jobTitle">No commands yet</span>' +
  '<span class="adb__jobsub" data-ref="jobSub">Select devices, then pick an action</span></span>' +
  '</button>' +
  '</div>';

function tile(ref, ic, label) {
  return '<button class="tile adb__tile" type="button" data-ref="' + ref + '">' + icon(ic) +
    '<span class="tile__label" data-ref="' + ref + 'Label">' + label + '</span></button>';
}

function plural(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountDevices(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  let active = false;
  let devices = [];
  /** serial đang chọn (giữ cả máy tạm vắng mặt, vd. đang khởi động lại) */
  const selected = new Set(storage.get(K.adbSelected, []) || []);
  /** máy người dùng tự chạm chọn trong phiên này — chính màn hình phụ chỉ được chọn theo cách này,
   *  không bao giờ "nhớ" từ lần trước (tránh khởi động lại nhầm chính nó) */
  const pickedNow = new Set();
  const rows = new Map(); // serial → { el, r }
  let order = '';
  let subError = null; // lỗi khi đăng ký (server cũ, origin bị chặn…)
  let localError = null; // { title, text, at } — lệnh bị PC từ chối (không có job)
  /** serial → { on, until }: trạng thái màn hình vừa ra lệnh, hiện ngay trong lúc chờ PC đọc lại máy */
  const screenWant = new Map();
  const SCREEN_WANT_MS = 8000;

  /** Màn hình đang bật? (true / false / null = không rõ), tính cả lệnh vừa gửi */
  function screenOn(d) {
    const w = screenWant.get(d.serial);
    if (w) {
      if (Date.now() < w.until && d.screenOn !== w.on) return w.on;
      screenWant.delete(d.serial); // PC đã thấy trạng thái mới / quá lâu → tin số liệu thật
    }
    return d.screenOn == null ? null : d.screenOn;
  }

  // ---------------------------------------------------------------- đăng ký với PC
  let subSent = null;
  function syncSub() {
    const online = store.getState().conn.status === STATUS.ONLINE;
    if (!online) {
      subSent = null; // kết nối lại → PC đã quên đăng ký
      return;
    }
    if (subSent === active) return;
    subSent = active;
    store.dispatch(ACTION.ANDROID_SUBSCRIBE, active).then((ack) => {
      if (!active) return;
      subError = ack.ok ? null : ack.error || 'error';
      renderList();
    });
  }
  store.subscribe((s) => s.conn.status, syncSub);

  // ---------------------------------------------------------------- chọn máy
  function saveSel() {
    storage.set(K.adbSelected, Array.from(selected));
  }
  function targets() {
    return devices.filter((d) => selected.has(d.serial));
  }
  function toggle(serial) {
    if (selected.has(serial)) selected.delete(serial);
    else {
      selected.add(serial);
      pickedNow.add(serial);
    }
    saveSel();
    renderSelection();
  }
  r.all.addEventListener('click', () => {
    const pool = devices.filter((d) => !d.self);
    const allOn = pool.length > 0 && pool.every((d) => selected.has(d.serial));
    if (allOn) devices.forEach((d) => selected.delete(d.serial));
    else pool.forEach((d) => selected.add(d.serial));
    saveSel();
    renderSelection();
  });

  // ---------------------------------------------------------------- dòng thiết bị
  function makeRow(serial) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'adb__row';
    el.setAttribute('role', 'checkbox');
    el.innerHTML =
      '<span class="adb__check">' + icon('check') + '</span>' +
      '<span class="adb__main">' +
      '<span class="adb__name"><span class="adb__model" data-ref="model"></span>' +
      '<span class="adb__self" data-ref="self">This screen</span></span>' +
      '<span class="adb__sub" data-ref="sub"></span>' +
      '</span>' +
      '<span class="adb__side">' +
      '<span class="adb__bat" data-ref="bat">' + icon('bolt', 'adb__bolt') + '<span data-ref="batText"></span></span>' +
      '<span class="adb__state" data-ref="state">' + icon('coffee', 'adb__stay') + '<span data-ref="stateText"></span></span>' +
      '</span>';
    el.addEventListener('click', () => toggle(serial));
    return { el, r: refs(el) };
  }

  function updateRow(row, d) {
    const rr = row.r;
    setText(rr.model, d.model || d.serial);
    toggleClass(rr.self, 'is-on', !!d.self);
    const parts = [];
    if (d.model) parts.push(d.serial);
    if (d.android) parts.push('Android ' + d.android);
    if (d.wifi) parts.push(d.wifi.on === false ? 'Wi-Fi off' : d.wifi.ssid || 'Wi-Fi on');
    if (d.root) parts.push('root');
    setText(rr.sub, parts.join(' · '));
    const hasBat = d.battery != null;
    setText(rr.batText, hasBat ? d.battery + '%' : '');
    toggleClass(rr.bat, 'is-on', hasBat);
    toggleClass(rr.bat, 'is-charging', !!d.charging);
    toggleClass(rr.bat, 'is-low', hasBat && d.battery <= 15 && !d.charging);
    const st = STATE_LABEL[d.state];
    let text = st ? st[0] : d.state === 'device' ? (screenOn(d) === false ? 'Screen off' : '') : d.state;
    setText(rr.stateText, text);
    ['is-danger', 'is-warn', 'is-busy'].forEach((c) => toggleClass(rr.state, c, !!st && st[1] === c));
    toggleClass(rr.state, 'is-stay', d.state === 'device' && !!d.stayAwake);
    setAttr(row.el, 'title', d.build ? d.serial + ' · ' + d.build : d.serial);
    toggleClass(row.el, 'is-unavailable', d.state !== 'device');
  }

  function renderList() {
    const s = store.getState();
    const a = s.android;
    devices = a && a.devices ? a.devices : [];
    // dòng mới / cập nhật / bỏ dòng đã mất
    const seen = {};
    let dropped = false;
    devices.forEach((d) => {
      seen[d.serial] = true;
      if (d.self && selected.has(d.serial) && !pickedNow.has(d.serial)) {
        selected.delete(d.serial);
        dropped = true;
      }
      let row = rows.get(d.serial);
      if (!row) {
        row = makeRow(d.serial);
        rows.set(d.serial, row);
      }
      updateRow(row, d);
    });
    rows.forEach((row, serial) => {
      if (!seen[serial]) {
        if (row.el.parentNode) row.el.parentNode.removeChild(row.el);
        rows.delete(serial);
      }
    });
    if (dropped) saveSel();
    const sig = devices.map((d) => d.serial).join('\n');
    if (sig !== order) {
      order = sig;
      devices.forEach((d) => r.rows.appendChild(rows.get(d.serial).el));
    }
    // trạng thái trống / lỗi
    let title = '';
    let hint = '';
    if (s.conn.status !== STATUS.ONLINE) {
      title = 'PC is offline';
    } else if (subError) {
      title = 'Devices unavailable';
      hint = ERROR_TEXT[subError] || subError;
    } else if (!a) {
      title = 'Looking for devices…';
    } else if (!a.available) {
      title = 'adb not available';
      hint = ERROR_TEXT[a.error] || a.error || '';
    } else if (!devices.length) {
      title = 'No Android devices';
      hint = 'Plug one in over USB (USB debugging on), or tap the link button to connect over Wi-Fi.';
    }
    setText(r.emptyTitle, title);
    setText(r.emptyHint, hint);
    toggleClass(r.empty, 'is-on', !!title && !devices.length);
    renderSelection();
  }

  function renderSelection() {
    rows.forEach((row, serial) => setAttr(row.el, 'aria-checked', String(selected.has(serial))));
    const t = targets();
    const pool = devices.filter((d) => !d.self);
    const allOn = pool.length > 0 && pool.every((d) => selected.has(d.serial));
    setAttr(r.all, 'aria-checked', String(allOn));
    setText(r.allLabel, allOn ? 'Clear' : 'Select all');
    r.all.disabled = !devices.length;
    setText(r.count, devices.length ? t.length + ' / ' + devices.length + ' selected' : '');
    const none = !t.length;
    ['scrcpy', 'shot', 'sleep', 'stay', 'wifiToggle', 'reboot', 'bootloader', 'recovery', 'sideload',
      'root', 'remount', 'tcpip', 'more'].forEach((k) => {
      r[k].disabled = none;
    });
    r.disconnect.disabled = !t.some((d) => d.transport === 'wifi');
    const known = t.filter((d) => d.stayAwake != null);
    const stayOn = known.length > 0 && known.every((d) => d.stayAwake);
    toggleClass(r.stay, 'is-on', stayOn);
    setAttr(r.stay, 'aria-pressed', String(stayOn));
    setText(r.stayLabel, known.length && !stayOn && known.some((d) => d.stayAwake) ? 'Stay awake (mixed)' : 'Stay awake');
    // Wi-Fi: mọi máy đã biết đều tắt → "Wi-Fi on"; còn máy nào bật → "Wi-Fi off"
    const wStates = t.filter((d) => d.state === 'device' && d.wifi && d.wifi.on != null).map((d) => d.wifi.on);
    const wifiAllOff = wStates.length > 0 && wStates.every((v) => !v);
    const wifiAllOn = wStates.length > 0 && wStates.every((v) => v);
    toggleClass(r.wifiToggle, 'is-on', wifiAllOn);
    setAttr(r.wifiToggle, 'aria-pressed', String(wifiAllOn));
    setText(r.wifiToggleLabel, wifiAllOff ? 'Wi-Fi on' : 'Wi-Fi off');
    setIcon(r.wifiToggle.querySelector('.icon'), wifiAllOff ? 'wifi' : 'wifi-off');
    // Màn hình: mọi máy đã biết đều tắt → nút thành "Screen on"; còn máy nào sáng → "Screen off"
    const scr = t.filter((d) => d.state === 'device').map(screenOn).filter((v) => v !== null);
    const allOff = scr.length > 0 && scr.every((v) => !v);
    const mixed = !allOff && scr.some((v) => !v);
    setText(r.sleepLabel, allOff ? 'Screen on' : mixed ? 'Screen off (mixed)' : 'Screen off');
    setIcon(r.sleep.querySelector('.icon'), allOff ? 'sun' : 'moon');
    setAttr(r.sleep, 'aria-pressed', String(allOff));
  }

  function screenAllOff() {
    const scr = targets().filter((d) => d.state === 'device').map(screenOn).filter((v) => v !== null);
    return scr.length > 0 && scr.every((v) => !v);
  }

  store.subscribe((s) => s.android, renderList);

  // ---------------------------------------------------------------- chạy lệnh
  function run(op, arg, opts) {
    opts = opts || {};
    const serials = opts.serials || targets().map((d) => d.serial);
    if (!serials.length) return;
    const value = { op, serials };
    if (arg !== undefined && arg !== null) value.arg = arg;
    store.dispatch(ACTION.ANDROID_RUN, value).then((ack) => {
      if (!ack.ok) {
        localError = { title: OP_LABEL[op] || op, text: ERROR_TEXT[ack.error] || ack.error || 'error', at: Date.now() };
        renderJob();
        return;
      }
      localError = null;
      renderJob();
      if (opts.show) showJob(ack.id);
    });
  }

  function names(list) {
    const n = list.map((d) => d.model || d.serial);
    return n.length > 4 ? n.slice(0, 4).join(', ') + ' +' + (n.length - 4) : n.join(', ');
  }

  /** Lệnh gây gián đoạn: luôn hỏi lại, nói rõ nếu có chính màn hình phụ */
  function confirmRun(op, extra) {
    const t = targets();
    if (!t.length) return;
    const self = t.some((d) => d.self);
    openConfirm({
      title: OP_LABEL[op] + ' — ' + plural(t.length, 'device') + '?',
      message: names(t) + '.' + (extra ? ' ' + extra : '') +
        (self ? ' Includes THIS SCREEN: it will disconnect until it is back.' : ''),
      confirmLabel: OP_LABEL[op].replace(/^Reboot to /, ''),
      icon: op === 'wifiOff' ? 'wifi-off' : 'restart',
      onConfirm: () => run(op),
    });
  }

  r.scrcpy.addEventListener('click', () => run(ANDROID_OP.SCRCPY));
  r.reboot.addEventListener('click', () => confirmRun(ANDROID_OP.REBOOT));
  r.bootloader.addEventListener('click', () => confirmRun(ANDROID_OP.BOOTLOADER, 'They will stay in fastboot until rebooted.'));
  r.recovery.addEventListener('click', () => confirmRun(ANDROID_OP.RECOVERY));
  r.sideload.addEventListener('click', () =>
    confirmRun(ANDROID_OP.SIDELOAD, 'They will wait in recovery for `adb sideload <file.zip>`.'));
  r.wifiToggle.addEventListener('click', () => {
    const t = targets();
    const wStates = t.filter((d) => d.state === 'device' && d.wifi && d.wifi.on != null).map((d) => d.wifi.on);
    const allOff = wStates.length > 0 && wStates.every((v) => !v);
    if (allOff) {
      run(ANDROID_OP.WIFI_ON);
    } else {
      const wifiDevs = t.filter((d) => d.transport === 'wifi');
      const lose = wifiDevs.length ? ' ' + plural(wifiDevs.length, 'device') + ' connected over Wi-Fi will lose adb.' : '';
      confirmRun(ANDROID_OP.WIFI_OFF, 'Turns Wi-Fi off.' + lose);
    }
  });
  r.root.addEventListener('click', () => confirmRun(ANDROID_OP.ROOT, 'adbd restarts; only works on userdebug/eng builds.'));
  r.remount.addEventListener('click', () => run(ANDROID_OP.REMOUNT, null, { show: true }));
  r.tcpip.addEventListener('click', () => run(ANDROID_OP.TCPIP, null, { show: true }));
  r.disconnect.addEventListener('click', () => {
    const wifiDevs = targets().filter((d) => d.transport === 'wifi');
    if (wifiDevs.length) run(ANDROID_OP.DISCONNECT, null, { serials: wifiDevs.map((d) => d.serial) });
  });
  r.stay.addEventListener('click', () => {
    const t = targets().filter((d) => d.stayAwake != null);
    const on = !(t.length && t.every((d) => d.stayAwake));
    run(ANDROID_OP.STAY_AWAKE, on);
  });
  r.sleep.addEventListener('click', () => {
    const on = screenAllOff();
    const until = Date.now() + SCREEN_WANT_MS;
    targets().forEach((d) => {
      if (d.state === 'device') screenWant.set(d.serial, { on, until });
    });
    run(on ? ANDROID_OP.WAKE : ANDROID_OP.SLEEP);
    renderList();
  });
  r.shot.addEventListener('click', () => run(ANDROID_OP.SCREENSHOT, null, { show: true }));

  // ---- Chạy lệnh adb shell (nhiều bước → trong More)
  function recentCommands() {
    const list = storage.get(K.adbCommands, []);
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  }
  function openShell() {
    const t = targets();
    const recent = recentCommands();
    const chips = recent.concat(CONFIG.adb.presets.filter((p) => recent.indexOf(p) < 0));
    openPrompt({
      title: 'adb shell — ' + plural(t.length, 'device'),
      icon: 'terminal',
      fields: [{ name: 'cmd', label: 'Command', value: recent[0] || '', placeholder: 'e.g. getprop ro.build.display.id', mono: true, maxLength: 4000 }],
      chips,
      chipsLabel: 'Recent & examples',
      note: 'Runs on every selected device at the same time (30 s limit).',
      submitLabel: 'Run',
      onSubmit: (v) => {
        const list = [v.cmd].concat(recent.filter((x) => x !== v.cmd)).slice(0, CONFIG.adb.recentKept);
        storage.set(K.adbCommands, list);
        run(ANDROID_OP.SHELL, v.cmd, { show: true });
      },
    });
  }

  // ---- Kết nối Wi-Fi (nhiều bước → trong More)
  function openWifi() {
    const t = targets();
    const last = Object.assign({}, CONFIG.adb.wifiDefault, storage.get(K.adbWifi, null) || {});
    openPrompt({
      title: 'Connect Wi-Fi — ' + plural(t.length, 'device'),
      icon: 'wifi',
      fields: [
        { name: 'ssid', label: 'Network (SSID)', value: last.ssid, maxLength: 32 },
        { name: 'password', label: 'Password', value: last.password, type: 'password', maxLength: 63, required: false },
      ],
      choice: {
        name: 'security',
        value: last.security || 'wpa2',
        options: [{ value: 'wpa2', label: 'WPA2' }, { value: 'wpa3', label: 'WPA3' }, { value: 'open', label: 'Open' }],
      },
      note: 'Needs Android 11 or newer. The password goes only to the selected devices.',
      submitLabel: 'Connect',
      validate: (v) => (v.security !== 'open' && v.password.length < 8 ? 'Password must be at least 8 characters.' : null),
      onSubmit: (v) => {
        storage.set(K.adbWifi, v);
        run(ANDROID_OP.WIFI, { ssid: v.ssid, password: v.security === 'open' ? '' : v.password, security: v.security }, { show: true });
      },
    });
  }

  // ---- Thêm máy qua Wi-Fi (adb connect)
  r.add.addEventListener('click', () => {
    openPrompt({
      title: 'Connect a device over Wi-Fi',
      icon: 'link',
      fields: [{ name: 'addr', label: 'IP address[:port]', value: storage.get(K.adbConnect, ''), placeholder: '192.168.1.20:5555', mono: true, inputMode: 'url', maxLength: 64 }],
      note: 'The device must have "adb tcpip" or wireless debugging on (tip: plug it in, select it, tap Wireless).',
      submitLabel: 'Connect',
      validate: (v) => (/^[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(v.addr) ? null : 'Enter an address like 192.168.1.20:5555'),
      onSubmit: (v) => {
        storage.set(K.adbConnect, v.addr);
        run(ANDROID_OP.CONNECT, null, { serials: [v.addr] });
      },
    });
  });

  // ---- More: chỉ giữ các lệnh cần nhập liệu / nhiều bước
  r.more.addEventListener('click', () => {
    const t = targets();
    openSheet({
      title: plural(t.length, 'device') + ' selected',
      items: [
        { id: 'cmd', label: 'Command (adb shell)…', icon: 'terminal' },
        { id: 'wifi', label: 'Connect Wi-Fi (SSID / password)…', icon: 'wifi' },
        { id: 'openUrl', label: 'Open URL…', icon: 'globe' },
      ],
      onSelect: (id) => {
        if (id === 'cmd') openShell();
        else if (id === 'wifi') openWifi();
        else if (id === 'openUrl') openUrl();
      },
    });
  });

  function openUrl() {
    const t = targets();
    openPrompt({
      title: 'Open URL — ' + plural(t.length, 'device'),
      icon: 'globe',
      fields: [{ name: 'url', label: 'URL', value: storage.get(K.adbUrl, 'https://'), mono: true, inputMode: 'url', maxLength: 2000 }],
      submitLabel: 'Open',
      validate: (v) => (/^[a-z][a-z0-9+.\-]*:\S+$/i.test(v.url) ? null : 'Enter a full URL, e.g. https://example.com'),
      onSubmit: (v) => {
        storage.set(K.adbUrl, v.url);
        run(ANDROID_OP.OPEN_URL, v.url);
      },
    });
  }

  // ---------------------------------------------------------------- kết quả lệnh gần nhất
  function jobTitle(job) {
    let t = OP_LABEL[job.op] || job.op;
    if (job.op === 'shell' && job.arg) t += ': ' + job.arg;
    else if (job.op === 'wifi' && job.arg && job.arg.ssid) t += ' → ' + job.arg.ssid;
    else if (job.op === 'stayAwake') t += job.arg ? ' on' : ' off';
    else if (job.op === 'connect') t += ' ' + job.results[0].serial;
    return t;
  }

  function showJob(id) {
    openJobOutput({
      store,
      id,
      describe: (job) => ({
        title: (OP_LABEL[job.op] || job.op) + ' — ' + plural(job.results.length, 'device'),
        arg: job.op === 'shell' || job.op === 'openUrl' ? job.arg : job.op === 'wifi' && job.arg ? job.arg.ssid : '',
        repeat: job.op === 'shell' || job.op === 'screenshot',
      }),
      onRepeat: (j) => run(j.op, j.arg, { serials: j.results.map((x) => x.serial), show: true }),
    });
  }

  let shownJob = null;
  function renderJob() {
    const job = (store.getState().androidJobs || [])[0] || null;
    const useLocal = localError && (!job || localError.at > job.at * 1000 + 999);
    shownJob = useLocal ? null : job;
    let title;
    let sub;
    let ic = 'terminal';
    let cls = '';
    if (useLocal) {
      title = localError.title;
      sub = localError.text;
      ic = 'x';
      cls = 'is-error';
    } else if (job) {
      const n = job.results.length;
      const ok = job.results.filter((x) => x.state === 'ok').length;
      const bad = job.results.filter((x) => x.state === 'error');
      title = jobTitle(job);
      if (!job.done) {
        sub = 'Running… ' + (ok + bad.length) + '/' + n;
        ic = 'more';
        cls = 'is-running';
      } else if (bad.length) {
        sub = ok + '/' + n + ' OK · ' + (bad.length === 1 ? (bad[0].name || bad[0].serial) + ': ' + (bad[0].error || 'failed') : bad.length + ' failed');
        ic = 'x';
        cls = 'is-error';
      } else {
        sub = n === 1 ? job.results[0].output.split('\n')[0] || 'OK' : 'All ' + n + ' OK';
        ic = 'check';
        cls = 'is-ok';
      }
    } else {
      title = 'No commands yet';
      sub = 'Select devices, then pick an action';
    }
    setText(r.jobTitle, title);
    setText(r.jobSub, sub);
    setIcon(r.jobIcon.firstChild, ic);
    ['is-error', 'is-running', 'is-ok'].forEach((c) => toggleClass(r.job, c, c === cls));
    r.job.disabled = !shownJob;
  }
  r.job.addEventListener('click', () => {
    if (shownJob) showJob(shownJob.id);
  });
  store.subscribe((s) => s.androidJobs, renderJob);

  return {
    setActive(on) {
      if (active === on) return;
      active = on;
      syncSub();
      if (on) renderList();
    },
  };
}
