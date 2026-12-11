#!/bin/bash
# Starts Redis, LavinMQ (RabbitMQ-compatible), Zuno API, Zuno events and Caddy.
set -e
: "${APP_URL:?set APP_URL, e.g. https://zuno.onrender.com}"
: "${MONGODB_URI:?set MONGODB_URI to your MongoDB Atlas connection string}"
APP_URL="${APP_URL%/}"
WS_URL="$(echo "$APP_URL" | sed 's#^https://#wss://#; s#^http://#ws://#')"
HOST="$(echo "$APP_URL" | sed 's#^[a-z]*://##')"

cat > /Revolt.toml <<TOML
[database]
mongodb = "$MONGODB_URI"
redis = "redis://127.0.0.1:6379/"

[rabbit]
host = "127.0.0.1"
port = 5672
username = "guest"
password = "guest"

[hosts]
app = "$APP_URL"
api = "$APP_URL/api"
events = "$WS_URL/ws"
autumn = "$APP_URL/autumn"
january = "$APP_URL/january"
gifbox = "$APP_URL/gifbox"

[api.registration]
invite_only = false
TOML

# Web client: fill the placeholders baked into the build
rm -rf /srv/web && cp -r /srv/web-template /srv/web
find /srv/web -type f \( -name '*.js' -o -name '*.html' \) -exec sed -i \
  -e "s#__VITE_HOST__#$HOST#g" \
  -e "s#__VITE_API_URL__#$APP_URL/api#g" \
  -e "s#__VITE_WS_URL__#$WS_URL/ws#g" \
  -e "s#\"__VITE_MEDIA_URL__\"#void 0#g" \
  -e "s#\"__VITE_PROXY_URL__\"#void 0#g" \
  -e "s#\"__VITE_GIFBOX_URL__\"#void 0#g" \
  -e "s#\"__VITE_RNNOISE_WORKLET_CDN_URL__\"#void 0#g" {} +

redis-server --save "" --appendonly no --maxmemory 32mb --daemonize yes
mkdir -p /var/lib/lavinmq
lavinmq --data-dir /var/lib/lavinmq --bind 127.0.0.1 --http-port 15672 >/tmp/lavinmq.log 2>&1 &
for i in $(seq 1 30); do (echo > /dev/tcp/127.0.0.1/5672) 2>/dev/null && break; sleep 1; done

cd /
(while true; do LD_LIBRARY_PATH=/opt/zuno-lib ROCKET_ADDRESS=127.0.0.1 ROCKET_PORT=14702 revolt-delta; echo "api exited, restarting"; sleep 3; done) &
(while true; do LD_LIBRARY_PATH=/opt/zuno-lib revolt-bonfire; echo "events exited, restarting"; sleep 3; done) &
exec caddy run --config /etc/zuno/Caddyfile --adapter caddyfile
