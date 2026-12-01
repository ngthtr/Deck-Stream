"""stats.py — CPU / nhiệt độ / xung nhịp / quạt / RAM / GPU / ổ đĩa / mạng / thời gian bật máy.

psutil cho phần lớn số liệu. GPU: NVIDIA qua `nvidia-smi` (chạy nền mỗi 2 giây, không chặn
vòng sự kiện), AMD qua sysfs (gpu_busy_percent, mem_info_vram_*). Không có GPU rời → "gpu": null.
"""
import asyncio
import glob
import logging
import os
import shutil
import time

import psutil

log = logging.getLogger("ssc.stats")

# Giao diện mạng ảo không tính vào lưu lượng thật
_VIRTUAL_NIC = ("lo", "veth", "docker", "br-", "virbr", "vmnet", "tun", "tap", "wg", "zt")
# Thứ tự ưu tiên cảm biến nhiệt độ CPU
_TEMP_CHIPS = ("coretemp", "k10temp", "zenpower", "cpu_thermal", "acpitz")


def _cpu_temp():
    try:
        temps = psutil.sensors_temperatures()
    except Exception:
        return None
    for chip in _TEMP_CHIPS:
        entries = temps.get(chip)
        if not entries:
            continue
        for e in entries:  # Intel: "Package id 0", AMD: "Tctl"/"Tdie"
            if e.label.startswith(("Package", "Tctl", "Tdie")):
                return round(e.current)
        return round(max(e.current for e in entries))
    return None


def _cpu_freq_ghz():
    try:
        f = psutil.cpu_freq()
        return round(f.current / 1000, 1) if f and f.current else None
    except Exception:
        return None


def _cpu_fan_rpm():
    try:
        fans = psutil.sensors_fans()
    except Exception:
        return None
    entries = [e for v in fans.values() for e in v if e.current]
    if not entries:
        return None
    cpu = [e for e in entries if "cpu" in e.label.lower()]
    return int((cpu or entries)[0].current)


def _num(text, div=1, nd=None):
    """'962' → 962 / div (làm tròn nd chữ số); '[N/A]' → None."""
    try:
        return round(float(text) / div, nd)
    except ValueError:
        return None


def _read_int(path):
    try:
        with open(path) as f:
            return int(f.read().strip())
    except (OSError, ValueError):
        return None


def _amd_gpu():
    """Card AMD (amdgpu) qua sysfs; None nếu không có."""
    for dev in sorted(glob.glob("/sys/class/drm/card*/device")):
        busy = _read_int(os.path.join(dev, "gpu_busy_percent"))
        if busy is None:
            continue
        used = _read_int(os.path.join(dev, "mem_info_vram_used"))
        total = _read_int(os.path.join(dev, "mem_info_vram_total"))
        temp = None
        for h in glob.glob(os.path.join(dev, "hwmon/hwmon*/temp1_input")):
            t = _read_int(h)
            temp = round(t / 1000) if t else None
        gib = float(1 << 30)
        return {
            "name": "AMD GPU",
            "load": busy,
            "temp": temp,
            "memUsedGB": round(used / gib, 1) if used is not None else None,
            "memTotalGB": round(total / gib, 1) if total else None,
        }
    return None


# Ổ đĩa: chỉ lấy ổ thật trên máy — bỏ snap/loop, hệ thống ảo, phân vùng EFI, và ổ mạng / FUSE
# (disk_usage trên ổ mạng bị treo sẽ chặn cả vòng sự kiện). fuseblk = NTFS/exFAT qua ntfs-3g → giữ.
_SKIP_FS = {"squashfs", "tmpfs", "devtmpfs", "overlay", "nfs", "nfs4", "cifs", "smb3", "smbfs",
            "fuse.sshfs", "fuse.rclone", "9p", "iso9660", "udf"}
_SKIP_MOUNT_PREFIX = ("/snap/", "/boot", "/var/snap/", "/run/", "/proc", "/sys", "/dev")
_DISK_LIST_TTL = 10.0  # quét lại danh sách mount mỗi 10s (cắm/rút ổ USB tự hiện/ẩn)


def _disk_label(device, mount):
    """Tên hiển thị: nhãn phân vùng (/dev/disk/by-label) nếu có, "/" → "System", còn lại tên thư mục mount."""
    by_label = "/dev/disk/by-label"
    try:
        real = os.path.realpath(device)
        for name in os.listdir(by_label):
            if os.path.realpath(os.path.join(by_label, name)) == real:
                return name.replace("\\x20", " ")
    except OSError:
        pass
    if mount == "/":
        return "System"
    return os.path.basename(mount.rstrip("/")) or mount


