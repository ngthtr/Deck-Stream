"""capture.py (macOS) — thu âm thanh ĐANG PHÁT RA của hệ thống cho sóng âm (viz.py) bằng CoreAudio
Process Tap (có sẵn từ macOS 14.2+), không cần cài BlackHole hay thư viện ngoài.

Cách làm: tạo CATapDescription (global stereo tap, không tắt tiếng) → AudioHardwareCreateProcessTap
→ AudioHardwareCreateAggregateDevice (private, ẩn khỏi danh sách thiết bị ra) →
AudioDeviceCreateIOProcID. Callback nhận float32 stereo ở tần số gốc của máy (thường 48 kHz), trộn
thành mono, lấy mẫu lại về `rate` (22050 Hz) dạng PCM s16le rồi đẩy vào vòng asyncio.

Âm thanh không bao giờ rời khỏi máy; khi im lặng hoặc không có gì phát, readexactly() tự trả khung 0
sau SILENCE_SEC để core vẫn gửi nhịp sống và phát hiện đổi thiết bị.
"""
import array
import asyncio
import logging
import uuid

from ..base import AudioCaptureBackend, CaptureStream, Unsupported
from ._mac import IS_MACOS, cf_lib, fourcc, load_lib, py_to_cfstr, warn_once

log = logging.getLogger("ssc.viz")

SILENCE_SEC = 0.25
MAX_BUFFER_SEC = 1.0
_SEL_NOMINAL_RATE = fourcc("nsrt")
_SCOPE_GLOBAL = fourcc("glob")


