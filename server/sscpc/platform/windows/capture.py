"""capture.py (Windows) — thu âm thanh ĐANG PHÁT RA thiết bị ra mặc định bằng WASAPI loopback,
qua thư viện `soundcard` (pip install soundcard numpy). Âm thanh không rời khỏi PC.

Luồng thu chạy trong một thread riêng (soundcard chặn khi đọc), đẩy PCM s16le mono vào vòng asyncio.
WASAPI loopback KHÔNG trả dữ liệu khi không có gì đang phát → readexactly() tự trả khung im lặng
sau SILENCE_SEC để core vẫn gửi nhịp sống và kiểm tra được việc dừng / đổi thiết bị.
"""
import array
import asyncio
import logging
import threading
import warnings

from ..base import AudioCaptureBackend, CaptureStream
from ._win import IS_WINDOWS, has_modules, warn_once

log = logging.getLogger("ssc.viz")

BLOCK = 882  # khung mỗi lần đọc (~40 ms ở 22050 Hz)
SILENCE_SEC = 0.25
MAX_BUFFER_SEC = 1.0  # vòng asyncio chậm → bỏ dữ liệu cũ, không để sóng âm trễ dần


def to_s16le(samples):
    """Mẫu float [-1, 1] (numpy 1 chiều hoặc list) → bytes PCM s16le."""
    try:
        import numpy as np

        x = np.clip(np.asarray(samples, dtype=np.float32), -1.0, 1.0)
        return (x * 32767.0).astype("<i2").tobytes()
    except ImportError:
        a = array.array("h", (int(max(-1.0, min(1.0, v)) * 32767) for v in samples))
        return a.tobytes()


def mono(block):
    """numpy (khung, kênh) → (khung,) trung bình các kênh."""
    return block.mean(axis=1) if getattr(block, "ndim", 1) == 2 else block


class _LoopbackStream(CaptureStream):
    def __init__(self, loop, rate):
        self.loop = loop
        self.rate = rate
        self._buf = bytearray()
        self._data = asyncio.Event()
        self._stop = threading.Event()
        self._done = False
        self.error = None
        self._thread = threading.Thread(target=self._run, name="wasapi-loopback", daemon=True)
        self._thread.start()

    # ------------------------------------------------------------ luồng thu
    def _run(self):
        try:
            # KHÔNG tự CoInitializeEx ở đây: soundcard tự khởi tạo COM khi import và coi S_FALSE
            # ("luồng đã khởi tạo") là lỗi → hỏng luồng thu, có thể làm crash cả tiến trình.
            import soundcard as sc

            # mất vài mẫu khi máy bận → soundcard cảnh báo liên tục; sóng âm không cần liền mạch
            warnings.filterwarnings("ignore", message="data discontinuity")
            spk = sc.default_speaker()
            mic = sc.get_microphone(id=str(spk.name), include_loopback=True)
            with mic.recorder(samplerate=self.rate, blocksize=BLOCK) as rec:
                while not self._stop.is_set():
                    data = rec.record(numframes=BLOCK)
                    if len(data):
                        self.loop.call_soon_threadsafe(self._feed, to_s16le(mono(data)))
        except Exception as e:
            self.error = e
            warn_once("capture:%s" % type(e).__name__, "Thu WASAPI loopback lỗi: %s", e)
        finally:
            try:
                self.loop.call_soon_threadsafe(self._finish)
            except RuntimeError:  # vòng sự kiện đã đóng
                pass

    def _feed(self, data):
        self._buf += data
        limit = int(self.rate * MAX_BUFFER_SEC) * 2
        if len(self._buf) > limit:
            del self._buf[:len(self._buf) - limit]
        self._data.set()

    def _finish(self):
        self._done = True
        self._data.set()

    # ------------------------------------------------------------ phía asyncio
    async def readexactly(self, n):
        while len(self._buf) < n:
            if self._done:
                raise asyncio.IncompleteReadError(bytes(self._buf), n)
            self._data.clear()
            try:
                await asyncio.wait_for(self._data.wait(), SILENCE_SEC)
            except asyncio.TimeoutError:
                if not self._buf:
                    return bytes(n)  # không có gì đang phát → khung im lặng
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    async def close(self):
        self._stop.set()
        await asyncio.get_running_loop().run_in_executor(None, self._thread.join, 1.0)


class WasapiCapture(AudioCaptureBackend):
    unavailable_msg = ("Thiếu thư viện thu âm (pip install soundcard numpy) → không gửi sóng âm "
                       "(điện thoại dùng sóng giả lập)")

    def available(self):
        return IS_WINDOWS and has_modules("soundcard", "numpy")

    async def open(self, rate):
        return _LoopbackStream(asyncio.get_running_loop(), rate)
