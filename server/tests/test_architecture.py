"""Giữ ranh giới: sscpc.core không được phụ thuộc hệ điều hành cụ thể.

- core chỉ import thư viện chuẩn đa nền tảng, psutil, module trong core, và sscpc.platform.base;
- nạp core + platform "generic" không kéo theo bất kỳ module nào của linux / macos / windows.
"""
import ast
import os
import subprocess
import sys
import unittest

SERVER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CORE = os.path.join(SERVER, "sscpc", "core")

ALLOWED = {
    "array", "asyncio", "base64", "hashlib", "json", "logging", "math", "os", "signal", "socket",
    "struct", "subprocess", "time", "urllib", "psutil", "numpy", "re", "unicodedata", "shlex", "shutil", "calendar",
}
# chỉ dùng cho công cụ đa nền tảng — không phải lệnh của hệ điều hành: adb (app.py), gh (ai_usage.py)
SUBPROCESS_OK = {"app.py", "ai_usage.py"}


class ArchitectureTest(unittest.TestCase):
    def test_core_imports(self):
        for name in sorted(os.listdir(CORE)):
            if not name.endswith(".py"):
                continue
            with open(os.path.join(CORE, name), encoding="utf-8") as f:
                tree = ast.parse(f.read())
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    mods = [a.name for a in node.names]
                elif isinstance(node, ast.ImportFrom):
                    if node.level == 1:  # from .x import → trong core
                        continue
                    if node.level == 2:  # from ..x import → chỉ được platform.base
                        self.assertEqual(node.module, "platform.base", "%s: %s" % (name, node.module))
                        continue
                    mods = [node.module]
                else:
                    continue
                for m in mods:
                    top = m.split(".")[0]
                    with self.subTest(file=name, module=m):
                        self.assertIn(top, ALLOWED)
                        if top == "subprocess":
                            self.assertIn(name, SUBPROCESS_OK)

    def test_generic_platform_loads_no_os_backend(self):
        code = ("import sys; sys.path.insert(0, %r)\n"
                "import ssc_server\n"
                "from sscpc.core.hub import Hub\n"
                "from sscpc.platform import load_platform\n"
                "Hub(ssc_server.parse_args([]), load_platform('generic'))\n"
                "bad = [m for m in sys.modules if m.startswith('sscpc.platform.') and m.split('.')[2] in "
                "('linux', 'macos', 'windows')] + [m for m in ('dbus', 'jeepney') if m in sys.modules]\n"
                "print(bad)\n" % SERVER)
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True).stdout
        self.assertEqual(out.strip(), "[]")


if __name__ == "__main__":
    unittest.main()
