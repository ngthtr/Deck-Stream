@echo off
rem ssc-server.cmd - run the PC server with the embedded Python in python\ (no Python / pip install needed).
rem   ssc-server.cmd --adb <SERIAL> --weather "Ho Chi Minh"      (options: ssc-server.cmd -h)
"%~dp0python\python.exe" "%~dp0server\ssc_server.py" %*
