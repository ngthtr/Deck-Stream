"""audio.py (macOS) — âm lượng / tắt tiếng / mic / thiết bị ra qua CoreAudio (ctypes thuần).

Không cần thư viện ngoài hay lệnh AppleScript: gọi thẳng AudioObjectGetPropertyData /
AudioObjectSetPropertyData của CoreAudio.framework trong tiến trình (~0.1 ms/lần).

- Âm lượng ra: ưu tiên VirtualMainVolume ('vmvc' — đúng thanh trượt của macOS), dự phòng VolumeScalar
  ('volm') kênh 0 hoặc kênh 1–2.
- Tắt tiếng mic: nếu thiết bị thu hỗ trợ thuộc tính 'mute' settable thì bật/tắt trực tiếp; nếu không
  (nhiều mic tích hợp / USB không có công tắc mute phần cứng) thì đặt âm lượng mic về 0 và nhớ lại
  mức cũ khi bật lại.
- Thiết bị ra: mọi thiết bị CoreAudio có ít nhất 1 output stream ('stm#' ở scope 'outp'), bỏ thiết bị
  ảo do chính server tạo (tap sóng âm). id = device UID ('uid ').
- Thay đổi từ phía máy (phím âm lượng, cắm tai nghe): đọc lại mỗi giây, core tự so sánh.
"""
import asyncio
import logging

from ..base import AudioBackend, Unsupported
from ._mac import IS_MACOS, cfstr_to_py, fourcc, load_lib

log = logging.getLogger("ssc.audio")

POLL_SEC = 1.0
_DEFAULT_MIC_VOL = 0.75

# AudioObject / AudioHardware selectors
_SYS_OBJ = 1
_SCOPE_GLOBAL = fourcc("glob")
_SCOPE_INPUT = fourcc("inpt")
_SCOPE_OUTPUT = fourcc("outp")

_SEL_DEVICES = fourcc("dev#")
_SEL_DEFAULT_OUT = fourcc("dOut")
_SEL_DEFAULT_SYS_OUT = fourcc("sOut")
_SEL_DEFAULT_IN = fourcc("dIn ")
_SEL_STREAMS = fourcc("stm#")
_SEL_NAME = fourcc("lnam")
_SEL_UID = fourcc("uid ")
_SEL_VIRTUAL_VOL = fourcc("vmvc")
_SEL_VOL = fourcc("volm")
_SEL_MUTE = fourcc("mute")

_TAP_UID_PREFIX = "com.ssc.audiotap."


def scalar_to_pct(v):
    return max(0, min(100, int(round(float(v) * 100))))


def unique_names(devices):
    """[(id, tên)] → [{"id", "name"}], tên trùng thêm " (2)", " (3)"…"""
    seen, out = {}, []
    for oid, name in devices:
        name = name or oid
        seen[name] = seen.get(name, 0) + 1
        out.append({"id": oid, "name": name if seen[name] == 1 else "%s (%d)" % (name, seen[name])})
    return out


