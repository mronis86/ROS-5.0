# ROS show-LAN helper: pick ONE NIC → Private + ping allow
# Run via ros-ndi-network-setup.bat (elevated)

$ErrorActionPreference = 'Continue'

function Get-ShowNics {
  $rows = @()
  $profiles = @(Get-NetConnectionProfile)
  $addrs = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
    $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*'
  })
  $adapters = @(Get-NetAdapter | Where-Object { $_.Status -eq 'Up' })

  foreach ($a in $adapters) {
    $ipList = @($addrs | Where-Object { $_.InterfaceIndex -eq $a.ifIndex } | ForEach-Object { $_.IPAddress })
    $prof = $profiles | Where-Object { $_.InterfaceIndex -eq $a.ifIndex } | Select-Object -First 1
    $rows += [pscustomobject]@{
      Index     = $a.ifIndex
      Name      = $a.Name
      Desc      = $a.InterfaceDescription
      IPs       = if ($ipList.Count) { ($ipList -join ', ') } else { '(no IPv4)' }
      Profile   = if ($prof) { [string]$prof.NetworkCategory } else { '?' }
      Alias     = if ($prof) { $prof.InterfaceAlias } else { $a.Name }
    }
  }
  return $rows
}

function Show-NicMenu {
  param([object[]]$nics)
  Write-Host ''
  Write-Host '========================================' -ForegroundColor Cyan
  Write-Host '  NICs that are UP right now' -ForegroundColor Cyan
  Write-Host '========================================' -ForegroundColor Cyan
  Write-Host 'Pick the SHOW / NDI VLAN Ethernet — look for your 172.165.4.x address.'
  Write-Host 'Ignore Wi-Fi unless that is truly your only show link.'
  Write-Host ''
  for ($i = 0; $i -lt $nics.Count; $i++) {
    $n = $nics[$i]
    Write-Host ("  [{0}]  {1}" -f $i, $n.Name) -ForegroundColor White
    Write-Host ("       IP:      {0}" -f $n.IPs)
    Write-Host ("       Profile: {0}   (want Private)" -f $n.Profile)
    Write-Host ("       {0}" -f $n.Desc) -ForegroundColor DarkGray
    Write-Host ''
  }
}

function Select-OneNic {
  param([object[]]$nics)
  if (-not $nics.Count) {
    Write-Host 'No adapters are Up. Plug in the VLAN cable and run again.' -ForegroundColor Red
    return $null
  }
  Show-NicMenu -nics $nics
  Write-Host 'Type ONLY the number in brackets, e.g. 0  or  1' -ForegroundColor Yellow
  Write-Host 'Do not type an IP address here.' -ForegroundColor Yellow
  $raw = Read-Host 'Which NIC number'
  if ($raw -notmatch '^\d+$') {
    Write-Host 'That was not a number. Try again.' -ForegroundColor Red
    return $null
  }
  $i = [int]$raw
  if ($i -lt 0 -or $i -ge $nics.Count) {
    Write-Host 'Number out of range.' -ForegroundColor Red
    return $null
  }
  return $nics[$i]
}

function Set-NicPrivate {
  param($nic)
  try {
    Set-NetConnectionProfile -InterfaceIndex $nic.Index -NetworkCategory Private -ErrorAction Stop
    Write-Host ("OK — {0} is now Private." -f $nic.Name) -ForegroundColor Green
  } catch {
    Write-Host ("Could not set Private: {0}" -f $_.Exception.Message) -ForegroundColor Red
    Write-Host 'If this fails, the adapter may be Domain-joined (IT controlled).' -ForegroundColor Yellow
  }
}

function Allow-PingFirewall {
  netsh advfirewall firewall delete rule name="ROS ICMP Allow IPv4" >$null 2>&1
  netsh advfirewall firewall add rule name="ROS ICMP Allow IPv4" protocol=icmpv4:8,any dir=in action=allow | Out-Null
  Write-Host 'OK — Windows Firewall will allow ping (ICMP) inbound.' -ForegroundColor Green
}

function Allow-NdiFirewall {
  # Broad allow for NDI Tools + common senders on Private profile.
  # Exact exe paths vary by Tools version; we add known locations + a port range fallback.
  $exes = @(
    "${env:ProgramFiles}\NDI\NDI 6 Tools\Screen Capture\Application.Network.ScanConverter2.exe",
    "${env:ProgramFiles}\NDI\NDI 6 Tools\Studio Monitor\Application.Network.StudioMonitor.exe",
    "${env:ProgramFiles}\NDI\NDI 6 Tools\Access Manager\Access Manager.exe",
    "${env:ProgramFiles}\NDI\NDI 5 Tools\Screen Capture\Application.Network.ScanConverter2.exe"
  )
  # WebLinked / kiosk sender if present
  $wl = Get-ChildItem -Path @(
    "${env:LOCALAPPDATA}\ROS-Offline-Kiosk",
    "${env:ProgramFiles}\ROS Offline Kiosk V5",
    "$PSScriptRoot\..\engines\weblinked"
  ) -Filter 'sinor-weblinked.exe' -Recurse -ErrorAction SilentlyContinue |
    Select-Object -First 3 -ExpandProperty FullName

  foreach ($path in ($exes + @($wl))) {
    if (-not $path -or -not (Test-Path $path)) { continue }
    $rule = "ROS NDI allow $(Split-Path $path -Leaf)"
    netsh advfirewall firewall delete rule name="$rule" >$null 2>&1
    netsh advfirewall firewall add rule name="$rule" dir=in action=allow program="$path" enable=yes profile=private | Out-Null
    Write-Host ("Firewall allow (Private): {0}" -f $path) -ForegroundColor Green
  }

  # NDI commonly uses TCP ~5960+ ; allow inbound on Private for discovery/stream assist
  netsh advfirewall firewall delete rule name="ROS NDI TCP 5959-5969" >$null 2>&1
  netsh advfirewall firewall add rule name="ROS NDI TCP 5959-5969" dir=in action=allow protocol=TCP localport=5959-5969 profile=private | Out-Null
  netsh advfirewall firewall delete rule name="ROS NDI UDP 5353" >$null 2>&1
  netsh advfirewall firewall add rule name="ROS NDI UDP 5353" dir=in action=allow protocol=UDP localport=5353 profile=private | Out-Null
  Write-Host 'OK — added Private-profile allow for NDI ports 5959-5969/TCP and 5353/UDP (mDNS).' -ForegroundColor Green
  Write-Host 'This only helps if Windows Firewall was the block. Switch isolation still needs IT.' -ForegroundColor Yellow
}

