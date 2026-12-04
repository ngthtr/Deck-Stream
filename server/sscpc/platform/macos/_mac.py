"""_mac.py — tiện ích chung cho các backend macOS.

Quy tắc của gói macos/: KHÔNG nạp framework macOS (CoreAudio, CoreGraphics, IOKit, DisplayServices…)
ở đầu file — chỉ nạp bên trong hàm khi thật sự dùng. Nhờ vậy `--platform macos` vẫn nạp được trên
Linux / Windows (để test), và thiếu quyền hay API chỉ làm riêng phần đó báo "unsupported" thay vì
làm hỏng cả server.
"""
import logging
import struct
import sys

log = logging.getLogger("ssc.platform")

IS_MACOS = sys.platform == "darwin"

# Mã định danh gắn vào sự kiện phím giả lập (fullscreen…) để keys.py bỏ qua, không đếm vào tốc độ gõ.
INJECTED_TAG = 0x53534331  # "SSC1"

_CF_UTF8 = 0x08000100  # kCFStringEncodingUTF8
_warned = set()
_libs = {}


def fourcc(code):
    """Chuỗi 4 ký tự ASCII → uint32 big-endian (mã thuộc tính CoreAudio / AudioToolbox)."""
    return struct.unpack(">I", code.encode("ascii"))[0]


def warn_once(key, msg, *args):
    if key not in _warned:
        _warned.add(key)
        log.warning(msg, *args)


def load_lib(name, path=None):
    """Nạp framework / thư viện macOS (có cache). Không tìm thấy → None."""
    key = (name, path)
    if key not in _libs:
        import ctypes
        import ctypes.util

        target = path or ctypes.util.find_library(name)
        if not target:
            _libs[key] = None
        else:
            try:
                _libs[key] = ctypes.CDLL(target)
            except OSError:
                _libs[key] = None
    return _libs[key]


def cf_lib():
    """CoreFoundation đã khai báo kiểu hàm chuỗi / bộ nhớ thường dùng."""
    cf = load_lib("CoreFoundation")
    if cf is None or getattr(cf, "_ssc_bound", False):
        return cf
    import ctypes

    cf.CFStringGetCString.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_long, ctypes.c_uint32]
    cf.CFStringGetCString.restype = ctypes.c_bool
    cf.CFStringCreateWithCString.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint32]
    cf.CFStringCreateWithCString.restype = ctypes.c_void_p
    cf.CFRelease.argtypes = [ctypes.c_void_p]
    cf._ssc_bound = True
    return cf


def cfstr_to_py(ptr, release=True):
    """CFStringRef → str Python (giải phóng CFStringRef nếu release=True)."""
    if not ptr:
        return ""
    import ctypes

    cf = cf_lib()
    if cf is None:
        return ""
    try:
        buf = ctypes.create_string_buffer(1024)
        ok = cf.CFStringGetCString(ptr, buf, 1024, _CF_UTF8)
        return buf.value.decode("utf-8", "replace") if ok else ""
    finally:
        if release:
            cf.CFRelease(ptr)


def py_to_cfstr(text):
    """str Python → CFStringRef mới (người gọi phải CFRelease)."""
    cf = cf_lib()
    if cf is None:
        return None
    return cf.CFStringCreateWithCString(None, text.encode("utf-8"), _CF_UTF8)
