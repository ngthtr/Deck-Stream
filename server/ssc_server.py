#!/usr/bin/env python3
"""ssc_server.py — server trên PC Linux cho "Màn hình phụ điều khiển PC".

Nói chuyện với giao diện trên điện thoại qua WebSocket, đúng định dạng docs/protocol.md.
Chỉ dùng thư viện chuẩn + psutil + dbus-python (Ubuntu có sẵn), không cần pip.

    python3 server/ssc_server.py --adb U26C00091          # USB: tự `adb reverse` cổng 8765
    python3 server/ssc_server.py --adb U26C00091 --dry-run # thử: không khóa / tắt máy thật
    python3 server/ssc_server.py --allow-power             # cho phép ngủ / khởi động lại / tắt máy
    python3 server/ssc_server.py --weather "Ha Noi"        # thêm thời tiết (Open-Meteo)
    python3 server/ssc_server.py --ms-client-id <ID> --ms-tenant <TENANT>   # lịch họp Microsoft 365

Trên điện thoại mở: http://127.0.0.1:8080/index.html?source=ws&url=ws://127.0.0.1:8765
(hoặc `tools/android.sh pc`). Ctrl+C để dừng (tự gỡ adb reverse).
"""
import argparse
import asyncio
import json
import logging
import os
import signal
import socket
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sscpc.audio import AudioProvider  # noqa: E402
from sscpc.media import MediaProvider  # noqa: E402
from sscpc.stats import StatsProvider  # noqa: E402
from sscpc.system import SystemActions  # noqa: E402
from sscpc.timer import TimerService  # noqa: E402
from sscpc.viz import VizService  # noqa: E402
from sscpc.keys import KeyRateService  # noqa: E402
from sscpc.weather import WeatherProvider  # noqa: E402
from sscpc.meetings import MeetingsProvider  # noqa: E402
from sscpc.ws import WebSocket, WSClosed, handshake  # noqa: E402

PROTOCOL = 1
log = logging.getLogger("ssc")


