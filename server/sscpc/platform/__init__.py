"""sscpc.platform — phần tương tác trực tiếp với hệ điều hành.

    base.py      interface + mặc định "không hỗ trợ" (Platform, AudioBackend, MediaBackend, …)
    linux/       pactl, MPRIS, logind/systemd, evdev, parec, sysfs — đầy đủ
    macos/       CoreAudio, DisplayServices, AppleScript, IOHID / ioreg, CGEventTap, Process Tap — đầy đủ
    windows/     Core Audio, GSMTC (WinRT), WMI / DDC/CI, hook bàn phím, WASAPI loopback — đầy đủ
                 (chưa chạy thử trên máy Windows thật; thư viện tuỳ chọn: requirements-windows.txt)

load_platform() chọn theo hệ điều hành đang chạy; chỉ import đúng gói của hệ điều hành đó, nên
mã Linux (dbus, evdev…) không bao giờ bị nạp trên macOS / Windows và ngược lại.
"""
import importlib
import sys

NAMES = ("linux", "macos", "windows", "generic")


def detect():
    p = sys.platform
    if p.startswith("linux"):
        return "linux"
    if p == "darwin":
        return "macos"
    if p in ("win32", "cygwin"):
        return "windows"
    return "generic"


def load_platform(name=None):
    """→ Platform cho `name` ("linux" | "macos" | "windows" | "generic"; None/"auto" = tự nhận)."""
    name = detect() if name in (None, "", "auto") else name
    if name not in NAMES:
        raise ValueError("unknown platform %r (choose: %s)" % (name, ", ".join(NAMES)))
    module = importlib.import_module(".base" if name == "generic" else "." + name, __name__)
    return module.create()
