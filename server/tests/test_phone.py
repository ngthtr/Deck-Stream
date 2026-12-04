"""Test sscpc.core.phone: tự lo điện thoại làm màn hình phụ — adb giả, không cần máy thật."""
import asyncio
import os
import shutil
import tempfile
import unittest

import fakes  # noqa: F401  (đặt sys.path)

from sscpc.core import phone as ph


def make_root():
    d = tempfile.mkdtemp()
    for rel, text in (("index.html", "<html>"), ("manifest.webmanifest", "{}"), ("css/a.css", "a{}"),
                      ("js/main.js", "x"), ("js/ui/p.js", "y"), ("tools/matrix.html", "m"),
                      ("tools/android/httpd.sh", "#!/system/bin/sh")):
        p = os.path.join(d, *rel.split("/"))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w") as f:
            f.write(text)
    return d


class FakeAdb:
    """adb giả: một điện thoại với .version và web server (nc) bật / tắt được."""

    def __init__(self, version="", running=False, state="device"):
        self.version = version
        self.running = running
        self.state = state
        self.calls = []

    async def __call__(self, argv, timeout=10.0, **kw):
        args = argv[1:]
        if args[:1] == ["-s"]:
            args = args[2:]
        self.calls.append(args)
        if args[0] == "get-state":
            return (0, self.state + "\n") if self.state else (1, "error: no devices/emulators found\n")
        if args[0] == "connect":
            return 0, "failed to connect\n"
        if args[0] == "shell":
            cmd = args[1]
            if cmd.startswith("cat ") and ".version" in cmd:
                return 0, self.version + "\n" if self.version else ""
            if cmd.startswith("echo ") and ".version" in cmd:
                self.version = cmd.split()[1]
            if "ps -A" in cmd:
                return 0, "4242\r\n" if self.running else ""
            if "setsid nc" in cmd:
                self.running = True
            if "find " in cmd:
                return 0, "7\n"
        return 0, ""

    def shells(self, needle):
        return [a for a in self.calls if a[0] == "shell" and needle in a[1]]


