#!/usr/bin/env bash
# android.sh — run & test the app DIRECTLY on an Android device over adb (USB or wireless).
# The web server runs ON THE DEVICE ITSELF (toybox nc + tools/android/httpd.sh);
# Chrome on the device opens its own http://127.0.0.1:8080 (secure context → Wake Lock works).
# Serving the UI needs NO port on the computer (no http.server); only `pc` needs adb reverse (made by ssc_server.py --adb).
#
#   tools/android.sh deploy [query]  # push + start + open Chrome (e.g. deploy "?debug=1")
#   tools/android.sh push            # push files again after editing (then reload on the device)
#   tools/android.sh start | stop | status
#   tools/android.sh open [query]    # open/reload the page in Chrome on the device
#   tools/android.sh pc [query]      # start (if needed) + open the page connected to the PC server (ssc_server.py --adb)
#   tools/android.sh shot [file.png] # save a screenshot of the device to the computer
#
# Commands/acks: open the page with ?debug=1 → tap DEBUG (log shows right on the device).
#
# Pick a device: ANDROID_SERIAL=<serial> tools/android.sh ...  (default: the only connected device)
# Change the port on the device: SSC_PORT=8080

set -euo pipefail
cd "$(dirname "$0")/.."
# Git Bash (Windows): không tự đổi /data/local/tmp/... thành đường dẫn Windows khi gọi adb
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'

PORT=${SSC_PORT:-8080}
DIR=/data/local/tmp/ssc
ADB=(adb)
[ -n "${ANDROID_SERIAL:-}" ] && ADB=(adb -s "$ANDROID_SERIAL")
FILES=(index.html manifest.webmanifest css js assets tools/matrix.html)

sh_() { "${ADB[@]}" shell "$@"; }

server_pids() {
  sh_ "ps -A -o PID,ARGS 2>/dev/null | grep '^ *[0-9]* nc -s 127.0.0.1 -p $PORT -L' | awk '{print \$1}'" | tr -d '\r'
}

cmd_push() {
  sh_ "rm -rf $DIR.new && mkdir -p $DIR.new/tools"
  for f in "${FILES[@]}"; do
    dest=$DIR.new/$f
    [ -d "$f" ] && dest=$DIR.new/$(dirname "$f")
    "${ADB[@]}" push -q "$f" "$dest" >/dev/null
  done
  "${ADB[@]}" push -q tools/android/httpd.sh "$DIR.new/.httpd.sh" >/dev/null
  # swap directories almost atomically so a half-old, half-new copy is never served
  sh_ "rm -rf $DIR.old; [ -d $DIR ] && mv $DIR $DIR.old; mv $DIR.new $DIR; rm -rf $DIR.old"
  echo "Pushed $(sh_ "find $DIR -type f | wc -l" | tr -d '\r') files to $DIR"
}

cmd_start() {
  if [ -n "$(server_pids)" ]; then
    echo "Device server is already running (port $PORT)."
    return
  fi
  # redirect stdio of the WHOLE background group, otherwise `adb shell` waits forever
  sh_ "(cd $DIR && SSC_ROOT=$DIR exec setsid nc -s 127.0.0.1 -p $PORT -L sh $DIR/.httpd.sh) </dev/null >/dev/null 2>&1 &"
  sleep 0.5
  if [ -n "$(server_pids)" ]; then echo "Server running on the device: http://127.0.0.1:$PORT (device-local only)"
  else echo "Could not start the server on the device" >&2; exit 1; fi
}

cmd_stop() {
  local p; p=$(server_pids)
  if [ -n "$p" ]; then sh_ "kill $p"; echo "Stopped the device server."; else echo "Server is not running."; fi
}

cmd_status() {
  local p; p=$(server_pids)
  if [ -n "$p" ]; then echo "server: running (pid $p), http://127.0.0.1:$PORT on the device"; else echo "server: stopped"; fi
  sh_ "printf 'GET /index.html HTTP/1.0\r\n\r\n' | nc -w 2 127.0.0.1 $PORT 2>/dev/null | head -1" || true
}

cmd_open() {
  local q=${1:-}
  sh_ "input keyevent KEYCODE_WAKEUP"
  sh_ "am start -a android.intent.action.VIEW -d 'http://127.0.0.1:$PORT/index.html$q' --es com.android.browser.application_id ssc-dev -n com.android.chrome/com.google.android.apps.chrome.Main" >/dev/null  # same application_id → Chrome reuses one tab
  echo "Opened http://127.0.0.1:$PORT/index.html$q in Chrome on the device."
}

cmd_shot() {
  local out=${1:-android-shot.png}
  "${ADB[@]}" exec-out screencap -p > "$out"
  echo "Saved $out"
}

case "${1:-}" in
  deploy) cmd_push; cmd_start; cmd_open "${2:-}" ;;
  push) cmd_push ;;
  start) cmd_start ;;
  stop) cmd_stop ;;
  status) cmd_status ;;
  open) cmd_open "${2:-}" ;;
  pc) cmd_start; q=${2:-}; cmd_open "?source=ws&url=ws://127.0.0.1:${SSC_WS_PORT:-8765}${q:+&${q#\?}}" ;;
  shot) cmd_shot "${2:-}" ;;
  *) sed -n '2,17p' "$0"; exit 1 ;;
esac
