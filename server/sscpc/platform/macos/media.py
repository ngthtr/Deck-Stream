"""media.py (macOS) — trình phát nhạc / video qua MediaRemote (Now Playing toàn hệ thống: Chrome,
Safari, Firefox, YouTube, Spotify, Apple Music, VLC…) kết hợp AppleScript cho Spotify / Music /
TV / VLC (có thêm ảnh bìa, trộn bài, lặp lại, chuyển nguồn).

- MediaRemote: gọi trực tiếp framework hệ thống bằng ctypes (~1 ms, không cần tiến trình con hay
  thư viện ngoài), hỗ trợ Play/Pause, Next, Prev, Pause, Seek và tự nội suy tiến độ từ timestamp.
- AppleScript native: chỉ hỏi những ứng dụng ĐANG CHẠY (kiểm tra danh sách tiến trình trước) để
  KHÔNG bao giờ tự khởi động ứng dụng đang đóng.
- Dự phòng `nowplaying-cli` nếu người dùng có cài và MediaRemote không trả dữ liệu.
"""
import asyncio
import logging
import shutil
import threading

from ..base import MediaBackend, Unsupported
from ..common import ART_MAX_BYTES, art_data_uri, run, run_out
from ._mac import IS_MACOS, cf_lib, load_lib, py_to_cfstr

log = logging.getLogger("ssc.media")

_MR_PATH = "/System/Library/PrivateFrameworks/MediaRemote.framework/MediaRemote"
_SEP = "\x1f"  # Unit Separator: tách các trường an toàn kể cả khi tên bài có dấu phẩy / xuống dòng

# MRMediaRemoteCommand (MediaRemote.h)
_MR_CMD = {
    "pause": 1,      # kMRPause
    "playPause": 2,  # kMRTogglePlayPause
    "next": 4,       # kMRNextTrack
    "prev": 5,       # kMRPreviousTrack
}

# Tên tiến trình (chữ thường, chứa) → tên hiển thị (giữ từ khoá trình duyệt để core nhận là video)
_PROC_NAMES = (
    ("google chrome", "Google Chrome"),
    ("chromium", "Chromium"),
    ("safari", "Safari"),
    ("firefox", "Firefox"),
    ("brave", "Brave"),
    ("microsoft edge", "Microsoft Edge"),
    ("arc", "Arc"),
    ("opera", "Opera"),
    ("vivaldi", "Vivaldi"),
    ("spotify", "Spotify"),
    ("music", "Apple Music"),
    ("tv", "Apple TV"),
    ("vlc", "VLC"),
    ("iina", "IINA"),
)

# AppleScript trả 1 dòng gồm 8 trường tách bằng _SEP:
#   state | title | artist | durationSec | positionSec | artUrl | shuffle | loop
_SCRIPT_SPOTIFY = r'''
tell application "Spotify"
  set st to player state as string
  if st is "stopped" then return "stopped"
  set sep to ASCII character 31
  set t to name of current track
  set a to artist of current track
  set d to (duration of current track) / 1000
  set p to player position
  set art to ""
  try
    set art to artwork url of current track
  end try
  set sh to shuffling as string
  set rp to repeating as string
  return st & sep & t & sep & a & sep & d & sep & p & sep & art & sep & sh & sep & rp
end tell
'''

_SCRIPT_MUSIC_TMPL = r'''
tell application "%s"
  set st to player state as string
  if st is "stopped" then return "stopped"
  set sep to ASCII character 31
  set t to name of current track
  set a to ""
  try
    set a to artist of current track
  end try
  set d to duration of current track
  set p to player position
  set sh to ""
  try
    set sh to shuffle enabled as string
  end try
  set rp to ""
  try
    set rp to song repeat as string
  end try
  return st & sep & t & sep & a & sep & d & sep & p & sep & "" & sep & sh & sep & rp
end tell
'''

_SCRIPT_VLC = r'''
tell application "VLC"
  set isPlay to playing
  set t to ""
  try
    set t to name of current item
  end try
  if t is "" and not isPlay then return "stopped"
  set sep to ASCII character 31
  set st to "paused"
  if isPlay then set st to "playing"
  set d to duration of current item
  set p to current time
  set u to ""
  try
    set u to path of current item
  end try
  return st & sep & t & sep & "" & sep & d & sep & p & sep & "" & sep & "" & sep & "" & sep & u
end tell
'''

