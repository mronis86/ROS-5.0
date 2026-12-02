# ROS NDI / show-LAN helper — run via ros-ndi-network-setup.bat (elevated)
$ErrorActionPreference = 'Continue'

function Show-Adapters {
  Write-Host ''
  Write-Host '=== Network profiles (Private vs Public) ===' -ForegroundColor Cyan
  Get-NetConnectionProfile |
    Format-Table Name, InterfaceAlias, InterfaceIndex, NetworkCategory, IPv4Connectivity -AutoSize

  Write-Host '=== IPv4 addresses ===' -ForegroundColor Cyan
  Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike '127.*' } |
    Sort-Object InterfaceAlias |
    Format-Table InterfaceAlias, IPAddress, PrefixLength -AutoSize

  Write-Host '=== Adapters Up ===' -ForegroundColor Cyan
  Get-NetAdapter |
    Where-Object { $_.Status -eq 'Up' } |
    Format-Table Name, InterfaceDescription, LinkSpeed, MacAddress -AutoSize
}

function Set-AllPrivate {
  $profiles = @(Get-NetConnectionProfile)
  if (-not $profiles.Count) {
    Write-Host 'No connection profiles found.' -ForegroundColor Yellow
    return
  }
  foreach ($p in $profiles) {
    if ($p.NetworkCategory -eq 'Private') {
      Write-Host ("Already Private: {0}" -f $p.InterfaceAlias) -ForegroundColor DarkGreen
      continue
    }
    try {
      Set-NetConnectionProfile -InterfaceIndex $p.InterfaceIndex -NetworkCategory Private -ErrorAction Stop
      Write-Host ("Set Private: {0}" -f $p.InterfaceAlias) -ForegroundColor Green
    } catch {
      Write-Host ("Failed {0}: {1}" -f $p.InterfaceAlias, $_.Exception.Message) -ForegroundColor Yellow
    }
  }
}

function Set-OnePrivate {
  $profiles = @(Get-NetConnectionProfile)
  if (-not $profiles.Count) { return }
  Write-Host ''
  for ($i = 0; $i -lt $profiles.Count; $i++) {
    Write-Host ("[{0}] {1}  ({2})" -f $i, $profiles[$i].InterfaceAlias, $profiles[$i].NetworkCategory)
  }
  $pick = Read-Host 'Number to set Private'
  if ($pick -notmatch '^\d+$') { return }
  $idx = [int]$pick
  if ($idx -lt 0 -or $idx -ge $profiles.Count) { return }
  $p = $profiles[$idx]
  try {
    Set-NetConnectionProfile -InterfaceIndex $p.InterfaceIndex -NetworkCategory Private -ErrorAction Stop
    Write-Host ("Set Private: {0}" -f $p.InterfaceAlias) -ForegroundColor Green
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
  }
}

function Allow-Icmp {
  try {
    netsh advfirewall firewall delete rule name="ROS ICMP Allow IPv4" >$null 2>&1
    netsh advfirewall firewall add rule name="ROS ICMP Allow IPv4" protocol=icmpv4:8,any dir=in action=allow | Out-Null
    Write-Host 'Allowed inbound ICMP (ping) via Windows Firewall.' -ForegroundColor Green
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
  }
}

function Open-NdiAccessManager {
  $candidates = @(
    "${env:ProgramFiles}\NDI\NDI 6 Tools\Access Manager\Access Manager.exe",
    "${env:ProgramFiles}\NDI\NDI 5 Tools\Access Manager\Access Manager.exe",
    "${env:ProgramFiles(x86)}\NDI\NDI 6 Tools\Access Manager\Access Manager.exe"
  )
  foreach ($exe in $candidates) {
    if (Test-Path $exe) {
      Start-Process $exe
      Write-Host "Opened: $exe" -ForegroundColor Green
      Write-Host 'Advanced → pick only your show VLAN NIC (or Auto). Groups = Public. Then restart Screen Capture / WebLinked.'
      return
    }
  }
  Write-Host 'NDI Access Manager not found. Install NDI Tools from https://ndi.video/tools' -ForegroundColor Yellow
}

Show-Adapters

while ($true) {
  Write-Host ''
  Write-Host '=== ROS NDI / Network menu ===' -ForegroundColor Cyan
  Write-Host '1) Set ALL adapters to Private'
  Write-Host '2) Set ONE adapter to Private'
  Write-Host '3) Allow ping (ICMP) through Windows Firewall'
  Write-Host '4) Ping another PC on the VLAN'
  Write-Host '5) Open NDI Access Manager'
  Write-Host '6) Refresh adapter list'
  Write-Host '7) Exit'
  $choice = Read-Host 'Choice'

  switch ($choice) {
    '1' { Set-AllPrivate; Show-Adapters }
    '2' { Set-OnePrivate; Show-Adapters }
    '3' { Allow-Icmp }
    '4' {
      $target = Read-Host 'Other PC IP (e.g. 172.165.4.132)'
      if ($target) {
        $src = Read-Host 'Optional: this PC source IP to force (blank = default)'
        if ($src) { ping -n 4 -S $src $target } else { ping -n 4 $target }
      }
    }
    '5' { Open-NdiAccessManager }
    '6' { Show-Adapters }
    '7' { break }
    default { Write-Host 'Pick 1-7' }
  }
}

Write-Host ''
Write-Host 'Done. For NDI: same subnet, ping works both ways, Access Manager Public, restart Screen Capture.' -ForegroundColor Cyan
