@echo off
rem Opens the Post Worksheet in IMACS, prints the E5 roster to PDF, saves it to the share.
rem IMACS V must be open and signed in. Hands off the mouse and keyboard until it finishes.
cd /d "%~dp0"
py -3 pull_roster.py
echo.
echo Last lines of the log:
powershell -NoProfile -Command "Get-Content -Tail 5 '%~dp0imacs_roster.log'"
pause
