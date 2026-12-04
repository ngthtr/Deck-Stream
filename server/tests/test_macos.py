"""Test backend macOS — logic thuần chạy được trên mọi hệ điều hành + test trực tiếp khi chạy trên macOS."""
import array
import ast
import asyncio
import datetime as dt
import json
import os
import struct
import sys
import tempfile
import unittest

import fakes  # noqa: F401  (đặt sys.path)
from fakes import FakeWS

import ssc_server
from sscpc.core.hub import Hub
from sscpc.platform import load_platform
from sscpc.platform.macos import MacPlatform
from sscpc.platform.macos import _mac
from sscpc.platform.macos import audio as m_audio
from sscpc.platform.macos import brightness as m_bright
from sscpc.platform.macos import capture as m_capture
from sscpc.platform.macos import keys as m_keys
from sscpc.platform.macos import media as m_media
from sscpc.platform.macos import stats as m_stats
from sscpc.platform.macos import system as m_system

MAC_DIR = os.path.dirname(m_audio.__file__)
ON_MACOS = sys.platform == "darwin"


def run(coro):
    return asyncio.run(coro)


# ====================================================================== ranh giới
class LoadTest(unittest.TestCase):
    MAC_ONLY = {"ctypes", "objc", "AppKit", "Foundation", "Quartz", "CoreAudio", "AVFoundation", "pyobjc"}

    def test_no_macos_only_import_at_module_level(self):
        """Framework / ctypes chỉ được nạp BÊN TRONG hàm → gói nạp được trên Linux / Windows."""
        for name in sorted(os.listdir(MAC_DIR)):
            if not name.endswith(".py"):
                continue
            with open(os.path.join(MAC_DIR, name), encoding="utf-8") as f:
                tree = ast.parse(f.read())
            for node in tree.body:
                mods = []
                if isinstance(node, ast.Import):
                    mods = [a.name for a in node.names]
                elif isinstance(node, ast.ImportFrom) and node.level == 0:
                    mods = [node.module]
                for m in mods:
                    with self.subTest(file=name, module=m):
                        self.assertNotIn(m.split(".")[0], self.MAC_ONLY)

    def test_platform_builds_with_every_backend(self):
        p = load_platform("macos")
        self.assertIsInstance(p, MacPlatform)
        self.assertEqual(
            [type(b).__name__ for b in (p.audio, p.brightness, p.media, p.stats, p.system, p.keyboard, p.capture)],
            ["MacAudio", "MacBrightness", "MacMedia", "MacStats", "MacSystem", "MacKeyboard", "MacAudioCapture"],
        )

    def test_off_macos_everything_is_unsupported_not_crashing(self):
        """Giả lập chạy ngoài macOS: mọi lệnh đều báo unsupported, không crash."""
        mods = (_mac, m_audio, m_bright, m_media, m_stats, m_system, m_keys, m_capture)
        saved = [m.IS_MACOS for m in mods]
        for m in mods:
            m.IS_MACOS = False
        try:
            async def go():
                hub = Hub(ssc_server.parse_args([]), load_platform("macos"))

                async def cmd(action, value=None):
                    ws = FakeWS()
                    await hub.run_command(ws, {"type": "cmd", "id": "1", "action": action, "value": value})
                    return json.loads(ws.sent[-1])["error"]

                out = {}
                for action, value in [("audio.setVolume", 5), ("audio.toggleMute", None), ("audio.toggleMic", None),
                                      ("audio.setOutput", "x"), ("audio.setBrightness", 50),
                                      ("media.playPause", None), ("system.lock", None), ("app.launch", "browser"),
                                      ("system.screenshot", None), ("system.fullscreen", None)]:
                    out[action] = await cmd(action, value)
                ws = FakeWS()
                await hub.snapshot(ws)
                return hub.platform, out, [json.loads(t)["type"] for t in ws.sent]

            p, errors, types = run(go())
            self.assertEqual(set(errors.values()), {"unsupported"}, errors)
            self.assertEqual(types, ["hello", "stats", "media", "timer"])
            self.assertEqual(p.keyboard.open(None, None), (False, "unsupported", 0))
            self.assertFalse(p.capture.available())
            self.assertIsNone(p.brightness.get())
            self.assertIsNone(p.stats.cpu_temp())
            self.assertIsNone(p.system.describe("lock"))
            run(p.system.bell())
            self.assertFalse(hasattr(p.system, "power"))
        finally:
            for m, v in zip(mods, saved):
                m.IS_MACOS = v

    def test_cache_dir_uses_library_caches(self):
        self.assertTrue(MacPlatform().cache_dir().endswith(os.path.join("Library", "Caches", "ssc")))


