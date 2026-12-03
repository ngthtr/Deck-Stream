"""Test tools/claude-statusline.py: chỉ chép % hạn mức, cài / gỡ statusline an toàn."""
import contextlib
import importlib.util
import io
import json
import os
import shutil
import tempfile
import unittest

import fakes  # noqa: F401

from sscpc.core import ai_usage as ai

_PATH = os.path.join(os.path.dirname(__file__), "..", "..", "tools", "claude-statusline.py")
_spec = importlib.util.spec_from_file_location("claude_statusline", _PATH)
sl = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sl)

NOW = 1796266860
STDIN = {"session_id": "s", "cwd": "/secret/project", "transcript_path": "/secret/t.jsonl",
         "model": {"id": "claude-opus-5-5", "display_name": "Opus 5.5"},
         "rate_limits": {"five_hour": {"used_percentage": 32.4, "resets_at": NOW + 3600},
                         "seven_day": {"used_percentage": 18, "resets_at": NOW + 86400}}}


class StatuslineTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)

    def test_extract_numbers_only(self):
        lim = sl.extract(STDIN)
        self.assertEqual(lim, {"five_hour": {"used_percentage": 32.4, "resets_at": NOW + 3600},
                               "seven_day": {"used_percentage": 18, "resets_at": NOW + 86400}})
        self.assertIsNone(sl.extract({"model": {}}))  # không phải gói Claude.ai / chưa có phản hồi
        self.assertIsNone(sl.extract({"rate_limits": {"five_hour": {"used_percentage": "x"}}}))
        self.assertEqual(sl.line(STDIN, lim), "Opus 5.5 · 5h 32% · week 18%")
        self.assertEqual(sl.line({}, None), "Claude")

    def test_save_then_server_reads(self):
        path = os.path.join(self.dir, "ssc", "claude-limits.json")
        sl.save(sl.extract(STDIN), path, now=NOW)
        text = open(path).read()
        self.assertNotIn("secret", text)
        self.assertEqual(ai.read_claude_limits(path, NOW)["fiveHour"], {"pct": 32.4, "resetsAt": NOW + 3600})
        self.assertEqual(sl.limits_path({"XDG_CACHE_HOME": "C"}), ai.claude_limits_path({"XDG_CACHE_HOME": "C"}))

    def test_install_uninstall(self):
        path = os.path.join(self.dir, "settings.json")
        with open(path, "w") as f:
            json.dump({"model": "opus"}, f)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(sl.install(path), 0)
            s = json.load(open(path))
            self.assertEqual(s["model"], "opus")
            self.assertIn("claude-statusline.py", s["statusLine"]["command"])
            self.assertEqual(sl.install(path, uninstall=True), 0)
        self.assertEqual(json.load(open(path)), {"model": "opus"})

    def test_install_keeps_foreign_statusline(self):
        path = os.path.join(self.dir, "settings.json")
        other = {"statusLine": {"type": "command", "command": "my-line.sh"}}
        with open(path, "w") as f:
            json.dump(other, f)
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(sl.install(path), 1)
        with contextlib.redirect_stdout(io.StringIO()):
            sl.install(path, uninstall=True)
        self.assertEqual(json.load(open(path)), other)


if __name__ == "__main__":
    unittest.main()
