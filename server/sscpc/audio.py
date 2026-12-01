"""audio.py — âm lượng / tắt tiếng / mic / thiết bị ra (PulseAudio hoặc PipeWire qua `pactl`)
và độ sáng màn hình (laptop: backlight qua logind; màn rời: DDC/CI qua `ddcutil` nếu có cài;
không có gì → None).

Thay đổi từ phía PC (bấm phím âm lượng, cắm tai nghe…) được đẩy ngay nhờ `pactl subscribe`.
"""
import asyncio
import glob
import json
import logging
import os
import shutil
import time

log = logging.getLogger("ssc.audio")

# Tên thân thiện cho cổng âm thanh (theo tên port của ALSA)
_PORT_NAMES = (
    ("headphone", "Headphones"),
    ("headset", "Headset"),
    ("speaker", "Speakers"),
    ("hdmi", "HDMI"),
    ("lineout", "Line out"),
    ("spdif", "S/PDIF"),
)


async def pactl(*args: str) -> str:
    proc = await asyncio.create_subprocess_exec(
        "pactl", *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
    )
    out, err = await proc.communicate()
    if proc.returncode:
        raise RuntimeError(err.decode().strip() or "pactl failed")
    return out.decode()


def _volume_pct(obj) -> int:
    vals = []
    for ch in (obj.get("volume") or {}).values():
        try:
            vals.append(int(str(ch.get("value_percent", "0")).rstrip("%")))
        except ValueError:
            pass
    return max(0, min(100, round(sum(vals) / len(vals)))) if vals else 0


def _is_monitor(src) -> bool:
    return src.get("name", "").endswith(".monitor") or src.get("monitor_of_sink") not in (None, "", "n/a")


def _port_label(port) -> str:
    key = (port.get("name", "") + " " + port.get("description", "")).lower()
    for k, v in _PORT_NAMES:
        if k in key:
            return v
    return port.get("description") or port.get("name")


class Brightness:
    """Độ sáng màn hình (0–100), chọn backend lúc khởi động:

    - backlight: màn laptop — đọc /sys/class/backlight, đặt qua logind Session.SetBrightness
      (không cần root).
    - ddc: màn rời qua DDC/CI (`ddcutil`, VCP 0x10). Lệnh ddcutil chậm (~0.1–1 s) nên đọc 1 lần rồi
      giữ trong bộ nhớ (đọc lại mỗi 60 s), còn lệnh đặt được gộp: chỉ gửi giá trị mới nhất.
      Áp cho mọi màn hình ddcutil tìm thấy.
    - không có gì → None ("Không hỗ trợ" trên điện thoại).
    """

    def __init__(self):
        devs = sorted(glob.glob("/sys/class/backlight/*"))
        self.dev = devs[0] if devs else None
        self.kind = "backlight" if self.dev else None
        self._ddc = shutil.which("ddcutil") if not self.dev else None
        self._displays = []
        self._value = None  # ddc: giá trị đang giữ
        self._target = None  # ddc: giá trị chờ gửi
        self._worker = None
        self._read_at = 0.0

    async def init(self):
        if not self._ddc:
            return
        try:
            out = await _run_out([self._ddc, "detect", "--terse"], timeout=15)
            self._displays = [ln.split()[-1] for ln in out.splitlines() if ln.startswith("Display ")]
        except Exception as e:
            log.info("ddcutil detect lỗi: %s", e)
        if not self._displays:
            log.info("Độ sáng: không có màn hình DDC/CI (ddcutil) — báo 'không hỗ trợ'")
            return
        self.kind = "ddc"
        await self._ddc_read()
        log.info("Độ sáng qua DDC/CI: %d màn hình, hiện %s%%", len(self._displays), self._value)

    async def _ddc_read(self):
        try:
            out = await _run_out([self._ddc, "--display", self._displays[0], "getvcp", "10", "--brief"], timeout=8)
            # "VCP 10 C 50 100"
            parts = out.split()
            cur, mx = int(parts[3]), int(parts[4]) or 100
            self._value = round(cur * 100 / mx)
        except Exception as e:
            log.info("ddcutil getvcp lỗi: %s", e)
        self._read_at = time.monotonic()

    def get(self):
        if self.kind == "ddc":
            if not self._worker and time.monotonic() - self._read_at > 60:
                self._read_at = time.monotonic()
                asyncio.ensure_future(self._ddc_read())
            return self._value
        if not self.dev:
            return None
        try:
            cur = int(open(os.path.join(self.dev, "brightness")).read())
            mx = int(open(os.path.join(self.dev, "max_brightness")).read()) or 1
            return round(cur * 100 / mx)
        except OSError:
            return None

    async def set(self, pct):
        pct = int(max(0, min(100, round(pct))))
        if self.kind == "ddc":
            self._target = self._value = pct
            if not self._worker or self._worker.done():
                self._worker = asyncio.ensure_future(self._ddc_apply())
            return None
        if self.kind != "backlight":
            return "unsupported"
        return await asyncio.get_running_loop().run_in_executor(None, self._backlight_set, pct)

    async def _ddc_apply(self):
        while self._target is not None:
            v, self._target = self._target, None
            for d in self._displays:
                try:
                    await _run_out([self._ddc, "--display", d, "--noverify", "setvcp", "10", str(v)], timeout=8)
                except Exception as e:
                    log.info("ddcutil setvcp lỗi (màn %s): %s", d, e)
        self._read_at = time.monotonic()

    def _backlight_set(self, pct):
        import dbus

        mx = int(open(os.path.join(self.dev, "max_brightness")).read()) or 1
        bus = dbus.SystemBus()
        sess = bus.get_object("org.freedesktop.login1", "/org/freedesktop/login1/session/auto")
        dbus.Interface(sess, "org.freedesktop.login1.Session").SetBrightness(
            "backlight", os.path.basename(self.dev), dbus.UInt32(max(1, round(pct * mx / 100)))
        )
        return None


