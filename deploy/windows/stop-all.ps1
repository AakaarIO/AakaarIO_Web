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
    # Through cmd so taskkill's stderr never becomes a PowerShell 5.1 error.
    & cmd.exe /c "taskkill /PID $id /T /F >nul 2>&1"
    Remove-Item (Join-Path $RunDir "$name.pid") -Force -ErrorAction SilentlyContinue
    if (Get-Process -Id $id -ErrorAction SilentlyContinue) {
        Write-Log "$name (PID $id) is still running" -Level ERROR -Component stop
    } else {
        Write-Log "Stopped $name (PID $id)" -Level OK -Component stop
    }
}
exit 0
