"""Windows 10 (1809+) / 11 — mọi phần đã có backend; thư viện ngoài là TUỲ CHỌN, thiếu phần nào thì
riêng phần đó báo "unsupported" (log gợi ý lệnh pip), còn lại vẫn chạy.

    phần          cách làm                                         cần cài (server/requirements-windows.txt)
    số liệu máy   psutil (+ nvidia-smi, + LibreHardwareMonitor     psutil
                  cho nhiệt độ CPU)
    âm thanh      Core Audio (IAudioEndpointVolume, IPolicyConfig) comtypes pycaw
    độ sáng       WMI (laptop) / DDC/CI dxva2 (màn rời)            —
    media         GlobalSystemMediaTransportControls (WinRT)       winrt-Windows.Media.Control …
    hệ thống      LockWorkStation, registry, phím giả lập, winsound —
    bàn phím      hook WH_KEYBOARD_LL (chỉ đếm)                    —
    sóng âm       WASAPI loopback                                  soundcard numpy

Mỗi backend nằm ở một file trong gói này; không file nào import thư viện riêng của Windows ở đầu file,
nên gói nạp được trên mọi hệ điều hành (test chạy trên Linux).
"""
import os

from ..base import Platform
from .audio import WinAudio
from .brightness import WinBrightness
from .capture import WasapiCapture
from .keys import WinKeyboard
from .media import WinMedia
from .stats import WinStats
from .system import WinSystem


class WindowsPlatform(Platform):
    name = "windows"

    def cache_dir(self):
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "ssc", "cache")

    def make_audio(self):
        return WinAudio()

    def make_brightness(self):
        return WinBrightness()

    def make_media(self):
        return WinMedia()

    def make_stats(self):
        return WinStats()

    def make_system(self):
        return WinSystem()

    def make_keyboard(self):
        return WinKeyboard()

    def make_capture(self):
        return WasapiCapture()


def create():
    return WindowsPlatform()
