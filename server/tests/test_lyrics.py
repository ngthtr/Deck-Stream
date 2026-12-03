"""Test lời bài hát (sscpc.core.lyrics) — HTTP giả, không gọi mạng. Lời trong test là chữ tự đặt."""
import asyncio
import json
import os
import tempfile
import unittest

from fakes import FakeHub

from sscpc.core import lyrics as L
from sscpc.core.lyrics import LyricsService, candidates, clean, parse_lrc, similar

LRC = "[00:12.50] first line\n[00:16.00]second line\n[00:20.00]\n[00:24.10][01:30.00] chorus\nno stamp here\n"


def rec(track, artist, duration, synced=LRC):
    return {"trackName": track, "artistName": artist, "duration": duration, "syncedLyrics": synced,
            "plainLyrics": "x"}


class FakeHttp:
    """Bảng (path, khoá tra) → kết quả; ghi lại mọi lời gọi."""

    def __init__(self, get=None, search=None, fail=False):
        self.get = get or {}
        self.search = search or {}
        self.fail = fail
        self.calls = []

    def __call__(self, path, **q):
        self.calls.append((path, q))
        if self.fail:
            raise OSError("network down")
        if path == "get":
            return self.get.get((q["track_name"], q["artist_name"]))
        return self.search.get((q.get("track_name"), q.get("artist_name")), [])


def media(title, artist="", dur=200, kind="music", source="Spotify"):
    return {"type": "media", "available": True, "kind": kind, "source": source, "title": title, "artist": artist,
            "durationSec": dur, "positionSec": 0, "state": "playing"}


class PureTest(unittest.TestCase):
    def test_parse_lrc(self):
        self.assertEqual(parse_lrc(LRC), [[12.5, "first line"], [16.0, "second line"], [20.0, ""],
                                          [24.1, "chorus"], [90.0, "chorus"]])
        self.assertEqual(parse_lrc("[01:02:50]x"), [[62.5, "x"]])
        self.assertEqual(parse_lrc(None), [])

    def test_clean_keeps_real_words(self):
        self.assertEqual(clean("Song Name (Official Music Video) [4K]"), "Song Name")
        self.assertEqual(clean("Song ft. Someone Else"), "Song")
        self.assertEqual(clean("Live Your Life"), "Live Your Life")  # "Live" là tên bài, không phải rác
        self.assertEqual(clean("Video Star"), "Video Star")

    def test_candidates(self):
        self.assertEqual(candidates("Band - Song (Official MV)", "BandVEVO", video=True)[:2],
                         [("Song", "Band"), ("Band", "Song")])
        self.assertEqual(candidates("Band - 'Song' (Album 2 - Track No.3)", "Band", video=True)[0], ("Song", "Band"))
        self.assertEqual(candidates("Song - Remastered 2015", "Band"), [("Song", "Band")])
        self.assertEqual(candidates("Song", "Band"), [("Song", "Band")])

    def test_similar(self):
        self.assertTrue(similar("Nơi Này Có Anh", "", rec("Noi nay co anh", "X", 1)))  # không dấu vẫn khớp
        self.assertFalse(similar("Band Name", "", rec("Other Song", "Band Name", 1)))  # tên nghệ sĩ ≠ tên bài
        self.assertTrue(similar("Band", "Song", rec("Band", "Song", 1)))
        self.assertTrue(similar("Band", "Song Title", rec("Song Title", "Band", 1)))  # DB đảo cả hai chiều


