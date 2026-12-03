// prompt.js — hộp thoại nhập liệu nhỏ (dùng chung khung .sheet): ô nhập · lựa chọn · chip gợi ý · Huỷ / OK.
//
// openPrompt({
//   title, icon, note,
//   fields: [{ name, label, value, type: 'text'|'password', placeholder, mono, maxLength, inputMode }],
//   choice: { name, label, value, options: [{ value, label }] },   // tuỳ chọn (segmented)
//   chips: string[], chipsLabel,                                     // bấm chip = điền vào ô đầu tiên
//   submitLabel, validate(values) → lỗi (string) | null, onSubmit(values)
// })
// Chạm ra ngoài / Esc = Huỷ. Mỗi lần mở dựng lại nội dung hộp (không phải dữ liệu sống).

import { icon } from '../dom.js';

let root = null;
let panel = null;
let cur = null;

function init() {
  if (root) return;
  root = document.createElement('div');
  root.className = 'sheet prompt';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = '<div class="sheet__scrim"></div><form class="sheet__panel prompt__panel" novalidate></form>';
  document.body.appendChild(root);
  panel = root.querySelector('form');
  root.querySelector('.sheet__scrim').addEventListener('click', close);
  window.addEventListener('keydown', (e) => {
    if (cur && e.key === 'Escape') close();
  });
  panel.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!cur) return;
    const values = {};
    cur.inputs.forEach((inp) => {
      values[inp.name] = inp.type === 'password' ? inp.value : inp.value.trim();
    });
    if (cur.opts.choice) values[cur.opts.choice.name] = cur.choice;
    const missing = cur.inputs.filter((inp) => inp.required && !values[inp.name]);
    missing.forEach((inp) => inp.classList.add('is-invalid'));
    if (missing.length) {
      missing[0].focus();
      return;
    }
    const err = cur.opts.validate ? cur.opts.validate(values) : null;
    if (err) {
      cur.err.textContent = err;
      cur.err.style.display = '';
      return;
    }
    const done = cur.opts;
    close();
    done.onSubmit(values);
  });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function close() {
  if (!cur) return;
  cur = null;
  root.classList.remove('is-open');
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

/** @param {object} opts xem đầu file */
export function openPrompt(opts) {
  init();
  panel.textContent = '';
  const state = { opts, inputs: [], choice: opts.choice ? opts.choice.value : null, err: null };

  const title = el('div', 'sheet__title prompt__title');
  title.innerHTML = icon(opts.icon || 'terminal');
  title.appendChild(el('span', null, opts.title));
  panel.appendChild(title);

  (opts.fields || []).forEach((f) => {
    const label = el('label', 'bform__field');
    label.appendChild(el('span', null, f.label));
    const row = el('div', 'prompt__row');
    const inp = el('input', 'bform__input' + (f.mono ? ' prompt__mono' : ''));
    inp.name = f.name;
    inp.type = f.type || 'text';
    inp.value = f.value || '';
    inp.required = f.required !== false;
    inp.autocomplete = 'off';
    inp.setAttribute('autocapitalize', 'none');
    inp.setAttribute('autocorrect', 'off');
    inp.spellcheck = false;
    if (f.placeholder) inp.placeholder = f.placeholder;
    if (f.maxLength) inp.maxLength = f.maxLength;
    if (f.inputMode) inp.setAttribute('inputmode', f.inputMode);
    inp.addEventListener('input', () => {
      inp.classList.remove('is-invalid');
      if (state.err) state.err.style.display = 'none';
    });
    row.appendChild(inp);
    if (f.type === 'password') {
      const eye = el('button', 'btn btn--icon prompt__eye');
      eye.type = 'button';
      eye.setAttribute('aria-label', 'Show password');
      eye.innerHTML = icon('eye');
      eye.addEventListener('click', () => {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        eye.innerHTML = icon(show ? 'eye-off' : 'eye');
        eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
      row.appendChild(eye);
    }
    label.appendChild(row);
    panel.appendChild(label);
    state.inputs.push(inp);
  });

  if (opts.choice) {
    const c = opts.choice;
    if (c.label) panel.appendChild(el('div', 'prompt__label', c.label));
    const seg = el('div', 'segmented prompt__choice');
    seg.setAttribute('role', 'radiogroup');
    const btns = c.options.map((o) => {
      const b = el('button', 'segmented__btn', o.label);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => {
        state.choice = o.value;
        sync();
      });
      seg.appendChild(b);
      return b;
    });
    const sync = () =>
      btns.forEach((b, i) => {
        const on = c.options[i].value === state.choice;
        b.classList.toggle('is-selected', on);
        b.setAttribute('aria-checked', String(on));
      });
    sync();
    panel.appendChild(seg);
  }

  if (opts.chips && opts.chips.length) {
    if (opts.chipsLabel) panel.appendChild(el('div', 'prompt__label', opts.chipsLabel));
    const list = el('div', 'prompt__chips');
    opts.chips.forEach((text) => {
      const b = el('button', 'prompt__chip', text);
      b.type = 'button';
      b.addEventListener('click', () => {
        const inp = state.inputs[0];
        inp.value = text;
        inp.classList.remove('is-invalid');
        if (!('ontouchstart' in window)) inp.focus();
      });
      list.appendChild(b);
    });
    panel.appendChild(list);
  }

  if (opts.note) panel.appendChild(el('p', 'prompt__note', opts.note));
  state.err = el('p', 'prompt__err');
  state.err.style.display = 'none';
  panel.appendChild(state.err);

  const actions = el('div', 'bform__actions prompt__actions');
  const cancel = el('button', 'btn', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', close);
  const ok = el('button', 'btn btn--accent', opts.submitLabel || 'OK');
  ok.type = 'submit';
  actions.appendChild(el('span', 'bform__gap'));
  actions.appendChild(cancel);
  actions.appendChild(ok);
  panel.appendChild(actions);

  cur = state;
  root.classList.add('is-open');
  panel.scrollTop = 0;
  // bàn phím ảo che nửa màn hình ngang → chỉ tự focus trên máy có chuột
  if (!('ontouchstart' in window) && state.inputs[0]) state.inputs[0].focus();
}

export function isPromptOpen() {
  return !!cur;
}
