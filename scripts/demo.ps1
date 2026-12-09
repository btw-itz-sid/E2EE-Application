param([switch]$Stop, [switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$demoRoot = Join-Path $projectRoot '.demo'
$statePath = Join-Path $demoRoot 'processes.json'
New-Item -ItemType Directory -Force $demoRoot | Out-Null
Set-Location -LiteralPath $projectRoot

function Stop-Demo {
    if (Test-Path -LiteralPath $statePath) {
        foreach ($entry in @(Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json)) {
            $ownedProcess = Get-Process -Id $entry.id -ErrorAction SilentlyContinue
            if ($ownedProcess -and $ownedProcess.StartTime.ToUniversalTime().ToString('o') -eq $entry.started) {
                Stop-Process -Id $entry.id -Force
            }
        }
        Remove-Item -LiteralPath $statePath
    }
    Remove-Item -LiteralPath (Join-Path $demoRoot 'url.txt') -ErrorAction SilentlyContinue
}

if ($Stop) { Stop-Demo; Write-Output 'Demo stopped.'; exit 0 }
if (Test-Path -LiteralPath $statePath) { throw 'A demo is already recorded. Run npm run demo:stop before restarting.' }

foreach ($port in @(3000, 4000)) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
    try { $listener.Start() } catch { throw "Port $port is in use. Stop the existing app before starting the demo." }
    finally { $listener.Stop() }
}

if (-not $SkipBuild) {
    & npm.cmd run prisma:generate
    if ($LASTEXITCODE -ne 0) { throw 'Prisma generation failed.' }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
}

$cloudflared = Join-Path $demoRoot 'cloudflared.exe'
if (-not (Test-Path -LiteralPath $cloudflared)) {
    Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $cloudflared
}

$script:demoProcesses = @()
function Start-DemoProcess($name, $executable, $processArguments) {
    $child = Start-Process -FilePath $executable -ArgumentList $processArguments -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $demoRoot "$name.stdout.log") -RedirectStandardError (Join-Path $demoRoot "$name.stderr.log") -PassThru
    $script:demoProcesses += @{ id = $child.Id; started = $child.StartTime.ToUniversalTime().ToString('o') }
    ConvertTo-Json -InputObject @($script:demoProcesses) | Set-Content -LiteralPath $statePath
    return $child
}

try {
    $tunnel = Start-DemoProcess 'tunnel' $cloudflared @('tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:3000', '--protocol', 'http2')
    $publicUrl = $null
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        $tunnel.Refresh()
        if ($tunnel.HasExited) { throw 'Tunnel exited. See .demo/tunnel.stderr.log.' }
        $logText = Get-Content (Join-Path $demoRoot 'tunnel.stderr.log') -Raw -ErrorAction SilentlyContinue
        if ($logText -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $publicUrl = $Matches[0]; break }
        Start-Sleep -Seconds 1
    }
    if (-not $publicUrl) { throw 'Tunnel URL was not received. See .demo/tunnel.stderr.log.' }

    $secretsPath = Join-Path $demoRoot 'secrets.json'
    if (-not (Test-Path -LiteralPath $secretsPath)) {
        $secrets = @{}
        foreach ($key in @('JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'TOTP_ENCRYPTION_KEY')) {
            $randomBytes = New-Object byte[] 32
            $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
            try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
            $secrets[$key] = ([BitConverter]::ToString($randomBytes)).Replace('-', '').ToLowerInvariant()
        }
        $secrets | ConvertTo-Json | Set-Content -LiteralPath $secretsPath
    }
    $demoEnvironment = @{
        NODE_ENV = 'production'; PORT = '4000'; USE_EMBEDDED_PG = 'true'
        EMBEDDED_PG_DIR = (Join-Path $demoRoot 'pglite'); BLOB_STORAGE_DIR = (Join-Path $demoRoot 'blobs')
        REDIS_URL = ''; S3_ENDPOINT = ''; S3_ACCESS_KEY_ID = ''; S3_SECRET_ACCESS_KEY = ''
        CLIENT_ORIGIN = $publicUrl; BACKEND_INTERNAL_URL = 'http://127.0.0.1:4000'; NEXT_PUBLIC_SOCKET_URL = ''
    }
    $secrets = Get-Content -LiteralPath $secretsPath -Raw | ConvertFrom-Json
    foreach ($key in @('JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'TOTP_ENCRYPTION_KEY')) { $demoEnvironment[$key] = $secrets.$key }
    foreach ($key in $demoEnvironment.Keys) { [Environment]::SetEnvironmentVariable($key, $demoEnvironment[$key], 'Process') }
    $nodePath = (Get-Command node.exe).Source
    $backend = Start-DemoProcess 'server' $nodePath @('apps/server/dist/index.js')
    $frontend = Start-DemoProcess 'web' $nodePath @('node_modules/next/dist/bin/next', 'start', 'apps/web', '-p', '3000', '-H', '127.0.0.1')
    $ready = $false
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        $backend.Refresh(); $frontend.Refresh()
        if ($backend.HasExited -or $frontend.HasExited) { throw 'An app process exited. Check .demo/*.stderr.log.' }
        try {
            $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2
            if ($health.status -eq 'ok') { $ready = $true; break }
        } catch { }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'App did not become healthy. Check .demo/*.stderr.log.' }
    Set-Content -LiteralPath (Join-Path $demoRoot 'url.txt') -Value $publicUrl
    Write-Output "Demo ready: $publicUrl"
    Write-Output 'Keep this computer awake and online. Stop with: npm run demo:stop'
} catch {
    Stop-Demo
    throw
}
