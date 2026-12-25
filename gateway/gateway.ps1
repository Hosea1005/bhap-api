<#
.SYNOPSIS
  Menjalankan API Gateway BHAP dengan Nginx langsung di Windows (tanpa Docker).

.DESCRIPTION
  Konfigurasi dibuat dari templates/default.conf.template -- berkas yang SAMA
  dengan versi Docker -- jadi aturan routing, rate limit, traceId, dan error
  JSON selalu identik. Jangan mengedit berkas di .nginx/conf secara manual:
  berkas itu ditimpa setiap start/reload.

  Nginx (versi dipatok) diunduh sekali dari nginx.org ke folder .nginx/.

.EXAMPLE
  .\gateway.cmd start     # unduh (sekali) + buat konfigurasi + jalankan
  .\gateway.cmd reload    # setelah mengubah template
  .\gateway.cmd status
  .\gateway.cmd logs      # ikuti log akses (JSON, ada traceId)
  .\gateway.cmd stop
#>
param(
    [Parameter(Position = 0)]
    [ValidateSet('start', 'stop', 'reload', 'status', 'logs', 'test')]
    [string]$Action = 'start'
)

$ErrorActionPreference = 'Stop'

# ---- Konfigurasi (boleh di-override lewat environment variable) ---------------
$NginxVersion = '1.27.5'
$GatewayPort  = if ($env:GATEWAY_PORT) { $env:GATEWAY_PORT } else { '8080' }
$AuthUpstream = if ($env:AUTH_UPSTREAM) { $env:AUTH_UPSTREAM } else { '127.0.0.1:3001' }
$ApiUpstream  = if ($env:API_UPSTREAM) { $env:API_UPSTREAM } else { '127.0.0.1:3000' }
$CorsOrigins  = if ($env:GATEWAY_CORS_ORIGINS) { $env:GATEWAY_CORS_ORIGINS } else { 'http://localhost:5173' }
$CorsRegex    = $env:GATEWAY_CORS_ORIGINS_REGEX
$TrustedProxy = if ($env:GATEWAY_TRUSTED_PROXY) { $env:GATEWAY_TRUSTED_PROXY } else { '127.0.0.1/32' }

# Padanan docker-entrypoint.d/15-cors-origins.envsh: daftar origin -> regex.
if (-not $CorsRegex) {
    $escaped = $CorsOrigins -split ',' |
        ForEach-Object { $_.Trim().TrimEnd('/') } |
        Where-Object { $_ } |
        ForEach-Object { [regex]::Escape($_) }
    $CorsRegex = '^(' + ($escaped -join '|') + ')$'
}

$Root     = $PSScriptRoot
$Prefix   = Join-Path $Root '.nginx'                      # runtime: biner, conf, logs, temp
$NginxDir = Join-Path $Prefix "nginx-$NginxVersion"
$NginxExe = Join-Path $NginxDir 'nginx.exe'
$Template = Join-Path $Root 'templates\default.conf.template'

# Nginx di Windows memakai -p <prefix>; path relatif di konfigurasi dihitung dari sini.
function Invoke-Nginx([string[]]$NginxArgs) {
    & $NginxExe -p "$Prefix/" -c 'conf/nginx.conf' @NginxArgs
}

function Install-Nginx {
    if (Test-Path $NginxExe) { return }
    New-Item -ItemType Directory -Force $Prefix | Out-Null
    $zip = Join-Path $Prefix "nginx-$NginxVersion.zip"
    $url = "https://nginx.org/download/nginx-$NginxVersion.zip"
    Write-Host "Mengunduh $url ..."
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
    # Bukan Expand-Archive: di Windows PowerShell 5.1 cmdlet itu bisa gagal
    # dengan "MethodCountCouldNotFindBest".
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (Test-Path $NginxDir) { Remove-Item $NginxDir -Recurse -Force }
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $Prefix)
    Remove-Item $zip
    Write-Host "Nginx $NginxVersion terpasang di $NginxDir"
}

