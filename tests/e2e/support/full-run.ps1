# Runs the whole suite against the current tests/e2e/.dist build, output in a file.
#   powershell -File tests/e2e/support/full-run.ps1 -Out docs/qa/2026-11-07-v2/v21/full-run-1.txt
param([Parameter(Mandatory = $true)][string]$Out)
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..")
$env:E2E_SKIP_BUILD = '1'
New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
npx playwright test --reporter=list *> $Out
"EXIT CODE: $LASTEXITCODE" | Add-Content $Out
Get-NetTCPConnection -State Listen -LocalPort 3917, 3918, 3919 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