function Test-PingOther {
  param($nic)
  Write-Host ''
  Write-Host 'Enter the OTHER computer IPv4 on the same VLAN.' -ForegroundColor Yellow
  Write-Host 'Example: if this PC is 172.165.4.135, the other might be 172.165.4.132' -ForegroundColor DarkGray
  $target = Read-Host 'Other PC IP'
  if (-not $target) { return }
  $src = ($nic.IPs -split ',')[0].Trim()
  if ($src -and $src -notlike '(no*') {
    Write-Host ("Pinging {0} from this NIC {1} ..." -f $target, $src) -ForegroundColor Cyan
    ping -n 4 -S $src $target
  } else {
    ping -n 4 $target
  }
}

function Open-AccessManager {
  $candidates = @(
    "${env:ProgramFiles}\NDI\NDI 6 Tools\Access Manager\Access Manager.exe",
    "${env:ProgramFiles}\NDI\NDI 5 Tools\Access Manager\Access Manager.exe"
  )
  foreach ($exe in $candidates) {
    if (Test-Path $exe) {
      Start-Process $exe
      Write-Host 'Opened NDI Access Manager.' -ForegroundColor Green
      Write-Host '1) Groups tab: Send + Receive = Public'
      Write-Host '2) Advanced: select ONLY the same NIC you picked here (or leave Auto)'
      Write-Host '3) Apply → fully quit Screen Capture / Studio Monitor → reopen'
      return
    }
  }
  Write-Host 'NDI Access Manager not found. Install NDI Tools from https://ndi.video/tools' -ForegroundColor Yellow
}

Write-Host ''
Write-Host 'ROS NDI / show network helper' -ForegroundColor Cyan
Write-Host 'This does NOT fix a switch that blocks PC-to-PC traffic.'
Write-Host 'It only sets Windows: one NIC = Private, ping allow, optional NDI firewall holes.'
Write-Host ''

$nics = @(Get-ShowNics)
$chosen = Select-OneNic -nics $nics
if (-not $chosen) {
  Write-Host 'Press Enter to close.'
  [void][System.Console]::ReadLine()
  exit 1
}

Write-Host ''
Write-Host ("Selected: {0}  |  {1}  |  profile={2}" -f $chosen.Name, $chosen.IPs, $chosen.Profile) -ForegroundColor Cyan
Write-Host ''
Write-Host 'What do you want to do to THIS nic only?'
Write-Host '  1) Set this NIC to Private'
Write-Host '  2) Set Private + allow ping (ICMP)'
Write-Host '  3) Set Private + allow ping + NDI firewall rules (recommended for Screen Cap)'
Write-Host '  4) Just ping the other PC (using this NIC)'
Write-Host '  5) Open NDI Access Manager'
Write-Host '  6) Exit'
$action = Read-Host 'Type 1-6'

switch ($action) {
  '1' {
    Set-NicPrivate -nic $chosen
  }
  '2' {
    Set-NicPrivate -nic $chosen
    Allow-PingFirewall
  }
  '3' {
    Set-NicPrivate -nic $chosen
    Allow-PingFirewall
    Allow-NdiFirewall
    Write-Host ''
    Write-Host 'Next: restart NDI Screen Capture on this PC, then test from the other PC.' -ForegroundColor Cyan
  }
  '4' {
    Test-PingOther -nic $chosen
  }
  '5' {
    Open-AccessManager
  }
  default {
    Write-Host 'Exit.'
  }
}

if ($action -in @('1', '2', '3')) {
  Write-Host ''
  $pingNow = Read-Host 'Ping the other PC now? (y/n)'
  if ($pingNow -match '^[yY]') {
    Test-PingOther -nic $chosen
  }
  Write-Host ''
  $am = Read-Host 'Open NDI Access Manager? (y/n)'
  if ($am -match '^[yY]') {
    Open-AccessManager
  }
}

Write-Host ''
Write-Host 'Done. If ping still fails after Private + ICMP, the VLAN switch is isolating hosts — not Windows profile.' -ForegroundColor Yellow
Write-Host 'Press Enter to close.'
[void][System.Console]::ReadLine()
