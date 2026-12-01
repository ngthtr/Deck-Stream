"""viz.py — sóng âm cho ô media trên điện thoại.

Thu âm thanh ĐANG PHÁT RA loa/tai nghe (nguồn "monitor" của thiết bị ra mặc định) bằng `parec`
(PulseAudio hoặc PipeWire-Pulse), chia thành BANDS dải tần (trầm → bổng, chia theo thang log),
gửi ~25 lần/giây: {"type":"viz","bands":[0–100, ...]}. Âm thanh không rời khỏi PC.

- Chỉ thu khi có điện thoại đăng ký (cmd viz.subscribe true — trang Điều khiển đang hiển thị);
  hết người đăng ký thì đợi LINGER_SEC rồi mới dừng (vuốt qua lại giữa các trang không bật/tắt liên tục).
- Đổi thiết bị ra (tai nghe ↔ loa) → khởi động lại parec để theo thiết bị mới.
- Không có parec / lỗi → không gửi gì; điện thoại tự dùng sóng giả lập.
- Im lặng → chỉ gửi khung 0 mỗi 0.5 giây (nhịp sống, để điện thoại biết vẫn là dữ liệu thật).
- Có numpy thì dùng FFT (~0.05 ms/khung); không có thì Goertzel thuần Python (~2 ms/khung).
"""
import array
import asyncio
import json
import logging
import math
import shutil
import time

from .ws import WSClosed

try:
    import numpy as np
except ImportError:  # numpy là tuỳ chọn
    np = None

log = logging.getLogger("ssc.viz")

RATE = 22050
HOP = 882  # mẫu mỗi khung → 25 khung/giây
WIN = 1024  # cửa sổ phân tích
BANDS = 24
F_LO, F_HI = 45.0, 10000.0
RANGE_DB = 36.0  # dải động hiển thị dưới đỉnh tự cân (AGC)
TILT_DB_PER_OCT = 4.5  # bù phổ "hồng": dải cao vốn ít năng lượng hơn
GATE_DBFS = -72.0  # dưới mức này coi là im lặng
AGC_FALL_DB = 0.08  # đỉnh tham chiếu hạ bấy nhiêu dB mỗi khung (~2 dB/s)
SILENT_EVERY = 0.5
LINGER_SEC = 5.0


def _band_edges():
    r = (F_HI / F_LO) ** (1.0 / BANDS)
    return [F_LO * r ** i for i in range(BANDS + 1)]


