"""system.py (Linux) — loginctl / xdg-open / phát chuông freedesktop."""
import logging
import os
import shutil

from ..base import SystemBackend
from ..common import run

log = logging.getLogger("ssc.system")

_CMDS = {
    "lock": ["loginctl", "lock-session"],
    "browser": ["xdg-open", "about:blank"],
}
_BELL = "/usr/share/sounds/freedesktop/stereo/alarm-clock-elapsed.oga"


class LinuxSystem(SystemBackend):
    def describe(self, action):
        cmd = _CMDS.get(action)
        return " ".join(cmd) if cmd else None

    async def lock(self):
        await run(_CMDS["lock"])

    async def open_browser(self):
        await run(_CMDS["browser"], wait=False)

    async def bell(self, times=3):
        """Phát âm báo vài lần."""
        player = next((p for p in ("pw-play", "paplay", "canberra-gtk-play") if shutil.which(p)), None)
        if not player or not os.path.exists(_BELL):
            log.info("Chuông: không có trình phát âm thanh")
            return
        for _ in range(times):
            try:
                await run([player, _BELL])
            except Exception as e:
                log.info("Chuông lỗi: %s", e)
                return
