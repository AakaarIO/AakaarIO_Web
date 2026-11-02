<#
.SYNOPSIS
  Installs the API's locked dependencies into API-Server\.venv and migrates the database.
.DESCRIPTION
  Uses uv with uv.lock (--frozen: exactly the tested versions, no dev tools).
  Checks that API-Server\.env exists and is a production file, without printing values.
#>
[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'lib.ps1')

try {
    $uv = (Get-Command uv -ErrorAction SilentlyContinue).Source
    if (-not $uv) {
        $cand = Join-Path $env:APPDATA 'Python\Python313\Scripts\uv.exe'
        if (Test-Path $cand) { $uv = $cand } else { throw "uv not found. Install it: py -3.13 -m pip install --user uv" }
    }
    $envFile = Join-Path $ApiDir '.env'
    if (-not (Test-Path $envFile)) { throw "Missing $envFile. Copy deploy\windows\api.env.production.example to it and fill it in." }
    if ((Get-DotEnvValue $envFile 'ENVIRONMENT') -ne 'production') { throw "API-Server\.env must set ENVIRONMENT=production for public hosting." }
    $sk = Get-DotEnvValue $envFile 'SECRET_KEY'
    if (-not $sk -or $sk.Length -lt 32) { throw "API-Server\.env needs SECRET_KEY of at least 32 random characters." }

    Write-Log "Installing locked API dependencies (uv sync --frozen --no-dev)" -Component backend
    Push-Location $ApiDir
    try {
        & $uv sync --frozen --no-dev
        if ($LASTEXITCODE -ne 0) { throw "uv sync failed ($LASTEXITCODE)" }
        Write-Log "Applying database migrations" -Component backend
        & (Join-Path $ApiDir '.venv\Scripts\python.exe') -m app.core.migrate
        if ($LASTEXITCODE -ne 0) { throw "migration failed ($LASTEXITCODE)" }
    } finally { Pop-Location }
    Write-Log "Backend ready" -Level OK -Component backend
} catch {
    Write-Log $_.Exception.Message -Level ERROR -Component backend
    exit 1
}