# ====================================================================== âm thanh / độ sáng
class AudioTest(unittest.TestCase):
    def test_helpers(self):
        self.assertEqual(m_audio.scalar_to_pct(0.4375), 44)
        self.assertEqual(m_audio.scalar_to_pct(1.5), 100)
        self.assertEqual(m_audio.scalar_to_pct(-0.2), 0)
        self.assertEqual(
            m_audio.unique_names([("u1", "Speakers"), ("u2", "Speakers"), ("u3", None)]),
            [{"id": "u1", "name": "Speakers"}, {"id": "u2", "name": "Speakers (2)"}, {"id": "u3", "name": "u3"}],
        )

    def test_set_output_rejects_non_string(self):
        self.assertEqual(run(m_audio.MacAudio().set_output(5)), "unknown-output")

    def test_fourcc(self):
        self.assertEqual(_mac.fourcc("dOut"), 0x644F7574)
        self.assertEqual(_mac.fourcc("vmvc"), 0x766D7663)


class BrightnessTest(unittest.TestCase):
    def test_helpers(self):
        self.assertEqual(m_bright.float_to_pct(0.625), 62)
        self.assertEqual(m_bright.float_to_pct(1.2), 100)
        self.assertEqual(m_bright.parse_m1ddc("75\n"), 75)
        self.assertIsNone(m_bright.parse_m1ddc(""))
        self.assertIsNone(m_bright.parse_m1ddc("error"))
        self.assertIsNone(m_bright.parse_m1ddc("150"))

    def test_brightness_coalesces_sets(self):
        b = m_bright.MacBrightness()
        b.kind = "ds"
        b._dids = [1]
        written = []
        b._ds.write = lambda dids, v: written.append((dids, v))

        async def go():
            for v in (10, 25, 42.6):
                self.assertIsNone(await b.set(v))
            self.assertEqual(b.get(), 43)
            await b._worker

        run(go())
        self.assertEqual(written, [([1], 43)])
        self.assertEqual(run(m_bright.MacBrightness().set(50)), "unsupported")


