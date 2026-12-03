"""_win.py — tiện ích chung cho các backend Windows.

Quy tắc của gói windows/: KHÔNG import thư viện chỉ có trên Windows (ctypes.windll, winreg, winsound,
comtypes, pycaw, winrt, soundcard) ở đầu file — chỉ import bên trong hàm khi thật sự dùng. Nhờ vậy
`--platform windows` vẫn nạp được trên Linux (để test), và thiếu một thư viện tuỳ chọn chỉ làm phần đó
báo "unsupported" thay vì làm hỏng cả server.
"""
import asyncio
import importlib.util
import logging
import sys
from concurrent.futures import ThreadPoolExecutor

from ..base import Unsupported

log = logging.getLogger("ssc.platform")

IS_WINDOWS = sys.platform in ("win32", "cygwin")

_warned = set()


def has_modules(*names):
    """Mọi module trong `names` đều cài được (không import thật)."""
    for n in names:
        try:
            if importlib.util.find_spec(n) is None:
                return False
        except (ImportError, ValueError):
            return False
    return True


def require(feature, modules, pip):
    """Không chạy trên Windows / thiếu thư viện → ném Unsupported (ghi log gợi ý cài MỘT lần)."""
    if not IS_WINDOWS:
        raise Unsupported()
    if not has_modules(*modules):
        if feature not in _warned:
            _warned.add(feature)
            log.warning("%s: thiếu thư viện → chạy `pip install %s` (xem server/requirements-windows.txt)",
                        feature, pip)
        raise Unsupported()


def warn_once(key, msg, *args):
    if key not in _warned:
        _warned.add(key)
        log.warning(msg, *args)


class ComThread:
    """MỘT luồng riêng đã CoInitialize cho mọi lời gọi COM (Core Audio…).

    Đối tượng COM tạo ở luồng nào chỉ dùng ở luồng đó, nên mọi hàm đụng tới COM đều chạy qua đây;
    vòng asyncio chỉ đợi kết quả. comtypes cũng chỉ được import lần đầu trong luồng này (comtypes tự
    CoInitialize luồng import nó — không để nó đụng vào luồng chính của asyncio / WinRT).
    """

    def __init__(self, name):
        self._ex = ThreadPoolExecutor(max_workers=1, thread_name_prefix=name, initializer=self._init)

    @staticmethod
    def _init():
        try:
            import comtypes

            comtypes.CoInitializeEx(comtypes.COINIT_APARTMENTTHREADED)
        except Exception as e:  # đã khởi tạo / thiếu comtypes → để lời gọi sau báo lỗi cụ thể
            log.debug("CoInitializeEx: %s", e)

    async def call(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(self._ex, fn, *args)


def no_window_flags():
    """creationflags cho tiến trình con không bật cửa sổ console (CREATE_NO_WINDOW)."""
    return 0x08000000 if IS_WINDOWS else 0
