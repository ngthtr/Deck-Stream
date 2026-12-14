"""phone.py — điện thoại làm màn hình phụ, qua adb (USB hoặc Wi-Fi). Dùng chung cho server (--adb) và tools/android.py.

Giao diện chạy NGAY TRÊN điện thoại: chép index.html, css/, js/… vào /data/local/tmp/ssc, chạy web server tí hon
bằng toybox nc (tools/android/httpd.sh — không cần root, không cần cài app), Chrome mở http://127.0.0.1:8080
(secure context → Wake Lock chạy được). Server PC tới được điện thoại nhờ `adb reverse tcp:8765`.

PhoneLink.watch() (server chạy với --adb): mỗi WATCH_SEC kiểm tra máy; mỗi lần máy (lại) sẵn sàng — lúc server
khởi động, cắm lại dây, điện thoại khởi động lại — tự làm lại MỌI bước:
  adb reverse → chép giao diện nếu bản trên máy khác bản trên PC (so mã băm, file .version) → bật web server
  nếu chưa chạy → mở trang nối PC (chỉ khi vừa khởi động server hoặc web server vừa phải bật lại).
Máy nối qua Wi-Fi (serial dạng ip:port) mất kết nối → tự `adb connect` lại mỗi RECONNECT_SEC.
"""
import asyncio
import hashlib
import logging
import os
import re
import shutil

from .android import run_process

log = logging.getLogger("ssc.phone")

DIR = "/data/local/tmp/ssc"
HTTP_PORT = 8080
UI_FILES = ("index.html", "manifest.webmanifest", "css", "js", "assets", "tools/matrix.html")
HTTPD = os.path.join("tools", "android", "httpd.sh")
WATCH_SEC = 5.0
RECONNECT_SEC = 10.0


class PhoneError(Exception):
    pass


def ui_paths(root):
    """[(đường dẫn tương đối kiểu "css/a.css", đường dẫn thật)] của mọi file giao diện, sắp xếp ổn định."""
    out = []
    for item in UI_FILES:
        p = os.path.join(root, *item.split("/"))
        if os.path.isfile(p):
            out.append((item, p))
        elif os.path.isdir(p):
            for d, dirs, files in os.walk(p):
                dirs[:] = sorted(x for x in dirs if x != "__pycache__")
                for f in sorted(files):
                    full = os.path.join(d, f)
                    out.append((os.path.relpath(full, root).replace(os.sep, "/"), full))
    return out


MEDIA_EXT = (".mp3", ".m4a", ".ogg")  # file nhạc (assets/music/): lớn, chỉ băm cỡ + thời điểm sửa


def push_timeout(path):
    """Hạn chờ `adb push` (giây): 120 s + thời gian chép ở 0.5 MB/s (thư mục nhạc có thể > 100 MB, adb qua Wi-Fi chậm)."""
    files = [path] if os.path.isfile(path) else [os.path.join(d, f) for d, _, fs in os.walk(path) for f in fs]
    return 120 + sum(os.path.getsize(f) for f in files) / 500e3


def ui_version(root):
    """Mã băm của giao diện + httpd.sh: khác bản trên điện thoại → chép lại."""
    h = hashlib.sha1()
    for rel, p in ui_paths(root) + [("tools/android/httpd.sh", os.path.join(root, HTTPD))]:
        h.update(rel.encode() + b"\0")
        if rel.lower().endswith(MEDIA_EXT):
            st = os.stat(p)
            h.update(("%d:%d" % (st.st_size, st.st_mtime_ns)).encode())
        else:
            with open(p, "rb") as f:
                h.update(f.read())
        h.update(b"\0")
    return h.hexdigest()[:16]


def page_url(ws_port=None, query="", http_port=HTTP_PORT):
    """Trang trên điện thoại; ws_port → nối tới server PC (qua adb reverse), không có → dữ liệu giả lập."""
    q = query.lstrip("?&")
    if ws_port:
        q = "source=ws&url=ws://127.0.0.1:%d" % ws_port + ("&" + q if q else "")
    return "http://127.0.0.1:%d/index.html%s" % (http_port, "?" + q if q else "")


def is_wifi(serial):
    return bool(serial) and re.match(r"^[\w.-]+:\d+$", serial) is not None


