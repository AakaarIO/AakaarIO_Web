<#
.SYNOPSIS
  Starts the FastAPI backend with Uvicorn on 127.0.0.1 (production settings).
.PARAMETER Foreground
  Run in this console instead of in the background (Ctrl+C stops it).
#>
[CmdletBinding()]
param([switch]$Foreground)
. (Join-Path $PSScriptRoot 'lib.ps1')

try {
    $cfg = Get-DeployConfig
    $py = Join-Path $ApiDir '.venv\Scripts\python.exe'
    if (-not (Test-Path $py)) { throw "No API environment. Run setup-backend.ps1 first." }
    if ((Get-DotEnvValue (Join-Path $ApiDir '.env') 'ENVIRONMENT') -ne 'production') { throw "API-Server\.env is not a production file (ENVIRONMENT=production)." }
    if (-not (Test-PortFree $cfg.ApiPort)) { throw "Port $($cfg.ApiPort) is already in use (another API or the dev server)." }

    # Migrations run in setup-backend.ps1, once; the server must not race them.
    $env:DB_AUTO_MIGRATE = '0'
    $uvArgs = @('-m', 'uvicorn', 'app.cai:app', '--host', $cfg.Bind, '--port', "$($cfg.ApiPort)",
        '--workers', "$($cfg.ApiWorkers)", '--no-server-header', '--log-level', 'info')
    Write-Log "Starting API on http://$($cfg.Bind):$($cfg.ApiPort) ($($cfg.ApiWorkers) worker(s))" -Component backend

    if ($Foreground) {
        Push-Location $ApiDir
        try { & $py @uvArgs } finally { Pop-Location }
        exit $LASTEXITCODE
    }
    $p = Start-Service2 -Name 'api' -FilePath $py -Arguments $uvArgs -WorkingDirectory $ApiDir
    if (-not (Wait-Http "http://$($cfg.Bind):$($cfg.ApiPort)/api/status" 90)) {
        throw "API did not become healthy in 90 s. See logs\api.err.log."
    }
    Write-Log "API healthy (PID $($p.Id)). Logs: logs\api.out.log, logs\api.err.log" -Level OK -Component backend
    exit 0
} catch {
    Write-Log $_.Exception.Message -Level ERROR -Component backend
    exit 1
}
