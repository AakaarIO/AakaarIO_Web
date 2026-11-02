<#
.SYNOPSIS
  Connects the Cloudflare Tunnel, which makes the app reachable from the internet.
.PARAMETER Approved
  Required. Publishing is a deliberate step: pass -Approved only once the local
  checks in deploy\windows\README.md pass and the DNS records are in place.
#>
[CmdletBinding()]
param([switch]$Approved, [switch]$Foreground)
. (Join-Path $PSScriptRoot 'lib.ps1')

try {
    if (-not $Approved) { throw "Not started: this publishes the app. Re-run with -Approved once the local checklist passes." }
    $cfg = Get-DeployConfig
    $cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
    if (-not $cf) {
        $cand = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
        if (Test-Path $cand) { $cf = $cand } else { throw "cloudflared not found. Install it: winget install --id Cloudflare.cloudflared -e" }
    }
    $tc = $cfg.TunnelConfig
    if (-not (Test-Path $tc)) { throw "Tunnel config $tc not found. See deploy\windows\cloudflared\config.example.yml." }
    foreach ($svc in @(@{ n = 'api'; u = "http://$($cfg.Bind):$($cfg.ApiPort)/api/status" }, @{ n = 'web'; u = "http://$($cfg.Bind):$($cfg.WebPort)/" })) {
        if (-not (Wait-Http $svc.u 5)) { throw "The $($svc.n) service is not answering at $($svc.u). Start it first." }
    }
    & $cf tunnel --config $tc ingress validate *> (Join-Path $LogDir 'tunnel.validate.log')
    if ($LASTEXITCODE -ne 0) { throw "Tunnel ingress rules are invalid. See logs\tunnel.validate.log." }

    $tArgs = @('tunnel', '--no-autoupdate', '--config', $tc, 'run')
    Write-Log "Connecting the tunnel ($tc)" -Component tunnel
    if ($Foreground) { & $cf @tArgs; exit $LASTEXITCODE }
    $p = Start-Service2 -Name 'tunnel' -FilePath $cf -Arguments $tArgs -WorkingDirectory $Root
    Start-Sleep -Seconds 6
    if (-not (Get-Process -Id $p.Id -ErrorAction SilentlyContinue)) { throw "cloudflared exited. See logs\tunnel.err.log." }
    Write-Log "Tunnel running (PID $($p.Id)). Logs: logs\tunnel.err.log" -Level OK -Component tunnel
} catch {
    Write-Log $_.Exception.Message -Level ERROR -Component tunnel
    exit 1
}