class PhoneLink:
    """Một điện thoại (serial None = máy duy nhất đang nối). Mọi lệnh adb chạy bất đồng bộ."""

    def __init__(self, root, serial=None, ws_port=8765, http_port=HTTP_PORT, adb=None, runner=run_process,
                 manage_ui=True):
        self.root = root
        self.manage_ui = manage_ui  # False: chỉ adb reverse (giao diện tự lo bằng tools/android.py)
        self.serial = serial or None
        self.ws_port = ws_port
        self.http_port = http_port
        self.adb_path = adb or shutil.which("adb") or "adb"
        self.run = runner

    # ------------------------------------------------------------ adb
    async def adb(self, *args, timeout=30.0, check=True):
        argv = [self.adb_path] + (["-s", self.serial] if self.serial else []) + list(args)
        try:
            rc, out = await self.run(argv, timeout=timeout)
        except FileNotFoundError:
            raise PhoneError("adb not found — install it (Windows: winget install Google.PlatformTools, "
                             "Ubuntu: sudo apt install adb)")
        if check and rc != 0:
            lines = (out or "").strip().splitlines()
            raise PhoneError("adb %s: %s" % (args[0], lines[-1] if lines else "timeout" if rc is None else "exit %s" % rc))
        return out.replace("\r", "") if out else ""

    async def shell(self, cmd, timeout=30.0):
        return await self.adb("shell", cmd, timeout=timeout)

    async def state(self):
        """"device" | "offline" | "unauthorized" | … | None (không thấy máy)."""
        try:
            out = await self.adb("get-state", timeout=8, check=False)
        except PhoneError:
            return None
        s = out.strip().splitlines()[-1:] or [""]
        return s[0] if s[0] in ("device", "offline", "unauthorized", "recovery", "sideload", "bootloader") else None

    # ------------------------------------------------------------ các bước
    async def reverse(self, remove=False):
        if remove:
            await self.adb("reverse", "--remove", "tcp:%d" % self.ws_port, timeout=10, check=False)
        else:
            await self.adb("reverse", "tcp:%d" % self.ws_port, "tcp:%d" % self.ws_port, timeout=10)

    async def remote_version(self):
        out = await self.adb("shell", "cat %s/.version 2>/dev/null" % DIR, timeout=10, check=False)
        return out.strip()

    async def push(self):
        """Chép giao diện vào DIR.new rồi đổi chỗ gần như nguyên tử (không bao giờ phục vụ nửa cũ nửa mới)."""
        if not os.path.isfile(os.path.join(self.root, "index.html")):
            raise PhoneError("no UI files next to the server (%s/index.html)" % self.root)
        new = DIR + ".new"
        await self.shell("rm -rf %s && mkdir -p %s/tools" % (new, new))
        for item in UI_FILES:
            p = os.path.join(self.root, *item.split("/"))
            if not os.path.exists(p):
                continue
            dest = new + "/" + (item if os.path.isfile(p) else os.path.dirname(item)).strip("/")
            await self.adb("push", p, dest.rstrip("/") + ("/" if os.path.isdir(p) else ""),
                           timeout=push_timeout(p))
        await self.adb("push", os.path.join(self.root, HTTPD), new + "/.httpd.sh", timeout=30)
        await self.shell("echo %s > %s/.version" % (ui_version(self.root), new))
        await self.shell("rm -rf {d}.old; [ -d {d} ] && mv {d} {d}.old; mv {d}.new {d}; rm -rf {d}.old".format(d=DIR))
        n = (await self.shell("find %s -type f | wc -l" % DIR)).strip()
        return int(n) if n.isdigit() else 0

    async def server_pids(self):
        out = await self.shell("ps -A -o PID,ARGS 2>/dev/null | grep '^ *[0-9]* nc -s 127.0.0.1 -p %d -L' "
                               "| awk '{print $1}'" % self.http_port, timeout=10)
        return out.split()

    async def start(self):
        """Bật web server trên điện thoại → True nếu vừa bật (False: đã chạy sẵn)."""
        if await self.server_pids():
            return False
        # chuyển stdio của CẢ nhóm chạy nền, nếu không `adb shell` chờ mãi
        await self.shell("(cd {d} && SSC_ROOT={d} exec setsid nc -s 127.0.0.1 -p {p} -L sh {d}/.httpd.sh) "
                         "</dev/null >/dev/null 2>&1 &".format(d=DIR, p=self.http_port), timeout=10)
        for _ in range(10):
            await asyncio.sleep(0.3)
            if await self.server_pids():
                return True
        raise PhoneError("could not start the web server on the phone")

    async def stop(self):
        pids = await self.server_pids()
        if pids:
            await self.shell("kill %s" % " ".join(pids))
        return bool(pids)

    async def open(self, ws_port=None, query=""):
        url = page_url(ws_port, query, self.http_port)
        await self.shell("input keyevent KEYCODE_WAKEUP", timeout=10)
        # cùng application_id → Chrome dùng lại MỘT tab thay vì mở tab mới mỗi lần
        await self.shell("am start -a android.intent.action.VIEW -d '%s' --es com.android.browser.application_id "
                         "ssc-dev -n com.android.chrome/com.google.android.apps.chrome.Main" % url, timeout=15)
        return url

    async def ensure(self, open_page=False):
        """Mọi bước để điện thoại hiện trang nối PC. → mô tả ngắn những gì đã làm (để ghi log)."""
        done = []
        await self.reverse()
        done.append("adb reverse tcp:%d" % self.ws_port)
        if self.manage_ui and os.path.isfile(os.path.join(self.root, "index.html")):
            if await self.remote_version() != ui_version(self.root):
                done.append("pushed %d UI files" % await self.push())
            if await self.start():
                done.append("started web server")
                open_page = True  # điện thoại vừa khởi động lại: Chrome đang không có trang
        if open_page and self.manage_ui:
            await self.open(self.ws_port)
            done.append("opened the page")
        return done

    # ------------------------------------------------------------ server --adb
    async def watch(self):
        """Chạy suốt đời server: giữ điện thoại luôn nối (xem đầu file)."""
        ready = False
        first = True  # chưa lần nào xong: lần xong đầu tiên mở trang
        prev = "?"
        last_connect = None
        loop = asyncio.get_running_loop()
        name = self.serial or "(only device)"
        while True:
            st = await self.state()
            if st == "device":
                if not ready:
                    try:
                        done = await self.ensure(open_page=first)
                        ready, first = True, False
                        log.info("Điện thoại %s: %s", name, ", ".join(done))
                    except PhoneError as e:
                        log.warning("Điện thoại %s: %s — thử lại sau %.0f s", name, e, WATCH_SEC)
            else:
                if st != prev:
                    log.info("Điện thoại %s: %s — chờ nối lại", name, st or "không thấy (cắm dây + bật Gỡ lỗi USB; "
                             "nhiều máy thì chọn bằng --adb SERIAL)")
                ready = False
                if is_wifi(self.serial) and (last_connect is None or loop.time() - last_connect >= RECONNECT_SEC):
                    last_connect = loop.time()
                    try:
                        await self.run([self.adb_path, "connect", self.serial], timeout=10)
                    except OSError:
                        pass
            prev = st
            await asyncio.sleep(WATCH_SEC)
