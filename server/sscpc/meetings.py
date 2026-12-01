"""meetings.py — lịch họp Microsoft 365 (Outlook / Teams) qua Microsoft Graph.

Đăng nhập kiểu "device code" (không cần trình duyệt trên server, không cần redirect URI):
  1. server xin một mã (vd. ABCD-1234) → hiện trên điện thoại + log;
  2. người dùng mở https://microsoft.com/devicelogin trên PC, nhập mã, đăng nhập tài khoản công ty;
  3. server nhận refresh token, lưu ở ~/.config/ssc/ms-token.json (chmod 600), tự làm mới về sau.

Quyền: Calendars.Read (chỉ đọc lịch) + offline_access (để không phải đăng nhập lại).
Đọc lịch từ đầu hôm nay tới DAYS ngày sau, mỗi `interval` giây (mặc định 30 phút) hoặc khi điện
thoại bấm làm mới. KHÔNG gửi link tham gia họp — điện thoại chỉ hiển thị và nhắc giờ.

Message gửi điện thoại:
  {"type":"meetings","status":"ok|signin|loading|error|disabled",
   "signIn":{"code":"ABCD-1234","url":"https://microsoft.com/devicelogin","expiresAt":<epoch>}|null,
   "error":null|"...","updatedAt":<epoch>|null,"nextSyncAt":<epoch>|null,
   "items":[{"id","subject","start","end","allDay","organizer","location","online","showAs",
             "response","cancelled"}]}      start/end: epoch giây (UTC)
HTTP chạy trong luồng riêng (urllib, thư viện chuẩn) — không chặn vòng sự kiện.
"""
import asyncio
import datetime as dt
import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request

log = logging.getLogger("ssc.meetings")

SCOPE = "offline_access Calendars.Read"
GRAPH = "https://graph.microsoft.com/v1.0"
DAYS = 7
RETRY_SEC = 5 * 60  # lỗi mạng / Graph → thử lại sau 5 phút
TIMEOUT = 15
TOKEN_FILE = os.path.join(os.path.expanduser("~"), ".config", "ssc", "ms-token.json")


class AuthError(Exception):
    """Refresh token hết hạn / bị thu hồi → phải đăng nhập lại."""


def _http(url, data=None, headers=None):
    """→ (status, json). Lỗi HTTP vẫn trả JSON của Microsoft (vd. authorization_pending)."""
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode("utf-8") or "{}")
        except ValueError:
            return e.code, {}


def _clean(msg):
    """Thông báo lỗi của Microsoft: bỏ dòng thừa và phần Trace ID / Correlation ID / Timestamp."""
    msg = str(msg or "").split("\r\n")[0].split("\n")[0]
    return msg.split(" Trace ID:")[0].strip()[:200]


