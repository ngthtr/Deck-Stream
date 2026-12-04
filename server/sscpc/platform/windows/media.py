"""media.py (Windows) — trình phát qua GlobalSystemMediaTransportControls (GSMTC), chuẩn chung của
Windows 10 (1809+) / 11: Spotify, Chrome / Edge / Firefox (YouTube…), Media Player, VLC 3+… — chính là
bảng media hiện ra khi bấm phím âm lượng.

Thư viện (WinRT cho Python):
    pip install winrt-runtime winrt-Windows.Foundation winrt-Windows.Foundation.Collections \
                winrt-Windows.Media winrt-Windows.Media.Control
(gói cũ `winsdk` cũng dùng được). Lời gọi WinRT bất đồng bộ được `await` thẳng trong vòng asyncio.

Giới hạn so với MPRIS (Linux):
- Ảnh bìa là luồng dữ liệu, không có URL → artUrl "" (điện thoại hiện ô giữ chỗ).
- Vị trí phát: nhiều ứng dụng chỉ báo vài giây một lần → tự nội suy từ last_updated_time.
- Tên trình phát lấy từ AppUserModelID ("Spotify.exe", "MSEdge"…) → đổi sang tên dễ đọc.
"""
import datetime as _dt
import logging
import re

from ..base import MediaBackend, Unsupported
from ..common import ART_MAX_BYTES, art_data_uri
from ._win import IS_WINDOWS, has_modules, warn_once

log = logging.getLogger("ssc.media")

PIP = ("winrt-runtime winrt-Windows.Foundation winrt-Windows.Foundation.Collections "
       "winrt-Windows.Media winrt-Windows.Media.Control")

# GlobalSystemMediaTransportControlsSessionPlaybackStatus: Closed 0, Opened 1, Changing 2, Stopped 3,
# Playing 4, Paused 5
_STATUS = {4: "playing", 5: "paused"}
# MediaPlaybackAutoRepeatMode: None 0, Track 1, List 2
_LOOP = {0: "none", 1: "track", 2: "playlist"}
_LOOP_BACK = {v: k for k, v in _LOOP.items()}

# AppUserModelID (chữ thường, chứa) → tên hiển thị. Tên trình duyệt chứa "chrome" / "edge" / "firefox"
# để core nhận là video.
_APPS = (
    ("spotify", "Spotify"),
    ("msedge", "Microsoft Edge"),
    ("chrome", "Google Chrome"),
    ("firefox", "Firefox"),
    ("brave", "Brave"),
    ("opera", "Opera"),
    ("vivaldi", "Vivaldi"),
    ("zunemusic", "Media Player"),
    ("zunevideo", "Movies & TV"),
    ("vlc", "VLC"),
    ("foobar2000", "foobar2000"),
    ("musicbee", "MusicBee"),
    ("applemusic", "Apple Music"),
    ("itunes", "iTunes"),
    ("tidal", "TIDAL"),
    ("deezer", "Deezer"),
)
_HEX16 = re.compile(r"^[0-9A-Fa-f]{16}$")  # Firefox đăng ký AUMID là mã băm 16 ký tự hex
_EPOCH_MIN = _dt.datetime(1970, 1, 2, tzinfo=_dt.timezone.utc)


def app_name(aumid):
    """AppUserModelID → tên dễ đọc: "Spotify.exe" → "Spotify", "308046B0AF4A39CB" → "Firefox",
    "Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic" → "Media Player", "foo.exe" → "foo"."""
    aumid = aumid or ""
    low = aumid.lower()
    for key, name in _APPS:
        if key in low:
            return name
    if _HEX16.match(aumid):
        return "Firefox"
    name = aumid.split("!")[-1]
    name = re.split(r"[\\/]", name)[-1]
    if name.lower().endswith(".exe"):
        name = name[:-4]
    if "." in name:  # "Company.App" → "App"
        name = name.rsplit(".", 1)[-1]
    return name or "Media"


def seconds(v):
    """TimeSpan của WinRT → giây. Tuỳ phiên bản binding: datetime.timedelta, số tick 100 ns,
    hoặc struct có .duration."""
    if v is None:
        return 0.0
    if isinstance(v, _dt.timedelta):
        return v.total_seconds()
    if hasattr(v, "duration"):
        v = v.duration
    try:
        return float(v) / 1e7
    except (TypeError, ValueError):
        return 0.0


def interpolate(pos, length, status, updated, now, rate=1.0):
    """Vị trí báo lúc `updated` → vị trí hiện tại (đang phát thì cộng thời gian đã trôi)."""
    if isinstance(updated, _dt.datetime) and updated.tzinfo is None:
        updated = updated.replace(tzinfo=_dt.timezone.utc)
    if status == "playing" and isinstance(updated, _dt.datetime) and updated > _EPOCH_MIN:
        pos += max(0.0, (now - updated).total_seconds()) * (rate or 1.0)
    pos = max(0.0, pos)
    return min(pos, length) if length > 0 else pos


def normalize(sid, aumid, status, title, artist, pos, length, shuffle, loop):
    """Dữ liệu một phiên GSMTC → trình phát chung (xem MediaBackend.players).
    status: số PlaybackStatus; shuffle: bool | None; loop: số AutoRepeatMode | None."""
    return {
        "id": sid,
        "identity": app_name(aumid),
        "status": _STATUS.get(status, "stopped"),
        "title": title or "",
        "artist": artist or "",
        "url": "",
        "artUrl": "",
        "length": max(0.0, length),
        "pos": pos,
        "shuffle": shuffle,
        "loop": _LOOP.get(loop) if loop is not None else None,
    }


