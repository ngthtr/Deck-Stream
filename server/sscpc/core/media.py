"""media.py — dịch vụ nhạc / video (không phụ thuộc hệ điều hành).

Chọn trình phát để hiển thị (người dùng chọn > đang phát > lần trước > có tên bài), dựng message
"media", phát hiện tua, kiểm tra lệnh rồi giao cho MediaBackend của hệ điều hành
(Linux: MPRIS qua D-Bus — sscpc.platform.linux.media).
"""
import asyncio
import logging
import time

from ..platform.base import Unsupported

log = logging.getLogger("ssc.media")

_BROWSERS = ("chrome", "chromium", "edge", "firefox", "brave", "opera", "vivaldi", "epiphany", "web")
_VIDEO_EXT = (".mp4", ".mkv", ".webm", ".avi", ".mov", ".m4v")
LOOP_MODES = ("none", "playlist", "track")
_SIMPLE = ("playPause", "next", "prev", "pause")


def _name_players(players):
    """Tên hiển thị duy nhất (2 cửa sổ Chrome → "Google Chrome", "Google Chrome (2)")."""
    seen = {}
    for p in players:
        k = p["identity"]
        seen[k] = seen.get(k, 0) + 1
        p["name"] = k if seen[k] == 1 else "%s (%d)" % (k, seen[k])
    return players


def build_message(p, players):
    """Trình phát đã chọn → message "media" theo docs/protocol.md."""
    if not p:
        return {"type": "media", "available": False}
    title = p["title"]
    if not title and p["status"] == "stopped":
        return {"type": "media", "available": False}
    url = (p["url"] or "").lower()
    ident = p["identity"].lower()
    kind = "video" if any(b in ident for b in _BROWSERS) or url.endswith(_VIDEO_EXT) else "music"
    art = p["artUrl"] or ""
    length = p["length"]
    return {
        "type": "media",
        "available": True,
        "kind": kind,
        "source": p["name"],
        "sources": [x["name"] for x in players],
        "title": title or p["identity"],
        "artist": p["artist"] or "",
        "artUrl": art if art.startswith(("http://", "https://", "data:image/")) else None,
        "state": p["status"],
        "positionSec": round(min(p["pos"], length) if length else p["pos"], 1),
        "durationSec": round(length),
        "shuffle": p["shuffle"],
        "loop": p["loop"],
    }


class MediaService:
    def __init__(self, hub, backend):
        self.hub = hub
        self.backend = backend
        self.selected = None  # id trình phát người dùng chọn qua "Nguồn phát"
        self._auto = None  # id trình phát đang tự chọn
        self.state = None  # message "media" gần nhất đã gửi
        self._key = None
        self._last_emit = 0.0
        self._pos = (0.0, 0.0)  # (vị trí giây, thời điểm monotonic) để phát hiện tua
        self._unsupported = False

    # ------------------------------------------------------------ chọn trình phát
    async def _players(self):
        return _name_players(await self.backend.players())

    def _choose(self, players):
        by_id = {p["id"]: p for p in players}
        if self.selected in by_id:
            return by_id[self.selected]
        self.selected = None
        playing = [p for p in players if p["status"] == "playing"]
        if playing:
            pick = next((p for p in playing if p["id"] == self._auto), playing[0])
        elif self._auto in by_id:
            pick = by_id[self._auto]
        else:
            pick = next((p for p in players if p["title"]), players[0] if players else None)
        self._auto = pick["id"] if pick else None
        return pick

    async def _read(self):
        players = await self._players()
        return build_message(self._choose(players), players)

    async def _command(self, action, value):
        players = await self._players()
        if action == "selectSource":
            match = next((p for p in players if p["name"] == value), None)
            if not match:
                return "unknown-source"
            self.selected = match["id"]
            return None
        p = self._choose(players)
        if not p:
            return "no-media"
        if action in _SIMPLE:
            await self.backend.control(p, action)
        elif action == "seek":
            if not isinstance(value, (int, float)):
                return "bad-value"
            await self.backend.control(p, "seek", max(0, value))
        elif action == "setShuffle":
            if not isinstance(value, bool):
                return "bad-value"
            if p["shuffle"] is None:
                return "not-supported"
            await self.backend.control(p, "setShuffle", value)
        elif action == "setLoop":
            if value not in LOOP_MODES:
                return "bad-value"
            if p["loop"] is None:
                return "not-supported"
            await self.backend.control(p, "setLoop", value)
        else:
            return "unknown-action"
        return None

    # ------------------------------------------------------------ làm mới / gửi
    async def refresh(self, force=False):
        try:
            msg = await self._read()
        except Unsupported:
            if not self._unsupported:
                self._unsupported = True
                log.info("Nhạc / video: chưa hỗ trợ trên hệ điều hành này")
            msg = {"type": "media", "available": False}
        except Exception as e:
            log.warning("Không đọc được trình phát: %s", e)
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
        err = await self._command(action, value)
        if err:
            return err
        # Trình phát cập nhật trạng thái bất đồng bộ: chờ thấy thay đổi (tối đa ~0.6s) rồi mới gửi + ack
        done = {
            "playPause": lambda m: m.get("state") != before,
            "setShuffle": lambda m: m.get("shuffle") == value,
            "setLoop": lambda m: m.get("loop") == value,
        }.get(action, lambda m: True)
        for _ in range(12):
            await asyncio.sleep(0.05)
            msg = await self._read()
            if done(msg):
                break
        await self.refresh(force=True)
        return None

    async def pause_all(self):
        for p in await self._players():
            if p["status"] == "playing":
                try:
                    await self.backend.control(p, "pause")
                except Exception:
                    pass
        await self.refresh(force=True)

    async def watch(self):
        while True:
            await self.refresh()
            await asyncio.sleep(1)
