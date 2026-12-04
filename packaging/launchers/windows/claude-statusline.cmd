@echo off
rem claude-statusline.cmd --install   (or --uninstall) - plan limits for the AI page, see README.txt
"%~dp0python\python.exe" "%~dp0tools\claude-statusline.py" %*
