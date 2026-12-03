"""keys.py (Windows) — đếm số lần nhấn phím bằng hook bàn phím mức thấp (WH_KEYBOARD_LL), ctypes thuần.

Hook chạy trong một luồng riêng có vòng thông điệp (GetMessageW) — chỉ tồn tại khi điện thoại đang
xem trang Điều khiển (core gọi open() / close_all()). Không cần quyền quản trị; một bàn phím hay nhiều
bàn phím đều đi qua cùng một hook nên số thiết bị luôn là 1.

Đếm: WM_KEYDOWN / WM_SYSKEYDOWN, KHÔNG tính giữ phím tự lặp, phím bổ trợ (Shift / Ctrl / Alt / Win /
CapsLock) và phím giả lập (cờ LLKHF_INJECTED — vd. F11 / Win+PrtSc do chính server gửi).
Để bỏ tự lặp phải biết phím nào đang giữ: chỉ giữ tạm mã phím ĐANG ĐÈ trong bộ nhớ (xoá khi nhả),
KHÔNG ghi log, lưu hay gửi mã phím nào — điện thoại chỉ nhận số lần.

Lưu ý: Windows không đưa phím gõ vào cửa sổ chạy quyền Administrator cho hook của tiến trình thường
(UIPI) → những phím đó không được đếm, trừ khi server cũng chạy quyền Administrator.
"""
import logging
import threading

from ..base import KeyboardBackend
from ._win import IS_WINDOWS

log = logging.getLogger("ssc.keys")

WH_KEYBOARD_LL = 13
WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_QUIT = 0x0100, 0x0101, 0x0104, 0x0105, 0x0012
LLKHF_INJECTED = 0x10
_MODIFIERS = {
    0x10, 0x11, 0x12,  # Shift, Ctrl, Alt
    0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5,  # trái / phải
    0x5B, 0x5C,  # Win
    0x14,  # CapsLock
}


class PressCounter:
    """Lọc sự kiện hook → số lần nhấn đáng tính (logic thuần, test được trên mọi hệ điều hành)."""

    def __init__(self):
        self._down = set()

    def event(self, msg, vk, flags):
        """→ 1 nếu là một lần nhấn mới, ngược lại 0."""
        if msg in (WM_KEYUP, WM_SYSKEYUP):
            self._down.discard(vk)
            return 0
        if msg not in (WM_KEYDOWN, WM_SYSKEYDOWN) or flags & LLKHF_INJECTED or vk in _MODIFIERS:
            return 0
        if vk in self._down:  # giữ phím → Windows lặp WM_KEYDOWN
            return 0
        self._down.add(vk)
        return 1

    def reset(self):
        self._down.clear()


class _HookThread(threading.Thread):
    def __init__(self, loop, on_keys):
        super().__init__(name="kbd-hook", daemon=True)
        self.loop = loop
        self.on_keys = on_keys
        self.ready = threading.Event()
        self.error = None
        self.tid = None
        self.counter = PressCounter()

    def run(self):
        import ctypes
        from ctypes import wintypes

        user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
        LRESULT = ctypes.c_ssize_t

        class KBDLLHOOKSTRUCT(ctypes.Structure):
            _fields_ = [("vkCode", wintypes.DWORD), ("scanCode", wintypes.DWORD), ("flags", wintypes.DWORD),
                        ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

        HOOKPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)
        user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wintypes.HINSTANCE, wintypes.DWORD]
        user32.SetWindowsHookExW.restype = wintypes.HHOOK
        user32.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
        user32.CallNextHookEx.restype = LRESULT
        user32.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
        user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
        kernel32.GetModuleHandleW.restype = wintypes.HMODULE

        def proc(code, wparam, lparam):
            # phải trả lời thật nhanh: Windows gỡ hook nếu quá LowLevelHooksTimeout (~1 s)
            if code == 0:
                try:
                    k = ctypes.cast(lparam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
                    if self.counter.event(wparam, k.vkCode, k.flags):
                        self.loop.call_soon_threadsafe(self.on_keys, 1)
                except Exception:
                    pass
            return user32.CallNextHookEx(None, code, wparam, lparam)

        self._proc = HOOKPROC(proc)  # giữ tham chiếu, kẻo bị thu gom rác khi hook còn chạy
        msg = wintypes.MSG()
        user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)  # tạo hàng đợi thông điệp cho PostThreadMessage
        self.tid = kernel32.GetCurrentThreadId()
        hook = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self._proc, kernel32.GetModuleHandleW(None), 0)
        if not hook:
            self.error = "SetWindowsHookExW lỗi %d" % ctypes.GetLastError()
            self.ready.set()
            return
        self.ready.set()
        try:
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                pass  # WM_QUIT → 0, lỗi → -1
        finally:
            user32.UnhookWindowsHookEx(hook)
            self.counter.reset()

    def stop(self):
        if self.tid:
            import ctypes

            ctypes.windll.user32.PostThreadMessageW(self.tid, WM_QUIT, 0, 0)
        self.join(timeout=2)


class WinKeyboard(KeyboardBackend):
    no_access_hint = "không cài được hook bàn phím (WH_KEYBOARD_LL)"

    def __init__(self):
        self._thread = None

    def open(self, loop, on_keys):
        if not IS_WINDOWS:
            return False, "unsupported", 0
        if self._thread is not None and self._thread.is_alive():
            return True, None, 1
        t = _HookThread(loop, on_keys)
        t.start()
        t.ready.wait(timeout=2)
        if t.error or not t.is_alive():
            log.warning("Tốc độ gõ: %s", t.error or "luồng hook dừng")
            self._thread = None
            return False, "no-access", 0
        self._thread = t
        return True, None, 1

    def close_all(self):
        t, self._thread = self._thread, None
        if t is not None:
            t.stop()