def float_stereo_to_s16le(raw_bytes, channels, src_rate, dst_rate):
    """Buffer float32 xen kẽ `channels` kênh ở `src_rate` Hz → PCM s16le mono ở `dst_rate` Hz."""
    if not raw_bytes or channels <= 0 or src_rate <= 0 or dst_rate <= 0:
        return b""
    try:
        import numpy as np

        data = np.frombuffer(raw_bytes, dtype=np.float32)
        frames = len(data) // channels
        if frames <= 0:
            return b""
        if channels > 1:
            mono = data[:frames * channels].reshape(frames, channels).mean(axis=1)
        else:
            mono = data[:frames]
        if abs(src_rate - dst_rate) > 1.0 and frames > 1:
            out_n = max(1, int(round(frames * dst_rate / src_rate)))
            idx = np.linspace(0, frames - 1, out_n, dtype=np.float32)
            mono = np.interp(idx, np.arange(frames, dtype=np.float32), mono)
        return (np.clip(mono, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()
    except ImportError:
        vals = array.array("f")
        vals.frombytes(raw_bytes)
        frames = len(vals) // channels
        if frames <= 0:
            return b""
        if channels == 2:
            mono = [(vals[i] + vals[i + 1]) * 0.5 for i in range(0, frames * 2, 2)]
        elif channels > 1:
            inv = 1.0 / channels
            mono = [sum(vals[i:i + channels]) * inv for i in range(0, frames * channels, channels)]
        else:
            mono = list(vals[:frames])
        if abs(src_rate - dst_rate) > 1.0 and frames > 1:
            out_n = max(1, int(round(frames * dst_rate / src_rate)))
            step = (frames - 1) / max(1, out_n - 1)
            resampled = []
            for k in range(out_n):
                pos = k * step
                i0 = int(pos)
                i1 = min(i0 + 1, frames - 1)
                frac = pos - i0
                resampled.append(mono[i0] * (1.0 - frac) + mono[i1] * frac)
            mono = resampled
        out = array.array("h", (int(max(-1.0, min(1.0, v)) * 32767) for v in mono))
        return out.tobytes()


def _supports_process_tap():
    if not IS_MACOS:
        return False
    ca = load_lib("CoreAudio")
    objc = load_lib("objc")
    if ca is None or objc is None or not hasattr(ca, "AudioHardwareCreateProcessTap"):
        return False
    import ctypes

    objc.objc_getClass.argtypes = [ctypes.c_char_p]
    objc.objc_getClass.restype = ctypes.c_void_p
    return bool(objc.objc_getClass(b"CATapDescription"))


class _ProcessTapStream(CaptureStream):
    def __init__(self, loop, rate):
        self.loop = loop
        self.rate = rate
        self._buf = bytearray()
        self._data = asyncio.Event()
        self._done = False
        self._tap_id = 0
        self._agg_id = 0
        self._proc_id = None
        self._cb = None
        self._ca = None
        self._src_rate = 48000.0
        self._start()

    def _start(self):
        import ctypes

        objc = load_lib("objc")
        ca = load_lib("CoreAudio")
        cf = cf_lib()
        if objc is None or ca is None or cf is None:
            raise Unsupported()
        self._ca = ca

        objc.objc_getClass.argtypes = [ctypes.c_char_p]
        objc.objc_getClass.restype = ctypes.c_void_p
        objc.sel_registerName.argtypes = [ctypes.c_char_p]
        objc.sel_registerName.restype = ctypes.c_void_p

        msg_id = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)(("objc_msgSend", objc))
        msg_id_id = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                                     ctypes.c_void_p)(("objc_msgSend", objc))
        msg_id_id_id = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                                        ctypes.c_void_p, ctypes.c_void_p)(("objc_msgSend", objc))
        msg_void_bool = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p,
                                         ctypes.c_bool)(("objc_msgSend", objc))
        msg_num_bool = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                                        ctypes.c_bool)(("objc_msgSend", objc))

        ns_array = objc.objc_getClass(b"NSArray")
        ns_dict = objc.objc_getClass(b"NSMutableDictionary")
        ns_num = objc.objc_getClass(b"NSNumber")
        empty_arr = msg_id(ns_array, objc.sel_registerName(b"array"))

        tap_desc = msg_id(objc.objc_getClass(b"CATapDescription"), objc.sel_registerName(b"alloc"))
        tap_desc = msg_id_id(tap_desc, objc.sel_registerName(b"initStereoGlobalTapButExcludeProcesses:"), empty_arr)
        msg_void_bool(tap_desc, objc.sel_registerName(b"setPrivate:"), True)
        msg_void_bool(tap_desc, objc.sel_registerName(b"setMuteBehavior:"), False)
        tap_uuid_cf = msg_id(msg_id(tap_desc, objc.sel_registerName(b"UUID")), objc.sel_registerName(b"UUIDString"))

        ca.AudioHardwareCreateProcessTap.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
        ca.AudioHardwareCreateProcessTap.restype = ctypes.c_int32
        ca.AudioHardwareDestroyProcessTap.argtypes = [ctypes.c_uint32]
        ca.AudioHardwareCreateAggregateDevice.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
        ca.AudioHardwareCreateAggregateDevice.restype = ctypes.c_int32
        ca.AudioHardwareDestroyAggregateDevice.argtypes = [ctypes.c_uint32]

        tap_id = ctypes.c_uint32(0)
        st = ca.AudioHardwareCreateProcessTap(tap_desc, ctypes.byref(tap_id))
        if st != 0 or not tap_id.value:
            raise RuntimeError("AudioHardwareCreateProcessTap lỗi (%d)" % st)
        self._tap_id = tap_id.value

        set_obj = objc.sel_registerName(b"setObject:forKey:")
        num_yes = msg_num_bool(ns_num, objc.sel_registerName(b"numberWithBool:"), True)
        num_no = msg_num_bool(ns_num, objc.sel_registerName(b"numberWithBool:"), False)
        k_uid, k_drift = py_to_cfstr("uid"), py_to_cfstr("drift")
        k_name, k_priv, k_stack, k_taps = (py_to_cfstr("name"), py_to_cfstr("private"),
                                           py_to_cfstr("stacked"), py_to_cfstr("taps"))
        v_name = py_to_cfstr("SSC Audio Tap")
        v_uid = py_to_cfstr("com.ssc.audiotap." + uuid.uuid4().hex[:8])
        try:
            tap_entry = msg_id(ns_dict, objc.sel_registerName(b"dictionary"))
            msg_id_id_id(tap_entry, set_obj, tap_uuid_cf, k_uid)
            msg_id_id_id(tap_entry, set_obj, num_yes, k_drift)
            tap_list = msg_id_id(ns_array, objc.sel_registerName(b"arrayWithObject:"), tap_entry)

            agg_dict = msg_id(ns_dict, objc.sel_registerName(b"dictionary"))
            msg_id_id_id(agg_dict, set_obj, v_name, k_name)
            msg_id_id_id(agg_dict, set_obj, v_uid, k_uid)
            msg_id_id_id(agg_dict, set_obj, num_yes, k_priv)
            msg_id_id_id(agg_dict, set_obj, num_no, k_stack)
            msg_id_id_id(agg_dict, set_obj, tap_list, k_taps)

            agg_id = ctypes.c_uint32(0)
            st = ca.AudioHardwareCreateAggregateDevice(agg_dict, ctypes.byref(agg_id))
            if st != 0 or not agg_id.value:
                self._cleanup()
                raise RuntimeError("AudioHardwareCreateAggregateDevice lỗi (%d)" % st)
            self._agg_id = agg_id.value
        finally:
            for ref in (k_uid, k_drift, k_name, k_priv, k_stack, k_taps, v_name, v_uid):
                if ref:
                    cf.CFRelease(ref)

        # Đọc tần số lấy mẫu thực tế của aggregate device
        class Addr(ctypes.Structure):
            _fields_ = [("mSelector", ctypes.c_uint32), ("mScope", ctypes.c_uint32), ("mElement", ctypes.c_uint32)]

        ca.AudioObjectGetPropertyData.argtypes = [ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32,
                                                  ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32), ctypes.c_void_p]
        ca.AudioObjectGetPropertyData.restype = ctypes.c_int32
        sr = ctypes.c_double(0.0)
        sz = ctypes.c_uint32(ctypes.sizeof(sr))
        addr = Addr(_SEL_NOMINAL_RATE, _SCOPE_GLOBAL, 0)
        if ca.AudioObjectGetPropertyData(self._agg_id, ctypes.byref(addr), 0, None, ctypes.byref(sz), ctypes.byref(sr)) == 0 and sr.value > 0:
            self._src_rate = float(sr.value)

        class AudioBuffer(ctypes.Structure):
            _fields_ = [("mNumberChannels", ctypes.c_uint32), ("mDataByteSize", ctypes.c_uint32),
                        ("mData", ctypes.c_void_p)]

        class AudioBufferList(ctypes.Structure):
            _fields_ = [("mNumberBuffers", ctypes.c_uint32), ("mBuffers", AudioBuffer * 1)]

        ioproc_t = ctypes.CFUNCTYPE(ctypes.c_int32, ctypes.c_uint32, ctypes.c_void_p,
                                    ctypes.POINTER(AudioBufferList), ctypes.c_void_p,
                                    ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)
        ca.AudioDeviceCreateIOProcID.argtypes = [ctypes.c_uint32, ioproc_t, ctypes.c_void_p,
                                                 ctypes.POINTER(ctypes.c_void_p)]
        ca.AudioDeviceCreateIOProcID.restype = ctypes.c_int32
        ca.AudioDeviceStart.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
        ca.AudioDeviceStart.restype = ctypes.c_int32
        ca.AudioDeviceStop.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
        ca.AudioDeviceDestroyIOProcID.argtypes = [ctypes.c_uint32, ctypes.c_void_p]

        def io_proc(_dev, _now, in_data, _in_time, _out_data, _out_time, _client_data):
            if in_data and not self._done:
                try:
                    abl = in_data.contents
                    if abl.mNumberBuffers > 0:
                        b = abl.mBuffers[0]
                        if b.mData and b.mDataByteSize:
                            raw = ctypes.string_at(b.mData, b.mDataByteSize)
                            pcm = float_stereo_to_s16le(raw, b.mNumberChannels or 2, self._src_rate, self.rate)
                            if pcm:
                                self.loop.call_soon_threadsafe(self._feed, pcm)
                except Exception:
                    pass
            return 0

        self._cb = ioproc_t(io_proc)
        proc_id = ctypes.c_void_p()
        st = ca.AudioDeviceCreateIOProcID(self._agg_id, self._cb, None, ctypes.byref(proc_id))
        if st != 0:
            self._cleanup()
            raise RuntimeError("AudioDeviceCreateIOProcID lỗi (%d)" % st)
        self._proc_id = proc_id
        st = ca.AudioDeviceStart(self._agg_id, self._proc_id)
        if st != 0:
            self._cleanup()
            raise RuntimeError("AudioDeviceStart lỗi (%d)" % st)

    def _feed(self, data):
        self._buf += data
        limit = int(self.rate * MAX_BUFFER_SEC) * 2
        if len(self._buf) > limit:
            del self._buf[:len(self._buf) - limit]
        self._data.set()

    def _cleanup(self):
        self._done = True
        ca = self._ca
        if ca is not None:
            if self._agg_id and self._proc_id:
                try:
                    ca.AudioDeviceStop(self._agg_id, self._proc_id)
                    ca.AudioDeviceDestroyIOProcID(self._agg_id, self._proc_id)
                except Exception:
                    pass
                self._proc_id = None
            if self._agg_id:
                try:
                    ca.AudioHardwareDestroyAggregateDevice(self._agg_id)
                except Exception:
                    pass
                self._agg_id = 0
            if self._tap_id:
                try:
                    ca.AudioHardwareDestroyProcessTap(self._tap_id)
                except Exception:
                    pass
                self._tap_id = 0

    async def readexactly(self, n):
        while len(self._buf) < n:
            if self._done:
                raise asyncio.IncompleteReadError(bytes(self._buf), n)
            self._data.clear()
            try:
                await asyncio.wait_for(self._data.wait(), SILENCE_SEC)
            except asyncio.TimeoutError:
                if not self._buf:
                    return bytes(n)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    async def close(self):
        self._cleanup()
        self._data.set()


class MacAudioCapture(AudioCaptureBackend):
    unavailable_msg = ("Thu sóng âm cần macOS 14.2+ (CoreAudio Process Tap) → không gửi sóng âm "
                       "(điện thoại dùng sóng giả lập)")

    def available(self):
        return _supports_process_tap()

    async def open(self, rate):
        try:
            return _ProcessTapStream(asyncio.get_running_loop(), rate)
        except Exception as e:
            warn_once("mac_capture:%s" % type(e).__name__,
                      "Thu sóng âm CoreAudio Process Tap lỗi (%s) — cần quyền System Audio Recording", e)
            raise
