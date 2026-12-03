"""keys.py (Linux) — đếm số lần nhấn phím bằng evdev (/dev/input/event*), thư viện chuẩn,
chạy được cả trên Wayland lẫn X11.

Cần quyền đọc thiết bị: thêm tài khoản vào nhóm `input` (sudo usermod -aG input $USER, rồi đăng xuất
/ đăng nhập lại). Lưu ý: nhóm này cho MỌI chương trình của tài khoản đọc được bàn phím.

Đếm: sự kiện EV_KEY nhấn xuống (value 1, không tính giữ phím tự lặp); bỏ phím bổ trợ
(Shift/Ctrl/Alt/Super/CapsLock) và nút chuột; mã ≥ 0x100 (nút chuột, gamepad) không tính.
KHÔNG giữ lại mã phím nào — chỉ cộng dồn số lần.
"""
import asyncio
import errno
import logging
import os
import struct

from ..base import KeyboardBackend

log = logging.getLogger("ssc.keys")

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


def find_keyboards(devices_file="/proc/bus/input/devices"):
    """Đường dẫn /dev/input/eventN của các bàn phím thật (có EV_KEY + EV_REP, handler kbd)."""
    out = []
    try:
        with open(devices_file) as f:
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


def count_presses(data):
    """Bytes input_event (bội số _EVENT.size) → số lần nhấn phím đáng tính."""
    n = 0
    for _s, _us, typ, code, value in _EVENT.iter_unpack(data):
        if typ == EV_KEY and value == 1 and code < 0x100 and code not in _MODIFIERS:
            n += 1
    return n


class EvdevKeyboard(KeyboardBackend):
    no_access_hint = ("không có quyền đọc bàn phím — chạy "
                      "`sudo usermod -aG input $USER` rồi đăng nhập lại (xem README)")

    def __init__(self):
        self._fds = {}  # path → fd
        self._partial = {}  # fd → bytes dở dang
        self._on_keys = None

    def open(self, loop, on_keys):
        self._on_keys = on_keys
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
        n = count_presses(data[:end])
        if n and self._on_keys:
            self._on_keys(n)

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

    def close_all(self):
        for p in list(self._fds):
            self._close(p)
