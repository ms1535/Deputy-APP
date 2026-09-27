@echo off
rem Installs what the script needs. Run once. Needs Python 3 (python.org).
cd /d "%~dp0"
py -3 -m pip install --upgrade playwright
if errorlevel 1 (
  echo.
  echo Install failed. If it says py is not recognized, install Python from python.org first,
  echo ticking "Add python.exe to PATH". If it cannot reach the internet, IT has to allow pypi.org.
) else (
  echo.
  echo Done. Next: check settings.ini, then run 2-save-ars.bat.
)
pause
