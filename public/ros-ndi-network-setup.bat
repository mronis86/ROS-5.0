@echo off
setlocal EnableExtensions
title ROS NDI / Network setup (Private NIC)

REM One file — right-click → Run as administrator (or double-click; it will elevate).
REM Sets NIC profile Private, optional ICMP allow, ping helper, opens NDI Access Manager.

net session >nul 2>&1
if errorlevel 1 (
  echo Requesting Administrator...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

REM Prefer companion .ps1 if present (Graphics Links / same folder); else run embedded menu.
if exist "%~dp0ros-ndi-network-setup.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ros-ndi-network-setup.ps1"
  goto :eof
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Continue';" ^
  "function Show-A { Write-Host ''; Write-Host '=== Profiles ===' -ForegroundColor Cyan; Get-NetConnectionProfile | ft Name,InterfaceAlias,NetworkCategory -AutoSize; Write-Host '=== IPv4 ===' -ForegroundColor Cyan; Get-NetIPAddress -AddressFamily IPv4 | ? { $_.IPAddress -notlike '127.*' } | ft InterfaceAlias,IPAddress,PrefixLength -AutoSize };" ^
  "function Set-Priv { foreach ($p in Get-NetConnectionProfile) { if ($p.NetworkCategory -eq 'Private') { Write-Host ('Already Private: '+$p.InterfaceAlias) -ForegroundColor DarkGreen; continue }; try { Set-NetConnectionProfile -InterfaceIndex $p.InterfaceIndex -NetworkCategory Private -EA Stop; Write-Host ('Set Private: '+$p.InterfaceAlias) -ForegroundColor Green } catch { Write-Host $_.Exception.Message -ForegroundColor Yellow } } };" ^
  "Show-A;" ^
  "while ($true) {" ^
  "  Write-Host ''; Write-Host '1) Set ALL to Private  2) Allow ICMP ping  3) Ping other PC  4) Open NDI Access Manager  5) Refresh  6) Exit' -ForegroundColor Cyan;" ^
  "  $c = Read-Host 'Choice';" ^
  "  if ($c -eq '1') { Set-Priv; Show-A }" ^
  "  elseif ($c -eq '2') { netsh advfirewall firewall delete rule name='ROS ICMP Allow IPv4' 2>$null | Out-Null; netsh advfirewall firewall add rule name='ROS ICMP Allow IPv4' protocol=icmpv4:8,any dir=in action=allow | Out-Null; Write-Host 'ICMP allow rule added.' -ForegroundColor Green }" ^
  "  elseif ($c -eq '3') { $t = Read-Host 'Other PC IP'; if ($t) { $s = Read-Host 'Optional source IP (blank=default)'; if ($s) { ping -n 4 -S $s $t } else { ping -n 4 $t } } }" ^
  "  elseif ($c -eq '4') { $e=@($env:ProgramFiles+'\NDI\NDI 6 Tools\Access Manager\Access Manager.exe',$env:ProgramFiles+'\NDI\NDI 5 Tools\Access Manager\Access Manager.exe'); $f=$e | ? { Test-Path $_ } | Select -First 1; if ($f) { Start-Process $f; Write-Host 'Opened Access Manager — set Groups Public, prefer show VLAN NIC, then restart Screen Cap.' -ForegroundColor Green } else { Write-Host 'Access Manager not found — install NDI Tools.' -ForegroundColor Yellow } }" ^
  "  elseif ($c -eq '5') { Show-A }" ^
  "  elseif ($c -eq '6') { break }" ^
  "}"

echo.
pause
endlocal
