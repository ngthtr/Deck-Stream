"""macOS — khung sẵn: số liệu máy qua psutil chạy được ngay; các phần khác đang dùng mặc định của
sscpc.platform.base (điện thoại nhận "unsupported" / ẩn ô) cho tới khi có backend.

Thêm backend: viết lớp con của interface trong base.py (vd. macos/audio.py: class MacAudio(AudioBackend))
rồi ghi đè make_*() tương ứng bên dưới — không cần sửa sscpc.core. Gợi ý API:
  - âm thanh:  CoreAudio (pyobjc) hoặc `osascript -e "set volume output volume 50"`, SwitchAudioSource
  - độ sáng:   `brightness` CLI / DisplayServices (màn tích hợp), `m1ddc` / `ddcctl` (màn rời)
  - media:     MediaRemote (private framework) hoặc AppleScript cho Spotify / Music
  - hệ thống:  khóa: `pmset displaysleepnow`; mở trình duyệt: `open about:blank`; chuông: `afplay`
  - bàn phím:  CGEventTap (cần quyền Input Monitoring)
  - sóng âm:   ScreenCaptureKit audio / thiết bị loopback (BlackHole)
"""
import os

from ..base import Platform, StatsBackend


class MacStats(StatsBackend):
    virtual_nic_prefixes = ("lo", "utun", "awdl", "llw", "bridge", "gif", "stf", "anpi", "ap")
    system_disk = "/"

    def disk_partitions(self):
        # bỏ các volume hệ thống của APFS (/System/Volumes/...) — chỉ giữ "/" và ổ ngoài (/Volumes/...)
        return [(d, m) for d, m in super().disk_partitions() if m == "/" or m.startswith("/Volumes/")]


class MacPlatform(Platform):
    name = "macos"

    def cache_dir(self):
        return os.path.join(os.path.expanduser("~"), "Library", "Caches", "ssc")

    def make_stats(self):
        return MacStats()


def create():
    return MacPlatform()
