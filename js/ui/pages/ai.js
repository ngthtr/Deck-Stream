// ai.js — TRANG 3: mức dùng AI trên PC (CHỈ XEM): Claude Code · GitHub Copilot · Antigravity.
// Chỉ hiển thị các công cụ AI thực sự có mặt trên PC (available === true); không có cái nào thì hiện
// một thông báo gọn. Không dùng biểu đồ 14 ngày.

import { ACTION, STATUS } from '../../data/protocol.js';
import { refs, setText, setAttr, toggleClass } from '../dom.js';
import { fmtClock } from '../format.js';

const ERROR_TEXT = {
  'unknown-action': 'The PC server is too old for this page — restart ssc_server.py with the new code.',
  unsupported: 'AI usage is turned off on the PC (--no-ai-usage).',
};

function card(id, title, limitsHtml) {
  return (
    '<section class="card aiu" data-ref="' + id + '">' +
    '<h2 class="card__label aiu__head"><span>' + title + '</span>' +
    '<span class="aiu__last" data-ref="' + id + 'Last"></span></h2>' +
    '<div class="aiu__user" data-ref="' + id + 'User" hidden></div>' +
    '<div class="aiu__body">' +
    '<div class="metric__value aiu__big"><span data-ref="' + id + 'Big">--</span>' +
    '<span class="metric__unit" data-ref="' + id + 'Unit"></span></div>' +
    '<div class="metric__sub aiu__sub" data-ref="' + id + 'Sub">&nbsp;</div>' +
    limitsHtml +
    '<div class="aiu__rows">' +
    row(id, 'Today', 'Today') + row(id, 'Week', '7 days') + row(id, 'Month', 'This month') +
    '</div>' +
    '<div class="aiu__foot"><span class="aiu__models" data-ref="' + id + 'Models">&nbsp;</span></div>' +
    '</div>' +
    '</section>'
  );
}

function limit(ref, label, extra) {
  return '<div class="aiu__limit' + (extra || '') + '" data-ref="' + ref + '"><span class="aiu__k">' + label + '</span>' +
    '<div class="hbar aiu__limbar"><div class="hbar__fill" data-ref="' + ref + 'Fill"></div></div>' +
    '<span class="aiu__pct" data-ref="' + ref + 'Pct">--</span>' +
    '<span class="aiu__rst" data-ref="' + ref + 'Rst"></span></div>';
}

function row(id, key, label) {
  return '<div class="aiu__row"><span class="aiu__k">' + label + '</span>' +
    '<span class="aiu__v" data-ref="' + id + key + '">--</span>' +
    '<span class="aiu__n" data-ref="' + id + key + 'N"></span></div>';
}

const TEMPLATE =
  '<div class="ai" data-ref="grid" data-cols="1">' +
  card('cl', 'Claude Code', limit('clL1', '5 hours') + limit('clL2', 'Week')) +
  card('cp', 'GitHub Copilot', limit('cpL1', 'Month') + limit('cpL2', '', ' is-blank')) +
  card('ag', 'Antigravity', '') +
  '<section class="card aiu is-empty" data-ref="emptyCard" hidden>' +
  '<div class="aiu__empty" data-ref="emptyText"></div></section>' +
  '</div>';

/** 950 → "950", 12_400 → "12.4K", 238_482_753 → "238M", 1.5e9 → "1.5B" */
export function fmtTokens(n) {
  if (n == null || isNaN(n)) return '--';
  const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (let i = 0; i < units.length; i++) {
    const [v, u] = units[i];
    if (n >= v) {
      const x = n / v;
      return (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10) + u;
    }
  }
  return String(Math.round(n));
}

/** premium request có thể lẻ (model hệ số 0.33) → tối đa 1 chữ số thập phân */
export function fmtPremium(n) {
  if (n == null || isNaN(n)) return '--';
  return String(Math.round(n * 10) / 10);
}

function fmtCount(n, word) {
  return n == null ? '' : n.toLocaleString('en-US') + ' ' + word;
}

/** "active now" · "5 min ago" · "3 h ago" · "2 days ago" */
export function fmtAgo(epochSec, nowMs) {
  if (!epochSec) return 'never used';
  const s = Math.max(0, nowMs / 1000 - epochSec);
  if (s < 120) return 'active now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  const d = Math.round(s / 86400);
  return d + (d === 1 ? ' day ago' : ' days ago');
}

const monthDay = (() => {
  try {
    const f = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
    return (d) => f.format(d);
  } catch (e) {
    return (d) => d.getDate() + '/' + (d.getMonth() + 1);
  }
})();

