// overview.js — TRANG 1: linh vật (trái ~30%) + lưới 3×2 chỉ số (phải ~70%):
// CPU · RAM · GPU / Mạng · Ổ đĩa · Bật máy. Trường nào PC không gửi thì ô hiện "--".
// Khung DOM dựng MỘT lần; sau đó chỉ cập nhật textContent / thuộc tính.

import { icon, refs, setText, setAttr, toggleClass, storage } from '../dom.js';
import { fmtInt, fmtRate, uptimeParts, fmtSince } from '../format.js';
import { level, shallowEqual } from '../../data/selectors.js';
import { CONFIG } from '../../config.js';
import { createSparkline } from '../components/sparkline.js';
import { createMascot, deriveMascot, pokeMessage } from '../components/mascot.js';
import { onBirthdaysChange } from '../../calendar/birthdays.js';
import { openSheet } from '../components/sheet.js';

const TEMPLATE =
  '<div class="ov">' +
  '<section class="card mascot-card" data-ref="mascotCard">' +
  '<div data-ref="mascot"></div>' +
  '<p class="mascot-caption" data-ref="caption" aria-live="polite"></p>' +
  '</section>' +
  '<div class="ov__metrics">' +
  // CPU
  '<section class="card metric">' +
  '<h2 class="card__label">CPU</h2>' +
  '<div class="metric__value"><span data-ref="cpuLoad">--</span><span class="metric__unit">%</span>' +
  '<span class="metric__aside" data-ref="cpuTemp">--°C</span></div>' +
  '<div class="metric__sub" data-ref="cpuSub">&nbsp;</div>' +
  '<div class="metric__graph" data-ref="cpuGraph"></div>' +
  '</section>' +
  // RAM
  '<section class="card metric">' +
  '<h2 class="card__label">RAM</h2>' +
  '<div class="metric__value"><span data-ref="ramPct">--</span><span class="metric__unit">%</span></div>' +
  '<div class="metric__sub" data-ref="ramSub">&nbsp;</div>' +
  '<div class="metric__graph metric__graph--bar"><div class="hbar"><div class="hbar__fill" data-ref="ramBar"></div></div></div>' +
  '</section>' +
  // GPU
  '<section class="card metric">' +
  '<h2 class="card__label">GPU</h2>' +
  '<div class="metric__value"><span data-ref="gpuLoad">--</span><span class="metric__unit">%</span>' +
  '<span class="metric__aside" data-ref="gpuTemp"></span></div>' +
  '<div class="metric__sub" data-ref="gpuSub">&nbsp;</div>' +
  '<div class="metric__graph" data-ref="gpuGraph"></div>' +
  '</section>' +
  // Mạng
  '<section class="card metric">' +
  '<h2 class="card__label">Network</h2>' +
  '<div class="metric__value"><span class="metric__dir">↓</span><span data-ref="down">--</span>' +
  '<span class="metric__unit">MB/s</span></div>' +
  '<div class="metric__sub" data-ref="up">&nbsp;</div>' +
  '<div class="metric__graph" data-ref="netGraph"></div>' +
  '</section>' +
  // Ổ đĩa: 1 ổ → số lớn như các ô khác; ≥ 2 ổ → danh sách, mỗi ổ một dòng (tên · % · thanh · còn trống)
  '<section class="card metric metric--disk" data-ref="diskCard">' +
  '<h2 class="card__label"><span>Disk</span><span class="card__pick" data-ref="diskMore">' +
  '<span class="card__pick-name" data-ref="diskMoreN"></span>' + icon('chevron-down') + '</span></h2>' +
  '<div class="metric__value disk1"><span data-ref="diskPct">--</span><span class="metric__unit">%</span></div>' +
  '<div class="metric__sub disk1" data-ref="diskSub">&nbsp;</div>' +
  '<div class="metric__graph metric__graph--bar disk1"><div class="hbar"><div class="hbar__fill" data-ref="diskBar"></div></div></div>' +
  '<div class="dlist" data-ref="diskList"></div>' +
  '</section>' +
  // Thời gian bật máy
  '<section class="card metric">' +
  '<h2 class="card__label">Uptime</h2>' +
  '<div class="metric__value">' +
  '<span data-ref="up1">--</span><span class="metric__unit" data-ref="up1u">h</span>' +
  '<span data-ref="up2"></span><span class="metric__unit" data-ref="up2u"></span></div>' +
  '<div class="metric__sub metric__sub--minor" data-ref="since">&nbsp;</div>' +
  '<div class="metric__graph metric__graph--bar"><div class="hours" data-ref="hours"></div></div>' +
  '</section>' +
  '</div>' +
  '</div>';

