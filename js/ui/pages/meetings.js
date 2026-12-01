// meetings.js — TRANG 4: lịch họp Microsoft 365 (Outlook / Teams), chỉ xem + nhắc giờ (không có nút Join).
//   trái: cuộc họp đang diễn ra / kế tiếp — tên, giờ, đếm ngược (đang họp: còn bao lâu + thanh tiến độ),
//         người tổ chức, địa điểm / họp online, cuộc kế tiếp sau đó; chân: lần đồng bộ + nút đọc lại.
//         Chưa đăng nhập: mã device code để nhập ở microsoft.com/devicelogin.
//   phải: lịch trình 7 ngày, nhóm theo ngày; cuộc đã qua mờ đi, cuộc đang họp tô sáng.
// Server đọc lịch 30 phút/lần (Graph). Danh sách DOM chỉ dựng lại khi dữ liệu đổi; mỗi 15 giây chỉ
// cập nhật chữ đếm ngược + class đã qua / đang họp.

import { ACTION } from '../../data/protocol.js';
import { icon, refs, setText, setIcon, toggleClass } from '../dom.js';
import { createTicker } from '../ticker.js';
import { isRealMeeting, currentAndNext, fmtUntil, hm, dayLabel } from '../../calendar/meetings.js';

const TEMPLATE =
  '<div class="mt" data-ref="mt">' +
  '<section class="card mt__now" data-ref="now">' +
  '<div class="mt__label">' + icon('calendar') + '<span data-ref="label">Next meeting</span></div>' +
  // ---- cuộc họp
  '<div class="mt__view">' +
  '<div class="mt__subject" data-ref="subject"></div>' +
  '<div class="mt__time" data-ref="time"></div>' +
  '<div class="mt__count" data-ref="count"></div>' +
  '<div class="hbar mt__bar"><div class="hbar__fill" data-ref="bar"></div></div>' +
  '<div class="mt__meta">' +
  '<span class="mt__chip" data-ref="org">' + icon('user') + '<span data-ref="orgText"></span></span>' +
  '<span class="mt__chip" data-ref="loc">' + icon('video') + '<span data-ref="locText"></span></span>' +
  '<span class="mt__badge" data-ref="badge"></span>' +
  '</div>' +
  '<div class="mt__then" data-ref="then"></div>' +
  '</div>' +
  // ---- thông báo (đăng nhập / chưa cài / không có họp…)
  '<div class="mt__msg">' +
  '<div class="mt__msg-title" data-ref="msgTitle"></div>' +
  '<div class="mt__msg-text" data-ref="msgText"></div>' +
  '<div class="mt__code" data-ref="code"></div>' +
  '<div class="mt__msg-note" data-ref="msgNote"></div>' +
  '<button class="btn btn--accent mt__signin" type="button" data-ref="signin">Get a new code</button>' +
  '</div>' +
  '<div class="mt__foot"><span class="mt__sync" data-ref="sync"></span>' +
  '<button class="btn btn--icon mt__refresh" type="button" data-ref="refresh" aria-label="Sync meetings now">' +
  icon('restart') + '</button></div>' +
  '</section>' +
  '<section class="card mt__agenda" aria-label="Agenda">' +
  '<div class="card__label">Agenda · 7 days</div>' +
  '<div class="mt__list" data-ref="list"></div>' +
  '</section>' +
  '</div>';

