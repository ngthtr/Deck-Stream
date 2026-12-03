"""Linux: pactl (PulseAudio / PipeWire), MPRIS (D-Bus), logind / systemd, evdev, parec, sysfs."""
from ..base import Platform
from .audio import PactlAudio
from .brightness import LinuxBrightness
from .capture import ParecCapture
from .keys import EvdevKeyboard
from .media import MprisMedia
from .stats import LinuxStats
from .system import LinuxSystem


class LinuxPlatform(Platform):
    name = "linux"

    def make_audio(self):
        return PactlAudio()

    def make_brightness(self):
        return LinuxBrightness()

    def make_media(self):
        return MprisMedia()

    def make_stats(self):
        return LinuxStats()

    def make_system(self):
        return LinuxSystem()

    def make_keyboard(self):
        return EvdevKeyboard()

    def make_capture(self):
        return ParecCapture()


def create():
    return LinuxPlatform()
