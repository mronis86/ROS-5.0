$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_lib.ps1"

$exe = Find-CompanionExe
if (-not $exe) {
  Write-Host 'Could not find Companion.exe. Set COMPANION_EXE and retry.'
  exit 2
}

$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'Companion (ROS TLS Fix).lnk'
$batPath = Join-Path $PSScriptRoot '1-start-companion-tls-fix.bat'

$w = New-Object -ComObject WScript.Shell
$sc = $w.CreateShortcut($shortcutPath)
$sc.TargetPath = $batPath
$sc.WorkingDirectory = $PSScriptRoot
$sc.WindowStyle = 1
$sc.IconLocation = "$exe,0"
$sc.Description = 'Start Bitfocus Companion with ROS Railway TLS workaround (Umbrella / SSL inspection)'
$sc.Save()

Write-Host "Shortcut created:"
Write-Host "  $shortcutPath"
Write-Host ""
Write-Host "Use this on AV show PCs instead of the normal Companion Start Menu icon."
Write-Host "It quits Companion, then relaunches with NODE_TLS_REJECT_UNAUTHORIZED=0."
exit 0
