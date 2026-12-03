"""ai_usage.py — mức dùng AI trên chính PC này, CHỈ ĐỂ XEM: Claude Code và GitHub Copilot CLI.

Nguồn: log cục bộ mà hai công cụ tự ghi (đường dẫn giống nhau trên Linux / macOS / Windows):
  - Claude Code:  ~/.claude/projects/**/*.jsonl  (và ~/.config/claude, hoặc $CLAUDE_CONFIG_DIR)
                  mỗi phản hồi API có message.usage (token vào / ra / ghi cache / đọc cache) + model.
  - Copilot CLI:  ~/.copilot/session-state/*/events.jsonl ($COPILOT_HOME nếu có)
                  sự kiện "session.usage_record": model, token, cost (= số premium request, đã nhân
                  hệ số model; chỉ tính lượt do người dùng gửi — lượt agent tự gọi tiếp không mất phí).
                  sự kiện "model.model_call_success" kèm quotaSnapshots.premium_interactions: hạn mức THẬT
                  của gói (entitlementRequests, usedRequests — tính cả Copilot trong IDE, resetDate).
  - Hạn mức Claude (% phiên 5 giờ / % tuần): log không có; Claude Code chỉ đưa nó cho lệnh statusline
                  (stdin: rate_limits.five_hour / seven_day). tools/claude-statusline.py ghi riêng mấy con số
                  đó ra ~/.cache/ssc/claude-limits.json ($XDG_CACHE_HOME) → server đọc file này.

An toàn: KHÔNG gọi mạng, KHÔNG đọc token đăng nhập. Chỉ giữ thời điểm, model và các con số; nội dung
hội thoại, đường dẫn dự án… bị bỏ ngay khi đọc, không bao giờ gửi cho điện thoại.

Chỉ đọc khi có điện thoại đăng ký (cmd ai.subscribe true — trang AI đang hiển thị). Lần đầu đọc toàn bộ
log KEEP_DAYS ngày gần nhất (trong luồng riêng), sau đó chỉ đọc phần mới ghi thêm của từng file.

Gửi (chỉ cho điện thoại đã đăng ký), khi số liệu đổi:
  {"type":"aiUsage","claude":{...},"copilot":{...}}   — xem docs/protocol.md
"""
import asyncio
import calendar
import json
import logging
import os
import re
import time

from .ws import WSClosed

log = logging.getLogger("ssc.ai")

KEEP_DAYS = 40  # đủ cho "tháng này" + 14 ngày gần nhất
DAYS_SHOWN = 14
SCAN_SEC = 15.0
WINDOW_SEC = 5 * 3600  # Claude: hạn mức tính theo phiên 5 giờ
TOP_MODELS = 4
_READ_CHUNK = 1 << 20


# ------------------------------------------------------------------ tiện ích
def parse_ts(s):
    """ISO 8601 UTC ("2026-12-03T02:25:31.123Z") → epoch giây (float) | None."""
    if not isinstance(s, str) or len(s) < 19:
        return None
    try:
        base = calendar.timegm(time.strptime(s[:19], "%Y-%m-%dT%H:%M:%S"))
    except ValueError:
        return None
    frac = re.match(r"\.(\d+)", s[19:])
    return base + (float("0." + frac.group(1)) if frac else 0.0)


def claude_model_name(model):
    """'claude-opus-5-5' → 'Opus 5.5', 'claude-sonnet-4-5-20250929' → 'Sonnet 4.5',
    'claude-3-5-haiku-20241022' → 'Haiku 3.5'."""
    if not model:
        return "Unknown"
    parts = re.sub(r"-\d{8}$", "", model).split("-")
    if parts and parts[0] == "claude":
        parts = parts[1:]
    family = next((p for p in parts if p.isalpha()), None)
    nums = [p for p in parts if p.isdigit()]
    if not family:
        return model
    return family.capitalize() + (" " + ".".join(nums) if nums else "")


def local_day(ts):
    return time.strftime("%Y-%m-%d", time.localtime(ts))


def local_day_start(ts, back=0):
    t = time.localtime(ts)
    return time.mktime((t.tm_year, t.tm_mon, t.tm_mday - back, 0, 0, 0, 0, 0, -1))


