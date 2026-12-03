// mock-android.js — giả lập phần "thiết bị Android qua adb" của server (dùng trong mock.js).
//  • 5 thiết bị: 2 máy USB, 1 máy qua Wi-Fi, 1 máy chưa cho phép USB debugging, + chính màn hình phụ (self)
//  • chỉ gửi "android" khi đã android.subscribe (như server: PC chỉ quét adb khi trang đang mở)
//  • android.run → ack ngay, rồi "androidJob" cập nhật từng máy (trễ ngẫu nhiên), có lỗi như máy thật:
//    máy unauthorized, Wi-Fi trên Android < 11, lệnh không tồn tại, adb root trên bản production…
//  • reboot: máy chuyển "rebooting" ~8 giây rồi quay lại; bootloader → "fastboot"
// Tên máy / serial / build là dữ liệu giả.

import { MSG, ANDROID_OP } from '../protocol.js';

function makeDevices() {
  const base = {
    stayAwake: false, screenOn: true, root: false, self: false, charging: false,
    wifi: { on: true, ssid: 'Datalogic-RD01' },
  };
  return [
    Object.assign({}, base, {
      serial: 'RDA0012345', transport: 'usb', model: 'Scanner A', android: '13', sdk: 33,
      build: 'A13.2.04.1203 userdebug', battery: 82, charging: true, ip: '10.84.191.71', root: true,
    }),
    Object.assign({}, base, {
      serial: 'RDB0067890', transport: 'usb', model: 'Scanner B', android: '11', sdk: 30,
      build: 'B11.1.22.0917 user', battery: 47, wifi: { on: false, ssid: null }, ip: null, stayAwake: true,
    }),
    Object.assign({}, base, {
      serial: '10.84.191.80:5555', transport: 'wifi', model: 'Tablet T10', android: '14', sdk: 34,
      build: 'T14.0.3.1102 user', battery: 64, ip: '10.84.191.80',
    }),
    Object.assign({}, base, {
      serial: 'HX9P00042', transport: 'usb', model: null, android: null, sdk: null, build: null, battery: null,
      charging: null, wifi: null, ip: null, stayAwake: null, screenOn: null, root: null, state: 'unauthorized',
    }),
    Object.assign({}, base, {
      serial: '10.84.191.58:5555', transport: 'wifi', model: 'Smart Portal', android: '15', sdk: 35,
      build: '3.29.027 release-keys', battery: 100, ip: '10.84.191.58', stayAwake: true, self: true,
    }),
  ].map((d) => Object.assign({ state: 'device' }, d));
}

const PROPS = {
  'ro.build.display.id': (d) => d.build,
  'ro.product.model': (d) => d.model,
  'ro.build.version.release': (d) => d.android,
  'ro.build.version.sdk': (d) => String(d.sdk),
};

