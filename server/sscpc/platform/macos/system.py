"""system.py (macOS) — khoá máy, mở trình duyệt mặc định, chụp màn hình, toàn màn hình, chuông.
Chỉ dùng thư viện chuẩn (ctypes) và lệnh có sẵn của macOS (open, screencapture, afplay, pmset).

Cố ý KHÔNG có ngủ / khởi động lại / tắt máy (xem sscpc.core.system).

- Khoá máy: SACLockScreenImmediate (login.framework — đúng phím tắt Ctrl+Cmd+Q, khoá ngay không ngủ);
  dự phòng `pmset displaysleepnow`.
- Trình duyệt: đọc ứng dụng mặc định cho giao thức https qua CoreServices (`LSCopyDefaultHandlerForURLScheme`)
  rồi mở bằng `open -b <bundle_id>` (mở / đưa cửa sổ trình duyệt lên, không ép tab trắng).
- Chụp màn hình: `screencapture -x <thư mục ảnh chụp mặc định>/Screenshot …png`.
- Toàn màn hình: giả lập Ctrl+Cmd+F cho cửa sổ đang mở qua CoreGraphics (`CGEventCreateKeyboardEvent`);
  gắn thẻ INJECTED_TAG để keys.py không đếm vào tốc độ gõ.
- Chuông hết giờ: `afplay /System/Library/Sounds/Glass.aiff`.
"""
import asyncio
import datetime as _dt
import logging
import os
import subprocess

from ..base import SystemBackend, Unsupported
from ..common import run
from ._mac import INJECTED_TAG, IS_MACOS, cf_lib, cfstr_to_py, load_lib, py_to_cfstr

log = logging.getLogger("ssc.system")

_LOGIN_FW = "/System/Library/PrivateFrameworks/login.framework/Versions/Current/login"
_CORESERVICES_FW = "/System/Library/Frameworks/CoreServices.framework/CoreServices"
_BELL_SOUNDS = ("/System/Library/Sounds/Glass.aiff", "/System/Library/Sounds/Ping.aiff")

_KEY_F = 3
_FLAG_CTRL = 1 << 18   # kCGEventFlagMaskControl
_FLAG_CMD = 1 << 20    # kCGEventFlagMaskCommand
_FIELD_USER_DATA = 42  # kCGEventSourceUserData
_HID_TAP = 0           # kCGHIDEventTap


def default_browser_bundle():
    """→ bundle ID của trình duyệt mặc định cho https (vd. 'com.apple.Safari') | None."""
    if not IS_MACOS:
        return None
    import ctypes

    cs = load_lib("CoreServices", _CORESERVICES_FW)
    cf = cf_lib()
    if cs is None or cf is None or not hasattr(cs, "LSCopyDefaultHandlerForURLScheme"):
        return None
    cs.LSCopyDefaultHandlerForURLScheme.argtypes = [ctypes.c_void_p]
    cs.LSCopyDefaultHandlerForURLScheme.restype = ctypes.c_void_p
    scheme = py_to_cfstr("https")
    if not scheme:
        return None
    try:
        handler = cs.LSCopyDefaultHandlerForURLScheme(scheme)
    finally:
        cf.CFRelease(scheme)
    return cfstr_to_py(handler) or None


def screenshot_path(base_dir=None, now=None):
    """→ đường dẫn file PNG chụp màn hình theo quy ước macOS."""
    folder = base_dir or os.path.join(os.path.expanduser("~"), "Desktop")
    ts = (now or _dt.datetime.now()).strftime("%Y-%m-%d at %H.%M.%S")
    path = os.path.join(folder, "Screenshot %s.png" % ts)
    if not os.path.exists(path):
        return path
    for i in range(2, 100):
        cand = os.path.join(folder, "Screenshot %s (%d).png" % (ts, i))
        if not os.path.exists(cand):
            return cand
    return path


def _screenshot_dir():
    """Thư mục lưu ảnh chụp mà người dùng cấu hình (com.apple.screencapture location), mặc định ~/Desktop."""
    try:
        r = subprocess.run(["defaults", "read", "com.apple.screencapture", "location"],
                           capture_output=True, text=True, timeout=2)
        if r.returncode == 0:
            p = os.path.expanduser(r.stdout.strip())
            if p and os.path.isdir(p):
                return p
    except (OSError, subprocess.SubprocessError):
        pass
    return os.path.join(os.path.expanduser("~"), "Desktop")


def _post_fullscreen_key():
    """Gửi tổ hợp Ctrl+Cmd+F qua CoreGraphics, gắn thẻ INJECTED_TAG để keys.py bỏ qua."""
    import ctypes

    cg = load_lib("CoreGraphics")
    cf = cf_lib()
    if cg is None or cf is None:
        raise Unsupported()
    cg.CGEventCreateKeyboardEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint16, ctypes.c_bool]
    cg.CGEventCreateKeyboardEvent.restype = ctypes.c_void_p
    cg.CGEventSetFlags.argtypes = [ctypes.c_void_p, ctypes.c_uint64]
    cg.CGEventSetIntegerValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int64]
    cg.CGEventPost.argtypes = [ctypes.c_uint32, ctypes.c_void_p]

    flags = _FLAG_CTRL | _FLAG_CMD
    for down in (True, False):
        ev = cg.CGEventCreateKeyboardEvent(None, _KEY_F, down)
        if not ev:
            raise RuntimeError("CGEventCreateKeyboardEvent lỗi")
        try:
            cg.CGEventSetFlags(ev, flags)
            cg.CGEventSetIntegerValueField(ev, _FIELD_USER_DATA, INJECTED_TAG)
            cg.CGEventPost(_HID_TAP, ev)
        finally:
            cf.CFRelease(ev)


class MacSystem(SystemBackend):
    def __init__(self):
        self._browser = None

    def describe(self, action):
        if not IS_MACOS:
            return None
        if action == "lock":
            return "SACLockScreenImmediate"
        if action == "browser":
            if self._browser is None:
                self._browser = default_browser_bundle() or ""
            return ("open -b " + self._browser) if self._browser else "open about:blank"
        return None

    async def lock(self):
        if not IS_MACOS:
            raise Unsupported()
        login_fw = load_lib("login", _LOGIN_FW)
        if login_fw is not None and hasattr(login_fw, "SACLockScreenImmediate"):
            login_fw.SACLockScreenImmediate()
            return
        await run(["pmset", "displaysleepnow"])

    async def open_browser(self):
        if not IS_MACOS:
            raise Unsupported()
        if self._browser is None:
            self._browser = default_browser_bundle() or ""
        cmd = ["open", "-b", self._browser] if self._browser else ["open", "about:blank"]
        await run(cmd, wait=False)

    async def screenshot(self):
        if not IS_MACOS:
            raise Unsupported()
        path = screenshot_path(_screenshot_dir())
        await run(["screencapture", "-x", path])
        return None

    async def fullscreen(self):
        if not IS_MACOS:
            raise Unsupported()
        _post_fullscreen_key()
        return None

    async def bell(self, times=3):
        if not IS_MACOS:
            return
        sound = next((p for p in _BELL_SOUNDS if os.path.isfile(p)), None)
        if not sound:
            return
        try:
            for _ in range(times):
                await run(["afplay", sound])
                await asyncio.sleep(0.15)
        except Exception as e:
            log.info("Chuông lỗi: %s", e)
