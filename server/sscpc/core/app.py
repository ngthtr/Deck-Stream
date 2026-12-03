"""app.py — chạy server: mở cổng WebSocket, adb reverse (tuỳ chọn), vòng nền, dừng gọn khi Ctrl+C."""
import asyncio
import logging
import os
import signal
import subprocess

from .hub import Hub

log = logging.getLogger("ssc")


# ---------------------------------------------------------------- adb
def adb_cmd(serial):
    return ["adb"] + (["-s", serial] if serial else [])


def adb_reverse(serial, port, remove=False):
    args = ["reverse", "--remove", "tcp:%d" % port] if remove else ["reverse", "tcp:%d" % port, "tcp:%d" % port]
    try:
        r = subprocess.run(adb_cmd(serial) + args, capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired) as e:
        return str(e)
    return None if r.returncode == 0 else (r.stderr.strip() or r.stdout.strip())


def _on_stop_signal(loop, stop):
    """SIGINT / SIGTERM → stop. Windows không có loop.add_signal_handler → dùng signal.signal."""
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except (NotImplementedError, RuntimeError):
            signal.signal(sig, lambda *_: loop.call_soon_threadsafe(stop.set))


# ---------------------------------------------------------------- main
async def run(args, platform):
    hub = Hub(args, platform)
    server = await asyncio.start_server(hub.handle, args.host, args.port)
    log.info("Server SSC: ws://%s:%d  (máy: %s, hệ điều hành: %s)%s", args.host, args.port, hub.host_name,
             platform.name, "  [dry-run]" if args.dry_run else "")

    serial = None
    if args.adb is not None:
        serial = args.adb or os.environ.get("ANDROID_SERIAL") or None
        err = adb_reverse(serial, args.port)
        if err:
            log.error("adb reverse lỗi: %s", err)
        else:
            log.info("adb reverse tcp:%d → PC (%s)", args.port, serial or "máy duy nhất")
            log.info("Trên điện thoại mở: http://127.0.0.1:8080/index.html?source=ws&url=ws://127.0.0.1:%d",
                     args.port)

    stop = asyncio.Event()
    _on_stop_signal(asyncio.get_running_loop(), stop)

    tasks = [asyncio.create_task(c) for c in hub.background_tasks()]
    try:
        await stop.wait()
    finally:
        log.info("Đang dừng…")
        hub.viz.stop()
        hub.keys.stop()
        for t in tasks:
            t.cancel()
        # chờ các vòng nền dọn dẹp xong (kill pactl subscribe…) khi vòng sự kiện còn sống
        await asyncio.gather(*tasks, return_exceptions=True)
        for ws in list(hub.clients):
            await ws.close(1001)
        server.close()
        if args.adb is not None:
            err = adb_reverse(serial, args.port, remove=True)
            log.info("Đã gỡ adb reverse tcp:%d%s", args.port, " (lỗi: %s)" % err if err else "")