class Hub:
    def __init__(self, args):
        self.args = args
        self.host_name = args.name or socket.gethostname().split(".")[0]
        self.clients = set()
        self.stats = StatsProvider()
        self.audio = AudioProvider(self)
        self.media = MediaProvider(self)
        self.system = SystemActions(allow_power=args.allow_power, dry_run=args.dry_run)
        self.timer = TimerService(self)
        self.viz = VizService(self)
        self.keys = KeyRateService(self, enabled=not args.no_keys)
        self.weather = WeatherProvider(self, args.weather, args.weather_latlon)
        self.meetings = MeetingsProvider(self, args.ms_client_id, args.ms_tenant, args.meetings_interval)
        self.last_stats = None

    # ------------------------------------------------------------ gửi
    async def broadcast(self, msg):
        if not self.clients:
            return
        data = json.dumps(msg, ensure_ascii=False, separators=(",", ":"))
        for ws in list(self.clients):
            try:
                await ws.send(data)
            except WSClosed:
                self.clients.discard(ws)

    async def snapshot(self, ws):
        msgs = [{"type": "hello", "host": self.host_name, "protocol": PROTOCOL}]
        msgs.append(self.last_stats or self.stats.sample())
        if self.media.state is None:
            await self.media.refresh(force=True)
        if self.audio.state is None:
            await self.audio.refresh(force=True)
        msgs += [m for m in (self.media.state, self.audio.state) if m]
        msgs.append(self.timer.msg())
        if self.weather.state:
            msgs.append(self.weather.state)
        msgs.append(self.meetings.state)
        for m in msgs:
            await ws.send(json.dumps(m, ensure_ascii=False, separators=(",", ":")))

    # ------------------------------------------------------------ lệnh
    async def dispatch(self, action, value):
        a, m, t, s = self.audio, self.media, self.timer, self.system
        if action.startswith("media."):
            name = action[6:]
            if name not in ("playPause", "prev", "next", "seek", "selectSource", "setShuffle", "setLoop"):
                return "unknown-action"
            return await m.command(name, value)
        if action.startswith("audio."):
            fn = {
                "audio.setVolume": lambda: a.set_volume(value),
                "audio.toggleMute": a.toggle_mute,
                "audio.setBrightness": lambda: a.set_brightness(value),
                "audio.toggleMic": a.toggle_mic,
                "audio.setOutput": lambda: a.set_output(value),
            }.get(action)
            if not fn:
                return "unknown-action"
            err = await fn()
            await a.refresh(force=True)  # trạng thái mới đi TRƯỚC ack
            return err
        if action == "system.lock":
            return await s.lock()
        if action == "system.power":
            return await s.power(value)
        if action in ("system.screenshot", "system.fullscreen"):
            return "unsupported"
        if action == "app.launch":
            return await s.launch(value)
        if action == "meetings.refresh":
            return self.meetings.request_refresh()
        if action == "meetings.signIn":
            return self.meetings.request_sign_in()
        timer_fn = {
            "timer.start": lambda: t.start(value),
            "timer.pause": t.pause,
            "timer.resume": t.resume,
            "timer.reset": t.reset,
            "timer.addSec": lambda: t.add_sec(value),
            "timer.setOnDone": lambda: t.set_on_done(value),
            "timer.setFade": lambda: t.set_fade(value),
        }.get(action)
        if timer_fn:
            return await timer_fn()
        return "unknown-action"

    async def run_command(self, ws, cmd):
        cid = cmd.get("id")
        action = str(cmd.get("action") or "")
        value = cmd.get("value")
        try:
            if action == "viz.subscribe":  # gắn với từng kết nối, không qua dispatch chung
                self.viz.subscribe(ws, bool(value))
                err = None
            elif action == "keys.subscribe":  # tốc độ gõ: chỉ đếm số lần nhấn, không gửi phím nào
                self.keys.subscribe(ws, bool(value))
                err = None
            else:
                err = await self.dispatch(action, value)
        except Exception as e:
            log.exception("Lệnh %s lỗi", action)
            err = str(e) or e.__class__.__name__
        log.info("cmd %-20s %-12s → %s", action, json.dumps(value, ensure_ascii=False), err or "ok")
        try:
            await ws.send(json.dumps({"type": "ack", "id": cid, "ok": err is None, "error": err}, ensure_ascii=False))
        except WSClosed:
            pass

    # ------------------------------------------------------------ kết nối
    async def handle(self, reader, writer):
        peer = "%s:%s" % (writer.get_extra_info("peername") or ("?", "?"))[:2]
        headers = await handshake(reader, writer)
        if headers is None:
            writer.close()
            return
        ws = WebSocket(reader, writer, peer)
        log.info("Điện thoại kết nối: %s (origin %s)", peer, headers.get("origin", "-"))
        try:
            await self.snapshot(ws)
            self.clients.add(ws)
            while True:
                text = await ws.recv()
                try:
                    msg = json.loads(text)
                except ValueError:
                    continue
                if isinstance(msg, dict) and msg.get("type") == "cmd":
                    asyncio.create_task(self.run_command(ws, msg))
        except WSClosed:
            pass
        finally:
            self.clients.discard(ws)
            self.viz.drop(ws)
            self.keys.drop(ws)
            await ws.close()
            log.info("Điện thoại ngắt kết nối: %s", peer)

    async def stats_loop(self):
        while True:
            self.last_stats = self.stats.sample()
            await self.broadcast(self.last_stats)
            await asyncio.sleep(1)


# ---------------------------------------------------------------- adb
def adb_cmd(serial):
    return ["adb"] + (["-s", serial] if serial else [])


def adb_reverse(serial, port, remove=False):
    args = ["reverse", "--remove", "tcp:%d" % port] if remove else ["reverse", "tcp:%d" % port, "tcp:%d" % port]
    try:
        r = subprocess.run(adb_cmd(serial) + args, capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired) as e:
        return str(e)
    return None if r.returncode == 0 else (r.stderr.strip() or r.stdout.strip())