/**
 * @param {HTMLElement} root  phần tử .page
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountOverview(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  const mascot = createMascot(r.mascot);
  const cpuSpark = createSparkline(r.cpuGraph, { max: 100, length: CONFIG.historyLength });
  const netSpark = createSparkline(r.netGraph, { max: 'auto', minMax: 1, length: CONFIG.historyLength });
  const gpuSpark = createSparkline(r.gpuGraph, { max: 100, length: CONFIG.historyLength });

  // 24 ô giờ (đồ họa của ô "Bật máy")
  const hourCells = [];
  for (let i = 0; i < 24; i++) {
    const c = document.createElement('span');
    c.className = 'hours__cell';
    r.hours.appendChild(c);
    hourCells.push(c);
  }
  let hoursOn = -1;
  let hasCpuExtra = false;

  // ---------------------------------------------------------------- linh vật (tự đổi theo trạng thái + chạm tương tác)
  let baseMascot = deriveMascot(store.getState());
  let pokeTimer = 0;
  let pokeIdx = 0;
  function applyMascot(m) {
    baseMascot = m;
    mascot.setState(m.state);
    if (!pokeTimer) setText(r.caption, m.caption);
    toggleClass(r.mascotCard, 'is-hot', m.state === 'hot' || m.state === 'lowBattery');
  }
  store.subscribe(deriveMascot, applyMascot, { equal: shallowEqual });
  onBirthdaysChange(() => applyMascot(deriveMascot(store.getState())));

  function pokeMascot() {
    mascot.poke(1900);
    setText(r.caption, pokeMessage(store.getState(), pokeIdx++));
    clearTimeout(pokeTimer);
    pokeTimer = setTimeout(() => {
      pokeTimer = 0;
      setText(r.caption, baseMascot.caption);
    }, 1900);
  }
  r.mascotCard.setAttribute('role', 'button');
  r.mascotCard.setAttribute('tabindex', '0');
  r.mascotCard.setAttribute('aria-label', 'Interact with mascot');
  r.mascotCard.addEventListener('click', pokeMascot);
  r.mascotCard.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pokeMascot();
    }
  });

  // ---------------------------------------------------------------- ổ đĩa
  // PC có nhiều ổ → hiện cùng lúc tối đa CONFIG.diskRowsMax ổ; chạm ô để xem hết và tích chọn ổ nào được hiện.
  // Dòng DOM chỉ dựng lại khi danh sách ổ đổi (cắm/rút ổ); mỗi giây chỉ cập nhật chữ + thanh.
  let diskKey = '';
  let diskRows = [];
  let diskAll = [];
  let diskShown = [];
  let diskSheet = null;
  const savedDisks = storage.get(CONFIG.storageKeys.disks, []);
  let diskPicked = Array.isArray(savedDisks) ? savedDisks : []; // id các ổ đã tích; rỗng = tự chọn

  function diskPct(d) {
    return d && d.totalGB ? (d.usedGB / d.totalGB) * 100 : null;
  }

  function setBar(bar, pct) {
    bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, (pct || 0) / 100)).toFixed(3) + ')';
    const lv = level(pct, CONFIG.thresholds.diskUsed);
    toggleClass(bar, 'is-warn', lv === 'warn');
    toggleClass(bar, 'is-danger', lv === 'danger');
    return lv;
  }

  function buildDiskRows(list) {
    while (r.diskList.firstChild) r.diskList.removeChild(r.diskList.firstChild);
    diskRows = list.map(() => {
      const row = document.createElement('div');
      row.className = 'drow';
      const head = document.createElement('div');
      head.className = 'drow__head';
      const name = document.createElement('span');
      name.className = 'drow__name';
      const pct = document.createElement('span');
      pct.className = 'drow__pct';
      head.appendChild(name);
      head.appendChild(pct);
      const sub = document.createElement('div');
      sub.className = 'drow__sub';
      const hbar = document.createElement('div');
      hbar.className = 'hbar drow__bar';
      const fill = document.createElement('div');
      fill.className = 'hbar__fill';
      hbar.appendChild(fill);
      row.appendChild(head);
      row.appendChild(sub);
      row.appendChild(hbar);
      r.diskList.appendChild(row);
      return { name, pct, sub, fill };
    });
  }

  /**
   * Các ổ hiện trên ô: ổ người dùng đã tích (nếu đang cắm), chưa chọn gì thì lấy các ổ đầu danh sách.
   * Ổ đã tích mà đang rút vẫn được nhớ; cắm lại là hiện lại (nếu còn chỗ).
   */
  function pickDisks(list) {
    const has = (id) => list.some((d) => d.id === id);
    const ids = diskPicked.filter(has).slice(0, CONFIG.diskRowsMax);
    return ids.length ? list.filter((d) => ids.indexOf(d.id) >= 0) : list.slice(0, CONFIG.diskRowsMax);
  }

  function renderDisk(st) {
    const list = st.disks && st.disks.length ? st.disks : st.disk ? [Object.assign({ id: '/', name: 'System' }, st.disk)] : [];
    const changed = list.map((d) => d.id).join('\n') !== diskAll.map((d) => d.id).join('\n');
    diskAll = list;
    diskShown = pickDisks(list);
    if (changed) refreshDiskSheet(); // cắm/rút ổ trong lúc đang mở danh sách
    const multi = diskShown.length > 1;
    toggleClass(r.diskCard, 'is-multi', multi);
    setMore(list.length - diskShown.length);

    if (!multi) {
      const disk = diskShown[0];
      const pct = diskPct(disk);
      setText(r.diskPct, fmtInt(pct));
      setText(r.diskSub, disk ? fmtDiskSub(disk) : ' ');
      setBar(r.diskBar, pct);
      return;
    }

    const key = diskShown.map((d) => d.id).join('\n');
    if (key !== diskKey) {
      diskKey = key;
      buildDiskRows(diskShown);
    }
    for (let i = 0; i < diskShown.length; i++) {
      const d = diskShown[i];
      const row = diskRows[i];
      const pct = diskPct(d);
      setText(row.name, d.name);
      setText(row.pct, fmtInt(pct) + '%');
      setText(row.sub, fmtDiskSub(d));
      const lv = setBar(row.fill, pct);
      toggleClass(row.pct, 'is-warn', lv === 'warn');
      toggleClass(row.pct, 'is-danger', lv === 'danger');
    }
  }

  /** Có ≥ 2 ổ: cả ô là nút mở danh sách; cạnh nhãn hiện "+N ⌄" (N ổ đang ẩn), kèm tên ổ nếu chỉ hiện 1 ổ. */
  function setMore(hidden) {
    const pickable = diskAll.length > 1;
    toggleClass(r.diskCard, 'is-pickable', pickable);
    const bits = [];
    if (pickable && diskShown.length === 1) bits.push(diskShown[0].name);
    if (hidden > 0) bits.push('+' + hidden);
    setText(r.diskMoreN, bits.join(' '));
    if (pickable) {
      setAttr(r.diskCard, 'role', 'button');
      setAttr(r.diskCard, 'tabindex', '0');
      setAttr(r.diskCard, 'aria-haspopup', 'dialog');
      setAttr(r.diskCard, 'aria-label', 'Disks: ' + diskAll.length + '. Tap to choose which to show');
    } else if (r.diskCard.hasAttribute('role')) {
      ['role', 'tabindex', 'aria-haspopup', 'aria-label'].forEach((a) => r.diskCard.removeAttribute(a));
    }
  }

  // Danh sách đầy đủ, mỗi ổ một ô tích: luôn giữ ít nhất 1 ổ, tối đa CONFIG.diskRowsMax ổ.
  function diskSheetItems() {
    const max = CONFIG.diskRowsMax;
    const n = diskShown.length;
    const full = n >= max;
    const header = 'Shown ' + n + ' / ' + max + (full && diskAll.length > n ? ' · untick one to pick another' : '');
    return [{ header }].concat(diskAll.map((d) => {
      const lv = level(diskPct(d), CONFIG.thresholds.diskUsed);
      const checked = diskShown.indexOf(d) >= 0;
      return {
        id: d.id,
        label: d.name + ' — ' + fmtInt(diskPct(d)) + '% · ' + fmtDiskSub(d),
        icon: 'disk',
        box: true,
        checked,
        disabled: checked ? n === 1 : full,
        warn: lv === 'warn',
        danger: lv === 'danger',
      };
    }));
  }
  function refreshDiskSheet() {
    if (diskSheet && diskSheet.isOpen()) diskSheet.update(diskSheetItems());
  }

  function toggleDisk(id) {
    const ids = diskShown.map((d) => d.id);
    const at = ids.indexOf(id);
    if (at >= 0) ids.splice(at, 1);
    else ids.push(id);
    if (!ids.length || ids.length > CONFIG.diskRowsMax) return;
    // ổ đã tích nhưng đang rút: giữ lại ở cuối (nhường chỗ cho ổ đang cắm)
    const absent = diskPicked.filter((p) => !diskAll.some((d) => d.id === p));
    diskPicked = ids.concat(absent);
    storage.set(CONFIG.storageKeys.disks, diskPicked);
    renderDisk({ disks: diskAll });
    refreshDiskSheet();
  }

  function openDiskSheet() {
    if (diskAll.length < 2) return;
    diskSheet = openSheet({
      title: 'Disk',
      keepOpen: true,
      items: diskSheetItems(),
      onSelect: toggleDisk,
      onClose: () => {
        diskSheet = null;
      },
    });
  }
  r.diskCard.addEventListener('click', openDiskSheet);
  r.diskCard.addEventListener('keydown', (e) => {
    if (r.diskCard.hasAttribute('role') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openDiskSheet();
    }
  });

  // ---------------------------------------------------------------- chỉ số
  store.subscribe((s) => s.stats, (st) => {
    if (!st) return;
    const cpu = st.cpu || {};
    setText(r.cpuLoad, fmtInt(cpu.load));
    setText(r.cpuTemp, cpu.temp == null ? '' : Math.round(cpu.temp) + '°C');
    const lv = level(cpu.temp, CONFIG.thresholds.cpuTemp);
    toggleClass(r.cpuTemp, 'is-warn', lv === 'warn');
    toggleClass(r.cpuTemp, 'is-danger', lv === 'danger');

    // dòng phụ CPU: xung nhịp + quạt (nếu PC gửi), không thì trung bình 60 giây (xem history)
    hasCpuExtra = cpu.freqGHz != null || cpu.fanRpm != null;
    if (hasCpuExtra) {
      const bits = [];
      if (cpu.freqGHz != null) bits.push(fmtRate(cpu.freqGHz) + ' GHz');
      if (cpu.fanRpm != null) bits.push('fan ' + fmtInt(cpu.fanRpm));
      setText(r.cpuSub, bits.join(' · '));
    }

    const gpu = st.gpu;
    setText(r.gpuLoad, gpu ? fmtInt(gpu.load) : '--');
    setText(r.gpuTemp, gpu && gpu.temp != null ? Math.round(gpu.temp) + '°C' : '');
    const glv = gpu ? level(gpu.temp, CONFIG.thresholds.gpuTemp) : null;
    toggleClass(r.gpuTemp, 'is-warn', glv === 'warn');
    toggleClass(r.gpuTemp, 'is-danger', glv === 'danger');
    // gpu === undefined: server chưa gửi trường này; null: PC không có GPU rời
    setText(r.gpuSub, gpu === undefined ? '\u00a0' : !gpu ? 'No discrete GPU' : gpu.memTotalGB
      ? 'VRAM ' + fmtRate(gpu.memUsedGB) + ' / ' + fmtInt(gpu.memTotalGB) + ' GB'
      : gpu.name || '');


    const ram = st.ram || {};
    const pct = ram.totalGB ? (ram.usedGB / ram.totalGB) * 100 : 0;
    setText(r.ramPct, fmtInt(pct));
    setText(r.ramSub, fmtRate(ram.usedGB) + ' / ' + fmtInt(ram.totalGB) + ' GB');
    r.ramBar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, pct / 100)).toFixed(3) + ')';

    const net = st.net || {};
    setText(r.down, fmtRate(net.downMBps));
    setText(r.up, '↑ ' + fmtRate(net.upMBps) + ' MB/s');

    renderDisk(st);
    renderUptime(st.uptimeSec);
  });


  store.subscribe((s) => s.history, (h) => {
    cpuSpark.update(h.cpu);
    netSpark.update(h.down);
    gpuSpark.update(h.gpu);
    // dòng phụ CPU khi PC không gửi xung nhịp/quạt: trung bình 60 giây
    if (!hasCpuExtra && h.cpu.length) {
      let sum = 0;
      for (let i = 0; i < h.cpu.length; i++) sum += h.cpu[i];
      setText(r.cpuSub, 'Avg ' + h.cpu.length + 's: ' + Math.round(sum / h.cpu.length) + '%');
    }
  });

  function renderUptime(sec) {
    if (sec == null) return;
    const parts = uptimeParts(sec);
    setText(r.up1, parts[0][0]);
    setText(r.up1u, parts[0][1]);
    setText(r.up2, parts[1] ? parts[1][0] : '');
    setText(r.up2u, parts[1] ? parts[1][1] : '');
    const now = new Date();
    setText(r.since, fmtSince(new Date(now.getTime() - sec * 1000), now));
    const on = Math.min(24, Math.ceil(sec / 3600));
    if (on !== hoursOn) {
      hoursOn = on;
      for (let i = 0; i < 24; i++) toggleClass(hourCells[i], 'is-on', i < on);
    }
  }

  return {
    setActive() {
      /* hoạt cảnh CSS được tạm dừng bằng class .is-inactive trên trang */
    },
  };
}

/** "164 free / 476 GB"; ổ ≥ 1000 GB hiện theo TB: "1.3 free / 3.7 TB" */
function fmtDiskSub(d) {
  const free = Math.max(0, d.totalGB - d.usedGB);
  if (d.totalGB >= 1000) return (free / 1024).toFixed(1) + ' free / ' + (d.totalGB / 1024).toFixed(1) + ' TB';
  return fmtInt(free) + ' free / ' + fmtInt(d.totalGB) + ' GB';
}
