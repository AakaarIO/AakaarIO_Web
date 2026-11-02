<#
.SYNOPSIS
  Shows what is running and checks it answers; -Public also checks the live domains.
#>
[CmdletBinding()]
param([switch]$Public)
. (Join-Path $PSScriptRoot 'lib.ps1')

$cfg = Get-DeployConfig
$checks = @(
    @{ n = 'api (local)'; u = "http://$($cfg.Bind):$($cfg.ApiPort)/api/status" },
    @{ n = 'web (local)'; u = "http://$($cfg.Bind):$($cfg.WebPort)/" },
    @{ n = 'web -> api (local)'; u = "http://$($cfg.Bind):$($cfg.WebPort)/api/status" }
)
if ($Public) {
    $checks += @{ n = 'web (public)'; u = "$($cfg.PublicUrl.TrimEnd('/'))/" }
    $checks += @{ n = 'api (public)'; u = "$($cfg.ApiUrl.TrimEnd('/'))/api/status" }
}
foreach ($name in 'api', 'web', 'tunnel') {
    $id = Get-ServicePid $name
    Write-Log ("{0,-7} {1}" -f $name, $(if ($id) { "running (PID $id)" } else { 'stopped' })) -Component status
}
$bad = 0
foreach ($c in $checks) {
    try {
        $r = Invoke-WebRequest -Uri $c.u -UseBasicParsing -TimeoutSec 8
        Write-Log ("{0,-20} {1} {2}" -f $c.n, $r.StatusCode, $c.u) -Level OK -Component status
    } catch {
        $bad++
        Write-Log ("{0,-20} FAIL {1} ({2})" -f $c.n, $c.u, $_.Exception.Message) -Level ERROR -Component status
    }
}
exit [int]($bad -gt 0)
