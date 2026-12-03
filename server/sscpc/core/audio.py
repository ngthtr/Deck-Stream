"""audio.py — dịch vụ âm thanh + độ sáng (không phụ thuộc hệ điều hành).

Giữ message "audio" gần nhất, kiểm tra giá trị lệnh từ điện thoại, gom sự kiện thay đổi rồi
làm mới. Việc đọc / đặt thật do backend của hệ điều hành làm (sscpc.platform.*: AudioBackend,
BrightnessBackend).
"""
import asyncio
import logging

from ..platform.base import Unsupported

log = logging.getLogger("ssc.audio")

DEBOUNCE_SEC = 0.12  # gom sự kiện thay đổi liên tiếp
PERIODIC_SEC = 10  # làm mới định kỳ (phòng khi backend bỏ sót sự kiện)


class AudioService:
    def __init__(self, hub, backend, brightness):
        self.hub = hub
        self.backend = backend
        self.brightness = brightness
        self.state = None  # message "audio" gần nhất đã gửi
        self._refresh_lock = asyncio.Lock()
        self._unsupported = False

    # ------------------------------------------------------------ đọc trạng thái
    async def read(self) -> dict:
        st = await self.backend.read()
        return {
            "type": "audio",
            "volume": st["volume"],
            "muted": st["muted"],
            "brightness": self.brightness.get(),
            "micMuted": st["micMuted"],
            "output": st["output"],
            "outputs": st["outputs"],
        }

    async def refresh(self, force=False):
        async with self._refresh_lock:
            try:
                new = await self.read()
            except Unsupported:
                if not self._unsupported:
                    self._unsupported = True
                    log.info("Âm thanh: chưa hỗ trợ trên hệ điều hành này")
                return
            except Exception as e:  # backend lỗi → giữ trạng thái cũ
                log.warning("Không đọc được âm thanh: %s", e)
                return
            if force or new != self.state:
                self.state = new
                await self.hub.broadcast(new)

    @property
    def volume(self) -> int:
        return self.state["volume"] if self.state else 0

    # ------------------------------------------------------------ lệnh
    async def set_volume(self, v):
        if not isinstance(v, (int, float)):
            return "bad-value"
        v = max(0, min(100, int(round(v))))
        await self.backend.set_volume(v)
        if v > 0 and self.state and self.state["muted"]:
            await self.backend.set_muted(False)
        return None

    async def toggle_mute(self):
        await self.backend.toggle_mute()

    async def toggle_mic(self):
        return await self.backend.toggle_mic()

    async def set_output(self, oid):
        return await self.backend.set_output(oid)

    async def set_brightness(self, v):
        if not isinstance(v, (int, float)):
            return "bad-value"
        return await self.brightness.set(v)

    # ------------------------------------------------------------ theo dõi thay đổi
    async def watch(self):
        """Nghe sự kiện thay đổi của backend, gom 120ms rồi làm mới; kèm làm mới định kỳ 10 giây."""
        await self.brightness.init()
        pending = asyncio.Event()

        async def debounced():
            while True:
                await pending.wait()
                await asyncio.sleep(DEBOUNCE_SEC)
                pending.clear()
                await self.refresh()

        async def periodic():
            while True:
                await asyncio.sleep(PERIODIC_SEC)
                await self.refresh(force=True)

        tasks = [asyncio.create_task(debounced()), asyncio.create_task(periodic())]
        try:
            await self.backend.watch_changes(pending.set)
        finally:
            for t in tasks:
                t.cancel()
