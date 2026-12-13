$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
  node node_modules/typescript/bin/tsc -p tsconfig.smoke.json
  if ($LASTEXITCODE -ne 0) { throw 'Smoke test compilation failed' }
  $electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
  $status = Join-Path $root '.dev-profile\windows-test\status.txt'
  foreach ($phase in @('prepare', 'verify')) {
    $process = Start-Process -FilePath $electron -WindowStyle Hidden -WorkingDirectory $root -ArgumentList @('.dev-profile/smoke/tests/windows-smoke.js', "--$phase") -PassThru
    if (-not $process.WaitForExit(45000)) {
      $process.Kill()
      throw "Windows test timed out during $phase"
    }
    $result = Get-Content -LiteralPath $status -Raw
    $expected = if ($phase -eq 'prepare') { 'PREPARED' } else { 'PASS' }
    if ($process.ExitCode -ne 0 -or $result -ne $expected) { throw "Windows test failed during $phase" }
    Write-Output "Windows safeStorage $phase $result"
  }
} finally { Pop-Location }
