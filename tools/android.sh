#!/bin/sh
# android.sh — giữ cho quen tay: chuyển sang tools/android.py (cùng lệnh: deploy | pc | push | start | stop | status |
# open | shot). Chạy được cả khi không có bash (Windows: dùng ssc-phone.cmd của bản đóng gói, hoặc py tools\android.py).
D=$(cd "$(dirname "$0")" && pwd)
PY=$(command -v python3 || command -v python || command -v py) || { echo "Cần python3" >&2; exit 1; }
exec "$PY" "$D/android.py" "$@"
