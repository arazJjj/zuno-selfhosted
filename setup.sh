#!/usr/bin/env bash
# Zuno one-command setup for Linux and macOS.
#   ./setup.sh                      ask for the address (default: zunochat.cv)
#   ./setup.sh zunochat.cv          use this address (or: DOMAIN=zunochat.cv ./setup.sh)
#   ./setup.sh 5.6.7.8.sslip.io     fallback address when the domain is not ready
#   ./setup.sh localhost            test on this computer only
#   ./setup.sh --logo chat          use the chat-bubble logo instead of the default (clyde)
#   ./setup.sh -y                   no questions, keep saved/default answers
# Based on Stoat (stoat.chat) self-hosted, AGPL-3.0.
set -euo pipefail
cd "$(dirname "$0")"

DOMAIN_ARG=""; LOGO_ARG=""; YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --logo) LOGO_ARG="${2:-}"; shift 2 ;;
    --logo=*) LOGO_ARG="${1#*=}"; shift ;;
    -y|--yes) YES=1; shift ;;
    -h|--help) sed -n 2,9p "$0"; exit 0 ;;
    *) DOMAIN_ARG="$1"; shift ;;
  esac
done

say() { printf '\033[1;36m%s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m%s\033[0m\n' "$*"; }

say "== Zuno setup =="

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed. Install Docker first (see README.md), then run ./setup.sh again."; exit 1
fi
if docker compose version >/dev/null 2>&1; then DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then DC="docker-compose"
else echo "Docker Compose is missing. Install Docker Compose v2, then run again."; exit 1; fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is installed but not running (or you need sudo). Start Docker and run again."; exit 1
fi

# 2. Memory note
if [ -r /proc/meminfo ]; then
  avail_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
  if [ "${avail_mb:-0}" -lt 2048 ]; then
    warn "Warning: only ${avail_mb} MB RAM free. Zuno needs at least 2 GB free (building the web app needs ~4 GB the first time). Add swap or close programs."
  fi
else
  warn "Note: Zuno needs at least 2 GB of free RAM (about 4 GB while building the first time)."
fi

# 3. Settings (.env)
touch .env
getenv() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
setenv() { if grep -qE "^$1=" .env; then sed -i.bak "s|^$1=.*|$1=$2|" .env && rm -f .env.bak; else echo "$1=$2" >> .env; fi; }

DEFAULT_DOMAIN="zunochat.cv"
SAVED="$(getenv DOMAIN)"; SAVED="${SAVED:-$(getenv ZUNO_DOMAIN)}"
DOMAIN="${DOMAIN_ARG:-${DOMAIN:-$SAVED}}"
if [ -z "$DOMAIN_ARG" ] && [ "$YES" -eq 0 ] && [ -t 0 ]; then
  PUBIP=$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -fsS --max-time 5 https://icanhazip.com 2>/dev/null || true)
  PUBIP=$(echo "$PUBIP" | tr -d '[:space:]')
  echo
  echo "Which address will people open?"
  echo "  - zunochat.cv               (default) needs its DNS A record pointing to ${PUBIP:-your public IP}"
  echo "  - ${PUBIP:-<public-ip>}.sslip.io   fallback if the domain is not ready (free https, no DNS needed)"
  echo "  - localhost                 only this computer (quick test)"
  read -rp "Address [${DOMAIN:-$DEFAULT_DOMAIN}]: " ans
  DOMAIN="${ans:-${DOMAIN:-$DEFAULT_DOMAIN}}"
fi
DOMAIN="${DOMAIN:-$DEFAULT_DOMAIN}"

LOGO="${LOGO_ARG:-${LOGO:-$(getenv LOGO)}}"; LOGO="${LOGO:-clyde}"
case "$LOGO" in clyde|chat) ;; *) echo "LOGO must be clyde or chat"; exit 1 ;; esac

sed -i.bak '/^ZUNO_DOMAIN=/d' .env && rm -f .env.bak
setenv DOMAIN "$DOMAIN"
setenv LOGO "$LOGO"
[ -n "$(getenv ZUNO_VIDEO)" ] || setenv ZUNO_VIDEO yes

# 4. Secrets + config (Node on the host, or inside a container)
if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 18 ? 1 : 0)'; then
  node scripts/generate-config.mjs "$DOMAIN"
else
  docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/work -w /work docker.io/library/node:24-alpine \
    node scripts/generate-config.mjs "$DOMAIN"
fi

# 5. Start
mkdir -p data
say "Building the Zuno web app and starting everything. The first time takes 5-20 minutes..."
$DC up -d --build

URL=$(grep -E '^app = ' Revolt.toml | cut -d'"' -f2)
echo
say "Zuno is starting at: $URL"
echo "Give it 1-2 minutes, then open that address and create your account."
echo "See status:  $DC ps      Logs:  $DC logs -f"
