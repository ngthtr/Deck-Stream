"""android.py — điều khiển đồng loạt các thiết bị Android đang nối với PC qua adb (USB hoặc Wi-Fi).

Chung mọi hệ điều hành: chỉ gọi `adb` / `fastboot` (công cụ đa nền tảng, phải có trong PATH).

- Danh sách thiết bị: `adb devices -l` (+ `fastboot devices` nếu có fastboot) mỗi POLL_SEC; thông tin
  chi tiết (Android, build, pin, Wi-Fi, IP, stay awake, màn hình, root) mỗi INFO_SEC bằng MỘT lệnh
  `adb shell` mỗi máy. Chỉ chạy khi có điện thoại đăng ký (cmd android.subscribe true — trang Thiết bị
  đang hiển thị) hoặc còn lệnh đang chạy.
  → {"type":"android","available":bool,"error":"no-adb"|null,"fastboot":bool,"devices":[...]}
- Lệnh đồng loạt: cmd android.run {op, serials[], arg} → ack ngay (đã nhận việc), rồi chạy song song trên
  từng máy; tiến độ / kết quả từng máy gửi cho mọi điện thoại:
  → {"type":"androidJob","id":<id của cmd>,"op","arg","at","done","results":[{serial,name,state,output,error}]}
  Mật khẩu Wi-Fi KHÔNG bao giờ nằm trong bản tin gửi đi hay log.
- Máy đang khởi động lại vẫn giữ trong danh sách (state "rebooting") tối đa REBOOT_GRACE giây, để vùng
  chọn trên điện thoại không mất; máy nối qua Wi-Fi (ip:port) được tự `adb connect` lại.
- Máy làm màn hình phụ (có `adb reverse` tới cổng của server này, hoặc trùng --adb SERIAL) được đánh dấu
  "self": giao diện tránh chọn nhầm khi khởi động lại.
"""
import asyncio
import json
import logging
import os
import re
import shlex
import shutil
import time

log = logging.getLogger("ssc.android")

POLL_SEC = 2.0
INFO_SEC = 10.0
REBOOT_GRACE = 180.0
RECONNECT_EVERY = 10.0
LINGER_SEC = 5.0
PARALLEL = 8
SHELL_TIMEOUT = 30.0
OUT_MAX = 8000
READ_MAX = 64 * 1024
WIFI_WAIT = 20.0
MAX_SERIALS = 64
TCPIP_PORT = 5555

# op → (nhãn cho log, trạng thái máy được phép)
OPS = {
    "reboot": ("Reboot", ("device", "recovery", "sideload", "fastboot", "offline")),
    "bootloader": ("Reboot to bootloader", ("device", "recovery", "sideload", "fastboot")),
    "recovery": ("Reboot to recovery", ("device", "recovery", "sideload")),
    "sideload": ("Reboot to sideload", ("device", "recovery", "sideload")),  # fastboot không vào thẳng được
    "shell": ("Command", ("device", "recovery")),
    "stayAwake": ("Stay awake", ("device",)),
    "wifi": ("Wi-Fi connect", ("device",)),
    "wifiOn": ("Wi-Fi on", ("device",)),
    "wifiOff": ("Wi-Fi off", ("device",)),
    "wake": ("Wake & unlock", ("device",)),
    "sleep": ("Screen off", ("device",)),
    "screenshot": ("Screenshot", ("device", "recovery")),
    "scrcpy": ("Scrcpy", ("device",)),
    "openUrl": ("Open URL", ("device",)),
    "root": ("adb root", ("device",)),
    "remount": ("adb remount", ("device",)),
    "tcpip": ("Wireless adb", ("device",)),
    "disconnect": ("Disconnect", None),  # None = mọi trạng thái
    "connect": ("Connect", None),  # serials = ["ip:port"] (máy chưa có trong danh sách)
}
WIFI_SECURITY = ("wpa2", "wpa3", "open")

_IP_PORT = re.compile(r"^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$")
_HOST_PORT = re.compile(r"^[A-Za-z0-9.\-]{1,253}(:\d{1,5})?$")
_SERIAL = re.compile(r"^[\w.:\-@]{1,128}$")

