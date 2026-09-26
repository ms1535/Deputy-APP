@echo off
rem Opens ViaPath in the script's own Edge window with the recorder. Log in here once.
cd /d "%~dp0"
py -3 get_visits.py --record
pause
