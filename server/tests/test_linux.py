"""Test backend Linux bằng dữ liệu mẫu (không gọi pactl / D-Bus / thiết bị thật)."""
import asyncio
import os
import struct
import sys
import tempfile
import unittest
from collections import namedtuple

import fakes  # noqa: F401  (đặt sys.path)

from sscpc.platform import load_platform
from sscpc.platform.linux import LinuxPlatform
from sscpc.platform.linux import audio as lx_audio
from sscpc.platform.linux import keys as lx_keys
from sscpc.platform.linux import system as lx_system
from sscpc.platform.linux.media import normalize
from sscpc.platform.linux.stats import LinuxStats


def vol(l, r):
    return {"front-left": {"value_percent": "%d%%" % l}, "front-right": {"value_percent": "%d%%" % r}}


SINKS = [
    {"name": "alsa.analog", "description": "Built-in Audio", "mute": True, "volume": vol(40, 61),
     "active_port": "analog-output-speaker",
     "ports": [{"name": "analog-output-headphones", "description": "Headphones", "availability": "available"},
               {"name": "analog-output-speaker", "description": "Speakers", "availability": "available"},
               {"name": "hdmi-x", "description": "HDMI", "availability": "not available"}]},
    {"name": "usb.spk", "description": "USB Speakers", "mute": False, "volume": vol(100, 100),
     "ports": [{"name": "analog-output-speaker", "description": "Speaker", "availability": "available"}]},
    {"name": "bt.sink", "description": "Buds", "mute": False, "volume": {}, "ports": []},
]
SOURCES = [
    {"name": "alsa.analog.monitor", "mute": False, "monitor_of_sink": "alsa.analog"},
    {"name": "alsa.mic", "mute": True, "monitor_of_sink": "n/a"},
]


class PactlTest(unittest.TestCase):
    def test_parse(self):
        a = lx_audio.PactlAudio()
        st = a.parse(SINKS, SOURCES, "alsa.analog", "missing")
        self.assertEqual(st["volume"], 50)
        self.assertTrue(st["muted"])
        self.assertTrue(st["micMuted"])  # nguồn mặc định không có → mic đầu tiên (bỏ monitor)
        self.assertEqual(st["output"], "alsa.analog#analog-output-speaker")
        self.assertEqual([o["name"] for o in st["outputs"]],
                         ["Headphones", "Speakers (Built-in Audio)", "Speakers (USB Speakers)", "Buds"])
        self.assertEqual(a.parse([], [], "", "")["outputs"], [])

    def test_commands(self):
        calls = []

        async def fake(*args):
            calls.append(args)
            return ""
        saved = lx_audio.pactl
        lx_audio.pactl = fake
        try:
            a = lx_audio.PactlAudio()
            a.parse(SINKS, SOURCES, "alsa.analog", "alsa.mic")

            async def go():
                await a.set_volume(55)
                await a.set_muted(False)
                await a.toggle_mute()
                await a.toggle_mic()
                return [await a.set_output("alsa.analog#analog-output-headphones"), await a.set_output("bt.sink"),
                        await a.set_output("bogus")]
            res = asyncio.run(go())
        finally:
            lx_audio.pactl = saved
        self.assertEqual(res, [None, None, "unknown-output"])
        self.assertEqual(calls, [
            ("set-sink-volume", "@DEFAULT_SINK@", "55%"), ("set-sink-mute", "@DEFAULT_SINK@", "0"),
            ("set-sink-mute", "@DEFAULT_SINK@", "toggle"), ("set-source-mute", "alsa.mic", "toggle"),
            ("set-default-sink", "alsa.analog"), ("set-sink-port", "alsa.analog", "analog-output-headphones"),
            ("set-default-sink", "bt.sink")])

    def test_no_mic(self):
        a = lx_audio.PactlAudio()
        a.parse(SINKS, SOURCES[:1], "alsa.analog", "")
        self.assertEqual(asyncio.run(a.toggle_mic()), "no-mic")


class MprisTest(unittest.TestCase):
    def test_normalize(self):
        md = {"xesam:title": "Song", "xesam:artist": ["A", "B"], "xesam:url": "file:///x.mkv",
              "mpris:artUrl": "https://a", "mpris:length": 217_000_000, "mpris:trackid": "/t/1"}
        p = normalize("org.mpris.MediaPlayer2.vlc", "VLC", "Playing", md, 12.5, None, "track")
        self.assertEqual(p["id"], "org.mpris.MediaPlayer2.vlc")
        self.assertEqual((p["status"], p["artist"], p["length"], p["_trackid"]), ("playing", "A, B", 217.0, "/t/1"))
        q = normalize("x", "Firefox", "Weird", {}, 0.0, None, None)
        self.assertEqual((q["status"], q["title"], q["length"], q["_trackid"]), ("stopped", "", 0.0, None))