class _CoreAudio:
    """Bọc mỏng các hàm CoreAudio.framework."""

    def __init__(self):
        self._api = None
        self._saved_mic_vol = {}  # dev_id → mức âm lượng trước khi mute bằng volume=0

    def _ca(self):
        if self._api is None:
            import ctypes

            ca = load_lib("CoreAudio")
            if ca is None:
                raise Unsupported()

            class Addr(ctypes.Structure):
                _fields_ = [("mSelector", ctypes.c_uint32),
                            ("mScope", ctypes.c_uint32),
                            ("mElement", ctypes.c_uint32)]

            ca.AudioObjectHasProperty.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
            ca.AudioObjectHasProperty.restype = ctypes.c_bool
            ca.AudioObjectIsPropertySettable.argtypes = [ctypes.c_uint32, ctypes.c_void_p,
                                                         ctypes.POINTER(ctypes.c_bool)]
            ca.AudioObjectIsPropertySettable.restype = ctypes.c_int32
            ca.AudioObjectGetPropertyDataSize.argtypes = [ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32,
                                                          ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
            ca.AudioObjectGetPropertyDataSize.restype = ctypes.c_int32
            ca.AudioObjectGetPropertyData.argtypes = [ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32,
                                                      ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32), ctypes.c_void_p]
            ca.AudioObjectGetPropertyData.restype = ctypes.c_int32
            ca.AudioObjectSetPropertyData.argtypes = [ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32,
                                                      ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p]
            ca.AudioObjectSetPropertyData.restype = ctypes.c_int32
            self._api = (ctypes, ca, Addr)
        return self._api

    def _is_settable(self, obj, sel, scope, elem=0):
        ctypes, ca, Addr = self._ca()
        addr = Addr(sel, scope, elem)
        flag = ctypes.c_bool(False)
        st = ca.AudioObjectIsPropertySettable(obj, ctypes.byref(addr), ctypes.byref(flag))
        return st == 0 and bool(flag.value)

    def _get_u32(self, obj, sel, scope=_SCOPE_GLOBAL, elem=0):
        ctypes, ca, Addr = self._ca()
        addr = Addr(sel, scope, elem)
        val, sz = ctypes.c_uint32(), ctypes.c_uint32(4)
        st = ca.AudioObjectGetPropertyData(obj, ctypes.byref(addr), 0, None, ctypes.byref(sz), ctypes.byref(val))
        return val.value if st == 0 else None

    def _set_u32(self, obj, sel, val, scope=_SCOPE_GLOBAL, elem=0):
        ctypes, ca, Addr = self._ca()
        addr = Addr(sel, scope, elem)
        cval = ctypes.c_uint32(int(val))
        return ca.AudioObjectSetPropertyData(obj, ctypes.byref(addr), 0, None, 4, ctypes.byref(cval)) == 0

    def _get_f32(self, obj, sel, scope=_SCOPE_GLOBAL, elem=0):
        ctypes, ca, Addr = self._ca()
        addr = Addr(sel, scope, elem)
        val, sz = ctypes.c_float(), ctypes.c_uint32(4)
        st = ca.AudioObjectGetPropertyData(obj, ctypes.byref(addr), 0, None, ctypes.byref(sz), ctypes.byref(val))
        return float(val.value) if st == 0 else None

    def _set_f32(self, obj, sel, val, scope=_SCOPE_GLOBAL, elem=0):
        ctypes, ca, Addr = self._ca()
        addr = Addr(sel, scope, elem)
        cval = ctypes.c_float(float(val))
        return ca.AudioObjectSetPropertyData(obj, ctypes.byref(addr), 0, None, 4, ctypes.byref(cval)) == 0

    def _get_str(self, obj, sel, scope=_SCOPE_GLOBAL, elem=0):
        ctypes, ca, Addr = self._ca()
        addr = Addr(sel, scope, elem)
        ptr = ctypes.c_void_p()
        sz = ctypes.c_uint32(ctypes.sizeof(ptr))
        st = ca.AudioObjectGetPropertyData(obj, ctypes.byref(addr), 0, None, ctypes.byref(sz), ctypes.byref(ptr))
        return cfstr_to_py(ptr.value) if st == 0 else None

    def _has_output_streams(self, dev):
        ctypes, ca, Addr = self._ca()
        addr = Addr(_SEL_STREAMS, _SCOPE_OUTPUT, 0)
        sz = ctypes.c_uint32(0)
        return ca.AudioObjectGetPropertyDataSize(dev, ctypes.byref(addr), 0, None, ctypes.byref(sz)) == 0 and sz.value > 0

    def _all_devices(self):
        ctypes, ca, Addr = self._ca()
        addr = Addr(_SEL_DEVICES, _SCOPE_GLOBAL, 0)
        sz = ctypes.c_uint32(0)
        if ca.AudioObjectGetPropertyDataSize(_SYS_OBJ, ctypes.byref(addr), 0, None, ctypes.byref(sz)) != 0 or not sz.value:
            return []
        arr = (ctypes.c_uint32 * (sz.value // 4))()
        if ca.AudioObjectGetPropertyData(_SYS_OBJ, ctypes.byref(addr), 0, None, ctypes.byref(sz), arr) != 0:
            return []
        return list(arr)

    def _output_devices(self):
        """→ [(dev_id, uid, name)] các thiết bị ra thật."""
        out = []
        for dev in self._all_devices():
            if not self._has_output_streams(dev):
                continue
            uid = self._get_str(dev, _SEL_UID) or str(dev)
            if uid.startswith(_TAP_UID_PREFIX):
                continue
            name = self._get_str(dev, _SEL_NAME) or uid
            out.append((dev, uid, name))
        return out

    def _read_vol(self, dev, scope):
        if scope == _SCOPE_OUTPUT:
            v = self._get_f32(dev, _SEL_VIRTUAL_VOL, scope, 0)
            if v is not None:
                return v
        for elem in (0, 1, 2):
            v = self._get_f32(dev, _SEL_VOL, scope, elem)
            if v is not None:
                return v
        return None

    def _write_vol(self, dev, scope, scalar):
        scalar = max(0.0, min(1.0, float(scalar)))
        if scope == _SCOPE_OUTPUT and self._is_settable(dev, _SEL_VIRTUAL_VOL, scope, 0):
            if self._set_f32(dev, _SEL_VIRTUAL_VOL, scalar, scope, 0):
                return True
        if self._is_settable(dev, _SEL_VOL, scope, 0):
            if self._set_f32(dev, _SEL_VOL, scalar, scope, 0):
                return True
        ok = False
        for elem in (1, 2):
            if self._is_settable(dev, _SEL_VOL, scope, elem):
                ok = self._set_f32(dev, _SEL_VOL, scalar, scope, elem) or ok
        return ok

    def _read_mute(self, dev, scope):
        for elem in (0, 1):
            m = self._get_u32(dev, _SEL_MUTE, scope, elem)
            if m is not None:
                return bool(m)
        return None

    def _write_mute(self, dev, scope, muted):
        val = 1 if muted else 0
        if self._is_settable(dev, _SEL_MUTE, scope, 0):
            if self._set_u32(dev, _SEL_MUTE, val, scope, 0):
                return True
        ok = False
        for elem in (1, 2):
            if self._is_settable(dev, _SEL_MUTE, scope, elem):
                ok = self._set_u32(dev, _SEL_MUTE, val, scope, elem) or ok
        return ok

    # ------------------------------------------------------------ thao tác
    def read(self):
        out_dev = self._get_u32(_SYS_OBJ, _SEL_DEFAULT_OUT)
        in_dev = self._get_u32(_SYS_OBJ, _SEL_DEFAULT_IN)
        vol = self._read_vol(out_dev, _SCOPE_OUTPUT) if out_dev else None
        muted = self._read_mute(out_dev, _SCOPE_OUTPUT) if out_dev else False
        out_uid = self._get_str(out_dev, _SEL_UID) if out_dev else None
        if in_dev:
            mic_m = self._read_mute(in_dev, _SCOPE_INPUT)
            mic_v = self._read_vol(in_dev, _SCOPE_INPUT)
            mic_muted = bool(mic_m) or (mic_v is not None and mic_v <= 0.001)
        else:
            mic_muted = True
        outputs = [(uid, name) for _, uid, name in self._output_devices()]
        return {
            "volume": scalar_to_pct(vol) if vol is not None else 0,
            "muted": bool(muted),
            "micMuted": mic_muted,
            "output": out_uid,
            "outputs": unique_names(outputs),
        }

    def set_volume(self, pct):
        out_dev = self._get_u32(_SYS_OBJ, _SEL_DEFAULT_OUT)
        if out_dev:
            self._write_vol(out_dev, _SCOPE_OUTPUT, pct / 100.0)

    def set_muted(self, muted):
        out_dev = self._get_u32(_SYS_OBJ, _SEL_DEFAULT_OUT)
        if out_dev:
            self._write_mute(out_dev, _SCOPE_OUTPUT, muted)

    def toggle_mute(self):
        out_dev = self._get_u32(_SYS_OBJ, _SEL_DEFAULT_OUT)
        if out_dev:
            cur = self._read_mute(out_dev, _SCOPE_OUTPUT)
            self._write_mute(out_dev, _SCOPE_OUTPUT, not bool(cur))

    def toggle_mic(self):
        in_dev = self._get_u32(_SYS_OBJ, _SEL_DEFAULT_IN)
        if not in_dev:
            return "no-mic"
        cur_m = self._read_mute(in_dev, _SCOPE_INPUT)
        if cur_m is not None and self._write_mute(in_dev, _SCOPE_INPUT, not cur_m):
            return None
        # Thiết bị không có mute phần cứng → bật/tắt bằng mức âm lượng đầu vào
        cur_v = self._read_vol(in_dev, _SCOPE_INPUT)
        if cur_v is None:
            return "no-mic"
        if cur_v > 0.001:
            self._saved_mic_vol[in_dev] = cur_v
            self._write_vol(in_dev, _SCOPE_INPUT, 0.0)
        else:
            restore = self._saved_mic_vol.get(in_dev, _DEFAULT_MIC_VOL)
            self._write_vol(in_dev, _SCOPE_INPUT, restore if restore > 0.05 else _DEFAULT_MIC_VOL)
        return None

    def set_output(self, oid):
        match = next((dev for dev, uid, _ in self._output_devices() if uid == oid), None)
        if match is None:
            return "unknown-output"
        if not self._set_u32(_SYS_OBJ, _SEL_DEFAULT_OUT, match):
            raise RuntimeError("không đổi được thiết bị âm thanh mặc định")
        # Đồng bộ luôn thiết bị âm thanh hệ thống (chuông thông báo…) nếu được
        self._set_u32(_SYS_OBJ, _SEL_DEFAULT_SYS_OUT, match)
        return None


class MacAudio(AudioBackend):
    def __init__(self):
        self._ca = _CoreAudio()

    def _check(self):
        if not IS_MACOS:
            raise Unsupported()

    async def read(self):
        self._check()
        return self._ca.read()

    async def set_volume(self, pct):
        self._check()
        self._ca.set_volume(pct)

    async def set_muted(self, muted):
        self._check()
        self._ca.set_muted(muted)

    async def toggle_mute(self):
        self._check()
        self._ca.toggle_mute()

    async def toggle_mic(self):
        self._check()
        return self._ca.toggle_mic()

    async def set_output(self, oid):
        if not isinstance(oid, str):
            return "unknown-output"
        self._check()
        return self._ca.set_output(oid)

    async def watch_changes(self, notify):
        if not IS_MACOS:
            await asyncio.Event().wait()
        while True:
            await asyncio.sleep(POLL_SEC)
            notify()
