"""Test mức dùng AI (sscpc.core.ai_usage) bằng log giả trong thư mục tạm."""
import asyncio
import json
import os
import shutil
import tempfile
import time
import unittest

import fakes  # noqa: F401  (đặt sys.path)
from fakes import FakeWS

import ssc_server
from sscpc.core import ai_usage as ai
from sscpc.core.hub import Hub
from sscpc.platform.base import Platform

NOW = time.mktime((2026, 12, 3, 12, 0, 0, 0, 0, -1))  # 12:00 giờ máy, thứ Năm 3/12/2026
SECRET = "nội dung bí mật trong hội thoại"


def iso(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ts)) + ".250Z"


def claude_line(ts, mid, model="claude-opus-5-5", inp=10, out=100, cw=1000, cr=5000, req="r1"):
    return json.dumps({"type": "assistant", "timestamp": iso(ts), "requestId": req, "cwd": "/secret/project",
                       "message": {"id": mid, "model": model, "content": [{"type": "text", "text": SECRET}],
                                   "usage": {"input_tokens": inp, "output_tokens": out,
                                             "cache_creation_input_tokens": cw, "cache_read_input_tokens": cr}}})


def copilot_line(ts, uid, cost=1.0, initiator="user", model="Claude Sonnet 5.5", inp=3000, out=200):
    return json.dumps({"type": "session.usage_record", "timestamp": iso(ts), "id": "e-" + uid,
                       "data": {"usage": {"accounting": {"usageId": uid}, "model": "claude-sonnet-5.5",
                                          "modelDisplayName": model, "initiator": initiator, "cost": cost,
                                          "inputTokens": inp, "outputTokens": out}}})


def quota_line(ts, eid, used=3028, ent=4000, remaining=24.3, reset="2027-01-01T00:00:00Z", unlimited=False):
    return json.dumps({"type": "model.model_call_success", "timestamp": iso(ts), "id": eid,
                       "data": {"requestMessages": [{"role": "user", "content": SECRET}], "quotaSnapshots": {
                           "chat": {"isUnlimitedEntitlement": True, "entitlementRequests": -1},
                           "premium_interactions": {"isUnlimitedEntitlement": unlimited, "entitlementRequests": ent,
                                                    "usedRequests": used, "remainingPercentage": remaining,
                                                    "resetDate": reset}}}})


def cache_text(*entries):
    """copilot-user-cache.json giả: entries = (ts, entitlement, remaining, reset, unlimited)."""
    d = {}
    for i, (ts, ent, rem, reset, unl) in enumerate(entries):
        d["v1:%d" % i] = {"schemaVersion": 1, "retrievedAt": iso(ts), "response": {
            "login": "secret-login", "copilot_plan": "business", "quota_reset_date_utc": reset,
            "quota_snapshots": {"chat": {"entitlement": 0, "unlimited": True},
                                "premium_interactions": {"entitlement": ent, "quota_remaining": rem,
                                                         "overage_count": 0, "unlimited": unl}}}}
    return "// Disposable cache for Copilot user responses, safe to delete.\n// x\n" + json.dumps({"copilotUserCache": d})


def run(coro):
    return asyncio.run(coro)


class HelpersTest(unittest.TestCase):
    def test_parse_ts(self):
        self.assertEqual(ai.parse_ts("1970-01-01T00:01:00.500Z"), 60.5)
        self.assertEqual(ai.parse_ts("1970-01-01T00:01:00Z"), 60)
        self.assertIsNone(ai.parse_ts("garbage"))
        self.assertIsNone(ai.parse_ts(None))

    def test_model_names(self):
        for raw, name in [("claude-opus-5-5", "Opus 5.5"), ("claude-sonnet-4-5-20250929", "Sonnet 4.5"),
                          ("claude-3-5-haiku-20241022", "Haiku 3.5"), ("claude-fable-5-2", "Fable 5.2"),
                          ("gpt-x", "Gpt"), ("", "Unknown")]:
            with self.subTest(raw=raw):
                self.assertEqual(ai.claude_model_name(raw), name)

    def test_roots(self):
        home = os.path.join("H")
        self.assertEqual(ai.claude_roots({}, home), [os.path.join("H", ".config", "claude", "projects"),
                                                     os.path.join("H", ".claude", "projects")])
        self.assertEqual(ai.claude_roots({"CLAUDE_CONFIG_DIR": "A, B"}, home),
                         [os.path.join("A", "projects"), os.path.join("B", "projects")])
        self.assertEqual(ai.copilot_roots({}, home), [os.path.join("H", ".copilot", "session-state")])

    def test_utc_month_bounds(self):
        start, end = ai.utc_month_bounds(ai.parse_ts("2026-12-15T10:00:00Z"))
        self.assertEqual((start, end), (ai.parse_ts("2026-12-01T00:00:00Z"), ai.parse_ts("2027-01-01T00:00:00Z")))


class LogTailTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.tail = ai.LogTail([self.dir], lambda f: f.endswith(".jsonl"), ai._claude_match, ai.parse_claude)

    def write(self, name, text, mode="a"):
        path = os.path.join(self.dir, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, mode) as f:
            f.write(text)
        return path

    def test_incremental_partial_lines_and_dedupe(self):
        a = claude_line(NOW - 60, "m1")
        b = claude_line(NOW - 30, "m2")
        # Claude ghi một phản hồi thành nhiều dòng (mỗi khối nội dung) → cùng id + requestId → tính 1 lần
        self.write("p/s1.jsonl", a + "\n" + a + "\n" + '{"type":"user"}\n' + b[:40])
        self.tail.scan(NOW)
        self.assertEqual(len(self.tail.records), 1)
        self.write("p/s1.jsonl", b[40:] + "\n")  # dòng dở dang được viết nốt
        self.tail.scan(NOW)
        self.assertEqual(sorted(r[0] for r in self.tail.records.values()), [NOW - 60 + 0.25, NOW - 30 + 0.25])
        self.write("p/sub/agent.jsonl", claude_line(NOW - 10, "m3", req="r9") + "\n")  # thư mục con (subagent)
        self.tail.scan(NOW)
        self.assertEqual(len(self.tail.records), 3)

    def test_old_files_and_records_are_skipped(self):
        old = self.write("old.jsonl", claude_line(NOW - 50 * 86400, "old") + "\n")
        os.utime(old, (NOW - 50 * 86400, NOW - 50 * 86400))
        self.write("mixed.jsonl", claude_line(NOW - 45 * 86400, "o2") + "\n" + claude_line(NOW, "n1") + "\n")
        self.tail.scan(NOW)
        self.assertEqual([r[0] for r in self.tail.records.values()], [NOW + 0.25])
        self.assertNotIn(old, self.tail.offsets)

    def test_truncated_file_is_reread_and_deleted_file_forgotten(self):
        p = self.write("x.jsonl", claude_line(NOW, "m1") + "\n" + claude_line(NOW, "m2") + "\n")
        self.tail.scan(NOW)
        self.write("x.jsonl", claude_line(NOW, "m3") + "\n", mode="w")
        self.tail.scan(NOW)
        self.assertEqual(len(self.tail.records), 3)
        os.remove(p)
        self.tail.scan(NOW)
        self.assertEqual(self.tail.offsets, {})

    def test_synthetic_and_bad_lines(self):
        self.write("y.jsonl", claude_line(NOW, "s", model="<synthetic>") + "\n" + '{"usage" "assistant" broken\n')
        self.tail.scan(NOW)
        self.assertEqual(self.tail.records, {})


