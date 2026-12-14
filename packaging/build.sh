#!/usr/bin/env bash
# build.sh — đóng gói server PC thành một thư mục chạy ngay trên máy khác, không cần pip / cài Python (Windows).
#
#   packaging/build.sh              # cả ba (Linux + macOS + Windows)
#   packaging/build.sh linux        # dist/ssc-linux/        + dist/ssc-linux-x86_64.tar.gz
#   packaging/build.sh macos        # dist/ssc-macos-arm64/  + dist/ssc-macos-arm64.tar.gz
#                                   # dist/ssc-macos-x86_64/ + dist/ssc-macos-x86_64.tar.gz
#   packaging/build.sh macos-arm64  # chỉ macOS Apple Silicon
#   packaging/build.sh macos-x86_64 # chỉ macOS Intel
#   packaging/build.sh windows      # dist/ssc-windows/      + dist/ssc-windows-amd64.zip
#
# Chạy trên Linux / macOS có python3 + pip. Lần đầu cần mạng (PyPI, python.org); mọi thứ tải về giữ ở
# packaging/.cache/ nên các lần sau build offline. KHÔNG đóng gói adb.
#
# Linux:   python3 của máy + lib/ (psutil, wheel abi3)          — xem lock-linux.txt
# macOS:   python3 của máy + lib/ (psutil, wheel abi3)          — xem lock-macos.txt
# Windows: Python nhúng chính thức (python.org) + thư viện win_amd64 trong python\Lib\site-packages
#                                                               — xem lock-windows.txt
# Mã server / giao diện được chép NGUYÊN VẸN (chỉ bỏ test và __pycache__).
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
DIST=$HERE/dist
CACHE=$HERE/.cache
PY=${PYTHON:-python3}

# Python nhúng cho Windows: 3.13 là bản gần 3.12 nhất còn có gói nhúng chính thức
PY_WIN=3.13.17
PY_WIN_SHA256=9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38  # python.org API
PY_WIN_TAG=${PY_WIN%.*}           # 3.13
PY_WIN_NODOT=${PY_WIN_TAG/./}     # 313

LINUX_PLATFORMS=(manylinux_2_17_x86_64 manylinux2014_x86_64 manylinux_2_12_x86_64 manylinux2010_x86_64)

APP_FILES=(server tools/android.py tools/android.sh tools/android tools/claude-statusline.py tools/matrix.html
           index.html manifest.webmanifest css js assets)

log() { printf '\033[1m==> %s\033[0m\n' "$*"; }

pip_() { PIP_CONFIG_FILE=/dev/null "$PY" -m pip --disable-pip-version-check "$@"; }

# pip --target không đụng tới Python của máy; bản pip của distro (PEP 668) vẫn có thể từ chối → cho phép rõ ràng
pip_target() {
  pip_ install --break-system-packages "$@" 2>/dev/null || pip_ install "$@"
}

copy_app() {  # $1 = thư mục đích (không kèm file nhạc: gói phát hành không được phân phối lại nhạc)
  mkdir -p "$1"
  (cd "$ROOT" && tar --exclude=__pycache__ --exclude='*.pyc' --exclude=server/tests \
      --exclude='assets/music/*.mp3' --exclude='assets/music/*.m4a' --exclude='assets/music/*.ogg' -cf - "${APP_FILES[@]}") \
    | tar -xf - -C "$1"
}

# Sau khi nén: thêm nhạc đã tải vào thư mục chạy được trên chính máy này (gói nén vẫn không có nhạc).
add_local_music() {  # $1 = thư mục đích, $2 = hệ điều hành của bản này (uname -s)
  [ "$(uname -s)" = "$2" ] || return 0
  local f n=0
  while IFS= read -r f; do
    mkdir -p "$1/$(dirname "$f")"
    ln -f "$ROOT/$f" "$1/$f" 2>/dev/null || cp -p "$ROOT/$f" "$1/$f"
    n=$((n + 1))
  done < <(cd "$ROOT" && find assets/music -type f \( -name '*.mp3' -o -name '*.m4a' -o -name '*.ogg' \))
  log "Nhạc: thêm $n file vào $1 (chỉ máy này, không có trong gói nén)"
}

