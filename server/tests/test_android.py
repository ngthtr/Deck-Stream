"""Test thiết bị Android (sscpc.core.android) — adb giả, không đụng thiết bị thật."""
import asyncio
import json
import logging
import os
import shutil
import sys
import tempfile
import unittest

from fakes import FakeHub, FakePlatform, FakeWS

import ssc_server
from sscpc.core import android as A
from sscpc.core.android import (AndroidService, origin_allowed, parse_devices, parse_fastboot, parse_info,
                                parse_wifi, run_process, transport_of)
from sscpc.core.hub import Hub

DEVICES = """List of devices attached
RDA001     device usb:1-2 product:scan_a model:Scanner_A device:a transport_id:1
RDB002     unauthorized usb:1-3 transport_id:2
10.0.0.9:5555 device product:tab model:Tablet_T10 device:t transport_id:3
XYZ        no permissions (missing udev rules?); see [http://developer.android.com/tools/device.html] usb:1-4
"""

INFO_A = """@model
Scanner A
@rel
13
@sdk
33
@build
A13.2 userdebug
@bat
  AC powered: false
  USB powered: true
  status: 2
  level: 82
@stay
7
@wifi
Wifi is enabled
Wifi scanning is always available
==== Primary ClientModeManager instance ====
Wifi is connected to "Lab-Net"
WifiInfo: SSID: "Lab-Net", BSSID: 00:11:22:33:44:55
@ip
    inet 10.0.0.7/24 brd 10.0.0.255 scope global wlan0
@wake
  mWakefulness=Asleep
@uid
0
"""

INFO_OLD = """@model
Tablet T10
@rel
10
@sdk
29
@build
T10 user
@bat
  level: 40
  status: 3
@stay
0
@wifi
Wi-Fi is disabled
@ip
@wake
  mWakefulness=Awake
@uid
2000
"""


class FakeAdb:
    """Bảng lệnh adb → (mã thoát, đầu ra). Ghi lại mọi argv (không có đường dẫn adb)."""

    def __init__(self):
        self.calls = []
        self.devices = DEVICES
        self.info = {"RDA001": INFO_A, "10.0.0.9:5555": INFO_OLD}
        self.reverse = {"10.0.0.9:5555": "host-9 tcp:8765 tcp:8765\n"}
        self.handlers = []  # (prefix argv, fn(argv) → (rc, out))

    async def __call__(self, argv, timeout=10.0, binary=False, limit=0):
        argv = argv[1:]  # bỏ đường dẫn adb / fastboot
        self.calls.append(argv)
        for prefix, fn in self.handlers:
            if argv[:len(prefix)] == prefix:
                return fn(argv)
        if argv == ["devices", "-l"]:
            return 0, self.devices
        if argv == ["devices"]:
            return 0, "FB123\tfastboot\n"
        if argv[0] == "-s" and argv[2:3] == ["shell"] and argv[3] == A.INFO_SH:
            return 0, self.info.get(argv[1], "")
        if argv[0] == "-s" and argv[2:] == ["reverse", "--list"]:
            return 0, self.reverse.get(argv[1], "")
        if argv[0] == "-s" and argv[2:3] == ["shell"]:
            return 0, "ran: %s on %s" % (argv[3], argv[1])
        if argv[0] == "-s" and argv[2] == "reboot":
            return 0, ""
        return 1, "unexpected: %r" % argv

    def ran(self, word):
        return [c for c in self.calls if word in " ".join(c)]


def run(coro):
    return asyncio.run(coro)