const weekday = (() => {
  try {
    const f = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
    return (d) => f.format(d);
  } catch (e) {
    return (d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  }
})();

const STALE_SEC = 10 * 60;
const API_HINT = {
  'no-gh': 'For live numbers install GitHub CLI (gh) on the PC and run: gh auth login',
  'no-account': 'For live numbers, on the PC run: gh auth login — with the GitHub account that has Copilot',
  error: 'Could not reach GitHub for live numbers; showing the last snapshot from this PC.',
};

function fmtAt(epochSec, nowMs) {
  const d = new Date(epochSec * 1000);
  const t = fmtClock(d);
  return d.toDateString() === new Date(nowMs).toDateString() ? t : weekday(d) + ' ' + t;
}

const CLAUDE_STALE = 'Claude Code has been used since; the numbers refresh when the Claude Code CLI next ' +
  'redraws its status line (the IDE extension and claude -p do not run it).';

const NO_STATUSLINE = 'No limit data yet. On the PC run once: python3 tools/claude-statusline.py --install ' +
  '(Claude Code only shares its plan limits with the status line; needs a Pro/Max plan).';

/**
 * @param {HTMLElement} root
 * @param {ReturnType<import('../../data/store.js').createStore>} store
 */
export function mountAi(root, store) {
  root.innerHTML = TEMPLATE;
  const r = refs(root);
  let active = false;
  let subError = null;
  let ticker = 0;

  // ---------------------------------------------------------------- đăng ký với PC
  let subSent = null;
  function syncSub() {
    const online = store.getState().conn.status === STATUS.ONLINE;
    if (active) render();
    if (!online) {
      subSent = null;
      return;
    }
    if (subSent === active) return;
    subSent = active;
    store.dispatch(ACTION.AI_SUBSCRIBE, active).then((ack) => {
      if (!active) return;
      subError = ack.ok ? null : ack.error || 'error';
      render();
    });
  }
  store.subscribe((s) => s.conn.status, syncSub);

  // ---------------------------------------------------------------- vẽ
  function setLimit(ref, pct, reset, title, none) {
    const on = pct != null;
    const frac = on ? pct / 100 : 0;
    r[ref + 'Fill'].style.transform = 'scaleX(' + Math.max(0, Math.min(1, frac)) + ')';
    toggleClass(r[ref + 'Fill'], 'is-warn', on && frac >= 0.8 && frac < 1);
    toggleClass(r[ref + 'Fill'], 'is-danger', on && frac >= 1);
    toggleClass(r[ref], 'is-unset', !on);
    setText(r[ref + 'Pct'], on ? Math.round(pct) + '%' : none || 'no data');
    setText(r[ref + 'Rst'], on ? reset || '' : '');
    setAttr(r[ref], 'title', title || '');
  }

  function setModels(id, models, key, fmt, prefix, none) {
    const list = (models || []).filter((m) => m[key] > 0);
    let total = 0;
    list.forEach((m) => {
      total += m[key];
    });
    const parts = list.slice(0, 3).map((m) => m.name + ' ' + (total ? Math.round((m[key] / total) * 100) : 0) + '%');
    setText(r[id + 'Models'], parts.length ? (prefix || '') + parts.join(' · ') : none || 'No usage this month');
    setAttr(r[id + 'Models'], 'title', list.map((m) => m.name + ': ' + fmt(m[key])).join('\n'));
  }

  function showOnlyMessage(text) {
    r.cl.hidden = true;
    r.cp.hidden = true;
    r.ag.hidden = true;
    r.emptyCard.hidden = false;
    r.grid.setAttribute('data-cols', '1');
    setText(r.emptyText, text);
  }

  function setUser(id, account) {
    const el = r[id + 'User'];
    if (!account) {
      el.hidden = true;
      setText(el, '');
    } else {
      el.hidden = false;
      setText(el, account);
    }
  }

  function renderClaude(c, nowMs) {
    setText(r.clLast, fmtAgo(c.lastAt, nowMs));
    setUser('cl', c.account);
    const w = c.window;
    const L = c.limits;
    const h5 = L && L.fiveHour;
    const wk = L && L.week;
    const stale = !!(L && L.at && c.lastAt && c.lastAt - L.at > 120 && nowMs / 1000 - L.at > STALE_SEC);
    if (w && nowMs / 1000 < w.end) {
      const end = h5 && h5.resetsAt ? h5.resetsAt : w.end;
      setText(r.clBig, fmtTokens(w.tokens));
      setText(r.clUnit, 'tokens');
      setText(r.clSub, (stale ? 'Limits as of ' + fmtAt(L.at, nowMs) : '5-hour window · resets ' + fmtClock(new Date(end * 1000))) +
        ' · ' + fmtCount(w.requests, 'req'));
    } else {
      setText(r.clBig, fmtTokens(c.today.tokens));
      setText(r.clUnit, 'tokens today');
      setText(r.clSub, stale ? 'Limits as of ' + fmtAt(L.at, nowMs) : 'No active 5-hour window');
    }
    const asOf = L ? 'Plan limit as of ' + fmtAgo(L.at, nowMs).replace('active now', 'now') +
      (stale ? '. ' + CLAUDE_STALE : '') : NO_STATUSLINE;
    setLimit('clL1', L ? (h5 ? h5.pct : 0) : null, h5 && h5.resetsAt ? fmtClock(new Date(h5.resetsAt * 1000)) : '', asOf,
      L ? '?' : null);
    setLimit('clL2', L ? (wk ? wk.pct : 0) : null,
      wk && wk.resetsAt ? weekday(new Date(wk.resetsAt * 1000)) + ' ' + fmtClock(new Date(wk.resetsAt * 1000)) : '', asOf,
      L ? '?' : null);
    [['Today', c.today], ['Week', c.week], ['Month', c.month]].forEach(([k, b]) => {
      setText(r['cl' + k], fmtTokens(b.tokens));
      setText(r['cl' + k + 'N'], fmtCount(b.requests, 'req'));
    });
    setModels('cl', c.models, 'tokens', (v) => fmtTokens(v) + ' tokens');
  }

  function renderCopilot(p, nowMs) {
    setText(r.cpLast, fmtAgo(p.lastAt, nowMs));
    setUser('cp', p.account);
    const q = p.quota;
    const real = q && !q.estimated;
    const account = p.scope === 'account' && q && q.limit;
    setText(r.cpBig, fmtPremium(real ? q.used : p.month.premium));
    const reset = 'resets ' + monthDay(new Date(p.resetAt * 1000));
    setText(r.cpUnit, q && q.limit ? '/ ' + q.limit : 'premium req');
    const stale = real && nowMs / 1000 - q.at > STALE_SEC;
    setText(r.cpSub, (real ? (stale ? 'As of ' + fmtAt(q.at, nowMs) : 'All Copilot clients') : 'Copilot CLI only') +
      ' · ' + reset);
    const hint = p.api === 'ok' ? '' : API_HINT[p.api] || '';
    setLimit('cpL1', q && q.limit ? q.pct : null, '', (!q
      ? 'No plan limit on this PC yet — it appears after Copilot (CLI or IDE) next checks the account.'
      : q.estimated
        ? 'Plan limit from before the monthly reset (' + fmtAgo(q.at, nowMs) + '); usage this month counts Copilot CLI only.'
        : 'Account snapshot ' + fmtAgo(q.at, nowMs).replace('active now', 'just now') + ', all Copilot clients.') +
      (hint ? '\n' + hint : ''),
      q && !q.limit ? 'unlimited' : 'no data');
    [['Today', p.today], ['Week', p.week], ['Month', p.month]].forEach(([k, b]) => {
      setText(r['cp' + k], fmtPremium(b.premium) + ' PR');
      setText(r['cp' + k + 'N'], account
        ? Math.round((b.premium / q.limit) * 1000) / 10 + '% of plan'
        : fmtTokens(b.tokens) + ' tokens');
    });
    setModels('cp', p.models, 'premium', (v) => fmtPremium(v) + ' premium requests',
      account ? 'CLI: ' : '', account ? 'Models: no Copilot CLI use this month' : '');
  }

  function renderAntigravity(g, nowMs) {
    setText(r.agLast, fmtAgo(g.lastAt, nowMs));
    setUser('ag', g.account);
    setText(r.agBig, fmtTokens(g.today.tokens));
    setText(r.agUnit, 'tokens today');
    setText(r.agSub, g.today.requests ? fmtCount(g.today.requests, 'req') + ' today' : 'No activity today');
    [['Today', g.today], ['Week', g.week], ['Month', g.month]].forEach(([k, b]) => {
      setText(r['ag' + k], fmtTokens(b.tokens));
      setText(r['ag' + k + 'N'], fmtCount(b.requests, 'req'));
    });
    setModels('ag', g.models, 'tokens', (v) => fmtTokens(v) + ' tokens');
  }

  function render() {
    const s = store.getState();
    const a = s.ai;
    const nowMs = Date.now();
    if (subError) return showOnlyMessage(ERROR_TEXT[subError] || subError);
    if (!a) return showOnlyMessage(s.conn.status === STATUS.ONLINE ? 'Reading usage logs on the PC…' : 'PC is offline');

    const hasCl = !!(a.claude && a.claude.available);
    const hasCp = !!(a.copilot && a.copilot.available);
    const hasAg = !!(a.antigravity && a.antigravity.available);
    const count = (hasCl ? 1 : 0) + (hasCp ? 1 : 0) + (hasAg ? 1 : 0);
    if (!count) {
      return showOnlyMessage('No AI tools detected on this PC (Claude Code, GitHub Copilot, Antigravity).');
    }
    r.emptyCard.hidden = true;
    r.cl.hidden = !hasCl;
    r.cp.hidden = !hasCp;
    r.ag.hidden = !hasAg;
    r.grid.setAttribute('data-cols', String(count));
    if (hasCl) renderClaude(a.claude, nowMs);
    if (hasCp) renderCopilot(a.copilot, nowMs);
    if (hasAg) renderAntigravity(a.antigravity, nowMs);
  }

  store.subscribe((s) => s.ai, () => active && render());

  return {
    setActive(on) {
      if (active === on) return;
      active = on;
      syncSub();
      clearInterval(ticker);
      ticker = 0;
      if (on) {
        render();
        ticker = setInterval(render, 30000);
      }
    },
  };
}
