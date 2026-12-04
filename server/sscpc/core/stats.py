"""stats.py — message "stats": CPU / RAM / GPU / ổ đĩa / mạng / thời gian bật máy.

Phần đa nền tảng dùng psutil trực tiếp (tải CPU, RAM, lưu lượng mạng, dung lượng ổ, boot time);
phần phụ thuộc hệ điều hành (nhiệt độ, quạt, GPU, danh sách ổ, card mạng ảo) lấy từ StatsBackend.
"""
import asyncio
import time

import psutil

_DISK_LIST_TTL = 10.0  # quét lại danh sách ổ mỗi 10s (cắm/rút ổ USB tự hiện/ẩn)
_GIB = float(1 << 30)


class StatsService:
    def __init__(self, backend):
        self.backend = backend
        psutil.cpu_percent(None)  # mồi: lần gọi đầu luôn trả 0
        self._net_t = time.monotonic()
        self._net = self._net_bytes()
        self.gpu = None  # cập nhật bởi watch_gpu()
        self._disk_list = []  # [(id=mount, name, mount)]
        self._disk_list_t = -1e9

    async def watch_gpu(self, period=2.0):
        """Cập nhật self.gpu định kỳ."""
        while True:
            gpu = await self.backend.read_gpu()
            self.gpu = gpu
            if gpu is None and not self.backend.gpu_tool:
                period = max(period, 30.0)  # không có GPU rời: kiểm lại thưa thôi
            await asyncio.sleep(period)

    def _net_bytes(self):
        skip = tuple(self.backend.virtual_nic_prefixes)
        rx = tx = 0
        for name, c in psutil.net_io_counters(pernic=True).items():
            if skip and name.startswith(skip):
                continue
            rx += c.bytes_recv
            tx += c.bytes_sent
        return rx, tx

    def _disk_mounts(self):
        now = time.monotonic()
        if now - self._disk_list_t < _DISK_LIST_TTL:
            return self._disk_list
        out, seen = [], set()
        for device, mount in self.backend.disk_partitions():
            if device in seen:  # cùng phân vùng mount nhiều nơi (bind mount) → lấy chỗ đầu
                continue
            seen.add(device)
            out.append((mount, self.backend.disk_label(device, mount), mount))
        sys_disk = self.backend.system_disk
        out.sort(key=lambda d: (d[2] != sys_disk, d[1].lower()))  # ổ hệ thống trước, còn lại theo tên
        self._disk_list, self._disk_list_t = out, now
        return out

    def _disks(self):
        res = []
        for did, name, mount in self._disk_mounts():
            try:
                du = psutil.disk_usage(mount)
            except OSError:
                continue  # vừa rút ổ
            if du.total < (1 << 30):  # < 1 GB: phân vùng phụ, không đáng hiện
                continue
            res.append({"id": did, "name": name, "mount": mount,
                        "usedGB": round(du.used / _GIB), "totalGB": round(du.total / _GIB)})
        return res

    def _battery(self):
        try:
            b = psutil.sensors_battery()
        except Exception:
            return None
        if not b or b.percent is None:
            return None
        return {"pct": max(0, min(100, int(round(b.percent)))), "charging": bool(b.power_plugged)}

    def sample(self) -> dict:
        b = self.backend
        now = time.monotonic()
        rx, tx = self._net_bytes()
        dt = max(0.001, now - self._net_t)
        down = max(0, rx - self._net[0]) / dt / 1e6
        up = max(0, tx - self._net[1]) / dt / 1e6
        self._net_t, self._net = now, (rx, tx)

        vm = psutil.virtual_memory()
        try:
            du = psutil.disk_usage(b.system_disk)
            disk = {"usedGB": round(du.used / _GIB), "totalGB": round(du.total / _GIB)}
        except OSError:
            disk = None
        return {
            "type": "stats",
            "cpu": {"load": round(psutil.cpu_percent(None)), "temp": b.cpu_temp(),
                    "freqGHz": b.cpu_freq_ghz(), "fanRpm": b.cpu_fan_rpm()},
            "ram": {"usedGB": round((vm.total - vm.available) / _GIB, 1), "totalGB": round(vm.total / _GIB, 1)},
            "gpu": self.gpu,
            "disk": disk,
            "disks": self._disks(),
            "net": {"downMBps": round(down, 2), "upMBps": round(up, 2)},
            "battery": self._battery(),
            "uptimeSec": int(time.time() - psutil.boot_time()),
        }
