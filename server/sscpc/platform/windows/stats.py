"""stats.py (Windows) — card mạng ảo, ổ đĩa, nhiệt độ CPU.

CPU / RAM / mạng / ổ / GPU NVIDIA dùng phần chung (psutil, nvidia-smi). Riêng nhiệt độ CPU: Windows
không có API chuẩn cho tài khoản thường (MSAcpi_ThermalZoneTemperature cần quyền quản trị và thường
sai) → đọc từ LibreHardwareMonitor / OpenHardwareMonitor nếu đang chạy (chúng công bố cảm biến qua
WMI). Không có → None (điện thoại ẩn nhiệt độ).
"""
import logging
import os
import subprocess
import threading
import time

from ..base import StatsBackend
from ._win import IS_WINDOWS, no_window_flags

log = logging.getLogger("ssc.stats")

TEMP_POLL_SEC = 5.0
TEMP_RETRY_SEC = 60.0  # chưa bật LibreHardwareMonitor → thử lại thưa
TEMP_STALE_SEC = 30.0
HW_NAMESPACES = ("root/LibreHardwareMonitor", "root/OpenHardwareMonitor")
_PS_TEMPS = ("Get-CimInstance -Namespace %s -ClassName Sensor -Filter \"SensorType='Temperature'\""
             " -ErrorAction Stop | ForEach-Object { \"$($_.Identifier)|$($_.Name)|$($_.Value)\" }")
_PREFERRED = ("cpu package", "core (tctl/tdie)", "tctl", "tdie", "package")


def pick_cpu_temp(text):
    """Dòng "Identifier|Name|Value" → nhiệt độ CPU (int) | None.
    Ưu tiên cảm biến cả gói (Intel "CPU Package", AMD "Core (Tctl/Tdie)"), không có thì lấy nóng nhất."""
    cpu = []
    for line in (text or "").splitlines():
        parts = line.strip().split("|")
        if len(parts) != 3 or "cpu" not in parts[0].lower():
            continue
        try:
            v = float(parts[2].replace(",", "."))
        except ValueError:
            continue
        if 0 < v < 150:
            cpu.append((parts[1].strip().lower(), v))
    if not cpu:
        return None
    for pref in _PREFERRED:
        for name, v in cpu:
            if name.startswith(pref):
                return round(v)
    return round(max(v for _, v in cpu))


class _TempReader(threading.Thread):
    def __init__(self):
        super().__init__(name="hw-temp", daemon=True)
        self.value = None
        self.at = 0.0
        self.source = None

    def _query(self, ns):
        r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", _PS_TEMPS % ns],
                           capture_output=True, text=True, timeout=15, creationflags=no_window_flags())
        return pick_cpu_temp(r.stdout) if r.returncode == 0 else None

    def run(self):
        while True:
            namespaces = (self.source,) if self.source else HW_NAMESPACES
            temp = None
            for ns in namespaces:
                try:
                    temp = self._query(ns)
                except (OSError, subprocess.SubprocessError):
                    temp = None
                if temp is not None:
                    if self.source != ns:
                        log.info("Nhiệt độ CPU: đọc từ %s", ns.split("/")[-1])
                    self.source = ns
                    break
            if temp is None:
                self.source = None
            else:
                self.value, self.at = temp, time.monotonic()
            time.sleep(TEMP_POLL_SEC if temp is not None else TEMP_RETRY_SEC)


class WinStats(StatsBackend):
    virtual_nic_prefixes = ("Loopback", "vEthernet", "VirtualBox", "VMware", "Bluetooth")
    system_disk = os.environ.get("SystemDrive", "C:") + "\\"

    def __init__(self):
        super().__init__()
        self._temp = None

    def cpu_temp(self):
        if not IS_WINDOWS:
            return None
        if self._temp is None:  # khởi động luồng đọc ở lần gọi đầu (chỉ khi server thật sự gửi stats)
            self._temp = _TempReader()
            self._temp.start()
        if self._temp.value is None or time.monotonic() - self._temp.at > TEMP_STALE_SEC:
            return None
        return self._temp.value

    def disk_partitions(self):
        # bỏ ổ CD / ổ chưa có đĩa (fstype rỗng)
        import psutil

        try:
            parts = psutil.disk_partitions(all=False)
        except OSError:
            return []
        return [(p.device, p.mountpoint) for p in parts if p.fstype and "cdrom" not in p.opts]

    def disk_label(self, device, mount):
        if mount == self.system_disk:
            return "System"
        return mount.rstrip("\\") or mount  # "D:"