async def _run_out(cmd, timeout=5):
    proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        raise RuntimeError("%s quá thời gian" % cmd[0])
    if proc.returncode:
        raise RuntimeError(err.decode().strip() or "%s lỗi (%d)" % (cmd[0], proc.returncode))
    return out.decode()


class AudioProvider:
    def __init__(self, hub):
        self.hub = hub
        self.brightness = Brightness()
        self.state = None  # message "audio" gần nhất đã gửi
        self._sink = None  # tên sink mặc định
        self._mic = None  # tên source dùng làm mic
        self._outputs = {}  # id → (sink, port|None)
        self._refresh_lock = asyncio.Lock()

    # ------------------------------------------------------------ đọc trạng thái
    async def read(self) -> dict:
        sinks = json.loads(await pactl("-f", "json", "list", "sinks"))
        sources = json.loads(await pactl("-f", "json", "list", "sources"))
        def_sink = (await pactl("get-default-sink")).strip()
        def_src = (await pactl("get-default-source")).strip()

        sink = next((s for s in sinks if s["name"] == def_sink), sinks[0] if sinks else None)
        mics = [s for s in sources if not _is_monitor(s)]
        mic = next((s for s in mics if s["name"] == def_src), mics[0] if mics else None)
        self._sink = sink["name"] if sink else None
        self._mic = mic["name"] if mic else None

        # Thiết bị ra: mỗi sink; sink có nhiều cổng dùng được (Loa / Tai nghe) thì tách theo cổng
        outputs, current = [], None
        self._outputs = {}
        for s in sinks:
            ports = [p for p in s.get("ports", []) if p.get("availability") != "not available"]
            if len(ports) > 1:
                for p in ports:
                    oid = s["name"] + "#" + p["name"]
                    outputs.append({"id": oid, "name": _port_label(p)})
                    self._outputs[oid] = (s["name"], p["name"])
                    if s["name"] == self._sink and s.get("active_port") == p["name"]:
                        current = oid
            else:
                label = _port_label(ports[0]) if ports else s.get("description", s["name"])
                outputs.append({"id": s["name"], "name": label})
                self._outputs[s["name"]] = (s["name"], None)
                if s["name"] == self._sink:
                    current = s["name"]
        # tên trùng → thêm mô tả card cho dễ phân biệt
        names = [o["name"] for o in outputs]
        for o in outputs:
            if names.count(o["name"]) > 1:
                sk = self._outputs[o["id"]][0]
                desc = next((s.get("description", "") for s in sinks if s["name"] == sk), "")
                o["name"] = "%s (%s)" % (o["name"], desc)

        return {
            "type": "audio",
            "volume": _volume_pct(sink) if sink else 0,
            "muted": bool(sink and sink.get("mute")),
            "brightness": self.brightness.get(),
            "micMuted": bool(mic["mute"]) if mic else True,
            "output": current,
            "outputs": outputs,
        }

    async def refresh(self, force=False):
        async with self._refresh_lock:
            try:
                new = await self.read()
            except Exception as e:  # pactl không chạy được → giữ trạng thái cũ
                log.warning("Không đọc được âm thanh: %s", e)
                return
            if force or new != self.state:
                self.state = new
                await self.hub.broadcast(new)

    @property
    def volume(self) -> int:
        return self.state["volume"] if self.state else 0

    # ------------------------------------------------------------ lệnh
    async def set_volume(self, v):
        if not isinstance(v, (int, float)):
            return "bad-value"
        v = max(0, min(100, int(round(v))))
        await pactl("set-sink-volume", "@DEFAULT_SINK@", "%d%%" % v)
        if v > 0 and self.state and self.state["muted"]:
            await pactl("set-sink-mute", "@DEFAULT_SINK@", "0")
        return None

    async def toggle_mute(self):
        await pactl("set-sink-mute", "@DEFAULT_SINK@", "toggle")

    async def toggle_mic(self):
        if not self._mic:
            return "no-mic"
        await pactl("set-source-mute", self._mic, "toggle")
        return None

    async def set_output(self, oid):
        target = self._outputs.get(oid)
        if not target:
            return "unknown-output"
        sink, port = target
        await pactl("set-default-sink", sink)
        if port:
            await pactl("set-sink-port", sink, port)
        return None

    async def set_brightness(self, v):
        if not isinstance(v, (int, float)):
            return "bad-value"
        return await self.brightness.set(v)

    # ------------------------------------------------------------ theo dõi thay đổi
    async def watch(self):
        """Đọc `pactl subscribe`, gom sự kiện 120ms rồi làm mới; kèm làm mới định kỳ 10 giây."""
        await self.brightness.init()
        pending = asyncio.Event()

        async def debounced():
            while True:
                await pending.wait()
                await asyncio.sleep(0.12)
                pending.clear()
                await self.refresh()

        async def periodic():
            while True:
                await asyncio.sleep(10)
                await self.refresh(force=True)

        tasks = [asyncio.create_task(debounced()), asyncio.create_task(periodic())]
        try:
            while True:
                proc = await asyncio.create_subprocess_exec(
                    "pactl", "subscribe", stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL
                )
                try:
                    while True:
                        line = await proc.stdout.readline()
                        if not line:
                            break
                        s = line.decode(errors="replace")
                        if any(k in s for k in ("sink", "source", "server", "card")) and "sink-input" not in s \
                                and "source-output" not in s:
                            pending.set()
                finally:
                    if proc.returncode is None:
                        proc.kill()
                log.warning("pactl subscribe dừng, thử lại sau 2 giây")
                await asyncio.sleep(2)
        finally:
            for t in tasks:
                t.cancel()