build_info() {  # $1 = thư mục đích, $2 = dòng Python, $3 = file lock
  {
    echo "Màn hình phụ điều khiển PC — bản đóng gói"
    echo "Ngày build : $(date '+%Y-%m-%d %H:%M %z')"
    echo "Mã nguồn   : $(cd "$ROOT" && git describe --always --dirty 2>/dev/null || echo '?')"
    echo "Python     : $2"
    echo "Thư viện   :"
    grep -vE '^\s*(#|$)' "$3" | sed -E 's/\s+#.*//; s/^/  /'
  } > "$1/BUILD.txt"
}

trim_site() {  # bỏ phần không cần khi chạy: test, header C, stub kiểu, script pip tạo ra
  local d=$1
  find "$d" -depth -type d \( -name tests -o -name __pycache__ \) -exec rm -rf {} +
  find "$d" -type f \( -name '*.pyi' -o -name '*.pxd' \) -delete
  rm -rf "$d/bin" "$d/numpy/_core/include" "$d/numpy/_core/lib/pkgconfig" "$d/comtypes/test"
}

sha256_ok() { [ "$("$PY" -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$1")" = "$2" ]; }

# ------------------------------------------------------------------------------------------------ Linux
build_linux() {
  local out=$DIST/ssc-linux wheels=$CACHE/wheels-linux
  local plat=() p
  for p in "${LINUX_PLATFORMS[@]}"; do plat+=(--platform "$p"); done
  log "Linux: tải thư viện ($HERE/lock-linux.txt)"
  pip_ download -q --only-binary=:all: --no-deps "${plat[@]}" --python-version 3.8 --implementation cp \
    -r "$HERE/lock-linux.txt" -d "$wheels"

  log "Linux: dựng $out"
  rm -rf "$out"
  copy_app "$out"
  pip_target -q --no-index --find-links "$wheels" --only-binary=:all: --no-deps --no-compile "${plat[@]}" \
    --python-version 3.8 --implementation cp --target "$out/lib" -r "$HERE/lock-linux.txt"
  trim_site "$out/lib"
  install -m 755 "$HERE/launchers/linux/ssc-server" "$HERE/launchers/linux/ssc-phone" "$out/"
  cp "$HERE/launchers/linux/README.txt" "$HERE/launchers/ssc-server.conf" "$out/"
  chmod 755 "$out/tools/android.sh" "$out/tools/android.py"
  build_info "$out" "python3 của máy (đã thử 3.12)" "$HERE/lock-linux.txt"

  (cd "$DIST" && tar -czf ssc-linux-x86_64.tar.gz ssc-linux)
  add_local_music "$out" Linux
  log "Linux: xong — $(du -sh "$out" | cut -f1) ($(du -h "$DIST/ssc-linux-x86_64.tar.gz" | cut -f1) nén)"
}

# ------------------------------------------------------------------------------------------------ macOS
build_macos() {  # $1 = arm64 | x86_64
  local arch=${1:-arm64}
  local plat_tag=macosx_11_0_arm64
  [ "$arch" = "x86_64" ] && plat_tag=macosx_10_9_x86_64
  local out=$DIST/ssc-macos-$arch wheels=$CACHE/wheels-macos-$arch
  local pym=(--only-binary=:all: --no-deps --platform "$plat_tag" --python-version 3.8 --implementation cp)

  log "macOS ($arch): tải thư viện ($HERE/lock-macos.txt)"
  pip_ download -q "${pym[@]}" -r "$HERE/lock-macos.txt" -d "$wheels"

  log "macOS ($arch): dựng $out"
  rm -rf "$out"
  copy_app "$out"
  pip_target -q --no-index --find-links "$wheels" "${pym[@]}" --no-compile \
    --target "$out/lib" -r "$HERE/lock-macos.txt"
  trim_site "$out/lib"
  install -m 755 "$HERE/launchers/macos/ssc-server" "$HERE/launchers/macos/ssc-phone" "$out/"
  cp "$HERE/launchers/macos/README.txt" "$HERE/launchers/ssc-server.conf" "$out/"
  chmod 755 "$out/tools/android.sh" "$out/tools/android.py"
  build_info "$out" "python3 của máy (macOS $arch, mọi Python 3 ≥ 3.8)" "$HERE/lock-macos.txt"

  (cd "$DIST" && tar -czf "ssc-macos-$arch.tar.gz" "ssc-macos-$arch")
  add_local_music "$out" Darwin
  log "macOS ($arch): xong — $(du -sh "$out" | cut -f1) ($(du -h "$DIST/ssc-macos-$arch.tar.gz" | cut -f1) nén)"
}

# ------------------------------------------------------------------------------------------------ Windows
build_windows() {
  local out=$DIST/ssc-windows wheels=$CACHE/wheels-win-cp$PY_WIN_NODOT
  local zip=$CACHE/python-$PY_WIN-embed-amd64.zip
  local pyw=(--only-binary=:all: --no-deps --platform win_amd64 --python-version "$PY_WIN_TAG" --implementation cp)

  if [ ! -f "$zip" ] || ! sha256_ok "$zip" "$PY_WIN_SHA256"; then
    log "Windows: tải Python nhúng $PY_WIN"
    mkdir -p "$CACHE"
    curl -fsSL -o "$zip.part" "https://www.python.org/ftp/python/$PY_WIN/python-$PY_WIN-embed-amd64.zip"
    mv "$zip.part" "$zip"
  fi
  sha256_ok "$zip" "$PY_WIN_SHA256" || { echo "SHA-256 của $zip không khớp — dừng" >&2; rm -f "$zip"; exit 1; }

  log "Windows: tải thư viện ($HERE/lock-windows.txt)"
  pip_ download -q "${pyw[@]}" -r "$HERE/lock-windows.txt" -d "$wheels"

  log "Windows: dựng $out"
  rm -rf "$out"
  copy_app "$out"
  "$PY" -m zipfile -e "$zip" "$out/python"
  # Python nhúng chỉ dùng đúng các đường dẫn trong ._pth: thêm site-packages, bật "import site"
  printf 'python%s.zip\r\n.\r\nLib\\site-packages\r\n\r\nimport site\r\n' "$PY_WIN_NODOT" \
    > "$out/python/python$PY_WIN_NODOT._pth"
  pip_target -q --no-index --find-links "$wheels" "${pyw[@]}" --no-compile \
    --target "$out/python/Lib/site-packages" -r "$HERE/lock-windows.txt"
  trim_site "$out/python/Lib/site-packages"
  cp "$HERE/launchers/windows/"*.cmd "$out/"
  sed 's/$/\r/' "$HERE/launchers/windows/README.txt" > "$out/README.txt"
  sed 's/$/\r/' "$HERE/launchers/ssc-server.conf" > "$out/ssc-server.conf"
  for f in "$out"/*.cmd; do sed -i 's/\r$//; s/$/\r/' "$f"; done  # cmd.exe: CRLF
  build_info "$out" "nhúng $PY_WIN (win_amd64) trong python\\" "$HERE/lock-windows.txt"
  sed -i 's/$/\r/' "$out/BUILD.txt"

  rm -f "$DIST/ssc-windows-amd64.zip"
  (cd "$DIST" && "$PY" -m zipfile -c ssc-windows-amd64.zip ssc-windows/)
  log "Windows: xong — $(du -sh "$out" | cut -f1) ($(du -h "$DIST/ssc-windows-amd64.zip" | cut -f1) nén)"
}

case "${1:-all}" in
  linux) build_linux ;;
  macos) build_macos arm64; build_macos x86_64 ;;
  macos-arm64) build_macos arm64 ;;
  macos-x86_64) build_macos x86_64 ;;
  windows) build_windows ;;
  all) build_linux; build_macos arm64; build_macos x86_64; build_windows ;;
  *) echo "dùng: $0 [linux|macos|macos-arm64|macos-x86_64|windows|all]" >&2; exit 2 ;;
esac