INFO_SH = (
    "echo @model; getprop ro.product.model; echo @rel; getprop ro.build.version.release; "
    "echo @sdk; getprop ro.build.version.sdk; echo @build; getprop ro.build.display.id; "
    "echo @bat; dumpsys battery 2>/dev/null | grep -E 'level:|status:|powered:'; "
    "echo @stay; settings get global stay_on_while_plugged_in; "
    "echo @wifi; s=$(cmd wifi status 2>/dev/null); case \"$s\" in *'Wifi is'*) echo \"$s\" | head -12;; "
    "*) dumpsys wifi 2>/dev/null | grep -m1 -E 'Wi-Fi is|mWifiInfo'; dumpsys wifi 2>/dev/null | grep -m1 mWifiInfo;; esac; "
    "echo @ip; ip -f inet addr show wlan0 2>/dev/null | grep inet; "
    "echo @wake; dumpsys power 2>/dev/null | grep -m1 mWakefulness=; echo @uid; id -u"
)


# ---------------------------------------------------------------- tiện ích thuần (test được)
def transport_of(serial):
    if serial.startswith("emulator-"):
        return "emulator"
    if _IP_PORT.match(serial) or "._adb-tls-connect._tcp" in serial or "._adb._tcp" in serial:
        return "wifi"
    return "usb"


def parse_devices(text):
    """`adb devices -l` → [{serial, state, model}] (state theo adb: device|offline|unauthorized|recovery|...)."""
    out = []
    for line in (text or "").splitlines():
        line = line.strip()
        if not line or line.startswith("List of devices") or line.startswith("*"):
            continue
        parts = line.split()
        if len(parts) < 2:
            continue
        serial, state = parts[0], parts[1]
        rest = parts[2:]
        if state == "no" and rest[:1] == ["permissions"]:
            state = "no-permissions"
        elif state == "authorizing":
            state = "connecting"
        kv = dict(p.split(":", 1) for p in rest if ":" in p)
        out.append({"serial": serial, "state": state, "model": (kv.get("model") or "").replace("_", " ") or None})
    return out


def parse_fastboot(text):
    out = []
    for line in (text or "").splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1] in ("fastboot", "fastbootd"):
            out.append({"serial": parts[0], "state": "fastboot", "model": None})
    return out


def _sections(text):
    sec, cur = {}, None
    for line in (text or "").splitlines():
        line = line.rstrip("\r")
        if line.startswith("@") and re.match(r"^@\w+$", line):
            cur = line[1:]
            sec[cur] = []
        elif cur is not None:
            sec[cur].append(line)
    return {k: "\n".join(v).strip() for k, v in sec.items()}


def parse_wifi(text):
    """Đầu ra `cmd wifi status` (Android 11+) hoặc dòng mWifiInfo của dumpsys → {on, ssid} | None."""
    if not text:
        return None
    on = None
    if re.search(r"Wi-?Fi is (enabled|connected)", text, re.I):
        on = True
    if re.search(r"Wi-?Fi is disabled", text, re.I):
        on = False
    ssid = None
    m = re.search(r'connected to "([^"]*)"', text) or re.search(r'SSID: "([^"]*)"', text) \
        or re.search(r"SSID: ([^,\"<][^,]*),", text)
    if m and m.group(1) and "unknown ssid" not in m.group(1).lower():
        ssid = m.group(1).strip()
        on = True
    if on is None and ssid is None:
        if "mWifiInfo" in text:
            return {"on": None, "ssid": None}
        return None
    return {"on": on, "ssid": ssid}


