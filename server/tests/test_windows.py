"""Test backend Windows — chạy được trên mọi hệ điều hành: logic thuần + đối tượng WinRT giả.
Phần gọi API Windows thật (COM, ctypes.windll, WinRT) chỉ kiểm được trên máy Windows."""
import ast
import asyncio
import datetime as dt
import json
import os
import sys
import unittest

import fakes  # noqa: F401  (đặt sys.path)
from fakes import FakeWS

import ssc_server
from sscpc.core.hub import Hub
from sscpc.platform import load_platform
from sscpc.platform.base import Unsupported
from sscpc.platform.windows import WindowsPlatform
from sscpc.platform.windows import audio as w_audio
from sscpc.platform.windows import brightness as w_bright
from sscpc.platform.windows import capture as w_capture
from sscpc.platform.windows import keys as w_keys
from sscpc.platform.windows import media as w_media
from sscpc.platform.windows import stats as w_stats
from sscpc.platform.windows import system as w_system

WIN_DIR = os.path.dirname(w_media.__file__)
ON_WINDOWS = sys.platform == "win32"


def run(coro):
    return asyncio.run(coro)


# ====================================================================== ranh giới
class LoadTest(unittest.TestCase):
    WINDOWS_ONLY = {"comtypes", "pycaw", "winrt", "winsdk", "soundcard", "winreg", "winsound", "msvcrt", "_winapi"}

    def test_no_windows_only_import_at_module_level(self):
        """Thư viện riêng của Windows chỉ được import BÊN TRONG hàm → gói nạp được trên Linux / macOS."""
        for name in sorted(os.listdir(WIN_DIR)):
            if not name.endswith(".py"):
                continue
            with open(os.path.join(WIN_DIR, name), encoding="utf-8") as f:
                tree = ast.parse(f.read())
            for node in tree.body:
                mods = []
                if isinstance(node, ast.Import):
                    mods = [a.name for a in node.names]
                elif isinstance(node, ast.ImportFrom) and node.level == 0:
                    mods = [node.module]
                for m in mods:
                    with self.subTest(file=name, module=m):
                        self.assertNotIn(m.split(".")[0], self.WINDOWS_ONLY)

    def test_platform_builds_with_every_backend(self):
        p = load_platform("windows")
        self.assertIsInstance(p, WindowsPlatform)
        self.assertEqual([type(b).__name__ for b in (p.audio, p.brightness, p.media, p.stats, p.system,
                                                     p.keyboard, p.capture)],
                         ["WinAudio", "WinBrightness", "WinMedia", "WinStats", "WinSystem", "WinKeyboard",
                          "WasapiCapture"])

    @unittest.skipIf(ON_WINDOWS, "kiểm tra hành vi khi KHÔNG ở trên Windows")
    def test_off_windows_everything_is_unsupported_not_crashing(self):
        hub = Hub(ssc_server.parse_args([]), load_platform("windows"))

        async def cmd(action, value=None):
            ws = FakeWS()
            await hub.run_command(ws, {"type": "cmd", "id": "1", "action": action, "value": value})
            return json.loads(ws.sent[-1])["error"]

        async def go():
            out = {}
            for action, value in [("audio.setVolume", 5), ("audio.toggleMute", None), ("audio.toggleMic", None),
                                  ("audio.setOutput", "x"), ("audio.setBrightness", 50),
                                  ("media.playPause", None), ("system.lock", None), ("app.launch", "browser"),
                                  ("system.screenshot", None), ("system.fullscreen", None)]:
                out[action] = await cmd(action, value)
            ws = FakeWS()
            await hub.snapshot(ws)
            return out, [json.loads(t)["type"] for t in ws.sent]
        errors, types = run(go())
        self.assertEqual(set(errors.values()), {"unsupported"}, errors)
        self.assertEqual(types, ["hello", "stats", "media", "timer"])
        p = hub.platform
        self.assertEqual(p.keyboard.open(None, None), (False, "unsupported", 0))
        self.assertFalse(p.capture.available())
        self.assertIsNone(p.brightness.get())
        self.assertIsNone(p.stats.cpu_temp())
        self.assertIsNone(p.system.describe("lock"))
        run(p.system.bell())  # không ném lỗi
        self.assertFalse(hasattr(p.system, "power"))

    def test_cache_dir_uses_localappdata(self):
        saved = os.environ.get("LOCALAPPDATA")
        os.environ["LOCALAPPDATA"] = os.path.join("X", "Local")
        try:
            self.assertEqual(WindowsPlatform().cache_dir(), os.path.join("X", "Local", "ssc", "cache"))
        finally:
            if saved is None:
                del os.environ["LOCALAPPDATA"]
            else:
                os.environ["LOCALAPPDATA"] = saved


