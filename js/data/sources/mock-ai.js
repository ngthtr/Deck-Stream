// mock-ai.js — giả lập mức dùng AI trên PC (message "aiUsage") cho nguồn mock.
//   • như server: chỉ gửi khi trang AI đã đăng ký (ai.subscribe), gửi ngay rồi ~15 giây/lần
//   • Claude Code đang được dùng: token / request tăng dần, có phiên 5 giờ; Copilot thỉnh thoảng +1 premium request
//   • scenario "idle": không ai dùng → không có phiên 5 giờ, số liệu đứng yên

import { MSG } from '../protocol.js';

const DAY = 86400;
const DAYS = 14;
const SCAN_MS = 15000;

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}
function dayKey(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

/**
 * @param {(msg:object)=>void} emit
 * @param {{ rnd:(a:number,b:number)=>number, idle?:boolean }} o
 */
export function createMockAi(emit, o) {
  const rnd = o.rnd;
  const nowSec = () => Date.now() / 1000;

  // ---- lịch sử 14 ngày (ngày cuối tuần dùng ít hơn)
  const claudeDays = [];
  const copilotDays = [];
  for (let back = DAYS - 1; back >= 0; back--) {
    const d = new Date(Date.now() - back * DAY * 1000);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const busy = back === 0 ? (o.idle ? 0 : 0.35) : weekend ? rnd(0, 0.25) : rnd(0.3, 1);
    const req = Math.round(busy * rnd(250, 700));
    claudeDays.push({ date: dayKey(d), tokens: Math.round(req * rnd(150e3, 260e3)), requests: req });
    const prem = weekend || Math.random() < 0.4 ? 0 : Math.round(rnd(1, 9)) * (Math.random() < 0.3 ? 15 : 1);
    copilotDays.push({ date: dayKey(d), premium: prem, requests: prem ? Math.round(prem * rnd(1.2, 3)) : 0,
      tokens: prem ? Math.round(prem * rnd(60e3, 200e3)) : 0 });
  }
  const now0 = nowSec();
  const claude = {
    available: true,
    lastAt: Math.round(now0 - (o.idle ? 26 * 3600 : 40)),
    window: o.idle ? null : (() => {
      const start = Math.floor((now0 - rnd(1800, 12000)) / 3600) * 3600;
      return { start, end: start + 5 * 3600, tokens: Math.round(rnd(4e6, 18e6)), requests: Math.round(rnd(30, 140)) };
    })(),
    // % hạn mức như statusline của Claude Code đưa ra (scenario idle: chưa cài statusline → null)
    limits: o.idle ? null : { at: Math.round(now0 - 20), fiveHour: { pct: rnd(10, 60), resetsAt: 0 },
      week: { pct: rnd(15, 70), resetsAt: Math.round(now0 + rnd(1, 6) * DAY) } },
    models: [{ name: 'Opus 5.5', share: 0.82 }, { name: 'Sonnet 5.5', share: 0.15 }, { name: 'Haiku 4.5', share: 0.03 }],
  };
  if (claude.limits && claude.window) claude.limits.fiveHour.resetsAt = claude.window.end;
  const copilot = { available: true, lastAt: Math.round(now0 - 3 * 3600), limit: 300, other: Math.round(rnd(0, 40)),
    models: [{ name: 'Claude Opus 5.5', share: 0.7 }, { name: 'GPT-5', share: 0.3 }] };

  let subscribed = false;
  let timer = 0;

  function sum(days, from, key) {
    let s = 0;
    for (let i = from; i < days.length; i++) s += days[i][key];
    return s;
  }
  function monthFrom(days) {
    const ym = dayKey(new Date()).slice(0, 7);
    const i = days.findIndex((d) => d.date.slice(0, 7) === ym);
    return i < 0 ? days.length : i;
  }

  function message() {
    const t = claudeDays[DAYS - 1];
    const cm = monthFrom(claudeDays);
    const pm = monthFrom(copilotDays);
    const ct = (from) => ({ tokens: sum(claudeDays, from, 'tokens'), requests: sum(claudeDays, from, 'requests') });
    const pt = (from) => ({ premium: sum(copilotDays, from, 'premium'), requests: sum(copilotDays, from, 'requests'),
      tokens: sum(copilotDays, from, 'tokens') });
    const cMonth = ct(cm);
    const pMonth = pt(pm);
    const now = new Date();
    return {
      type: MSG.AI_USAGE,
      claude: {
        available: true,
        account: 'dev@example.com',
        lastAt: claude.lastAt,
        limits: claude.limits ? JSON.parse(JSON.stringify(claude.limits)) : null,
        window: claude.window && nowSec() < claude.window.end ? Object.assign({}, claude.window) : null,
        today: Object.assign(ct(DAYS - 1), { input: Math.round(t.tokens * 0.002), output: Math.round(t.tokens * 0.01),
          cacheWrite: Math.round(t.tokens * 0.04), cacheRead: Math.round(t.tokens * 0.948) }),
        week: ct(DAYS - 7),
        month: cMonth,
        days: claudeDays.map((d) => Object.assign({}, d)),
        models: claude.models.map((m) => ({ name: m.name, tokens: Math.round(cMonth.tokens * m.share),
          requests: Math.round(cMonth.requests * m.share) })),
      },
      copilot: {
        available: true,
        account: 'octocat',
        scope: 'cli', // premium theo log Copilot CLI (server thật: "account" khi có bản chụp hạn mức kỳ này)
        api: null, // server thật: "ok" khi hỏi được GitHub qua gh (số hạn mức thời gian thực)
        lastAt: copilot.lastAt,
        today: pt(DAYS - 1),
        week: pt(DAYS - 7),
        month: pMonth,
        days: copilotDays.map((d) => Object.assign({}, d)),
        models: pMonth.premium ? copilot.models.map((m) => ({ name: m.name, premium: Math.round(pMonth.premium * m.share),
          requests: Math.round(pMonth.requests * m.share), tokens: Math.round(pMonth.tokens * m.share) })) : [],
        // bản chụp hạn mức của cả tài khoản: CLI + phần dùng trong IDE (copilot.other)
        quota: { limit: copilot.limit, used: pMonth.premium + copilot.other,
          pct: Math.round(((pMonth.premium + copilot.other) / copilot.limit) * 1000) / 10,
          at: copilot.lastAt, estimated: false },
        resetAt: Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) / 1000,
      },
      antigravity: {
        available: true,
        account: 'dev@gmail.com',
        lastAt: Math.round(nowSec() - (o.idle ? 12 * 3600 : 15)),
        today: { tokens: Math.round(cMonth.tokens * 0.12), requests: Math.round(cMonth.requests * 0.1) },
        week: { tokens: Math.round(cMonth.tokens * 0.38), requests: Math.round(cMonth.requests * 0.32) },
        month: { tokens: Math.round(cMonth.tokens * 0.65), requests: Math.round(cMonth.requests * 0.55) },
        models: [{ name: 'Gemini 4 Neon', tokens: Math.round(cMonth.tokens * 0.65), requests: Math.round(cMonth.requests * 0.55) }],
      },
    };
  }

  function step() {
    if (!o.idle && Math.random() < 0.8) {
      const req = Math.round(rnd(1, 8));
      const tok = Math.round(req * rnd(120e3, 220e3));
      const d = claudeDays[DAYS - 1];
      d.requests += req;
      d.tokens += tok;
      claude.lastAt = Math.round(nowSec() - rnd(1, 10));
      const w = claude.window;
      if (!w || nowSec() >= w.end) {
        const start = Math.floor(nowSec() / 3600) * 3600;
        claude.window = { start, end: start + 5 * 3600, tokens: 0, requests: 0 };
      }
      claude.window.tokens += tok;
      claude.window.requests += req;
      if (claude.limits) {
        const L = claude.limits;
        L.at = Math.round(nowSec());
        L.fiveHour = { pct: Math.min(100, (L.fiveHour ? L.fiveHour.pct : 0) + rnd(0, 1.5)), resetsAt: claude.window.end };
        L.week.pct = Math.min(100, L.week.pct + rnd(0, 0.2));
      }
    }
    if (!o.idle && Math.random() < 0.15) {
      const d = copilotDays[DAYS - 1];
      d.premium += 1;
      d.requests += Math.round(rnd(1, 4));
      d.tokens += Math.round(rnd(40e3, 150e3));
      copilot.lastAt = Math.round(nowSec());
    }
    emit(message());
  }

  return {
    subscribe(on) {
      subscribed = !!on;
      clearInterval(timer);
      timer = 0;
      if (subscribed) {
        setTimeout(() => subscribed && emit(message()), 300); // như PC: đọc log xong mới gửi
        timer = setInterval(step, SCAN_MS);
      }
    },
    /** mất kết nối / kết nối mới → PC quên đăng ký */
    reset() {
      subscribed = false;
      clearInterval(timer);
      timer = 0;
    },
  };
}
