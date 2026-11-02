# Shared helpers for the Windows self-hosting scripts. Dot-sourced, never run.
# Everything is relative to the checkout these scripts live in.

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Root   = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script:ApiDir = Join-Path $Root 'API-Server'
$script:UiDir  = Join-Path $Root 'UI-Server'
$script:LogDir = Join-Path $Root 'logs'
$script:RunDir = Join-Path $LogDir 'run'
New-Item -ItemType Directory -Force -Path $LogDir, $RunDir | Out-Null

function Write-Log {
    param([Parameter(Mandatory)][string]$Message, [ValidateSet('INFO', 'WARN', 'ERROR', 'OK')][string]$Level = 'INFO', [string]$Component = 'deploy')
    $line = '{0} [{1}] {2}: {3}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Component, $Message
    $color = @{ INFO = 'Gray'; WARN = 'Yellow'; ERROR = 'Red'; OK = 'Green' }[$Level]
    Write-Host $line -ForegroundColor $color
    Add-Content -Path (Join-Path $LogDir 'deploy.log') -Value $line -Encoding utf8
}

# deploy\windows\config.ps1 (git-ignored) returns a hashtable; see config.example.ps1.
function Get-DeployConfig {
    $path = Join-Path $PSScriptRoot 'config.ps1'
    if (-not (Test-Path $path)) {
        throw "Missing $path. Copy config.example.ps1 to config.ps1 and edit it."
    }
    $c = & $path
    foreach ($k in 'PublicUrl', 'ApiUrl', 'Bind', 'WebPort', 'ApiPort', 'ApiWorkers') {
        if (-not $c.ContainsKey($k) -or [string]::IsNullOrWhiteSpace([string]$c[$k])) { throw "config.ps1 is missing '$k'." }
    }
    if ($c.Bind -notin '127.0.0.1', '::1') { throw "Bind must be 127.0.0.1 (or ::1): only the tunnel reaches these ports, never the network." }
    return $c
}

# Runs an external program, appending all its output (stdout and stderr) to
# logs\<LogName>.log and echoing it. Windows PowerShell 5.1 turns a native
# program's stderr into errors, fatal under 'Stop'; npm and uv write progress
# there, so success is judged by the exit code alone. Returns the exit code.
function Invoke-Native {
    param([Parameter(Mandatory)][string]$FilePath, [string[]]$Arguments = @(), [Parameter(Mandatory)][string]$LogName)
    $log = Join-Path $LogDir "$LogName.log"
    Add-Content -Path $log -Value ("`n=== {0} {1} {2}" -f (Get-Date -Format 's'), $FilePath, ($Arguments -join ' ')) -Encoding utf8
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $FilePath @Arguments 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath $log -Append | Out-Host
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
}

# Path of a tool on PATH, else the first fallback that exists, else $null.
function Find-Tool([string]$Name, [string[]]$Fallback = @()) {
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
    foreach ($f in $Fallback) { if (Test-Path $f) { return $f } }
    return $null
}

function Test-PortFree([int]$Port) {
    -not (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

function Wait-Http {
    param([Parameter(Mandatory)][string]$Url, [int]$TimeoutSec = 60)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($r.StatusCode -lt 500) { return $true }
        } catch {
            if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -lt 500) { return $true }
        }
        Start-Sleep -Milliseconds 700
    }
    return $false
}

function Save-ServicePid([string]$Name, [int]$ProcessId) { Set-Content -Path (Join-Path $RunDir "$Name.pid") -Value $ProcessId -Encoding ascii }

function Get-ServicePid([string]$Name) {
    $f = Join-Path $RunDir "$Name.pid"
    if (-not (Test-Path $f)) { return $null }
    $id = [int](Get-Content $f -Raw)
    if (Get-Process -Id $id -ErrorAction SilentlyContinue) { return $id }
    Remove-Item $f -Force
    return $null
}

# Starts a service with no window, output to logs\<name>.out.log / .err.log,
# and records its PID so stop-all.ps1 can stop it (and its children).
function Start-Service2 {
    param([string]$Name, [string]$FilePath, [string[]]$Arguments, [string]$WorkingDirectory)
    if (Get-ServicePid $Name) { throw "$Name is already running (PID $(Get-ServicePid $Name)). Run stop-all.ps1 first." }
    $p = Start-Process -FilePath $FilePath -ArgumentList $Arguments -WorkingDirectory $WorkingDirectory -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $LogDir "$Name.out.log") -RedirectStandardError (Join-Path $LogDir "$Name.err.log")
    Save-ServicePid $Name $p.Id
    return $p
}

# Reads KEY=value from a dotenv file without printing values.
function Get-DotEnvValue([string]$Path, [string]$Key) {
    if (-not (Test-Path $Path)) { return $null }
    $line = Get-Content $Path | Where-Object { $_ -match "^\s*$Key\s*=" } | Select-Object -Last 1
    if (-not $line) { return $null }
    return ($line -replace "^\s*$Key\s*=\s*", '').Trim().Trim('"').Trim("'")
}
