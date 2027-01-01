#!/usr/bin/env bash
set -euo pipefail

# Deepu Sher — Local Runner + Optional Free Cloudflare Quick Tunnel
# Usage:
#   ./start-public.sh              # Build, start server, and prompt for tunnel
#   ./start-public.sh --tunnel     # Start server + Cloudflare Quick Tunnel automatically
#   ./start-public.sh --local      # Start locally only (no tunnel)
#   PORT=4000 ./start-public.sh    # Use a custom port

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${PORT:-3000}"
MODE="ask"
if [[ "${1:-}" == "--tunnel" ]]; then
  MODE="tunnel"
elif [[ "${1:-}" == "--local" ]]; then
  MODE="local"
fi

echo ""
echo "  =========================================="
echo "    Deepu Sher — HD Video & Screen Sharing"
echo "  =========================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is not installed or not on PATH."
  echo "Install Node.js 20 LTS from https://nodejs.org/ and try again."
  exit 1
fi

if [[ ! -d "node_modules" ]]; then
  echo "[1/3] Installing dependencies..."
  npm install
else
  echo "[1/3] Dependencies already installed."
fi

echo "[2/3] Building frontend (dist/)..."
npm run build

SERVER_PID=""
TUNNEL_PID=""

cleanup() {
  echo ""
  echo "Stopping Deepu Sher..."
  if [[ -n "$TUNNEL_PID" ]] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
    kill "$TUNNEL_PID" 2>/dev/null || true
  fi
  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "[3/3] Starting Deepu Sher server on http://localhost:${PORT} ..."
PORT="$PORT" node server/index.js &
SERVER_PID=$!

# Wait briefly for server to start listening
sleep 2

if [[ "$MODE" == "ask" ]]; then
  echo ""
  read -r -p "Open a free Cloudflare HTTPS Quick Tunnel for sharing online? [y/N]: " REPLY
  if [[ "$REPLY" =~ ^[Yy]$ ]]; then
    MODE="tunnel"
  else
    MODE="local"
  fi
fi

if [[ "$MODE" == "tunnel" ]]; then
  if command -v cloudflared >/dev/null 2>&1; then
    echo ""
    echo "Launching Cloudflare Quick Tunnel -> http://localhost:${PORT}"
    echo "Copy the https://*.trycloudflare.com URL shown below and share it!"
    echo "Press Ctrl+C to stop both server and tunnel."
    echo ""
    cloudflared tunnel --url "http://localhost:${PORT}" &
    TUNNEL_PID=$!
    wait "$TUNNEL_PID"
  else
    echo ""
    echo "Warning: 'cloudflared' is not installed."
    echo "Install it via:"
    echo "  macOS:  brew install cloudflared"
    echo "  Linux:  https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
    echo ""
    echo "Continuing locally at http://localhost:${PORT} (Press Ctrl+C to stop)."
    wait "$SERVER_PID"
  fi
else
  echo ""
  echo "Deepu Sher is running locally at http://localhost:${PORT}"
  echo "Press Ctrl+C to stop."
  wait "$SERVER_PID"
fi