def _epoch(graph_dt):
    """{"dateTime":"2026-12-01T07:00:00.0000000","timeZone":"UTC"} → epoch giây"""
    s = (graph_dt or {}).get("dateTime") or ""
    t = dt.datetime.strptime(s[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=dt.timezone.utc)
    return int(t.timestamp())


class MeetingsProvider:
    def __init__(self, hub, client_id=None, tenant="organizations", interval=1800):
        self.hub = hub
        self.client_id = client_id
        self.tenant = tenant or "organizations"
        self.interval = max(60, int(interval))
        self._tok = self._load_token()
        self._wake = asyncio.Event()
        self._want_signin = False
        self.state = self._msg("disabled" if not client_id else "loading")

    # ------------------------------------------------------------ message
    def _msg(self, status, **kw):
        base = {"type": "meetings", "status": status, "signIn": None, "error": None,
                "updatedAt": None, "nextSyncAt": None, "items": []}
        prev = getattr(self, "state", None)
        if prev and status != "disabled":  # giữ danh sách cũ khi đang đăng nhập lại / lỗi mạng
            base.update(items=prev["items"], updatedAt=prev["updatedAt"])
        base.update(kw)
        return base

    async def _publish(self, status, **kw):
        self.state = self._msg(status, **kw)
        await self.hub.broadcast(self.state)

    # ------------------------------------------------------------ lệnh từ điện thoại
    def request_refresh(self):
        if not self.client_id:
            return "not-configured"
        self._wake.set()
        return None

    def request_sign_in(self):
        if not self.client_id:
            return "not-configured"
        self._want_signin = True
        self._wake.set()
        return None

    # ------------------------------------------------------------ token
    def _load_token(self):
        try:
            with open(TOKEN_FILE) as f:
                t = json.load(f)
            return t if t.get("refresh_token") else None
        except (OSError, ValueError):
            return None

    def _save_token(self, t):
        os.makedirs(os.path.dirname(TOKEN_FILE), mode=0o700, exist_ok=True)
        tmp = TOKEN_FILE + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(t, f)
        os.replace(tmp, TOKEN_FILE)

    def _clear_token(self):
        self._tok = None
        try:
            os.remove(TOKEN_FILE)
        except OSError:
            pass

    def _store_token_response(self, d):
        self._tok = {
            "access_token": d["access_token"],
            "refresh_token": d.get("refresh_token") or (self._tok or {}).get("refresh_token"),
            "expires_at": time.time() + int(d.get("expires_in", 3600)) - 120,
        }
        self._save_token(self._tok)

    def _token_url(self):
        return "https://login.microsoftonline.com/%s/oauth2/v2.0/token" % self.tenant

    def _access_token(self):
        """Chạy trong luồng phụ. Làm mới bằng refresh token khi access token sắp hết hạn."""
        t = self._tok
        if not t:
            raise AuthError("no token")
        if t.get("access_token") and t.get("expires_at", 0) > time.time():
            return t["access_token"]
        code, d = _http(self._token_url(), {
            "client_id": self.client_id, "grant_type": "refresh_token",
            "refresh_token": t["refresh_token"], "scope": SCOPE,
        })
        if code == 200 and d.get("access_token"):
            self._store_token_response(d)
            return self._tok["access_token"]
        if d.get("error") in ("invalid_grant", "interaction_required", "invalid_client", "unauthorized_client"):
            raise AuthError(_clean(d.get("error_description", d.get("error"))))
        raise RuntimeError("token refresh failed: HTTP %s %s" % (code, d.get("error", "")))

    # ------------------------------------------------------------ đăng nhập (device code)
    async def _device_flow(self):
        """Hiện mã cho người dùng nhập; True nếu đăng nhập xong, False nếu mã hết hạn / bị từ chối."""
        loop = asyncio.get_running_loop()
        url = "https://login.microsoftonline.com/%s/oauth2/v2.0/devicecode" % self.tenant
        code, d = await loop.run_in_executor(None, _http, url, {"client_id": self.client_id, "scope": SCOPE})
        if code != 200 or not d.get("device_code"):
            raise RuntimeError(_clean(d.get("error_description", "devicecode HTTP %s" % code)))
        expires_at = int(time.time() + int(d.get("expires_in", 900)))
        interval = int(d.get("interval", 5))
        log.info("Meetings: open %s and enter code %s", d.get("verification_uri"), d.get("user_code"))
        await self._publish("signin", signIn={"code": d["user_code"], "url": d.get("verification_uri"),
                                              "expiresAt": expires_at})
        while time.time() < expires_at:
            await asyncio.sleep(interval)
            code, t = await loop.run_in_executor(None, _http, self._token_url(), {
                "client_id": self.client_id, "device_code": d["device_code"],
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
            })
            if code == 200 and t.get("access_token"):
                self._store_token_response(t)
                log.info("Meetings: signed in")
                return True
            err = t.get("error")
            if err == "authorization_pending":
                continue
            if err == "slow_down":
                interval += 5
                continue
            log.warning("Meetings: sign-in stopped: %s", err)
            break
        await self._publish("signin", signIn=None)  # mã hết hạn → điện thoại hiện nút lấy mã mới
        return False

    # ------------------------------------------------------------ đọc lịch
    def _fetch(self):
        """Chạy trong luồng phụ → danh sách cuộc họp từ đầu hôm nay tới DAYS ngày sau."""
        now = dt.datetime.now().astimezone()
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        end = start + dt.timedelta(days=DAYS)
        q = urllib.parse.urlencode({
            "startDateTime": start.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "endDateTime": end.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "$select": "id,subject,start,end,isAllDay,isCancelled,organizer,location,isOnlineMeeting,"
                       "showAs,responseStatus",
            "$orderby": "start/dateTime",
            "$top": "100",
        })
        url = GRAPH + "/me/calendarView?" + q
        items = []
        retried = False
        while url:
            headers = {"Authorization": "Bearer " + self._access_token(),
                       "Prefer": 'outlook.timezone="UTC"', "Accept": "application/json"}
            code, d = _http(url, headers=headers)
            if code == 401 and not retried:  # access token bị thu hồi sớm → làm mới một lần
                retried = True
                self._tok["expires_at"] = 0
                continue
            if code != 200:
                err = (d.get("error") or {}).get("message") or "HTTP %s" % code
                raise RuntimeError("Graph: " + err)
            for e in d.get("value", []):
                try:
                    items.append({
                        "id": e["id"][-24:],
                        "subject": e.get("subject") or "(No title)",
                        "start": _epoch(e.get("start")),
                        "end": _epoch(e.get("end")),
                        "allDay": bool(e.get("isAllDay")),
                        "organizer": ((e.get("organizer") or {}).get("emailAddress") or {}).get("name") or "",
                        "location": (e.get("location") or {}).get("displayName") or "",
                        "online": bool(e.get("isOnlineMeeting")),
                        "showAs": e.get("showAs") or "",
                        "response": (e.get("responseStatus") or {}).get("response") or "",
                        "cancelled": bool(e.get("isCancelled")),
                    })
                except (KeyError, ValueError):
                    continue
            url = d.get("@odata.nextLink")
        items.sort(key=lambda x: (x["start"], x["end"]))
        return items

    # ------------------------------------------------------------ vòng chính
    async def watch(self):
        if not self.client_id:
            log.info("Meetings: off (run the server with --ms-client-id to enable)")
            return
        loop = asyncio.get_running_loop()
        while True:
            if not self._tok:
                if self._want_signin or self.state["status"] in ("loading", "disabled"):
                    self._want_signin = False
                    try:
                        ok = await self._device_flow()
                    except Exception as e:
                        log.warning("Meetings: sign-in error: %s", e)
                        await self._publish("error", error=str(e))
                        ok = False
                    if not ok:
                        await self._sleep(None)  # đợi điện thoại bấm "lấy mã mới"
                        continue
                else:
                    await self._sleep(None)
                    continue
            delay = self.interval
            try:
                items = await loop.run_in_executor(None, self._fetch)
                now = int(time.time())
                await self._publish("ok", items=items, updatedAt=now, nextSyncAt=now + delay)
                log.info("Meetings: %d events synced", len(items))
            except AuthError as e:
                log.warning("Meetings: need to sign in again (%s)", e)
                self._clear_token()
                self._want_signin = True
                continue
            except Exception as e:
                delay = RETRY_SEC
                log.warning("Meetings: sync error: %s — retry in %ds", e, delay)
                await self._publish("error", error=str(e)[:160], nextSyncAt=int(time.time()) + delay)
            await self._sleep(delay)

    async def _sleep(self, sec):
        """Ngủ tới hết sec (None = mãi mãi) hoặc tới khi điện thoại bấm làm mới / đăng nhập."""
        self._wake.clear()
        try:
            await asyncio.wait_for(self._wake.wait(), sec)
        except asyncio.TimeoutError:
            pass
