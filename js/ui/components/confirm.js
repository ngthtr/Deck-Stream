// confirm.js — hộp thoại xác nhận nhỏ (dùng chung khung .sheet): tiêu đề · lời nhắn · Huỷ / Đồng ý.
//
// openConfirm({ title, message, confirmLabel, cancelLabel, icon, onConfirm, onCancel })
// Chạm ra ngoài / Esc = Huỷ. Chỉ một hộp thoại mở tại một thời điểm.

import { icon as iconHtml, setIcon } from '../dom.js';

let root = null;
let r = null;
let cur = null;

function init() {
  if (root) return;
  root = document.createElement('div');
  root.className = 'sheet confirm';
  root.setAttribute('role', 'alertdialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML =
    '<div class="sheet__scrim"></div>' +
    '<div class="sheet__panel confirm__panel">' +
    '<div class="confirm__title">' + iconHtml('volume') + '<span></span></div>' +
    '<p class="confirm__msg"></p>' +
    '<div class="confirm__actions">' +
    '<button type="button" class="btn confirm__cancel"></button>' +
    '<button type="button" class="btn btn--accent confirm__ok"></button>' +
    '</div>' +
    '</div>';
  document.body.appendChild(root);
  r = {
    icon: root.querySelector('.confirm__title .icon'),
    title: root.querySelector('.confirm__title span'),
    msg: root.querySelector('.confirm__msg'),
    cancel: root.querySelector('.confirm__cancel'),
    ok: root.querySelector('.confirm__ok'),
  };
  root.querySelector('.sheet__scrim').addEventListener('click', () => finish(false));
  r.cancel.addEventListener('click', () => finish(false));
  r.ok.addEventListener('click', () => finish(true));
  window.addEventListener('keydown', (e) => {
    if (cur && e.key === 'Escape') finish(false);
  });
}

function finish(ok) {
  if (!cur) return;
  const c = cur;
  cur = null;
  root.classList.remove('is-open');
  if (ok && c.onConfirm) c.onConfirm();
  if (!ok && c.onCancel) c.onCancel();
}

/**
 * @param {{ title: string, message?: string, confirmLabel?: string, cancelLabel?: string, icon?: string,
 *           onConfirm?: () => void, onCancel?: () => void }} opts
 */
export function openConfirm(opts) {
  init();
  if (cur) finish(false);
  cur = opts;
  setIcon(r.icon, opts.icon || 'volume');
  r.title.textContent = opts.title;
  r.msg.textContent = opts.message || '';
  r.msg.style.display = opts.message ? '' : 'none';
  r.cancel.textContent = opts.cancelLabel || 'Cancel';
  r.ok.textContent = opts.confirmLabel || 'OK';
  root.classList.add('is-open');
  r.cancel.focus({ preventScroll: true });
}

export function isConfirmOpen() {
  return !!cur;
}
