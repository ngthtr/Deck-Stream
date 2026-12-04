@echo off
rem ssc-phone.cmd - manual phone commands (usually not needed: ssc-server --adb does it). ssc-phone.cmd -h
"%~dp0python\python.exe" "%~dp0tools\android.py" %*
