@echo off
setlocal
title Companion Railway diagnose
cd /d "%~dp0"

echo.
echo === Diagnose Railway reachability from this PC ===
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0_diagnose.ps1"
set ERR=%ERRORLEVEL%
exit /b %ERR%
endlocal