# ====================================================================== media
class MediaTest(unittest.TestCase):
    def test_parse_native_output(self):
        sep = m_media._SEP
        sp = m_media.parse_native_output(
            "spotify", "Spotify", "Spotify", "spotify",
            sep.join(["playing", "Better Days", "Imagine Dragons", "217.5", "84.2",
                      "https://i.scdn.co/img.jpg", "true", "true"]),
        )
        self.assertEqual(sp["identity"], "Spotify")
        self.assertEqual(sp["status"], "playing")
        self.assertEqual((sp["title"], sp["artist"]), ("Better Days", "Imagine Dragons"))
        self.assertAlmostEqual(sp["length"], 217.5)
        self.assertAlmostEqual(sp["pos"], 84.2)
        self.assertEqual(sp["artUrl"], "https://i.scdn.co/img.jpg")
        self.assertEqual((sp["shuffle"], sp["loop"]), (True, "playlist"))

        mus = m_media.parse_native_output(
            "music", "Apple Music", "Music", "music",
            sep.join(["paused", "Song", "Artist", "180", "200", "", "false", "one"]),
        )
        self.assertEqual(mus["status"], "paused")
        self.assertEqual(mus["pos"], 180.0)  # không vượt độ dài
        self.assertEqual((mus["shuffle"], mus["loop"]), (False, "track"))

        vlc = m_media.parse_native_output(
            "vlc", "VLC", "VLC", "vlc",
            sep.join(["playing", "clip.mp4", "", "120", "15", "", "", "", "/tmp/clip.mp4"]),
        )
        self.assertEqual(vlc["url"], "/tmp/clip.mp4")
        self.assertIsNone(vlc["shuffle"])
        self.assertIsNone(vlc["loop"])

        self.assertIsNone(m_media.parse_native_output("spotify", "Spotify", "Spotify", "spotify", "stopped\n"))
        self.assertIsNone(m_media.parse_native_output("spotify", "Spotify", "Spotify", "spotify", ""))

        # Kiểm tra tích hợp với core.media.build_message
        from sscpc.core.media import _name_players, build_message
        named = _name_players([sp, vlc])
        self.assertEqual(build_message(named[0], named)["kind"], "music")
        self.assertEqual(build_message(named[1], named)["kind"], "video")

    def test_parse_nowplaying(self):
        p = m_media.parse_nowplaying("Lofi Beats\nChilledCow\n1\n45.5\n300\n")
        self.assertEqual(p["status"], "playing")
        self.assertEqual((p["title"], p["artist"]), ("Lofi Beats", "ChilledCow"))
        self.assertEqual((p["pos"], p["length"]), (45.5, 300.0))

        p2 = m_media.parse_nowplaying("Video\nnull\n0\n10\n60\n")
        self.assertEqual(p2["status"], "paused")
        self.assertEqual(p2["artist"], "")

        self.assertIsNone(m_media.parse_nowplaying("null\nnull\n0\n0\n0\n"))
        self.assertIsNone(m_media.parse_nowplaying(""))

    def test_mediaremote_helpers(self):
        self.assertEqual(m_media.app_name_from_proc("Google Chrome Helper"), "Google Chrome")
        self.assertEqual(m_media.app_name_from_proc("Safari"), "Safari")
        self.assertEqual(m_media.app_name_from_proc("Music"), "Apple Music")
        self.assertEqual(m_media.app_name_from_proc(""), "Now Playing")

        self.assertAlmostEqual(m_media.interpolate_pos(10, 200, 1.0, 100.0, 105.5), 15.5)
        self.assertAlmostEqual(m_media.interpolate_pos(10, 200, 0.0, 100.0, 105.5), 10.0)
        self.assertAlmostEqual(m_media.interpolate_pos(198, 200, 1.0, 100.0, 110.0), 200.0)

        p = m_media.normalize_mediaremote(
            {"title": "Song", "artist": "Band", "rate": 1.0, "elapsed": 20.0, "duration": 180.0, "timestamp": 100.0},
            "Google Chrome", 104.0,
        )
        self.assertEqual(p["identity"], "Google Chrome")
        self.assertEqual(p["status"], "playing")
        self.assertAlmostEqual(p["pos"], 24.0)
        self.assertEqual(p["_kind"], "mediaremote")
        self.assertIsNone(m_media.normalize_mediaremote({}, "Safari", 100.0))

    def test_control_scripts(self):
        self.assertEqual(m_media.control_script("spotify", "Spotify", "playPause"),
                         'tell application "Spotify" to playpause')
        self.assertEqual(m_media.control_script("spotify", "Spotify", "seek", 42.5),
                         'tell application "Spotify" to set player position to 42.500')
        self.assertEqual(m_media.control_script("spotify", "Spotify", "setLoop", "none"),
                         'tell application "Spotify" to set repeating to false')
        self.assertEqual(m_media.control_script("music", "Music", "setLoop", "track"),
                         'tell application "Music" to set song repeat to one')
        self.assertEqual(m_media.control_script("music", "Music", "setShuffle", True),
                         'tell application "Music" to set shuffle enabled to true')
        self.assertEqual(m_media.control_script("vlc", "VLC", "pause"),
                         'tell application "VLC" to if playing then play')
        self.assertEqual(m_media.control_script("vlc", "VLC", "seek", 12.7),
                         'tell application "VLC" to set current time to 13')
        with self.assertRaises(ValueError):
            m_media.control_script("spotify", "Spotify", "invalid")


