"""brightness.py (Linux) — độ sáng màn hình: laptop qua backlight + logind; màn rời qua DDC/CI
(`ddcutil`) nếu có cài; không có gì → None ("Không hỗ trợ" trên điện thoại)."""
import asyncio
import glob
import logging
import os
import shutil
import time

from ..base import BrightnessBackend
from ..common import run_out

log = logging.getLogger("ssc.audio")


class LinuxBrightness(BrightnessBackend):
    """Độ sáng màn hình (0–100), chọn backend lúc khởi động:

    - backlight: màn laptop — đọc /sys/class/backlight, đặt qua logind Session.SetBrightness
      (không cần root).
    - ddc: màn rời qua DDC/CI (`ddcutil`, VCP 0x10). Lệnh ddcutil chậm (~0.1–1 s) nên đọc 1 lần rồi
      giữ trong bộ nhớ (đọc lại mỗi 60 s), còn lệnh đặt được gộp: chỉ gửi giá trị mới nhất.
      Áp cho mọi màn hình ddcutil tìm thấy.
    - không có gì → None ("Không hỗ trợ" trên điện thoại).
    """

    def __init__(self):
        devs = sorted(glob.glob("/sys/class/backlight/*"))
        self.dev = devs[0] if devs else None
        self.kind = "backlight" if self.dev else None
        self._ddc = shutil.which("ddcutil") if not self.dev else None
        self._displays = []
        self._value = None  # ddc: giá trị đang giữ
        self._target = None  # ddc: giá trị chờ gửi
        self._worker = None
        self._read_at = 0.0

    async def init(self):
        if not self._ddc:
            return
        try:
            out = await run_out([self._ddc, "detect", "--terse"], timeout=15)
            self._displays = [ln.split()[-1] for ln in out.splitlines() if ln.startswith("Display ")]
        except Exception as e:
            log.info("ddcutil detect lỗi: %s", e)
        if not self._displays:
            log.info("Độ sáng: không có màn hình DDC/CI (ddcutil) — báo 'không hỗ trợ'")
            return
        self.kind = "ddc"
        await self._ddc_read()
        log.info("Độ sáng qua DDC/CI: %d màn hình, hiện %s%%", len(self._displays), self._value)

    async def _ddc_read(self):
        try:
            out = await run_out([self._ddc, "--display", self._displays[0], "getvcp", "10", "--brief"], timeout=8)
            # "VCP 10 C 50 100"
            parts = out.split()
            cur, mx = int(parts[3]), int(parts[4]) or 100
            self._value = round(cur * 100 / mx)
        except Exception as e:
            log.info("ddcutil getvcp lỗi: %s", e)
        self._read_at = time.monotonic()

    def get(self):
        if self.kind == "ddc":
            if not self._worker and time.monotonic() - self._read_at > 60:
                self._read_at = time.monotonic()
                asyncio.ensure_future(self._ddc_read())
            return self._value
        if not self.dev:
            return None
        try:
            cur = int(open(os.path.join(self.dev, "brightness")).read())
            mx = int(open(os.path.join(self.dev, "max_brightness")).read()) or 1
            return round(cur * 100 / mx)
        except OSError:
            return None

    async def set(self, pct):
        pct = int(max(0, min(100, round(pct))))
        if self.kind == "ddc":
            self._target = self._value = pct
            if not self._worker or self._worker.done():
                self._worker = asyncio.ensure_future(self._ddc_apply())
            return None
        if self.kind != "backlight":
            return "unsupported"
        return await asyncio.get_running_loop().run_in_executor(None, self._backlight_set, pct)

    async def _ddc_apply(self):
        while self._target is not None:
            v, self._target = self._target, None
            for d in self._displays:
                try:
                    await run_out([self._ddc, "--display", d, "--noverify", "setvcp", "10", str(v)], timeout=8)
                except Exception as e:
                    log.info("ddcutil setvcp lỗi (màn %s): %s", d, e)
        self._read_at = time.monotonic()

    def _backlight_set(self, pct):
        from ._dbus import Bus, DBusAddress, new_method_call

        with open(os.path.join(self.dev, "max_brightness")) as f:
            mx = int(f.read()) or 1
        sess = DBusAddress("/org/freedesktop/login1/session/auto", bus_name="org.freedesktop.login1",
                           interface="org.freedesktop.login1.Session")
        bus = Bus("SYSTEM")  # gọi hiếm (kéo thanh trượt): mở rồi đóng ngay
        try:
            bus.call(new_method_call(sess, "SetBrightness", "ssu",
                                     ("backlight", os.path.basename(self.dev), max(1, round(pct * mx / 100)))))
        finally:
            bus.close()
        return None
