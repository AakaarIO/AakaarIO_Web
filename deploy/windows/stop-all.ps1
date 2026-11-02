<#
.SYNOPSIS
  Stops the tunnel first (the app goes offline at once), then the web app and the API.
#>
[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'lib.ps1')

foreach ($name in 'tunnel', 'web', 'api') {
    $id = Get-ServicePid $name
    if (-not $id) { Write-Log "$name is not running" -Component stop; continue }
    # /T stops child processes too (uvicorn workers).
    & taskkill.exe /PID $id /T /F *> $null
    Remove-Item (Join-Path $RunDir "$name.pid") -Force -ErrorAction SilentlyContinue
    Write-Log "Stopped $name (PID $id)" -Level OK -Component stop
}
