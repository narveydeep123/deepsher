param(
  [switch]$Tunnel,
  [switch]$Local,
  [int]$Port = 3000
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host ""
Write-Host "  ==========================================" -ForegroundColor Cyan
Write-Host "    Deepu Sher - HD Video & Screen Sharing" -ForegroundColor Cyan
Write-Host "  ==========================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Error: Node.js is not installed or not on PATH." -ForegroundColor Red
  Write-Host "Install Node.js 20 LTS from https://nodejs.org/ and try again."
  exit 1
}

if (-not (Test-Path "node_modules")) {
  Write-Host "[1/3] Installing dependencies..." -ForegroundColor Yellow
  npm install
} else {
  Write-Host "[1/3] Dependencies already installed." -ForegroundColor Green
}

Write-Host "[2/3] Building frontend (dist/)..." -ForegroundColor Yellow
npm run build

$mode = "ask"
if ($Tunnel) { $mode = "tunnel" }
elseif ($Local) { $mode = "local" }

$env:PORT = "$Port"
Write-Host "[3/3] Starting Deepu Sher server on http://localhost:$Port ..." -ForegroundColor Yellow
$serverProc = Start-Process -FilePath "node" -ArgumentList "server/index.js" -PassThru -NoNewWindow

try {
  Start-Sleep -Seconds 2

  if ($mode -eq "ask") {
    $reply = Read-Host "Open a free Cloudflare HTTPS Quick Tunnel for sharing online? [y/N]"
    if ($reply -match "^[Yy]$") {
      $mode = "tunnel"
    } else {
      $mode = "local"
    }
  }

  if ($mode -eq "tunnel") {
    if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
      Write-Host ""
      Write-Host "Launching Cloudflare Quick Tunnel -> http://localhost:$Port" -ForegroundColor Cyan
      Write-Host "Copy the https://*.trycloudflare.com URL printed below and share it!" -ForegroundColor Green
      Write-Host "Press Ctrl+C to stop both server and tunnel." -ForegroundColor DarkGray
      Write-Host ""
      & cloudflared tunnel --url "http://localhost:$Port"
    } else {
      Write-Host ""
      Write-Host "Warning: 'cloudflared' is not installed." -ForegroundColor Yellow
      Write-Host "Install it with: winget install --id Cloudflare.cloudflared"
      Write-Host "Continuing locally at http://localhost:$Port (Press Ctrl+C to stop)."
      Wait-Process -Id $serverProc.Id
    }
  } else {
    Write-Host ""
    Write-Host "Deepu Sher is running locally at http://localhost:$Port" -ForegroundColor Green
    Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray
    Wait-Process -Id $serverProc.Id
  }
}
finally {
  if ($serverProc -and -not $serverProc.HasExited) {
    Write-Host "`nStopping Deepu Sher server..." -ForegroundColor Yellow
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }
}