# (id, tên ứng dụng / tiến trình, tên hiển thị, kiểu)
_NATIVE_APPS = (
    ("spotify", "Spotify", "Spotify", "spotify"),
    ("music", "Music", "Apple Music", "music"),
    ("tv", "TV", "Apple TV", "music"),
    ("vlc", "VLC", "VLC", "vlc"),
)

_LOOP_MAP = {
    "off": "none",
    "false": "none",
    "none": "none",
    "all": "playlist",
    "true": "playlist",
    "playlist": "playlist",
    "one": "track",
    "track": "track",
}
_MUSIC_LOOP_BACK = {"none": "off", "playlist": "all", "track": "one"}


def _fnum(text):
    try:
        return max(0.0, float((text or "").replace(",", ".").strip()))
    except ValueError:
        return 0.0


def _bool_opt(text):
    low = (text or "").strip().lower()
    if low == "true":
        return True
    if low == "false":
        return False
    return None


def app_name_from_proc(proc_name):
    """Tên tiến trình macOS → tên hiển thị dễ đọc (vd. 'Google Chrome Helper' → 'Google Chrome')."""
    name = (proc_name or "").strip()
    low = name.lower()
    for key, label in _PROC_NAMES:
        if key in low:
            return label
    return name or "Now Playing"


def interpolate_pos(elapsed, duration, rate, timestamp, now_cf):
    """Nội suy vị trí phát hiện tại từ elapsedTime + (now_cf - timestamp) * playbackRate."""
    pos = max(0.0, float(elapsed or 0.0))
    r = float(rate or 0.0)
    if r > 0 and timestamp is not None and now_cf is not None:
        pos += max(0.0, float(now_cf) - float(timestamp)) * r
    dur = max(0.0, float(duration or 0.0))
    return min(pos, dur) if dur > 0 else pos


def normalize_mediaremote(info, identity, now_cf):
    """Dict từ MediaRemote → dict trình phát theo MediaBackend.players | None."""
    if not info:
        return None
    title = (info.get("title") or "").strip()
    if not title:
        return None
    rate = float(info.get("rate") or 0.0)
    length = max(0.0, float(info.get("duration") or 0.0))
    pos = interpolate_pos(info.get("elapsed"), length, rate, info.get("timestamp"), now_cf)
    return {
        "id": "mediaremote",
        "identity": identity or "Now Playing",
        "status": "playing" if rate > 0 else "paused",
        "title": title,
        "artist": (info.get("artist") or "").strip(),
        "url": "",
        "artUrl": info.get("artUrl") or "",
        "length": length,
        "pos": pos,
        "shuffle": None,
        "loop": None,
        "_kind": "mediaremote",
        "_app": identity or "Now Playing",
    }


def parse_native_output(pid, identity, app_name, kind, text):
    """Kết quả AppleScript → dict trình phát theo MediaBackend.players | None."""
    line = (text or "").strip()
    if not line or line == "stopped":
        return None
    parts = line.split(_SEP)
    if len(parts) < 5:
        return None
    raw_st = parts[0].strip().lower()
    status = "playing" if raw_st == "playing" else ("paused" if raw_st == "paused" else "stopped")
    title = parts[1].strip()
    artist = parts[2].strip()
    length = _fnum(parts[3])
    pos = _fnum(parts[4])
    art = parts[5].strip() if len(parts) > 5 else ""
    shuffle = _bool_opt(parts[6]) if len(parts) > 6 else None
    loop = _LOOP_MAP.get((parts[7] if len(parts) > 7 else "").strip().lower())
    url = parts[8].strip() if len(parts) > 8 else ""
    if not title and status == "stopped":
        return None
    return {
        "id": pid,
        "identity": identity,
        "status": status,
        "title": title,
        "artist": artist,
        "url": url,
        "artUrl": art,
        "length": length,
        "pos": min(pos, length) if length > 0 else pos,
        "shuffle": shuffle,
        "loop": loop,
        "_kind": kind,
        "_app": app_name,
    }


def parse_nowplaying(text):
    """Kết quả `nowplaying-cli get title artist playbackRate elapsedTime duration` → dict trình phát | None."""
    lines = (text or "").splitlines()
    if len(lines) < 5:
        return None
    clean = [("" if x.strip() in ("null", "(null)") else x.strip()) for x in lines[:5]]
    title, artist, rate_s, pos_s, dur_s = clean
    if not title:
        return None
    rate = _fnum(rate_s)
    length = _fnum(dur_s)
    pos = _fnum(pos_s)
    return {
        "id": "nowplaying",
        "identity": "Now Playing",
        "status": "playing" if rate > 0 else "paused",
        "title": title,
        "artist": artist,
        "url": "",
        "artUrl": "",
        "length": length,
        "pos": min(pos, length) if length > 0 else pos,
        "shuffle": None,
        "loop": None,
        "_kind": "nowplaying",
        "_app": "nowplaying-cli",
    }


