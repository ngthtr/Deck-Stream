"""brightness.py (macOS) — độ sáng màn hình, không cần thư viện ngoài:

- DisplayServices (private framework có sẵn trên macOS — Apple Silicon lẫn Intel): điều khiển màn
  tích hợp MacBook / Apple Studio Display / Pro Display XDR trong tiến trình (~1 ms).
- Dự phòng màn rời qua `m1ddc` nếu người dùng có cài (màn hình hỗ trợ DDC/CI).
- Không hỗ trợ (Mac mini / Mac Studio với màn rời không có m1ddc) → None ("Không hỗ trợ").

Giá trị được giữ trong bộ nhớ và đọc lại định kỳ để bắt thay đổi từ phím Fn, còn lệnh đặt khi kéo
thanh trượt liên tục được gộp (chỉ gửi giá trị mới nhất).
"""
import asyncio
import logging
import shutil
import time

from ..base import BrightnessBackend
from ..common import run_out
from ._mac import IS_MACOS, load_lib

log = logging.getLogger("ssc.audio")

_DS_PATH = "/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices"
REREAD_SEC = {"ds": 5.0, "m1ddc": 30.0}


def float_to_pct(v):
    return max(0, min(100, int(round(float(v) * 100))))


def parse_m1ddc(text):
    """Kết quả `m1ddc get luminance` ("75\\n") → 0–100 | None."""
    try:
        v = int(text.strip().splitlines()[0])
        return max(0, min(100, v)) if 0 <= v <= 100 else None
    except (ValueError, IndexError):
        return None


class _DisplayServices:
    """Bọc mỏng DisplayServicesGetBrightness / DisplayServicesSetBrightness qua ctypes."""

    def __init__(self):
        self._api = None

    def _load(self):
        if self._api is None:
            import ctypes

            cg = load_lib("CoreGraphics")
            ds = load_lib("DisplayServices", _DS_PATH)
            if cg is None or ds is None:
                return None
            if not (hasattr(ds, "DisplayServicesGetBrightness") and hasattr(ds, "DisplayServicesSetBrightness")):
                return None
            cg.CGMainDisplayID.restype = ctypes.c_uint32
            cg.CGGetActiveDisplayList.argtypes = [ctypes.c_uint32, ctypes.POINTER(ctypes.c_uint32),
                                                  ctypes.POINTER(ctypes.c_uint32)]
            cg.CGGetActiveDisplayList.restype = ctypes.c_int32
            ds.DisplayServicesGetBrightness.argtypes = [ctypes.c_uint32, ctypes.POINTER(ctypes.c_float)]
            ds.DisplayServicesGetBrightness.restype = ctypes.c_int32
            ds.DisplayServicesSetBrightness.argtypes = [ctypes.c_uint32, ctypes.c_float]
            ds.DisplayServicesSetBrightness.restype = ctypes.c_int32
            self._api = (ctypes, cg, ds)
        return self._api

    def displays(self):
        """→ danh sách display ID hỗ trợ DisplayServices (màn chính đứng đầu nếu hỗ trợ)."""
        api = self._load()
        if api is None:
            return []
        ctypes, cg, ds = api
        arr = (ctypes.c_uint32 * 16)()
        count = ctypes.c_uint32(0)
        if cg.CGGetActiveDisplayList(16, arr, ctypes.byref(count)) != 0 or not count.value:
            ids = [cg.CGMainDisplayID()]
        else:
            main = cg.CGMainDisplayID()
            ids = list(arr[:count.value])
            if main in ids:
                ids.remove(main)
                ids.insert(0, main)
        ok = []
        val = ctypes.c_float()
        for did in ids:
            if ds.DisplayServicesGetBrightness(did, ctypes.byref(val)) == 0:
                ok.append(did)
        return ok

    def read(self, did):
        api = self._load()
        if api is None:
            return None
        ctypes, _, ds = api
        val = ctypes.c_float()
        if ds.DisplayServicesGetBrightness(did, ctypes.byref(val)) != 0:
            return None
        return float_to_pct(val.value)

    def write(self, dids, pct):
        api = self._load()
        if api is None:
            return
        _, _, ds = api
        level = max(0.0, min(1.0, pct / 100.0))
        for did in dids:
            ds.DisplayServicesSetBrightness(did, level)


class MacBrightness(BrightnessBackend):
    def __init__(self):
        self.kind = None  # "ds" | "m1ddc" | None
        self._ds = _DisplayServices()
        self._dids = []
        self._m1ddc = None
        self._value = None
        self._target = None
        self._worker = None
        self._read_at = 0.0

    async def init(self):
        if not IS_MACOS:
            return
        dids = self._ds.displays()
        if dids:
            self._dids = dids
            self._value = self._ds.read(dids[0])
            if self._value is not None:
                self.kind = "ds"
                log.info("Độ sáng qua DisplayServices (%d màn hình): %s%%", len(dids), self._value)
        if self.kind is None:
            self._m1ddc = shutil.which("m1ddc")
            if self._m1ddc:
                try:
                    self._value = parse_m1ddc(await run_out([self._m1ddc, "get", "luminance"], timeout=5))
                except Exception as e:
                    log.debug("m1ddc: %s", e)
                if self._value is not None:
                    self.kind = "m1ddc"
                    log.info("Độ sáng qua m1ddc (màn rời): %s%%", self._value)
        if self.kind is None:
            log.info("Độ sáng: không có màn hình hỗ trợ (DisplayServices / m1ddc) — báo 'không hỗ trợ'")
        self._read_at = time.monotonic()

    async def _read(self):
        try:
            if self.kind == "ds":
                v = self._ds.read(self._dids[0])
            else:
                v = parse_m1ddc(await run_out([self._m1ddc, "get", "luminance"], timeout=5))
            if v is not None and self._target is None:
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
                if self.kind == "ds":
                    self._ds.write(self._dids, v)
                else:
                    await run_out([self._m1ddc, "set", "luminance", str(v)], timeout=5)
            except Exception as e:
                log.info("Đặt độ sáng lỗi: %s", e)
        self._read_at = time.monotonic()
