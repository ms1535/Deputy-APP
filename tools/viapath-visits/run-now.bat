@echo off
rem Pulls today's report now, with the Edge window showing so you can watch.
cd /d "%~dp0"
py -3 get_visits.py --show --tries 1
echo.
echo Last lines of the log:
powershell -NoProfile -Command "Get-Content -Tail 5 '%~dp0get_visits.log'"
pause