def control_script(kind, app_name, action, value=None):
    """→ chuỗi AppleScript thực hiện lệnh điều khiển cho ứng dụng native."""
    if kind == "spotify":
        if action == "playPause":
            body = "playpause"
        elif action == "next":
            body = "next track"
        elif action == "prev":
            body = "previous track"
        elif action == "pause":
            body = "pause"
        elif action == "seek":
            body = "set player position to %.3f" % float(value)
        elif action == "setShuffle":
            body = "set shuffling to %s" % ("true" if value else "false")
        elif action == "setLoop":
            body = "set repeating to %s" % ("false" if value == "none" else "true")
        else:
            raise ValueError("unknown media action %r" % action)
        return 'tell application "%s" to %s' % (app_name, body)

    if kind == "music":
        if action == "playPause":
            body = "playpause"
        elif action == "next":
            body = "next track"
        elif action == "prev":
            body = "previous track"
        elif action == "pause":
            body = "pause"
        elif action == "seek":
            body = "set player position to %.3f" % float(value)
        elif action == "setShuffle":
            body = "set shuffle enabled to %s" % ("true" if value else "false")
        elif action == "setLoop":
            body = "set song repeat to %s" % _MUSIC_LOOP_BACK[value]
        else:
            raise ValueError("unknown media action %r" % action)
        return 'tell application "%s" to %s' % (app_name, body)

    if kind == "vlc":
        if action == "playPause":
            body = "play"
        elif action == "next":
            body = "next"
        elif action == "prev":
            body = "previous"
        elif action == "pause":
            body = "if playing then play"
        elif action == "seek":
            body = "set current time to %d" % int(round(float(value)))
        else:
            raise ValueError("unknown media action %r" % action)
        return 'tell application "%s" to %s' % (app_name, body)

    raise ValueError("unknown player kind %r" % kind)


