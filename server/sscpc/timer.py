"""timer.py — hẹn giờ chạy Ở PC (để máy vẫn ngủ/tắt đúng giờ dù điện thoại mất kết nối).

- Giảm dần âm lượng trong 5 phút cuối (nếu bật). Người dùng tự chỉnh âm lượng giữa chừng → ngừng giảm.
- Hết giờ: bell → chuông, giữ trạng thái "done" tới khi reset;
           stopMedia → dừng mọi trình phát; sleep / shutdown → ngủ / tắt máy (cần --allow-power).
"""
import asyncio
import logging

log = logging.getLogger("ssc.timer")

FADE_SEC = 300
ON_DONE = ("bell", "stopMedia", "sleep", "shutdown")


class TimerService:
    def __init__(self, hub):
        self.hub = hub
        self.state = "idle"
        self.duration = 1800
        self.remaining = 1800.0  # khi không chạy
        self.ends_at = 0.0  # loop.time() khi đang chạy
        self.on_done = "bell"
        self.fade = True
        self._task = None
        self._fade_base = None  # âm lượng gốc khi bắt đầu giảm
        self._fade_last = None  # giá trị âm lượng mình vừa đặt
        self._fade_off = False  # người dùng đã tự chỉnh → ngừng giảm

    # ------------------------------------------------------------ trạng thái
    def _now(self):
        return asyncio.get_running_loop().time()

    def remaining_now(self):
        if self.state == "running":
            return max(0.0, self.ends_at - self._now())
        return max(0.0, self.remaining)

    def msg(self):
        return {
            "type": "timer",
            "state": self.state,
            "durationSec": int(self.duration),
            "remainingSec": round(self.remaining_now(), 1),
            "onDone": self.on_done,
            "fadeVolume": self.fade,
        }

    async def emit(self):
        await self.hub.broadcast(self.msg())

    # ------------------------------------------------------------ lệnh
    async def start(self, sec):
        if not isinstance(sec, (int, float)) or sec <= 0:
            return "bad-value"
        await self._restore_volume()
        self.duration = int(round(sec))
        self.ends_at = self._now() + self.duration
        self.state = "running"
        self._ensure_task()
        await self.emit()
        return None

    async def pause(self):
        if self.state != "running":
            return "not-running"
        self.remaining = self.remaining_now()
        self.state = "paused"
        await self._restore_volume()
        await self.emit()
        return None

    async def resume(self):
        if self.state != "paused":
            return "not-paused"
        self.ends_at = self._now() + self.remaining
        self.state = "running"
        self._ensure_task()
        await self.emit()
        return None

    async def reset(self):
        self.state = "idle"
        self.remaining = float(self.duration)
        await self._restore_volume()
        await self.emit()
        return None

    async def add_sec(self, sec):
        if not isinstance(sec, (int, float)):
            return "bad-value"
        if self.state not in ("running", "paused"):
            return "not-running"
        self.duration += int(sec)
        if self.state == "running":
            self.ends_at += sec
        else:
            self.remaining += sec
        await self.emit()
        return None

    async def set_on_done(self, v):
        if v not in ON_DONE:
            return "bad-value"
        self.on_done = v
        await self.emit()
        return None

    async def set_fade(self, on):
        self.fade = bool(on)
        if not self.fade:
            await self._restore_volume()
        await self.emit()
        return None

    # ------------------------------------------------------------ vòng đếm
    def _ensure_task(self):
        if not self._task or self._task.done():
            self._task = asyncio.create_task(self._loop())

    async def _loop(self):
        n = 0
        while self.state == "running":
            rem = self.remaining_now()
            if rem <= 0:
                await self._done()
                return
            await self._step_fade(rem)
            n += 1
            if n % 5 == 0:
                await self.emit()
            await asyncio.sleep(min(1.0, rem))

    async def _step_fade(self, rem):
        if not self.fade or self._fade_off or rem > FADE_SEC:
            return
        audio = self.hub.audio
        if self._fade_base is None:
            self._fade_base = audio.volume
            self._fade_last = audio.volume
        elif audio.volume != self._fade_last:
            log.info("Âm lượng bị chỉnh tay (%s) → ngừng giảm dần", audio.volume)
            self._fade_off = True
            self._fade_base = None
            return
        target = int(round(self._fade_base * rem / FADE_SEC))
        if target != self._fade_last:
            self._fade_last = target
            await audio.set_volume(target)
            await audio.refresh()

    async def _restore_volume(self):
        base = self._fade_base
        self._fade_base = self._fade_last = None
        self._fade_off = False
        if base is not None:
            await self.hub.audio.set_volume(base)
            await self.hub.audio.refresh()

    async def _done(self):
        self.state = "done"
        self.remaining = 0.0
        await self._restore_volume()
        await self.emit()
        log.info("Hết giờ → %s", self.on_done)
        if self.on_done == "bell":
            asyncio.create_task(self.hub.system.bell())
            return
        if self.on_done == "stopMedia":
            await self.hub.media.pause_all()
        else:
            await self.hub.media.pause_all()
            await self.hub.system.power(self.on_done)
        await asyncio.sleep(4)
        if self.state == "done":
            await self.reset()