class ParseTest(unittest.TestCase):
    def test_devices(self):
        d = parse_devices(DEVICES)
        self.assertEqual([(x["serial"], x["state"], x["model"]) for x in d],
                         [("RDA001", "device", "Scanner A"), ("RDB002", "unauthorized", None),
                          ("10.0.0.9:5555", "device", "Tablet T10"), ("XYZ", "no-permissions", None)])
        self.assertEqual(parse_devices("* daemon started successfully\nList of devices attached\n\n"), [])
        self.assertEqual(parse_fastboot("FB123\tfastboot\nFB9 fastbootd\n"),
                         [{"serial": "FB123", "state": "fastboot", "model": None},
                          {"serial": "FB9", "state": "fastboot", "model": None}])

    def test_transport(self):
        self.assertEqual(transport_of("10.0.0.9:5555"), "wifi")
        self.assertEqual(transport_of("adb-RDA001-xyz._adb-tls-connect._tcp"), "wifi")
        self.assertEqual(transport_of("emulator-5554"), "emulator")
        self.assertEqual(transport_of("RDA001"), "usb")

    def test_info(self):
        a = parse_info(INFO_A)
        self.assertEqual(a, {"model": "Scanner A", "android": "13", "sdk": 33, "build": "A13.2 userdebug",
                             "battery": 82, "charging": True, "stayAwake": True,
                             "wifi": {"on": True, "ssid": "Lab-Net"}, "ip": "10.0.0.7", "screenOn": False,
                             "root": True})
        b = parse_info(INFO_OLD)
        self.assertEqual((b["charging"], b["stayAwake"], b["wifi"], b["ip"], b["screenOn"], b["root"]),
                         (False, False, {"on": False, "ssid": None}, None, True, False))
        self.assertEqual(parse_info("")["battery"], None)

    def test_wifi_variants(self):
        self.assertEqual(parse_wifi('mWifiInfo SSID: "Old Net", BSSID: 1, MAC: 2'), {"on": True, "ssid": "Old Net"})
        self.assertEqual(parse_wifi("mWifiInfo SSID: <unknown ssid>, BSSID: x"), {"on": None, "ssid": None})
        self.assertEqual(parse_wifi("Wifi is enabled\nWifi is not connected"), {"on": True, "ssid": None})
        self.assertIsNone(parse_wifi(""))

    def test_origin(self):
        ok = [(None, "127.0.0.1:8765"), ("http://127.0.0.1:8080", "127.0.0.1:8765"),
              ("http://localhost:8080", "x"), ("http://192.168.1.5:8080", "192.168.1.5:8765")]
        bad = [("https://evil.example", "127.0.0.1:8765"),
               ("http://evil.example:8080", "evil.example:8765"),  # DNS rebinding: tên miền trỏ về 127.0.0.1
               ("http://192.168.1.9:8080", "192.168.1.5:8765"), ("null", "127.0.0.1:8765"),
               ("http://127.0.0.1.evil.example", "127.0.0.1:8765")]
        for o, h in ok:
            self.assertTrue(origin_allowed(o, h), (o, h))
        for o, h in bad:
            self.assertFalse(origin_allowed(o, h), (o, h))
        self.assertTrue(origin_allowed("http://pc.lan:8080", "pc.lan:8765", ("http://pc.lan:8080",)))


