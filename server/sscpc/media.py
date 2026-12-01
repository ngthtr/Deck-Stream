"""media.py — nhạc / video qua MPRIS (D-Bus) — chuẩn chung của Linux desktop:
Spotify, Firefox, Chrome/Edge (YouTube…), VLC, Rhythmbox… đều đăng ký org.mpris.MediaPlayer2.*

Mọi lời gọi dbus-python chạy trong MỘT luồng riêng (dbus-python không an toàn đa luồng),
vòng asyncio chỉ đợi kết quả.
"""
import asyncio
import logging
import time
from concurrent.futures import ThreadPoolExecutor

log = logging.getLogger("ssc.media")

ROOT = "org.mpris.MediaPlayer2"
PLAYER = "org.mpris.MediaPlayer2.Player"
_BROWSERS = ("chrome", "chromium", "edge", "firefox", "brave", "opera", "vivaldi", "epiphany", "web")
_VIDEO_EXT = (".mp4", ".mkv", ".webm", ".avi", ".mov", ".m4v")
_STATE = {"Playing": "playing", "Paused": "paused", "Stopped": "stopped"}
_LOOP = {"None": "none", "Playlist": "playlist", "Track": "track"}  # MPRIS LoopStatus ↔ protocol
_LOOP_BACK = {v: k for k, v in _LOOP.items()}


