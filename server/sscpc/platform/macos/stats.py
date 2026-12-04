"""stats.py (macOS) — card mạng ảo, ổ đĩa APFS, nhiệt độ CPU (IOHID) và GPU Apple Silicon (ioreg).

- CPU / RAM / mạng / ổ / thời gian bật máy dùng psutil (phần chung trong sscpc.core.stats).
- Nhiệt độ CPU: đọc cảm biến nhiệt độ die của SoC qua IOHIDEventSystemClient (IOKit, ctypes thuần,
  không cần quyền quản trị) — chạy trên Apple Silicon (M1–M5…). Không có cảm biến hợp lệ → None.
- GPU: đọc `ioreg -r -c IOAccelerator -d 1` (tên GPU, % sử dụng, bộ nhớ đang dùng); nếu có
  nvidia-smi thì ưu tiên phần chung.
"""
import logging
import re
import shutil
import time

from ..base import StatsBackend
from ..common import run_out
from ._mac import IS_MACOS, cf_lib, cfstr_to_py, load_lib, py_to_cfstr

log = logging.getLogger("ssc.stats")

_TEMP_CACHE_SEC = 2.0
_GIB = float(1 << 30)

_RE_MODEL = re.compile(r'"model"\s*=\s*"([^"]+)"')
_RE_PERF = re.compile(r'"PerformanceStatistics"\s*=\s*\{([^}]*)\}')
_RE_DEV_UTIL = re.compile(r'"Device Utilization %"\s*=\s*(\d+)')
_RE_IN_USE = re.compile(r'"In use system memory"\s*=\s*(\d+)')
_RE_ALLOC = re.compile(r'"Alloc system memory"\s*=\s*(\d+)')


def pick_cpu_temp(readings):
    """[(tên cảm biến, °C)] → nhiệt độ CPU (int) | None.
    Ưu tiên cảm biến die của SoC ('tdie', 'soc mtr temp', 'cpu'); bỏ giá trị bất thường."""
    valid = [(name.lower(), float(v)) for name, v in readings if v is not None and 5.0 < float(v) < 130.0]
    if not valid:
        return None
    die = [v for n, v in valid if "tdie" in n or "soc mtr temp" in n or "cpu" in n]
    pool = die or [v for n, v in valid if "battery" not in n and "nand" not in n and "charger" not in n]
    if not pool:
        return None
    return int(round(sum(pool) / len(pool)))


def parse_ioreg_gpu(text):
    """Kết quả `ioreg -r -c IOAccelerator -d 1` → dict GPU theo StatsBackend.read_gpu | None."""
    if not text:
        return None
    m_model = _RE_MODEL.search(text)
    m_perf = _RE_PERF.search(text)
    if not (m_model and m_perf):
        return None
    perf = m_perf.group(1)
    m_load = _RE_DEV_UTIL.search(perf)
    m_used = _RE_IN_USE.search(perf)
    m_alloc = _RE_ALLOC.search(perf)
    load = int(m_load.group(1)) if m_load else None
    used_b = int(m_used.group(1)) if m_used else None
    alloc_b = int(m_alloc.group(1)) if m_alloc else None
    if load is None and used_b is None:
        return None
    used_gb = round(used_b / _GIB, 1) if used_b is not None else None
    total_gb = round(alloc_b / _GIB, 1) if alloc_b and alloc_b >= (used_b or 0) else None
    return {
        "name": m_model.group(1).strip(),
        "load": load,
        "temp": None,
        "memUsedGB": used_gb,
        "memTotalGB": total_gb,
    }


