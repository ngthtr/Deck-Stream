"""keys.py — đếm SỐ LẦN gõ phím trên PC cho hiệu ứng "tốc độ gõ" ở trang Điều khiển.

Quyền riêng tư: chỉ đếm số lần nhấn trong mỗi 50 ms; KHÔNG ghi nhận, lưu hay gửi phím nào được
nhấn. Chỉ đọc bàn phím khi có điện thoại đăng ký (cmd keys.subscribe true — trang Điều khiển đang
hiển thị); hết người đăng ký thì đóng thiết bị sau LINGER_SEC. Tắt hẳn: chạy server với --no-keys.

Đọc thẳng /dev/input/event* (evdev) bằng thư viện chuẩn, chạy được cả trên Wayland lẫn X11.
Cần quyền đọc thiết bị: thêm tài khoản vào nhóm `input` (sudo usermod -aG input $USER, rồi đăng xuất
/ đăng nhập lại). Lưu ý: nhóm này cho MỌI chương trình của tài khoản đọc được bàn phím.

Gửi (chỉ cho điện thoại đã đăng ký):
    {"type":"keys","available":true,"error":null,"devices":1}   khi đăng ký / trạng thái đổi
    {"type":"keys","n":3}                                     mỗi 50 ms có ít nhất 1 lần nhấn
Đếm: sự kiện EV_KEY nhấn xuống (value 1, không tính giữ phím tự lặp); bỏ phím bổ trợ
(Shift/Ctrl/Alt/Super/CapsLock) và nút chuột; mã ≥ 0x100 (nút chuột, gamepad) không tính.
"""
import asyncio
import errno
import json
import logging
import os
import struct
import time

from .ws import WSClosed

log = logging.getLogger("ssc.keys")

FLUSH_SEC = 0.05  # 20 bản tin/giây khi đang gõ — mốc phím chính xác hơn cho hiệu ứng
RESCAN_SEC = 5.0  # cắm / rút bàn phím (bàn phím không dây ngủ dậy) → quét lại
LINGER_SEC = 5.0

EV_KEY = 0x01
EV_REP = 0x14
_EVENT = struct.Struct("llHHi")  # struct input_event: timeval + type + code + value
_MODIFIERS = {
    29, 97,  # Ctrl
    42, 54,  # Shift
    56, 100,  # Alt
    125, 126,  # Super
    58,  # CapsLock
}


def find_keyboards():
    """Đường dẫn /dev/input/eventN của các bàn phím thật (có EV_KEY + EV_REP, handler kbd)."""
    out = []
    try:
        with open("/proc/bus/input/devices") as f:
            blocks = f.read().split("\n\n")
    except OSError:
        return out
    for b in blocks:
        ev = 0
        handlers = []
        for line in b.splitlines():
            if line.startswith("B: EV="):
                try:
                    ev = int(line[6:].strip(), 16)
                except ValueError:
                    ev = 0
            elif line.startswith("H: Handlers="):
                handlers = line[12:].split()
        if not (ev & (1 << EV_KEY) and ev & (1 << EV_REP) and "kbd" in handlers):
            continue
        for h in handlers:
            if h.startswith("event"):
                out.append("/dev/input/" + h)
    return out


class KeyRateService:
    def __init__(self, hub, enabled=True):
        self.hub = hub
        self.enabled = enabled
        self.subs = set()
        self._fds = {}  # path → fd
        self._count = 0
        self._partial = {}  # fd → bytes dở dang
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
        if self.enabled:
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
            if self.enabled:
                log.info("Dừng đếm phím")
            if self.subs and not self._closing:
                loop.call_soon(self._sync)

    def _open(self, loop):
        """Mở bàn phím mới, đóng cái đã rút. → (available, error, số thiết bị)"""
        if not self.enabled:
            return False, "disabled", 0
        paths = find_keyboards()
        for p in list(self._fds):
            if p not in paths:
                self._close(p)
        denied = 0
        for p in paths:
            if p in self._fds:
                continue
            try:
                fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC)
            except PermissionError:
                denied += 1
                continue
            except OSError as e:
                log.debug("Không mở được %s: %s", p, e)
                continue
            self._fds[p] = fd
            loop.add_reader(fd, self._on_readable, p, fd)
        if self._fds:
            return True, None, len(self._fds)
        if denied:
            return False, "no-access", 0
        return False, "no-keyboard", 0

    def _on_readable(self, path, fd):
        try:
            data = os.read(fd, _EVENT.size * 64)
        except BlockingIOError:
            return
        except OSError as e:
            if e.errno in (errno.ENODEV, errno.EIO, errno.EBADF):  # bàn phím bị rút
                self._close(path)
            return
        if not data:
            self._close(path)
            return
        data = self._partial.pop(fd, b"") + data
        end = len(data) - len(data) % _EVENT.size
        if end < len(data):
            self._partial[fd] = data[end:]
        n = 0
        for _s, _us, typ, code, value in _EVENT.iter_unpack(data[:end]):
            if typ == EV_KEY and value == 1 and code < 0x100 and code not in _MODIFIERS:
                n += 1
        self._count += n

    def _close(self, path):
        fd = self._fds.pop(path, None)
        if fd is None:
            return
        try:
            asyncio.get_running_loop().remove_reader(fd)
        except RuntimeError:
            pass
        self._partial.pop(fd, None)
        try:
            os.close(fd)
        except OSError:
            pass

    def _close_all(self):
        for p in list(self._fds):
            self._close(p)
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
                log.warning("Tốc độ gõ: không có quyền đọc bàn phím — chạy "
                            "`sudo usermod -aG input $USER` rồi đăng nhập lại (xem README)")
            elif error == "no-keyboard":
                log.info("Tốc độ gõ: không thấy bàn phím")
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
