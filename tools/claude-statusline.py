#!/usr/bin/env python3
"""claude-statusline.py — statusline cho Claude Code, đồng thời lưu % hạn mức cho trang AI.

Claude Code không ghi % hạn mức (phiên 5 giờ / tuần) vào log và không có lệnh CLI in ra con số này.
Nó chỉ đưa cho lệnh statusline qua stdin, mỗi lần dòng trạng thái được vẽ lại:
    "rate_limits": {"five_hour": {"used_percentage": 32, "resets_at": 1796277600},
                    "seven_day": {"used_percentage": 18, "resets_at": 1796690000}}
(chỉ có với gói Claude.ai Pro/Max, sau phản hồi API đầu tiên của phiên).

Script này:
  1. chép ĐÚNG mấy con số đó (không nội dung, không đường dẫn) vào ~/.cache/ssc/claude-limits.json
     ($XDG_CACHE_HOME nếu có) — server ssc_server.py đọc file này cho thanh "5 hours" / "Week";
  2. in một dòng trạng thái ngắn: "Opus 5.5 · 5h 32% · week 18%".
Không gọi mạng, không đọc token đăng nhập.

Cài (ghi "statusLine" vào ~/.claude/settings.json; từ chối nếu đã có statusline khác):
    python3 tools/claude-statusline.py --install
Gỡ: python3 tools/claude-statusline.py --uninstall
"""
import json
import os
import sys
import time

KEYS = ("five_hour", "seven_day")


def limits_path(env=None):
    env = os.environ if env is None else env
    base = env.get("XDG_CACHE_HOME") or os.path.join(os.path.expanduser("~"), ".cache")
    return os.path.join(base, "ssc", "claude-limits.json")


def extract(data):
    """stdin của statusline → {"five_hour": {...}, "seven_day": {...}} chỉ gồm số | None."""
    rl = data.get("rate_limits") if isinstance(data, dict) else None
    if not isinstance(rl, dict):
        return None
    out = {}
    for k in KEYS:
        p = rl.get(k)
        if isinstance(p, dict) and isinstance(p.get("used_percentage"), (int, float)) \
                and isinstance(p.get("resets_at"), (int, float)):
            out[k] = {"used_percentage": p["used_percentage"], "resets_at": p["resets_at"]}
    return out or None


def save(limits, path, now=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(dict(limits, at=int(now or time.time())), f)
    os.replace(tmp, path)  # nguyên tử: server không bao giờ đọc phải file dở


def line(data, limits):
    model = ((data.get("model") or {}).get("display_name") if isinstance(data, dict) else None) or "Claude"
    parts = [model]
    for k, label in (("five_hour", "5h"), ("seven_day", "week")):
        if limits and k in limits:
            parts.append("%s %d%%" % (label, round(limits[k]["used_percentage"])))
    return " · ".join(parts)


# ------------------------------------------------------------------ cài / gỡ
def settings_path(env=None):
    env = os.environ if env is None else env
    base = (env.get("CLAUDE_CONFIG_DIR") or "").split(",")[0].strip() or os.path.join(os.path.expanduser("~"), ".claude")
    return os.path.join(base, "settings.json")


def command():
    return '"%s" "%s"' % (sys.executable, os.path.abspath(__file__))


def install(path, uninstall=False):
    try:
        with open(path) as f:
            s = json.load(f)
    except FileNotFoundError:
        s = {}
    cur = s.get("statusLine")
    mine = isinstance(cur, dict) and os.path.basename(__file__) in str(cur.get("command", ""))
    if uninstall:
        if not mine:
            print("Không có statusline của script này trong %s — không đổi gì." % path)
            return 0
        del s["statusLine"]
    else:
        if cur and not mine:
            print("%s đã có statusLine khác:\n  %s\nKhông ghi đè. Gỡ nó trước, hoặc tự gọi script này từ statusline "
                  "của bạn (đưa cùng stdin vào)." % (path, json.dumps(cur)), file=sys.stderr)
            return 1
        s["statusLine"] = {"type": "command", "command": command()}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f, indent=2)
        f.write("\n")
    os.replace(tmp, path)
    print(("Đã gỡ statusline khỏi %s" if uninstall else "Đã cài statusline vào %s — mở lại Claude Code; %% hạn mức "
           "có sau phản hồi đầu tiên.") % path)
    return 0


def main(argv):
    if "--install" in argv or "--uninstall" in argv:
        return install(settings_path(), uninstall="--uninstall" in argv)
    try:
        data = json.loads(sys.stdin.read() or "{}")
    except ValueError:
        data = {}
    limits = extract(data)
    if limits:
        try:
            save(limits, limits_path())
        except OSError:
            pass  # statusline không bao giờ được làm hỏng Claude Code
    print(line(data, limits))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