# ====================================================================== âm thanh / độ sáng
class AudioTest(unittest.TestCase):
    def test_helpers(self):
        self.assertEqual(w_audio.scalar_to_pct(0.704), 70)
        self.assertEqual(w_audio.scalar_to_pct(1.2), 100)
        self.assertEqual(w_audio.unique_names([("a", "Speakers"), ("b", "Speakers"), ("c", None)]),
                         [{"id": "a", "name": "Speakers"}, {"id": "b", "name": "Speakers (2)"},
                          {"id": "c", "name": "c"}])

    def test_set_output_rejects_non_string(self):
        self.assertEqual(run(w_audio.WinAudio().set_output(5)), "unknown-output")

    @unittest.skipUnless(ON_WINDOWS and w_audio.has_modules(*w_audio.MODULES), "cần Windows + comtypes/pycaw")
    def test_read_leaves_no_com_pointer_in_cycles(self):
        """Con trỏ COM nằm trong vòng tham chiếu bị GC của luồng khác Release() → crash cả server."""
        import gc

        def probe():
            com = w_audio._Com()
            com.read()
            del com
            gc.set_debug(gc.DEBUG_SAVEALL)
            try:
                gc.collect()
                return [type(o).__name__ for o in gc.garbage if type(o).__name__.startswith("POINTER(")]
            finally:
                gc.garbage.clear()
                gc.set_debug(0)

        async def go():
            return await w_audio.ComThread("test-coreaudio").call(probe)

        gc.collect()
        self.assertEqual(run(go()), [])

    def test_brightness_parsing(self):
        self.assertEqual(w_bright.parse_pct("73\r\n"), 73)
        self.assertEqual(w_bright.parse_pct("140"), 100)
        self.assertIsNone(w_bright.parse_pct(""))
        self.assertIsNone(w_bright.parse_pct("Get-CimInstance : Not supported"))
        self.assertEqual(w_bright.to_pct(40, 80), 50)
        self.assertEqual(w_bright.to_pct(30, 0), 30)
        self.assertIn("Brightness=[byte]42", w_bright.WMI_SET % 42)

    def test_brightness_coalesces_sets(self):
        b = w_bright.WinBrightness()
        b.kind = "ddc"
        written = []

        def write(v):
            written.append(v)
        b._ddc.write = write

        async def go():
            for v in (10, 20, 30.6):
                self.assertIsNone(await b.set(v))
            self.assertEqual(b.get(), 31)  # hiện ngay giá trị người dùng chọn
            await b._worker
        run(go())
        self.assertEqual(written, [31])  # kéo thanh trượt liên tục → chỉ gửi giá trị cuối
        self.assertEqual(run(w_bright.WinBrightness().set(50)), "unsupported")


# ====================================================================== media (GSMTC)
class _Timeline:
    def __init__(self, pos, end, updated, start=0):
        self.position = dt.timedelta(seconds=pos)
        self.start_time = dt.timedelta(seconds=start)
        self.end_time = dt.timedelta(seconds=end)
        self.last_updated_time = updated


