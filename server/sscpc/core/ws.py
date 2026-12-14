"""ws.py — WebSocket server tối giản (RFC 6455) trên asyncio, chỉ thư viện chuẩn.

Đủ cho nhu cầu của app: frame text, phân mảnh, ping/pong, close.
Không hỗ trợ extension (permessage-deflate) — trình duyệt tự bỏ khi server không nhận.
"""
import asyncio
import base64
import hashlib
import struct

GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_MESSAGE = 1 << 20  # 1 MiB là quá đủ cho JSON điều khiển
# Client không đọc nữa (điện thoại ngủ / tab đóng nhưng adb reverse vẫn giữ TCP) thì drain() chờ mãi và chặn mọi
# broadcast: quá bấy nhiêu giây mà chưa gửi được thì coi như client đã chết, cắt kết nối.
SEND_TIMEOUT = 5.0


class WSClosed(Exception):
    """Kết nối đã đóng (bởi client hoặc lỗi mạng)."""


def _unmask(data: bytes, mask: bytes) -> bytes:
    n = len(data)
    if not n:
        return b""
    m = int.from_bytes((mask * (n // 4 + 1))[:n], "big")
    return (int.from_bytes(data, "big") ^ m).to_bytes(n, "big")


async def handshake(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    """Đọc HTTP Upgrade request. Trả về dict header nếu là WebSocket, None nếu không."""
    try:
        raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 10)
    except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
        return None
    lines = raw.decode("latin-1").split("\r\n")
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    key = headers.get("sec-websocket-key")
    if headers.get("upgrade", "").lower() != "websocket" or not key:
        body = "Máy chủ SSC: chỉ nhận kết nối WebSocket (xem docs/protocol.md).\n".encode()
        writer.write(
            b"HTTP/1.1 426 Upgrade Required\r\nContent-Type: text/plain; charset=utf-8\r\n"
            b"Content-Length: %d\r\nConnection: close\r\n\r\n" % len(body) + body
        )
        await writer.drain()
        return None
    accept = base64.b64encode(hashlib.sha1(key.encode() + GUID).digest()).decode()
    writer.write(
        (
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            "Sec-WebSocket-Accept: %s\r\n\r\n" % accept
        ).encode()
    )
    await writer.drain()
    headers["_path"] = lines[0].split(" ")[1] if " " in lines[0] else "/"
    return headers


class WebSocket:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, peer: str):
        self.reader = reader
        self.writer = writer
        self.peer = peer
        self.closed = False
        self._lock = asyncio.Lock()

    async def recv(self) -> str:
        """Chờ một message text trọn vẹn. Ném WSClosed khi kết nối đóng."""
        buf = bytearray()
        op0 = None
        try:
            while True:
                h = await self.reader.readexactly(2)
                fin = h[0] & 0x80
                op = h[0] & 0x0F
                masked = h[1] & 0x80
                ln = h[1] & 0x7F
                if ln == 126:
                    ln = struct.unpack("!H", await self.reader.readexactly(2))[0]
                elif ln == 127:
                    ln = struct.unpack("!Q", await self.reader.readexactly(8))[0]
                if ln > MAX_MESSAGE or len(buf) + ln > MAX_MESSAGE:
                    await self.close(1009)
                    raise WSClosed()
                mask = await self.reader.readexactly(4) if masked else None
                data = await self.reader.readexactly(ln) if ln else b""
                if mask:
                    data = _unmask(data, mask)

                if op == 0x8:  # close
                    code = struct.unpack("!H", data[:2])[0] if len(data) >= 2 else 1000
                    await self.close(code)
                    raise WSClosed()
                if op == 0x9:  # ping → pong
                    await self._frame(0xA, data)
                    continue
                if op == 0xA:  # pong
                    continue
                if op in (0x1, 0x2):
                    op0 = op
                    buf = bytearray(data)
                elif op == 0x0 and op0 is not None:
                    buf += data
                else:
                    continue
                if fin:
                    if op0 == 0x1:
                        return buf.decode("utf-8", "replace")
                    buf = bytearray()  # bỏ qua message nhị phân
                    op0 = None
        except (asyncio.IncompleteReadError, ConnectionError, OSError):
            self.closed = True
            raise WSClosed()

    async def send(self, text: str):
        await self._frame(0x1, text.encode("utf-8"))

    async def _frame(self, op: int, payload: bytes):
        if self.closed:
            raise WSClosed()
        n = len(payload)
        if n < 126:
            hdr = struct.pack("!BB", 0x80 | op, n)
        elif n < 65536:
            hdr = struct.pack("!BBH", 0x80 | op, 126, n)
        else:
            hdr = struct.pack("!BBQ", 0x80 | op, 127, n)
        async with self._lock:
            if self.closed:  # bị cắt trong lúc chờ khoá
                raise WSClosed()
            try:
                self.writer.write(hdr + payload)
                await asyncio.wait_for(self.writer.drain(), SEND_TIMEOUT)
            except asyncio.TimeoutError:
                self.closed = True
                self.writer.transport.abort()  # bỏ dữ liệu đang chờ; vòng đọc của client nhận lỗi và dọn dẹp
                raise WSClosed()
            except (ConnectionError, OSError):
                self.closed = True
                raise WSClosed()

    async def close(self, code: int = 1000):
        if self.closed:
            return
        try:
            await self._frame(0x8, struct.pack("!H", code))
        except WSClosed:
            pass
        self.closed = True
        try:
            self.writer.close()
        except Exception:
            pass
