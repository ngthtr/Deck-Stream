// birthday-form.js — hộp thoại thêm / sửa / xoá sinh nhật (dùng chung khung .sheet).
// Tên · ngày · tháng · Dương lịch | Âm lịch. Dựng DOM một lần khi mở lần đầu.
//
// openBirthdayForm({ birthday?, day?, month?, lunar? , onSave(b), onDelete(id) })

import { icon } from '../dom.js';

let root = null;
let r = null;
let cur = null;
let lunar = false;

function init() {
  if (root) return;
  root = document.createElement('div');
  root.className = 'sheet bform';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  let days = '';
  for (let d = 1; d <= 31; d++) days += '<option value="' + d + '">' + d + '</option>';
  let months = '';
  for (let m = 1; m <= 12; m++) months += '<option value="' + m + '">' + m + '</option>';
  root.innerHTML =
    '<div class="sheet__scrim"></div>' +
    '<form class="sheet__panel bform__panel" novalidate>' +
    '<div class="sheet__title bform__title">' + icon('cake') + '<span></span></div>' +
    '<label class="bform__field"><span>Name</span>' +
    '<input class="bform__input" name="name" type="text" maxlength="40" autocomplete="off" placeholder="e.g. Mom"></label>' +
    '<div class="bform__row">' +
    '<label class="bform__field"><span>Day</span><select class="bform__input" name="day">' + days + '</select></label>' +
    '<label class="bform__field"><span>Month</span><select class="bform__input" name="month">' + months + '</select></label>' +
    '</div>' +
    '<div class="segmented bform__kind" role="radiogroup" aria-label="Calendar">' +
    '<button type="button" class="segmented__btn" data-lunar="0" role="radio">Solar</button>' +
    '<button type="button" class="segmented__btn" data-lunar="1" role="radio">Lunar</button>' +
    '</div>' +
    '<div class="bform__actions">' +
    '<button type="button" class="btn bform__del">Delete</button>' +
    '<span class="bform__gap"></span>' +
    '<button type="button" class="btn bform__cancel">Cancel</button>' +
    '<button type="submit" class="btn btn--accent">Save</button>' +
    '</div>' +
    '</form>';
  document.body.appendChild(root);
  r = {
    form: root.querySelector('form'),
    title: root.querySelector('.bform__title span'),
    name: root.querySelector('[name="name"]'),
    day: root.querySelector('[name="day"]'),
    month: root.querySelector('[name="month"]'),
    kinds: root.querySelectorAll('.bform__kind .segmented__btn'),
    del: root.querySelector('.bform__del'),
  };
  root.querySelector('.sheet__scrim').addEventListener('click', close);
  root.querySelector('.bform__cancel').addEventListener('click', close);
  Array.prototype.forEach.call(r.kinds, (b) =>
    b.addEventListener('click', () => setLunar(b.getAttribute('data-lunar') === '1')));
  r.name.addEventListener('input', () => r.name.classList.remove('is-invalid'));
  r.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = r.name.value.trim();
    if (!name) {
      r.name.classList.add('is-invalid');
      r.name.focus();
      return;
    }
    const b = { name, day: +r.day.value, month: +r.month.value, lunar };
    if (cur.birthday) b.id = cur.birthday.id;
    const done = cur;
    close();
    done.onSave(b);
  });
  r.del.addEventListener('click', () => {
    const done = cur;
    close();
    if (done.birthday) done.onDelete(done.birthday.id);
  });
  window.addEventListener('keydown', (e) => {
    if (cur && e.key === 'Escape') close();
  });
}

function setLunar(on) {
  lunar = !!on;
  Array.prototype.forEach.call(r.kinds, (b) => {
    const sel = (b.getAttribute('data-lunar') === '1') === lunar;
    b.classList.toggle('is-selected', sel);
    b.setAttribute('aria-checked', String(sel));
  });
}

function close() {
  if (!cur) return;
  cur = null;
  root.classList.remove('is-open');
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

/**
 * @param {{ birthday?: {id:string,name:string,day:number,month:number,lunar:boolean},
 *           day?: number, month?: number, lunar?: boolean,
 *           onSave: (b:object) => void, onDelete: (id:string) => void }} opts
 */
export function openBirthdayForm(opts) {
  init();
  cur = opts;
  const b = opts.birthday;
  r.title.textContent = b ? 'Edit birthday' : 'Add birthday';
  r.name.value = b ? b.name : '';
  r.name.classList.remove('is-invalid');
  r.day.value = String(b ? b.day : opts.day || 1);
  r.month.value = String(b ? b.month : opts.month || 1);
  setLunar(b ? b.lunar : !!opts.lunar);
  r.del.style.display = b ? '' : 'none';
  root.classList.add('is-open');
  // bàn phím ảo che nửa màn hình khi xoay ngang → chỉ tự focus khi thêm mới trên máy có chuột
  if (!b && !('ontouchstart' in window)) r.name.focus();
}