# ---------------------------------------------------------------- main
async def main(args):
    hub = Hub(args)
    server = await asyncio.start_server(hub.handle, args.host, args.port)
    log.info("Server SSC: ws://%s:%d  (máy: %s)%s%s", args.host, args.port, hub.host_name,
             "  [dry-run]" if args.dry_run else "", "  [cho phép nguồn]" if args.allow_power else "")

    serial = None
    if args.adb is not None:
        serial = args.adb or os.environ.get("ANDROID_SERIAL") or None
        err = adb_reverse(serial, args.port)
        if err:
            log.error("adb reverse lỗi: %s", err)
        else:
            log.info("adb reverse tcp:%d → PC (%s)", args.port, serial or "máy duy nhất")
            log.info("Trên điện thoại mở: http://127.0.0.1:8080/index.html?source=ws&url=ws://127.0.0.1:%d",
                     args.port)

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)

    tasks = [asyncio.create_task(c) for c in (hub.stats_loop(), hub.stats.watch_gpu(), hub.audio.watch(),
                                                hub.media.watch(), hub.weather.watch(),
                                                hub.meetings.watch())]
    try:
        await stop.wait()
    finally:
        log.info("Đang dừng…")
        hub.viz.stop()
        hub.keys.stop()
        for t in tasks:
            t.cancel()
        for ws in list(hub.clients):
            await ws.close(1001)
        server.close()
        if args.adb is not None:
            err = adb_reverse(serial, args.port, remove=True)
            log.info("Đã gỡ adb reverse tcp:%d%s", args.port, " (lỗi: %s)" % err if err else "")


def _latlon(s):
    try:
        lat, lon = (float(x) for x in s.split(","))
    except ValueError:
        raise argparse.ArgumentTypeError("cần dạng LAT,LON, vd. 21.03,105.85")
    return lat, lon


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="Server PC cho màn hình phụ (WebSocket, docs/protocol.md)")
    p.add_argument("--host", default="127.0.0.1", help="địa chỉ lắng nghe (mặc định 127.0.0.1 — chỉ trong máy)")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--name", help="tên máy hiện trên điện thoại (mặc định: hostname)")
    p.add_argument("--adb", nargs="?", const="", metavar="SERIAL",
                   help="tự `adb reverse` cổng cho điện thoại cắm USB (gỡ khi thoát)")
    p.add_argument("--allow-power", action="store_true", help="cho phép ngủ / khởi động lại / tắt máy")
    p.add_argument("--dry-run", action="store_true", help="không thực hiện khóa / nguồn / mở app (chỉ ghi log)")
    p.add_argument("--weather", metavar="CITY",
                   help='thời tiết cho thành phố này (Open-Meteo, không cần API key), vd. --weather "Ha Noi"')
    p.add_argument("--weather-latlon", metavar="LAT,LON", type=_latlon,
                   help="toạ độ cho thời tiết thay cho tên thành phố, vd. 21.03,105.85")
    p.add_argument("--ms-client-id", metavar="ID",
                   help="Application (client) ID của app đăng ký trong Microsoft Entra → bật trang Meetings")
    p.add_argument("--ms-tenant", metavar="TENANT", default="organizations",
                   help="Directory (tenant) ID của công ty (mặc định: organizations)")
    p.add_argument("--meetings-interval", metavar="SEC", type=int, default=1800,
                   help="đọc lại lịch mỗi bao nhiêu giây (mặc định 1800 = 30 phút)")
    p.add_argument("--no-keys", action="store_true",
                   help="không đọc bàn phím (tắt hiệu ứng tốc độ gõ ở trang Điều khiển)")
    p.add_argument("-v", "--verbose", action="store_true")
    return p.parse_args(argv)


if __name__ == "__main__":
    a = parse_args()
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO,
                        format="%(asctime)s %(name)-10s %(message)s", datefmt="%H:%M:%S")
    try:
        asyncio.run(main(a))
    except KeyboardInterrupt:
        pass
