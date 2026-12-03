"""capture.py (Linux) — thu âm thanh đang phát ra bằng `parec` (PulseAudio / PipeWire-Pulse)
trên nguồn "monitor" của thiết bị ra mặc định."""
import asyncio
import shutil

from ..base import AudioCaptureBackend, CaptureStream


class _ParecStream(CaptureStream):
    def __init__(self, proc):
        self.proc = proc

    async def readexactly(self, n):
        return await self.proc.stdout.readexactly(n)

    async def close(self):
        if self.proc.returncode is None:
            self.proc.kill()
        await self.proc.wait()


class ParecCapture(AudioCaptureBackend):
    unavailable_msg = "Không có parec → không gửi sóng âm (điện thoại dùng sóng giả lập)"

    def available(self):
        return bool(shutil.which("parec"))

    async def open(self, rate):
        proc = await asyncio.create_subprocess_exec(
            shutil.which("parec") or "parec", "--device=@DEFAULT_MONITOR@", "--format=s16le",
            "--rate=%d" % rate, "--channels=1", "--latency-msec=40", "--client-name=ssc-viz",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        return _ParecStream(proc)
