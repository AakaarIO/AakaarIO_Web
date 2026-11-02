<#
.SYNOPSIS
  Builds the production web app (Next.js static export) into UI-Server\dist.
.DESCRIPTION
  The API address is baked into the build, so rebuild after changing ApiUrl.
  Uses UI-Server\.env.production.local (git-ignored), made from .env.example,
  for the endpoint paths; the API base comes from config.ps1.
#>
[CmdletBinding()]
param([switch]$SkipInstall)
. (Join-Path $PSScriptRoot 'lib.ps1')

try {
    $cfg = Get-DeployConfig
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw "npm not found. Install Node.js 22 LTS." }
    $api = $cfg.ApiUrl.TrimEnd('/')
    if ($api -notmatch '^https://') { Write-Log "ApiUrl is not HTTPS ($api): fine for a local test, not for public use." -Level WARN -Component frontend }

    Push-Location $UiDir
    try {
        if (-not $SkipInstall) {
            Write-Log "Installing locked UI dependencies (npm ci)" -Component frontend
            npm ci --no-audit --no-fund --loglevel=error
            if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE)" }
        }
        # Endpoint paths from .env.example; the base URL from config.ps1. A process
        # variable beats every .env file, including a developer's .env.local.
        Copy-Item '.env.example' '.env.production.local' -Force
        $env:NEXT_PUBLIC_API_BASE_URL = $api
        $env:NEXT_TELEMETRY_DISABLED = '1'
        Write-Log "Building for API $api" -Component frontend
        npx next build
        if ($LASTEXITCODE -ne 0) { throw "next build failed ($LASTEXITCODE)" }
        if (-not (Test-Path 'dist\index.html')) { throw "Build finished but dist\index.html is missing." }
        $stamp = @{ builtAt = (Get-Date).ToString('o'); apiUrl = $api; commit = (git -C $Root rev-parse --short HEAD) } | ConvertTo-Json
        Set-Content -Path 'dist\build-info.json' -Value $stamp -Encoding utf8
    } finally {
        Remove-Item Env:NEXT_PUBLIC_API_BASE_URL -ErrorAction SilentlyContinue
        Pop-Location
    }
    Write-Log "Built UI-Server\dist" -Level OK -Component frontend
} catch {
    Write-Log $_.Exception.Message -Level ERROR -Component frontend
    exit 1
}
