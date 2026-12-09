"""ai_usage.py — mức dùng AI trên chính PC này, CHỈ ĐỂ XEM: Claude Code và GitHub Copilot CLI.

Nguồn: log cục bộ mà hai công cụ tự ghi (đường dẫn giống nhau trên Linux / macOS / Windows):
  - Claude Code:  ~/.claude/projects/**/*.jsonl  (và ~/.config/claude, hoặc $CLAUDE_CONFIG_DIR)
                  mỗi phản hồi API có message.usage (token vào / ra / ghi cache / đọc cache) + model.
  - Copilot CLI:  ~/.copilot/session-state/*/events.jsonl ($COPILOT_HOME nếu có)
                  sự kiện "session.usage_record": model, token, cost (= số premium request, đã nhân
                  hệ số model; chỉ tính lượt do người dùng gửi — lượt agent tự gọi tiếp không mất phí).
                  sự kiện "model.model_call_success" kèm quotaSnapshots.premium_interactions: hạn mức THẬT
                  của gói (entitlementRequests, usedRequests — tính cả Copilot trong IDE, resetDate).
                  Bản Copilot mới (runtime native) KHÔNG còn ghi events.jsonl → thêm nguồn dưới.
  - Hạn mức Copilot của cả tài khoản: ~/.cache/copilot/copilot-user-cache.json — bộ đệm Copilot (CLI / IDE) tự ghi
                  phản hồi "copilot user" (mỗi token một mục: retrievedAt + quota_snapshots.premium_interactions
                  {entitlement, quota_remaining, overage_count, unlimited} + quota_reset_date_utc). Chỉ lấy mấy con số
                  đó (bỏ login, tổ chức, endpoint…). File này chỉ có bản chụp mới nhất → server tự lưu lịch sử
                  "đã dùng" ra ~/.cache/ssc/copilot-quota.json (kiểm tra mỗi phút, kể cả khi không ai đăng ký)
                  để tính hôm nay / 7 ngày / biểu đồ bằng hiệu số giữa các bản chụp (mọi client Copilot).
                  NHƯNG bộ đệm chỉ được ghi khi Copilot (CLI / VS Code) khởi động → dùng cả ngày trong IDE mà số đứng yên.
  - Hạn mức Copilot thời gian thực (ngoại lệ DUY NHẤT dùng mạng của trang này, tắt bằng --no-copilot-api):
                  CopilotApi hỏi GET api.github.com/copilot_internal/user (cùng phản hồi với bộ đệm trên) bằng token của
                  tài khoản gh (GitHub CLI) đã đăng nhập — ~2 phút/lần khi có người xem, ~10 phút/lần khi không. Token
                  lấy bằng `gh auth token` mỗi lần, không lưu. Không có gh / tài khoản Copilot trả phí → như cũ.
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
import shlex
import shutil
import subprocess
import time
import urllib.request

from .ws import WSClosed

log = logging.getLogger("ssc.ai")

KEEP_DAYS = 40  # đủ cho "tháng này" + 14 ngày gần nhất
DAYS_SHOWN = 14
SCAN_SEC = 15.0
WINDOW_SEC = 5 * 3600  # Claude: hạn mức tính theo phiên 5 giờ
TOP_MODELS = 4
_READ_CHUNK = 1 << 20
QUOTA_POLL_SEC = 60.0  # bộ đệm hạn mức Copilot: kiểm tra (stat) mỗi phút để lịch sử đủ dày
API_SEC = 120.0  # hỏi GitHub hạn mức Copilot khi có điện thoại đang xem trang AI
API_IDLE_SEC = 600.0  # không ai xem: vẫn hỏi thưa hơn để "hôm nay" / biểu đồ chia đúng ngày
API_MIN_GAP = 30.0  # vừa mở trang: hỏi ngay nếu lần trước cách ≥ 30 s
GH_USERS_SEC = 3600.0  # danh sách tài khoản gh: đọc lại mỗi giờ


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


def antigravity_model_name(model):
    """'gemini-4-neon-medium' → 'Gemini 4 Neon', 'claude-opus-4-6' → 'Opus 4.6'."""
    if not model:
        return "Unknown"
    low = model.lower()
    if low.startswith("claude-"):
        return claude_model_name(model)
    parts = [p for p in re.split(r"[-_]+", model) if p and p.lower() not in ("low", "medium", "high")]
    if not parts:
        return model
    return " ".join(p.capitalize() if p.isalpha() else p for p in parts)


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


_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def claude_settings_path(env=None, home=None):
    """~/.claude/settings.json (tôn trọng CLAUDE_CONFIG_DIR giống tools/claude-statusline.py)."""
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    base = (env.get("CLAUDE_CONFIG_DIR") or "").split(",")[0].strip() or os.path.join(home, ".claude")
    return os.path.join(base, "settings.json")


def repair_claude_statusline(settings_path=None, script_path=None):
    """Nếu ~/.claude/settings.json đang cài chính tools/claude-statusline.py của SSC nhưng đường dẫn cũ
    không còn tồn tại (do di chuyển / giải nén thư mục sang chỗ khác) → tự cập nhật sang script hiện tại.
    Không cài mới nếu người dùng chưa cài, và không đụng vào statusLine của công cụ khác."""
    settings_path = settings_path or claude_settings_path()
    script_path = script_path or os.path.join(_ROOT, "tools", "claude-statusline.py")
    if not os.path.isfile(script_path):
        return False
    try:
        with open(settings_path, "r", encoding="utf-8") as f:
            s = json.load(f)
    except (OSError, ValueError):
        return False
    cur = s.get("statusLine") if isinstance(s, dict) else None
    cmd = cur.get("command") if isinstance(cur, dict) and cur.get("type") == "command" else None
    if not isinstance(cmd, str) or "claude-statusline.py" not in cmd:
        return False
    try:
        parts = [p[1:-1] if len(p) >= 2 and p[0] == p[-1] == '"' else p for p in shlex.split(cmd, posix=False)]
    except ValueError:
        return False
    if len(parts) != 2 or os.path.basename(parts[1].replace("\\", "/")) != "claude-statusline.py":
        return False
    py_old, sc_old = parts
    py_ok = os.path.isfile(py_old) or bool(shutil.which(py_old))
    if py_ok and os.path.isfile(sc_old):
        return False
    bundled = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(script_path))), "python", "python.exe")
    py_new = bundled if os.path.isfile(bundled) else (py_old if py_ok else (shutil.which("python3") or shutil.which("python")))
    if not py_new:
        return False
    s["statusLine"] = {"type": "command", "command": '"%s" "%s"' % (py_new, os.path.abspath(script_path))}
    try:
        tmp = settings_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(s, f, indent=2)
            f.write("\n")
        os.replace(tmp, settings_path)
    except OSError as e:
        log.debug("Không cập nhật được đường dẫn claude-statusline.py: %s", e)
        return False
    log.info("Đã cập nhật đường dẫn claude-statusline.py trong %s → %s", settings_path, os.path.abspath(script_path))
    return True


def read_claude_limits(path, now):
    """→ {"at", "fiveHour", "week"} | None (chưa có file: statusline chưa cài / chưa chạy).
    Mỗi kỳ: {"pct", "resetsAt"}; kỳ đã qua giờ đặt lại → {"pct": 0, "resetsAt": None, "expiredAt": giờ đặt lại}
    (đã về 0 — claude_summary đổi pct thành None nếu log có lượt dùng sau giờ đó: số thật chưa biết)."""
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
            return {"pct": 0, "resetsAt": None, "expiredAt": int(reset)}
        return {"pct": round(max(0.0, float(pct)), 1), "resetsAt": int(reset)}

    at = d.get("at")
    return {"at": int(at) if isinstance(at, (int, float)) else None,
            "fiveHour": period("five_hour"), "week": period("seven_day")}


def copilot_cache_paths(env=None, home=None):
    """Bộ đệm "copilot user" của Copilot (CLI native / IDE). Linux: $XDG_CACHE_HOME/copilot; các đường dẫn
    macOS / Windows là đoán theo quy ước thư mục cache của hệ điều hành — file nào không có thì bỏ qua."""
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    name = "copilot-user-cache.json"
    dirs = [env.get("XDG_CACHE_HOME") or os.path.join(home, ".cache"), os.path.join(home, ".cache"),
            os.path.join(home, "Library", "Caches")]
    if env.get("LOCALAPPDATA"):
        dirs.append(env["LOCALAPPDATA"])
    out = []
    for d in dirs:
        p = os.path.join(d, "copilot", name)
        if p not in out:
            out.append(p)
    return out


def copilot_history_path(env=None, home=None):
    """Lịch sử "đã dùng" premium request do server tự lưu (cùng thư mục với file của statusline)."""
    return os.path.join(os.path.dirname(claude_limits_path(env, home)), "copilot-quota.json")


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


def antigravity_roots(env=None, home=None):
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    dirs = []
    if env.get("ANTIGRAVITY_HOME"):
        dirs.append(os.path.join(env["ANTIGRAVITY_HOME"], "brain"))
    dirs.extend([
        os.path.join(home, ".gemini", "antigravity-cli", "brain"),
        os.path.join(home, ".gemini", "antigravity", "brain"),
    ])
    out = []
    for d in dirs:
        if d not in out:
            out.append(d)
    return out


def claude_account(env=None, home=None):
    """Email / tên tài khoản Claude Code từ ~/.claude.json (chỉ đọc trường hiển thị, không đọc token)."""
    home = home or os.path.expanduser("~")
    try:
        with open(os.path.join(home, ".claude.json"), "rb") as f:
            d = json.loads(f.read(1 << 20))
        oa = d.get("oauthAccount") if isinstance(d, dict) else None
        if isinstance(oa, dict):
            return oa.get("emailAddress") or oa.get("displayName") or oa.get("fullName") or None
    except (OSError, ValueError):
        pass
    return None


def copilot_account(cache_paths=None, env=None, home=None):
    """Tên đăng nhập GitHub Copilot từ bộ đệm cục bộ (chỉ đọc trường login/user, không đọc token)."""
    home = home or os.path.expanduser("~")
    for p in (cache_paths or copilot_cache_paths(env, home)):
        try:
            with open(p, "r", encoding="utf-8", errors="replace") as f:
                lines = f.read(1 << 18).split("\n")
            while lines and lines[0].lstrip().startswith("//"):
                lines.pop(0)
            d = json.loads("\n".join(lines))
            entries = d.get("copilotUserCache") if isinstance(d, dict) else None
            if isinstance(entries, dict):
                for v in entries.values():
                    resp = v.get("response") if isinstance(v, dict) else None
                    if isinstance(resp, dict) and resp.get("login"):
                        return str(resp["login"])
        except (OSError, ValueError):
            continue
    for rel in ((".config", "github-copilot", "hosts.json"), (".config", "github-copilot", "apps.json")):
        try:
            with open(os.path.join(home, *rel), "rb") as f:
                d = json.loads(f.read(1 << 16))
            if isinstance(d, dict):
                for v in d.values():
                    if isinstance(v, dict) and v.get("user"):
                        return str(v["user"])
        except (OSError, ValueError):
            continue
    return None


def antigravity_account(env=None, home=None):
    """Email tài khoản Google đang đăng nhập Antigravity (~/.gemini/google_accounts.json)."""
    home = home or os.path.expanduser("~")
    try:
        with open(os.path.join(home, ".gemini", "google_accounts.json"), "rb") as f:
            d = json.loads(f.read(1 << 16))
        if isinstance(d, dict) and d.get("active"):
            return str(d["active"])
    except (OSError, ValueError):
        pass
    return None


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


# ---- Antigravity: (ts, model, totalTokens)
def _antigravity_match(line):
    return b"PLANNER_RESPONSE" in line and b"input_tokens" in line


def parse_antigravity(e):
    if e.get("type") != "PLANNER_RESPONSE":
        return None
    ts = parse_ts(e.get("created_at"))
    if ts is None:
        return None
    tok = int(e.get("input_tokens") or 0) + int(e.get("output_tokens") or 0) + int(e.get("cache_read_tokens") or 0)
    if tok <= 0:
        return None
    model = antigravity_model_name(e.get("model"))
    key = (e.get("created_at"), e.get("step_index"), tok)
    return key, (ts, model, tok)


def parse_copilot_cache(text):
    """Nội dung copilot-user-cache.json → [bản chụp hạn mức (ts, QUOTA, entitlement|None, used, resetAt)].
    File mở đầu bằng vài dòng chú thích "//". Chỉ lấy premium_interactions của gói có hạn mức (entitlement > 0)
    hoặc không giới hạn; tài khoản free (entitlement 0) bị bỏ."""
    lines = text.split("\n")
    while lines and lines[0].lstrip().startswith("//"):
        lines.pop(0)
    try:
        d = json.loads("\n".join(lines))
    except ValueError:
        return []
    entries = d.get("copilotUserCache") if isinstance(d, dict) else None
    out = []
    for e in (entries.values() if isinstance(entries, dict) else ()):
        p = premium_snapshot(e.get("response") if isinstance(e, dict) else None,
                             parse_ts(e.get("retrievedAt")) if isinstance(e, dict) else None)
        if p:
            out.append(p)
    return out


def premium_snapshot(resp, ts):
    """Phản hồi "copilot user" (bộ đệm hoặc API) → bản chụp (ts, QUOTA, entitlement|None, used, resetAt) | None.
    None = không có premium_interactions / tài khoản free (entitlement 0)."""
    try:
        q = (resp.get("quota_snapshots") or {}).get("premium_interactions")
        if not isinstance(q, dict) or ts is None:
            return None
        unlimited = bool(q.get("unlimited"))
        ent = float(q.get("entitlement") or 0)
        if not unlimited and ent <= 0:
            return None
        used = 0.0 if unlimited else ent - float(q.get("quota_remaining") or 0) + float(q.get("overage_count") or 0)
        return (ts, QUOTA, None if unlimited else int(ent), round(max(0.0, used), 1),
                parse_ts(resp.get("quota_reset_date_utc")))
    except (AttributeError, TypeError, ValueError):
        return None


class CopilotApi:
    """Hạn mức Copilot THỜI GIAN THỰC: hỏi GitHub (GET /copilot_internal/user — chính API Copilot dùng) bằng token
    của các tài khoản gh (GitHub CLI) đã đăng nhập; chọn tài khoản có hạn mức premium lớn nhất.

    Bộ đệm cục bộ chỉ đổi khi Copilot khởi động → dùng Copilot trong IDE cả ngày mà số không đổi; nguồn này lấp chỗ đó.
    Token lấy bằng `gh auth token` mỗi lần hỏi, chỉ gửi tới api.github.com, không lưu ở đâu. Không có gh / không tài
    khoản nào có Copilot trả phí → status báo lý do, phần còn lại vẫn dùng bộ đệm cục bộ như cũ.
    status: None (chưa hỏi / tắt) | "ok" | "no-gh" | "no-account" | "error"."""

    URL = "https://api.github.com/copilot_internal/user"
    HOST = "github.com"

    def __init__(self, enabled=True, gh=None, fetch=None, run=None):
        self.enabled = enabled
        self.gh = gh  # đường dẫn gh; None = tìm trong PATH
        self.fetch = fetch or self._fetch  # (token) → dict phản hồi
        self.run = run or self._run  # (args) → stdout + stderr | None (không chạy được)
        self.status = None
        self.last = None  # thời điểm hỏi gần nhất (giờ của dịch vụ)
        self.rush = False  # vừa có người mở trang → hỏi sớm
        self.users = None
        self.users_at = None

    def due(self, now, active):
        if not self.enabled:
            return False
        if self.last is None:
            return True
        gap = now - self.last
        return gap >= (API_SEC if active else API_IDLE_SEC) or (self.rush and gap >= API_MIN_GAP)

    def poll(self, now):
        """Hỏi một lần (chặn: chạy trong luồng riêng) → bản chụp | None."""
        self.last, self.rush = now, False
        gh = self.gh or shutil.which("gh")
        if not gh:
            self.status = "no-gh"
            return None
        self.gh = gh
        if self.users is None or now - self.users_at >= GH_USERS_SEC:
            out = self.run(["auth", "status", "--hostname", self.HOST])
            self.users = list(dict.fromkeys(re.findall(r"Logged in to \S+ (?:account|as) ([\w-]+)", out or ""))) or [None]
            self.users_at = now
        best, errors = None, 0
        for user in self.users:
            token = (self.run(["auth", "token", "--hostname", self.HOST] + (["--user", user] if user else [])) or "")
            token = token.strip().split("\n")[0].strip()
            if not re.match(r"^[\w.-]+$", token):
                continue  # chưa đăng nhập / gh in lỗi
            try:
                p = premium_snapshot(self.fetch(token), now)
            except (OSError, ValueError) as e:  # mạng lỗi / token hết hạn (HTTPError là OSError)
                log.debug("Hỏi hạn mức Copilot (%s) lỗi: %s", user or "gh", e)
                errors += 1
                continue
            if p and (best is None or (p[2] is None) or (best[2] is not None and p[2] > best[2])):
                best = p
        self.status = "ok" if best else "error" if errors else "no-account"
        return best

    def _run(self, args):
        try:
            r = subprocess.run([self.gh] + args, capture_output=True, text=True, timeout=15,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            return None
        return (r.stdout or "") + (r.stderr or "")

    def _fetch(self, token):
        req = urllib.request.Request(self.URL, headers={"Authorization": "token " + token,
                                                        "Accept": "application/json", "User-Agent": "ssc-server"})
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read(1 << 20))


class QuotaHistory:
    """Các bản chụp hạn mức Copilot đã thấy (từ bộ đệm + log CLI), lưu ra file để còn sau khi khởi động lại."""

    def __init__(self, cache_paths, path):
        self.cache_paths = cache_paths
        self.path = path
        self.points = {}  # (ts, used) → bản chụp
        self.mtimes = {}
        self.loaded = False

    def available(self):
        return any(os.path.isfile(p) for p in self.cache_paths)

    def _load(self):
        self.loaded = True
        try:
            with open(self.path, "rb") as f:
                rows = json.loads(f.read(1 << 22)).get("points") or []
        except (OSError, ValueError, AttributeError):
            return
        for row in rows:
            try:
                ts, ent, used, reset = row
                self._add((float(ts), QUOTA, None if ent is None else int(ent), float(used),
                           None if reset is None else float(reset)))
            except (TypeError, ValueError):
                continue

    def _add(self, p):
        key = (int(p[0]), p[3])
        if key in self.points:
            return False
        self.points[key] = p
        return True

    def add_live(self, p):
        """Bản chụp từ API (hỏi đều đặn): số không đổi thì chỉ giữ điểm đầu và điểm cuối của chuỗi bằng nhau
        (điểm cuối dời tới bây giờ) → file lịch sử chỉ lớn lên khi "đã dùng" thật sự đổi."""
        if not self.loaded:
            self._load()
        same = lambda a: a[2:] == p[2:]  # noqa: E731  (limit, used, resetAt)
        pts = sorted(self.points.values(), key=lambda r: r[0])
        if len(pts) >= 2 and same(pts[-1]) and same(pts[-2]) and p[0] > pts[-1][0]:
            del self.points[(int(pts[-1][0]), pts[-1][3])]
        if self._add(p):
            self._save()
            return True
        return False

    def update(self, now, extra=()):
        """Đọc lại bộ đệm nếu đổi, gộp thêm bản chụp từ log CLI (extra); có điểm mới → ghi file."""
        if not self.loaded:
            self._load()
        new = False
        for path in self.cache_paths:
            try:
                st = os.stat(path)
            except OSError:
                continue
            if self.mtimes.get(path) == (st.st_mtime, st.st_size):
                continue
            self.mtimes[path] = (st.st_mtime, st.st_size)
            try:
                with open(path, "rb") as f:
                    text = f.read(1 << 22).decode("utf-8", "replace")
            except OSError:
                continue
            for p in parse_copilot_cache(text):
                new = self._add(p) or new
        for p in extra:
            new = self._add(p) or new
        cutoff = now - KEEP_DAYS * 86400
        for k in [k for k, p in self.points.items() if p[0] < cutoff]:
            del self.points[k]
        if new:
            self._save()
        return new

    def _save(self):
        rows = [[int(p[0]), p[2], p[3], None if p[4] is None else int(p[4])]
                for p in sorted(self.points.values(), key=lambda p: p[0])]
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            tmp = self.path + ".tmp"
            with open(tmp, "w") as f:
                json.dump({"points": rows}, f, separators=(",", ":"))
            os.replace(tmp, self.path)
        except OSError as e:
            log.debug("Không ghi được lịch sử hạn mức Copilot: %s", e)


def quota_deltas(snaps):
    """Bản chụp hạn mức (có giới hạn) → [(từ, đến, premium dùng thêm trong khoảng đó)].
    Cùng kỳ (cùng resetAt): phần tăng so với mức cao nhất đã thấy (số hơi dao động giữa hai nguồn không bị
    tính hai lần). Sang kỳ mới: toàn bộ "đã dùng" của kỳ mới. Bản chụp đầu tiên không có mốc để so → bỏ."""
    out = []
    prev_reset = top = prev_ts = None
    for ts, _, limit, used, reset in sorted((s for s in snaps if s[2]), key=lambda s: s[0]):
        if top is None:
            pass
        elif reset == prev_reset:
            if used > top:
                out.append((prev_ts, ts, round(used - top, 1)))
        elif prev_reset is not None and prev_reset <= ts:  # kỳ trước đã đặt lại: dùng từ lúc đặt lại
            if used > 0:
                out.append((max(prev_ts, prev_reset), ts, used))
        else:
            continue  # bản chụp lạc (kỳ cũ xen giữa) — bỏ
        prev_ts = ts
        if reset != prev_reset:
            prev_reset, top = reset, used
        else:
            top = max(top, used)
    return out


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
    for p in ((limits or {}).get("fiveHour"), (limits or {}).get("week")):
        if p and p.get("expiredAt") and out["lastAt"] and out["lastAt"] > p["expiredAt"]:
            p["pct"] = None  # đã dùng sau giờ đặt lại mà statusline chưa ghi số mới: không phải 0, chưa biết
    h5 = (limits or {}).get("fiveHour") or {}
    out["window"] = claude_window(records, now, h5.get("resetsAt"), h5.get("expiredAt"))
    return out


def claude_window(records, now, reset_at=None, since=None):
    """Phiên 5 giờ hiện tại → {"start", "end", "tokens", "requests"} | None (đang không có phiên).

    reset_at (giờ đặt lại thật, từ statusline) → phiên = [reset_at − 5 giờ, reset_at].
    Không có → ước đoán từ log: phiên bắt đầu ở lần gọi đầu tiên sau khi phiên trước hết hạn. Chỉ gần đúng:
    log chỉ có máy này (không có claude.ai / máy khác), và giờ bắt đầu thật có thể sớm hơn vài phút.
    since (giờ đặt lại thật của phiên trước, đã qua) → phiên mới chỉ có thể bắt đầu từ đó: bỏ lượt trước mốc này."""
    if reset_at and reset_at > now:
        start = reset_at - WINDOW_SEC
        inside = [r for r in records if start <= r[0] <= now]
        return {"start": int(start), "end": int(reset_at), "tokens": sum(r[2] + r[3] + r[4] + r[5] for r in inside),
                "requests": len(inside)}
    start = last = None
    tokens = requests = 0
    floor = max(now - 2 * WINDOW_SEC, since or 0)
    for r in sorted((r for r in records if r[0] >= floor), key=lambda r: r[0]):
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


def copilot_summary(records, now, available=True, points=(), api=None):
    """Bản ghi Copilot (log CLI) + bản chụp hạn mức (points: bộ đệm / lịch sử) → phần "copilot" của aiUsage.

    scope "account": có bản chụp trong kỳ này → premium của cả tài khoản (CLI, IDE, web):
      - lượt Copilot CLI tính đúng ngày của nó (log có giờ chính xác);
      - phần còn lại của mỗi khoảng giữa hai bản chụp (hiệu số − phần CLI trong khoảng) tính vào ngày của bản
        chụp sau (chỉ biết nó xảy ra trong khoảng đó);
      - "đã dùng" (quota.used, tháng này) = bản chụp mới nhất + lượt CLI sau bản chụp đó.
    requests / tokens / models vẫn chỉ từ log Copilot CLI. scope "cli": chỉ có log CLI (như cũ).
    api: trạng thái hỏi GitHub (CopilotApi.status) — "ok" = quota là số thời gian thực."""
    snaps = [r for r in records if r[1] == QUOTA] + list(points)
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
    models = _top(models, "premium")
    quota = copilot_quota(max(snaps, key=lambda r: r[0], default=None), month["premium"], now)
    scope = "cli"
    if quota and quota["limit"] and not quota["estimated"]:
        scope = "account"
        cli = [(r[0], r[2]) for r in records if r[2] > 0]
        for ts, used in [(ts, max(0.0, round(used - sum(p for t, p in cli if a < t <= ts), 1)))
                         for a, ts, used in quota_deltas(snaps)]:
            if not used:
                continue
            for b, start in ((today, today0), (week, week0)):
                if ts >= start:
                    b["premium"] += used
            if ts >= day0:
                days.setdefault(local_day(ts), new())["premium"] += used
            times.append(ts)
        snap_at = max(r[0] for r in snaps if r[2])
        used = round(quota["used"] + sum(p for t, p in cli if t > snap_at), 1)
        quota.update(used=used, pct=round(used / quota["limit"] * 100, 1))
        month["premium"] = used
        for b in [today, week] + list(days.values()):
            b["premium"] = round(b["premium"], 2)
    return {
        "available": available,
        "scope": scope,
        "api": api,
        "lastAt": int(max(times)) if times else None,
        "today": today, "week": week, "month": month,
        "days": _days(days, now, new),
        "models": models,
        "quota": quota,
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


def antigravity_summary(records, now, available):
    today0, week0, month0 = local_day_start(now), local_day_start(now, 6), local_month_start(now)
    new = lambda: {"tokens": 0, "requests": 0}  # noqa: E731
    today, week, month = new(), new(), new()
    models = {}
    for ts, model, tok in records:
        targets = [b for b, start in ((today, today0), (week, week0), (month, month0)) if ts >= start]
        if ts >= month0:
            targets.append(models.setdefault(model, new()))
        for b in targets:
            b["tokens"] += tok
            b["requests"] += 1
    return {
        "available": available,
        "lastAt": int(max(r[0] for r in records)) if records else None,
        "today": today, "week": week, "month": month,
        "models": _top(models, "tokens"),
    }


def _top(models, by):
    items = sorted(models.items(), key=lambda kv: (-kv[1][by], -kv[1]["requests"], kv[0]))[:TOP_MODELS]
    return [dict(v, name=k) for k, v in items]


# ------------------------------------------------------------------ dịch vụ
class AiUsageService:
    def __init__(self, hub, enabled=True, claude=None, copilot=None, antigravity=None, claude_limits=None,
                 claude_settings=None, copilot_cache=None, copilot_history=None, clock=time.time, copilot_api=True):
        self.hub = hub
        self.enabled = enabled
        self.clock = clock
        self.claude_limits = claude_limits_path() if claude_limits is None else claude_limits
        self.claude_settings = claude_settings_path() if claude_settings is None else claude_settings
        self._statusline_checked = False
        self.claude = LogTail(claude_roots() if claude is None else claude,
                              lambda f: f.endswith(".jsonl"), _claude_match, parse_claude)
        self.copilot = LogTail(copilot_roots() if copilot is None else copilot,
                               lambda f: f == "events.jsonl", _copilot_match, parse_copilot)
        self.antigravity = LogTail(antigravity_roots() if antigravity is None else antigravity,
                                   lambda f: f == "transcript.jsonl", _antigravity_match, parse_antigravity)
        self.quota = QuotaHistory(copilot_cache_paths() if copilot_cache is None else copilot_cache,
                                  copilot_history_path() if copilot_history is None else copilot_history)
        self.api = copilot_api if isinstance(copilot_api, CopilotApi) else CopilotApi(enabled=bool(copilot_api))
        self.subs = set()
        self.state = None  # message aiUsage gần nhất
        self._wake = asyncio.Event()
        self._lock = asyncio.Lock()

    # ------------------------------------------------------------ đăng ký
    def subscribe(self, ws, on):
        if on:
            self.subs.add(ws)
            self.api.rush = True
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
        if not self._statusline_checked:
            self._statusline_checked = True
            repair_claude_statusline(self.claude_settings)
        self.claude.scan(now)
        self.copilot.scan(now)
        self.antigravity.scan(now)
        self.quota.update(now, [r for r in self.copilot.records.values() if r[1] == QUOTA])
        self._poll_api(now, True)
        cl_recs = list(self.claude.records.values())
        cl_lim = read_claude_limits(self.claude_limits, now)
        cl = claude_summary(cl_recs, now, bool(cl_recs or cl_lim), cl_lim)
        cl["account"] = claude_account() if cl["available"] else None

        cp_recs = list(self.copilot.records.values())
        cp_pts = list(self.quota.points.values())
        cp = copilot_summary(cp_recs, now, bool(cp_recs or cp_pts or self.api.status == "ok"), cp_pts, self.api.status)
        cp["account"] = copilot_account(self.quota.cache_paths) if cp["available"] else None

        ag_recs = list(self.antigravity.records.values())
        ag = antigravity_summary(ag_recs, now, bool(ag_recs))
        ag["account"] = antigravity_account() if ag["available"] else None

        return {"type": "aiUsage", "claude": cl, "copilot": cp, "antigravity": ag}

    def _poll_api(self, now, active):
        if self.api.due(now, active):
            p = self.api.poll(now)
            if p:
                self.quota.add_live(p)

    def idle_update(self):
        """Không ai xem (chặn — chạy trong luồng riêng): chỉ ghi lại bản chụp hạn mức Copilot."""
        now = self.clock()
        self.quota.update(now)
        self._poll_api(now, False)

    async def refresh(self):
        async with self._lock:
            t0 = time.monotonic()
            msg = await asyncio.get_running_loop().run_in_executor(None, self.build)
            if self.state is None:
                log.info("Mức dùng AI: đọc log xong (%.1f s) — Claude %d, Copilot %d, Antigravity %d lượt trong %d ngày",
                         time.monotonic() - t0, len(self.claude.records), len(self.copilot.records),
                         len(self.antigravity.records), KEEP_DAYS)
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
            else:
                try:  # không ai xem: chỉ ghi lại bản chụp hạn mức Copilot (stat một file nhỏ mỗi phút + API thưa)
                    async with self._lock:
                        await asyncio.get_running_loop().run_in_executor(None, self.idle_update)
                except Exception:
                    log.exception("Đọc hạn mức Copilot lỗi")
            self._wake.clear()
            try:
                await asyncio.wait_for(self._wake.wait(), SCAN_SEC if self.subs else QUOTA_POLL_SEC)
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
