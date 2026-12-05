#!/usr/bin/env python3
"""ssc_server.py — server trên PC cho "Màn hình phụ điều khiển PC".

Nói chuyện với giao diện trên điện thoại qua WebSocket, đúng định dạng docs/protocol.md.
Linux: chỉ thư viện chuẩn + psutil, không cần pip (D-Bus qua jeepney, Python thuần, kèm sẵn trong server/vendor).
Windows: py -m pip install -r server/requirements-windows.txt (thiếu gói nào thì riêng phần đó "unsupported").

Cấu trúc: sscpc/core = logic điều khiển chung; sscpc/platform/<linux|macos|windows> = phần gọi
hệ điều hành, tự chọn theo máy đang chạy (ép bằng --platform).

    python3 server/ssc_server.py --adb                    # điện thoại duy nhất đang nối: tự lo mọi thứ (phone.py)
    python3 server/ssc_server.py --adb U26C00091          # chọn máy theo SERIAL
    python3 server/ssc_server.py --adb U26C00091 --dry-run # thử: không khóa máy / mở app thật
    python3 server/ssc_server.py --weather "Ha Noi"        # thêm thời tiết (Open-Meteo)

Với --adb, server tự chép giao diện lên điện thoại và mở trang (không cần tools/android.py).
Ctrl+C để dừng (tự gỡ adb reverse).
"""
import argparse
import asyncio
import faulthandler
import logging
import os
import signal
import sys
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sscpc.core.app import run  # noqa: E402
from sscpc.platform import NAMES as PLATFORMS, load_platform  # noqa: E402

# Ctrl+C / SIGTERM: quá bấy nhiêu giây mà chưa dừng xong thì thoát cưỡng bức (xem cuối file)
STOP_GRACE_SEC = 8


def _latlon(s):
    try:
        lat, lon = (float(x) for x in s.split(","))
    except ValueError:
        raise argparse.ArgumentTypeError("cần dạng LAT,LON, vd. 21.03,105.85")
    return lat, lon


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="Server PC cho màn hình phụ (WebSocket, docs/protocol.md)")
    p.add_argument("--host", default="127.0.0.1", help="địa chỉ lắng nghe (mặc định 127.0.0.1 — chỉ trong máy)")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--name", help="tên máy hiện trên điện thoại (mặc định: hostname)")
    p.add_argument("--adb", nargs="?", const="", metavar="SERIAL",
                   help="dùng điện thoại nối qua adb làm màn hình phụ: tự adb reverse, chép giao diện, bật web server "
                        "trên điện thoại, mở trang; tự làm lại khi điện thoại nối lại / khởi động lại. Không ghi "
                        "SERIAL = máy duy nhất đang nối (hoặc $ANDROID_SERIAL)")
    p.add_argument("--no-deploy", action="store_true",
                   help="với --adb: chỉ adb reverse, không tự chép giao diện / mở trang (dùng tools/android.py)")
    p.add_argument("--dry-run", action="store_true", help="không thực hiện khóa máy / mở app (chỉ ghi log)")
    p.add_argument("--weather", metavar="CITY",
                   help='thời tiết cho thành phố này (Open-Meteo, không cần API key), vd. --weather "Ha Noi"')
    p.add_argument("--weather-latlon", metavar="LAT,LON", type=_latlon,
                   help="toạ độ cho thời tiết thay cho tên thành phố, vd. 21.03,105.85")
    p.add_argument("--no-lyrics", action="store_true",
                   help="không tra lời bài hát (mặc định: bật — gửi tên bài / nghệ sĩ tới lrclib.net)")
    p.add_argument("--no-android", action="store_true",
                   help="tắt trang Thiết bị Android (mặc định: bật nếu có adb trong PATH)")
    p.add_argument("--no-ai-usage", action="store_true",
                   help="tắt trang AI (không đọc log của Claude Code / Copilot CLI)")
    p.add_argument("--no-copilot-api", action="store_true",
                   help="trang AI: không hỏi GitHub hạn mức Copilot (mặc định: hỏi bằng token của gh nếu có, "
                        "~2 phút/lần khi đang xem; tắt thì chỉ dùng bộ đệm cục bộ, cập nhật khi Copilot khởi động)")
    p.add_argument("--allow-origin", action="append", metavar="ORIGIN",
                   help="thêm Origin được điều khiển thiết bị Android, vd. http://192.168.1.5:8080 "
                        "(mặc định chỉ localhost / 127.0.0.1 / cùng IP với server)")
    p.add_argument("--platform", choices=("auto",) + PLATFORMS, default="auto",
                   help="backend hệ điều hành (mặc định: tự nhận; generic = chỉ số liệu máy, còn lại 'unsupported')")
    p.add_argument("-v", "--verbose", action="store_true")
    return p.parse_args(argv)


CONF = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ssc-server.conf")


def read_conf(path=CONF):
    """ssc-server.conf (cạnh index.html) → danh sách tham số; dùng khi chạy KHÔNG kèm tham số (nháy đúp launcher).
    Mỗi dòng một tuỳ chọn, "--tuỳ-chọn giá trị có dấu cách" (tách ở dấu cách ĐẦU TIÊN); dòng trống / "#" bỏ qua.
    Không có file → [] (chạy như không tham số)."""
    try:
        with open(path, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except OSError:
        return []
    out = []
    for ln in lines:
        ln = ln.strip()
        if ln and not ln.startswith("#"):
            out.extend(ln.split(None, 1))
    return out


if __name__ == "__main__":
    for _s in (sys.stdout, sys.stderr):  # log tiếng Việt không lỗi khi console / file không phải UTF-8 (Windows)
        try:
            _s.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    argv = sys.argv[1:]
    conf = not argv and read_conf()
    a = parse_args(conf or argv)
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO,
                        format="%(asctime)s %(name)-10s %(message)s", datefmt="%H:%M:%S")
    if conf:
        logging.getLogger("ssc").info("Tuỳ chọn từ %s: %s", CONF, " ".join(conf))
    # Lần đầu Ctrl+C / SIGTERM: dừng gọn; quá STOP_GRACE_SEC chưa thoát (một lệnh / luồng nền bị kẹt) hoặc
    # Ctrl+C lần hai → in stack mọi luồng (để biết kẹt ở đâu) rồi thoát ngay. Linux / macOS: `kill -USR1 <pid>`
    # in stack mà không dừng server.
    if hasattr(signal, "SIGUSR1"):
        faulthandler.register(signal.SIGUSR1, all_threads=True)

    def force_exit(code, why):
        logging.getLogger("ssc").warning("%s — thoát ngay. Stack các luồng:", why)
        faulthandler.dump_traceback(all_threads=True)
        os._exit(code)

    def on_signal(first):
        if not first:
            force_exit(130, "Ctrl+C lần hai")
        t = threading.Timer(STOP_GRACE_SEC, force_exit, (1, "Dừng quá %d s" % STOP_GRACE_SEC))
        t.daemon = True
        t.start()

    try:
        asyncio.run(run(a, load_platform(a.platform), on_signal))
    except KeyboardInterrupt:
        pass
