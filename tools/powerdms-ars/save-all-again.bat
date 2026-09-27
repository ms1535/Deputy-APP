@echo off
rem Fetches every document again, even ones already saved (e.g. after ARs are revised).
cd /d "%~dp0"
py -3 get_ars.py --again
pause
