"""Test logic điều khiển chung (sscpc.core) bằng backend giả — chạy được trên mọi hệ điều hành."""
import array
import asyncio
import contextlib
import io
import json
import math
import unittest

from fakes import (FakeAudio, FakeBrightness, FakeCapture, FakeHub, FakeKeyboard, FakeMedia, FakePlatform,
                   FakeSystem, FakeWS, Unsupported, base, player)

import ssc_server
from sscpc.core import keys as keys_mod
from sscpc.core import viz as viz_mod
from sscpc.core import ws as ws_mod
from sscpc.core.audio import AudioService
from sscpc.core.hub import Hub
from sscpc.core.keys import KeyRateService
from sscpc.core.media import MediaService, build_message
from sscpc.core.stats import StatsService
from sscpc.core.system import SystemService
from sscpc.core.viz import VizService


def run(coro):
    return asyncio.run(coro)


# ====================================================================== âm thanh
class AudioServiceTest(unittest.TestCase):
    def make(self, **kw):
        hub = FakeHub()
        return hub, AudioService(hub, FakeAudio(**kw), FakeBrightness(60))

    def test_message_combines_backend_and_brightness(self):
        hub, svc = self.make(volume=33)

        async def go():
            await svc.refresh()
            await svc.refresh()  # không đổi → không gửi lại
            await svc.refresh(force=True)
        run(go())
        self.assertEqual(len(hub.sent), 2)
        self.assertEqual(list(hub.sent[0]), ["type", "volume", "muted", "brightness", "micMuted", "output", "outputs"])
        self.assertEqual(hub.sent[0]["volume"], 33)
        self.assertEqual(hub.sent[0]["brightness"], 60)
        self.assertEqual(svc.volume, 33)

    def test_set_volume_validates_clamps_and_unmutes(self):
        hub, svc = self.make(muted=True)

        async def go():
            await svc.refresh()
            return [await svc.set_volume(v) for v in (150.6, "x", None, 0, 25)]
        self.assertEqual(run(go()), [None, "bad-value", "bad-value", None, None])
        # 150.6 → 100 + bỏ tắt tiếng (đang muted); 0 → không bỏ tắt tiếng; 25 → state cũ vẫn muted → bỏ
        self.assertEqual(svc.backend.calls, [("set_volume", 100), ("set_muted", False), ("set_volume", 0),
                                             ("set_volume", 25), ("set_muted", False)])

    def test_brightness_and_output(self):
        hub, svc = self.make()

        async def go():
            return [await svc.set_brightness("x"), await svc.set_brightness(42.4),
                    await svc.set_output("hp"), await svc.set_output("nope")]
        self.assertEqual(run(go()), ["bad-value", None, None, "unknown-output"])
        self.assertEqual(svc.brightness.value, 42)

    def test_unsupported_backend_is_quiet(self):
        hub = FakeHub()
        svc = AudioService(hub, base.AudioBackend(), base.BrightnessBackend())

        async def go():
            await svc.refresh(force=True)
            with self.assertRaises(Unsupported):
                await svc.set_volume(10)
        run(go())
        self.assertIsNone(svc.state)
        self.assertEqual(hub.sent, [])

    def test_watch_debounces_backend_events(self):
        hub = FakeHub()
        backend = FakeAudio()

        async def watch_changes(notify):
            for _ in range(5):
                notify()
            await asyncio.sleep(0.3)
            backend.st["volume"] = 77
            notify()
            await asyncio.sleep(10)
        backend.watch_changes = watch_changes
        svc = AudioService(hub, backend, FakeBrightness())

        async def go():
            t = asyncio.create_task(svc.watch())
            await asyncio.sleep(0.6)
            t.cancel()
        run(go())
        self.assertEqual([m["volume"] for m in hub.sent], [40, 77])