class _IohidTemp:
    """Đọc cảm biến nhiệt độ IOHID (Apple Silicon) bằng ctypes thuần."""

    def __init__(self):
        self._ready = False
        self._failed = False
        self._client = None
        self._api = None
        self._prod_key = None

    def _init(self):
        if self._ready or self._failed:
            return self._ready
        import ctypes

        iokit = load_lib("IOKit")
        cf = cf_lib()
        if iokit is None or cf is None or not all(
            hasattr(iokit, f) for f in ("IOHIDEventSystemClientCreate", "IOHIDEventSystemClientSetMatching",
                                        "IOHIDEventSystemClientCopyServices", "IOHIDServiceClientCopyProperty",
                                        "IOHIDServiceClientCopyEvent", "IOHIDEventGetFloatValue")
        ):
            self._failed = True
            return False

        cf.CFDictionaryCreate.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p),
                                          ctypes.POINTER(ctypes.c_void_p), ctypes.c_long,
                                          ctypes.c_void_p, ctypes.c_void_p]
        cf.CFDictionaryCreate.restype = ctypes.c_void_p
        cf.CFNumberCreate.argtypes = [ctypes.c_void_p, ctypes.c_long, ctypes.c_void_p]
        cf.CFNumberCreate.restype = ctypes.c_void_p
        cf.CFArrayGetCount.argtypes = [ctypes.c_void_p]
        cf.CFArrayGetCount.restype = ctypes.c_long
        cf.CFArrayGetValueAtIndex.argtypes = [ctypes.c_void_p, ctypes.c_long]
        cf.CFArrayGetValueAtIndex.restype = ctypes.c_void_p

        iokit.IOHIDEventSystemClientCreate.argtypes = [ctypes.c_void_p]
        iokit.IOHIDEventSystemClientCreate.restype = ctypes.c_void_p
        iokit.IOHIDEventSystemClientSetMatching.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        iokit.IOHIDEventSystemClientCopyServices.argtypes = [ctypes.c_void_p]
        iokit.IOHIDEventSystemClientCopyServices.restype = ctypes.c_void_p
        iokit.IOHIDServiceClientCopyProperty.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        iokit.IOHIDServiceClientCopyProperty.restype = ctypes.c_void_p
        iokit.IOHIDServiceClientCopyEvent.argtypes = [ctypes.c_void_p, ctypes.c_int64, ctypes.c_int32, ctypes.c_int64]
        iokit.IOHIDServiceClientCopyEvent.restype = ctypes.c_void_p
        iokit.IOHIDEventGetFloatValue.argtypes = [ctypes.c_void_p, ctypes.c_int32]
        iokit.IOHIDEventGetFloatValue.restype = ctypes.c_double

        k1 = py_to_cfstr("PrimaryUsagePage")
        k2 = py_to_cfstr("PrimaryUsage")
        v1_c, v2_c = ctypes.c_int(0xFF00), ctypes.c_int(5)
        v1 = cf.CFNumberCreate(None, 9, ctypes.byref(v1_c))  # kCFNumberIntType = 9
        v2 = cf.CFNumberCreate(None, 9, ctypes.byref(v2_c))
        keys = (ctypes.c_void_p * 2)(k1, k2)
        vals = (ctypes.c_void_p * 2)(v1, v2)
        kcb = ctypes.c_void_p.in_dll(cf, "kCFTypeDictionaryKeyCallBacks")
        vcb = ctypes.c_void_p.in_dll(cf, "kCFTypeDictionaryValueCallBacks")
        matching = cf.CFDictionaryCreate(None, keys, vals, 2, ctypes.byref(kcb), ctypes.byref(vcb))
        for ref in (k1, k2, v1, v2):
            if ref:
                cf.CFRelease(ref)

        client = iokit.IOHIDEventSystemClientCreate(None)
        if not client:
            if matching:
                cf.CFRelease(matching)
            self._failed = True
            return False
        iokit.IOHIDEventSystemClientSetMatching(client, matching)
        if matching:
            cf.CFRelease(matching)
        self._client = client
        self._prod_key = py_to_cfstr("Product")
        self._api = (iokit, cf)
        self._ready = True
        return True

    def read(self):
        if not self._init():
            return None
        iokit, cf = self._api
        svcs = iokit.IOHIDEventSystemClientCopyServices(self._client)
        if not svcs:
            return None
        readings = []
        try:
            n = cf.CFArrayGetCount(svcs)
            for i in range(n):
                svc = cf.CFArrayGetValueAtIndex(svcs, i)
                ev = iokit.IOHIDServiceClientCopyEvent(svc, 15, 0, 0)  # kIOHIDEventTypeTemperature = 15
                if not ev:
                    continue
                try:
                    t = iokit.IOHIDEventGetFloatValue(ev, 15 << 16)
                finally:
                    cf.CFRelease(ev)
                name_cf = iokit.IOHIDServiceClientCopyProperty(svc, self._prod_key)
                name = cfstr_to_py(name_cf) if name_cf else ""
                readings.append((name, t))
        finally:
            cf.CFRelease(svcs)
        return pick_cpu_temp(readings)


class MacStats(StatsBackend):
    virtual_nic_prefixes = ("lo", "utun", "awdl", "llw", "bridge", "gif", "stf", "anpi", "ap")
    system_disk = "/"

    def __init__(self):
        super().__init__()
        self._ioreg = shutil.which("ioreg") if IS_MACOS else None
        self._hid = _IohidTemp()
        self._temp = None
        self._temp_at = -1e9

    @property
    def gpu_tool(self):
        return bool(self._smi or self._ioreg)

    def cpu_temp(self):
        if not IS_MACOS:
            return None
        now = time.monotonic()
        if now - self._temp_at >= _TEMP_CACHE_SEC:
            self._temp_at = now
            try:
                self._temp = self._hid.read()
            except Exception as e:
                log.debug("IOHID temp: %s", e)
                self._temp = None
        return self._temp

    def cpu_freq_ghz(self):
        # Trên Apple Silicon psutil.cpu_freq() đôi khi trả giá trị giả rất nhỏ (vd. 4 MHz → 0.0 GHz)
        f = super().cpu_freq_ghz()
        return f if f and f >= 0.1 else None

    async def read_gpu(self):
        if self._smi:
            return await super().read_gpu()
        if not (IS_MACOS and self._ioreg):
            return None
        try:
            out = await run_out([self._ioreg, "-r", "-c", "IOAccelerator", "-d", "1"], timeout=3)
            return parse_ioreg_gpu(out)
        except Exception as e:
            log.debug("ioreg GPU: %s", e)
            return None

    def disk_partitions(self):
        # bỏ các volume hệ thống của APFS (/System/Volumes/...) — chỉ giữ "/" và ổ ngoài (/Volumes/...)
        return [(d, m) for d, m in super().disk_partitions() if m == "/" or m.startswith("/Volumes/")]
