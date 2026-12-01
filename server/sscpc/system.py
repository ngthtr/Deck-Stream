"""system.py — khóa máy / ngủ / khởi động lại / tắt máy / mở trình duyệt / chuông báo.

An toàn: ngủ / khởi động lại / tắt máy chỉ thực sự chạy khi bật --allow-power.
--dry-run: mọi thao tác hệ thống chỉ ghi log (để thử giao diện mà không khóa/tắt máy).
"""
import asyncio
import logging
import os
import shutil

log = logging.getLogger("ssc.system")

_POWER = {
    "sleep": ["systemctl", "suspend"],
    "restart": ["systemctl", "reboot"],
    "shutdown": ["systemctl", "poweroff"],
}
_BELL = "/usr/share/sounds/freedesktop/stereo/alarm-clock-elapsed.oga"


async def _run(cmd, wait=True):
    proc = await asyncio.create_subprocess_exec(
        *cmd, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE
    )
    if not wait:
        return None
    _, err = await proc.communicate()
    if proc.returncode:
        raise RuntimeError(err.decode().strip() or "%s lỗi (%d)" % (cmd[0], proc.returncode))
    return None


class SystemActions:
    def __init__(self, allow_power=False, dry_run=False):
        self.allow_power = allow_power
        self.dry_run = dry_run

    async def lock(self):
        if self.dry_run:
            log.info("[dry-run] khóa máy (loginctl lock-session)")
            return None
        await _run(["loginctl", "lock-session"])
        return None

    async def power(self, what):
        cmd = _POWER.get(what)
        if not cmd:
            return "bad-value"
        if self.dry_run or not self.allow_power:
            log.warning("[%s] bỏ qua '%s' (%s)", "dry-run" if self.dry_run else "chặn",
                        " ".join(cmd), "bật --allow-power để cho phép")
            return None if self.dry_run else "power-disabled"
        log.warning("Thực hiện: %s", " ".join(cmd))
        await _run(cmd, wait=False)
        return None

    async def launch(self, app):
        if app != "browser":
            return "unknown-app"
        if self.dry_run:
            log.info("[dry-run] mở trình duyệt")
            return None
        await _run(["xdg-open", "about:blank"], wait=False)
        return None

    async def bell(self, times=3):
        """Chuông hết giờ: phát âm báo vài lần (không chặn)."""
        player = next((p for p in ("pw-play", "paplay", "canberra-gtk-play") if shutil.which(p)), None)
        if not player or not os.path.exists(_BELL):
            log.info("Chuông: không có trình phát âm thanh")
            return
        for _ in range(times):
            try:
                await _run([player, _BELL])
            except Exception as e:
                log.info("Chuông lỗi: %s", e)
                return
