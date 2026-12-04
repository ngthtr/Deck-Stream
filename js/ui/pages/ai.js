// ai.js — TRANG 3: mức dùng AI trên PC (CHỈ XEM): Claude Code · GitHub Copilot, mỗi bên một ô.
//   số lớn: Claude = token trong phiên 5 giờ hiện tại (hạn mức của Claude tính theo phiên 5 giờ);
//           Copilot = premium request tháng này (đặt lại 00:00 UTC ngày 1)
//   thanh % hạn mức THẬT của gói:
//     Claude "5 hours" / "Week": do Claude Code đưa cho statusline → tools/claude-statusline.py lưu lại cho server;
//                                chưa cài statusline → "no data"
//     Copilot "Month": bản chụp hạn mức của cả tài khoản (PC hỏi GitHub qua gh ~2 phút/lần; không được thì bộ đệm
//                      Copilot / log CLI — chỉ đổi khi Copilot khởi động → hiện "as of hh:mm" cho biết số tính tới lúc nào);
//                      bản chụp từ trước kỳ đặt lại → ước tính
//     Copilot scope "account": premium hôm nay / 7 ngày / từng ngày = hiệu số giữa các bản chụp (mọi client);
//                              cột phụ = % hạn mức của gói; models chỉ từ log Copilot CLI
//   3 dòng: hôm nay · 7 ngày · tháng này;  biểu đồ 14 ngày (hôm nay tô sáng);  các model dùng nhiều nhất tháng này
// PC đọc log cục bộ của hai công cụ (+ hạn mức Copilot từ GitHub, xem trên) và CHỈ khi trang này đang hiển thị
// (ai.subscribe). Khung DOM dựng MỘT lần; sau đó chỉ cập nhật textContent / transform.

import { ACTION, STATUS } from '../../data/protocol.js';
import { refs, setText, setAttr, toggleClass } from '../dom.js';
import { fmtClock } from '../format.js';

const DAYS = 14;
const ERROR_TEXT = {
  'unknown-action': 'The PC server is too old for this page — restart ssc_server.py with the new code.',
  unsupported: 'AI usage is turned off on the PC (--no-ai-usage).',
};