class LookupTest(unittest.TestCase):
    def lookup(self, http, **info):
        base = {"title": "", "artist": "", "length": 200.0, "kind": "music"}
        base.update(info)
        return LyricsService(None, http=http).lookup(base)

    def test_music_exact_get(self):
        http = FakeHttp(get={("Song", "Band"): rec("Song", "Band", 201)})
        self.assertEqual(len(self.lookup(http, title="Song", artist="Band")), 5)
        self.assertEqual([c[0] for c in http.calls], ["get"])
        self.assertEqual(http.calls[0][1]["duration"], 200)

    def test_video_title_search_and_duration_tolerance(self):
        http = FakeHttp(search={("Song", "Band"): [rec("Song", "Band", 100), rec("Song", "Band", 190)]})
        lines = self.lookup(http, title="Band - Song (Official Music Video)", artist="BandVEVO", length=212.0,
                            kind="video")
        self.assertEqual(lines[0], [12.5, "first line"])  # bản 190s (lệch 22s ≤ 30s) được chọn
        self.assertEqual(http.calls[0][0], "search")  # video: không thử /get

    def test_rejects_wrong_song_and_far_duration(self):
        http = FakeHttp(search={("Band", "BandVEVO"): [rec("Hit Song", "Band", 230)],
                                ("Song", "Band"): [rec("Song", "Band", 300)]})
        self.assertEqual(self.lookup(http, title="Band", artist="BandVEVO", length=230.0, kind="video"), [])
        self.assertEqual(self.lookup(http, title="Band - Song", artist="Band", length=212.0, kind="video"), [])

    def test_unsynced_only_is_ignored(self):
        http = FakeHttp(get={("Song", "Band"): rec("Song", "Band", 200, synced=None)},
                        search={("Song", "Band"): [rec("Song", "Band", 200, synced="")]})
        self.assertEqual(self.lookup(http, title="Song", artist="Band"), [])

    def test_skips_live_and_long_media(self):
        http = FakeHttp()
        self.assertEqual(self.lookup(http, title="Stream", artist="X", length=0.0), [])
        self.assertEqual(self.lookup(http, title="1 hour mix", artist="X", length=3600.0, kind="video"), [])
        self.assertEqual(http.calls, [])


class ServiceTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="ssc-lyrics-")
        self.hub = FakeHub()
        self.hub.media = type("M", (), {"state": None})()

    def make(self, http):
        return LyricsService(self.hub, cache_dir=self.dir, http=http)

    async def settle(self, svc):
        await svc.check()
        if svc._task:
            await svc._task

    def test_track_change_publishes_and_caches(self):
        http = FakeHttp(get={("Song", "Band"): rec("Song", "Band", 200)})
        svc = self.make(http)

        async def go():
            self.hub.media.state = media("Song", "Band")
            await self.settle(svc)
            await self.settle(svc)  # cùng bài → không tra lại
            self.hub.media.state = media("Other", "Band")  # bài không có lời
            await self.settle(svc)
            self.hub.media.state = media("Song", "Band")  # quay lại → lấy từ cache
            await self.settle(svc)
            self.hub.media.state = {"type": "media", "available": False}
            await self.settle(svc)
        asyncio.run(go())
        got = [(m["title"], len(m["lines"])) for m in self.hub.sent]
        self.assertEqual(got, [("Song", 0), ("Song", 5), ("Other", 0), ("Song", 5), (None, 0)])
        self.assertEqual(sum(1 for c in http.calls if c[0] == "get"), 2)  # Song 1 lần, Other 1 lần
        self.assertEqual(self.hub.sent[1]["source"], "Spotify")
        json.dumps(self.hub.sent)

        # cache trên đĩa: service mới không cần mạng
        http2 = FakeHttp(fail=True)
        svc2 = self.make(http2)
        self.hub.media.state = media("Song", "Band")
        self.hub.sent.clear()
        asyncio.run(self.settle(svc2))
        self.assertEqual(len(self.hub.sent[-1]["lines"]), 5)
        self.assertEqual(http2.calls, [])

    def test_network_error_retries_later_without_caching(self):
        http = FakeHttp(fail=True)
        svc = self.make(http)
        self.hub.media.state = media("Song", "Band")

        async def go():
            await self.settle(svc)
            await self.settle(svc)  # chưa tới giờ thử lại
            n = len(http.calls)
            svc._retry_at = 1e-9  # tới giờ thử lại
            http.fail = False
            http.get = {("Song", "Band"): rec("Song", "Band", 200)}
            await self.settle(svc)
            return n
        self.assertEqual(asyncio.run(go()), 1)
        self.assertEqual(len(self.hub.sent[-1]["lines"]), 5)
        self.assertEqual(len(os.listdir(os.path.join(self.dir, "lyrics"))), 1)

    def test_negative_cache_expires(self):
        http = FakeHttp()
        svc = self.make(http)
        self.hub.media.state = media("Nothing", "Band")
        asyncio.run(self.settle(svc))
        key, _ = LyricsService.track_of(self.hub.media.state)
        path = svc._path(key)
        with open(path) as f:
            d = json.load(f)
        d["at"] -= L.NEGATIVE_TTL + 1
        with open(path, "w") as f:
            json.dump(d, f)
        self.assertIsNone(self.make(http)._disk_get(key))

    def test_disabled(self):
        svc = LyricsService(self.hub, enabled=False, http=FakeHttp(fail=True))
        asyncio.run(svc.watch())  # trả về ngay
        self.assertEqual(self.hub.sent, [])


if __name__ == "__main__":
    unittest.main()
