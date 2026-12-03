"""base.py — giao diện (interface) giữa phần điều khiển chung (sscpc.core) và hệ điều hành.

sscpc.core chỉ gọi các lớp dưới đây; mỗi hệ điều hành (sscpc.platform.linux / macos / windows)
kế thừa và ghi đè phần nó làm được. Phần nào chưa ghi đè thì giữ mặc định ở đây:
  - thao tác  → ném Unsupported  → điện thoại nhận ack error "unsupported";
  - đọc trạng thái → None / rỗng  → điện thoại hiện "không hỗ trợ" / ẩn ô.
Nhờ vậy một hệ điều hành mới chạy được ngay (số liệu CPU / RAM / mạng qua psutil là đa nền tảng),
rồi bổ sung dần từng backend mà không đụng tới sscpc.core.

Quy ước dữ liệu (đơn vị chung, không phụ thuộc hệ điều hành) ghi ở docstring từng phương thức.
"""
import asyncio
import os
import shutil

from .common import nvidia_smi_gpu


class Unsupported(Exception):
    """Máy / hệ điều hành này không làm được thao tác → ack {"ok":false,"error":"unsupported"}."""

    code = "unsupported"


# ================================================================ âm thanh
class AudioBackend:
    """Âm lượng / tắt tiếng / mic / thiết bị ra của thiết bị ra mặc định."""

    async def read(self):
        """→ {"volume": 0–100, "muted": bool, "micMuted": bool,
              "output": id thiết bị ra đang dùng | None, "outputs": [{"id", "name"}, ...]}
        Ném Unsupported nếu hệ điều hành chưa có backend; lỗi khác → core giữ trạng thái cũ."""
        raise Unsupported()

    async def set_volume(self, pct):
        """pct: int 0–100 (core đã kiểm tra + giới hạn)."""
        raise Unsupported()

    async def set_muted(self, muted):
        raise Unsupported()

    async def toggle_mute(self):
        raise Unsupported()

    async def toggle_mic(self):
        """→ None, hoặc mã lỗi (vd. "no-mic")."""
        raise Unsupported()

    async def set_output(self, oid):
        """oid: một "id" trong outputs của read(). → None, hoặc mã lỗi (vd. "unknown-output")."""
        raise Unsupported()

    async def watch_changes(self, notify):
        """Chạy mãi; gọi notify() mỗi khi âm thanh đổi từ phía PC (phím âm lượng, cắm tai nghe…).
        Mặc định: không có sự kiện → core chỉ làm mới định kỳ."""
        await asyncio.Event().wait()


class BrightnessBackend:
    """Độ sáng màn hình 0–100. Không hỗ trợ → get() trả None ("Không hỗ trợ" trên điện thoại)."""

    async def init(self):
        """Gọi một lần lúc khởi động (dò màn hình…)."""

    def get(self):
        """→ int 0–100 | None. Phải nhanh (gọi mỗi lần đọc âm thanh): backend chậm thì tự giữ cache."""
        return None

    async def set(self, pct):
        """pct: số 0–100 (đã kiểm tra kiểu). → None | mã lỗi."""
        return "unsupported"


# ================================================================ nhạc / video
class MediaBackend:
    """Danh sách trình phát và điều khiển từng trình phát."""

    async def players(self):
        """→ list trình phát, mỗi cái là dict:
            {"id": str duy nhất, "identity": tên ứng dụng,
             "status": "playing" | "paused" | "stopped",
             "title": str, "artist": str, "url": str (đường dẫn nội dung, có thể ""),
             "artUrl": str, "length": giây (float, 0 = không rõ), "pos": giây (float),
             "shuffle": bool | None (None = không hỗ trợ),
             "loop": "none" | "playlist" | "track" | None}
        Backend được thêm khoá riêng bắt đầu bằng "_" (core không đọc), dùng lại trong control().
        Chưa hỗ trợ → ném Unsupported."""
        raise Unsupported()

    async def control(self, player, action, value=None):
        """player: một phần tử từ players(). action (core đã kiểm tra giá trị):
        "playPause" | "next" | "prev" | "pause" | "seek" (value: giây ≥ 0)
        | "setShuffle" (bool) | "setLoop" ("none" | "playlist" | "track")."""
        raise Unsupported()