class EvdevTest(unittest.TestCase):
    def test_find_keyboards(self):
        text = ("I: Bus=0011\nN: Name=\"AT Translated Set 2 keyboard\"\nH: Handlers=sysrq kbd event3 leds\n"
                "B: EV=120013\n\n"
                "I: Bus=0003\nN: Name=\"Mouse\"\nH: Handlers=mouse0 event5\nB: EV=17\n\n"
                "I: Bus=0019\nN: Name=\"Power Button\"\nH: Handlers=kbd event1\nB: EV=3\n")
        with tempfile.NamedTemporaryFile("w", delete=False) as f:
            f.write(text)
        try:
            self.assertEqual(lx_keys.find_keyboards(f.name), ["/dev/input/event3"])
        finally:
            os.unlink(f.name)
        self.assertEqual(lx_keys.find_keyboards("/nonexistent"), [])

    def test_count_presses_only_counts_presses(self):
        ev = struct.Struct("llHHi")
        data = b"".join([
            ev.pack(0, 0, 1, 30, 1),  # A nhấn → tính
            ev.pack(0, 0, 1, 30, 2),  # tự lặp → không
            ev.pack(0, 0, 1, 30, 0),  # nhả → không
            ev.pack(0, 0, 1, 42, 1),  # Shift → không
            ev.pack(0, 0, 1, 272, 1),  # nút chuột → không
            ev.pack(0, 0, 4, 30, 1),  # EV_MSC → không
            ev.pack(0, 0, 1, 57, 1),  # Space → tính
        ])
        self.assertEqual(lx_keys.count_presses(data), 2)

    def test_partial_reads_through_pipe(self):
        ev = struct.Struct("llHHi")
        data = ev.pack(0, 0, 1, 30, 1) * 3
        kb = lx_keys.EvdevKeyboard()
        got = []
        kb._on_keys = got.append
        r, w = os.pipe()
        try:
            for chunk in (data[:5], data[5:30], data[30:]):
                os.write(w, chunk)
                kb._on_readable("/dev/input/eventX", r)
        finally:
            os.close(r)
            os.close(w)
        self.assertEqual(sum(got), 3)


class LinuxStatsTest(unittest.TestCase):
    def test_disk_filter(self):
        P = namedtuple("P", "device mountpoint fstype opts")
        import psutil
        saved = psutil.disk_partitions
        psutil.disk_partitions = lambda all=False: [
            P("/dev/a", "/", "ext4", ""), P("/dev/b", "/boot/efi", "vfat", ""),
            P("/dev/loop1", "/snap/x/1", "squashfs", ""), P("/dev/loop2", "/mnt/l", "ext4", ""),
            P("tmpfs", "/run/user/1", "tmpfs", ""), P("srv:/x", "/mnt/nfs", "nfs4", ""),
            P("/dev/c", "/media/u/USB", "fuseblk", "")]
        try:
            self.assertEqual(LinuxStats().disk_partitions(), [("/dev/a", "/"), ("/dev/c", "/media/u/USB")])
        finally:
            psutil.disk_partitions = saved


class LinuxSystemTest(unittest.TestCase):
    def test_commands(self):
        calls = []

        async def fake_run(cmd, wait=True):
            calls.append((cmd, wait))
        saved = lx_system.run
        lx_system.run = fake_run
        try:
            s = lx_system.LinuxSystem()

            async def go():
                await s.lock()
                await s.open_browser()
            asyncio.run(go())
        finally:
            lx_system.run = saved
        self.assertEqual(calls, [(["loginctl", "lock-session"], True), (["xdg-open", "about:blank"], False)])
        self.assertEqual(s.describe("lock"), "loginctl lock-session")
        for w in ("sleep", "restart", "shutdown"):  # không có điều khiển nguồn
            self.assertIsNone(s.describe(w))
        self.assertFalse(hasattr(s, "power"))


class LoaderTest(unittest.TestCase):
    def test_load(self):
        self.assertIsInstance(load_platform("linux"), LinuxPlatform)
        for name in ("macos", "windows", "generic"):
            self.assertEqual(load_platform(name).name, name)
        with self.assertRaises(ValueError):
            load_platform("beos")
        if sys.platform.startswith("linux"):
            self.assertEqual(load_platform().name, "linux")


if __name__ == "__main__":
    unittest.main()
