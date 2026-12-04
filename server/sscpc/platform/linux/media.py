"""media.py (Linux) — trình phát qua MPRIS (D-Bus), chuẩn chung của Linux desktop:
Spotify, Firefox, Chrome/Edge (YouTube…), VLC, Rhythmbox… đều đăng ký org.mpris.MediaPlayer2.*

D-Bus qua jeepney (Python thuần, kèm trong server/vendor — xem _dbus.py). Mọi lời gọi chạy trong MỘT luồng
riêng (kết nối blocking không an toàn đa luồng), vòng asyncio chỉ đợi kết quả.
"""
import asyncio
from concurrent.futures import ThreadPoolExecutor

from ..base import MediaBackend
from ..common import file_art_to_data_uri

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
        self._b = None
        self._art_cache = {}

    # ------------------------------------------------------------ phần chạy trong luồng dbus
    def _bus(self):
        if self._b is None:
            from ._dbus import Bus

            self._b = Bus("SESSION")
        return self._b

    @staticmethod
    def _addr(name, iface):
        from ._dbus import DBusAddress

        return DBusAddress("/org/mpris/MediaPlayer2", bus_name=name, interface=iface)

    def _player_names(self):
        from ._dbus import message_bus

        return sorted(n for n in self._bus().call(message_bus.ListNames())[0] if str(n).startswith(ROOT + "."))

    def _props(self, name):
        """Mọi thuộc tính của Player (variant đã gỡ). GetAll lỗi (vài trình phát lỗi ở một thuộc tính) → hỏi từng cái;
        Shuffle / LoopStatus / Position là TUỲ CHỌN (trình duyệt thường không có) → vắng mặt."""
        from ._dbus import DBusErrorResponse, Properties

        props = Properties(self._addr(name, PLAYER))
        try:
            return {k: v[1] for k, v in self._bus().call(props.get_all())[0].items()}
        except DBusErrorResponse:
            out = {}
            for k in ("PlaybackStatus", "Metadata", "Position", "Shuffle", "LoopStatus"):
                try:
                    out[k] = self._bus().call(props.get(k))[0][1]
                except DBusErrorResponse:
                    pass
            return out

    def _scan(self):
        from ._dbus import Properties

        players = []
        for n in self._player_names():
            try:
                ident = str(self._bus().call(Properties(self._addr(n, ROOT)).get("Identity"))[0][1])
                p = self._props(n)
            except Exception:
                continue  # player vừa thoát / không trả lời
            md = {k: v[1] for k, v in (p.get("Metadata") or {}).items()}  # a{sv}: mỗi giá trị là (kiểu, giá trị)
            pos = p.get("Position")
            p_item = normalize(n, ident, str(p.get("PlaybackStatus", "")), md,
                               int(pos) / 1e6 if isinstance(pos, int) else 0.0,
                               bool(p["Shuffle"]) if "Shuffle" in p else None,
                               _LOOP.get(str(p["LoopStatus"])) if "LoopStatus" in p else None)
            if p_item["artUrl"].startswith("file://"):
                p_item["artUrl"] = file_art_to_data_uri(p_item["artUrl"], self._art_cache)
            players.append(p_item)
        return players

    def _control(self, p, action, value):
        from ._dbus import Properties, new_method_call

        addr = self._addr(p["id"], PLAYER)

        def call(method, sig=None, args=()):
            self._bus().call(new_method_call(addr, method, sig, args))
        if action == "playPause":
            call("PlayPause")
        elif action == "next":
            call("Next")
        elif action == "prev":
            call("Previous")
        elif action == "pause":
            call("Pause")
        elif action == "seek":
            target = int(value * 1e6)
            if p["_trackid"]:
                call("SetPosition", "ox", (p["_trackid"], target))
            else:
                call("Seek", "x", (target - int(p["pos"] * 1e6),))
        elif action == "setShuffle":
            self._bus().call(Properties(addr).set("Shuffle", "b", bool(value)))
        elif action == "setLoop":
            self._bus().call(Properties(addr).set("LoopStatus", "s", _LOOP_BACK[value]))
        else:
            raise ValueError("unknown media action %r" % action)

    # ------------------------------------------------------------ phần asyncio
    async def _run(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(self._ex, fn, *args)

    async def players(self):
        return await self._run(self._scan)

    async def control(self, player, action, value=None):
        await self._run(self._control, player, action, value)
