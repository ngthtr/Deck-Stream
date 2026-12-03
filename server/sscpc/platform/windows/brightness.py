"""brightness.py (Windows) — độ sáng màn hình, không cần thư viện ngoài:

- wmi: màn laptop qua WMI (WmiMonitorBrightness / WmiSetBrightness), gọi bằng PowerShell.
- ddc: màn rời qua DDC/CI (dxva2.dll, VCP 0x10) bằng ctypes; áp cho mọi màn hình hỗ trợ.
- không có gì → None ("Không hỗ trợ" trên điện thoại).

Cả hai cách đều chậm (PowerShell ~0.5 s, DDC/CI ~50 ms/lệnh) nên giữ giá trị trong bộ nhớ (đọc lại định
kỳ để bắt thay đổi từ phím Fn / menu màn hình), còn lệnh đặt được gộp: chỉ gửi giá trị mới nhất.
"""
import asyncio
import logging
import time
from concurrent.futures import ThreadPoolExecutor

from ..base import BrightnessBackend
from ..common import run_out
from ._win import IS_WINDOWS

log = logging.getLogger("ssc.audio")

VCP_BRIGHTNESS = 0x10
REREAD_SEC = {"wmi": 15.0, "ddc": 60.0}

_PS = ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command"]
WMI_GET = ("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop"
           " | Select-Object -First 1).CurrentBrightness")
WMI_SET = ("Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop"
           " | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName WmiSetBrightness"
           " -Arguments @{Timeout=[uint32]0; Brightness=[byte]%d} | Out-Null }")


def parse_pct(text):
    """Kết quả PowerShell ("73\\r\\n") → 0–100 | None."""
    try:
        return max(0, min(100, int(text.strip().splitlines()[0])))
    except (ValueError, IndexError):
        return None


def to_pct(cur, mx):
    return round(cur * 100 / (mx or 100))


# ------------------------------------------------------------------ DDC/CI (dxva2, chạy trong luồng riêng)
class _Ddc:
    def __init__(self):
        self.monitors = []  # [(handle, max)]
        self._api = None

    def _dll(self):
        if self._api is None:
            import ctypes
            from ctypes import POINTER, wintypes

            class PhysicalMonitor(ctypes.Structure):
                _fields_ = [("handle", wintypes.HANDLE), ("desc", wintypes.WCHAR * 128)]

            dx = ctypes.windll.dxva2
            dx.GetNumberOfPhysicalMonitorsFromHMONITOR.argtypes = [wintypes.HMONITOR, POINTER(wintypes.DWORD)]
            dx.GetPhysicalMonitorsFromHMONITOR.argtypes = [wintypes.HMONITOR, wintypes.DWORD,
                                                           POINTER(PhysicalMonitor)]
            dx.GetVCPFeatureAndVCPFeatureReply.argtypes = [wintypes.HANDLE, wintypes.BYTE, ctypes.c_void_p,
                                                           POINTER(wintypes.DWORD), POINTER(wintypes.DWORD)]
            dx.SetVCPFeature.argtypes = [wintypes.HANDLE, wintypes.BYTE, wintypes.DWORD]
            dx.DestroyPhysicalMonitor.argtypes = [wintypes.HANDLE]
            self._api = (ctypes, wintypes, PhysicalMonitor, dx)
        return self._api

    def open(self):
        """Tìm mọi màn hình trả lời DDC/CI. → số màn hình."""
        ctypes, wintypes, PhysicalMonitor, dx = self._dll()
        hmons = []
        proc_t = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC,
                                    ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)

        def on_monitor(h, _hdc, _rect, _lp):
            hmons.append(h)
            return True

        ctypes.windll.user32.EnumDisplayMonitors(None, None, proc_t(on_monitor), 0)
        for h in hmons:
            n = wintypes.DWORD()
            if not dx.GetNumberOfPhysicalMonitorsFromHMONITOR(h, ctypes.byref(n)) or not n.value:
                continue
            arr = (PhysicalMonitor * n.value)()
            if not dx.GetPhysicalMonitorsFromHMONITOR(h, n.value, arr):
                continue
            for m in arr:
                cur, mx = wintypes.DWORD(), wintypes.DWORD()
                if dx.GetVCPFeatureAndVCPFeatureReply(m.handle, VCP_BRIGHTNESS, None,
                                                      ctypes.byref(cur), ctypes.byref(mx)):
                    self.monitors.append((m.handle, mx.value or 100))
                else:  # màn hình không hỗ trợ DDC/CI (màn laptop, DDC tắt trong menu…)
                    dx.DestroyPhysicalMonitor(m.handle)
        return len(self.monitors)

    def read(self):
        ctypes, wintypes, _, dx = self._dll()
        handle, _ = self.monitors[0]
        cur, mx = wintypes.DWORD(), wintypes.DWORD()
        if not dx.GetVCPFeatureAndVCPFeatureReply(handle, VCP_BRIGHTNESS, None, ctypes.byref(cur), ctypes.byref(mx)):
            raise OSError("GetVCPFeature lỗi")
        return to_pct(cur.value, mx.value)

    def write(self, pct):
        _, _, _, dx = self._dll()
        for handle, mx in self.monitors:
            if not dx.SetVCPFeature(handle, VCP_BRIGHTNESS, round(pct * mx / 100)):
                log.info("SetVCPFeature lỗi (một màn hình)")


