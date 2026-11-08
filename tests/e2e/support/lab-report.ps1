# Offline lab numbers for the v2.1 report (no browser, no server):
#   powershell -File tests/e2e/support/lab-report.ps1
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..")
$dir = 'docs/qa/2026-11-07-v2/v21'
New-Item -ItemType Directory -Force $dir | Out-Null
$out = "$dir/sim-lab.txt"
Remove-Item $out -ErrorAction SilentlyContinue
$cfgs = @(
  '2 600 8 1100 1 0 0 0 0',
  '2 600 15 1100 1 0 0 15 0.4',
  '2 600 15 1100 2 0 0 30 0.5',
  '2 600 20 1100 3 0 0 30 0.5',
  '3 600 15 1100 3 0 0.3 15 0.4',
  '4 600 15 1100 3 0 0.3 15 0.4'
)
Add-Content $out 'columns: phones seconds lagTicks swipeSpeed seed miss awayProb angleNoiseDeg speedNoise  (lag 8 ticks = 133 ms, 15 = 250 ms)'
foreach ($cfg in $cfgs) {
  Add-Content $out "=== $cfg"
  $r = & node node_modules/tsx/dist/cli.mjs tests/e2e/support/sim-lab.ts @($cfg -split ' ') 2>&1
  foreach ($l in $r) { if ($l -match '"rallies"|meanHits|maxHits|zeroHit|"p\d"|"hit"|"wall"|"net"') { Add-Content $out $l.ToString().Trim() } }
}
& node node_modules/tsx/dist/cli.mjs tests/e2e/support/hit-window-lab.ts *> "$dir/hit-window-lab.txt"