# ====================================================================== media
class MediaServiceTest(unittest.TestCase):
    def world(self):
        return [
            player("a", "Spotify", "paused", "Song A", artist="X", length=200.0, pos=250.0, shuffle=True,
                   loop="playlist", artUrl="https://img/a.jpg"),
            player("b", "Google Chrome", "playing", "Video B", url="https://yt", artUrl="file:///x.png"),
            player("c", "Google Chrome", "paused", ""),
            player("d", "VLC", "paused", "movie", url="file:///M.MKV", length=10.0, pos=3.33),
        ]

    def test_build_message(self):
        players = self.world()
        for p, name in zip(players, ["Spotify", "Google Chrome", "Google Chrome (2)", "VLC"]):
            p["name"] = name
        m = build_message(players[0], players)
        self.assertEqual(m["kind"], "music")
        self.assertEqual(m["positionSec"], 200.0)  # kẹp theo độ dài bài
        self.assertEqual(m["artUrl"], "https://img/a.jpg")
        self.assertEqual(m["sources"], ["Spotify", "Google Chrome", "Google Chrome (2)", "VLC"])
        self.assertEqual(build_message(players[1], players)["kind"], "video")  # trình duyệt
        self.assertIsNone(build_message(players[1], players)["artUrl"])  # file:// không gửi
        self.assertEqual(build_message(players[2], players)["title"], "Google Chrome")  # không tên bài
        self.assertEqual(build_message(players[3], players)["kind"], "video")  # đuôi video
        self.assertEqual(build_message(None, players), {"type": "media", "available": False})
        stopped = dict(players[2], status="stopped")
        self.assertEqual(build_message(stopped, players), {"type": "media", "available": False})

    def test_selection_priority(self):
        backend = FakeMedia(self.world())
        svc = MediaService(FakeHub(), backend)

        async def go():
            out = [(await svc._read())["source"]]  # đang phát
            backend.list[1]["status"] = "paused"
            out.append((await svc._read())["source"])  # giữ lựa chọn tự động trước đó
            backend.list[3]["status"] = "playing"
            out.append((await svc._read())["source"])
            out.append(await svc._command("selectSource", "Google Chrome (2)"))
            out.append((await svc._read())["source"])  # người dùng chọn thắng "đang phát"
            out.append(await svc._command("selectSource", "nope"))
            backend.list.pop(2)
            out.append((await svc._read())["source"])  # trình phát đã chọn biến mất
            return out
        self.assertEqual(run(go()), ["Google Chrome", "Google Chrome", "VLC", None, "Google Chrome (2)",
                                     "unknown-source", "VLC"])

    def test_commands_validation(self):
        backend = FakeMedia(self.world())
        svc = MediaService(FakeHub(), backend)

        async def go():
            await svc._command("selectSource", "Spotify")
            res = [await svc._command(a, v) for a, v in [
                ("seek", "x"), ("seek", -4), ("setShuffle", "yes"), ("setShuffle", False),
                ("setLoop", "bogus"), ("setLoop", "track"), ("next", None), ("foo", None)]]
            await svc._command("selectSource", "VLC")
            res += [await svc._command("setShuffle", True), await svc._command("setLoop", "none")]
            return res
        self.assertEqual(run(go()), ["bad-value", None, "bad-value", None, "bad-value", None, None,
                                     "unknown-action", "not-supported", "not-supported"])
        self.assertEqual(backend.calls, [("a", "seek", 0), ("a", "setShuffle", False), ("a", "setLoop", "track"),
                                         ("a", "next", None)])

    def test_command_waits_for_state_then_broadcasts(self):
        hub = FakeHub()
        backend = FakeMedia(self.world())
        svc = MediaService(hub, backend)

        async def go():
            await svc.refresh(force=True)
            err = await svc.command("playPause")
            return err
        self.assertIsNone(run(go()))
        self.assertEqual(hub.sent[-1]["state"], "paused")
        self.assertEqual(backend.calls, [("b", "playPause", None)])

    def test_pause_all_and_no_players(self):
        backend = FakeMedia(self.world())
        backend.list[0]["status"] = "playing"
        svc = MediaService(FakeHub(), backend)
        run(svc.pause_all())
        self.assertEqual(sorted(c[0] for c in backend.calls), ["a", "b"])
        empty = MediaService(FakeHub(), FakeMedia([]))
        self.assertEqual(run(empty._command("playPause", None)), "no-media")

    def test_unsupported_backend(self):
        hub = FakeHub()
        svc = MediaService(hub, base.MediaBackend())
        run(svc.refresh(force=True))
        self.assertEqual(hub.sent, [{"type": "media", "available": False}])