def local_month_start(ts):
    t = time.localtime(ts)
    return time.mktime((t.tm_year, t.tm_mon, 1, 0, 0, 0, 0, 0, -1))


def utc_month_bounds(ts):
    """(đầu tháng UTC, đầu tháng sau UTC) — premium request của Copilot đặt lại 00:00 UTC ngày 1."""
    t = time.gmtime(ts)
    start = calendar.timegm((t.tm_year, t.tm_mon, 1, 0, 0, 0))
    y, m = (t.tm_year + 1, 1) if t.tm_mon == 12 else (t.tm_year, t.tm_mon + 1)
    return start, calendar.timegm((y, m, 1, 0, 0, 0))


def claude_limits_path(env=None, home=None):
    """File do tools/claude-statusline.py ghi (đường dẫn phải giống hệt bên script)."""
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    return os.path.join(env.get("XDG_CACHE_HOME") or os.path.join(home, ".cache"), "ssc", "claude-limits.json")


def read_claude_limits(path, now):
    """→ {"at", "fiveHour", "week"} | None (chưa có file: statusline chưa cài / chưa chạy).
    Mỗi kỳ: {"pct", "resetsAt"}; kỳ đã qua giờ đặt lại → {"pct": 0, "resetsAt": None} (đã về 0)."""
    try:
        with open(path, "rb") as f:
            d = json.loads(f.read(1 << 16))
    except (OSError, ValueError):
        return None
    if not isinstance(d, dict):
        return None

    def period(key):
        p = d.get(key)
        if not isinstance(p, dict):
            return None
        pct, reset = p.get("used_percentage"), p.get("resets_at")
        if not isinstance(pct, (int, float)) or not isinstance(reset, (int, float)):
            return None
        if reset <= now:
            return {"pct": 0, "resetsAt": None}
        return {"pct": round(max(0.0, float(pct)), 1), "resetsAt": int(reset)}

    at = d.get("at")
    return {"at": int(at) if isinstance(at, (int, float)) else None,
            "fiveHour": period("five_hour"), "week": period("seven_day")}


def claude_roots(env=None, home=None):
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    if env.get("CLAUDE_CONFIG_DIR"):
        dirs = [d.strip() for d in env["CLAUDE_CONFIG_DIR"].split(",") if d.strip()]
    else:
        xdg = env.get("XDG_CONFIG_HOME") or os.path.join(home, ".config")
        dirs = [os.path.join(xdg, "claude"), os.path.join(home, ".claude")]
    return [os.path.join(d, "projects") for d in dirs]


def copilot_roots(env=None, home=None):
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    base = env.get("COPILOT_HOME") or os.path.join(home, ".copilot")
    return [os.path.join(base, "session-state")]


# ------------------------------------------------------------------ đọc log tăng dần
class LogTail:
    """Đọc phần mới ghi thêm của mọi file .jsonl dưới các thư mục gốc.

    match(line_bytes) lọc nhanh trước khi json.loads; parse(obj) → (khoá, bản ghi) | None.
    Bản ghi trùng khoá (Claude ghi một phản hồi thành nhiều dòng) chỉ tính một lần."""

    def __init__(self, roots, names, match, parse):
        self.roots = roots
        self.names = names  # hàm tên file → có đọc không
        self.match = match
        self.parse = parse
        self.offsets = {}  # path → byte đã đọc (tới hết dòng cuối cùng hoàn chỉnh)
        self.records = {}  # khoá → bản ghi (bản ghi[0] = thời điểm)

    def available(self):
        return any(os.path.isdir(r) for r in self.roots)

    def _files(self):
        for root in self.roots:
            for d, _dirs, files in os.walk(root):
                for f in files:
                    if self.names(f):
                        yield os.path.join(d, f)

    def scan(self, now):
        cutoff = now - KEEP_DAYS * 86400
        seen = set()
        for path in self._files():
            seen.add(path)
            try:
                st = os.stat(path)
            except OSError:
                continue
            off = self.offsets.get(path)
            if off is None and st.st_mtime < cutoff:
                continue  # file cũ: không có gì trong khoảng cần xem
            if off is None or st.st_size < off:  # file mới / bị ghi lại từ đầu
                off = 0
            if st.st_size > off:
                self.offsets[path] = self._read(path, off, cutoff)
        for path in list(self.offsets):
            if path not in seen:
                del self.offsets[path]
        for k in [k for k, r in self.records.items() if r[0] < cutoff]:
            del self.records[k]

    def _read(self, path, off, cutoff):
        try:
            with open(path, "rb") as f:
                f.seek(off)
                rest = b""
                while True:
                    chunk = f.read(_READ_CHUNK)
                    if not chunk:
                        break
                    data = rest + chunk
                    end = data.rfind(b"\n")
                    if end < 0:
                        rest = data
                        continue
                    self._lines(data[:end], cutoff)
                    off += end + 1  # data bắt đầu đúng tại off (phần dở dang chưa được tính)
                    rest = data[end + 1:]
                return off
        except OSError:
            return off

    def _lines(self, data, cutoff):
        for line in data.split(b"\n"):
            if not line or not self.match(line):
                continue
            try:
                item = self.parse(json.loads(line))
            except (ValueError, TypeError, KeyError, AttributeError):
                continue
            if item and item[1][0] >= cutoff:
                self.records[item[0]] = item[1]