def _winrt():
    """→ (SessionManager, AutoRepeatMode) từ pywinrt (`winrt.*`) hoặc gói cũ `winsdk.*`."""
    for pkg in ("winrt", "winsdk"):
        if not has_modules(pkg + ".windows.media.control", pkg + ".windows.media"):
            continue
        import importlib

        control = importlib.import_module(pkg + ".windows.media.control")
        media = importlib.import_module(pkg + ".windows.media")
        return control.GlobalSystemMediaTransportControlsSessionManager, media.MediaPlaybackAutoRepeatMode
    return None


def _num(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


class WinMedia(MediaBackend):
    def __init__(self):
        self._api = None
        self._manager = None
        self._art_cache = {}  # (aumid, title, artist) → data_uri

    async def _mgr(self):
        if not IS_WINDOWS:
            raise Unsupported()
        if self._api is None:
            self._api = _winrt()
            if self._api is None:
                warn_once("media", "Nhạc / video: thiếu thư viện WinRT → chạy `pip install %s`", PIP)
                raise Unsupported()
        if self._manager is None:
            self._manager = await self._api[0].request_async()
        return self._manager

    async def players(self):
        try:
            sessions = list((await self._mgr()).get_sessions())
        except Unsupported:
            raise
        except Exception:
            self._manager = None  # dịch vụ media khởi động lại → xin lại ở lần sau
            raise
        now = _dt.datetime.now(_dt.timezone.utc)
        out, seen = [], {}
        for s in sessions:
            try:
                out.append(await self._read(s, now, seen))
            except Exception as e:  # phiên vừa đóng
                log.debug("GSMTC: bỏ qua phiên: %s", e)
        return out

    async def _read(self, s, now, seen):
        aumid = s.source_app_user_model_id or ""
        seen[aumid] = seen.get(aumid, 0) + 1
        sid = aumid if seen[aumid] == 1 else "%s#%d" % (aumid, seen[aumid])
        props = await s.try_get_media_properties_async()
        info = s.get_playback_info()
        tl = s.get_timeline_properties()
        status = _num(info.playback_status)
        controls = info.controls
        shuffle = info.is_shuffle_active
        shuffle = bool(shuffle) if shuffle is not None and controls.is_shuffle_enabled else None
        loop = _num(info.auto_repeat_mode) if controls.is_repeat_enabled else None
        start = seconds(tl.start_time)
        length = seconds(tl.end_time) - start
        p = normalize(sid, aumid, status, props.title if props else "", props.artist if props else "",
                      0.0, length, shuffle, loop)
        p["artUrl"] = await self._read_thumb(props, aumid, p["title"], p["artist"])
        p["pos"] = interpolate(seconds(tl.position) - start, p["length"], p["status"], tl.last_updated_time,
                               now, info.playback_rate)
        p["_session"] = s
        p["_start"] = start
        return p

    async def _read_thumb(self, props, aumid, title, artist):
        """Đọc ảnh bìa từ GSMTC thumbnail (IRandomAccessStreamReference) → data URI (có cache theo bài)."""
        thumb = getattr(props, "thumbnail", None) if props else None
        if not thumb or not title:
            return ""
        key = (aumid, title, artist)
        if key in self._art_cache:
            return self._art_cache[key]
        uri = ""
        try:
            import importlib

            streams = None
            for pkg in ("winrt", "winsdk"):
                if has_modules(pkg + ".windows.storage.streams"):
                    streams = importlib.import_module(pkg + ".windows.storage.streams")
                    break
            if streams is not None:
                stream = await thumb.open_read_async()
                size = int(getattr(stream, "size", 0) or 0)
                if 0 < size <= ART_MAX_BYTES:
                    reader = streams.DataReader(stream)
                    loaded = await reader.load_async(size)
                    buf = bytearray(loaded)
                    reader.read_bytes(buf)
                    uri = art_data_uri(bytes(buf), getattr(stream, "content_type", None))
        except Exception as e:
            log.debug("GSMTC thumbnail: %s", e)
        if len(self._art_cache) > 32:
            self._art_cache.clear()
        self._art_cache[key] = uri
        return uri

    async def control(self, player, action, value=None):
        await self._mgr()
        s = player["_session"]
        if action == "playPause":
            ok = await s.try_toggle_play_pause_async()
        elif action == "next":
            ok = await s.try_skip_next_async()
        elif action == "prev":
            ok = await s.try_skip_previous_async()
        elif action == "pause":
            ok = await s.try_pause_async()
        elif action == "seek":
            ok = await s.try_change_playback_position_async(int((player["_start"] + value) * 1e7))
        elif action == "setShuffle":
            ok = await s.try_change_shuffle_active_async(bool(value))
        elif action == "setLoop":
            ok = await s.try_change_auto_repeat_mode_async(self._api[1](_LOOP_BACK[value]))
        else:
            raise ValueError("unknown media action %r" % action)
        if not ok:
            raise RuntimeError("player-refused")  # ứng dụng không nhận lệnh (vd. trình duyệt không cho tua)
