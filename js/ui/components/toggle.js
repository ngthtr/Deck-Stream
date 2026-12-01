// toggle.js — công tắc bật/tắt (cả hàng là vùng chạm, cao ≥ 48px).

/**
 * @param {HTMLButtonElement} btn
 * @param {{label: string, checked?: boolean, onChange?: (on:boolean)=>void, title?: string}} opts
 */
export function createToggle(btn, opts) {
  btn.classList.add('toggle');
  btn.type = 'button';
  btn.setAttribute('role', 'switch');
  if (opts.title) btn.title = opts.title;
  btn.innerHTML =
    '<span class="toggle__label"></span>' +
    '<span class="toggle__track" aria-hidden="true"><span class="toggle__thumb"></span></span>';
  btn.querySelector('.toggle__label').textContent = opts.label;

  let checked = null;
  function set(on) {
    on = !!on;
    if (on === checked) return;
    checked = on;
    btn.setAttribute('aria-checked', String(on));
  }
  set(opts.checked);

  btn.addEventListener('click', () => {
    set(!checked);
    if (opts.onChange) opts.onChange(checked);
  });

  return {
    el: btn,
    set,
    get checked() {
      return checked;
    },
  };
}
