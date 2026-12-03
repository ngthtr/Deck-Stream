"""Backend giả cho test sscpc.core — không đụng tới hệ điều hành thật."""
import asyncio
import copy
import logging
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sscpc.platform import base  # noqa: E402
from sscpc.platform.base import Unsupported  # noqa: E402

logging.disable(logging.CRITICAL)  # log của server không cần trong kết quả test


class FakeHub:
    def __init__(self):
        self.sent = []
        self.audio = None
        self.media = None
        self.system = None

    async def broadcast(self, msg):
        self.sent.append(copy.deepcopy(msg))


class FakeWS:
    def __init__(self):
        self.sent = []
        self.closed = False

    async def send(self, text):
        self.sent.append(text)

    async def close(self, code=1000):
        self.closed = True


class FakeAudio(base.AudioBackend):
    def __init__(self, volume=40, muted=False, mic_muted=True):
        self.st = {"volume": volume, "muted": muted, "micMuted": mic_muted, "output": "spk",
                   "outputs": [{"id": "spk", "name": "Speakers"}, {"id": "hp", "name": "Headphones"}]}
        self.calls = []

    async def read(self):
        return copy.deepcopy(self.st)

    async def set_volume(self, pct):
        self.calls.append(("set_volume", pct))
        self.st["volume"] = pct

    async def set_muted(self, muted):
        self.calls.append(("set_muted", muted))
        self.st["muted"] = muted

    async def toggle_mute(self):
        self.calls.append(("toggle_mute",))
        self.st["muted"] = not self.st["muted"]

    async def toggle_mic(self):
        self.calls.append(("toggle_mic",))
        self.st["micMuted"] = not self.st["micMuted"]
        return None

    async def set_output(self, oid):
        if oid not in ("spk", "hp"):
            return "unknown-output"
        self.calls.append(("set_output", oid))
        self.st["output"] = oid
        return None


class FakeBrightness(base.BrightnessBackend):
    def __init__(self, value=60):
        self.value = value

    def get(self):
        return self.value

    async def set(self, pct):
        self.value = int(pct)
        return None


def player(pid, identity, status="paused", title="", **kw):
    p = {"id": pid, "identity": identity, "status": status, "title": title, "artist": "", "url": "",
         "artUrl": "", "length": 0.0, "pos": 0.0, "shuffle": None, "loop": None}
    p.update(kw)
    return p


class FakeMedia(base.MediaBackend):
    def __init__(self, players):
        self.list = players
        self.calls = []

    async def players(self):
        return copy.deepcopy(self.list)

    async def control(self, p, action, value=None):
        self.calls.append((p["id"], action, value))
        me = next(x for x in self.list if x["id"] == p["id"])
        if action == "playPause":
            me["status"] = "paused" if me["status"] == "playing" else "playing"
        elif action == "pause":
            me["status"] = "paused"
        elif action == "setShuffle":
            me["shuffle"] = value
        elif action == "setLoop":
            me["loop"] = value


class FakeSystem(base.SystemBackend):
    def __init__(self):
        self.calls = []

    def describe(self, action):
        return "fake-%s" % action

    async def lock(self):
        self.calls.append("lock")

    async def open_browser(self):
        self.calls.append("browser")

    async def bell(self, times=3):
        self.calls.append(("bell", times))


class FakeKeyboard(base.KeyboardBackend):
    def __init__(self):
        self.on_keys = None
        self.opened = 0
        self.closed = 0

    def open(self, loop, on_keys):
        self.on_keys = on_keys
        self.opened += 1
        return True, None, 1

    def close_all(self):
        self.closed += 1


class FakeStream(base.CaptureStream):
    def __init__(self, data):
        self.data = data
        self.closed = False

    async def readexactly(self, n):
        await asyncio.sleep(0)
        if len(self.data) < n:
            raise asyncio.IncompleteReadError(self.data, n)
        chunk, self.data = self.data[:n], self.data[n:]
        return chunk

    async def close(self):
        self.closed = True


class FakeCapture(base.AudioCaptureBackend):
    def __init__(self, data):
        self.data = data
        self.streams = []

    def available(self):
        return True

    async def open(self, rate):
        s = FakeStream(self.data)
        self.streams.append(s)
        return s


class FakePlatform(base.Platform):
    """Nền tảng giả trọn bộ: mọi backend là Fake*."""

    name = "fake"

    def __init__(self, players=()):
        self._players = list(players)
        super().__init__()

    def make_audio(self):
        return FakeAudio()

    def make_brightness(self):
        return FakeBrightness()

    def make_media(self):
        return FakeMedia(self._players)

    def make_system(self):
        return FakeSystem()

    def make_keyboard(self):
        return FakeKeyboard()


__all__ = ["FakeHub", "FakeWS", "FakeAudio", "FakeBrightness", "FakeMedia", "FakeSystem", "FakeKeyboard",
           "FakeCapture", "FakePlatform", "player", "Unsupported", "base"]
