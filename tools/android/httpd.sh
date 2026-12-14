#!/system/bin/sh
# httpd.sh — minimal static web server that RUNS ON THE ANDROID DEVICE (no root, no app needed).
# toybox nc -L runs this script for each connection, stdin/stdout = socket:
#   nc -s 127.0.0.1 -p 8080 -L sh /data/local/tmp/ssc/.httpd.sh
# Serves only files under $ROOT, only GET/HEAD, always "Cache-Control: no-store"
# (so Chrome sees a fresh push immediately).

ROOT=${SSC_ROOT:-/data/local/tmp/ssc}

IFS=' ' read -r method path proto
# skip the remaining headers (stop at the blank line, which may be just "\r")
while IFS= read -r line; do
  [ ${#line} -le 1 ] && break
done

path=${path%%\?*}
path=${path%%#*}
[ -z "$path" ] || [ "$path" = "/" ] && path=/index.html
case "$path" in
  */) path=${path}index.html ;;
esac

reply() { # code text type length
  printf 'HTTP/1.1 %s %s\r\nContent-Type: %s\r\nContent-Length: %s\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n' "$1" "$2" "$3" "$4"
}

case "$path" in
  *..*|*//*) reply 403 Forbidden text/plain 9; printf 'forbidden'; exit 0 ;;
esac

f="$ROOT$path"
if [ ! -f "$f" ]; then
  reply 404 'Not Found' text/plain 9
  [ "$method" = HEAD ] || printf 'not found'
  exit 0
fi

case "$f" in
  *.html) t='text/html; charset=utf-8' ;;
  *.css) t='text/css; charset=utf-8' ;;
  *.js) t='text/javascript; charset=utf-8' ;;
  *.json) t='application/json; charset=utf-8' ;;
  *.webmanifest) t='application/manifest+json; charset=utf-8' ;;
  *.svg) t='image/svg+xml' ;;
  *.png) t='image/png' ;;
  *.woff) t='font/woff' ;;
  *.woff2) t='font/woff2' ;;
  *.md|*.txt) t='text/plain; charset=utf-8' ;;
  *.mp3) t='audio/mpeg' ;;
  *.m4a) t='audio/mp4' ;;
  *.ogg) t='audio/ogg' ;;
  *) t='application/octet-stream' ;;
esac

reply 200 OK "$t" "$(stat -c %s "$f")"
[ "$method" = HEAD ] || cat "$f"