function Write-Config {
    foreach ($dir in 'conf', 'logs', 'temp') {
        New-Item -ItemType Directory -Force (Join-Path $Prefix $dir) | Out-Null
    }

    # mime.types dibutuhkan include di nginx.conf.
    Copy-Item (Join-Path $NginxDir 'conf\mime.types') (Join-Path $Prefix 'conf\mime.types') -Force

    # Template yang sama dengan Docker; hanya bagian khusus platform yang diganti:
    # - variabel envsubst (${AUTH_UPSTREAM} dll) -> nilai di atas
    # - /dev/stdout & /dev/stderr tidak ada di Windows -> berkas di logs/
    # - port 80 di container -> GATEWAY_PORT
    $conf = Get-Content $Template -Raw
    $conf = $conf.Replace('${AUTH_UPSTREAM}', $AuthUpstream)
    $conf = $conf.Replace('${API_UPSTREAM}', $ApiUpstream)
    $conf = $conf.Replace('${GATEWAY_CORS_ORIGINS_REGEX}', $CorsRegex)
    $conf = $conf.Replace('${GATEWAY_TRUSTED_PROXY}', $TrustedProxy)
    $conf = $conf.Replace('access_log /dev/stdout gateway_json;', 'access_log logs/access.log gateway_json;')
    $conf = $conf.Replace('error_log  /dev/stderr warn;', 'error_log  logs/error.log warn;')
    $conf = $conf -replace 'listen 80 default_server;', "listen $GatewayPort default_server;"
    if ($conf -match '\$\{[A-Z_]+\}') {
        throw "Masih ada variabel template yang belum diganti: $($Matches[0])"
    }
    Set-Content -Path (Join-Path $Prefix 'conf\gateway.conf') -Value $conf -Encoding ascii

    # nginx.conf utama: padanan /etc/nginx/nginx.conf di image Docker.
    @"
# DIBUAT OTOMATIS oleh gateway.ps1 -- jangan diedit, ubah templates/default.conf.template.
worker_processes  1;
error_log  logs/error.log warn;
pid        logs/nginx.pid;

events {
    worker_connections  1024;
}

http {
    include       mime.types;
    default_type  application/octet-stream;
    sendfile      on;
    keepalive_timeout  65;

    client_body_temp_path temp/client_body;
    proxy_temp_path       temp/proxy;
    fastcgi_temp_path     temp/fastcgi;
    uwsgi_temp_path       temp/uwsgi;
    scgi_temp_path        temp/scgi;

    include gateway.conf;
}
"@ | Set-Content -Path (Join-Path $Prefix 'conf\nginx.conf') -Encoding ascii
}

function Get-NginxProcess {
    Get-Process -Name nginx -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path -like "$NginxDir*" }
}

function Test-Config {
    Invoke-Nginx @('-t')
    if ($LASTEXITCODE -ne 0) { throw 'Konfigurasi Nginx tidak valid (lihat pesan di atas).' }
}

switch ($Action) {
    'start' {
        if (Get-NginxProcess) { Write-Host 'Gateway sudah berjalan. Pakai "reload" untuk memuat ulang konfigurasi.'; break }
        Install-Nginx
        Write-Config
        Test-Config
        Start-Process -FilePath $NginxExe -ArgumentList @('-p', "$Prefix/", '-c', 'conf/nginx.conf') `
            -WorkingDirectory $NginxDir -WindowStyle Hidden
        Start-Sleep -Milliseconds 800
        if (-not (Get-NginxProcess)) { throw "Nginx gagal start. Lihat $Prefix\logs\error.log" }
        Write-Host "Gateway berjalan di http://localhost:$GatewayPort"
        Write-Host "  /api/v1/auth/** -> $AuthUpstream (auth)"
        Write-Host "  /api/v1/users/** -> $AuthUpstream (auth)"
        Write-Host "  /api/v1/**      -> $ApiUpstream (bhap-api)"
    }
    'reload' {
        Write-Config
        Test-Config
        Invoke-Nginx @('-s', 'reload')
        Write-Host 'Konfigurasi dimuat ulang.'
    }
    'stop' {
        if (-not (Get-NginxProcess)) { Write-Host 'Gateway tidak berjalan.'; break }
        Invoke-Nginx @('-s', 'quit')
        Start-Sleep -Milliseconds 800
        # Jaga-jaga kalau quit tidak dihiraukan (mis. pid file hilang).
        Get-NginxProcess | Stop-Process -Force -ErrorAction SilentlyContinue
        Write-Host 'Gateway berhenti.'
    }
    'status' {
        if (Get-NginxProcess) {
            Write-Host "Berjalan (http://localhost:$GatewayPort)"
            try {
                $health = Invoke-RestMethod "http://localhost:$GatewayPort/gateway/health" -TimeoutSec 3
                Write-Host "Health: $($health.data.status)"
            } catch { Write-Host "Health check gagal: $($_.Exception.Message)" }
        } else {
            Write-Host 'Tidak berjalan.'
        }
    }
    'logs' {
        Get-Content (Join-Path $Prefix 'logs\access.log') -Tail 20 -Wait
    }
    'test' {
        Install-Nginx
        Write-Config
        Test-Config
    }
}