# ---- Claude Code: (ts, model, input, output, cacheWrite, cacheRead)
def _claude_match(line):
    return b'"usage"' in line and b'"assistant"' in line


def parse_claude(e):
    if e.get("type") != "assistant":
        return None
    m = e.get("message") or {}
    u = m.get("usage")
    model = m.get("model")
    ts = parse_ts(e.get("timestamp"))
    if not isinstance(u, dict) or ts is None or not model or model.startswith("<"):  # "<synthetic>"
        return None
    key = (m.get("id"), e.get("requestId")) if m.get("id") else e.get("uuid")
    num = lambda k: int(u.get(k) or 0)  # noqa: E731
    return key, (ts, model, num("input_tokens"), num("output_tokens"),
                 num("cache_creation_input_tokens"), num("cache_read_input_tokens"))


# ---- Copilot CLI: (ts, model, premium, tokens)  |  bản chụp hạn mức: (ts, QUOTA, entitlement, used, resetAt)
QUOTA = "<quota>"  # model giả: đánh dấu bản ghi là bản chụp hạn mức


def _copilot_match(line):
    return b"session.usage_record" in line or b'"quotaSnapshots"' in line


def parse_copilot(e):
    if e.get("type") == "model.model_call_success":
        return parse_copilot_quota(e)
    if e.get("type") != "session.usage_record":
        return None
    u = (e.get("data") or {}).get("usage") or {}
    ts = parse_ts(e.get("timestamp"))
    if ts is None:
        return None
    key = (u.get("accounting") or {}).get("usageId") or e.get("id")
    premium = float(u.get("cost") or 0) if u.get("initiator") == "user" else 0.0
    tokens = int(u.get("inputTokens") or 0) + int(u.get("outputTokens") or 0)
    model = u.get("modelDisplayName") or u.get("model") or "Unknown"
    return key, (ts, model, premium, tokens)


def parse_copilot_quota(e):
    q = ((e.get("data") or {}).get("quotaSnapshots") or {}).get("premium_interactions")
    ts = parse_ts(e.get("timestamp"))
    if not isinstance(q, dict) or ts is None:
        return None
    unlimited = bool(q.get("isUnlimitedEntitlement"))
    ent = int(q.get("entitlementRequests") or 0)
    if not unlimited and ent <= 0:
        return None
    used = float(q.get("usedRequests") or 0)
    if not unlimited and q.get("remainingPercentage") is not None:  # khớp đúng với % GitHub hiển thị
        used = max(used, ent * (100 - float(q["remainingPercentage"])) / 100)
    return ("q", e.get("id") or ts), (ts, QUOTA, None if unlimited else ent, round(used, 1),
                                      parse_ts(q.get("resetDate")))


# ------------------------------------------------------------------ dựng message
def _bucket():
    return {"tokens": 0, "requests": 0}