class _Controls:
    def __init__(self, shuffle=True, repeat=True):
        self.is_shuffle_enabled = shuffle
        self.is_repeat_enabled = repeat


class _Info:
    def __init__(self, status, shuffle=None, repeat=None, controls=None, rate=1.0):
        self.playback_status = status
        self.is_shuffle_active = shuffle
        self.auto_repeat_mode = repeat
        self.controls = controls or _Controls()
        self.playback_rate = rate


class _Props:
    def __init__(self, title, artist):
        self.title = title
        self.artist = artist


class _Session:
    def __init__(self, aumid, status, title="", artist="", timeline=None, **info):
        self.source_app_user_model_id = aumid
        self._props = _Props(title, artist)
        self._info = _Info(status, **info)
        self._tl = timeline or _Timeline(0, 0, None)
        self.calls = []
        self.accept = True

    async def try_get_media_properties_async(self):
        return self._props

    def get_playback_info(self):
        return self._info

    def get_timeline_properties(self):
        return self._tl

    def __getattr__(self, name):
        if not name.startswith("try_"):
            raise AttributeError(name)

        async def call(*args):
            self.calls.append((name,) + args)
            return self.accept
        return call


class _Repeat(int):
    pass


def _media_backend(sessions):
    class Manager:
        def get_sessions(self):
            return sessions

    class Api:
        @staticmethod
        async def request_async():
            return Manager()

    m = w_media.WinMedia()
    m._api = (Api, _Repeat)
    return m