# ====================================================================== hệ thống
class SystemServiceTest(unittest.TestCase):
    def test_dry_run(self):
        for dry, calls in ((False, ["lock", "browser"]), (True, [])):
            fake = FakeSystem()
            svc = SystemService(fake, dry_run=dry)

            async def go():
                return [await svc.lock(), await svc.launch("browser")]
            with self.subTest(dry=dry):
                self.assertEqual(run(go()), [None, None])
                self.assertEqual(fake.calls, calls)
        self.assertEqual(run(SystemService(FakeSystem()).launch("terminal")), "unknown-app")

    def test_no_power_control(self):
        """Ngủ / khởi động lại / tắt máy bị bỏ hẳn — không có ở core lẫn backend."""
        self.assertFalse(hasattr(SystemService, "power"))
        self.assertFalse(hasattr(base.SystemBackend, "power"))

    def test_unsupported_platform(self):
        svc = SystemService(base.SystemBackend(), dry_run=True)

        async def go():
            out = [await svc.lock(), await svc.launch("browser")]
            for fn in (svc.screenshot, svc.fullscreen):
                with self.assertRaises(Unsupported):
                    await fn()
            await svc.bell()  # không ném lỗi
            return out
        self.assertEqual(run(go()), ["unsupported", "unsupported"])


# ====================================================================== số liệu máy
class StatsServiceTest(unittest.TestCase):
    def test_sample_shape_and_disks(self):
        class B(base.StatsBackend):
            def disk_partitions(self):
                return [("/dev/b", self.system_disk), ("/dev/a", "/mnt/zeta"), ("/dev/a", "/mnt/bind"),
                        ("/dev/c", "/mnt/Alpha"), ("/dev/x", "/definitely/missing")]

            def cpu_temp(self):
                return 55

        import psutil
        saved = psutil.disk_usage
        psutil.disk_usage = lambda p: (_ for _ in ()).throw(OSError()) if p == "/definitely/missing" else saved(
            B.system_disk)
        try:
            svc = StatsService(B())
            s = svc.sample()
        finally:
            psutil.disk_usage = saved
        self.assertEqual(sorted(s), ["cpu", "disk", "disks", "gpu", "net", "ram", "type", "uptimeSec"])
        self.assertEqual(s["cpu"]["temp"], 55)
        self.assertEqual([d["name"] for d in s["disks"]], ["System", "Alpha", "zeta"])  # bỏ trùng, ổ hệ thống trước
        json.dumps(s)

    def test_gpu_poll_backoff(self):
        class B(base.StatsBackend):
            gpu_tool = False
            reads = 0

            async def read_gpu(self):
                B.reads += 1
                return None

        async def go():
            t = asyncio.create_task(StatsService(B()).watch_gpu(period=0.01))
            await asyncio.sleep(0.2)
            t.cancel()
        run(go())
        self.assertEqual(B.reads, 1)  # không có GPU / công cụ → thưa ra 30 giây


# ====================================================================== tốc độ gõ
class KeysServiceTest(unittest.TestCase):
    def test_subscribe_status_counts_and_linger(self):
        saved = keys_mod.LINGER_SEC
        keys_mod.LINGER_SEC = 0.1
        kb = FakeKeyboard()
        svc = KeyRateService(FakeHub(), kb)
        ws = FakeWS()

        async def go():
            svc.subscribe(ws, True)
            await asyncio.sleep(0.08)
            kb.on_keys(2)
            kb.on_keys(3)
            await asyncio.sleep(0.12)
            svc.subscribe(ws, False)
            await asyncio.sleep(0.4)
        try:
            run(go())
        finally:
            keys_mod.LINGER_SEC = saved
        msgs = [json.loads(t) for t in ws.sent]
        self.assertEqual(msgs[0], {"type": "keys", "available": True, "error": None, "devices": 1})
        self.assertEqual(sum(m.get("n", 0) for m in msgs), 5)
        self.assertGreaterEqual(kb.closed, 1)
        self.assertIsNone(svc._task)

    def test_unsupported(self):
        ws = FakeWS()
        svc = KeyRateService(FakeHub(), base.KeyboardBackend())

        async def go():
            svc.subscribe(ws, True)
            await asyncio.sleep(0.05)
            svc.stop()
        run(go())
        self.assertEqual(json.loads(ws.sent[0]), {"type": "keys", "available": False, "error": "unsupported",
                                                  "devices": 0})


