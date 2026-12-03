"""system.py (Windows) — khoá máy, mở trình duyệt mặc định, chụp màn hình, toàn màn hình, chuông.
Chỉ dùng thư viện chuẩn (ctypes / winreg / winsound).

Cố ý KHÔNG có ngủ / khởi động lại / tắt máy (xem sscpc.core.system).

- Khoá máy: user32.LockWorkStation (như Win+L).
- Trình duyệt: đọc trình duyệt mặc định trong registry (UrlAssociations\\https\\UserChoice → ProgId →
  shell\\open\\command) rồi chạy file .exe đó KHÔNG kèm URL → mở cửa sổ mới / trang chủ.
- Chụp màn hình: giả lập Win+PrtSc → Windows tự lưu PNG vào Pictures\\Screenshots.
- Toàn màn hình: giả lập F11 cho cửa sổ đang mở (trình duyệt, trình xem ảnh…).
Phím giả lập được đánh dấu "injected" nên không bị tính vào tốc độ gõ (xem keys.py).
"""
import asyncio
import logging
import os
import subprocess

from ..base import SystemBackend, Unsupported
from ._win import IS_WINDOWS

log = logging.getLogger("ssc.system")

VK_LWIN, VK_SNAPSHOT, VK_F11 = 0x5B, 0x2C, 0x7A
KEYEVENTF_KEYUP = 0x0002
_BELL_ALIAS = "SystemExclamation"
_PROGID_KEYS = (
    r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
    r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice",
)


def parse_command(cmd):
    """Lệnh mở trong registry → đường dẫn .exe.
    '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --single-argument %1' → 'C:\\…\\chrome.exe'
    'C:\\Apps\\browser.exe -url "%1"' → 'C:\\Apps\\browser.exe'"""
    cmd = (cmd or "").strip()
    if not cmd:
        return None
    if cmd.startswith('"'):
        end = cmd.find('"', 1)
        return cmd[1:end] if end > 1 else None
    low = cmd.lower()
    i = low.find(".exe")
    return cmd[:i + 4] if i > 0 else cmd.split()[0]


def default_browser():
    """→ đường dẫn .exe của trình duyệt mặc định | None."""
    import winreg

    for key in _PROGID_KEYS:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as k:
                progid = winreg.QueryValueEx(k, "ProgId")[0]
            with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, progid + r"\shell\open\command") as k:
                exe = parse_command(winreg.QueryValueEx(k, "")[0])
            if exe and os.path.isfile(exe):
                return exe
        except OSError:
            continue
    return None


def _keys(*vks):
    """Nhấn lần lượt các phím rồi thả theo thứ tự ngược (tổ hợp phím)."""
    import ctypes

    u = ctypes.windll.user32
    for vk in vks:
        u.keybd_event(vk, 0, 0, 0)
    for vk in reversed(vks):
        u.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)


class WinSystem(SystemBackend):
    def __init__(self):
        self._browser = None

    def describe(self, action):
        if not IS_WINDOWS:
            return None
        if action == "lock":
            return "user32.LockWorkStation"
        if action == "browser":
            if self._browser is None:
                self._browser = default_browser() or ""
            return self._browser or "start about:blank"
        return None

    async def lock(self):
        if not IS_WINDOWS:
            raise Unsupported()
        import ctypes

        if not ctypes.windll.user32.LockWorkStation():
            raise RuntimeError("LockWorkStation lỗi")

    async def open_browser(self):
        if not IS_WINDOWS:
            raise Unsupported()
        exe = self.describe("browser")
        if os.path.isfile(exe):
            subprocess.Popen([exe], close_fds=True, creationflags=0x00000008)  # DETACHED_PROCESS
        else:  # không đọc được registry → để Windows tự chọn
            os.startfile("about:blank")

    async def screenshot(self):
        if not IS_WINDOWS:
            raise Unsupported()
        _keys(VK_LWIN, VK_SNAPSHOT)
        return None

    async def fullscreen(self):
        if not IS_WINDOWS:
            raise Unsupported()
        _keys(VK_F11)
        return None

    async def bell(self, times=3):
        if not IS_WINDOWS:
            return
        try:
            import winsound
        except ImportError:
            return

        def play():
            for _ in range(times):
                winsound.PlaySound(_BELL_ALIAS, winsound.SND_ALIAS)

        try:
            await asyncio.get_running_loop().run_in_executor(None, play)
        except Exception as e:
            log.info("Chuông lỗi: %s", e)
