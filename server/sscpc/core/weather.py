"""weather.py — thời tiết nơi đặt PC, lấy từ Open-Meteo (miễn phí, không cần API key).

Vị trí do người dùng chỉ định khi chạy server (không tự dò theo IP):
    --weather "Ha Noi"              tên thành phố → toạ độ qua Open-Meteo Geocoding (tra 1 lần)
    --weather-latlon 21.03,105.85   toạ độ trực tiếp (tên hiện trên điện thoại: --weather nếu có)
Không có hai tuỳ chọn này → không lấy thời tiết, điện thoại ẩn dòng thời tiết.

Cập nhật mỗi 15 phút (lỗi mạng → thử lại sau 2 phút), gửi message:
    {"type":"weather","place":"Hanoi","tempC":24,"code":3,"desc":"Overcast","icon":"cloud",
     "isDay":true,"hiC":27,"loC":19,"humidity":81,"updatedAt":1764561600}
Gọi HTTP bằng urllib trong luồng riêng, không chặn vòng sự kiện.
"""
import asyncio
import json
import logging
import time
import urllib.parse
import urllib.request

log = logging.getLogger("ssc.weather")

PERIOD = 15 * 60
RETRY = 2 * 60
TIMEOUT = 10
UA = "ssc-sub-screen/1.0"

# Mã thời tiết WMO → (mô tả, icon ban ngày, icon ban đêm)
_WMO = [
    ((0,), "Clear", "sun", "moon"),
    ((1,), "Mostly clear", "cloud-sun", "cloud-moon"),
    ((2,), "Partly cloudy", "cloud-sun", "cloud-moon"),
    ((3,), "Overcast", "cloud", "cloud"),
    ((45, 48), "Fog", "fog", "fog"),
    ((51, 53, 55, 56, 57), "Drizzle", "drizzle", "drizzle"),
    ((61, 63, 66, 80, 81), "Rain", "rain", "rain"),
    ((65, 67, 82), "Heavy rain", "rain", "rain"),
    ((71, 73, 75, 77, 85, 86), "Snow", "snow", "snow"),
    ((95, 96, 99), "Thunderstorm", "storm", "storm"),
]


def describe(code, is_day):
    for codes, desc, day_icon, night_icon in _WMO:
        if code in codes:
            return desc, day_icon if is_day else night_icon
    return "—", "cloud"


def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return json.loads(r.read().decode("utf-8"))


def _rnd(v):
    return None if v is None else int(round(v))


class WeatherProvider:
    def __init__(self, hub, city=None, latlon=None):
        self.hub = hub
        self.city = city
        self.latlon = latlon  # (lat, lon) hoặc None
        self.place = city or ""
        self.state = None  # message "weather" gần nhất

    @property
    def enabled(self):
        return bool(self.city or self.latlon)

    async def watch(self):
        if not self.enabled:
            log.info("Thời tiết: tắt (chạy server với --weather \"<thành phố>\" để bật)")
            return
        loop = asyncio.get_running_loop()
        while True:
            delay = PERIOD
            try:
                if not self.latlon:
                    self.latlon, self.place = await loop.run_in_executor(None, self._geocode)
                    log.info("Thời tiết: %s (%.3f, %.3f)", self.place, *self.latlon)
                msg = await loop.run_in_executor(None, self._fetch)
                self.state = msg
                await self.hub.broadcast(msg)
                log.debug("Thời tiết: %s°C %s", msg["tempC"], msg["desc"])
            except LookupError as e:
                log.error("Thời tiết: %s — dừng lấy thời tiết", e)
                return
            except Exception as e:  # mạng lỗi, API lỗi… → thử lại sau
                log.warning("Thời tiết: lỗi %s — thử lại sau %d giây", e, RETRY)
                delay = RETRY
            await asyncio.sleep(delay)

    def _geocode(self):
        q = urllib.parse.urlencode({"name": self.city, "count": 1, "language": "en", "format": "json"})
        data = _get_json("https://geocoding-api.open-meteo.com/v1/search?" + q)
        res = (data or {}).get("results") or []
        if not res:
            raise LookupError("không tìm thấy thành phố %r" % self.city)
        r = res[0]
        return (float(r["latitude"]), float(r["longitude"])), r.get("name") or self.city

    def _fetch(self):
        lat, lon = self.latlon
        q = urllib.parse.urlencode({
            "latitude": "%.4f" % lat,
            "longitude": "%.4f" % lon,
            "current": "temperature_2m,weather_code,is_day,relative_humidity_2m",
            "daily": "temperature_2m_max,temperature_2m_min",
            "timezone": "auto",
            "forecast_days": 1,
        })
        data = _get_json("https://api.open-meteo.com/v1/forecast?" + q)
        cur = data["current"]
        daily = data.get("daily") or {}
        code = int(cur.get("weather_code", -1))
        is_day = bool(cur.get("is_day", 1))
        desc, icon = describe(code, is_day)
        hi = (daily.get("temperature_2m_max") or [None])[0]
        lo = (daily.get("temperature_2m_min") or [None])[0]
        return {
            "type": "weather",
            "place": self.place,
            "tempC": _rnd(cur.get("temperature_2m")),
            "code": code,
            "desc": desc,
            "icon": icon,
            "isDay": is_day,
            "hiC": _rnd(hi),
            "loC": _rnd(lo),
            "humidity": _rnd(cur.get("relative_humidity_2m")),
            "updatedAt": int(time.time()),
        }
