@echo off
setlocal
rem Probe existing interpreters without requesting a new runtime.
set "PYTHON_MANAGER_AUTOMATIC_INSTALL=false"
set "PYLAUNCHER_ALLOW_INSTALL="
set "NoDefaultCurrentDirectoryInExePath=1"
set "SETUP=%~dp0native\setup.py"
py -3.12 -I -B -c "import sys" >nul 2>&1
if not errorlevel 1 goto use312
py -3.11 -I -B -c "import sys" >nul 2>&1
if not errorlevel 1 goto use311
python -I -B -c "import sys; sys.exit(sys.version_info[:2] not in [(3,11),(3,12)])" >nul 2>&1
if not errorlevel 1 goto usepath
echo Install 64-bit Python 3.11 or 3.12 from python.org with the Python launcher. See native\SETUP.md.
pause
exit /b 1
:use312
py -3.12 -I -B "%SETUP%"
goto done
:use311
py -3.11 -I -B "%SETUP%"
goto done
:usepath
python -I -B "%SETUP%"
:done
set "STATUS=%ERRORLEVEL%"
if not "%STATUS%"=="0" pause
exit /b %STATUS%