# ====================================================================== hệ thống / bàn phím
class SystemTest(unittest.TestCase):
    def test_screenshot_path(self):
        now = dt.datetime(2026, 12, 4, 21, 5, 9)
        with tempfile.TemporaryDirectory() as d:
            p1 = m_system.screenshot_path(d, now)
            self.assertEqual(os.path.basename(p1), "Screenshot 2026-12-04 at 21.05.09.png")
            open(p1, "wb").close()
            p2 = m_system.screenshot_path(d, now)
            self.assertEqual(os.path.basename(p2), "Screenshot 2026-12-04 at 21.05.09 (2).png")

    def test_no_power_method(self):
        self.assertFalse(hasattr(m_system.MacSystem(), "power"))


class KeysTest(unittest.TestCase):
    def test_should_count(self):
        self.assertTrue(m_keys.should_count(m_keys._KEY_DOWN, 0, 0))
        self.assertFalse(m_keys.should_count(m_keys._KEY_DOWN, 1, 0))  # giữ phím tự lặp
        self.assertFalse(m_keys.should_count(m_keys._KEY_DOWN, 0, _mac.INJECTED_TAG))  # phím do server gửi
        self.assertFalse(m_keys.should_count(11, 0, 0))  # key up

    def test_close_without_open(self):
        m_keys.MacKeyboard().close_all()


# ====================================================================== số liệu / sóng âm
class StatsTest(unittest.TestCase):
    def test_pick_cpu_temp(self):
        readings = [
            ("PMU tdev7", 39.7),
            ("PMU tdie11", 38.0),
            ("PMU2 tdie5", 36.0),
            ("gas gauge battery", 32.0),
            ("bogus", -5.0),
            ("bogus2", 200.0),
        ]
        self.assertEqual(m_stats.pick_cpu_temp(readings), 37)
        self.assertIsNone(m_stats.pick_cpu_temp([("gas gauge battery", 32.0)]))
        self.assertIsNone(m_stats.pick_cpu_temp([]))

    def test_parse_ioreg_gpu(self):
        sample = '''
        +-o agx  <class AGXAcceleratorG16G>
          {
            "model" = "Apple M5"
            "PerformanceStatistics" = {"In use system memory (driver)"=0,"Alloc system memory"=3608657920,"Device Utilization %"=14,"In use system memory"=536870912}
          }
        '''
        g = m_stats.parse_ioreg_gpu(sample)
        self.assertEqual(g["name"], "Apple M5")
        self.assertEqual(g["load"], 14)
        self.assertIsNone(g["temp"])
        self.assertEqual(g["memUsedGB"], 0.5)
        self.assertEqual(g["memTotalGB"], 3.4)
        self.assertIsNone(m_stats.parse_ioreg_gpu(""))
        self.assertIsNone(m_stats.parse_ioreg_gpu('"model" = "Apple M5"'))


class CaptureTest(unittest.TestCase):
    def test_float_stereo_to_s16le(self):
        # 4 khung stereo ở 22050 Hz (không cần resample): [0.5, 0.5], [-2.0, -2.0], [0.0, 1.0], [0.0, 0.0]
        raw = struct.pack("<8f", 0.5, 0.5, -2.0, -2.0, 0.0, 1.0, 0.0, 0.0)
        pcm = m_capture.float_stereo_to_s16le(raw, 2, 22050, 22050)
        self.assertEqual(list(array.array("h", pcm)), [16383, -32767, 16383, 0])

        # Resample 48000 → 22050: 480 khung → ~221 khung
        raw48 = struct.pack("<%df" % (480 * 2), *([0.25, 0.25] * 480))
        pcm22 = m_capture.float_stereo_to_s16le(raw48, 2, 48000, 22050)
        self.assertAlmostEqual(len(pcm22) // 2, 221, delta=1)

    def test_stream_silence_and_buffer_cap(self):
        class Fake(m_capture._ProcessTapStream):
            def _start(self):
                pass

        async def go():
            s = Fake(asyncio.get_running_loop(), 100)
            silent = await s.readexactly(8)
            s._feed(bytes(1000))
            capped = len(s._buf)
            await s.readexactly(capped)
            await s.close()
            with self.assertRaises(asyncio.IncompleteReadError):
                await s.readexactly(8)
            return silent, capped

        silent, capped = run(go())
        self.assertEqual(silent, bytes(8))
        self.assertEqual(capped, int(100 * m_capture.MAX_BUFFER_SEC) * 2)


if __name__ == "__main__":
    unittest.main()