class MediaTest(unittest.TestCase):
    def setUp(self):
        self._saved = w_media.IS_WINDOWS
        w_media.IS_WINDOWS = True

    def tearDown(self):
        w_media.IS_WINDOWS = self._saved

    def test_app_name(self):
        for aumid, name in [("Spotify.exe", "Spotify"), ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"),
                            ("MSEdge", "Microsoft Edge"), ("Chrome", "Google Chrome"),
                            ("308046B0AF4A39CB", "Firefox"),
                            ("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic", "Media Player"),
                            (r"C:\Tools\mpv.exe", "mpv"), ("Contoso.Player", "Player"), ("", "Media")]:
            with self.subTest(aumid=aumid):
                self.assertEqual(w_media.app_name(aumid), name)

    def test_seconds_any_timespan_shape(self):
        class TS:
            duration = 25_000_000
        self.assertEqual(w_media.seconds(dt.timedelta(seconds=3.5)), 3.5)
        self.assertEqual(w_media.seconds(12_000_000), 1.2)
        self.assertEqual(w_media.seconds(TS()), 2.5)
        self.assertEqual(w_media.seconds(None), 0.0)

    def test_interpolate(self):
        now = dt.datetime(2026, 1, 1, 12, 0, 10, tzinfo=dt.timezone.utc)
        upd = now - dt.timedelta(seconds=4)
        self.assertAlmostEqual(w_media.interpolate(30, 200, "playing", upd, now), 34)
        self.assertAlmostEqual(w_media.interpolate(30, 200, "paused", upd, now), 30)
        self.assertAlmostEqual(w_media.interpolate(198, 200, "playing", upd, now), 200)  # không vượt độ dài
        self.assertAlmostEqual(w_media.interpolate(30, 0, "playing", upd, now), 34)  # độ dài không rõ
        self.assertAlmostEqual(w_media.interpolate(30, 200, "playing", upd, now, rate=2.0), 38)
        unset = dt.datetime(1601, 1, 1, tzinfo=dt.timezone.utc)  # DateTime rỗng của WinRT
        self.assertAlmostEqual(w_media.interpolate(30, 200, "playing", unset, now), 30)
        naive = (now - dt.timedelta(seconds=2)).replace(tzinfo=None)
        self.assertAlmostEqual(w_media.interpolate(30, 200, "playing", naive, now), 32)

    def test_players(self):
        upd = dt.datetime.now(dt.timezone.utc)
        spotify = _Session("Spotify.exe", 4, "Song", "Band", _Timeline(84, 217, upd), shuffle=True, repeat=2)
        edge = _Session("MSEdge", 5, "Video", "", _Timeline(10, 60, upd, start=0),
                        controls=_Controls(shuffle=False, repeat=False), shuffle=False, repeat=0)
        edge2 = _Session("MSEdge", 3)
        players = run(_media_backend([spotify, edge, edge2]).players())
        clean = [{k: v for k, v in p.items() if not k.startswith("_")} for p in players]
        self.assertEqual(clean[0]["identity"], "Spotify")
        self.assertEqual(clean[0]["status"], "playing")
        self.assertEqual((clean[0]["shuffle"], clean[0]["loop"]), (True, "playlist"))
        self.assertAlmostEqual(clean[0]["pos"], 84, delta=1)
        self.assertEqual(clean[0]["length"], 217)
        self.assertEqual((clean[1]["status"], clean[1]["shuffle"], clean[1]["loop"]), ("paused", None, None))
        self.assertEqual([p["id"] for p in clean], ["Spotify.exe", "MSEdge", "MSEdge#2"])
        self.assertEqual(clean[2]["status"], "stopped")

        # core nhận đúng: trình duyệt → video, Spotify → music
        from sscpc.core.media import _name_players, build_message
        named = _name_players(players)
        self.assertEqual(build_message(named[0], named)["kind"], "music")
        self.assertEqual(build_message(named[1], named)["kind"], "video")
        self.assertEqual(build_message(named[0], named)["sources"],
                         ["Spotify", "Microsoft Edge", "Microsoft Edge (2)"])

    def test_control(self):
        s = _Session("Spotify.exe", 4, "Song", timeline=_Timeline(5, 100, None, start=2))
        m = _media_backend([s])

        async def go():
            p = (await m.players())[0]
            for action, value in [("playPause", None), ("next", None), ("prev", None), ("pause", None),
                                  ("seek", 30), ("setShuffle", True), ("setLoop", "track")]:
                await m.control(p, action, value)
            s.accept = False
            with self.assertRaises(RuntimeError):
                await m.control(p, "next")
        run(go())
        self.assertEqual([c[0] for c in s.calls[:4]], ["try_toggle_play_pause_async", "try_skip_next_async",
                                                       "try_skip_previous_async", "try_pause_async"])
        self.assertEqual(s.calls[4], ("try_change_playback_position_async", 320_000_000))  # (2 + 30) giây
        self.assertEqual(s.calls[5], ("try_change_shuffle_active_async", True))
        self.assertEqual(s.calls[6], ("try_change_auto_repeat_mode_async", 1))

    def test_missing_winrt_is_unsupported(self):
        m = w_media.WinMedia()
        saved = w_media._winrt
        w_media._winrt = lambda: None
        try:
            with self.assertRaises(Unsupported):
                run(m.players())
        finally:
            w_media._winrt = saved


# ====================================================================== hệ thống / bàn phím
class SystemTest(unittest.TestCase):
    def test_parse_command(self):
        chrome = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
        self.assertEqual(w_system.parse_command('"%s" --single-argument %%1' % chrome), chrome)
        self.assertEqual(w_system.parse_command(r'C:\Apps\Web Browser\browser.exe -url "%1"'),
                         r"C:\Apps\Web Browser\browser.exe")
        self.assertEqual(w_system.parse_command("browser %1"), "browser")
        self.assertIsNone(w_system.parse_command(""))
        self.assertIsNone(w_system.parse_command('"'))