const RESPONSE = { tentativelyAccepted: 'Tentative', notResponded: 'Not responded', none: 'Not responded' };

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountMeetings(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  const locIcon = r.loc.querySelector('.icon');
  let st = null;
  let rows = []; // [{ el, m }]
  let listKey = '';

  r.refresh.addEventListener('click', () => {
    r.refresh.classList.add('is-busy');
    // cần đăng nhập lại mà mã đã hết hạn → xin mã mới; còn lại: đọc lịch ngay
    const action = st && st.status === 'signin' && !st.signIn ? ACTION.MEETINGS_SIGN_IN : ACTION.MEETINGS_REFRESH;
    store.dispatch(action).then(() => {
      setTimeout(() => r.refresh.classList.remove('is-busy'), 600);
    });
  });
  r.signin.addEventListener('click', () => store.dispatch(ACTION.MEETINGS_SIGN_IN));

  // ---------------------------------------------------------------- danh sách (dựng khi dữ liệu đổi)
  function buildList(items, nowSec) {
    const key = items.map((m) => m.id + m.start + m.end + m.subject + m.response + m.cancelled).join('|');
    if (key === listKey) return;
    listKey = key;
    r.list.textContent = '';
    rows = [];
    let lastDay = '';
    const frag = document.createDocumentFragment();
    items.forEach((m) => {
      const day = dayLabel(m.start, nowSec, false);
      if (day !== lastDay) {
        lastDay = day;
        const h = document.createElement('div');
        h.className = 'mt__day';
        h.textContent = day;
        frag.appendChild(h);
      }
      const el = document.createElement('div');
      el.className = 'mt__row' + (m.cancelled ? ' is-cancelled' : '') + (m.response === 'declined' ? ' is-declined' : '');
      const t = document.createElement('span');
      t.className = 'mt__row-time';
      t.textContent = m.allDay ? 'All day' : hm(m.start) + '–' + hm(m.end);
      const s = document.createElement('span');
      s.className = 'mt__row-subj';
      s.textContent = m.subject;
      el.appendChild(t);
      el.appendChild(s);
      const tag = m.cancelled ? 'Cancelled' : m.response === 'declined' ? 'Declined' : RESPONSE[m.response] || '';
      if (tag) {
        const b = document.createElement('span');
        b.className = 'mt__row-tag';
        b.textContent = tag;
        el.appendChild(b);
      }
      frag.appendChild(el);
      rows.push({ el, m });
    });
    r.list.appendChild(frag);
  }

  // ---------------------------------------------------------------- vẽ (khi dữ liệu đổi + mỗi 15 giây)
  function render() {
    const nowSec = Date.now() / 1000;
    const status = st ? st.status : null;
    const items = (st && st.items) || [];
    const hasItems = items.length > 0;
    const cn = currentAndNext(items, nowSec);
    const m = cn.current || cn.next;

    // ---- trạng thái chung
    let msg = null; // [title, text, code, note, showButton]
    if (!st) msg = ['Waiting for PC…', 'Meetings come from the PC server.', '', '', false];
    else if (status === 'disabled') {
      msg = ['Meetings not set up', 'Run the PC server with --ms-client-id and --ms-tenant (see README).', '', '', false];
    } else if (status === 'signin' && !hasItems) {
      msg = signInMsg(st, nowSec);
    } else if (status === 'loading' && !hasItems) {
      msg = ['Loading meetings…', '', '', '', false];
    } else if (!m) {
      msg = status === 'error' && !hasItems
        ? ["Couldn't load meetings", st.error || '', '', '', false]
        : ['No upcoming meetings', 'Nothing else in the next 7 days.', '', '', false];
    }
    // đang cần đăng nhập lại nhưng vẫn còn lịch cũ: hiện lịch, nhắc đăng nhập ở chân
    toggleClass(r.mt, 'is-msg', !!msg);
    if (msg) {
      setText(r.msgTitle, msg[0]);
      setText(r.msgText, msg[1]);
      setText(r.code, msg[2]);
      setText(r.msgNote, msg[3]);
      toggleClass(r.code, 'is-on', !!msg[2]);
      toggleClass(r.signin, 'is-on', !!msg[4]);
    } else {
      renderMeeting(cn, m, nowSec);
    }

    // ---- chân: lần đồng bộ
    let sync = '';
    let warn = false;
    if (st && status === 'signin' && hasItems) {
      const c = st.signIn;
      sync = c ? 'Sign in again: microsoft.com/devicelogin · code ' + c.code : 'Sign-in expired — tap ⟳ for a new code';
      warn = true;
    } else if (st && status === 'error') {
      sync = 'Sync failed' + (st.nextSyncAt ? ' · retry ' + hm(st.nextSyncAt) : '') + (st.error ? ' · ' + st.error : '');
      warn = true;
    } else if (st && st.updatedAt) {
      sync = 'Synced ' + hm(st.updatedAt) + (st.nextSyncAt ? ' · next ' + hm(st.nextSyncAt) : '');
    }
    setText(r.sync, sync);
    toggleClass(r.sync, 'is-warn', warn);
    toggleClass(r.refresh, 'is-hidden', !st || status === 'disabled');

    // ---- lịch trình
    buildList(items, nowSec);
    toggleClass(r.list, 'is-empty', !hasItems);
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i].m;
      toggleClass(rows[i].el, 'is-past', x.end <= nowSec);
      toggleClass(rows[i].el, 'is-now', isRealMeeting(x) && x.start <= nowSec && x.end > nowSec);
    }
  }

  function renderMeeting(cn, m, nowSec) {
    const live = !!cn.current;
    setText(r.label, live ? 'Now' : 'Next meeting');
    toggleClass(r.now, 'is-live', live);
    setText(r.subject, m.subject);
    const day = dayLabel(m.start, nowSec, false);
    setText(r.time, hm(m.start) + ' – ' + hm(m.end) + (day === 'Today' ? '' : ' · ' + day));
    if (live) {
      const left = Math.max(1, Math.ceil((m.end - nowSec) / 60));
      setText(r.count, left + ' min left');
      const f = (nowSec - m.start) / Math.max(1, m.end - m.start);
      r.bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, f)).toFixed(3) + ')';
    } else {
      setText(r.count, fmtUntil(m.start, nowSec));
    }
    toggleClass(r.count, 'is-soon', !live && m.start - nowSec <= 5 * 60);
    toggleClass(r.org, 'is-on', !!m.organizer);
    setText(r.orgText, m.organizer || '');
    const where = m.location || (m.online ? 'Online meeting' : '');
    toggleClass(r.loc, 'is-on', !!where);
    setText(r.locText, where);
    setIcon(locIcon, m.location && !/teams|online|zoom|meet/i.test(m.location) ? 'pin' : 'video');
    const badge = RESPONSE[m.response] || '';
    setText(r.badge, badge);
    toggleClass(r.badge, 'is-on', !!badge);
    const after = live ? cn.next : null;
    setText(r.then, after ? 'Then: ' + after.subject + ' · ' + hm(after.start) : '');
  }

  const ticker = createTicker(render, 15000);
  store.subscribe((s) => s.meetings, (v) => {
    st = v;
    render();
  });

  return {
    setActive(on) {
      ticker.set(on);
      if (on) render();
    },
  };
}

function signInMsg(st, nowSec) {
  const c = st.signIn;
  if (!c) {
    return ['Sign in to Microsoft 365', 'The sign-in code expired.', '', '', true];
  }
  const left = Math.max(0, Math.ceil((c.expiresAt - nowSec) / 60));
  return ['Sign in to Microsoft 365',
    'On your PC, open ' + (c.url || 'microsoft.com/devicelogin').replace(/^https?:\/\//, '') + ' and enter:',
    c.code, 'Code expires in ' + left + ' min · read-only access to your calendar', false];
}
