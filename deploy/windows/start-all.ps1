<#
.SYNOPSIS
  Starts the backend and the web app; the tunnel only with -WithTunnel -Approved.
#>
[CmdletBinding()]
param([switch]$WithTunnel, [switch]$Approved)
. (Join-Path $PSScriptRoot 'lib.ps1')

& (Join-Path $PSScriptRoot 'start-backend.ps1')
if ($LASTEXITCODE -ne 0) { Write-Log "Stopped: the backend did not start." -Level ERROR; exit 1 }
& (Join-Path $PSScriptRoot 'start-frontend.ps1')
if ($LASTEXITCODE -ne 0) { Write-Log "Stopped: the web app did not start." -Level ERROR; & (Join-Path $PSScriptRoot 'stop-all.ps1'); exit 1 }
if ($WithTunnel) {
    & (Join-Path $PSScriptRoot 'start-tunnel.ps1') -Approved:$Approved
    if ($LASTEXITCODE -ne 0) { Write-Log "The tunnel did not start; the app is running locally only." -Level WARN; exit 1 }
}
& (Join-Path $PSScriptRoot 'status.ps1')
