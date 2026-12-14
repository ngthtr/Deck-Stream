// sheet.js — menu nổi dùng chung (chọn nguồn phát, thiết bị âm thanh, menu nguồn…).
// Một phần tử #sheet duy nhất trong index.html; mỗi lần mở dựng lại danh sách mục.

import { icon, refs } from '../dom.js';

let root = null;
let r = null;
let current = null;

function init() {
  if (root) return;
  root = document.getElementById('sheet');
  r = refs(root);
  r.scrim.addEventListener('click', () => closeSheet());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) closeSheet();
  });
}

/**
 * @typedef {{id:string, label:string, icon?:string, checked?:boolean, danger?:boolean, warn?:boolean,
 *            switch?:boolean, box?:boolean, disabled?:boolean} | {header:string}} SheetItem
 * Mục có `header` là tiêu đề nhóm. Mục `switch` hiện công tắc, mục `box` hiện ô tích (chọn nhiều) thay cho dấu ✓.
 */

function build(items) {
  const frag = document.createDocumentFragment();
  let group = frag; // mỗi tiêu đề mở một nhóm (để chia cột không cắt ngang nhóm)
  items.forEach((it) => {
    if (it.header != null) {
      group = document.createElement('div');
      group.className = 'sheet__group';
      const h = document.createElement('div');
      h.className = 'sheet__header';
      h.textContent = it.header;
      group.appendChild(h);
      frag.appendChild(group);
      return;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sheet__item' + (it.checked ? ' is-checked' : '') + (it.danger ? ' is-danger' : '') +
      (it.warn ? ' is-warn' : '') + (it.switch ? ' sheet__item--switch' : '') + (it.box ? ' sheet__item--box' : '');
    if (it.switch) b.setAttribute('aria-pressed', String(!!it.checked));
    if (it.box) {
      b.setAttribute('role', 'checkbox');
      b.setAttribute('aria-checked', String(!!it.checked));
    }
    if (it.disabled) b.setAttribute('aria-disabled', 'true'); // không dùng disabled: giữ focus khi dựng lại
    b.innerHTML = (it.icon ? icon(it.icon) : '') + '<span class="sheet__item-label"></span>' +
      (it.switch ? '<span class="sheet__switch"></span>'
        : it.box ? '<span class="sheet__box">' + icon('check', 'sheet__check') + '</span>'
          : icon('check', 'sheet__check'));
    b.querySelector('.sheet__item-label').textContent = it.label;
    b.setAttribute('data-id', it.id);
    b.addEventListener('click', () => {
      const cur = current;
      if (!cur || it.disabled) return;
      if (!cur.keepOpen) closeSheet();
      if (cur.onSelect) cur.onSelect(it.id);
    });
    group.appendChild(b);
  });
  r.list.textContent = '';
  r.list.appendChild(frag);
}

/**
 * @param {{
 *   title: string,
 *   items: SheetItem[],
 *   onSelect: (id:string)=>void,
 *   cols?: boolean,          // màn ngang đủ rộng: chia các nhóm thành 2 cột
 *   keepOpen?: boolean,      // chọn xong không đóng (menu tuỳ chọn); đóng bằng chạm ra ngoài
 *   onClose?: ()=>void
 * }} opts
 * @returns {{ update(items: SheetItem[]): void, close(): void, isOpen(): boolean }}
 */
export function openSheet(opts) {
  init();
  if (current && current !== opts && current.onClose) current.onClose();
  current = opts;
  r.title.textContent = opts.title;
  root.classList.toggle('sheet--cols', !!opts.cols);
  build(opts.items);
  root.classList.add('is-open');
  const first = r.list.querySelector('.is-checked') || r.list.querySelector('.sheet__item');
  if (first) first.focus({ preventScroll: true });
  return {
    update(items) {
      if (current !== opts) return;
      const focusedId = document.activeElement && document.activeElement.getAttribute &&
        document.activeElement.getAttribute('data-id');
      build(items);
      if (focusedId) {
        const f = r.list.querySelector('[data-id="' + CSS.escape(focusedId) + '"]');
        if (f) f.focus({ preventScroll: true });
      }
    },
    close() {
      if (current === opts) closeSheet();
    },
    isOpen: () => current === opts,
  };
}

export function closeSheet() {
  if (!root) return;
  const cur = current;
  current = null;
  if (cur && cur.onClose) cur.onClose();
  root.classList.remove('is-open');
}

export function isSheetOpen() {
  return !!current;
}
