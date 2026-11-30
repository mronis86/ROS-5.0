@echo off
setlocal
title Install Companion TLS Desktop shortcut
cd /d "%~dp0"

echo.
echo === Install Desktop shortcut ===
echo Creates "Companion (ROS TLS Fix)" on the Desktop.
echo Always use that shortcut on this PC instead of the normal Companion icon.
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0_install-desktop-shortcut.ps1"
set ERR=%ERRORLEVEL%
echo.
if not "%ERR%"=="0" (
  echo FAILED with exit code %ERR%.
  pause
  exit /b %ERR%
)
echo Done.
pause
endlocal
