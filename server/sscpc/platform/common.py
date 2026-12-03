"""common.py — tiện ích dùng chung cho các backend (chạy lệnh ngoài, nvidia-smi…)."""
import asyncio
import logging

log = logging.getLogger("ssc.platform")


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
