"""lyrics.py — lời bài hát chạy theo nhạc cho ô media trên điện thoại (một dòng dưới nút nhạc).

Nguồn: LRCLIB (https://lrclib.net — miễn phí, không cần API key). Chỉ gửi đi tên bài + nghệ sĩ +
độ dài của bài đang phát. Chỉ dùng lời CÓ MỐC THỜI GIAN (syncedLyrics); không có thì thôi.

Tra cứu khi bài đổi:
  1. Trình phát nhạc (Spotify, VLC…) có tên bài + nghệ sĩ chuẩn → /api/get khớp độ dài (±2s).
  2. Không được (tiêu đề YouTube kiểu "Nghệ sĩ - Bài (Official MV)") → làm sạch tiêu đề, thử các
     cách tách "nghệ sĩ / bài", /api/search; nhận kết quả chỉ khi tên bài khớp ≥ 70% số từ (không dấu)
     và độ dài lệch ≤ 30 giây (MV hay dài hơn bản nhạc) — thà không hiện còn hơn hiện lời bài khác.
  Video dài (> MAX_LEN_SEC, thường là playlist ghép) và phát trực tiếp (không rõ độ dài) → bỏ qua.

Cache: bộ nhớ + đĩa (<cache_dir>/lyrics/*.json). "Không có lời" cũng được nhớ NEGATIVE_TTL;
lỗi mạng thì không nhớ, thử lại sau RETRY_SEC nếu bài vẫn đang phát.

Message gửi điện thoại (sau mỗi lần bài đổi, và trong ảnh chụp trạng thái khi nối):
  {"type":"lyrics","title":<tên bài như trong message media>,"source":<nguồn phát>,
   "lines":[[giây, "câu"], ...]}            lines rỗng = không có lời (điện thoại ẩn dòng lời)
"""
import asyncio
import hashlib
import json
import logging
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

log = logging.getLogger("ssc.lyrics")

API = "https://lrclib.net/api/"
UA = "ssc-sub-screen/1.0 (https://github.com/)"
TIMEOUT = 10
MAX_LEN_SEC = 15 * 60
DUR_EXACT = 2  # /api/get: LRCLIB tự khớp ±2s
DUR_LOOSE = 30  # tra theo tiêu đề video
MATCH_MIN = 0.7
NEGATIVE_TTL = 24 * 3600
RETRY_SEC = 60
MEM_MAX = 200

_BRACKETS = re.compile(r"[\(\[【「（].*?[\)\]】」）]")
_FEAT = re.compile(r"\s(?:ft|feat|featuring)\.?\s.*$", re.I)
# Chỉ bỏ cụm "trang trí" chắc chắn không thuộc tên bài (chữ đơn như "Live", "Video" có thể là tên bài thật)
_NOISE = re.compile(
    r"\b(?:official\s+(?:music\s+video|lyrics?\s+video|video|audio|mv|m/v|visuali[sz]er)|official|"
    r"music\s+video|lyrics?\s+video|lyrics?|m/v|mv|4k|hd|vietsub|engsub|karaoke|visuali[sz]er|"
    r"(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|vevo|topic)\b", re.I)
_SPLIT = re.compile(r"\s[-–—~]\s|\s*[|｜]\s*")
_LRC_TIME = re.compile(r"\[(\d+):(\d+(?:[.:]\d+)?)\]")


# ---------------------------------------------------------------- hàm thuần (có test)
def fold(s):
    """Bỏ dấu + chữ thường → tập từ, để so tên bài ("Nơi Này Có Anh" ≈ "noi nay co anh")."""
    s = unicodedata.normalize("NFD", (s or "").replace("đ", "d").replace("Đ", "D"))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return set(re.findall(r"\w+", s))


def clean(s):
    s = _BRACKETS.sub(" ", s or "")
    s = _FEAT.sub(" ", s)
    s = _NOISE.sub(" ", s)
    s = re.sub(r"[\"'“”‘’#]", " ", s)
    return re.sub(r"\s+", " ", s).strip(" -–—|:·~.,")


