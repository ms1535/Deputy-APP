@echo off
rem Use when 2-pull-now.bat cannot open the menu: open Reports -^> Inmate Housing -^> Post
rem Worksheet in IMACS yourself first, then run this. It fills the box and does the rest.
cd /d "%~dp0"
py -3 pull_roster.py --from-dialog
echo.
echo Last lines of the log:
powershell -NoProfile -Command "Get-Content -Tail 5 '%~dp0imacs_roster.log'"
pause