class ServiceTest(unittest.TestCase):
    def make(self, **kw):
        self.hub = FakeHub()
        self.adb = FakeAdb()
        self.shots = tempfile.mkdtemp(prefix="ssc-shots-")
        svc = AndroidService(self.hub, port=8765, runner=self.adb, adb="adb", fastboot="fastboot",
                             shot_dir=self.shots, **kw)
        self.ws = FakeWS()
        svc.subs.add(self.ws)
        return svc

    def published(self):
        return [json.loads(t) for t in self.ws.sent]

    def test_refresh_lists_reads_info_and_marks_self(self):
        svc = self.make()
        run(svc.refresh())
        run(svc.refresh())  # không đổi → không gửi lại, không đọc lại thông tin (chưa tới INFO_SEC)
        msgs = self.published()
        self.assertEqual(len(msgs), 1)
        devs = {d["serial"]: d for d in msgs[0]["devices"]}
        self.assertEqual(list(devs), ["RDA001", "RDB002", "XYZ", "FB123", "10.0.0.9:5555"])  # self xuống cuối
        self.assertEqual(devs["RDA001"]["battery"], 82)
        self.assertEqual(devs["RDB002"]["state"], "unauthorized")
        self.assertIsNone(devs["RDB002"]["battery"])
        self.assertEqual(devs["FB123"]["state"], "fastboot")
        self.assertTrue(devs["10.0.0.9:5555"]["self"])
        self.assertFalse(devs["RDA001"]["self"])
        self.assertEqual(len(self.adb.ran(A.INFO_SH)), 2)  # chỉ máy "device"

    def test_no_adb(self):
        svc = AndroidService(FakeHub(), adb="", fastboot="")
        svc.adb = None
        ws = FakeWS()
        svc.subs.add(ws)
        run(svc.refresh())
        self.assertEqual(json.loads(ws.sent[0])["error"], "no-adb")
        self.assertEqual(svc.start("j", {"op": "reboot", "serials": ["X"]}), "no-adb")

    def test_validation(self):
        svc = self.make()
        cases = [({"op": "nope", "serials": ["A"]}, "unknown-op"), ({"op": "reboot", "serials": []}, "no-devices"),
                 ({"op": "reboot", "serials": ["a b"]}, "bad-serial"), ({"op": "shell", "serials": ["A"]}, "bad-command"),
                 ({"op": "wifi", "serials": ["A"], "arg": {"ssid": "x", "password": "short"}}, "bad-password"),
                 ({"op": "wifi", "serials": ["A"], "arg": {"ssid": " "}}, "bad-ssid"),
                 ({"op": "openUrl", "serials": ["A"], "arg": "not a url"}, "bad-url"),
                 ({"op": "connect", "serials": ["1.2.3.4:5555; rm"]}, "bad-address"), ("x", "bad-value")]
        for value, err in cases:
            self.assertEqual(svc.start("j", value), err, value)
        self.assertEqual(svc.jobs, {})

    def run_job(self, svc, value, jid="job1"):
        async def go():
            await svc.refresh()
            self.assertIsNone(svc.start(jid, value))
            for _ in range(200):
                await asyncio.sleep(0.01)
                if svc.jobs[jid]["done"]:
                    break
            await asyncio.sleep(0)
        run(go())
        return svc.jobs[jid]

    def test_shell_job_runs_in_parallel_and_reports_each_device(self):
        svc = self.make()
        job = self.run_job(svc, {"op": "shell", "serials": ["RDA001", "RDB002", "GONE"], "arg": "getprop x"})
        res = {r["serial"]: r for r in job["results"]}
        self.assertEqual(res["RDA001"]["state"], "ok")
        self.assertEqual(res["RDA001"]["output"], "ran: getprop x on RDA001")
        self.assertEqual(res["RDB002"]["state"], "error")
        self.assertIn("not authorized", res["RDB002"]["error"])
        self.assertEqual(res["GONE"]["error"], "not connected")
        self.assertEqual(res["RDA001"]["name"], "Scanner A")
        final = self.hub.sent[-1]
        self.assertTrue(final["done"])
        self.assertEqual(final["type"], "androidJob")
        self.assertGreaterEqual(len(self.hub.sent), 2)  # bắt đầu + từng máy + xong
        self.assertFalse(self.hub.sent[0]["done"])

    def test_shell_failure_keeps_output(self):
        svc = self.make()
        self.adb.handlers.append((["-s", "RDA001", "shell", "bad"], lambda a: (127, "sh: bad: not found\n")))
        job = self.run_job(svc, {"op": "shell", "serials": ["RDA001"], "arg": "bad"})
        r = job["results"][0]
        self.assertEqual((r["state"], r["error"], r["output"]), ("error", "sh: bad: not found", "sh: bad: not found"))

    def test_wifi_needs_android_11_and_hides_password(self):
        svc = self.make()
        status = {"n": 0}

        def wifi_status(argv):
            status["n"] += 1
            return 0, 'Wifi is enabled\nWifi is connected to "Lab Net"\n    inet 10.0.0.50/24 brd x\n'
        self.adb.handlers.append((["-s", "RDA001", "shell", "cmd wifi status 2>/dev/null | head -12; ip -f inet addr show wlan0 2>/dev/null | grep inet"], wifi_status))
        A.WIFI_WAIT, old = 5.0, A.WIFI_WAIT
        try:
            job = self.run_job(svc, {"op": "wifi", "serials": ["RDA001", "10.0.0.9:5555"],
                                     "arg": {"ssid": "Lab Net", "password": "p@ss'w0rd!!", "security": "wpa2"}})
        finally:
            A.WIFI_WAIT = old
        res = {r["serial"]: r for r in job["results"]}
        self.assertEqual(res["RDA001"]["state"], "ok", res["RDA001"])
        self.assertEqual(res["RDA001"]["output"], "Connected to Lab Net (10.0.0.50)")
        self.assertIn("needs Android 11+", res["10.0.0.9:5555"]["error"])
        cmd = [c for c in self.adb.calls if "connect-network" in " ".join(c)][0][3]
        self.assertIn("cmd wifi connect-network 'Lab Net' wpa2 'p@ss'\"'\"'w0rd!!'", cmd)  # trích dẫn an toàn
        self.assertEqual(job["arg"], {"ssid": "Lab Net", "security": "wpa2"})
        self.assertNotIn("p@ss", json.dumps(self.hub.sent))

    def test_reboot_keeps_device_listed_until_it_is_back(self):
        svc = self.make()
        job = self.run_job(svc, {"op": "reboot", "serials": ["RDA001"]})
        self.assertEqual(job["results"][0]["state"], "ok")
        self.assertIn(["-s", "RDA001", "reboot"], self.adb.calls)
        normal = self.adb.devices
        self.adb.devices = "\n".join(line for line in normal.splitlines() if not line.startswith("RDA001"))
        run(svc.refresh())
        state = lambda: {d["serial"]: d for d in svc.state["devices"]}["RDA001"]  # noqa: E731
        self.assertEqual(state()["state"], "rebooting")
        self.assertEqual(state()["model"], "Scanner A")  # thông tin cũ vẫn còn
        self.adb.devices = normal
        run(svc.refresh())
        self.assertEqual(state()["state"], "device")
        self.assertNotIn("RDA001", svc.rebooting)

    def test_reboot_to_sideload(self):
        svc = self.make()
        job = self.run_job(svc, {"op": "sideload", "serials": ["RDA001"]})
        self.assertEqual(job["results"][0]["state"], "ok")
        self.assertIn(["-s", "RDA001", "reboot", "sideload"], self.adb.calls)
        job = self.run_job(svc, {"op": "sideload", "serials": ["FB123"]}, jid="job2")  # fastboot → không được
        self.assertEqual(job["results"][0]["state"], "error")
        self.assertIn("fastboot", job["results"][0]["error"])

    def test_fastboot_device_reboots_with_fastboot(self):
        svc = self.make()
        self.adb.handlers.append((["-s", "FB123", "reboot"], lambda a: (0, "Rebooting  OKAY\n")))
        job = self.run_job(svc, {"op": "reboot", "serials": ["FB123"]})
        self.assertEqual(job["results"][0]["state"], "ok")
        job = self.run_job(svc, {"op": "shell", "serials": ["FB123"], "arg": "ls"}, jid="job2")
        self.assertIn("rebooting", job["results"][0]["error"])

    def test_screenshot_saves_png(self):
        svc = self.make()
        png = b"\x89PNG\r\n\x1a\nfake"
        self.adb.handlers.append((["-s", "RDA001", "exec-out"], lambda a: (0, png)))
        job = self.run_job(svc, {"op": "screenshot", "serials": ["RDA001"]})
        files = os.listdir(self.shots)
        self.assertEqual(len(files), 1)
        self.assertTrue(files[0].startswith("Scanner-A_RDA001_"))
        with open(os.path.join(self.shots, files[0]), "rb") as f:
            self.assertEqual(f.read(), png)
        self.assertIn(files[0], job["results"][0]["output"])

    def test_root_refused_on_user_build(self):
        svc = self.make()
        self.adb.handlers.append((["-s", "RDA001", "root"], lambda a: (1, "adbd cannot run as root in production builds\n")))
        job = self.run_job(svc, {"op": "root", "serials": ["RDA001"]})
        self.assertEqual(job["results"][0]["error"], "adbd cannot run as root in production builds")

    def test_connect(self):
        svc = self.make()
        self.adb.handlers.append((["connect"], lambda a: (0, "failed to connect to %s\n" % a[1])))
        job = self.run_job(svc, {"op": "connect", "serials": ["10.0.0.30"]})
        self.assertEqual(job["results"][0]["error"], "failed to connect to 10.0.0.30:5555")


class ProcessTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("sh"), "cần sh")
    def test_run_process_output_timeout_and_missing(self):
        rc, out = run(run_process(["sh", "-c", "echo hi; echo err >&2; exit 3"]))
        self.assertEqual((rc, out), (3, "hi\nerr\n"))
        rc, out = run(run_process(["sh", "-c", "echo partial; sleep 5"], timeout=0.5))
        self.assertEqual((rc, out), (None, "partial\n"))
        with self.assertRaises(FileNotFoundError):
            run(run_process(["/nonexistent/adb"]))


class HubTest(unittest.TestCase):
    def test_origin_gate_and_password_not_logged(self):
        hub = Hub(ssc_server.parse_args([]), FakePlatform())
        hub.android.adb = "adb"
        hub.android.run = FakeAdb()

        def cmd(ws, value, action="android.run"):
            run(hub.run_command(ws, {"type": "cmd", "id": "c1", "action": action, "value": value}))
            return json.loads(ws.sent[-1])

        evil = FakeWS()
        evil.origin, evil.host = "https://evil.example", "127.0.0.1:8765"
        self.assertEqual(cmd(evil, {"op": "reboot", "serials": ["X"]})["error"], "forbidden-origin")
        self.assertEqual(cmd(evil, True, "android.subscribe")["error"], "forbidden-origin")

        good = FakeWS()
        good.origin, good.host = "http://127.0.0.1:8080", "127.0.0.1:8765"
        logging.disable(logging.NOTSET)
        try:
            with self.assertLogs("ssc", level="INFO") as logs:
                ack = cmd(good, {"op": "wifi", "serials": ["RDA001"],
                                 "arg": {"ssid": "Lab", "password": "secret-pass-123"}})
        finally:
            logging.disable(logging.CRITICAL)
        self.assertTrue(ack["ok"])
        self.assertNotIn("secret-pass-123", "\n".join(logs.output))

    def test_disabled(self):
        hub = Hub(ssc_server.parse_args(["--no-android"]), FakePlatform())
        ws = FakeWS()
        run(hub.run_command(ws, {"type": "cmd", "id": "c", "action": "android.subscribe", "value": True}))
        self.assertEqual(json.loads(ws.sent[-1])["error"], "disabled")


if __name__ == "__main__":
    unittest.main()
