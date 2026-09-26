@echo off
rem Signs in, opens Reports ^> Visitation Schedule, and writes down what is on each screen
rem (screen_*.png / .txt / .html in this folder) so the steps can use names that stay put.
cd /d "%~dp0"
py -3 get_visits.py --inspect
echo.
echo Done. Send the screen_*.txt and screen_*.png files from this folder.
pause
