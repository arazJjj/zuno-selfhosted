# Zuno one-command setup for Windows (Docker Desktop).
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1
#   (default address: zunochat.cv)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Domain zunochat.cv
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Domain 5.6.7.8.sslip.io   (fallback)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Domain localhost          (test)
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Logo chat
# Based on Stoat (stoat.chat) self-hosted, AGPL-3.0.
param(
  [string]$Domain = "",
  [ValidateSet("", "clyde", "chat")][string]$Logo = "",
  [switch]$Yes
)
$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

function Say($t) { Write-Host $t -ForegroundColor Cyan }
function Warn($t) { Write-Host $t -ForegroundColor Yellow }

Say "== Zuno setup =="

# 1. Docker
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host "Docker is not installed. Install Docker Desktop first (see README.md), then run this again."; exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) { Write-Host "Docker Desktop is not running. Open Docker Desktop, wait until it says 'running', then run this again."; exit 1 }
docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Write-Host "Docker Compose v2 is missing. Update Docker Desktop."; exit 1 }

# 2. Memory note
try {
  $freeMB = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)
  if ($freeMB -lt 2048) { Warn "Warning: only $freeMB MB RAM free. Zuno needs at least 2 GB free (about 4 GB while building the first time). In Docker Desktop > Settings > Resources, give Docker 4 GB or more." }
} catch { Warn "Note: Zuno needs at least 2 GB of free RAM (about 4 GB while building the first time)." }

# 3. Settings (.env)
if (-not (Test-Path .env)) { New-Item -ItemType File .env | Out-Null }
function Get-EnvVal($k) {
  $l = Get-Content .env | Where-Object { $_ -match "^$k=" } | Select-Object -Last 1
  if ($l) { return $l.Substring($k.Length + 1) } else { return "" }
}
function Set-EnvVal($k, $v) {
  $lines = @(Get-Content .env)
  if ($lines | Where-Object { $_ -match "^$k=" }) { $lines = $lines | ForEach-Object { if ($_ -match "^$k=") { "$k=$v" } else { $_ } } }
  else { $lines += "$k=$v" }
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot ".env"), (($lines -join "`n") + "`n"))
}

$DefaultDomain = "zunochat.cv"
$saved = Get-EnvVal "DOMAIN"
if (-not $saved) { $saved = Get-EnvVal "ZUNO_DOMAIN" }
if (-not $Domain -and $env:DOMAIN) { $Domain = $env:DOMAIN }
if (-not $Domain) {
  $Domain = $saved
  if (-not $Yes) {
    $pub = ""
    try { $pub = (Invoke-RestMethod -Uri "https://api.ipify.org" -TimeoutSec 5).ToString().Trim() } catch {}
    Write-Host ""
    Write-Host "Which address will people open?"
    $ipText = if ($pub) { $pub } else { "<public-ip>" }
    Write-Host "  - zunochat.cv               (default) needs its DNS A record pointing to $ipText"
    Write-Host "  - $ipText.sslip.io   fallback if the domain is not ready (free https, no DNS needed)"
    Write-Host "  - localhost                 only this computer (quick test)"
    $def = if ($saved) { $saved } else { $DefaultDomain }
    $ans = Read-Host "Address [$def]"
    $Domain = if ($ans) { $ans } else { $def }
  }
}
if (-not $Domain) { $Domain = $DefaultDomain }

if (-not $Logo) { $Logo = $env:LOGO }
if (-not $Logo) { $Logo = Get-EnvVal "LOGO" }
if (-not $Logo) { $Logo = "clyde" }
if ($Logo -notin @("clyde", "chat")) { Write-Host "Logo must be clyde or chat"; exit 1 }

$kept = @(Get-Content .env | Where-Object { $_ -notmatch "^ZUNO_DOMAIN=" })
[IO.File]::WriteAllText((Join-Path $PSScriptRoot ".env"), (($kept -join "`n") + "`n"))
Set-EnvVal "DOMAIN" $Domain
Set-EnvVal "LOGO" $Logo
if (-not (Get-EnvVal "ZUNO_VIDEO")) { Set-EnvVal "ZUNO_VIDEO" "yes" }

# 4. Secrets + config (Node on the PC, or inside a container)
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  node scripts/generate-config.mjs $Domain
} else {
  docker run --rm -v "${PSScriptRoot}:/work" -w /work docker.io/library/node:24-alpine node scripts/generate-config.mjs $Domain
}
if ($LASTEXITCODE -ne 0) { Write-Host "Config step failed."; exit 1 }

# 5. Start
New-Item -ItemType Directory -Force data | Out-Null
Say "Building the Zuno web app and starting everything. The first time takes 5-20 minutes..."
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Write-Host "docker compose failed. See the messages above."; exit 1 }

$url = (Select-String -Path Revolt.toml -Pattern '^app = "(.*)"').Matches[0].Groups[1].Value
Write-Host ""
Say "Zuno is starting at: $url"
Write-Host "Give it 1-2 minutes, then open that address and create your account."
Write-Host "See status:  docker compose ps      Logs:  docker compose logs -f"
