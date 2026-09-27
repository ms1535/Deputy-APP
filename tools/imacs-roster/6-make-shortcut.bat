@echo off
rem Puts a "Post Monitor" shortcut on the desktop that opens the app at its local address.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0make_shortcut.ps1"
pause
