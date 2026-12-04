"""macOS — mọi phần đã có backend bằng framework hệ thống (ctypes thuần) và lệnh có sẵn của macOS,
không cần cài thêm thư viện ngoài (chỉ psutil cho số liệu máy chung):

    phần          cách làm                                          ghi chú
    số liệu máy   psutil + IOHID (nhiệt độ SoC) + ioreg (GPU)       không cần quyền quản trị
    âm thanh      CoreAudio (VirtualMainVolume, mute, mic, outputs) ctypes thuần
    độ sáng       DisplayServices (màn tích hợp / Apple Display)    dự phòng m1ddc (màn rời)
    media         AppleScript (Spotify, Music, TV, VLC)             tuỳ chọn nowplaying-cli
    hệ thống      SACLockScreenImmediate, CoreServices,             không có ngủ / tắt máy
                  screencapture, CGEvent (Ctrl+Cmd+F), afplay
    bàn phím      CGEventTap ListenOnly (chỉ đếm)                   cần quyền Input Monitoring
    sóng âm       CoreAudio Process Tap (macOS 14.2+)               cần quyền System Audio Recording

Mỗi backend nằm ở một file trong gói này; không file nào nạp framework macOS ở đầu file, nên gói
nạp được trên mọi hệ điều hành (test chạy trên Linux / Windows).
"""
import os

from ..base import Platform
from .audio import MacAudio
from .brightness import MacBrightness
from .capture import MacAudioCapture
from .keys import MacKeyboard
from .media import MacMedia
from .stats import MacStats
from .system import MacSystem


class MacPlatform(Platform):
    name = "macos"

    def cache_dir(self):
        return os.path.join(os.path.expanduser("~"), "Library", "Caches", "ssc")

    def make_audio(self):
        return MacAudio()

    def make_brightness(self):
        return MacBrightness()

    def make_media(self):
        return MacMedia()

    def make_stats(self):
        return MacStats()

    def make_system(self):
        return MacSystem()

    def make_keyboard(self):
        return MacKeyboard()

    def make_capture(self):
        return MacAudioCapture()


def create():
    return MacPlatform()