# ================================================================ số liệu máy
class StatsBackend:
    """Phần số liệu phụ thuộc hệ điều hành. Mặc định dùng psutil (đa nền tảng) ở mức chung nhất."""

    #: tiền tố tên card mạng ảo, không tính vào lưu lượng
    virtual_nic_prefixes = ()
    #: ổ hệ thống cho trường "disk"
    system_disk = os.path.abspath(os.sep)

    def __init__(self):
        self._smi = shutil.which("nvidia-smi")

    @property
    def gpu_tool(self):
        """Có công cụ đọc GPU (nvidia-smi…) → kiểm lại thường xuyên kể cả khi lần này đọc lỗi."""
        return bool(self._smi)

    def cpu_temp(self):
        """→ °C (int) | None"""
        return None

    def cpu_freq_ghz(self):
        import psutil

        try:
            f = psutil.cpu_freq()
            return round(f.current / 1000, 1) if f and f.current else None
        except Exception:
            return None

    def cpu_fan_rpm(self):
        import psutil

        try:
            fans = psutil.sensors_fans()
        except Exception:  # không có trên Windows / macOS → AttributeError
            return None
        entries = [e for v in fans.values() for e in v if e.current]
        if not entries:
            return None
        cpu = [e for e in entries if "cpu" in e.label.lower()]
        return int((cpu or entries)[0].current)

    async def read_gpu(self):
        """→ {"name", "load", "temp", "memUsedGB", "memTotalGB"} | None (không có GPU rời)."""
        if self._smi:
            return await nvidia_smi_gpu(self._smi)
        return None

    def disk_partitions(self):
        """→ [(device, mountpoint)] các ổ thật đáng hiển thị (core tự bỏ trùng device + ổ < 1 GB)."""
        import psutil

        try:
            return [(p.device, p.mountpoint) for p in psutil.disk_partitions(all=False)]
        except OSError:
            return []

    def disk_label(self, device, mount):
        """Tên hiển thị của ổ."""
        if mount == self.system_disk:
            return "System"
        return os.path.basename(mount.rstrip("/\\")) or mount


# ================================================================ hệ thống
class SystemBackend:
    """Khóa máy / mở ứng dụng / chuông. Chính sách (--dry-run) nằm ở core, backend chỉ thực hiện.
    Cố ý không có ngủ / khởi động lại / tắt máy."""

    def describe(self, action):
        """Mô tả lệnh sẽ chạy cho log, vd. "loginctl lock-session".
        action: "lock" | "browser". None = không hỗ trợ."""
        return None

    async def lock(self):
        raise Unsupported()

    async def open_browser(self):
        raise Unsupported()

    async def screenshot(self):
        raise Unsupported()

    async def fullscreen(self):
        raise Unsupported()

    async def bell(self, times=3):
        """Chuông hết giờ (không được ném lỗi). Mặc định: không có chuông."""


# ================================================================ bàn phím (đếm tốc độ gõ)
class KeyboardBackend:
    """Đếm SỐ LẦN nhấn phím (không bao giờ đọc / gửi phím nào)."""

    #: gợi ý trong log khi thiếu quyền đọc bàn phím
    no_access_hint = "không có quyền đọc bàn phím"

    def open(self, loop, on_keys):
        """Mở bàn phím mới cắm, đóng cái đã rút (gọi lại mỗi vài giây). Khi có phím nhấn gọi
        on_keys(n) trên vòng sự kiện `loop`.
        → (available: bool, error: None | "no-access" | "no-keyboard" | "unsupported", số thiết bị)"""
        return False, "unsupported", 0

    def close_all(self):
        """Đóng mọi thiết bị đang đọc."""


# ================================================================ thu âm thanh đang phát (sóng âm)
class CaptureStream:
    async def readexactly(self, n):
        """Đọc đúng n byte PCM s16le mono; hết luồng → asyncio.IncompleteReadError."""
        raise asyncio.IncompleteReadError(b"", n)

    async def close(self):
        pass


class AudioCaptureBackend:
    """Thu âm thanh ĐANG PHÁT RA thiết bị ra mặc định (loopback / monitor)."""

    unavailable_msg = "Chưa hỗ trợ thu âm thanh trên hệ điều hành này → điện thoại dùng sóng giả lập"

    def available(self):
        return False

    async def open(self, rate):
        """→ CaptureStream PCM s16le mono `rate` Hz của thiết bị ra mặc định HIỆN TẠI."""
        raise Unsupported()


# ================================================================ gom lại
class Platform:
    """Bộ backend của một hệ điều hành. Lớp con ghi đè make_*() để thay backend cụ thể."""

    name = "generic"

    def __init__(self):
        self.audio = self.make_audio()
        self.brightness = self.make_brightness()
        self.media = self.make_media()
        self.stats = self.make_stats()
        self.system = self.make_system()
        self.keyboard = self.make_keyboard()
        self.capture = self.make_capture()

    def make_audio(self):
        return AudioBackend()

    def make_brightness(self):
        return BrightnessBackend()

    def make_media(self):
        return MediaBackend()

    def make_stats(self):
        return StatsBackend()

    def make_system(self):
        return SystemBackend()

    def make_keyboard(self):
        return KeyboardBackend()

    def make_capture(self):
        return AudioCaptureBackend()

    def cache_dir(self):
        """Thư mục cache của server (lời bài hát đã tải…). Mặc định theo XDG: ~/.cache/ssc."""
        base = os.environ.get("XDG_CACHE_HOME") or os.path.join(os.path.expanduser("~"), ".cache")
        return os.path.join(base, "ssc")


def create():
    return Platform()