/** Đầu ra giả cho vài lệnh hay dùng; lệnh khác: chạy "thành công" không in gì, trừ khi không tồn tại */
function fakeShell(d, cmd) {
  const c = cmd.trim();
  let m = c.match(/^getprop\s+(\S+)$/);
  if (m) return { out: PROPS[m[1]] ? PROPS[m[1]](d) || '' : '' };
  if (/^getprop$/.test(c)) return { out: Object.keys(PROPS).map((k) => '[' + k + ']: [' + PROPS[k](d) + ']').join('\n') };
  if (/^dumpsys battery/.test(c)) return { out: '  level: ' + d.battery };
  if (/^uptime/.test(c)) return { out: ' 12:04:11 up 3 days,  2:17,  0 users,  load average: 1.20, 0.97, 0.88' };
  if (/^df\b/.test(c)) return { out: 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/block/dm-48  52G   18G   34G  35% /data' };
  if (/^pm list packages/.test(c)) return { out: 'package:com.example.scanner.demo\npackage:com.example.inventory\npackage:org.mozilla.firefox' };
  if (/^cmd wifi status/.test(c)) return { out: d.wifi && d.wifi.on ? 'Wifi is enabled\nWifi is connected to "' + d.wifi.ssid + '"' : 'Wifi is disabled' };
  if (/^(logcat -c|settings put|input |am |svc |setprop )/.test(c)) return { out: '' };
  m = c.match(/^echo\s+(.*)$/);
  if (m) return { out: m[1].replace(/^["']|["']$/g, '') };
  if (/^(ls|id|whoami|date)\b/.test(c)) return { out: c === 'whoami' ? (d.root ? 'root' : 'shell') : c === 'date' ? new Date().toString() : c === 'id' ? 'uid=' + (d.root ? '0(root)' : '2000(shell)') : 'acct\nbin\ncache\nconfig\ndata\nsdcard\nsystem\nvendor' };
  if (/^sleep\s+\d+/.test(c)) return { out: '', ms: Math.min(8000, Number(c.split(/\s+/)[1]) * 1000) };
  return { out: '/system/bin/sh: ' + c.split(/\s+/)[0] + ': inaccessible or not found', rc: 127 };
}

/**
 * @param {(msg:object)=>void} emit
 * @param {{rnd:(a:number,b:number)=>number}} util
 */
export function createMockAndroid(emit, util) {
  const devices = makeDevices();
  let sub = false;
  let timer = 0;
  const rnd = util.rnd;

  function msg() {
    return { type: MSG.ANDROID, available: true, error: null, fastboot: true, devices: devices.map((d) => Object.assign({}, d)) };
  }
  function push() {
    if (sub) emit(msg());
  }
  function find(serial) {
    for (let i = 0; i < devices.length; i++) if (devices[i].serial === serial) return devices[i];
    return null;
  }

  function subscribe(on) {
    sub = !!on;
    clearInterval(timer);
    if (sub) {
      push();
      // pin thay đổi chậm như máy thật
      timer = setInterval(() => {
        devices.forEach((d) => {
          if (d.state !== 'device' || d.battery == null) return;
          d.battery = Math.max(5, Math.min(100, d.battery + (d.charging ? 1 : -1) * (Math.random() < 0.3 ? 1 : 0)));
        });
        push();
      }, 10000);
    }
  }

  function reboot(d, to) {
    d.state = 'rebooting';
    push();
    setTimeout(() => {
      d.state = to === 'bootloader' ? 'fastboot' : to === 'recovery' || to === 'sideload' ? to : 'device';
      if (d.state === 'device') d.screenOn = true;
      push();
    }, rnd(6000, 9000));
  }

  /** → Promise<{output, error?}> cho một máy */
  function runOne(op, d, arg) {
    return new Promise((resolve) => {
      const done = (output, error, ms) => setTimeout(() => resolve({ output: output || '', error: error || null }), ms || rnd(300, 1200));
      if (!d) return done('', 'not connected');
      const st = d.state;
      const needDevice = op !== ANDROID_OP.REBOOT && op !== ANDROID_OP.BOOTLOADER && op !== ANDROID_OP.DISCONNECT;
      if (st === 'unauthorized') return done('', 'not authorized — accept the USB debugging prompt on the device', 200);
      if (st === 'rebooting') return done('', 'device is rebooting', 100);
      if (needDevice && st === 'fastboot') return done('', 'device is in bootloader (fastboot)', 100);
      switch (op) {
        case ANDROID_OP.REBOOT:
        case ANDROID_OP.BOOTLOADER:
        case ANDROID_OP.RECOVERY:
        case ANDROID_OP.SIDELOAD:
          reboot(d, op);
          return done('rebooting…', null, 300);
        case ANDROID_OP.SHELL: {
          const r = fakeShell(d, String(arg));
          return done(r.out, r.rc ? r.out.split('\n').pop() : null, r.ms || rnd(200, 900));
        }
        case ANDROID_OP.STAY_AWAKE:
          d.stayAwake = !!arg;
          return done('Stay awake (while charging): ' + (arg ? 'on' : 'off'));
        case ANDROID_OP.WIFI_ON:
        case ANDROID_OP.WIFI_OFF:
          d.wifi = { on: op === ANDROID_OP.WIFI_ON, ssid: op === ANDROID_OP.WIFI_ON ? d.wifi && d.wifi.ssid : null };
          if (op === ANDROID_OP.WIFI_OFF) d.ip = null;
          return done('Wi-Fi ' + (op === ANDROID_OP.WIFI_ON ? 'on' : 'off'));
        case ANDROID_OP.WIFI:
          if (d.sdk < 30) return done('', 'needs Android 11+ (this device: Android ' + d.android + ')', 400);
          d.wifi = { on: true, ssid: arg.ssid };
          d.ip = d.ip || '10.84.191.' + Math.round(rnd(100, 200));
          return done('Connected to ' + arg.ssid + ' (' + d.ip + ')', null, rnd(2500, 5000));
        case ANDROID_OP.WAKE:
          d.screenOn = true;
          return done('Screen on (unlocked if there is no PIN)');
        case ANDROID_OP.SLEEP:
          d.screenOn = false;
          return done('Screen off');
        case ANDROID_OP.SCREENSHOT:
          return done('Saved on the PC: ~/Pictures/ssc-android/' + (d.model || 'device').replace(/\W+/g, '-') + '_' +
            d.serial.replace(/\W+/g, '-') + '.png', null, rnd(800, 1600));
        case ANDROID_OP.OPEN_URL:
          return done('Starting: Intent { act=android.intent.action.VIEW dat=' + arg + ' }');
        case ANDROID_OP.ROOT:
          if (/\buser\b/.test(d.build || '') || d.self) return done('adbd cannot run as root in production builds', 'adbd cannot run as root in production builds');
          d.root = true;
          return done('restarting adbd as root');
        case ANDROID_OP.REMOUNT:
          if (!d.root) return done('Not running as root. Try "adb root" first.', 'Not running as root. Try "adb root" first.');
          return done('Remount succeeded');
        case ANDROID_OP.TCPIP:
          if (d.transport === 'wifi') return done('', 'already connected over Wi-Fi', 100);
          if (!d.ip) return done('', 'device has no Wi-Fi IP — connect it to Wi-Fi first', 300);
          if (!find(d.ip + ':5555')) {
            devices.splice(devices.indexOf(d) + 1, 0, Object.assign({}, d, { serial: d.ip + ':5555', transport: 'wifi' }));
          }
          return done('Wireless adb: ' + d.ip + ':5555 (you can unplug the cable)', null, 2500);
        case ANDROID_OP.DISCONNECT:
          if (d.transport !== 'wifi') return done('', 'only for devices connected over Wi-Fi', 100);
          devices.splice(devices.indexOf(d), 1);
          return done('disconnected ' + d.serial);
        default:
          return done('', 'unknown op');
      }
    });
  }

  /** android.run → lỗi (string) hoặc null; kết quả gửi dần qua "androidJob" */
  function run(id, value) {
    if (!value || typeof value !== 'object') return 'bad-value';
    const op = value.op;
    const serials = Array.isArray(value.serials) ? value.serials.filter((s, i, a) => a.indexOf(s) === i) : [];
    if (Object.keys(ANDROID_OP).map((k) => ANDROID_OP[k]).indexOf(op) < 0) return 'unknown-op';
    if (!serials.length) return 'no-devices';
    let arg = value.arg == null ? null : value.arg;
    if (op === ANDROID_OP.SHELL && (typeof arg !== 'string' || !arg.trim())) return 'bad-command';
    if (op === ANDROID_OP.WIFI) {
      if (!arg || !arg.ssid) return 'bad-ssid';
      if (arg.security !== 'open' && String(arg.password || '').length < 8) return 'bad-password';
      arg = { ssid: arg.ssid, security: arg.security || 'wpa2' }; // như server: không gửi mật khẩu đi
    }
    const job = {
      type: MSG.ANDROID_JOB, id, op, arg, at: Math.floor(Date.now() / 1000), done: false,
      results: serials.map((s) => {
        const d = find(s);
        return { serial: s, name: (d && d.model) || s, state: 'running', output: '', error: null };
      }),
    };
    const send = () => emit(JSON.parse(JSON.stringify(job)));
    setTimeout(send, 0);
    if (op === ANDROID_OP.CONNECT) {
      const addr = serials[0].indexOf(':') < 0 ? serials[0] + ':5555' : serials[0];
      setTimeout(() => {
        const ok = /^10\.|^192\.168\./.test(addr);
        if (ok && !find(addr)) {
          devices.splice(devices.length - 1, 0, Object.assign(makeDevices()[2], {
            serial: addr, model: 'Phone P8', android: '12', sdk: 31, battery: 91, ip: addr.split(':')[0],
          }));
        }
        Object.assign(job.results[0], ok ? { state: 'ok', output: 'connected to ' + addr }
          : { state: 'error', error: 'failed to connect to ' + addr, output: '' });
        job.done = true;
        send();
        push();
      }, rnd(800, 2000));
      return null;
    }
    let left = serials.length;
    serials.forEach((s, i) => {
      runOne(op, find(s), job.arg && op === ANDROID_OP.WIFI ? value.arg : arg).then((r) => {
        Object.assign(job.results[i], { state: r.error ? 'error' : 'ok', output: r.output, error: r.error });
        if (--left === 0) job.done = true;
        send();
        push();
      });
    });
    return null;
  }

  return {
    subscribe,
    run,
    reset() {
      sub = false;
      clearInterval(timer);
    },
  };
}
