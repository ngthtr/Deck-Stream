# Thư viện kèm sẵn (vendored)

Chép nguyên vẹn, không sửa — để server chạy trên máy khác mà không cần pip / apt.

| Thư viện | Bản | Giấy phép | Nguồn | Dùng ở |
|---|---|---|---|---|
| `jeepney/` | 0.9.0 | MIT (`jeepney/LICENSE`) | https://pypi.org/project/jeepney/ (wheel `py3-none-any`, bỏ `tests/`) | `sscpc/platform/linux/_dbus.py` — D-Bus (MPRIS, logind) bằng Python thuần, thay `python3-dbus` |

`_dbus.py` thêm thư mục này vào ĐẦU `sys.path`, nên bản kèm sẵn luôn thắng bản cài trong hệ thống.
Nâng cấp: `pip download --no-deps --only-binary=:all: jeepney==X`, giải nén, chép thư mục `jeepney/` (bỏ `tests/`)
và `LICENSE` vào đây, sửa bảng trên, chạy `python3 -m unittest discover -s server/tests`.