class StatsProvider:
    def __init__(self):
        psutil.cpu_percent(None)  # mồi: lần gọi đầu luôn trả 0
        self._net_t = time.monotonic()
        self._net = self._net_bytes()
        self.gpu = None  # cập nhật bởi watch_gpu()
        self._disk_path = "/"
        self._disk_list = []  # [(id=mount, name, mount)]
        self._disk_list_t = -1e9

    async def watch_gpu(self, period=2.0):
        """Cập nhật self.gpu định kỳ (NVIDIA qua nvidia-smi, nếu không thì AMD qua sysfs)."""
        smi = shutil.which("nvidia-smi")
        while True:
            gpu = None
            if smi:
                try:
                    proc = await asyncio.create_subprocess_exec(
                        smi, "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total",
                        "--format=csv,noheader,nounits",
                        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
                    )
                    out, _ = await asyncio.wait_for(proc.communicate(), 3)
                    line = out.decode().strip().splitlines()[0]
                    name, load, temp, used, total = [x.strip() for x in line.split(",")]
                    gpu = {
                        "name": name.replace("NVIDIA ", ""),
                        "load": _num(load, 1),
                        "temp": _num(temp, 1),
                        "memUsedGB": _num(used, 1024, 1),
                        "memTotalGB": _num(total, 1024, 1),
                    }
                except Exception as e:  # driver lỗi / không có card → thử AMD
                    log.debug("nvidia-smi lỗi: %s", e)
            if gpu is None:
                gpu = _amd_gpu()
            self.gpu = gpu
            if gpu is None and not smi:
                period = max(period, 30.0)  # không có GPU rời: kiểm lại thưa thôi
            await asyncio.sleep(period)

    @staticmethod
    def _net_bytes():
        rx = tx = 0
        for name, c in psutil.net_io_counters(pernic=True).items():
            if name.startswith(_VIRTUAL_NIC):
                continue
            rx += c.bytes_recv
            tx += c.bytes_sent
        return rx, tx

    def _disk_mounts(self):
        now = time.monotonic()
        if now - self._disk_list_t < _DISK_LIST_TTL:
            return self._disk_list
        out, seen = [], set()
        try:
            parts = psutil.disk_partitions(all=False)
        except OSError:
            parts = []
        for p in parts:
            m = p.mountpoint
            if p.fstype in _SKIP_FS or m.startswith(_SKIP_MOUNT_PREFIX) or p.device.startswith("/dev/loop"):
                continue
            if p.device in seen:  # cùng phân vùng mount nhiều nơi (bind mount) → lấy chỗ đầu
                continue
            seen.add(p.device)
            out.append((m, _disk_label(p.device, m), m))
        out.sort(key=lambda d: (d[2] != "/", d[1].lower()))  # ổ hệ thống trước, còn lại theo tên
        self._disk_list, self._disk_list_t = out, now
        return out

    def _disks(self):
        gib = float(1 << 30)
        res = []
        for did, name, mount in self._disk_mounts():
            try:
                du = psutil.disk_usage(mount)
            except OSError:
                continue  # vừa rút ổ
            if du.total < (1 << 30):  # < 1 GB: phân vùng phụ, không đáng hiện
                continue
            res.append({"id": did, "name": name, "mount": mount,
                        "usedGB": round(du.used / gib), "totalGB": round(du.total / gib)})
        return res

    def sample(self) -> dict:
        now = time.monotonic()
        rx, tx = self._net_bytes()
        dt = max(0.001, now - self._net_t)
        down = max(0, rx - self._net[0]) / dt / 1e6
        up = max(0, tx - self._net[1]) / dt / 1e6
        self._net_t, self._net = now, (rx, tx)

        vm = psutil.virtual_memory()
        gib = float(1 << 30)
        try:
            du = psutil.disk_usage(self._disk_path)
            disk = {"usedGB": round(du.used / gib), "totalGB": round(du.total / gib)}
        except OSError:
            disk = None
        return {
            "type": "stats",
            "cpu": {"load": round(psutil.cpu_percent(None)), "temp": _cpu_temp(),
                    "freqGHz": _cpu_freq_ghz(), "fanRpm": _cpu_fan_rpm()},
            "ram": {"usedGB": round((vm.total - vm.available) / gib, 1), "totalGB": round(vm.total / gib, 1)},
            "gpu": self.gpu,
            "disk": disk,
            "disks": self._disks(),
            "net": {"downMBps": round(down, 2), "upMBps": round(up, 2)},
            "uptimeSec": int(time.time() - psutil.boot_time()),
        }
