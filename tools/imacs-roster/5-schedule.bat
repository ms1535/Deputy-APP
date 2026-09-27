@echo off
rem Sets up the Windows task "IMACS Roster": at sign-in it waits for IMACS, pulls the
rem roster, then opens Post Monitor. Run once, after 2-pull-now.bat has worked by hand.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0schedule.ps1"
pause
