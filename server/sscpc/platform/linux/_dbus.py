"""_dbus.py (Linux) — D-Bus qua jeepney: thư viện Python THUẦN, kèm sẵn trong server/vendor/jeepney (MIT, bản 0.9.0).

Không cần python3-dbus / dbus-python (thư viện C, phải khớp đúng bản Python của máy → không đóng gói được).
Bản kèm theo luôn được ưu tiên trước bản cài trong hệ thống (Ubuntu 20.04 có jeepney 0.4, API khác).

Bus là kết nối blocking, KHÔNG an toàn đa luồng: mỗi Bus chỉ dùng trong một luồng (media.py: một luồng riêng).
"""
import os
import sys

_VENDOR = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "vendor"))
if os.path.isdir(_VENDOR) and _VENDOR not in sys.path:
    sys.path.insert(0, _VENDOR)

from jeepney import DBusAddress, Properties, new_method_call  # noqa: E402,F401
from jeepney.bus_messages import message_bus  # noqa: E402,F401
from jeepney.io.blocking import open_dbus_connection  # noqa: E402
from jeepney.wrappers import DBusErrorResponse, unwrap_msg  # noqa: E402,F401

TIMEOUT = 2.0  # một trình phát treo không được giữ cả vòng quét (dbus-python mặc định 25 s)


def session_address(env=None, uid=None):
    """Địa chỉ session bus: $DBUS_SESSION_BUS_ADDRESS, không có (chạy qua ssh / systemd) → $XDG_RUNTIME_DIR/bus."""
    env = os.environ if env is None else env
    if env.get("DBUS_SESSION_BUS_ADDRESS"):
        return env["DBUS_SESSION_BUS_ADDRESS"]
    run = env.get("XDG_RUNTIME_DIR") or "/run/user/%d" % (os.getuid() if uid is None else uid)
    return "unix:path=" + os.path.join(run, "bus")


class Bus:
    """which: "SESSION" | "SYSTEM". call(msg) → body của phản hồi; lỗi D-Bus → DBusErrorResponse.
    Kết nối mở lúc gọi đầu tiên; lỗi socket / quá giờ → đóng, lần gọi sau tự nối lại."""

    def __init__(self, which):
        self.which = which
        self.conn = None

    def call(self, msg, timeout=TIMEOUT):
        if self.conn is None:
            self.conn = open_dbus_connection(bus=session_address() if self.which == "SESSION" else self.which)
        try:
            return unwrap_msg(self.conn.send_and_get_reply(msg, timeout=timeout))
        except DBusErrorResponse:
            raise  # bên kia trả lỗi: kết nối vẫn tốt
        except Exception:
            self.close()
            raise

    def close(self):
        if self.conn is not None:
            try:
                self.conn.close()
            except OSError:
                pass
            self.conn = None
