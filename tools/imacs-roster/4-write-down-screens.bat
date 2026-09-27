@echo off
rem Writes down every IMACS window and every button on it, into screen_dump.txt.
rem Run it while the report is showing on screen, then send screen_dump.txt and imacs_roster.log.
cd /d "%~dp0"
py -3 pull_roster.py --dump
pause
