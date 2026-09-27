@echo off
rem Installs what the script needs. Run once. Needs Python 3 (python.org).
cd /d "%~dp0"
py -3 -m pip install --upgrade pywinauto pillow
if errorlevel 1 (
  echo.
  echo Install failed. If it says py is not recognized, install Python from python.org first,
  echo ticking "Add python.exe to PATH". If it cannot reach the internet, IT has to allow pypi.org.
) else (
  echo.
  echo Done. Next: open IMACS V, sign in, then run 2-pull-now.bat.
)
pause
