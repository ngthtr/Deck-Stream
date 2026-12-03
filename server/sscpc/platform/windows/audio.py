"""audio.py (Windows) — âm lượng / tắt tiếng / mic / thiết bị ra qua Core Audio (WASAPI).

Thư viện: `pip install comtypes pycaw` (pycaw chỉ dùng phần khai báo interface COM: IMMDeviceEnumerator,
IAudioEndpointVolume). Đổi thiết bị ra mặc định dùng IPolicyConfig — interface không công bố nhưng
ổn định từ Windows 7 tới 11 (cách mọi công cụ đổi loa / tai nghe đều dùng), khai báo ngay dưới đây.

- Mọi lời gọi COM chạy trong MỘT luồng riêng (_win.ComThread).
- Thiết bị ra = mỗi endpoint render đang hoạt động (Speakers, Headphones, HDMI, tai nghe Bluetooth…);
  id = endpoint id của Windows ("{0.0.0.00000000}.{guid}").
- Thay đổi từ phía PC (phím âm lượng, cắm tai nghe): đọc lại mỗi giây (rẻ — gọi COM trong tiến trình);
  core chỉ gửi khi trạng thái thật sự đổi.
"""
import asyncio
import logging

from ..base import AudioBackend
from ._win import IS_WINDOWS, ComThread, has_modules, require

log = logging.getLogger("ssc.audio")

PIP = "comtypes pycaw"
MODULES = ("comtypes", "pycaw")

# EDataFlow / ERole / DEVICE_STATE (mmdeviceapi.h)
E_RENDER, E_CAPTURE = 0, 1
ROLES = (0, 1, 2)  # eConsole, eMultimedia, eCommunications
DEVICE_STATE_ACTIVE = 1
POLL_SEC = 1.0

CLSID_POLICY_CONFIG = "{870af99c-171d-4f9e-af0d-e63df40c2bc9}"
IID_POLICY_CONFIG = "{f8679f50-850a-41cf-9c72-430f290290c8}"


def unique_names(devices):
    """[(id, tên)] → [{"id", "name"}], tên trùng thêm " (2)", " (3)"…"""
    seen, out = {}, []
    for oid, name in devices:
        name = name or oid
        seen[name] = seen.get(name, 0) + 1
        out.append({"id": oid, "name": name if seen[name] == 1 else "%s (%d)" % (name, seen[name])})
    return out


def scalar_to_pct(v):
    return max(0, min(100, int(round(float(v) * 100))))


# ------------------------------------------------------------------ COM (chỉ chạy trong luồng COM)
_policy_iface = None


def _policy_config_iface():
    """Khai báo IPolicyConfig (chỉ dùng SetDefaultEndpoint; 10 hàm đầu chỉ giữ chỗ trong vtable)."""
    global _policy_iface
    if _policy_iface is None:
        from ctypes import c_int
        from ctypes.wintypes import LPCWSTR

        from comtypes import COMMETHOD, GUID, HRESULT, STDMETHOD, IUnknown

        placeholders = ("GetMixFormat", "GetDeviceFormat", "ResetDeviceFormat", "SetDeviceFormat",
                        "GetProcessingPeriod", "SetProcessingPeriod", "GetShareMode", "SetShareMode",
                        "GetPropertyValue", "SetPropertyValue")

        class IPolicyConfig(IUnknown):
            _iid_ = GUID(IID_POLICY_CONFIG)
            _methods_ = [STDMETHOD(HRESULT, n, []) for n in placeholders] + [
                COMMETHOD([], HRESULT, "SetDefaultEndpoint",
                          (["in"], LPCWSTR, "deviceId"), (["in"], c_int, "role")),
                COMMETHOD([], HRESULT, "SetEndpointVisibility",
                          (["in"], LPCWSTR, "deviceId"), (["in"], c_int, "visible")),
            ]

        _policy_iface = IPolicyConfig
    return _policy_iface


