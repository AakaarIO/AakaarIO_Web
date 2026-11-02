<#
.SYNOPSIS
  Serves the built web app with Caddy on 127.0.0.1 (and proxies /api to the backend).
.PARAMETER Foreground
  Run in this console instead of in the background (Ctrl+C stops it).
#>
[CmdletBinding()]
param([switch]$Foreground)
. (Join-Path $PSScriptRoot 'lib.ps1')

try {
    $cfg = Get-DeployConfig
    $caddy = Find-Tool 'caddy' @((Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\caddy.exe'))
    if (-not $caddy) { throw "Caddy not found. Install it: winget install --id CaddyServer.Caddy -e" }
    $dist = Join-Path $UiDir 'dist'
    if (-not (Test-Path (Join-Path $dist 'index.html'))) { throw "No build in UI-Server\dist. Run build-frontend.ps1 first." }
    if (-not (Test-PortFree $cfg.WebPort)) { throw "Port $($cfg.WebPort) is already in use (the dev server?)." }

    $env:AAKAARIO_BIND = $cfg.Bind
    $env:AAKAARIO_WEB_PORT = "$($cfg.WebPort)"
    $env:AAKAARIO_API_PORT = "$($cfg.ApiPort)"
    $env:AAKAARIO_DIST = $dist
    $env:AAKAARIO_CANONICAL_HOST = if ($cfg.ContainsKey('CanonicalHost')) { [string]$cfg.CanonicalHost } else { '' }
    $caddyfile = Join-Path $PSScriptRoot 'Caddyfile'
    $rc = Invoke-Native $caddy @('validate', '--config', $caddyfile, '--adapter', 'caddyfile') 'caddy-validate'
    if ($rc -ne 0) { throw "Caddyfile is invalid. See logs\caddy-validate.log." }

    $cArgs = @('run', '--config', $caddyfile, '--adapter', 'caddyfile')
    Write-Log "Serving web app on http://$($cfg.Bind):$($cfg.WebPort)" -Component frontend
    if ($Foreground) { & $caddy @cArgs; exit $LASTEXITCODE }
    $p = Start-Service2 -Name 'web' -FilePath $caddy -Arguments $cArgs -WorkingDirectory $Root
    if (-not (Wait-Http "http://$($cfg.Bind):$($cfg.WebPort)/" 30)) { throw "Web server did not answer in 30 s. See logs\web.err.log." }
    Write-Log "Web app up (PID $($p.Id)). Logs: logs\web.out.log, logs\web.err.log" -Level OK -Component frontend
    exit 0
} catch {
    Write-Log $_.Exception.Message -Level ERROR -Component frontend
    exit 1
}
