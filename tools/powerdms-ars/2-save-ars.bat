@echo off
rem Opens PowerDMS. You log in and open the AR folder; it saves every document not saved yet.
cd /d "%~dp0"
py -3 get_ars.py
pause
