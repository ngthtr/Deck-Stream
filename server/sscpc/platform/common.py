"""common.py — tiện ích dùng chung cho các backend (chạy lệnh ngoài, nvidia-smi…)."""
import asyncio
import base64
import logging
import os
import urllib.parse

log = logging.getLogger("ssc.platform")

ART_MAX_BYTES = 384 * 1024  # giới hạn kích thước ảnh bìa gửi qua WebSocket (~384 KB)


def detect_image_mime(data):
    """Nhận dạng MIME ảnh từ header bytes."""
    if not data or len(data) < 4:
        return None
    if data[:2] == b"\xff\xd8":
        return "image/jpeg"
    if data[:4] == b"\x89PNG":
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:4] == b"GIF8":
        return "image/gif"
    return None


def art_data_uri(data, mime=None, max_bytes=ART_MAX_BYTES):
    """Bytes ảnh bìa → data URI 'data:image/...;base64,...' | '' nếu rỗng / quá lớn / không phải ảnh."""
    if not data or len(data) > max_bytes:
        return ""
    mt = (mime or "").strip().lower()
    if not mt.startswith("image/"):
        mt = detect_image_mime(data) or ""
    if not mt:
        return ""
    return "data:%s;base64,%s" % (mt, base64.b64encode(data).decode("ascii"))


def file_art_to_data_uri(url, cache=None):
    """Chuyển 'file:///...' (MPRIS trên Linux) → data URI để điện thoại hiển thị được. Có cache theo (path, mtime)."""
    if not url or not url.startswith("file://"):
        return url or ""
    path = urllib.parse.unquote(urllib.parse.urlparse(url).path)
    if not path or not os.path.isfile(path):
        return ""
    try:
        st = os.stat(path)
    except OSError:
        return ""
    if st.st_size <= 0 or st.st_size > ART_MAX_BYTES:
        return ""
    key = (path, st.st_mtime_ns)
    if cache is not None and key in cache:
        return cache[key]
    try:
        with open(path, "rb") as f:
            uri = art_data_uri(f.read(ART_MAX_BYTES + 1))
    except OSError:
        return ""
    if cache is not None:
        if len(cache) > 32:
            cache.clear()
        cache[key] = uri
    return uri


async def run(cmd, wait=True):
    """Chạy lệnh, bỏ stdout. wait=False: không chờ (lệnh tắt máy…). Lỗi → RuntimeError(stderr)."""
    proc = await asyncio.create_subprocess_exec(
        *cmd, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE
    )
    if not wait:
        return None
    _, err = await proc.communicate()
    if proc.returncode:
        raise RuntimeError(err.decode().strip() or "%s lỗi (%d)" % (cmd[0], proc.returncode))
    return None


async def run_out(cmd, timeout=5):
    """Chạy lệnh, trả stdout (str). Quá thời gian / lỗi → RuntimeError."""
    proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        raise RuntimeError("%s quá thời gian" % cmd[0])
    if proc.returncode:
        raise RuntimeError(err.decode().strip() or "%s lỗi (%d)" % (cmd[0], proc.returncode))
    return out.decode()


def num(text, div=1, nd=None):
    """'962' → 962 / div (làm tròn nd chữ số); '[N/A]' → None."""
    try:
        return round(float(text) / div, nd)
    except ValueError:
        return None


async def nvidia_smi_gpu(smi):
    """GPU NVIDIA qua `nvidia-smi` (có trên Linux lẫn Windows); None nếu lỗi / không có card."""
    try:
        proc = await asyncio.create_subprocess_exec(
            smi, "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total",
            "--format=csv,noheader,nounits",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), 3)
        finally:
            if proc.returncode is None:  # quá thời gian / server đang dừng → không để sót tiến trình
                proc.kill()
                await proc.wait()
        line = out.decode().strip().splitlines()[0]
        name, load, temp, used, total = [x.strip() for x in line.split(",")]
        return {
            "name": name.replace("NVIDIA ", ""),
            "load": num(load, 1),
            "temp": num(temp, 1),
            "memUsedGB": num(used, 1024, 1),
            "memTotalGB": num(total, 1024, 1),
        }
    except Exception as e:  # driver lỗi / không có card
        log.debug("nvidia-smi lỗi: %s", e)
        return None
