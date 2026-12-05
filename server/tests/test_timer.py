"""Test hẹn giờ ở PC: pomodoro (chu kỳ pha, chuông, tự chạy / chờ, kết thúc phiên)."""
import asyncio
import unittest

from fakes import FakeHub

from sscpc.core.timer import TimerService, next_phase, parse_pomodoro

CFG = {"focusSec": 1500, "shortSec": 300, "longSec": 900, "rounds": 2, "autoStart": True}


class FakeSystem:
    def __init__(self):
        self.bells = 0

    async def bell(self, times=3):
        self.bells += 1


class FakeAudioSvc:
    volume = 50

    async def set_volume(self, v):
        self.volume = v

    async def refresh(self):
        pass


def make():
    hub = FakeHub()
    hub.system = FakeSystem()
    hub.audio = FakeAudioSvc()
    return hub, TimerService(hub)


async def finish_phase(t):
    """Cho pha hiện tại hết ngay rồi chờ vòng đếm xử lý."""
    t.ends_at = t._now() + 0.02
    for _ in range(50):
        await asyncio.sleep(0.02)
        if t.ends_at - t._now() > 1 or t.state != "running":
            return
    raise AssertionError("pha không kết thúc")


class PomodoroPureTest(unittest.TestCase):
    def test_next_phase_cycle(self):
        seq, cur = [], ("focus", 1)
        for _ in range(6):
            cur = next_phase(cur[0], cur[1], 2)
            seq.append(cur)
        self.assertEqual(seq, [("short", 1), ("focus", 2), ("long", 2), ("focus", 1), ("short", 1), ("focus", 2)])

    def test_parse(self):
        self.assertEqual(parse_pomodoro({"focusSec": 1500.4, "shortSec": 300, "longSec": 900}),
                         {"focusSec": 1500, "shortSec": 300, "longSec": 900, "rounds": 4, "autoStart": True})
        for bad in (None, 5, {}, dict(CFG, focusSec=10), dict(CFG, longSec=99999), dict(CFG, rounds=0),
                    dict(CFG, rounds=2.5), dict(CFG, rounds=True), dict(CFG, autoStart="yes"), dict(CFG, shortSec="300")):
            with self.subTest(bad=bad):
                self.assertIsNone(parse_pomodoro(bad))


class PomodoroServiceTest(unittest.TestCase):
    def test_auto_cycle_rings_and_advances(self):
        async def go():
            hub, t = make()
            self.assertEqual(await t.pomodoro(CFG), None)
            m = t.msg()
            self.assertEqual((m["state"], m["durationSec"]), ("running", 1500))
            self.assertEqual(m["pomodoro"], dict(CFG, phase="focus", round=1))
            await finish_phase(t)
            self.assertEqual((t.state, t.pomo["phase"], t.pomo["round"], t.duration), ("running", "short", 1, 300))
            await finish_phase(t)
            self.assertEqual((t.pomo["phase"], t.pomo["round"]), ("focus", 2))
            await finish_phase(t)
            self.assertEqual((t.pomo["phase"], t.duration), ("long", 900))
            await asyncio.sleep(0)  # cho các task chuông chạy
            self.assertEqual(hub.system.bells, 3)
            await t.reset()
        asyncio.run(go())

    def test_manual_waits_then_skip(self):
        async def go():
            hub, t = make()
            await t.pomodoro(dict(CFG, autoStart=False))
            await finish_phase(t)
            self.assertEqual((t.state, t.pomo["phase"], t.remaining_now()), ("done", "focus", 0))
            self.assertIsNone(await t.skip())
            self.assertEqual((t.state, t.pomo["phase"], t.duration), ("running", "short", 300))
            self.assertIsNone(await t.set_auto_start(True))
            self.assertTrue(t.msg()["pomodoro"]["autoStart"])
            await t.reset()
        asyncio.run(go())

    def test_skip_while_paused_and_errors(self):
        async def go():
            hub, t = make()
            self.assertEqual(await t.skip(), "not-pomodoro")
            self.assertEqual(await t.set_auto_start(True), "not-pomodoro")
            self.assertEqual(await t.pomodoro({"focusSec": 5}), "bad-value")
            await t.pomodoro(CFG)
            await t.pause()
            self.assertIsNone(await t.skip())
            self.assertEqual((t.state, t.pomo["phase"]), ("running", "short"))
            self.assertEqual(await t.set_auto_start("x"), "bad-value")
            await t.reset()
        asyncio.run(go())

    def test_reset_and_start_end_session_and_restore_duration(self):
        async def go():
            hub, t = make()
            await t.start(600)
            await t.reset()
            await t.pomodoro(CFG)
            await t.reset()
            m = t.msg()
            self.assertEqual((m["state"], m["durationSec"], m["remainingSec"], m["pomodoro"]), ("idle", 600, 600, None))
            await t.pomodoro(CFG)
            await t.start(120)
            self.assertEqual((t.msg()["pomodoro"], t.duration), (None, 120))
            await t.reset()
        asyncio.run(go())

    def test_no_volume_fade_during_pomodoro(self):
        async def go():
            hub, t = make()
            await t.pomodoro(dict(CFG, shortSec=60))
            await t.skip()  # nghỉ ngắn 60 s: nằm trong 5 phút cuối
            await asyncio.sleep(0.05)
            self.assertEqual(hub.audio.volume, 50)
            await t.reset()
        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
