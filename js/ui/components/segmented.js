// segmented.js — nhóm lựa chọn một-trong-nhiều.

/**
 * @param {HTMLElement} el
 * @param {{
 *   options: {value:string, label:string}[],
 *   value?: string,
 *   label?: string,
 *   onChange?: (value:string)=>void
 * }} opts
 */
export function createSegmented(el, opts) {
  el.classList.add('segmented');
  el.setAttribute('role', 'radiogroup');
  if (opts.label) el.setAttribute('aria-label', opts.label);
  const buttons = opts.options.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'segmented__btn';
    b.setAttribute('role', 'radio');
    b.textContent = o.label;
    b.addEventListener('click', () => {
      if (o.value === value) return;
      set(o.value);
      if (opts.onChange) opts.onChange(o.value);
    });
    el.appendChild(b);
    return b;
  });

  let value = null;
  function set(v) {
    if (v === value) return;
    value = v;
    opts.options.forEach((o, i) => {
      const on = o.value === v;
      buttons[i].classList.toggle('is-selected', on);
      buttons[i].setAttribute('aria-checked', String(on));
    });
  }
  set(opts.value == null ? opts.options[0].value : opts.value);

  return {
    el,
    set,
    get value() {
      return value;
    },
  };
}