class SummaryTest(unittest.TestCase):
    def test_claude(self):
        h = 3600
        recs = [
            (NOW - 40 * 86400 + 1, "claude-opus-5-5", 1, 1, 1, 1),  # ngoài tháng / 14 ngày
            (NOW - 5 * 86400, "claude-sonnet-5-5", 10, 20, 30, 40),  # trong tuần
            (NOW - 2 * h - 600, "claude-opus-5-5", 1, 2, 3, 4),  # hôm nay 09:50 → phiên ước đoán 09:50–14:50
            (NOW - h, "claude-opus-5-5", 100, 200, 300, 400),
        ]
        s = ai.claude_summary(recs, NOW)
        self.assertEqual(s["today"], {"tokens": 1010, "requests": 2, "input": 101, "output": 202,
                                      "cacheWrite": 303, "cacheRead": 404})
        self.assertEqual(s["week"], {"tokens": 1110, "requests": 3})
        self.assertEqual(s["month"]["requests"], 2 if time.localtime(NOW - 5 * 86400).tm_mon != 12 else 3)
        self.assertEqual(len(s["days"]), ai.DAYS_SHOWN)
        self.assertEqual(s["days"][-1]["date"], "2026-12-03")
        self.assertEqual(s["days"][-1]["tokens"], 1010)
        self.assertEqual(s["models"][0]["name"], "Opus 5.5")
        w = s["window"]
        self.assertEqual(w["start"], int(NOW - 2 * h - 600))
        self.assertEqual(w["end"], int(NOW + 3 * h - 600))
        self.assertEqual((w["tokens"], w["requests"]), (1010, 2))
        self.assertEqual(s["lastAt"], int(NOW - h))

    def test_claude_window_rolls_over_and_expires(self):
        h = 3600
        recs = [(NOW - 7 * h, "m", 1, 0, 0, 0), (NOW - 1.5 * h, "m", 2, 0, 0, 0)]  # phiên đầu hết lúc NOW-2h
        w = ai.claude_window(recs, NOW)
        self.assertEqual((w["start"], w["tokens"]), (int(NOW - 1.5 * h), 2))  # bắt đầu đúng lần gọi đầu tiên
        self.assertIsNone(ai.claude_window([(NOW - 6 * h, "m", 1, 0, 0, 0)], NOW))
        self.assertIsNone(ai.claude_window([], NOW))

    def test_claude_after_reset(self):
        h = 3600
        reset = NOW - h  # phiên 5 giờ thật (statusline) đặt lại 1 giờ trước
        recs = [(NOW - 3 * h, "m", 10, 0, 0, 0), (NOW - 2 * h, "m", 10, 0, 0, 0),  # phiên cũ
                (NOW - 20 * 60, "m", 5, 0, 0, 0)]  # dùng tiếp sau giờ đặt lại
        w = ai.claude_window(recs, NOW, None, reset)  # phiên mới bắt đầu ở lượt đầu tiên sau mốc, không lẫn phiên cũ
        self.assertEqual((w["start"], w["tokens"], w["requests"]), (int(NOW - 20 * 60), 5, 1))
        self.assertIsNone(ai.claude_window(recs[:2], NOW, None, reset))  # chưa dùng lại: không có phiên

        def limits():
            return {"at": int(reset - 60), "fiveHour": {"pct": 0, "resetsAt": None, "expiredAt": int(reset)},
                    "week": {"pct": 40.0, "resetsAt": int(NOW + 86400)}}
        c = ai.claude_summary(recs, NOW, limits=limits())
        self.assertIsNone(c["limits"]["fiveHour"]["pct"])  # đã dùng sau đặt lại: chưa biết, KHÔNG phải 0%
        self.assertEqual(c["limits"]["week"]["pct"], 40.0)
        self.assertEqual(c["window"]["tokens"], 5)
        c = ai.claude_summary(recs[:2], NOW, limits=limits())
        self.assertEqual(c["limits"]["fiveHour"]["pct"], 0)  # chưa dùng lại: đúng là 0%
        self.assertIsNone(c["window"])

    def test_claude_window_uses_real_reset(self):
        # phiên thật 08:50 → 13:50 (statusline), lần gọi đầu tiên trên máy này 08:52
        h = 3600
        reset = NOW + 3 * h  # NOW = 12:00 → 15:00, phiên bắt đầu 10:00
        recs = [(NOW - 2.5 * h, "m", 100, 0, 0, 0), (NOW - 1.9 * h, "m", 1, 0, 0, 0), (NOW - 60, "m", 2, 0, 0, 0)]
        w = ai.claude_window(recs, NOW, reset)
        self.assertEqual(w, {"start": int(reset - 5 * h), "end": int(reset), "tokens": 3, "requests": 2})
        self.assertNotEqual(ai.claude_window(recs, NOW, NOW - 1)["end"], int(NOW - 1))  # giờ đặt lại đã qua → ước đoán
        s = ai.claude_summary(recs, NOW, limits={"at": NOW, "fiveHour": {"pct": 40, "resetsAt": reset}, "week": None})
        self.assertEqual(s["window"]["end"], int(reset))

    def test_copilot(self):
        recs = [
            (NOW - 600, "Claude Opus 5.5", 15.0, 1000),  # lượt người dùng, hệ số 15
            (NOW - 500, "Claude Opus 5.5", 0.0, 2000),  # agent tự gọi tiếp
            (NOW - 1 * 86400, "GPT-5", 1.0, 500),
        ]
        s = ai.copilot_summary(recs, NOW)
        self.assertEqual(s["today"], {"premium": 15.0, "requests": 2, "tokens": 3000})
        self.assertEqual(s["week"]["premium"], 16.0)
        self.assertEqual([m["name"] for m in s["models"]], ["Claude Opus 5.5", "GPT-5"])
        self.assertIsNone(s["quota"])  # chưa có bản chụp hạn mức nào
        self.assertEqual(s["resetAt"], int(ai.parse_ts("2027-01-01T00:00:00Z")))
        self.assertEqual(ai.copilot_summary([], NOW)["lastAt"], None)

    def test_copilot_quota_snapshot(self):
        parse = lambda line: ai.parse_copilot(json.loads(line))[1]  # noqa: E731
        old = parse(quota_line(NOW - 3600, "a", used=3000, remaining=25))
        new = parse(quota_line(NOW - 60, "b"))
        use = (NOW - 600, "GPT-5", 2.0, 100)
        q = ai.copilot_summary([new, old, use], NOW)["quota"]
        self.assertEqual(q, {"limit": 4000, "used": 3028.0, "pct": 75.7, "at": int(NOW - 60), "estimated": False})
        # bản chụp từ tháng trước (đã qua resetDate): giữ hạn mức, "đã dùng" = log CLI tháng này
        stale = parse(quota_line(NOW - 10 * 86400, "c", reset=iso(NOW - 2 * 86400)))
        q = ai.copilot_summary([stale, use], NOW)["quota"]
        self.assertEqual((q["limit"], q["used"], q["pct"], q["estimated"]), (4000, 2.0, 0.1, True))
        q = ai.copilot_summary([parse(quota_line(NOW, "d", unlimited=True, ent=-1))], NOW)["quota"]
        self.assertEqual((q["limit"], q["pct"]), (None, None))
        self.assertIsNone(ai.parse_copilot({"type": "model.model_call_success", "timestamp": iso(NOW), "data": {}}))

    def test_copilot_cache_file(self):
        jan = "2027-01-01T00:00:00.000Z"
        pts = ai.parse_copilot_cache(cache_text((NOW - 60, 4000, 3295.1, jan, False),
                                                (NOW - 50, 0, 0, jan, False),  # tài khoản free: bỏ
                                                (NOW - 40, 0, 0, jan, True)))
        self.assertEqual(pts, [(ai.parse_ts(iso(NOW - 60)), ai.QUOTA, 4000, 704.9, ai.parse_ts(jan)),
                               (ai.parse_ts(iso(NOW - 40)), ai.QUOTA, None, 0.0, ai.parse_ts(jan))])
        self.assertEqual(ai.parse_copilot_cache("// only comment\n{broken"), [])
        self.assertEqual(ai.copilot_cache_paths({}, "H")[0], os.path.join("H", ".cache", "copilot", "copilot-user-cache.json"))

    def test_quota_deltas(self):
        dec, jan = ai.parse_ts("2026-12-01T00:00:00Z"), ai.parse_ts("2027-01-01T00:00:00Z")
        Q = ai.QUOTA
        snaps = [(NOW - 9 * 86400, Q, 4000, 3000.0, dec),  # mốc đầu: không có hiệu số
                 (NOW - 8 * 86400, Q, 4000, 3100.0, dec),  # +100
                 (NOW - 8 * 86400 + 60, Q, 4000, 3099.6, dec),  # dao động giữa hai nguồn: bỏ
                 (NOW - 8 * 86400 + 120, Q, 4000, 3100.2, dec),  # chỉ +0.2
                 (NOW - 3 * 3600, Q, 4000, 0.0, jan),  # sang kỳ mới, chưa dùng
                 (NOW - 60, Q, 4000, 704.9, jan),  # +704.9
                 (NOW - 30, Q, None, 0.0, jan)]  # không giới hạn: bỏ
        self.assertEqual(ai.quota_deltas(snaps), [(NOW - 9 * 86400, NOW - 8 * 86400, 100.0),
                                                  (NOW - 8 * 86400 + 60, NOW - 8 * 86400 + 120, 0.2),
                                                  (NOW - 3 * 3600, NOW - 60, 704.9)])
        cli = [(NOW - 600, "GPT-5", 2.0, 100),  # nằm trong khoảng của hiệu số 704.9 → không tính hai lần
               (NOW - 86400 - 7200, "GPT-5", 15.0, 100),  # CLI tháng trước, không có bản chụp bao quanh
               (NOW - 10, "GPT-5", 1.0, 100)]  # sau bản chụp mới nhất → cộng thêm vào "đã dùng"
        s = ai.copilot_summary(cli, NOW, points=snaps[:-1])
        self.assertEqual(s["scope"], "account")
        self.assertEqual((s["today"]["premium"], s["month"]["premium"]), (705.9, 705.9))
        self.assertEqual(s["week"]["premium"], 720.9)
        self.assertEqual((s["quota"]["used"], s["quota"]["pct"]), (705.9, 17.6))
        self.assertEqual(s["days"][-1]["premium"], 705.9)
        self.assertEqual(s["days"][-2]["premium"], 15.0)
        self.assertEqual(s["days"][-9]["premium"], 100.2)
        self.assertEqual(s["today"]["requests"], 2)  # requests / tokens vẫn từ log CLI
        self.assertEqual(s["lastAt"], int(NOW - 10))
        # chỉ có bản chụp kỳ trước → như cũ: số theo log CLI
        s = ai.copilot_summary([(NOW - 600, "GPT-5", 2.0, 100)], NOW, points=snaps[:4])
        self.assertEqual((s["scope"], s["today"]["premium"], s["quota"]["estimated"]), ("cli", 2.0, True))

    def test_quota_history_persists(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        cache, hist = os.path.join(d, "cache.json"), os.path.join(d, "ssc", "hist.json")
        jan = "2027-01-01T00:00:00.000Z"
        with open(cache, "w") as f:
            f.write(cache_text((NOW - 600, 4000, 4000, jan, False)))
        h = ai.QuotaHistory([cache], hist)
        self.assertTrue(h.update(NOW))
        self.assertFalse(h.update(NOW))  # file không đổi: không đọc lại
        with open(cache, "w") as f:
            f.write(cache_text((NOW - 60, 4000, 3900, jan, False)))
        self.assertTrue(h.update(NOW))
        h2 = ai.QuotaHistory([os.path.join(d, "none.json")], hist)  # khởi động lại: lịch sử còn
        h2.update(NOW)
        self.assertEqual(sorted(p[3] for p in h2.points.values()), [0.0, 100.0])
        with open(hist) as f:
            self.assertNotIn("secret-login", f.read())

    def test_copilot_api(self):
        jan = "2027-01-01T00:00:00.000Z"

        def resp(ent, rem, plan="business"):
            return {"login": "secret-login", "copilot_plan": plan, "quota_reset_date_utc": jan,
                    "quota_snapshots": {"premium_interactions": {"entitlement": ent, "quota_remaining": rem,
                                                                 "overage_count": 0, "unlimited": False}}}
        tokens = {"free-acc": "gho_free", "work-acc": "gho_work"}
        answers = {"gho_free": resp(0, 0, "individual"), "gho_work": resp(4000, 2800.5)}
        calls = []

        def run(args):
            calls.append(args)
            if args[:2] == ["auth", "status"]:
                return ("github.com\n  \u2713 Logged in to github.com account free-acc (keyring)\n"
                        "  \u2713 Logged in to github.com account work-acc (keyring)\n")
            return tokens[args[args.index("--user") + 1]] + "\n"
        api = ai.CopilotApi(gh="gh", run=run, fetch=lambda t: answers[t])
        self.assertTrue(api.due(NOW, False))
        self.assertEqual(api.poll(NOW), (NOW, ai.QUOTA, 4000, 1199.5, ai.parse_ts(jan)))  # tài khoản có hạn mức
        self.assertEqual(api.status, "ok")
        self.assertFalse(api.due(NOW + 60, True))
        self.assertTrue(api.due(NOW + ai.API_SEC, True))
        self.assertFalse(api.due(NOW + ai.API_SEC, False))  # không ai xem: thưa hơn
        api.rush = True  # vừa mở trang
        self.assertTrue(api.due(NOW + ai.API_MIN_GAP, False))
        api.poll(NOW + 100)
        self.assertEqual(sum(c[:2] == ["auth", "status"] for c in calls), 1)  # danh sách tài khoản: đọc lại mỗi giờ
        # chỉ có tài khoản free / mạng lỗi / không có gh
        answers["gho_work"] = resp(0, 0)
        self.assertIsNone(api.poll(NOW + 200))
        self.assertEqual(api.status, "no-account")

        def boom(t):
            raise OSError("offline")
        api.fetch = boom
        self.assertIsNone(api.poll(NOW + 300))
        self.assertEqual(api.status, "error")
        off = ai.CopilotApi(enabled=False)
        self.assertFalse(off.due(NOW, True))
        nogh = ai.CopilotApi(run=run)
        nogh.gh = None
        orig = ai.shutil.which
        ai.shutil.which = lambda name: None
        try:
            self.assertIsNone(nogh.poll(NOW))
        finally:
            ai.shutil.which = orig
        self.assertEqual(nogh.status, "no-gh")

    def test_quota_history_live(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        hist = os.path.join(d, "hist.json")
        jan = ai.parse_ts("2027-01-01T00:00:00Z")
        h = ai.QuotaHistory([], hist)
        for i, used in enumerate([100.0, 100.0, 100.0, 100.0, 130.0, 130.0]):
            h.add_live((NOW + i * 120, ai.QUOTA, 4000, used, jan))
        # chuỗi số bằng nhau: chỉ giữ điểm đầu + điểm cuối (đã dời tới lần hỏi mới nhất)
        self.assertEqual(sorted((p[0] - NOW, p[3]) for p in h.points.values()),
                         [(0, 100.0), (360, 100.0), (480, 130.0), (600, 130.0)])
        s = ai.copilot_summary([], NOW + 600, points=list(h.points.values()), api="ok")
        self.assertEqual((s["api"], s["scope"], s["quota"]["used"], s["quota"]["at"]), ("ok", "account", 130.0, int(NOW + 600)))
        with open(hist) as f:
            self.assertEqual(len(json.load(f)["points"]), 4)

    def test_claude_limits_file(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        path = os.path.join(d, "claude-limits.json")
        self.assertIsNone(ai.read_claude_limits(path, NOW))  # statusline chưa cài
        with open(path, "w") as f:
            json.dump({"at": NOW - 30, "five_hour": {"used_percentage": 32.44, "resets_at": NOW + 3600},
                       "seven_day": {"used_percentage": 18, "resets_at": NOW - 1}}, f)
        self.assertEqual(ai.read_claude_limits(path, NOW), {
            "at": int(NOW - 30), "fiveHour": {"pct": 32.4, "resetsAt": int(NOW + 3600)},
            "week": {"pct": 0, "resetsAt": None, "expiredAt": int(NOW - 1)}})  # kỳ tuần đã qua giờ đặt lại → về 0
        with open(path, "w") as f:
            f.write("{broken")
        self.assertIsNone(ai.read_claude_limits(path, NOW))
        self.assertEqual(ai.claude_limits_path({"XDG_CACHE_HOME": "C"}, "H"), os.path.join("C", "ssc", "claude-limits.json"))
        self.assertEqual(ai.claude_limits_path({}, "H"), os.path.join("H", ".cache", "ssc", "claude-limits.json"))


class ServiceTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        cl = os.path.join(self.dir, "claude", "projects", "-home-p")
        cp = os.path.join(self.dir, "copilot", "session-state", "s1")
        os.makedirs(cl)
        os.makedirs(cp)
        with open(os.path.join(cl, "a.jsonl"), "w") as f:
            f.write(claude_line(NOW - 60, "m1") + "\n")
        with open(os.path.join(cp, "events.jsonl"), "w", encoding="utf-8") as f:
            f.write(copilot_line(NOW - 60, "u1", cost=3) + "\n" + copilot_line(NOW - 50, "u2", initiator="agent") + "\n")
            f.write('{"type":"user.message","data":{"content":"%s"}}\n' % SECRET)
            f.write(quota_line(NOW - 30, "q1") + "\n")

    def make(self, argv=()):
        hub = Hub(ssc_server.parse_args(list(argv)), Platform())
        hub.ai.claude.roots = [os.path.join(self.dir, "claude", "projects")]
        hub.ai.copilot.roots = [os.path.join(self.dir, "copilot", "session-state")]
        hub.ai.claude_limits = os.path.join(self.dir, "claude-limits.json")
        hub.ai.claude_settings = os.path.join(self.dir, "claude", "settings.json")
        hub.ai.quota = ai.QuotaHistory([os.path.join(self.dir, "copilot-user-cache.json")],
                                       os.path.join(self.dir, "copilot-quota.json"))
        hub.ai.clock = lambda: NOW
        hub.ai.api = ai.CopilotApi(enabled=False)  # test không gọi gh / mạng
        return hub

    def test_build_has_numbers_only(self):
        with open(os.path.join(self.dir, "claude-limits.json"), "w") as f:
            json.dump({"at": NOW, "five_hour": {"used_percentage": 40, "resets_at": NOW + 60}}, f)
        msg = self.make().ai.build()
        self.assertEqual(msg["type"], "aiUsage")
        self.assertEqual(msg["claude"]["today"]["tokens"], 6110)
        self.assertEqual(msg["copilot"]["today"]["premium"], 3.0)
        self.assertEqual(msg["copilot"]["quota"]["limit"], 4000)
        self.assertEqual(msg["claude"]["limits"]["fiveHour"]["pct"], 40)
        self.assertIsNone(msg["claude"]["limits"]["week"])
        text = json.dumps(msg, ensure_ascii=False)
        for leak in (SECRET, "/secret/project", "-home-p", self.dir):
            self.assertNotIn(leak, text)

    def test_missing_logs(self):
        hub = self.make()
        hub.ai.claude.roots = [os.path.join(self.dir, "nope")]
        msg = hub.ai.build()
        self.assertFalse(msg["claude"]["available"])
        self.assertEqual(msg["claude"]["today"]["tokens"], 0)
        self.assertTrue(msg["copilot"]["available"])

    def test_subscribe_sends_to_subscriber_only(self):
        hub = self.make()

        async def go():
            ws, other = FakeWS(), FakeWS()
            hub.clients.update({ws, other})
            await hub.run_command(ws, {"type": "cmd", "id": "1", "action": "ai.subscribe", "value": True})
            task = asyncio.ensure_future(hub.ai.watch())
            for _ in range(200):
                await asyncio.sleep(0.01)
                if any('"aiUsage"' in t for t in ws.sent):
                    break
            task.cancel()
            return ws, other
        ws, other = run(go())
        self.assertEqual(json.loads(ws.sent[0]), {"type": "ack", "id": "1", "ok": True, "error": None})
        self.assertTrue(any(json.loads(t)["type"] == "aiUsage" for t in ws.sent[1:]))
        self.assertEqual(other.sent, [])

    def test_disabled(self):
        hub = self.make(["--no-ai-usage"])
        ws = FakeWS()
        run(hub.run_command(ws, {"type": "cmd", "id": "1", "action": "ai.subscribe", "value": True}))
        self.assertEqual(json.loads(ws.sent[-1])["error"], "unsupported")

    def test_repair_broken_claude_statusline(self):
        settings = os.path.join(self.dir, "claude", "settings.json")
        script = os.path.join(self.dir, "tools", "claude-statusline.py")
        os.makedirs(os.path.dirname(script), exist_ok=True)
        with open(script, "w") as f:
            f.write("# stub\n")
        with open(settings, "w") as f:
            json.dump({"model": "opus", "statusLine": {
                "type": "command",
                "command": '"/nonexistent/python3" "/moved/repo/tools/claude-statusline.py"',
            }}, f)
        self.assertTrue(ai.repair_claude_statusline(settings, script))
        with open(settings) as f:
            s = json.load(f)
        self.assertEqual(s["model"], "opus")
        self.assertIn(os.path.abspath(script), s["statusLine"]["command"])
        # đường dẫn đã hợp lệ → lần sau không sửa lại
        self.assertFalse(ai.repair_claude_statusline(settings, script))

    def test_repair_skips_foreign_and_unset_statusline(self):
        settings = os.path.join(self.dir, "claude", "settings.json")
        script = os.path.join(self.dir, "tools", "claude-statusline.py")
        os.makedirs(os.path.dirname(script), exist_ok=True)
        with open(script, "w") as f:
            f.write("# stub\n")
        for payload in (
            {"model": "opus"},
            {"statusLine": {"type": "command", "command": "my-line.sh"}},
            {"statusLine": {"type": "command", "command": "my-wrap.sh | python3 /old/claude-statusline.py"}},
        ):
            with open(settings, "w") as f:
                json.dump(payload, f)
            self.assertFalse(ai.repair_claude_statusline(settings, script))
            with open(settings) as f:
                self.assertEqual(json.load(f), payload)


if __name__ == "__main__":
    unittest.main()
