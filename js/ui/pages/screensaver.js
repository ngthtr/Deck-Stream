// screensaver.js — TRANG 6 (tab cuối): bộ sưu tập màn hình chờ (Vehicles, Aquarium…).
// Cho phép chọn màn hình chờ theo từng list (mở bằng sheet có tiêu đề nhóm) hoặc chuyển nhanh < >.

import { CONFIG } from '../../config.js';
import { icon, refs, setText, storage } from '../dom.js';
import { openSheet } from '../components/sheet.js';
import { COLLECTIONS, ALL_SCREENSAVERS, findScreensaver } from '../components/screensavers/registry.js';

const TEMPLATE =
  '<div class="ss">' +
    '<div class="ss__stage" data-ref="stage"></div>' +
    '<div class="ss__bar" data-ref="bar">' +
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
    mounted = next.mount(r.stage, store);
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

  // Không để chạm vào thanh chọn lan xuống màn hình chờ bên dưới
  r.bar.addEventListener('click', (e) => e.stopPropagation());
  r.bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  r.prev.addEventListener('click', () => stepBy(-1));
  r.next.addEventListener('click', () => stepBy(1));
  r.pick.addEventListener('click', openPicker);

  // Khôi phục màn hình chờ đã chọn lần trước (mặc định: 911 GT3 RS · Highway)
  const saved = storage.get(CONFIG.storageKeys.screensaver, ALL_SCREENSAVERS[0].id);
  select(saved, false);

  return {
    setActive(on) {
      active = !!on;
      if (mounted) mounted.setActive(active);
    },
    get active() {
      return active;
    },
  };
}
