#!/usr/bin/env python3
"""android.py — lệnh tay cho điện thoại làm màn hình phụ (qua adb). Chạy được trên Linux / macOS / Windows,
không cần bash. Thường KHÔNG cần: server chạy với --adb đã tự làm hết (chép giao diện, bật web server, mở trang).

    python3 tools/android.py deploy [query]   chép giao diện + bật web server + mở trang (dữ liệu giả lập)
    python3 tools/android.py pc [query]       bật web server (nếu chưa) + mở trang nối server PC
    python3 tools/android.py push             chỉ chép lại giao diện (rồi tải lại trang trên điện thoại)
    python3 tools/android.py start | stop | status
    python3 tools/android.py open [query]     mở / tải lại trang dữ liệu giả lập, vd. open "?debug=1"
    python3 tools/android.py shot [file.png]  chụp màn hình điện thoại về PC

Chọn máy: -s SERIAL hoặc biến ANDROID_SERIAL (mặc định: máy duy nhất đang nối). Cổng server PC: --ws-port (8765).
Bản đóng gói: Windows ssc-phone.cmd …, Linux ./ssc-phone … (cùng các lệnh trên).
"""
import argparse
import asyncio
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))

from sscpc.core.phone import PhoneError, PhoneLink  # noqa: E402

COMMANDS = ("deploy", "pc", "push", "start", "stop", "status", "open", "shot")


async def main(a):
    ph = PhoneLink(ROOT, a.serial, a.ws_port)
    st = await ph.state()
    if st != "device":
        raise PhoneError("phone not ready (%s). Plug in USB, enable USB debugging and accept the prompt on the phone; "
                         "several phones → pick one with -s SERIAL (see: adb devices)" % (st or "not found"))
    if a.cmd in ("deploy", "push"):
        print("Pushed %d files to the phone" % await ph.push())
    if a.cmd in ("deploy", "pc", "start"):
        print("Web server on the phone: " + ("started" if await ph.start() else "already running"))
    if a.cmd == "pc":
        await ph.reverse()
        print("Opened " + await ph.open(a.ws_port, a.arg or ""))
    elif a.cmd in ("deploy", "open"):
        print("Opened " + await ph.open(None, a.arg or ""))
    elif a.cmd == "stop":
        print("Stopped the web server on the phone" if await ph.stop() else "Web server is not running")
    elif a.cmd == "status":
        pids = await ph.server_pids()
        print("web server: %s" % ("running (pid %s), http://127.0.0.1:%d on the phone" % (" ".join(pids), ph.http_port)
                                  if pids else "stopped"))
        ver = await ph.remote_version()
        from sscpc.core.phone import ui_version
        print("UI on the phone: %s" % ("up to date" if ver == ui_version(ROOT) else "outdated → run: push"
                                       if ver else "not deployed → run: deploy"))
    elif a.cmd == "shot":
        out = a.arg or "android-shot.png"
        argv = [ph.adb_path] + (["-s", ph.serial] if ph.serial else []) + ["exec-out", "screencap", "-p"]
        rc, data = await ph.run(argv, timeout=30, binary=True, limit=64 << 20)
        if rc != 0 or not data.startswith(b"\x89PNG"):
            raise PhoneError("screenshot failed")
        with open(out, "wb") as f:
            f.write(data)
        print("Saved " + out)


def parse(argv):
    p = argparse.ArgumentParser(prog="android.py", description=__doc__.split("\n\n")[0],
                                formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__.split("\n\n", 1)[1])
    p.add_argument("cmd", choices=COMMANDS)
    p.add_argument("arg", nargs="?", help="query (deploy / pc / open) hoặc tên file (shot)")
    p.add_argument("-s", "--serial", default=os.environ.get("ANDROID_SERIAL") or None)
    p.add_argument("--ws-port", type=int, default=int(os.environ.get("SSC_WS_PORT") or 8765))
    return p.parse_args(argv)


if __name__ == "__main__":
    args = parse(sys.argv[1:])
    try:
        asyncio.run(main(args))
    except PhoneError as e:
        print("Error: %s" % e, file=sys.stderr)
        sys.exit(1)
