# Repeats a Playwright spec to measure its flake rate (uses the current tests/e2e/.dist build).
#   powershell -File tests/e2e/support/flake-loop.ps1 -Spec 02-cross-device-ball.spec.ts -Runs 8 -Out docs/qa/2026-11-07-v2/v21/flake-02.txt [-Grep "3 phones|4 phones"]
param(
  [Parameter(Mandatory = $true)][string]$Spec,
  [int]$Runs = 5,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Grep = ''
)
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..")
$env:E2E_SKIP_BUILD = '1'
New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
Remove-Item $Out -ErrorAction SilentlyContinue
$pass = 0
for ($i = 1; $i -le $Runs; $i++) {
  $a = @('playwright', 'test', $Spec, '--reporter=line')
  if ($Grep -ne '') { $a += @('-g', $Grep) }
  $r = & npx @a 2>&1
  $sum = ($r | Where-Object { $_ -match '^\s+\d+ (passed|failed|flaky)' }) -join ' | '
  $failed = $r | Where-Object { $_ -match '^\s+\d+\) ' }
  if (-not ($sum -match 'failed')) { $pass++ }
  Add-Content $Out "run $i : $sum"
  foreach ($f in $failed) { Add-Content $Out "    $f" }
  $clean = $r | Where-Object { $_ -notmatch 'WebServer' }
  for ($k = 0; $k -lt $clean.Count; $k++) { if ($clean[$k] -match '^\s+Error:') { Add-Content $Out ("      " + (($clean[$k..([Math]::Min($k + 3, $clean.Count - 1))] | ForEach-Object { $_.Trim() }) -join ' // ')) } }
}
Add-Content $Out "DONE: $pass of $Runs runs fully green"
Get-NetTCPConnection -State Listen -LocalPort 3917, 3918, 3919 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