class _MediaRemote:
    """Gọi thẳng MediaRemote.framework qua ctypes (C/ObjC Block) — không cần tiến trình con."""

    def __init__(self):
        self._api = None
        self._failed = False
        self._art_cache = (None, "")  # (key, data_uri)

    def _load(self):
        if self._api is not None or self._failed:
            return self._api
        import ctypes

        mr = load_lib("MediaRemote", _MR_PATH)
        cf = cf_lib()
        libsys = load_lib("System")
        if mr is None or cf is None or libsys is None or not hasattr(mr, "MRMediaRemoteGetNowPlayingInfo"):
            self._failed = True
            return None

        libsys.dispatch_get_global_queue.argtypes = [ctypes.c_long, ctypes.c_ulong]
        libsys.dispatch_get_global_queue.restype = ctypes.c_void_p

        cf.CFDictionaryGetValue.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        cf.CFDictionaryGetValue.restype = ctypes.c_void_p
        cf.CFNumberGetValue.argtypes = [ctypes.c_void_p, ctypes.c_long, ctypes.c_void_p]
        cf.CFNumberGetValue.restype = ctypes.c_bool
        cf.CFDateGetAbsoluteTime.argtypes = [ctypes.c_void_p]
        cf.CFDateGetAbsoluteTime.restype = ctypes.c_double
        cf.CFAbsoluteTimeGetCurrent.restype = ctypes.c_double
        cf.CFDataGetLength.argtypes = [ctypes.c_void_p]
        cf.CFDataGetLength.restype = ctypes.c_long
        cf.CFDataGetBytePtr.argtypes = [ctypes.c_void_p]
        cf.CFDataGetBytePtr.restype = ctypes.c_void_p

        mr.MRMediaRemoteGetNowPlayingInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        if hasattr(mr, "MRMediaRemoteGetNowPlayingApplicationPID"):
            mr.MRMediaRemoteGetNowPlayingApplicationPID.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        if hasattr(mr, "MRMediaRemoteSendCommand"):
            mr.MRMediaRemoteSendCommand.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
            mr.MRMediaRemoteSendCommand.restype = ctypes.c_bool
        if hasattr(mr, "MRMediaRemoteSetElapsedTime"):
            mr.MRMediaRemoteSetElapsedTime.argtypes = [ctypes.c_double]

        class BlockDesc(ctypes.Structure):
            _fields_ = [("reserved", ctypes.c_ulong), ("size", ctypes.c_ulong)]

        info_cb_t = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p)
        pid_cb_t = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_int32)

        class InfoBlock(ctypes.Structure):
            _fields_ = [("isa", ctypes.c_void_p), ("flags", ctypes.c_int), ("reserved", ctypes.c_int),
                        ("invoke", info_cb_t), ("descriptor", ctypes.POINTER(BlockDesc))]

        class PidBlock(ctypes.Structure):
            _fields_ = [("isa", ctypes.c_void_p), ("flags", ctypes.c_int), ("reserved", ctypes.c_int),
                        ("invoke", pid_cb_t), ("descriptor", ctypes.POINTER(BlockDesc))]

        isa = ctypes.addressof(ctypes.c_void_p.in_dll(libsys, "_NSConcreteGlobalBlock"))
        queue = libsys.dispatch_get_global_queue(0, 0)
        keys = {
            "title": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoTitle"), "str"),
            "artist": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoArtist"), "str"),
            "rate": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoPlaybackRate"), "num"),
            "elapsed": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoElapsedTime"), "num"),
            "duration": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoDuration"), "num"),
            "timestamp": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoTimestamp"), "date"),
            "artMime": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoArtworkMIMEType"), "str"),
            "artData": (py_to_cfstr("kMRMediaRemoteNowPlayingInfoArtworkData"), "data"),
        }
        self._api = (ctypes, mr, cf, queue, isa, BlockDesc, info_cb_t, InfoBlock, pid_cb_t, PidBlock, keys)
        return self._api

    def read(self):
        """→ dict trình phát | None (blocking rất ngắn ~1 ms, gọi qua executor)."""
        api = self._load()
        if api is None:
            return None
        ctypes, mr, cf, queue, isa, BlockDesc, info_cb_t, InfoBlock, pid_cb_t, PidBlock, keys = api

        info = {}
        ev = threading.Event()

        def on_info(_blk, info_dict):
            if info_dict:
                for field, (kref, kind) in keys.items():
                    val = cf.CFDictionaryGetValue(info_dict, kref)
                    if not val:
                        continue
                    if kind == "str":
                        buf = ctypes.create_string_buffer(1024)
                        if cf.CFStringGetCString(val, buf, 1024, 0x08000100):
                            info[field] = buf.value.decode("utf-8", "replace")
                    elif kind == "num":
                        d = ctypes.c_double()
                        if cf.CFNumberGetValue(val, 6, ctypes.byref(d)):  # kCFNumberFloat64Type
                            info[field] = d.value
                    elif kind == "date":
                        info[field] = cf.CFDateGetAbsoluteTime(val)
                    elif kind == "data":
                        ln = cf.CFDataGetLength(val)
                        if 0 < ln <= ART_MAX_BYTES:
                            ptr = cf.CFDataGetBytePtr(val)
                            if ptr:
                                info[field] = ctypes.string_at(ptr, ln)
            ev.set()

        desc1 = BlockDesc(0, ctypes.sizeof(InfoBlock))
        cb1 = info_cb_t(on_info)
        blk1 = InfoBlock(isa, 1 << 28, 0, cb1, ctypes.pointer(desc1))
        mr.MRMediaRemoteGetNowPlayingInfo(queue, ctypes.byref(blk1))
        if not ev.wait(1.0) or not info.get("title"):
            return None

        raw_art = info.pop("artData", None)
        art_mime = info.pop("artMime", None)
        if raw_art:
            akey = (info.get("title"), info.get("artist"), len(raw_art), raw_art[:16])
            if self._art_cache[0] == akey:
                info["artUrl"] = self._art_cache[1]
            else:
                uri = art_data_uri(raw_art, art_mime)
                self._art_cache = (akey, uri)
                info["artUrl"] = uri

        identity = "Now Playing"
        if hasattr(mr, "MRMediaRemoteGetNowPlayingApplicationPID"):
            pid_box = [0]
            ev2 = threading.Event()

            def on_pid(_blk, pid):
                pid_box[0] = pid
                ev2.set()

            desc2 = BlockDesc(0, ctypes.sizeof(PidBlock))
            cb2 = pid_cb_t(on_pid)
            blk2 = PidBlock(isa, 1 << 28, 0, cb2, ctypes.pointer(desc2))
            mr.MRMediaRemoteGetNowPlayingApplicationPID(queue, ctypes.byref(blk2))
            if ev2.wait(0.5) and pid_box[0] > 0:
                identity = _proc_name_by_pid(pid_box[0])
        return normalize_mediaremote(info, identity, cf.CFAbsoluteTimeGetCurrent())

    def control(self, action, value=None, status=None):
        api = self._load()
        if api is None:
            raise Unsupported()
        _, mr, *_ = api
        if action in _MR_CMD:
            if not hasattr(mr, "MRMediaRemoteSendCommand"):
                raise Unsupported()
            if action == "playPause" and status in ("playing", "paused"):
                cmd = 1 if status == "playing" else 0  # kMRPause / kMRPlay
            else:
                cmd = _MR_CMD[action]
            if not mr.MRMediaRemoteSendCommand(cmd, None):
                raise RuntimeError("player-refused")
            return
        if action == "seek":
            if not hasattr(mr, "MRMediaRemoteSetElapsedTime"):
                raise Unsupported()
            mr.MRMediaRemoteSetElapsedTime(float(value))
            return
        raise ValueError("unknown media action %r" % action)


