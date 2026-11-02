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
    $uv = Find-Tool 'uv' @((Join-Path $env:APPDATA 'Python\Python313\Scripts\uv.exe'))
    if (-not $uv) { throw "uv not found. Install it: py -3.13 -m pip install --user uv" }
    $envFile = Join-Path $ApiDir '.env'
    if (-not (Test-Path $envFile)) { throw "Missing $envFile. Copy deploy\windows\api.env.production.example to it and fill it in." }
    if ((Get-DotEnvValue $envFile 'ENVIRONMENT') -ne 'production') { throw "API-Server\.env must set ENVIRONMENT=production for public hosting." }
    $sk = Get-DotEnvValue $envFile 'SECRET_KEY'
    if (-not $sk -or $sk.Length -lt 32) { throw "API-Server\.env needs SECRET_KEY of at least 32 random characters." }

    Write-Log "Installing locked API dependencies (uv sync --frozen --no-dev)" -Component backend
    Push-Location $ApiDir
    try {
        $rc = Invoke-Native $uv @('sync', '--frozen', '--no-dev') 'setup-backend'
        if ($rc -ne 0) { throw "uv sync failed ($rc). See logs\setup-backend.log." }
        Write-Log "Applying database migrations" -Component backend
        $rc = Invoke-Native (Join-Path $ApiDir '.venv\Scripts\python.exe') @('-m', 'app.core.migrate') 'setup-backend'
        if ($rc -ne 0) { throw "migration failed ($rc). See logs\setup-backend.log." }
    } finally { Pop-Location }
    Write-Log "Backend ready" -Level OK -Component backend
    exit 0
} catch {
    Write-Log $_.Exception.Message -Level ERROR -Component backend
    exit 1
}
