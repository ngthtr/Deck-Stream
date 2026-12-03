"""system.py — khóa máy / mở trình duyệt / chuông báo.

Cố ý KHÔNG có ngủ / khởi động lại / tắt máy: điện thoại không được điều khiển nguồn của PC.
Phần này giữ chính sách chung mọi hệ điều hành, SystemBackend chỉ thực hiện:
  - --dry-run: khóa máy / mở app chỉ ghi log (để thử giao diện mà không khóa máy thật).
"""
import logging

log = logging.getLogger("ssc.system")


class SystemService:
    def __init__(self, backend, dry_run=False):
        self.backend = backend
        self.dry_run = dry_run

    async def lock(self):
        desc = self.backend.describe("lock")
        if desc is None:
            return "unsupported"
        if self.dry_run:
            log.info("[dry-run] khóa máy (%s)", desc)
            return None
        await self.backend.lock()
        return None

    async def launch(self, app):
        if app != "browser":
            return "unknown-app"
        if self.backend.describe("browser") is None:
            return "unsupported"
        if self.dry_run:
            log.info("[dry-run] mở trình duyệt")
            return None
        await self.backend.open_browser()
        return None

    async def screenshot(self):
        return await self.backend.screenshot()

    async def fullscreen(self):
        return await self.backend.fullscreen()

    async def bell(self, times=3):
        """Chuông hết giờ (không chặn, không ném lỗi)."""
        await self.backend.bell(times)
