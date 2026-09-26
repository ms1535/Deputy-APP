@echo off
rem Saves the ViaPath password in Windows Credential Manager (never in a file).
cd /d "%~dp0"
py -3 get_visits.py --password
pause
