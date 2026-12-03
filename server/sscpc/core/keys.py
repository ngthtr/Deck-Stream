"""keys.py — đếm SỐ LẦN gõ phím trên PC cho hiệu ứng "tốc độ gõ" ở trang Điều khiển.

Quyền riêng tư: chỉ đếm số lần nhấn trong mỗi 50 ms; KHÔNG ghi nhận, lưu hay gửi phím nào được
nhấn. Chỉ đọc bàn phím khi có điện thoại đăng ký (cmd keys.subscribe true — trang Điều khiển đang
hiển thị); hết người đăng ký thì đóng thiết bị sau LINGER_SEC.

Phần này (chung mọi hệ điều hành) lo đăng ký / nhịp gửi / trạng thái; việc mở bàn phím và đếm
do KeyboardBackend của hệ điều hành làm (Linux: evdev — sscpc.platform.linux.keys).

Gửi (chỉ cho điện thoại đã đăng ký):
    {"type":"keys","available":true,"error":null,"devices":1}   khi đăng ký / trạng thái đổi
    {"type":"keys","n":3}                                     mỗi 50 ms có ít nhất 1 lần nhấn
"""
import asyncio
import json
import logging
import time

from .ws import WSClosed

log = logging.getLogger("ssc.keys")

FLUSH_SEC = 0.05  # 20 bản tin/giây khi đang gõ — mốc phím chính xác hơn cho hiệu ứng
RESCAN_SEC = 5.0  # cắm / rút bàn phím (bàn phím không dây ngủ dậy) → quét lại
LINGER_SEC = 5.0


class KeyRateService:
    def __init__(self, hub, backend):
        self.hub = hub
        self.backend = backend
        self.subs = set()
        self._count = 0
        self._task = None
        self._stop_at = None
        self._status = None  # (available, error, devices)
        self._closing = False

    # ------------------------------------------------------------ đăng ký
    def subscribe(self, ws, on):
        if on:
            self.subs.add(ws)
            if self._status is not None:
                asyncio.ensure_future(self._send_to(ws, self._status_msg()))
        else:
            self.subs.discard(ws)
        self._sync()

    def drop(self, ws):
        self.subs.discard(ws)
        self._sync()

    def _sync(self):
        if self.subs:
            self._stop_at = None
            if self._task is None or self._task.done():
                self._task = asyncio.ensure_future(self._run())
        elif self._task is not None and self._stop_at is None:
            self._stop_at = time.monotonic() + LINGER_SEC

    def stop(self):
        self._closing = True
        if self._task is not None:
            self._task.cancel()
            self._task = None
        self._close_all()

    # ------------------------------------------------------------ đọc thiết bị
    async def _run(self):
        loop = asyncio.get_running_loop()
        self._status = None
        log.info("Bắt đầu đếm tốc độ gõ phím (chỉ đếm, không ghi phím)")
        try:
            next_scan = 0.0
            while True:
                if not self.subs and self._stop_at is not None and time.monotonic() >= self._stop_at:
                    break
                now = time.monotonic()
                if now >= next_scan:
                    next_scan = now + RESCAN_SEC
                    await self._set_status(*self._open(loop))
                if self._count:
                    n, self._count = self._count, 0
                    await self._send({"type": "keys", "n": n})
                await asyncio.sleep(FLUSH_SEC)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Đếm phím lỗi")
        finally:
            self._close_all()
            self._task = None
            self._stop_at = None
            log.info("Dừng đếm phím")
            if self.subs and not self._closing:
                loop.call_soon(self._sync)

    def _open(self, loop):
        """Mở bàn phím mới, đóng cái đã rút. → (available, error, số thiết bị)"""
        return self.backend.open(loop, self._on_keys)

    def _on_keys(self, n):
        self._count += n

    def _close_all(self):
        self.backend.close_all()
        self._count = 0

    # ------------------------------------------------------------ gửi
    def _status_msg(self):
        available, error, devices = self._status
        return {"type": "keys", "available": available, "error": error, "devices": devices}

    async def _set_status(self, available, error, devices):
        st = (available, error, devices)
        if st == self._status:
            return
        if self._status is None or self._status[1] != error:
            if error == "no-access":
                log.warning("Tốc độ gõ: %s", self.backend.no_access_hint)
            elif error == "no-keyboard":
                log.info("Tốc độ gõ: không thấy bàn phím")
            elif error == "unsupported":
                log.info("Tốc độ gõ: chưa hỗ trợ trên hệ điều hành này")
            elif available:
                log.info("Tốc độ gõ: đang đọc %d bàn phím", devices)
        self._status = st
        await self._send(self._status_msg())

    async def _send_to(self, ws, msg):
        try:
            await ws.send(json.dumps(msg, separators=(",", ":")))
        except WSClosed:
            self.subs.discard(ws)

    async def _send(self, msg):
        data = json.dumps(msg, separators=(",", ":"))
        for ws in list(self.subs):
            try:
                await ws.send(data)
            except WSClosed:
                self.subs.discard(ws)