class WinBrightness(BrightnessBackend):
    def __init__(self):
        self.kind = None  # "wmi" | "ddc" | None
        self._ddc = _Ddc()
        self._ex = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ddc")
        self._value = None
        self._target = None
        self._worker = None
        self._read_at = 0.0

    async def _in_thread(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(self._ex, fn, *args)

    async def init(self):
        if not IS_WINDOWS:
            return
        try:
            self._value = parse_pct(await run_out(_PS + [WMI_GET], timeout=15))
        except Exception as e:
            log.debug("WMI brightness: %s", e)
        if self._value is not None:
            self.kind = "wmi"
            log.info("Độ sáng qua WMI (màn laptop): %s%%", self._value)
        else:
            try:
                n = await self._in_thread(self._ddc.open)
            except Exception as e:
                log.info("DDC/CI lỗi: %s", e)
                n = 0
            if n:
                self.kind = "ddc"
                await self._read()
                log.info("Độ sáng qua DDC/CI: %d màn hình, hiện %s%%", n, self._value)
            else:
                log.info("Độ sáng: không có màn hình hỗ trợ (WMI / DDC/CI) — báo 'không hỗ trợ'")
        self._read_at = time.monotonic()

    async def _read(self):
        try:
            if self.kind == "wmi":
                v = parse_pct(await run_out(_PS + [WMI_GET], timeout=10))
            else:
                v = await self._in_thread(self._ddc.read)
            if v is not None and self._target is None:  # đang có lệnh đặt chờ gửi → giữ giá trị người dùng
                self._value = v
        except Exception as e:
            log.info("Đọc độ sáng lỗi: %s", e)
        self._read_at = time.monotonic()

    def get(self):
        if self.kind is None:
            return None
        if (self._worker is None or self._worker.done()) and time.monotonic() - self._read_at > REREAD_SEC[self.kind]:
            self._read_at = time.monotonic()
            asyncio.ensure_future(self._read())
        return self._value

    async def set(self, pct):
        if self.kind is None:
            return "unsupported"
        self._target = self._value = int(max(0, min(100, round(pct))))
        if self._worker is None or self._worker.done():
            self._worker = asyncio.ensure_future(self._apply())
        return None

    async def _apply(self):
        while self._target is not None:
            v, self._target = self._target, None
            try:
                if self.kind == "wmi":
                    await run_out(_PS + [WMI_SET % v], timeout=10)
                else:
                    await self._in_thread(self._ddc.write, v)
            except Exception as e:
                log.info("Đặt độ sáng lỗi: %s", e)
        self._read_at = time.monotonic()
