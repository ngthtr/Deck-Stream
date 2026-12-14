"""hub.py — trung tâm điều khiển (chung mọi hệ điều hành): giữ danh sách điện thoại đang nối,
gửi ảnh chụp trạng thái khi nối, chuyển lệnh "cmd" tới đúng dịch vụ và trả "ack".

Hub không biết gì về hệ điều hành: mọi việc với máy đi qua các dịch vụ trong sscpc.core, các dịch
vụ này lại gọi backend của Platform (sscpc.platform.<hệ điều hành>).
"""
import asyncio
import json
import logging
import os
import socket

from ..platform.base import Unsupported
from .ai_usage import AiUsageService
from .android import AndroidService, origin_allowed
from .audio import AudioService
from .keys import KeyRateService
from .lyrics import LyricsService
from .media import MediaService
from .stats import StatsService
from .system import SystemService
from .timer import TimerService
from .viz import VizService
from .weather import WeatherProvider
from .ws import WebSocket, WSClosed, handshake

PROTOCOL = 1
log = logging.getLogger("ssc")

MEDIA_ACTIONS = ("playPause", "prev", "next", "seek", "selectSource", "setShuffle", "setLoop")


class Hub:
    def __init__(self, args, platform):
        self.args = args
        self.platform = platform
        self.host_name = args.name or socket.gethostname().split(".")[0]
        self.clients = set()
        self.stats = StatsService(platform.stats)
        self.audio = AudioService(self, platform.audio, platform.brightness)
        self.media = MediaService(self, platform.media)
        self.system = SystemService(platform.system, dry_run=args.dry_run)
        self.timer = TimerService(self)
        self.viz = VizService(self, platform.capture)
        self.keys = KeyRateService(self, platform.keyboard)
        self.weather = WeatherProvider(self, args.weather, args.weather_latlon)
        self.lyrics = LyricsService(self, enabled=not getattr(args, "no_lyrics", False),
                                    cache_dir=platform.cache_dir())
        self.android = AndroidService(self, enabled=not getattr(args, "no_android", False),
                                      self_serial=(args.adb or os.environ.get("ANDROID_SERIAL") or None)
                                      if getattr(args, "adb", None) is not None else None,
                                      port=args.port)
        self.ai = AiUsageService(self, enabled=not getattr(args, "no_ai_usage", False),
                                 copilot_api=not getattr(args, "no_copilot_api", False))
        self.allow_origins = tuple(o.rstrip("/") for o in (getattr(args, "allow_origin", None) or ()))
        self.last_stats = None

    # ------------------------------------------------------------ gửi
    async def broadcast(self, msg):
        if not self.clients:
            return
        data = json.dumps(msg, ensure_ascii=False, separators=(",", ":"))

        async def one(ws):
            try:
                await ws.send(data)
            except WSClosed:
                self.clients.discard(ws)

        # Gửi song song: một client chậm / đã chết không làm trễ các client khác
        await asyncio.gather(*(one(ws) for ws in list(self.clients)))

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
        if self.lyrics.state:
            msgs.append(self.lyrics.state)
        for m in msgs:
            await ws.send(json.dumps(m, ensure_ascii=False, separators=(",", ":")))

    # ------------------------------------------------------------ lệnh
    async def dispatch(self, action, value):
        """Lệnh → mã lỗi (str) hoặc None. Unsupported từ backend được run_command đổi thành "unsupported"."""
        a, m, t, s = self.audio, self.media, self.timer, self.system
        if action.startswith("media."):
            name = action[6:]
            if name not in MEDIA_ACTIONS:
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
        if action == "system.screenshot":
            return await s.screenshot()
        if action == "system.fullscreen":
            return await s.fullscreen()
        if action == "app.launch":
            return await s.launch(value)
        timer_fn = {
            "timer.start": lambda: t.start(value),
            "timer.pause": t.pause,
            "timer.resume": t.resume,
            "timer.reset": t.reset,
            "timer.addSec": lambda: t.add_sec(value),
            "timer.setOnDone": lambda: t.set_on_done(value),
            "timer.setFade": lambda: t.set_fade(value),
            "timer.pomodoro": lambda: t.pomodoro(value),
            "timer.skip": t.skip,
            "timer.setAutoStart": lambda: t.set_auto_start(value),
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
            elif action == "ai.subscribe":  # mức dùng AI (chỉ xem): chỉ đọc log khi trang AI đang hiển thị
                if not self.ai.enabled:
                    raise Unsupported()
                self.ai.subscribe(ws, bool(value))
                err = None
            elif action.startswith("android."):
                err = self.android_command(ws, action, cid, value)
                # mật khẩu Wi-Fi không vào log
                value = {"op": value.get("op"), "serials": value.get("serials")} \
                    if isinstance(value, dict) else value
            else:
                err = await self.dispatch(action, value)
        except Unsupported as e:
            err = e.code
        except Exception as e:
            log.exception("Lệnh %s lỗi", action)
            err = str(e) or e.__class__.__name__
        log.info("cmd %-20s %-12s → %s", action, json.dumps(value, ensure_ascii=False), err or "ok")
        try:
            await ws.send(json.dumps({"type": "ack", "id": cid, "ok": err is None, "error": err}, ensure_ascii=False))
        except WSClosed:
            pass

    def android_command(self, ws, action, cid, value):
        """Thiết bị Android (adb): chỉ nhận từ trang của chính app (xem android.origin_allowed)."""
        if not origin_allowed(getattr(ws, "origin", None), getattr(ws, "host", None), self.allow_origins):
            return "forbidden-origin"
        if action == "android.subscribe":
            if not self.android.enabled:
                return "disabled"
            self.android.subscribe(ws, bool(value))
            return None
        if action == "android.run":
            return self.android.start(cid, value)
        return "unknown-action"

    # ------------------------------------------------------------ kết nối
    async def handle(self, reader, writer):
        peer = "%s:%s" % (writer.get_extra_info("peername") or ("?", "?"))[:2]
        headers = await handshake(reader, writer)
        if headers is None:
            writer.close()
            return
        ws = WebSocket(reader, writer, peer)
        ws.origin = headers.get("origin")
        ws.host = headers.get("host")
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
            self.android.drop(ws)
            self.ai.drop(ws)
            await ws.close()
            log.info("Điện thoại ngắt kết nối: %s", peer)

    async def stats_loop(self):
        while True:
            self.last_stats = self.stats.sample()
            await self.broadcast(self.last_stats)
            await asyncio.sleep(1)

    def background_tasks(self):
        """Các vòng chạy nền của server."""
        return (self.stats_loop(), self.stats.watch_gpu(), self.audio.watch(), self.media.watch(),
                self.weather.watch(), self.lyrics.watch(), self.android.watch(),
                self.ai.watch())