class VizService:
    def __init__(self, hub):
        self.hub = hub
        self.subs = set()
        self._task = None
        self._stop_at = None
        self._edges = _band_edges()
        self._centers = [math.sqrt(a * b) for a, b in zip(self._edges, self._edges[1:])]
        self._tilt = [TILT_DB_PER_OCT * math.log2(c / 1000.0) for c in self._centers]
        self._ref_db = -20.0
        self._warned = False
        self._closing = False
        if np is not None:
            self._win = np.hanning(WIN).astype(np.float32)
            freqs = np.fft.rfftfreq(WIN, 1.0 / RATE)
            self._bins = []
            for lo, hi in zip(self._edges, self._edges[1:]):
                idx = np.nonzero((freqs >= lo) & (freqs < hi))[0]
                if not len(idx):  # dải trầm hẹp hơn 1 bin → lấy bin gần tâm nhất
                    idx = np.array([int(np.argmin(np.abs(freqs - math.sqrt(lo * hi))))])
                self._bins.append((int(idx[0]), int(idx[-1]) + 1))
        else:
            self._coef = [2 * math.cos(2 * math.pi * c / RATE) for c in self._centers]

    # ------------------------------------------------------------ đăng ký
    def subscribe(self, ws, on):
        if on:
            self.subs.add(ws)
        else:
            self.subs.discard(ws)
        self._sync()

    def drop(self, ws):
        self.subs.discard(ws)
        self._sync()

    def _sync(self):
        if self.subs:
            self._stop_at = None
            if self._task is None or self._task.done():
                self._task = asyncio.create_task(self._run())
        elif self._task is not None and self._stop_at is None:
            self._stop_at = time.monotonic() + LINGER_SEC

    def stop(self):
        self._closing = True
        if self._task is not None:
            self._task.cancel()
            self._task = None

    # ------------------------------------------------------------ thu + phân tích
    async def _run(self):
        parec = shutil.which("parec")
        if not parec:
            if not self._warned:
                log.warning("Không có parec → không gửi sóng âm (điện thoại dùng sóng giả lập)")
                self._warned = True
            self._task = None
            return
        log.info("Bắt đầu thu sóng âm (%s)", "numpy FFT" if np is not None else "Goertzel thuần Python")
        try:
            while True:
                if self._should_stop():
                    break
                output = self._output()
                proc = await asyncio.create_subprocess_exec(
                    parec, "--device=@DEFAULT_MONITOR@", "--format=s16le", "--rate=%d" % RATE,
                    "--channels=1", "--latency-msec=40", "--client-name=ssc-viz",
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
                )
                try:
                    await self._pump(proc, output)
                finally:
                    if proc.returncode is None:
                        proc.kill()
                    await proc.wait()
                if self._should_stop():
                    break
                await asyncio.sleep(0.5)  # parec thoát / đổi thiết bị → mở lại
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Thu sóng âm lỗi")
        finally:
            log.info("Dừng thu sóng âm")
            self._task = None
            self._stop_at = None
            if self.subs and not self._closing:  # có người đăng ký lại đúng lúc đang dừng
                asyncio.get_running_loop().call_soon(self._sync)

    def _should_stop(self):
        return not self.subs and self._stop_at is not None and time.monotonic() >= self._stop_at

    def _output(self):
        st = self.hub.audio.state
        return st.get("output") if st else None

    async def _pump(self, proc, output):
        buf = array.array("h", bytes(WIN * 2))
        last_sent = 0.0
        was_silent = False
        checked = time.monotonic()
        while True:
            try:
                chunk = await proc.stdout.readexactly(HOP * 2)
            except asyncio.IncompleteReadError:
                return  # parec thoát
            now = time.monotonic()
            if now - checked > 1.0:
                checked = now
                if self._should_stop() or self._output() != output:
                    return
            frame = array.array("h", chunk)
            buf = buf[HOP:] + frame
            bands = self._analyze(buf)
            silent = not any(bands)
            if silent and was_silent and now - last_sent < SILENT_EVERY:
                continue
            was_silent = silent
            last_sent = now
            await self._send({"type": "viz", "bands": bands})

    def _analyze(self, buf):
        """int16[WIN] → BANDS mức 0–100."""
        if np is not None:
            x = np.frombuffer(buf.tobytes(), dtype=np.int16).astype(np.float32) / 32768.0
            rms = float(np.sqrt(np.mean(x * x)) + 1e-12)
            if 20 * math.log10(rms) < GATE_DBFS:
                return [0] * BANDS
            spec = np.abs(np.fft.rfft(x * self._win)) ** 2
            power = [float(spec[a:b].mean()) for a, b in self._bins]
            norm = (WIN / 4.0) ** 2  # biên độ sin đầy thang ≈ 0 dB
        else:
            x = buf
            n = len(x)
            ss = 0
            for v in x:
                ss += v * v
            rms = math.sqrt(ss / n) / 32768.0 + 1e-12
            if 20 * math.log10(rms) < GATE_DBFS:
                return [0] * BANDS
            power = []
            for k in self._coef:
                s1 = s2 = 0.0
                for v in x:
                    s0 = v + k * s1 - s2
                    s2 = s1
                    s1 = s0
                power.append(s1 * s1 + s2 * s2 - k * s1 * s2)
            norm = (n * 32768.0 / 2.0) ** 2
        db = [10 * math.log10(p / norm + 1e-12) + t for p, t in zip(power, self._tilt)]
        top = max(db)
        # AGC: đỉnh tham chiếu bám lên tức thì, hạ chậm → bài nhỏ hay to đều thấy rõ sóng
        self._ref_db = max(top, self._ref_db - AGC_FALL_DB, GATE_DBFS + RANGE_DB)
        floor = self._ref_db - RANGE_DB
        return [max(0, min(100, int(round((d - floor) / RANGE_DB * 100)))) for d in db]

    async def _send(self, msg):
        data = json.dumps(msg, separators=(",", ":"))
        for ws in list(self.subs):
            try:
                await ws.send(data)
            except WSClosed:
                self.subs.discard(ws)