def _proc_name_by_pid(pid):
    try:
        import psutil

        return app_name_from_proc(psutil.Process(pid).name())
    except Exception:
        return "Now Playing"


def _running_process_names():
    """Tập tên tiến trình đang chạy (dùng psutil trong tiến trình, không gọi lệnh ngoài)."""
    try:
        import psutil

        return {p.info["name"] for p in psutil.process_iter(["name"]) if p.info.get("name")}
    except Exception:
        return set()


class MacMedia(MediaBackend):
    def __init__(self):
        self._mr = _MediaRemote()
        self._nowplaying = shutil.which("nowplaying-cli") if IS_MACOS else None

    async def _query_native(self, pid, app_name, identity, kind):
        if kind == "spotify":
            script = _SCRIPT_SPOTIFY
        elif kind == "music":
            script = _SCRIPT_MUSIC_TMPL % app_name
        else:
            script = _SCRIPT_VLC
        try:
            out = await run_out(["osascript", "-e", script], timeout=3)
        except Exception as e:
            log.debug("AppleScript %s: %s", app_name, e)
            return None
        return parse_native_output(pid, identity, app_name, kind, out)

    async def _query_nowplaying(self):
        if not self._nowplaying:
            return None
        try:
            out = await run_out([self._nowplaying, "get", "title", "artist", "playbackRate", "elapsedTime", "duration"],
                                timeout=3)
        except Exception as e:
            log.debug("nowplaying-cli: %s", e)
            return None
        return parse_nowplaying(out)

    async def players(self):
        if not IS_MACOS:
            raise Unsupported()
        loop = asyncio.get_running_loop()
        running = _running_process_names()
        native_tasks = [self._query_native(pid, app, ident, kind)
                        for pid, app, ident, kind in _NATIVE_APPS if app in running]
        mr_task = loop.run_in_executor(None, self._mr.read)
        results = await asyncio.gather(mr_task, *native_tasks)
        mr_item = results[0]
        out = [p for p in results[1:] if p is not None]

        # Nếu MediaRemote có bài đang phát và không trùng với ứng dụng native đã đọc → thêm vào
        if mr_item is not None:
            titles = {p["title"].lower() for p in out if p["title"]}
            idents = {p["identity"].lower() for p in out}
            if mr_item["title"].lower() not in titles and mr_item["identity"].lower() not in idents:
                out.append(mr_item)
        elif self._nowplaying and not out:
            np_item = await self._query_nowplaying()
            if np_item is not None:
                out.append(np_item)
        return out

    async def control(self, player, action, value=None):
        if not IS_MACOS:
            raise Unsupported()
        kind = player.get("_kind")
        if kind == "mediaremote":
            self._mr.control(action, value, status=player.get("status"))
            return
        if kind == "nowplaying":
            if not self._nowplaying:
                raise Unsupported()
            cmd_map = {"playPause": ["togglePlayPause"], "next": ["next"], "prev": ["previous"], "pause": ["pause"]}
            if action in cmd_map:
                await run([self._nowplaying] + cmd_map[action])
            elif action == "seek":
                await run([self._nowplaying, "seek", str(int(round(float(value))))])
            else:
                raise ValueError("unknown media action %r" % action)
            return
        script = control_script(kind, player["_app"], action, value)
        await run(["osascript", "-e", script])
