@echo off
rem ssc-server.cmd - run the PC server with the embedded Python in python\ (no Python / pip install needed).
rem   double-click / ssc-server.cmd          options from ssc-server.conf (default: --adb)
rem   ssc-server.cmd --adb SERIAL            (all options: ssc-server.cmd -h)
title ssc-server  (Ctrl+C to stop)
"%~dp0python\python.exe" "%~dp0server\ssc_server.py" %*
if errorlevel 1 pause