def parse_info(text):
    s = _sections(text)
    info = {}
    info["model"] = s.get("model") or None
    info["android"] = s.get("rel") or None
    try:
        info["sdk"] = int(s.get("sdk") or "")
    except ValueError:
        info["sdk"] = None
    info["build"] = s.get("build") or None
    bat = s.get("bat") or ""
    m = re.search(r"level:\s*(\d+)", bat)
    info["battery"] = int(m.group(1)) if m else None
    st = re.search(r"status:\s*(\d+)", bat)
    plugged = bool(re.search(r"powered:\s*true", bat))
    info["charging"] = (st is not None and st.group(1) in ("2", "5") and plugged) if bat else None
    stay = (s.get("stay") or "").strip()
    info["stayAwake"] = (stay not in ("0", "null", "")) if stay else None
    info["wifi"] = parse_wifi(s.get("wifi"))
    m = re.search(r"inet (\d+\.\d+\.\d+\.\d+)/", s.get("ip") or "")
    info["ip"] = m.group(1) if m else None
    w = s.get("wake") or ""
    info["screenOn"] = ("Awake" in w) if "mWakefulness=" in w else None
    uid = (s.get("uid") or "").strip()
    info["root"] = (uid == "0") if uid.isdigit() else None
    return info


def clip(text, n=OUT_MAX):
    text = (text or "").replace("\r\n", "\n").rstrip()
    return text if len(text) <= n else text[:n] + "\n… (truncated)"


def safe_name(s):
    return re.sub(r"[^A-Za-z0-9._-]+", "-", s or "").strip("-")[:40] or "device"


def origin_allowed(origin, host_header, extra=()):
    """Chặn trang web lạ trong trình duyệt của PC mở WebSocket tới server này (rồi điều khiển điện thoại):
    chỉ nhận client không có Origin (không phải trình duyệt), Origin là localhost / 127.0.0.1, Origin cùng
    host với server khi host là địa chỉ IP (không phải tên miền — tránh DNS rebinding), hoặc --allow-origin."""
    if not origin:
        return True
    origin = origin.strip().rstrip("/")
    if origin in extra:
        return True
    m = re.match(r"^[a-z][a-z0-9+.\-]*://(\[[^\]]+\]|[^/:]+)(:\d+)?$", origin, re.I)
    if not m:
        return False
    oh = m.group(1).lower()
    if oh in ("localhost", "127.0.0.1", "[::1]"):
        return True
    hh = (host_header or "").strip().lower()
    hh = hh[1:hh.index("]")] if hh.startswith("[") and "]" in hh else hh.rsplit(":", 1)[0] if hh.count(":") == 1 else hh
    is_ip = re.match(r"^\d{1,3}(\.\d{1,3}){3}$", hh) is not None
    return is_ip and oh == hh


# ---------------------------------------------------------------- chạy tiến trình
async def run_process(argv, timeout=10.0, binary=False, limit=READ_MAX):
    """→ (mã thoát | None nếu quá giờ, đầu ra stdout+stderr). Quá giờ vẫn trả phần đã đọc được.
    Không có chương trình → FileNotFoundError."""
    proc = await asyncio.create_subprocess_exec(
        *argv, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE if binary else asyncio.subprocess.STDOUT)
    chunks, size = [], 0
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    rc = None
    try:
        while True:
            left = deadline - loop.time()
            if left <= 0:
                raise asyncio.TimeoutError
            data = await asyncio.wait_for(proc.stdout.read(65536), left)
            if not data:
                break
            if size < limit:
                chunks.append(data[:limit - size])
                size += len(chunks[-1])
        rc = await asyncio.wait_for(proc.wait(), max(0.1, deadline - loop.time()))
    except asyncio.TimeoutError:
        rc = None
    finally:
        if proc.returncode is None:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            await proc.wait()
    out = b"".join(chunks)
    if binary:
        return rc, out
    return rc, out.decode("utf-8", "replace")


class JobError(Exception):
    """Lỗi của một máy trong một lệnh: thông điệp ngắn + đầu ra (nếu có)."""

    def __init__(self, msg, output=""):
        super().__init__(msg)
        self.output = output