def candidates(title, artist, video=False):
    """→ các cặp (bài, nghệ sĩ) để thử, theo thứ tự ưu tiên, không trùng.
    Video: tiêu đề thường là "Nghệ sĩ - Bài" / "Bài | Nghệ sĩ"; nhạc: tiêu đề là tên bài, artist chuẩn."""
    t = _BRACKETS.sub(" ", title or "")  # bỏ ngoặc TRƯỚC khi tách: "(Album 22 - Track 10)"
    parts = [p for p in (clean(x) for x in _SPLIT.split(t)) if p]
    ch = clean(artist)
    split = [(parts[1], parts[0]), (parts[0], parts[1])] if len(parts) >= 2 else []
    own = [(parts[0], ch)] if parts and ch else []
    out = split + own if video else own + split
    seen, res = set(), []
    for track, art in out:
        k = (track.lower(), art.lower())
        if track and k not in seen:
            seen.add(k)
            res.append((track, art))
    return res


def _covers(want, got):
    return bool(want) and len(want & got) / len(want) >= MATCH_MIN


def similar(track, artist, rec):
    """Kết quả đúng bài: ≥ MATCH_MIN số từ (không dấu) của tên bài nằm trong trackName.
    Chấp nhận dữ liệu LRCLIB bị đảo tên bài ↔ nghệ sĩ chỉ khi CẢ HAI chiều đều khớp."""
    want, a = fold(track), fold(artist)
    rt, ra = fold(rec.get("trackName")), fold(rec.get("artistName"))
    return _covers(want, rt) or (_covers(want, ra) and _covers(a, rt))


def parse_lrc(text):
    """LRC → [[giây, "câu"], ...] theo thời gian. Một dòng nhiều mốc ([00:01][00:30]câu) → nhiều dòng."""
    out = []
    for raw in (text or "").splitlines():
        stamps = list(_LRC_TIME.finditer(raw))
        if not stamps:
            continue
        words = raw[stamps[-1].end():].strip()
        for m in stamps:
            sec = int(m.group(1)) * 60 + float(m.group(2).replace(":", "."))
            out.append([round(sec, 2), words])
    out.sort(key=lambda x: x[0])
    return out


def pick(records, track, artist, length, tolerance):
    """Kết quả tốt nhất có lời đồng bộ, đúng tên bài, độ dài gần nhất trong `tolerance` giây."""
    ok = [r for r in records or [] if isinstance(r, dict) and r.get("syncedLyrics") and similar(track, artist, r)]
    if not ok:
        return None
    ok.sort(key=lambda r: abs((r.get("duration") or 0) - length))
    best = ok[0]
    return best if abs((best.get("duration") or 0) - length) <= tolerance else None


