@echo off
setlocal EnableExtensions
title ROS NDI — pick ONE NIC (Private + firewall)

REM Right-click → Run as administrator (or double-click; elevates itself).
REM You will pick ONE network adapter by number — not all of them.

net session >nul 2>&1
if errorlevel 1 (
  echo Requesting Administrator...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set "PS1=%~dp0ros-ndi-network-setup.ps1"
if not exist "%PS1%" (
  echo Missing ros-ndi-network-setup.ps1 next to this bat.
  echo Download both files into the same folder from:
  echo   https://ros1615.pages.dev/ros-ndi-network-setup.bat
  echo   https://ros1615.pages.dev/ros-ndi-network-setup.ps1
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%"
endlocal