# ---------------------------------------------------------------- dịch vụ
class AndroidService:
    def __init__(self, hub, enabled=True, self_serial=None, port=None, runner=None, adb=None,
                 fastboot=None, shot_dir=None):
        self.hub = hub
        self.enabled = enabled
        self.self_serial = self_serial or None
        self.port = port
        self.run = runner or run_process
        self.adb = adb if adb is not None else shutil.which("adb")
        self.fastboot = fastboot if fastboot is not None else shutil.which("fastboot")
        self.shot_dir = shot_dir or os.path.join(os.path.expanduser("~"), "Pictures", "ssc-android")
        self.subs = set()
        self.devices = {}  # serial → bản ghi (dict) — giữ cả thông tin cũ khi máy đang khởi động lại
        self.order = []  # thứ tự xuất hiện (danh sách không nhảy chỗ)
        self.info_at = {}  # serial → lúc đọc thông tin gần nhất
        self.self_seen = {}  # serial → True/False (adb reverse tới cổng này)
        self.rebooting = {}  # serial → {label, since, until, gone} (đang khởi động lại / adbd restart)
        self.reconnect_at = {}
        self.jobs = {}
        self.running = 0
        self.state = None
        self._sent = None
        self._wake = asyncio.Event()
        self._sem = None
        self._stop_at = None
        self._warned = False

    # ------------------------------------------------------------ đăng ký
    def subscribe(self, ws, on):
        if on:
            self.subs.add(ws)
            self._stop_at = None
            if self.state is not None:
                asyncio.ensure_future(self._send(ws, self.state))
        else:
            self.subs.discard(ws)
            if not self.subs:
                self._stop_at = time.monotonic() + LINGER_SEC
        self._wake.set()

    def drop(self, ws):
        self.subs.discard(ws)

    async def _send(self, ws, msg):
        try:
            await ws.send(json.dumps(msg, ensure_ascii=False, separators=(",", ":")))
        except Exception:
            self.subs.discard(ws)

    def _active(self):
        if self.subs or self.running:
            return True
        return self._stop_at is not None and time.monotonic() < self._stop_at

    # ------------------------------------------------------------ vòng nền
    async def watch(self):
        if not self.enabled:
            return
        while True:
            if not self._active():
                self._wake.clear()
                await self._wake.wait()
                continue
            try:
                await self.refresh()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Đọc danh sách thiết bị Android lỗi")
            self._wake.clear()
            try:
                await asyncio.wait_for(self._wake.wait(), POLL_SEC)
            except asyncio.TimeoutError:
                pass

    async def _adb(self, *args, timeout=10.0, binary=False, limit=READ_MAX):
        return await self.run([self.adb] + list(args), timeout=timeout, binary=binary, limit=limit)

    async def refresh(self):
        """Đọc danh sách + thông tin; gửi cho người đăng ký khi có thay đổi."""
        if not self.adb:
            await self._publish({"type": "android", "available": False, "error": "no-adb", "fastboot": False,
                                 "devices": []})
            return
        try:
            rc, out = await self._adb("devices", "-l", timeout=8)
        except FileNotFoundError:
            self.adb = None
            return await self.refresh()
        listed = parse_devices(out) if rc == 0 else []
        if self.fastboot:
            try:
                rc2, out2 = await self.run([self.fastboot, "devices"], timeout=5)
                seen = {d["serial"] for d in listed}
                listed += [d for d in parse_fastboot(out2) if d["serial"] not in seen] if rc2 == 0 else []
            except FileNotFoundError:
                self.fastboot = None
        now = time.monotonic()
        present = {}
        for d in listed:
            present[d["serial"]] = d
        # khởi động lại: giữ trong danh sách tới khi máy đã mất rồi quay lại (online / fastboot / recovery)
        for serial, rb in list(self.rebooting.items()):
            d = present.get(serial)
            if not d or d["state"] in ("offline", "connecting"):
                rb["gone"] = True
            elif rb["gone"] or now - rb["since"] > 45:
                del self.rebooting[serial]
                continue
            if now > rb["until"]:
                del self.rebooting[serial]
                continue
            present[serial] = {"serial": serial, "state": rb["label"], "model": None}
            if rb["gone"] and _IP_PORT.match(serial) and now >= self.reconnect_at.get(serial, 0):
                self.reconnect_at[serial] = now + RECONNECT_EVERY
                asyncio.ensure_future(self._quiet(self._adb("connect", serial, timeout=6)))
        for serial in list(self.devices):
            if serial not in present:
                del self.devices[serial]
                self.info_at.pop(serial, None)
                self.self_seen.pop(serial, None)
        stale = []
        for serial, d in present.items():
            rec = self.devices.get(serial)
            if rec is None:
                rec = self.devices[serial] = {"serial": serial, "transport": transport_of(serial), "model": None,
                                              "android": None, "sdk": None, "build": None, "battery": None,
                                              "charging": None, "stayAwake": None, "wifi": None, "ip": None,
                                              "screenOn": None, "root": None, "self": False}
                if serial not in self.order:
                    self.order.append(serial)
            was = rec.get("state")
            rec["state"] = d["state"]
            if d.get("model") and not rec.get("model"):
                rec["model"] = d["model"]
            if d["state"] == "device" and (was != "device" or now - self.info_at.get(serial, -1e9) >= INFO_SEC):
                stale.append(serial)
        self.order = [s for s in self.order if s in self.devices]
        if stale:
            await asyncio.gather(*(self._read_info(s) for s in stale), return_exceptions=True)
        devs = [dict(self.devices[s]) for s in self.order]
        devs.sort(key=lambda d: d["self"])  # màn hình phụ xuống cuối (sort ổn định)
        await self._publish({"type": "android", "available": True, "error": None, "fastboot": bool(self.fastboot),
                             "devices": devs})

    async def _quiet(self, coro):
        try:
            await coro
        except Exception:
            pass

    async def _read_info(self, serial):
        self.info_at[serial] = time.monotonic()
        rec = self.devices.get(serial)
        if rec is None:
            return
        async with self._limit():
            rc, out = await self._adb("-s", serial, "shell", INFO_SH, timeout=8)
            if rc is not None and "@model" in out:
                info = parse_info(out)
                if not info["model"]:
                    info.pop("model")
                rec.update(info)
            if serial not in self.self_seen:
                rec["self"] = self.self_seen[serial] = await self._is_self(serial)

    async def _is_self(self, serial):
        if self.self_serial and serial == self.self_serial:
            return True
        if not self.port:
            return False
        rc, out = await self._adb("-s", serial, "reverse", "--list", timeout=5)
        want = "tcp:%d tcp:%d" % (self.port, self.port)
        return rc == 0 and any(line.strip().endswith(want) for line in out.splitlines())

    def _limit(self):
        if self._sem is None:
            self._sem = asyncio.Semaphore(PARALLEL)
        return self._sem

    async def _publish(self, msg):
        self.state = msg
        text = json.dumps(msg, ensure_ascii=False, sort_keys=True)
        if text == self._sent:
            return
        self._sent = text
        for ws in list(self.subs):
            await self._send(ws, msg)

    # ------------------------------------------------------------ lệnh
    def start(self, job_id, value):
        """Nhận việc (cmd android.run). → mã lỗi (str) hoặc None; việc chạy nền, tiến độ qua "androidJob"."""
        if not self.enabled:
            return "disabled"
        if not self.adb:
            return "no-adb"
        if not isinstance(value, dict):
            return "bad-value"
        op = value.get("op")
        serials = value.get("serials")
        arg = value.get("arg")
        if op not in OPS:
            return "unknown-op"
        if not isinstance(serials, list) or not serials or len(serials) > MAX_SERIALS:
            return "no-devices"
        serials = list(dict.fromkeys(str(s) for s in serials))
        if op == "connect":
            if len(serials) != 1 or not _HOST_PORT.match(serials[0]):
                return "bad-address"
        elif not all(_SERIAL.match(s) for s in serials):
            return "bad-serial"
        err, public_arg = self._check_arg(op, arg)
        if err:
            return err
        job = {"type": "androidJob", "id": str(job_id), "op": op, "arg": public_arg, "at": int(time.time()),
               "done": False, "results": [{"serial": s, "name": self._name(s), "state": "running", "output": "",
                                           "error": None} for s in serials]}
        self.jobs[job["id"]] = job
        for old in list(self.jobs)[:-20]:
            del self.jobs[old]
        self.running += 1
        self._wake.set()
        log.info("Android %s → %s%s", OPS[op][0], ", ".join(serials),
                 " (%s)" % json.dumps(public_arg, ensure_ascii=False) if public_arg is not None else "")
        asyncio.ensure_future(self._run_job(job, arg))
        return None

    @staticmethod
    def _check_arg(op, arg):
        if op == "shell":
            if not isinstance(arg, str) or not arg.strip() or len(arg) > 4000:
                return "bad-command", None
            return None, arg.strip()
        if op == "stayAwake":
            if not isinstance(arg, bool):
                return "bad-value", None
            return None, arg
        if op == "wifi":
            if not isinstance(arg, dict) or not isinstance(arg.get("ssid"), str) or not arg["ssid"].strip():
                return "bad-ssid", None
            sec = arg.get("security") or "wpa2"
            pw = arg.get("password") or ""
            if sec not in WIFI_SECURITY or not isinstance(pw, str) or (sec != "open" and len(pw) < 8):
                return "bad-password", None
            return None, {"ssid": arg["ssid"].strip(), "security": sec}  # không gửi mật khẩu đi đâu cả
        if op == "openUrl":
            if not isinstance(arg, str) or not re.match(r"^[a-z][a-z0-9+.\-]*:\S+$", arg.strip(), re.I) \
                    or len(arg) > 2000:
                return "bad-url", None
            return None, arg.strip()
        return None, None

    def _name(self, serial):
        rec = self.devices.get(serial)
        return (rec and rec.get("model")) or serial

    async def _run_job(self, job, arg):
        async def one(res):
            serial = res["serial"]
            try:
                async with self._limit():
                    out = await self._do(job["op"], serial, arg)
                res.update(state="ok", output=clip(out))
            except JobError as e:
                res.update(state="error", error=str(e), output=clip(e.output))
            except FileNotFoundError:
                res.update(state="error", error="adb not found")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                log.exception("Android %s trên %s lỗi", job["op"], serial)
                res.update(state="error", error=str(e) or e.__class__.__name__)
            await self.hub.broadcast(job)

        try:
            await self.hub.broadcast(job)
            await asyncio.gather(*(one(r) for r in job["results"]))
        finally:
            job["done"] = True
            self.running -= 1
            ok = sum(1 for r in job["results"] if r["state"] == "ok")
            log.info("Android %s: %d/%d ok", OPS[job["op"]][0], ok, len(job["results"]))
            for r in job["results"]:
                self.info_at.pop(r["serial"], None)  # đọc lại thông tin ngay vòng sau
            self._wake.set()
            await self.hub.broadcast(job)

    def _require(self, op, serial):
        allowed = OPS[op][1]
        rec = self.devices.get(serial)
        state = rec["state"] if rec else None
        if allowed is None:
            return rec
        if state is None:
            raise JobError("not connected")
        if state not in allowed:
            raise JobError({"unauthorized": "not authorized — accept the USB debugging prompt on the device",
                            "no-permissions": "no USB permission (udev rules)",
                            "offline": "device offline",
                            "rebooting": "device is rebooting",
                            "fastboot": "device is in bootloader (fastboot)"}.get(state, "device is " + state))
        return rec

    def _mark_restart(self, serial, label, grace):
        now = time.monotonic()
        self.rebooting[serial] = {"label": label, "since": now, "until": now + grace, "gone": False}
        rec = self.devices.get(serial)
        if rec:
            rec["state"] = label

    async def _shell(self, serial, cmd, timeout=SHELL_TIMEOUT):
        rc, out = await self._adb("-s", serial, "shell", cmd, timeout=timeout)
        if rc is None:
            raise JobError("timed out after %ds" % timeout, out)
        if rc != 0:
            raise JobError(_last_line(out) or "exit code %d" % rc, out)
        return out

    async def _do(self, op, serial, arg):
        rec = self._require(op, serial)
        state = rec["state"] if rec else None
        q = shlex.quote
        if op in ("reboot", "bootloader", "recovery", "sideload"):
            if state == "fastboot":
                if not self.fastboot:
                    raise JobError("fastboot not found on the PC")
                argv = [self.fastboot, "-s", serial, "reboot"] + (["bootloader"] if op == "bootloader" else [])
                rc, out = await self.run(argv, timeout=20)
            else:
                rc, out = await self._adb("-s", serial, "reboot", *([] if op == "reboot" else [op]), timeout=20)
            if rc is None or rc != 0:
                raise JobError(_last_line(out) or "reboot failed", out)
            self._mark_restart(serial, "rebooting", REBOOT_GRACE)
            return out.strip() or "rebooting…"
        if op == "shell":
            return await self._shell(serial, arg)
        if op == "stayAwake":
            await self._shell(serial, "svc power stayon %s" % ("true" if arg else "false"), timeout=10)
            return "Stay awake (while charging): %s" % ("on" if arg else "off")
        if op == "wifiOn" or op == "wifiOff":
            await self._shell(serial, "svc wifi %s" % ("enable" if op == "wifiOn" else "disable"), timeout=10)
            return "Wi-Fi %s" % ("on" if op == "wifiOn" else "off")
        if op == "wifi":
            return await self._wifi(serial, rec, arg)
        if op == "wake":
            await self._shell(serial, "input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard 2>/dev/null; true",
                              timeout=10)
            return "Screen on (unlocked if there is no PIN)"
        if op == "sleep":
            await self._shell(serial, "input keyevent KEYCODE_SLEEP", timeout=10)
            return "Screen off"
        if op == "openUrl":
            return await self._shell(serial, "am start -a android.intent.action.VIEW -d %s" % q(arg), timeout=15)
        if op == "screenshot":
            return await self._screenshot(serial, rec)
        if op == "scrcpy":
            return await self._scrcpy(serial, rec)
        if op in ("root", "remount"):
            rc, out = await self._adb("-s", serial, op, timeout=30)
            if rc is None:
                raise JobError("timed out", out)
            if rc != 0 or re.search(r"cannot|not allowed|failed|error", out, re.I):
                raise JobError(_last_line(out) or "exit code %d" % rc, out)
            if op == "root" and "already running as root" not in out:
                self._mark_restart(serial, "restarting", 30)  # adbd khởi động lại → máy biến mất vài giây
            return out.strip() or "ok"
        if op == "tcpip":
            return await self._tcpip(serial, rec)
        if op == "disconnect":
            if transport_of(serial) != "wifi":
                raise JobError("only for devices connected over Wi-Fi")
            rc, out = await self._adb("disconnect", serial, timeout=8)
            self.rebooting.pop(serial, None)
            if rc != 0:
                raise JobError(_last_line(out) or "disconnect failed", out)
            return out.strip() or "disconnected"
        if op == "connect":
            addr = serial if ":" in serial else "%s:%d" % (serial, TCPIP_PORT)
            rc, out = await self._adb("connect", addr, timeout=12)
            if rc is None:
                raise JobError("timed out", out)
            if rc != 0 or not re.search(r"connected to", out) or re.search(r"failed|cannot|unable", out, re.I):
                raise JobError(_last_line(out) or "connect failed", out)
            return out.strip()
        raise JobError("unknown op")

    async def _wifi(self, serial, rec, arg):
        ssid = arg["ssid"].strip()
        sec = arg.get("security") or "wpa2"
        pw = arg.get("password") or ""
        sdk = rec.get("sdk") if rec else None
        if sdk is not None and sdk < 30:
            raise JobError("needs Android 11+ (this device: Android %s)" % (rec.get("android") or sdk))
        cmd = "svc wifi enable; sleep 1; cmd wifi connect-network %s %s" % (shlex.quote(ssid), sec)
        if sec != "open":
            cmd += " " + shlex.quote(pw)
        rc, out = await self._adb("-s", serial, "shell", cmd, timeout=20)
        out = (out or "").replace(pw, "******") if pw else (out or "")
        if rc is None:
            raise JobError("timed out", out)
        if rc != 0 or re.search(r"Unknown command|Exception|Error|Invalid", out):
            raise JobError(_last_line(out) or "exit code %d" % rc, out)
        loop = asyncio.get_running_loop()
        end = loop.time() + WIFI_WAIT
        cur = None
        while loop.time() < end:
            await asyncio.sleep(2)
            rc, st = await self._adb("-s", serial, "shell", "cmd wifi status 2>/dev/null | head -12; "
                                     "ip -f inet addr show wlan0 2>/dev/null | grep inet", timeout=6)
            w = parse_wifi(st)
            cur = w and w.get("ssid")
            ip = re.search(r"inet (\d+\.\d+\.\d+\.\d+)/", st or "")
            if cur == ssid and ip:
                if rec:
                    rec["wifi"] = {"on": True, "ssid": ssid}
                    rec["ip"] = ip.group(1)
                return "Connected to %s (%s)" % (ssid, ip.group(1))
        raise JobError("not connected after %ds%s" % (WIFI_WAIT, " (now on %s)" % cur if cur else ""), out)

    async def _screenshot(self, serial, rec):
        rc, data = await self._adb("-s", serial, "exec-out", "screencap -p", timeout=20, binary=True,
                                   limit=64 * 1024 * 1024)
        if rc != 0 or not data.startswith(b"\x89PNG"):
            raise JobError("screencap failed" if rc is not None else "timed out",
                           data[:300].decode("utf-8", "replace") if not data.startswith(b"\x89PNG") else "")
        os.makedirs(self.shot_dir, exist_ok=True)
        name = "%s_%s_%s.png" % (safe_name(rec and rec.get("model")), safe_name(serial),
                                 time.strftime("%Y%m%d-%H%M%S"))
        path = os.path.join(self.shot_dir, name)
        with open(path, "wb") as f:
            f.write(data)
        return "Saved on the PC: %s" % path

    async def _scrcpy(self, serial, rec):
        exe = shutil.which("scrcpy")
        if not exe:
            raise JobError("scrcpy not found on the PC — install scrcpy and put it in PATH")
        title = (rec and rec.get("model")) or serial
        proc = await asyncio.create_subprocess_exec(
            exe, "-s", serial, "--window-title", title,
            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
        )
        try:
            rc = await asyncio.wait_for(proc.wait(), 0.5)
        except asyncio.TimeoutError:
            return "Opened scrcpy on the PC (%s)" % title
        err = (await proc.stderr.read(4096)).decode("utf-8", "replace")
        if rc != 0:
            raise JobError(_last_line(err) or "scrcpy exited (%d)" % rc, err)
        return "Opened scrcpy on the PC (%s)" % title

    async def _tcpip(self, serial, rec):
        if transport_of(serial) == "wifi":
            raise JobError("already connected over Wi-Fi")
        ip = rec.get("ip") if rec else None
        if not ip:
            rc, out = await self._adb("-s", serial, "shell", "ip -f inet addr show wlan0", timeout=6)
            m = re.search(r"inet (\d+\.\d+\.\d+\.\d+)/", out or "")
            ip = m and m.group(1)
        if not ip:
            raise JobError("device has no Wi-Fi IP — connect it to Wi-Fi first")
        rc, out = await self._adb("-s", serial, "tcpip", str(TCPIP_PORT), timeout=10)
        if rc != 0:
            raise JobError(_last_line(out) or "tcpip failed", out)
        addr = "%s:%d" % (ip, TCPIP_PORT)
        for _ in range(5):
            await asyncio.sleep(1.5)
            rc, out2 = await self._adb("connect", addr, timeout=8)
            if rc == 0 and "connected to" in out2 and not re.search(r"failed|cannot|unable", out2, re.I):
                return "Wireless adb: %s (you can unplug the cable)" % addr
        raise JobError("could not connect to %s" % addr, out2)


def _last_line(text):
    lines = [x.strip() for x in (text or "").splitlines() if x.strip()]
    return lines[-1][:200] if lines else ""
