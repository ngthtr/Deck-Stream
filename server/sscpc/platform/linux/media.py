"""media.py (Linux) — trình phát qua MPRIS (D-Bus), chuẩn chung của Linux desktop:
Spotify, Firefox, Chrome/Edge (YouTube…), VLC, Rhythmbox… đều đăng ký org.mpris.MediaPlayer2.*

Mọi lời gọi dbus-python chạy trong MỘT luồng riêng (dbus-python không an toàn đa luồng),
vòng asyncio chỉ đợi kết quả.
"""
import asyncio
from concurrent.futures import ThreadPoolExecutor

from ..base import MediaBackend

ROOT = "org.mpris.MediaPlayer2"
PLAYER = "org.mpris.MediaPlayer2.Player"
_STATE = {"Playing": "playing", "Paused": "paused", "Stopped": "stopped"}
_LOOP = {"None": "none", "Playlist": "playlist", "Track": "track"}  # MPRIS LoopStatus ↔ protocol
_LOOP_BACK = {v: k for k, v in _LOOP.items()}


def normalize(bus, ident, status, md, pos, shuffle, loop):
    """Thuộc tính MPRIS → trình phát chung (xem MediaBackend.players)."""
    artist = md.get("xesam:artist", "")
    if not isinstance(artist, str):  # MPRIS: xesam:artist là mảng chuỗi
        artist = ", ".join(str(a) for a in artist)
    trackid = md.get("mpris:trackid")
    return {
        "id": str(bus),
        "identity": ident,
        "status": _STATE.get(status, "stopped"),
        "title": str(md.get("xesam:title", "") or ""),
        "artist": str(artist or ""),
        "url": str(md.get("xesam:url", "") or ""),
        "artUrl": str(md.get("mpris:artUrl", "") or ""),
        "length": int(md.get("mpris:length", 0) or 0) / 1e6,
        "pos": pos,
        "shuffle": shuffle,
        "loop": loop,
        "_trackid": str(trackid) if trackid else None,
    }


class MprisMedia(MediaBackend):
    def __init__(self):
        self._ex = ThreadPoolExecutor(max_workers=1, thread_name_prefix="dbus")
        self._bus = None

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
                players.append(normalize(n, ident, status, md, pos, shuffle, loop))
            except Exception:
                continue  # player vừa thoát / không trả lời
        return players

    def _control(self, p, action, value):
        import dbus

        player = self._iface(p["id"], PLAYER)
        if action == "playPause":
            player.PlayPause()
        elif action == "next":
            player.Next()
        elif action == "prev":
            player.Previous()
        elif action == "pause":
            player.Pause()
        elif action == "seek":
            target = int(value * 1e6)
            if p["_trackid"]:
                player.SetPosition(dbus.ObjectPath(p["_trackid"]), dbus.Int64(target))
            else:
                player.Seek(dbus.Int64(target - int(p["pos"] * 1e6)))
        elif action == "setShuffle":
            self._iface(p["id"], "org.freedesktop.DBus.Properties").Set(PLAYER, "Shuffle", dbus.Boolean(value))
        elif action == "setLoop":
            self._iface(p["id"], "org.freedesktop.DBus.Properties").Set(PLAYER, "LoopStatus",
                                                                          dbus.String(_LOOP_BACK[value]))
        else:
            raise ValueError("unknown media action %r" % action)

    # ------------------------------------------------------------ phần asyncio
    async def _run(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(self._ex, fn, *args)

    async def players(self):
        return await self._run(self._scan)

    async def control(self, player, action, value=None):
        await self._run(self._control, player, action, value)