# ====================================================================== sóng âm
class VizServiceTest(unittest.TestCase):
    def test_streams_bands_from_capture(self):
        n = viz_mod.HOP * 6
        tone = array.array("h", [int(12000 * math.sin(2 * math.pi * 440 * i / viz_mod.RATE)) for i in range(n)])
        cap = FakeCapture(tone.tobytes())
        hub = FakeHub()
        hub.audio = type("A", (), {"state": {"output": "spk"}})()
        svc = VizService(hub, cap)
        ws = FakeWS()

        async def go():
            svc.subscribe(ws, True)
            await asyncio.sleep(0.1)
            svc.stop()
        run(go())
        frames = [json.loads(t) for t in ws.sent]
        self.assertTrue(frames)
        self.assertTrue(all(len(f["bands"]) == viz_mod.BANDS for f in frames))
        self.assertTrue(any(max(f["bands"]) > 50 for f in frames))
        self.assertTrue(cap.streams[0].closed)

    def test_no_capture_sends_nothing(self):
        ws = FakeWS()
        svc = VizService(FakeHub(), base.AudioCaptureBackend())

        async def go():
            svc.subscribe(ws, True)
            await asyncio.sleep(0.05)
        run(go())
        self.assertEqual(ws.sent, [])


# ====================================================================== hub
class HubTest(unittest.TestCase):
    def make(self, **flags):
        argv = ["--name", "Box"] + [a for k, v in flags.items() if v for a in ["--" + k.replace("_", "-")]]
        platform = FakePlatform([player("a", "Spotify", "playing", "Song", length=100.0, pos=5.0)])
        return Hub(ssc_server.parse_args(argv), platform)

    def cmd(self, hub, action, value=None):
        ws = FakeWS()
        run(hub.run_command(ws, {"type": "cmd", "id": "x1", "action": action, "value": value}))
        return json.loads(ws.sent[-1])

    def test_dispatch_routes_and_acks(self):
        hub = self.make(dry_run=True)
        cases = [
            ("audio.setVolume", 30, None), ("audio.setVolume", "x", "bad-value"), ("audio.toggleMute", None, None),
            ("audio.toggleMic", None, None), ("audio.setOutput", "hp", None), ("audio.setOutput", "z", "unknown-output"),
            ("audio.setBrightness", 10, None), ("audio.nope", None, "unknown-action"),
            ("media.next", None, None), ("media.seek", 12, None), ("media.bogus", None, "unknown-action"),
            ("media.selectSource", "nope", "unknown-source"),
            ("system.lock", None, None), ("system.power", "sleep", "unknown-action"),
            ("system.screenshot", None, "unsupported"), ("system.fullscreen", None, "unsupported"),
            ("app.launch", "browser", None), ("app.launch", "x", "unknown-app"),
            ("timer.start", 60, None), ("timer.addSec", 60, None), ("timer.pause", None, None),
            ("timer.resume", None, None), ("timer.reset", None, None), ("timer.setOnDone", "stopMedia", None),
            ("timer.setOnDone", "sleep", "bad-value"), ("timer.setOnDone", "shutdown", "bad-value"), ("timer.setFade", False, None),
            ("timer.skip", None, "not-pomodoro"), ("timer.setAutoStart", True, "not-pomodoro"),
            ("timer.pomodoro", {"focusSec": 1}, "bad-value"),
            ("timer.pomodoro", {"focusSec": 1500, "shortSec": 300, "longSec": 900}, None),
            ("timer.setAutoStart", False, None), ("timer.skip", None, None), ("timer.reset", None, None),
            ("meetings.refresh", None, "unknown-action"), ("meetings.signIn", None, "unknown-action"),
            ("nope", None, "unknown-action"),
        ]
        for action, value, err in cases:
            with self.subTest(action=action, value=value):
                ack = self.cmd(hub, action, value)
                self.assertEqual(ack, {"type": "ack", "id": "x1", "ok": err is None, "error": err})
        self.assertEqual(hub.platform.media.calls, [("a", "next", None), ("a", "seek", 12)])
        self.assertEqual(hub.platform.system.calls, [])  # dry-run
        self.assertEqual(hub.audio.backend.calls[0], ("set_volume", 30))
        self.assertEqual(hub.timer.on_done, "stopMedia")

    def test_backend_exception_becomes_error_ack(self):
        hub = self.make()

        async def boom():
            raise RuntimeError("loginctl lỗi (1)")
        hub.platform.system.lock = boom
        self.assertEqual(self.cmd(hub, "system.lock")["error"], "loginctl lỗi (1)")

    def test_snapshot(self):
        hub = self.make()
        ws = FakeWS()
        run(hub.snapshot(ws))
        types = [json.loads(t)["type"] for t in ws.sent]
        self.assertEqual(types, ["hello", "stats", "media", "audio", "timer"])
        self.assertEqual(json.loads(ws.sent[0]), {"type": "hello", "host": "Box", "protocol": 1})

    def test_generic_platform_never_crashes(self):
        hub = Hub(ssc_server.parse_args([]), base.Platform())
        for action, value in [("audio.setVolume", 5), ("audio.toggleMute", None), ("audio.setOutput", "x"),
                              ("media.playPause", None), ("system.lock", None),
                              ("app.launch", "browser"), ("system.screenshot", None)]:
            with self.subTest(action=action):
                self.assertEqual(self.cmd(hub, action, value)["error"], "unsupported")
        ws = FakeWS()
        run(hub.snapshot(ws))
        self.assertEqual([json.loads(t)["type"] for t in ws.sent], ["hello", "stats", "media", "timer"])


    def test_dead_client_does_not_block_broadcast(self):
        """Client không đọc nữa (điện thoại ngủ, adb reverse vẫn giữ TCP): broadcast không được treo mãi —
        client đó bị cắt sau SEND_TIMEOUT, client còn sống vẫn nhận đủ."""
        hub = self.make()
        alive = FakeWS()

        async def scenario():
            async def on_conn(reader, writer):
                conns.put_nowait(ws_mod.WebSocket(reader, writer, "dead"))

            conns = asyncio.Queue()
            server = await asyncio.start_server(on_conn, "127.0.0.1", 0)
            port = server.sockets[0].getsockname()[1]
            _r, w = await asyncio.open_connection("127.0.0.1", port)  # không bao giờ đọc
            dead = await conns.get()
            hub.clients.update({dead, alive})
            big = {"type": "stats", "pad": "x" * 200000}
            loop = asyncio.get_running_loop()
            t0 = loop.time()
            for _ in range(200):  # đủ để lấp đầy bộ đệm socket của client chết
                await hub.broadcast(big)
                if dead not in hub.clients:
                    break
            elapsed = loop.time() - t0
            w.close()
            server.close()
            return dead, elapsed

        old = ws_mod.SEND_TIMEOUT
        ws_mod.SEND_TIMEOUT = 0.3
        try:
            dead, elapsed = run(asyncio.wait_for(scenario(), 10))
        finally:
            ws_mod.SEND_TIMEOUT = old
        self.assertNotIn(dead, hub.clients)
        self.assertTrue(dead.closed)
        self.assertIn(alive, hub.clients)
        self.assertLess(elapsed, 5)
        self.assertGreater(len(alive.sent), 0)

    def test_removed_cli_flags(self):
        for flag in ("--allow-power", "--no-keys", "--ms-client-id=x", "--ms-tenant=x", "--meetings-interval=60"):
            with self.subTest(flag=flag), self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                ssc_server.parse_args([flag])


if __name__ == "__main__":
    unittest.main()