def claude_summary(records, now, available=True, limits=None):
    """Bản ghi Claude (+ hạn mức đọc từ file của statusline) → phần "claude" của message aiUsage."""
    out = {"available": available, "lastAt": None, "window": None, "limits": limits}
    today0, week0, month0 = local_day_start(now), local_day_start(now, 6), local_month_start(now)
    day0 = local_day_start(now, DAYS_SHOWN - 1)
    today, week, month = _bucket(), _bucket(), _bucket()
    today.update(input=0, output=0, cacheWrite=0, cacheRead=0)
    days = {}
    models = {}
    for ts, model, inp, outp, cw, cr in records:
        tok = inp + outp + cw + cr
        if ts >= day0:
            d = days.setdefault(local_day(ts), _bucket())
            d["tokens"] += tok
            d["requests"] += 1
        for b, start in ((today, today0), (week, week0), (month, month0)):
            if ts >= start:
                b["tokens"] += tok
                b["requests"] += 1
        if ts >= today0:
            today["input"] += inp
            today["output"] += outp
            today["cacheWrite"] += cw
            today["cacheRead"] += cr
        if ts >= month0:
            mm = models.setdefault(claude_model_name(model), _bucket())
            mm["tokens"] += tok
            mm["requests"] += 1
    out.update(today=today, week=week, month=month)
    out["days"] = _days(days, now, lambda: _bucket())
    out["models"] = _top(models, "tokens")
    times = sorted(r[0] for r in records)
    out["lastAt"] = int(times[-1]) if times else None
    h5 = (limits or {}).get("fiveHour") or {}
    out["window"] = claude_window(records, now, h5.get("resetsAt"))
    return out


def claude_window(records, now, reset_at=None):
    """Phiên 5 giờ hiện tại → {"start", "end", "tokens", "requests"} | None (đang không có phiên).

    reset_at (giờ đặt lại thật, từ statusline) → phiên = [reset_at − 5 giờ, reset_at].
    Không có → ước đoán từ log: phiên bắt đầu ở lần gọi đầu tiên sau khi phiên trước hết hạn. Chỉ gần đúng:
    log chỉ có máy này (không có claude.ai / máy khác), và giờ bắt đầu thật có thể sớm hơn vài phút."""
    if reset_at and reset_at > now:
        start = reset_at - WINDOW_SEC
        inside = [r for r in records if start <= r[0] <= now]
        return {"start": int(start), "end": int(reset_at), "tokens": sum(r[2] + r[3] + r[4] + r[5] for r in inside),
                "requests": len(inside)}
    start = last = None
    tokens = requests = 0
    for r in sorted((r for r in records if r[0] >= now - 2 * WINDOW_SEC), key=lambda r: r[0]):
        ts = r[0]
        if start is None or ts >= start + WINDOW_SEC:
            start = ts
            tokens = requests = 0
        last = ts
        tokens += r[2] + r[3] + r[4] + r[5]
        requests += 1
    if start is None or now >= start + WINDOW_SEC or last is None:
        return None
    return {"start": int(start), "end": int(start + WINDOW_SEC), "tokens": tokens, "requests": requests}


def copilot_summary(records, now, available=True):
    """Bản ghi Copilot → phần "copilot" của message aiUsage."""
    snaps = [r for r in records if r[1] == QUOTA]
    records = [r for r in records if r[1] != QUOTA]
    month0, reset = utc_month_bounds(now)
    today0, week0 = local_day_start(now), local_day_start(now, 6)
    day0 = local_day_start(now, DAYS_SHOWN - 1)
    new = lambda: {"premium": 0.0, "requests": 0, "tokens": 0}  # noqa: E731
    today, week, month = new(), new(), new()
    days, models = {}, {}
    for ts, model, premium, tok in records:
        targets = [b for b, start in ((today, today0), (week, week0), (month, month0)) if ts >= start]
        if ts >= day0:
            targets.append(days.setdefault(local_day(ts), new()))
        if ts >= month0:
            targets.append(models.setdefault(model, new()))
        for b in targets:
            b["premium"] += premium
            b["requests"] += 1
            b["tokens"] += tok
    for b in [today, week, month] + list(days.values()) + list(models.values()):
        b["premium"] = round(b["premium"], 2)
    times = [r[0] for r in records]
    return {
        "available": available,
        "lastAt": int(max(times)) if times else None,
        "today": today, "week": week, "month": month,
        "days": _days(days, now, new),
        "models": _top(models, "premium"),
        "quota": copilot_quota(max(snaps, key=lambda r: r[0], default=None), month["premium"], now),
        "resetAt": int(reset),
    }


