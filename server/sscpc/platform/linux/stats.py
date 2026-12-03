"""stats.py (Linux) — nhiệt độ CPU theo chip (coretemp / k10temp…), GPU AMD qua sysfs,
lọc ổ đĩa (bỏ snap/loop, hệ thống ảo, ổ mạng) và đặt tên theo nhãn phân vùng."""
import glob
import os

from ..base import StatsBackend

# Thứ tự ưu tiên cảm biến nhiệt độ CPU
_TEMP_CHIPS = ("coretemp", "k10temp", "zenpower", "cpu_thermal", "acpitz")

# Ổ đĩa: chỉ lấy ổ thật trên máy — bỏ snap/loop, hệ thống ảo, phân vùng EFI, và ổ mạng / FUSE
# (disk_usage trên ổ mạng bị treo sẽ chặn cả vòng sự kiện). fuseblk = NTFS/exFAT qua ntfs-3g → giữ.
_SKIP_FS = {"squashfs", "tmpfs", "devtmpfs", "overlay", "nfs", "nfs4", "cifs", "smb3", "smbfs",
            "fuse.sshfs", "fuse.rclone", "9p", "iso9660", "udf"}
_SKIP_MOUNT_PREFIX = ("/snap/", "/boot", "/var/snap/", "/run/", "/proc", "/sys", "/dev")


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


class LinuxStats(StatsBackend):
    virtual_nic_prefixes = ("lo", "veth", "docker", "br-", "virbr", "vmnet", "tun", "tap", "wg", "zt")
    system_disk = "/"

    def cpu_temp(self):
        import psutil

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

    async def read_gpu(self):
        """NVIDIA qua nvidia-smi, nếu không có / lỗi thì AMD qua sysfs."""
        gpu = await super().read_gpu()
        return gpu if gpu is not None else _amd_gpu()

    def disk_partitions(self):
        import psutil

        try:
            parts = psutil.disk_partitions(all=False)
        except OSError:
            return []
        return [(p.device, p.mountpoint) for p in parts
                if not (p.fstype in _SKIP_FS or p.mountpoint.startswith(_SKIP_MOUNT_PREFIX)
                        or p.device.startswith("/dev/loop"))]

    def disk_label(self, device, mount):
        """Nhãn phân vùng (/dev/disk/by-label) nếu có, "/" → "System", còn lại tên thư mục mount."""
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
