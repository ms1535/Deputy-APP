@echo off
rem Sets up the Windows scheduled task: 00:30 every day, and at sign-in.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0schedule.ps1"
pause
