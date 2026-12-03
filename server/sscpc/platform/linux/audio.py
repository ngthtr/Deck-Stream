"""audio.py (Linux) — âm lượng / tắt tiếng / mic / thiết bị ra qua `pactl` (PulseAudio hoặc PipeWire).

Thay đổi từ phía PC (bấm phím âm lượng, cắm tai nghe…) được báo ngay nhờ `pactl subscribe`.
"""
import asyncio
import json
import logging

from ..base import AudioBackend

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


class PactlAudio(AudioBackend):
    def __init__(self):
        self._sink = None  # tên sink mặc định
        self._mic = None  # tên source dùng làm mic
        self._outputs = {}  # id → (sink, port|None)

    # ------------------------------------------------------------ đọc trạng thái
    async def read(self):
        sinks = json.loads(await pactl("-f", "json", "list", "sinks"))
        sources = json.loads(await pactl("-f", "json", "list", "sources"))
        def_sink = (await pactl("get-default-sink")).strip()
        def_src = (await pactl("get-default-source")).strip()
        return self.parse(sinks, sources, def_sink, def_src)

    def parse(self, sinks, sources, def_sink, def_src):
        """JSON của `pactl list sinks/sources` → trạng thái chung (xem AudioBackend.read)."""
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
            "volume": _volume_pct(sink) if sink else 0,
            "muted": bool(sink and sink.get("mute")),
            "micMuted": bool(mic["mute"]) if mic else True,
            "output": current,
            "outputs": outputs,
        }

    # ------------------------------------------------------------ lệnh
    async def set_volume(self, pct):
        await pactl("set-sink-volume", "@DEFAULT_SINK@", "%d%%" % pct)

    async def set_muted(self, muted):
        await pactl("set-sink-mute", "@DEFAULT_SINK@", "1" if muted else "0")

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

    # ------------------------------------------------------------ theo dõi thay đổi
    async def watch_changes(self, notify):
        """Đọc `pactl subscribe`; sự kiện của sink / source / server / card → notify()."""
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
                        notify()
            finally:
                if proc.returncode is None:
                    proc.kill()
                await proc.wait()  # dọn tiến trình ngay cả khi bị huỷ lúc dừng server
            log.warning("pactl subscribe dừng, thử lại sau 2 giây")
            await asyncio.sleep(2)
