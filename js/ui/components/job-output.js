// job-output.js — hộp thoại kết quả một lệnh đồng loạt trên thiết bị Android:
// mỗi máy một khối (tên · serial · trạng thái · đầu ra), cập nhật trực tiếp khi lệnh còn chạy.
//
// openJobOutput({ store, id, describe(job) → { title, arg, repeat: boolean }, onRepeat? })
// Khối từng máy dựng MỘT lần khi mở (danh sách máy của một lệnh không đổi); sau đó chỉ đổi textContent.

import { icon, setIcon, setText, toggleClass } from '../dom.js';

let root = null;
let r = null;
let cur = null;

function init() {
  if (root) return;
  root = document.createElement('div');
  root.className = 'sheet jobout';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML =
    '<div class="sheet__scrim"></div>' +
    '<div class="sheet__panel jobout__panel">' +
    '<div class="jobout__head"><span class="jobout__title"></span><span class="jobout__sum"></span></div>' +
    '<div class="jobout__arg"></div>' +
    '<div class="jobout__list"></div>' +
    '<div class="bform__actions jobout__actions">' +
    '<span class="bform__gap"></span>' +
    '<button type="button" class="btn jobout__again">' + icon('restart') + '<span>Run again</span></button>' +
    '<button type="button" class="btn btn--accent jobout__close">Close</button>' +
    '</div></div>';
  document.body.appendChild(root);
  r = {
    title: root.querySelector('.jobout__title'),
    sum: root.querySelector('.jobout__sum'),
    arg: root.querySelector('.jobout__arg'),
    list: root.querySelector('.jobout__list'),
    again: root.querySelector('.jobout__again'),
  };
  root.querySelector('.sheet__scrim').addEventListener('click', close);
  root.querySelector('.jobout__close').addEventListener('click', close);
  r.again.addEventListener('click', () => {
    const c = cur;
    close();
    if (c && c.opts.onRepeat) c.opts.onRepeat(c.job);
  });
  window.addEventListener('keydown', (e) => {
    if (cur && e.key === 'Escape') close();
  });
}

function close() {
  if (!cur) return;
  const c = cur;
  cur = null;
  if (c.unsub) c.unsub();
  root.classList.remove('is-open');
}

function block(res) {
  const b = document.createElement('div');
  b.className = 'jobout__dev';
  b.innerHTML =
    '<div class="jobout__devhead">' + icon('check', 'jobout__icon') +
    '<span class="jobout__name"></span><span class="jobout__serial"></span><span class="jobout__state"></span></div>' +
    '<pre class="jobout__out"></pre>';
  return {
    el: b,
    icon: b.querySelector('.jobout__icon'),
    name: b.querySelector('.jobout__name'),
    serial: b.querySelector('.jobout__serial'),
    state: b.querySelector('.jobout__state'),
    out: b.querySelector('.jobout__out'),
    serialText: res.serial,
  };
}

const STATE_LABEL = { running: 'Running…', ok: 'OK', error: 'Failed' };

function render(job) {
  if (!cur || !job) return;
  cur.job = job;
  const d = cur.opts.describe(job);
  setText(r.title, d.title);
  setText(r.arg, d.arg || '');
  r.arg.style.display = d.arg ? '' : 'none';
  r.again.style.display = d.repeat && cur.opts.onRepeat && job.done ? '' : 'none';
  let ok = 0;
  let err = 0;
  job.results.forEach((res, i) => {
    const b = cur.blocks[i];
    if (!b) return;
    if (res.state === 'ok') ok++;
    if (res.state === 'error') err++;
    setText(b.name, res.name || res.serial);
    setText(b.serial, res.name && res.name !== res.serial ? res.serial : '');
    setText(b.state, res.state === 'error' && res.error ? res.error : STATE_LABEL[res.state] || res.state);
    setIcon(b.icon, res.state === 'ok' ? 'check' : res.state === 'error' ? 'x' : 'more');
    toggleClass(b.el, 'is-ok', res.state === 'ok');
    toggleClass(b.el, 'is-error', res.state === 'error');
    toggleClass(b.el, 'is-running', res.state === 'running');
    const text = res.output || '';
    setText(b.out, text);
    b.out.style.display = text ? '' : 'none';
  });
  const n = job.results.length;
  setText(r.sum, job.done ? ok + '/' + n + ' OK' + (err ? ' · ' + err + ' failed' : '') : 'Running… ' + (ok + err) + '/' + n);
  toggleClass(r.sum, 'is-error', job.done && err > 0);
}

/**
 * @param {{ store: object, id: string, describe: (job:object)=>{title:string, arg?:string, repeat?:boolean},
 *           onRepeat?: (job:object)=>void }} opts
 */
export function openJobOutput(opts) {
  init();
  close();
  const find = (s) => {
    const list = s.androidJobs || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === opts.id) return list[i];
    return null;
  };
  const job = find(opts.store.getState());
  cur = { opts, job: null, blocks: [], unsub: null };
  r.title.textContent = 'Starting…';
  r.arg.style.display = 'none';
  r.again.style.display = 'none';
  r.list.textContent = '';
  r.sum.textContent = '';
  const build = (j) => {
    if (cur.blocks.length || !j) return;
    cur.blocks = j.results.map((res) => {
      const b = block(res);
      r.list.appendChild(b.el);
      return b;
    });
  };
  build(job);
  render(job);
  cur.unsub = opts.store.subscribe(find, (j) => {
    if (!cur) return;
    build(j);
    render(j);
  }, { immediate: false });
  root.classList.add('is-open');
}