class _Com:
    """Phần đụng tới COM — mọi phương thức chỉ được gọi trong luồng COM."""

    def __init__(self):
        self._enum = None

    def enumerator(self):
        if self._enum is None:
            import comtypes
            from pycaw.constants import CLSID_MMDeviceEnumerator
            from pycaw.pycaw import IMMDeviceEnumerator

            self._enum = comtypes.CoCreateInstance(CLSID_MMDeviceEnumerator, IMMDeviceEnumerator,
                                                   comtypes.CLSCTX_INPROC_SERVER)
        return self._enum

    def default(self, flow):
        """IMMDevice mặc định của luồng render / capture; None nếu máy không có."""
        import comtypes

        try:
            return self.enumerator().GetDefaultAudioEndpoint(flow, 0)
        except comtypes.COMError:  # E_NOTFOUND: không có thiết bị
            return None

    @staticmethod
    def volume(dev):
        import comtypes
        from pycaw.pycaw import IAudioEndpointVolume

        # QueryInterface thay cho ctypes.cast: cast tạo vòng tham chiếu → con trỏ COM bị GC của luồng KHÁC
        # Release() → access violation (crash cả server, thấy rõ khi luồng sóng âm import thư viện).
        iface = dev.Activate(IAudioEndpointVolume._iid_, comtypes.CLSCTX_ALL, None)
        return iface.QueryInterface(IAudioEndpointVolume)

    @staticmethod
    def friendly_name(dev):
        try:
            from pycaw.pycaw import AudioUtilities

            return AudioUtilities.CreateDevice(dev).FriendlyName
        except Exception:
            return None

    def outputs(self):
        coll = self.enumerator().EnumAudioEndpoints(E_RENDER, DEVICE_STATE_ACTIVE)
        devs = []
        for i in range(coll.GetCount()):
            d = coll.Item(i)
            devs.append((d.GetId(), self.friendly_name(d)))
        return devs

    # ------------------------------------------------------------ thao tác
    def read(self):
        spk = self.default(E_RENDER)
        mic = self.default(E_CAPTURE)
        vol = self.volume(spk) if spk else None
        return {
            "volume": scalar_to_pct(vol.GetMasterVolumeLevelScalar()) if vol else 0,
            "muted": bool(vol.GetMute()) if vol else False,
            "micMuted": bool(self.volume(mic).GetMute()) if mic else True,
            "output": spk.GetId() if spk else None,
            "outputs": unique_names(self.outputs()),
        }

    def set_volume(self, pct):
        spk = self.default(E_RENDER)
        if spk:
            self.volume(spk).SetMasterVolumeLevelScalar(pct / 100.0, None)

    def set_muted(self, muted):
        spk = self.default(E_RENDER)
        if spk:
            self.volume(spk).SetMute(bool(muted), None)

    def toggle_mute(self):
        spk = self.default(E_RENDER)
        if spk:
            v = self.volume(spk)
            v.SetMute(not v.GetMute(), None)

    def toggle_mic(self):
        mic = self.default(E_CAPTURE)
        if not mic:
            return "no-mic"
        v = self.volume(mic)
        v.SetMute(not v.GetMute(), None)
        return None

    def set_output(self, oid):
        if oid not in [d[0] for d in self.outputs()]:
            return "unknown-output"
        import comtypes

        policy = comtypes.CoCreateInstance(comtypes.GUID(CLSID_POLICY_CONFIG), _policy_config_iface(),
                                           comtypes.CLSCTX_ALL)
        for role in ROLES:
            policy.SetDefaultEndpoint(oid, role)
        return None


class WinAudio(AudioBackend):
    def __init__(self):
        self._com = None
        self._thread = None

    async def _call(self, name, *args):
        require("Âm thanh (Core Audio)", MODULES, PIP)
        if self._thread is None:
            self._thread = ComThread("coreaudio")
            self._com = _Com()
        return await self._thread.call(getattr(self._com, name), *args)

    async def read(self):
        return await self._call("read")

    async def set_volume(self, pct):
        await self._call("set_volume", pct)

    async def set_muted(self, muted):
        await self._call("set_muted", muted)

    async def toggle_mute(self):
        await self._call("toggle_mute")

    async def toggle_mic(self):
        return await self._call("toggle_mic")

    async def set_output(self, oid):
        if not isinstance(oid, str):
            return "unknown-output"
        return await self._call("set_output", oid)

    async def watch_changes(self, notify):
        """Không đăng ký callback COM (IMMNotificationClient) cho gọn: đọc lại mỗi giây, core so sánh."""
        if not (IS_WINDOWS and has_modules(*MODULES)):
            await asyncio.Event().wait()  # không có backend → không cần đọc lại
        while True:
            await asyncio.sleep(POLL_SEC)
            notify()