function card(id, title) {
  let bars = '';
  for (let i = 0; i < DAYS; i++) bars += '<span class="aiu__bar"><span class="aiu__barfill"></span></span>';
  return (
    '<section class="card aiu" data-ref="' + id + '">' +
    '<h2 class="card__label aiu__head"><span>' + title + '</span>' +
    '<span class="aiu__last" data-ref="' + id + 'Last"></span></h2>' +
    '<div class="aiu__body">' +
    '<div class="metric__value aiu__big"><span data-ref="' + id + 'Big">--</span>' +
    '<span class="metric__unit" data-ref="' + id + 'Unit"></span></div>' +
    '<div class="metric__sub aiu__sub" data-ref="' + id + 'Sub">&nbsp;</div>' +
    (id === 'cl' ? limit(id + 'L1', '5 hours') + limit(id + 'L2', 'Week')
      : limit(id + 'L1', 'Month') + limit(id + 'L2', '', ' is-blank')) + // ô trống giữ chỗ: hai ô thẳng hàng
    '<div class="aiu__rows">' +
    row(id, 'Today', 'Today') + row(id, 'Week', '7 days') + row(id, 'Month', 'This month') +
    '</div>' +
    '<div class="aiu__chart" data-ref="' + id + 'Chart" role="img">' + bars + '</div>' +
    '<div class="aiu__foot"><span class="aiu__models" data-ref="' + id + 'Models">&nbsp;</span>' +
    '<span class="aiu__cap">last 14 days</span></div>' +
    '</div>' +
    '<div class="aiu__empty" data-ref="' + id + 'Empty"></div>' +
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

const TEMPLATE = '<div class="ai">' + card('cl', 'Claude Code') + card('cp', 'GitHub Copilot') + '</div>';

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

const STALE_SEC = 10 * 60; // bản chụp hạn mức Copilot cũ hơn → ghi rõ "as of hh:mm"
const API_HINT = {
  'no-gh': 'For live numbers install GitHub CLI (gh) on the PC and run: gh auth login',
  'no-account': 'For live numbers, on the PC run: gh auth login — with the GitHub account that has Copilot',
  error: 'Could not reach GitHub for live numbers; showing the last snapshot from this PC.',
};

/** "09:36" (hôm nay) · "Wed 15:26" (ngày khác) */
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
  const bars = {
    cl: Array.prototype.slice.call(r.clChart.querySelectorAll('.aiu__barfill')),
    cp: Array.prototype.slice.call(r.cpChart.querySelectorAll('.aiu__barfill')),
  };

  // ---------------------------------------------------------------- đăng ký với PC
  let subSent = null;
  function syncSub() {
    const online = store.getState().conn.status === STATUS.ONLINE;
    if (active) render(); // "PC is offline" ↔ "Reading usage logs…" ngay khi kết nối đổi
    if (!online) {
      subSent = null; // kết nối lại → PC đã quên đăng ký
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
  /** thanh hạn mức: pct 0–100 (null = không có số liệu → chữ `none`); vàng ≥ 80%, đỏ ≥ 100% */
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

  function setChart(id, days, key, fmt) {
    const list = days || [];
    let max = 0;
    list.forEach((d) => {
      max = Math.max(max, d[key] || 0);
    });
    bars[id].forEach((el, i) => {
      const d = list[list.length - DAYS + i];
      const v = d ? d[key] || 0 : 0;
      el.style.transform = 'scaleY(' + (max ? Math.max(v ? 0.04 : 0, v / max) : 0) + ')';
      toggleClass(el.parentNode, 'is-today', i === DAYS - 1);
      setAttr(el.parentNode, 'title', d ? d.date + ': ' + fmt(v) : '');
    });
    setAttr(r[id + 'Chart'], 'aria-label', 'Last 14 days, most ' + fmt(max) + ' per day');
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

  function empty(id, text) {
    toggleClass(r[id], 'is-empty', !!text);
    setText(r[id + 'Empty'], text || '');
    if (text) setText(r[id + 'Last'], '');
  }

  function renderClaude(c, nowMs) {
    if (!c.available) return empty('cl', 'No Claude Code logs on this PC (~/.claude/projects).');
    empty('cl', null);
    setText(r.clLast, fmtAgo(c.lastAt, nowMs));
    const w = c.window;
    const L = c.limits;
    const h5 = L && L.fiveHour;
    const wk = L && L.week;
    // statusline chỉ ghi số khi Claude Code (CLI) vẽ lại dòng trạng thái; đã dùng Claude sau đó (extension IDE,
    // claude -p, máy để lâu…) → số % là của lúc đó, ghi rõ "as of hh:mm"
    const stale = !!(L && L.at && c.lastAt && c.lastAt - L.at > 120 && nowMs / 1000 - L.at > STALE_SEC);
    if (w && nowMs / 1000 < w.end) {
      const end = h5 && h5.resetsAt ? h5.resetsAt : w.end; // giờ đặt lại thật (từ statusline) nếu có
      setText(r.clBig, fmtTokens(w.tokens));
      setText(r.clUnit, 'tokens');
      setText(r.clSub, (stale ? 'Limits as of ' + fmtAt(L.at, nowMs) : '5-hour window · resets ' + fmtClock(new Date(end * 1000))) +
        ' · ' + fmtCount(w.requests, 'req'));
    } else {
      setText(r.clBig, fmtTokens(c.today.tokens));
      setText(r.clUnit, 'tokens today');
      setText(r.clSub, stale ? 'Limits as of ' + fmtAt(L.at, nowMs) : 'No active 5-hour window');
    }
    // limits có nhưng thiếu một kỳ = kỳ đó chưa bắt đầu / đã đặt lại → 0%
    // pct null trong limits = kỳ đã đặt lại và đã dùng tiếp, statusline chưa ghi số mới → "?" (không phải 0%)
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
    setChart('cl', c.days, 'tokens', (v) => fmtTokens(v) + ' tokens');
    setModels('cl', c.models, 'tokens', (v) => fmtTokens(v) + ' tokens');
  }

  function renderCopilot(p, nowMs) {
    if (!p.available) {
      return empty('cp', 'No Copilot data on this PC (~/.copilot, ~/.cache/copilot). ' + (API_HINT[p.api] || ''));
    }
    empty('cp', null);
    setText(r.cpLast, fmtAgo(p.lastAt, nowMs));
    const q = p.quota;
    const real = q && !q.estimated; // bản chụp trong kỳ này: số của cả tài khoản (gồm IDE)
    const account = p.scope === 'account' && q && q.limit; // hôm nay / 7 ngày cũng là số của cả tài khoản
    setText(r.cpBig, fmtPremium(real ? q.used : p.month.premium));
    const reset = 'resets ' + monthDay(new Date(p.resetAt * 1000));
    setText(r.cpUnit, q && q.limit ? '/ ' + q.limit : 'premium req');
    // số của cả tài khoản nhưng là bản chụp cũ (bộ đệm chỉ đổi khi Copilot khởi động): ghi rõ tính tới lúc nào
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
    setChart('cp', p.days, 'premium', (v) => fmtPremium(v) + ' premium requests');
    setModels('cp', p.models, 'premium', (v) => fmtPremium(v) + ' premium requests',
      account ? 'CLI: ' : '', account ? 'Models: no Copilot CLI use this month' : '');
  }

  function render() {
    const s = store.getState();
    const a = s.ai;
    const nowMs = Date.now();
    let msg = null;
    if (subError) msg = ERROR_TEXT[subError] || subError;
    else if (!a) msg = s.conn.status === STATUS.ONLINE ? 'Reading usage logs on the PC…' : 'PC is offline';
    if (msg) {
      empty('cl', msg);
      empty('cp', msg);
      return;
    }
    renderClaude(a.claude, nowMs);
    renderCopilot(a.copilot, nowMs);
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
        ticker = setInterval(render, 30000); // "5 min ago", thanh thời gian của phiên 5 giờ
      }
    },
  };
}
