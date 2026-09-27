@echo off
rem Writes down what is on the PowerDMS folder and document screens, for fixing the script.
cd /d "%~dp0"
py -3 get_ars.py --inspect
echo.
echo Done. Send the screen_*.txt, screen_*.png and network.txt files from this folder.
pause