# ---------------------------------------------------------------- dịch vụ
class LyricsService:
    def __init__(self, hub, enabled=True, cache_dir=None, http=None):
        self.hub = hub
        self.enabled = enabled
        self.cache_dir = os.path.join(cache_dir, "lyrics") if cache_dir else None
        self._http = http or _http_json
        self._mem = {}  # key → lines (list, có thể rỗng)
        self._key = None  # bài đang hiển thị
        self._task = None
        self._retry_at = 0.0
        self.state = None  # message "lyrics" gần nhất

    # ------------------------------------------------------------ theo dõi bài đang phát
    @staticmethod
    def track_of(media):
        """message media → (khoá, thông tin tra cứu) hoặc (None, None) khi không có gì để tra."""
        if not media or not media.get("available") or not media.get("title"):
            return None, None
        info = {"title": media["title"], "artist": media.get("artist") or "", "source": media.get("source") or "",
                "length": float(media.get("durationSec") or 0), "kind": media.get("kind")}
        key = "%s\n%s\n%d" % (info["title"], info["artist"], round(info["length"]))
        return key, info

    async def watch(self, period=1.0):
        if not self.enabled:
            log.info("Lời bài hát: tắt (--no-lyrics)")
            return
        while True:
            await self.check()
            await asyncio.sleep(period)

    async def check(self):
        """Gọi định kỳ: bài đổi → tra lời (chạy nền, không chặn)."""
        key, info = self.track_of(self.hub.media.state)
        retry = key is not None and key == self._key and self._retry_at and time.monotonic() >= self._retry_at
        if key == self._key and not retry:
            return
        self._key = key
        self._retry_at = 0.0
        if self._task and not self._task.done():
            self._task.cancel()
        if key is None:
            await self._publish(None, [])
            return
        cached = self._mem.get(key)
        if cached is None:
            cached = self._disk_get(key)
        if cached is not None:
            await self._publish(info, cached)
            return
        if not retry:
            await self._publish(info, [])  # bài mới: ẩn lời cũ ngay, chờ kết quả
        self._task = asyncio.ensure_future(self._fetch_and_publish(key, info))

    async def _fetch_and_publish(self, key, info):
        loop = asyncio.get_running_loop()
        try:
            lines = await loop.run_in_executor(None, self.lookup, info)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # mạng / API lỗi → thử lại sau, không nhớ "không có"
            log.info("Lời bài hát: lỗi tra cứu (%s) — thử lại sau %ds", e, RETRY_SEC)
            if self._key == key:
                self._retry_at = time.monotonic() + RETRY_SEC
            return
        self._remember(key, lines)
        if self._key == key:
            log.info("Lời bài hát: %s — %s", info["title"][:60], "%d dòng" % len(lines) if lines else "không có")
            await self._publish(info, lines)

    async def _publish(self, info, lines):
        msg = {"type": "lyrics", "title": info["title"] if info else None,
               "source": info["source"] if info else None, "lines": lines}
        if msg == self.state:
            return
        self.state = msg
        await self.hub.broadcast(msg)

    # ------------------------------------------------------------ tra cứu (luồng phụ)
    def lookup(self, info):
        """→ [[giây, câu], ...] hoặc [] khi chắc chắn không có. Ném lỗi khi mạng / API lỗi."""
        length = info["length"]
        if length <= 0 or length > MAX_LEN_SEC:
            return []
        title, artist = info["title"], info["artist"]
        if info["kind"] != "video" and artist:  # metadata của trình phát nhạc: thử khớp chính xác trước
            rec = self._http("get", track_name=title, artist_name=artist, duration=int(round(length)))
            if rec and rec.get("syncedLyrics") and similar(clean(title) or title, artist, rec):
                return parse_lrc(rec["syncedLyrics"])
        tol = DUR_LOOSE if info["kind"] == "video" else DUR_LOOSE / 3
        for track, art in candidates(title, artist, video=info["kind"] == "video"):
            q = {"track_name": track}
            if art:
                q["artist_name"] = art
            best = pick(self._http("search", **q), track, art, length, tol)
            if best:
                return parse_lrc(best["syncedLyrics"])
        return []

    # ------------------------------------------------------------ cache
    def _remember(self, key, lines):
        if len(self._mem) >= MEM_MAX:
            self._mem.pop(next(iter(self._mem)))
        self._mem[key] = lines
        self._disk_put(key, lines)

    def _path(self, key):
        return os.path.join(self.cache_dir, hashlib.sha1(key.encode("utf-8")).hexdigest() + ".json")

    def _disk_get(self, key):
        if not self.cache_dir:
            return None
        try:
            with open(self._path(key), encoding="utf-8") as f:
                d = json.load(f)
        except (OSError, ValueError):
            return None
        lines = d.get("lines")
        if not isinstance(lines, list) or (not lines and time.time() - d.get("at", 0) > NEGATIVE_TTL):
            return None
        self._mem[key] = lines
        return lines

    def _disk_put(self, key, lines):
        if not self.cache_dir:
            return
        try:
            os.makedirs(self.cache_dir, exist_ok=True)
            tmp = self._path(key) + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"at": int(time.time()), "lines": lines}, f, ensure_ascii=False)
            os.replace(tmp, self._path(key))
        except OSError as e:
            log.debug("Không ghi được cache lời: %s", e)


def _http_json(path, **query):
    """GET API LRCLIB → JSON; 404 → None. Lỗi khác → ném lỗi."""
    url = API + path + "?" + urllib.parse.urlencode(query)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return json.loads(r.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
