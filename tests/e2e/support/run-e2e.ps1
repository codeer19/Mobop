# Runs the Playwright suite with the output in a file and cleans up afterwards.
#   powershell -File tests/e2e/support/run-e2e.ps1 -Out docs/qa/2026-11-07-v2/run-1.txt [-SkipBuild] [spec filters...]
# The client is rebuilt (tests/e2e/.dist) unless -SkipBuild is given. E2E_SKIP_BUILD from the environment is ignored on purpose:
# a stale .dist once made the suite test an older client without any warning.
param(
  [Parameter(Mandatory = $true)][string]$Out,
  [switch]$SkipBuild,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$Specs
)
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..")
if ($SkipBuild) { $env:E2E_SKIP_BUILD = '1' } else { Remove-Item Env:E2E_SKIP_BUILD -ErrorAction SilentlyContinue }
$args2 = @('playwright', 'test', '--reporter=list') + $Specs
& npx @args2 *> $Out
$code = $LASTEXITCODE
"EXIT CODE: $code" | Add-Content $Out
# make sure no e2e server survives (ports 3917 / 3918 belong to this suite only)
Get-NetTCPConnection -State Listen -LocalPort 3917, 3918 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
exit $code