def copilot_quota(snap, local_used, now):
    """Bản chụp hạn mức mới nhất → {"limit", "used", "pct", "at", "estimated"} | None.
    limit None = gói không giới hạn. Bản chụp từ trước kỳ đặt lại (chưa dùng CLI từ đầu tháng): giữ hạn mức
    của gói, còn "đã dùng" lấy từ log CLI tháng này → estimated (thiếu phần dùng trong IDE)."""
    if not snap:
        return None
    ts, _, limit, used, reset = snap
    estimated = reset is not None and reset <= now
    if estimated:
        used = round(local_used, 1)
    return {"limit": limit, "used": used, "pct": round(used / limit * 100, 1) if limit else None,
            "at": int(ts), "estimated": estimated}


def _days(days, now, empty):
    out = []
    for back in range(DAYS_SHOWN - 1, -1, -1):
        key = local_day(local_day_start(now, back) + 3600 * 12)  # giữa ngày: an toàn với giờ mùa hè
        d = dict(days.get(key) or empty())
        d["date"] = key
        out.append(d)
    return out


def _top(models, by):
    items = sorted(models.items(), key=lambda kv: (-kv[1][by], -kv[1]["requests"], kv[0]))[:TOP_MODELS]
    return [dict(v, name=k) for k, v in items]


# ------------------------------------------------------------------ dịch vụ
class AiUsageService:
    def __init__(self, hub, enabled=True, claude=None, copilot=None, claude_limits=None, clock=time.time):
        self.hub = hub
        self.enabled = enabled
        self.clock = clock
        self.claude_limits = claude_limits_path() if claude_limits is None else claude_limits
        self.claude = LogTail(claude_roots() if claude is None else claude,
                              lambda f: f.endswith(".jsonl"), _claude_match, parse_claude)
        self.copilot = LogTail(copilot_roots() if copilot is None else copilot,
                               lambda f: f == "events.jsonl", _copilot_match, parse_copilot)
        self.subs = set()
        self.state = None  # message aiUsage gần nhất
        self._wake = asyncio.Event()
        self._lock = asyncio.Lock()

    # ------------------------------------------------------------ đăng ký
    def subscribe(self, ws, on):
        if on:
            self.subs.add(ws)
            if self.state is not None:
                asyncio.ensure_future(self._send_to(ws, self.state))
            self._wake.set()
        else:
            self.subs.discard(ws)

    def drop(self, ws):
        self.subs.discard(ws)

    # ------------------------------------------------------------ đọc + dựng
    def build(self):
        """Quét log (chặn — chạy trong luồng riêng) → message aiUsage."""
        now = self.clock()
        self.claude.scan(now)
        self.copilot.scan(now)
        return {
            "type": "aiUsage",
            "claude": claude_summary(list(self.claude.records.values()), now, self.claude.available(),
                                     read_claude_limits(self.claude_limits, now)),
            "copilot": copilot_summary(list(self.copilot.records.values()), now, self.copilot.available()),
        }

    async def refresh(self):
        async with self._lock:
            t0 = time.monotonic()
            msg = await asyncio.get_running_loop().run_in_executor(None, self.build)
            if self.state is None:
                log.info("Mức dùng AI: đọc log xong (%.1f s) — Claude %d lượt, Copilot %d lượt trong %d ngày",
                         time.monotonic() - t0, len(self.claude.records), len(self.copilot.records), KEEP_DAYS)
            if msg != self.state:
                self.state = msg
                await self._send(msg)

    async def watch(self):
        if not self.enabled:
            return
        while True:
            if self.subs:
                try:
                    await self.refresh()
                except Exception:
                    log.exception("Đọc mức dùng AI lỗi")
            self._wake.clear()
            try:
                await asyncio.wait_for(self._wake.wait(), SCAN_SEC if self.subs else None)
            except asyncio.TimeoutError:
                pass

    # ------------------------------------------------------------ gửi
    async def _send_to(self, ws, msg):
        try:
            await ws.send(json.dumps(msg, separators=(",", ":")))
        except WSClosed:
            self.subs.discard(ws)

    async def _send(self, msg):
        data = json.dumps(msg, separators=(",", ":"))
        for ws in list(self.subs):
            try:
                await ws.send(data)
            except WSClosed:
                self.subs.discard(ws)