class MediaProvider:
    def __init__(self, hub):
        self.hub = hub
        self._ex = ThreadPoolExecutor(max_workers=1, thread_name_prefix="dbus")
        self._bus = None
        self.selected = None  # bus name người dùng chọn qua "Nguồn phát"
        self._auto = None  # bus name đang tự chọn
        self.state = None  # message "media" gần nhất đã gửi
        self._key = None
        self._last_emit = 0.0
        self._pos = (0.0, 0.0)  # (vị trí giây, thời điểm monotonic) để phát hiện tua

    # ------------------------------------------------------------ phần chạy trong luồng dbus
    def _dbus(self):
        if self._bus is None:
            import dbus

            self._bus = dbus.SessionBus()
        return self._bus

    def _player_names(self):
        return sorted(n for n in self._dbus().list_names() if str(n).startswith(ROOT + "."))

    def _iface(self, name, iface):
        import dbus

        return dbus.Interface(self._dbus().get_object(name, "/org/mpris/MediaPlayer2"), iface)

    def _scan(self):
        players = []
        for n in self._player_names():
            try:
                props = self._iface(n, "org.freedesktop.DBus.Properties")
                ident = str(props.Get(ROOT, "Identity"))
                status = str(props.Get(PLAYER, "PlaybackStatus"))
                md = props.Get(PLAYER, "Metadata")
                try:
                    pos = int(props.Get(PLAYER, "Position")) / 1e6
                except Exception:
                    pos = 0.0
                # Shuffle / LoopStatus là thuộc tính TUỲ CHỌN của MPRIS (trình duyệt thường không có) → None
                try:
                    shuffle = bool(props.Get(PLAYER, "Shuffle"))
                except Exception:
                    shuffle = None
                try:
                    loop = _LOOP.get(str(props.Get(PLAYER, "LoopStatus")))
                except Exception:
                    loop = None
            except Exception:
                continue  # player vừa thoát / không trả lời
            players.append({"bus": str(n), "identity": ident, "status": status, "md": md, "pos": pos,
                            "shuffle": shuffle, "loop": loop})
        # tên hiển thị duy nhất (2 cửa sổ Chrome → "Google Chrome", "Google Chrome (2)")
        seen = {}
        for p in players:
            k = p["identity"]
            seen[k] = seen.get(k, 0) + 1
            p["name"] = k if seen[k] == 1 else "%s (%d)" % (k, seen[k])
        return players

    def _choose(self, players):
        by_bus = {p["bus"]: p for p in players}
        if self.selected in by_bus:
            return by_bus[self.selected]
        self.selected = None
        playing = [p for p in players if p["status"] == "Playing"]
        if playing:
            pick = next((p for p in playing if p["bus"] == self._auto), playing[0])
        elif self._auto in by_bus:
            pick = by_bus[self._auto]
        else:
            pick = next((p for p in players if p["md"].get("xesam:title")), players[0] if players else None)
        self._auto = pick["bus"] if pick else None
        return pick

    def _read(self):
        players = self._scan()
        p = self._choose(players)
        if not p:
            return {"type": "media", "available": False}, None
        md = p["md"]
        title = str(md.get("xesam:title", "") or "")
        if not title and p["status"] == "Stopped":
            return {"type": "media", "available": False}, None
        artist = md.get("xesam:artist", "")
        if not isinstance(artist, str):  # MPRIS: xesam:artist là mảng chuỗi
            artist = ", ".join(str(a) for a in artist)
        url = str(md.get("xesam:url", "") or "").lower()
        ident = p["identity"].lower()
        kind = "video" if any(b in ident for b in _BROWSERS) or url.endswith(_VIDEO_EXT) else "music"
        art = str(md.get("mpris:artUrl", "") or "")
        length = int(md.get("mpris:length", 0) or 0) / 1e6
        msg = {
            "type": "media",
            "available": True,
            "kind": kind,
            "source": p["name"],
            "sources": [x["name"] for x in players],
            "title": title or p["identity"],
            "artist": str(artist or ""),
            "artUrl": art if art.startswith(("http://", "https://")) else None,
            "state": _STATE.get(p["status"], "stopped"),
            "positionSec": round(min(p["pos"], length) if length else p["pos"], 1),
            "durationSec": round(length),
            "shuffle": p["shuffle"],
            "loop": p["loop"],
        }
        return msg, p

    def _command(self, action, value):
        players = self._scan()
        if action == "selectSource":
            match = next((p for p in players if p["name"] == value), None)
            if not match:
                return "unknown-source"
            self.selected = match["bus"]
            return None
        p = self._choose(players)
        if not p:
            return "no-media"
        player = self._iface(p["bus"], PLAYER)
        if action == "playPause":
            player.PlayPause()
        elif action == "next":
            player.Next()
        elif action == "prev":
            player.Previous()
        elif action == "pause":
            player.Pause()
        elif action == "seek":
            if not isinstance(value, (int, float)):
                return "bad-value"
            import dbus

            target = int(max(0, value) * 1e6)
            trackid = p["md"].get("mpris:trackid")
            if trackid:
                player.SetPosition(dbus.ObjectPath(trackid), dbus.Int64(target))
            else:
                player.Seek(dbus.Int64(target - int(p["pos"] * 1e6)))
        elif action == "setShuffle":
            if not isinstance(value, bool):
                return "bad-value"
            if p["shuffle"] is None:
                return "not-supported"
            import dbus

            self._iface(p["bus"], "org.freedesktop.DBus.Properties").Set(PLAYER, "Shuffle", dbus.Boolean(value))
        elif action == "setLoop":
            if value not in _LOOP_BACK:
                return "bad-value"
            if p["loop"] is None:
                return "not-supported"
            import dbus

            self._iface(p["bus"], "org.freedesktop.DBus.Properties").Set(PLAYER, "LoopStatus",
                                                                           dbus.String(_LOOP_BACK[value]))
        else:
            return "unknown-action"
        return None

    def _pause_all(self):
        for p in self._scan():
            if p["status"] == "Playing":
                try:
                    self._iface(p["bus"], PLAYER).Pause()
                except Exception:
                    pass

    # ------------------------------------------------------------ phần asyncio
    async def _run(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(self._ex, fn, *args)

    async def refresh(self, force=False):
        try:
            msg, _ = await self._run(self._read)
        except Exception as e:
            log.warning("Không đọc được MPRIS: %s", e)
            msg = {"type": "media", "available": False}
        now = time.monotonic()
        key = tuple((k, str(v)) for k, v in msg.items() if k != "positionSec")
        jumped = False
        if msg.get("available"):
            last_pos, last_t = self._pos
            expected = last_pos + (now - last_t if msg["state"] == "playing" else 0)
            jumped = abs(msg["positionSec"] - expected) > 2.0
            self._pos = (msg["positionSec"], now)
        if force or jumped or key != self._key or now - self._last_emit >= 5:
            self._key = key
            self._last_emit = now
            self.state = msg
            await self.hub.broadcast(msg)

    async def command(self, action, value=None):
        before = self.state.get("state") if self.state else None
        err = await self._run(self._command, action, value)
        if err:
            return err
        # Player cập nhật trạng thái bất đồng bộ: chờ thấy thay đổi (tối đa ~0.6s) rồi mới gửi + ack
        done = {
            "playPause": lambda m: m.get("state") != before,
            "setShuffle": lambda m: m.get("shuffle") == value,
            "setLoop": lambda m: m.get("loop") == value,
        }.get(action, lambda m: True)
        for _ in range(12):
            await asyncio.sleep(0.05)
            msg, _ = await self._run(self._read)
            if done(msg):
                break
        await self.refresh(force=True)
        return None

    async def pause_all(self):
        await self._run(self._pause_all)
        await self.refresh(force=True)

    async def watch(self):
        while True:
            await self.refresh()
            await asyncio.sleep(1)
