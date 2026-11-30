$ErrorActionPreference = 'Continue'
. "$PSScriptRoot\_lib.ps1"

$ApiBase = 'https://ros-50-production.up.railway.app'
$Health = "$ApiBase/health"
$Calendar = "$ApiBase/api/calendar-events"

Write-Host ''
Write-Host '=== Companion / Railway diagnose ==='
Write-Host ("PC: {0}" -f $env:COMPUTERNAME)
Write-Host ("Time: {0:u}" -f (Get-Date).ToUniversalTime())
Write-Host ''

Write-Host '--- DNS ---'
try {
  Resolve-DnsName 'ros-50-production.up.railway.app' -ErrorAction Stop |
    Where-Object { $_.Type -eq 'A' -or $_.Type -eq 'AAAA' } |
    ForEach-Object { Write-Host ("  {0} {1}" -f $_.Type, $_.IPAddress) }
} catch {
  Write-Host ("  DNS FAILED: {0}" -f $_.Exception.Message) -ForegroundColor Red
}

Write-Host ''
Write-Host '--- Browser-stack HTTPS (PowerShell) ---'
try {
  $r = Invoke-WebRequest -Uri $Health -UseBasicParsing -TimeoutSec 20
  Write-Host ("  /health -> {0}" -f $r.StatusCode) -ForegroundColor Green
} catch {
  Write-Host ("  /health FAILED: {0}" -f $_.Exception.Message) -ForegroundColor Red
}

Write-Host ''
Write-Host '--- Node fetch (same engine Companion modules use) ---'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host '  node.exe not on PATH — skip (Companion still has its own Node).'
} else {
  # argv[0]=node argv[1]=script argv[2]=url  (NOT argv[1] — that caused false "unknown scheme")
  $script = @'
const url = process.argv[2];
if (!url || !/^https?:\/\//i.test(url)) {
  console.log('FAIL bad-url', JSON.stringify(url || ''));
  console.log('cause.message', 'diagnose script expected https URL as argv[2]');
  process.exit(2);
}
console.log('url', url);
fetch(url)
  .then(async (r) => {
    const t = await r.text();
    console.log('OK', r.status, t.slice(0, 120).replace(/\n/g, ' '));
  })
  .catch((e) => {
    const c = e.cause || {};
    console.log('FAIL', e.message);
    console.log('cause.message', c.message || '');
    console.log('cause.code', c.code || '');
    console.log('cause.errno', c.errno || '');
    console.log('cause.syscall', c.syscall || '');
    console.log('cause.hostname', c.hostname || '');
  });
'@
  $tmp = Join-Path $env:TEMP 'ros-companion-diagnose-fetch.js'
  Set-Content -LiteralPath $tmp -Value $script -Encoding ASCII
  Write-Host '  fetch /health (verify TLS ON):'
  & node --input-type=commonjs $tmp "$Health"
  Write-Host '  fetch /health (NODE_TLS_REJECT_UNAUTHORIZED=0):'
  $env:NODE_TLS_REJECT_UNAUTHORIZED = '0'
  & node --input-type=commonjs $tmp "$Health"
  Remove-Item Env:NODE_TLS_REJECT_UNAUTHORIZED -ErrorAction SilentlyContinue
  Write-Host '  fetch /api/calendar-events with TLS verify OFF (expect HTTP 401 = API reachable):'
  $env:NODE_TLS_REJECT_UNAUTHORIZED = '0'
  & node --input-type=commonjs $tmp "$Calendar"
  Remove-Item Env:NODE_TLS_REJECT_UNAUTHORIZED -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host '--- Companion process ---'
$procs = @(Get-Process -Name Companion -ErrorAction SilentlyContinue)
if ($procs.Count -eq 0) {
  Write-Host '  Companion is not running.'
} else {
  foreach ($p in $procs) {
    Write-Host ("  running pid={0} path={1}" -f $p.Id, $p.Path)
  }
  Write-Host '  If you ran the TLS bat while Companion was already open, TLS env was ignored.'
  Write-Host '  Re-download the fix pack and run 1-start-companion-tls-fix.bat (it now kills Companion first).'
}

Write-Host ''
Write-Host '--- How to read this ---'
Write-Host '  PowerShell /health 200 = this PC can reach Railway (network OK).'
Write-Host '  PowerShell OK + Node FAIL with certificate/UNABLE_TO_VERIFY -> TLS/Umbrella; use 1-start-companion-tls-fix.bat'
Write-Host '  PowerShell OK + Node FAIL with ENOTFOUND/ETIMEDOUT/ECONNRESET -> firewall/DNS/proxy blocking Node'
Write-Host '  PowerShell OK + Node OK (401 on calendar-events) -> paste Integration API token in Companion'
Write-Host '  Both FAIL -> this PC cannot reach Railway (network/VPN/firewall)'
Write-Host '  Several Companion.exe rows is normal for Electron — only a problem if TLS bat did not relaunch.'
Write-Host ''
Write-Host 'Done. Copy this window text if you need help.'
pause