class KeysTest(unittest.TestCase):
    def test_press_counter(self):
        c = w_keys.PressCounter()
        down, up = w_keys.WM_KEYDOWN, w_keys.WM_KEYUP
        A = 0x41
        events = [(down, A, 0), (down, A, 0), (down, A, 0), (up, A, 0),  # giữ phím: chỉ 1
                  (down, A, 0), (up, A, 0),  # nhấn lại: 1
                  (down, 0xA0, 0), (up, 0xA0, 0),  # Shift trái: 0
                  (w_keys.WM_SYSKEYDOWN, 0x46, 0), (w_keys.WM_SYSKEYUP, 0x46, 0),  # Alt+F: 1
                  (down, 0x7A, w_keys.LLKHF_INJECTED)]  # F11 do server giả lập
        self.assertEqual(sum(c.event(*e) for e in events), 3)
        self.assertEqual(c.event(down, 0x42, 0), 1)
        c.reset()
        self.assertEqual(c.event(down, 0x42, 0), 1)  # reset → phím đang giữ được tính lại

    def test_close_without_open(self):
        w_keys.WinKeyboard().close_all()


# ====================================================================== số liệu / sóng âm
class StatsTest(unittest.TestCase):
    def test_pick_cpu_temp(self):
        intel = ("/intelcpu/0/temperature/0|CPU Core #1|61\n/intelcpu/0/temperature/8|CPU Package|66,5\n"
                 "/nvidiagpu/0/temperature/0|GPU Core|70\n")
        amd = "/amdcpu/0/temperature/2|Core (Tctl/Tdie)|72.25\n/amdcpu/0/temperature/3|CCD1 (Tdie)|69\n"
        cores = "/intelcpu/0/temperature/0|CPU Core #1|58\n/intelcpu/0/temperature/1|CPU Core #2|63\n"
        self.assertEqual(w_stats.pick_cpu_temp(intel), 66)
        self.assertEqual(w_stats.pick_cpu_temp(amd), 72)
        self.assertEqual(w_stats.pick_cpu_temp(cores), 63)
        self.assertIsNone(w_stats.pick_cpu_temp("/nvidiagpu/0/temperature/0|GPU Core|70"))
        self.assertIsNone(w_stats.pick_cpu_temp("garbage\n/intelcpu/0/t|CPU Package|n/a"))
        self.assertIsNone(w_stats.pick_cpu_temp(""))

    def test_disk_label(self):
        s = w_stats.WinStats()
        self.assertEqual(s.disk_label("C:\\", s.system_disk), "System")
        self.assertEqual(s.disk_label("D:\\", "D:\\"), "D:")


class CaptureTest(unittest.TestCase):
    def test_conversion(self):
        import array

        import numpy as np
        pcm = w_capture.to_s16le(w_capture.mono(np.array([[0.5, 0.5], [-2.0, -2.0], [0.0, 1.0]], np.float32)))
        self.assertEqual(list(array.array("h", pcm)), [16383, -32767, 16383])

    def test_silence_and_data(self):
        class Fake(w_capture._LoopbackStream):
            def _run(self):
                self._stop.wait()
                self.loop.call_soon_threadsafe(self._finish)

        async def go():
            s = Fake(asyncio.get_running_loop(), 22050)
            silent = await s.readexactly(8)  # chưa có gì phát → khung 0 sau SILENCE_SEC
            s._feed(b"\x01\x00" * 6)
            data = await s.readexactly(8)
            rest = s._buf[:]
            await s.close()
            with self.assertRaises(asyncio.IncompleteReadError):
                await s.readexactly(8)
            return silent, data, bytes(rest)
        silent, data, rest = run(go())
        self.assertEqual(silent, bytes(8))
        self.assertEqual(data, b"\x01\x00" * 4)
        self.assertEqual(rest, b"\x01\x00" * 2)

    def test_buffer_is_capped(self):
        class Fake(w_capture._LoopbackStream):
            def _run(self):
                self._stop.wait()

        async def go():
            s = Fake(asyncio.get_running_loop(), 100)
            s._feed(bytes(1000))
            n = len(s._buf)
            await s.close()
            return n
        self.assertEqual(run(go()), int(100 * w_capture.MAX_BUFFER_SEC) * 2)


if __name__ == "__main__":
    unittest.main()
