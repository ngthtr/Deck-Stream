"""keys.py (macOS) — đếm số lần nhấn phím bằng CGEventTap (CoreGraphics, ctypes thuần).

Tap chạy chế độ ListenOnly (chỉ nghe, không can thiệp hay làm trễ phím gõ) trong một luồng riêng
có CFRunLoop — chỉ tồn tại khi điện thoại đang xem trang Điều khiển (core gọi open() / close_all()).

Cần quyền Input Monitoring (System Settings → Privacy & Security → Input Monitoring) cho Terminal /
Python đang chạy server. Không có quyền → báo error "no-access" kèm gợi ý trong log.

Quyền riêng tư: chỉ đếm sự kiện kCGEventKeyDown không phải tự lặp (autorepeat == 0) và không phải
phím do chính server giả lập (userData != INJECTED_TAG); KHÔNG đọc, ghi log hay gửi mã phím nào.
(Phím bổ trợ Shift/Ctrl/Alt/Cmd trên macOS phát sự kiện kCGEventFlagsChanged nên tự động không đếm.)
"""
import logging
import threading

from ..base import KeyboardBackend
from ._mac import INJECTED_TAG, IS_MACOS, cf_lib, load_lib

log = logging.getLogger("ssc.keys")

_KEY_DOWN = 10               # kCGEventKeyDown
_TAP_DISABLED_TIMEOUT = 0xFFFFFFFE
_TAP_DISABLED_USER = 0xFFFFFFFF
_SESSION_TAP = 1             # kCGSessionEventTap
_HEAD_INSERT = 0             # kCGHeadInsertEventTap
_LISTEN_ONLY = 1             # kCGEventTapOptionListenOnly
_FIELD_AUTOREPEAT = 8        # kCGKeyboardEventAutorepeat
_FIELD_USER_DATA = 42        # kCGEventSourceUserData


def should_count(event_type, autorepeat, user_data):
    """Logic lọc sự kiện thuần (test được trên mọi hệ điều hành)."""
    return event_type == _KEY_DOWN and not autorepeat and user_data != INJECTED_TAG


class _TapThread(threading.Thread):
    def __init__(self, loop, on_keys):
        super().__init__(name="kbd-tap", daemon=True)
        self.loop = loop
        self.on_keys = on_keys
        self.ready = threading.Event()
        self.error = None
        self._rl = None

    def run(self):
        import ctypes

        cg = load_lib("CoreGraphics")
        cf = cf_lib()
        if cg is None or cf is None:
            self.error = "không nạp được CoreGraphics"
            self.ready.set()
            return

        cb_t = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p)
        cg.CGEventTapCreate.argtypes = [ctypes.c_uint32, ctypes.c_uint32, ctypes.c_uint32,
                                        ctypes.c_uint64, cb_t, ctypes.c_void_p]
        cg.CGEventTapCreate.restype = ctypes.c_void_p
        cg.CGEventTapEnable.argtypes = [ctypes.c_void_p, ctypes.c_bool]
        cg.CGEventGetIntegerValueField.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        cg.CGEventGetIntegerValueField.restype = ctypes.c_int64

        cf.CFMachPortCreateRunLoopSource.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_long]
        cf.CFMachPortCreateRunLoopSource.restype = ctypes.c_void_p
        cf.CFRunLoopGetCurrent.restype = ctypes.c_void_p
        cf.CFRunLoopAddSource.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
        cf.CFRunLoopRun.argtypes = []
        cf.CFRunLoopStop.argtypes = [ctypes.c_void_p]
        cf.CFMachPortInvalidate.argtypes = [ctypes.c_void_p]

        tap_ref = [None]

        def callback(_proxy, ev_type, event, _user):
            if ev_type in (_TAP_DISABLED_TIMEOUT, _TAP_DISABLED_USER):
                if tap_ref[0]:
                    cg.CGEventTapEnable(tap_ref[0], True)
                return event
            try:
                auto = cg.CGEventGetIntegerValueField(event, _FIELD_AUTOREPEAT)
                tag = cg.CGEventGetIntegerValueField(event, _FIELD_USER_DATA)
                if should_count(ev_type, auto, tag):
                    self.loop.call_soon_threadsafe(self.on_keys, 1)
            except Exception:
                pass
            return event

        self._cb = cb_t(callback)  # giữ tham chiếu tránh bị GC khi tap đang chạy
        tap = cg.CGEventTapCreate(_SESSION_TAP, _HEAD_INSERT, _LISTEN_ONLY, 1 << _KEY_DOWN, self._cb, None)
        if not tap:
            self.error = "CGEventTapCreate bị từ chối (thiếu quyền Input Monitoring)"
            self.ready.set()
            return
        tap_ref[0] = tap

        src = cf.CFMachPortCreateRunLoopSource(None, tap, 0)
        mode = ctypes.c_void_p.in_dll(cf, "kCFRunLoopCommonModes")
        rl = cf.CFRunLoopGetCurrent()
        self._rl = rl
        cf.CFRunLoopAddSource(rl, src, mode)
        cg.CGEventTapEnable(tap, True)
        self.ready.set()
        try:
            cf.CFRunLoopRun()
        finally:
            cg.CGEventTapEnable(tap, False)
            cf.CFMachPortInvalidate(tap)
            cf.CFRelease(src)
            cf.CFRelease(tap)

    def stop(self):
        rl = self._rl
        if rl:
            cf = cf_lib()
            if cf is not None:
                cf.CFRunLoopStop(rl)
        self.join(timeout=2)


def _has_listen_access():
    cg = load_lib("CoreGraphics")
    if cg is None:
        return False
    if hasattr(cg, "CGPreflightListenEventAccess"):
        import ctypes

        cg.CGPreflightListenEventAccess.restype = ctypes.c_bool
        return bool(cg.CGPreflightListenEventAccess())
    return True


class MacKeyboard(KeyboardBackend):
    no_access_hint = ("thiếu quyền đọc bàn phím → bật cho Terminal / Python trong "
                      "System Settings → Privacy & Security → Input Monitoring")

    def __init__(self):
        self._thread = None

    def open(self, loop, on_keys):
        if not IS_MACOS:
            return False, "unsupported", 0
        if self._thread is not None and self._thread.is_alive():
            return True, None, 1
        if not _has_listen_access():
            return False, "no-access", 0
        t = _TapThread(loop, on_keys)
        t.start()
        t.ready.wait(timeout=2)
        if t.error or not t.is_alive():
            log.warning("Tốc độ gõ: %s", t.error or "luồng tap dừng")
            self._thread = None
            return False, "no-access", 0
        self._thread = t
        return True, None, 1

    def close_all(self):
        t, self._thread = self._thread, None
        if t is not None:
            t.stop()