class PhoneTest(unittest.TestCase):
    def setUp(self):
        self.root = make_root()
        self.addCleanup(shutil.rmtree, self.root)

    def link(self, adb, serial=None):
        return ph.PhoneLink(self.root, serial, 8765, adb="adb", runner=adb)

    def test_ui_paths_and_version(self):
        rels = [r for r, _ in ph.ui_paths(self.root)]
        self.assertEqual(rels, ["index.html", "manifest.webmanifest", "css/a.css", "js/main.js", "js/ui/p.js",
                                "tools/matrix.html"])
        v = ph.ui_version(self.root)
        with open(os.path.join(self.root, "js", "main.js"), "w") as f:
            f.write("changed")
        self.assertNotEqual(ph.ui_version(self.root), v)

    def test_page_url(self):
        self.assertEqual(ph.page_url(8765), "http://127.0.0.1:8080/index.html?source=ws&url=ws://127.0.0.1:8765")
        self.assertEqual(ph.page_url(8765, "?debug=1"),
                         "http://127.0.0.1:8080/index.html?source=ws&url=ws://127.0.0.1:8765&debug=1")
        self.assertEqual(ph.page_url(None, "?scenario=hot"), "http://127.0.0.1:8080/index.html?scenario=hot")
        self.assertEqual(ph.page_url(None), "http://127.0.0.1:8080/index.html")
        self.assertTrue(ph.is_wifi("10.0.0.5:5555"))
        self.assertFalse(ph.is_wifi("U26C00091"))

    def test_fresh_phone(self):
        adb = FakeAdb()
        done = asyncio.run(self.link(adb).ensure())
        self.assertEqual(done, ["adb reverse tcp:8765", "pushed 7 UI files", "started web server", "opened the page"])
        self.assertIn(["reverse", "tcp:8765", "tcp:8765"], adb.calls)
        pushes = [a[1:] for a in adb.calls if a[0] == "push"]
        self.assertEqual([os.path.relpath(p, self.root) for p, _ in pushes],
                         ["index.html", "manifest.webmanifest", "css", "js", os.path.join("tools", "matrix.html"),
                          os.path.join("tools", "android", "httpd.sh")])
        self.assertEqual([d for _, d in pushes], [ph.DIR + ".new/index.html", ph.DIR + ".new/manifest.webmanifest",
                                                  ph.DIR + ".new/", ph.DIR + ".new/", ph.DIR + ".new/tools/matrix.html",
                                                  ph.DIR + ".new/.httpd.sh"])
        self.assertEqual(adb.version, ph.ui_version(self.root))
        (opened,) = adb.shells("am start")
        self.assertIn("source=ws&url=ws://127.0.0.1:8765", opened[1])

    def test_up_to_date_phone_only_reverse(self):
        adb = FakeAdb(version=ph.ui_version(self.root), running=True)
        self.assertEqual(asyncio.run(self.link(adb).ensure()), ["adb reverse tcp:8765"])
        self.assertFalse([a for a in adb.calls if a[0] == "push"])
        self.assertFalse(adb.shells("am start"))
        # server vừa khởi động: vẫn mở trang
        self.assertEqual(asyncio.run(self.link(adb).ensure(open_page=True))[-1], "opened the page")

    def test_rebooted_phone_reopens_page(self):
        adb = FakeAdb(version=ph.ui_version(self.root), running=False)  # web server mất sau khi khởi động lại
        self.assertEqual(asyncio.run(self.link(adb).ensure()),
                         ["adb reverse tcp:8765", "started web server", "opened the page"])

    def test_no_deploy_only_reverse(self):
        adb = FakeAdb()
        link = ph.PhoneLink(self.root, None, 8765, adb="adb", runner=adb, manage_ui=False)
        self.assertEqual(asyncio.run(link.ensure(open_page=True)), ["adb reverse tcp:8765"])

    def test_errors(self):
        async def missing(argv, timeout=10.0, **kw):
            raise FileNotFoundError(argv[0])
        with self.assertRaises(ph.PhoneError) as cm:
            asyncio.run(self.link(missing).reverse())
        self.assertIn("winget install Google.PlatformTools", str(cm.exception))

        async def fails(argv, timeout=10.0, **kw):
            return 1, "error: device unauthorized.\n"
        with self.assertRaises(ph.PhoneError) as cm:
            asyncio.run(self.link(fails).reverse())
        self.assertIn("unauthorized", str(cm.exception))
        self.assertIsNone(asyncio.run(self.link(fails).state()))

    def test_watch_reconnects(self):
        adb = FakeAdb(state="")  # chưa thấy máy
        link = self.link(adb, serial="10.0.0.5:5555")
        orig = ph.WATCH_SEC, ph.RECONNECT_SEC
        ph.WATCH_SEC, ph.RECONNECT_SEC = 0.01, 0.0

        async def go():
            task = asyncio.ensure_future(link.watch())
            await asyncio.sleep(0.05)
            connects = sum(a[0] == "connect" for a in adb.calls)
            adb.state = "device"  # nối lại được
            await asyncio.sleep(0.6)  # start() chờ web server lên (0.3 s / lần)
            opened_first = len(adb.shells("am start"))
            adb.state, adb.running = "", False  # điện thoại khởi động lại
            await asyncio.sleep(0.05)
            adb.state = "device"
            await asyncio.sleep(0.6)
            task.cancel()
            return connects, opened_first
        try:
            connects, opened_first = asyncio.run(go())
        finally:
            ph.WATCH_SEC, ph.RECONNECT_SEC = orig
        self.assertGreaterEqual(connects, 1)  # Wi-Fi: tự adb connect lại
        self.assertEqual(opened_first, 1)  # lần đầu xong: mở trang
        self.assertEqual(len(adb.shells("am start")), 2)  # khởi động lại: bật web server + mở lại trang
        self.assertEqual(len([a for a in adb.calls if a[0] == "reverse"]), 2)


class ConfTest(unittest.TestCase):
    def test_read_conf(self):
        import ssc_server
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        path = os.path.join(d, "ssc-server.conf")
        self.assertEqual(ssc_server.read_conf(path), [])  # không có file
        with open(path, "w", encoding="utf-8") as f:
            f.write("\ufeff# chú thích\n--adb\n\n  --weather Ho Chi Minh  \r\n# --no-lyrics\n--adb-x\n")
        self.assertEqual(ssc_server.read_conf(path), ["--adb", "--weather", "Ho Chi Minh", "--adb-x"])
        a = ssc_server.parse_args(ssc_server.read_conf(path)[:3])
        self.assertEqual((a.adb, a.weather), ("", "Ho Chi Minh"))
        # file mẫu trong bản đóng gói phải parse được
        sample = os.path.join(os.path.dirname(__file__), "..", "..", "packaging", "launchers", "ssc-server.conf")
        self.assertEqual(ssc_server.parse_args(ssc_server.read_conf(sample)).adb, "")


if __name__ == "__main__":
    unittest.main()
