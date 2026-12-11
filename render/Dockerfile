# Zuno text-only build for Render (one container, 512 MB).
# Based on Stoat (stoat.chat), AGPL-3.0. Voice/video and file uploads are off.
FROM ghcr.io/stoatchat/api:v0.16.5 AS api
FROM ghcr.io/stoatchat/events:v0.16.5 AS events
FROM docker.io/library/caddy:2 AS caddy
FROM docker.io/library/debian:trixie-slim AS ssl
RUN apt-get update && apt-get install -y --no-install-recommends libssl3t64 && rm -rf /var/lib/apt/lists/*

FROM cloudamqp/lavinmq:latest
USER root
RUN apt-get update && apt-get install -y --no-install-recommends redis-server ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=api /home/nonroot/revolt-delta /usr/local/bin/revolt-delta
COPY --from=events /home/nonroot/revolt-bonfire /usr/local/bin/revolt-bonfire
# Zuno binaries need OpenSSL 3.2+; the LavinMQ base has 3.0
COPY --from=ssl /usr/lib/x86_64-linux-gnu/libssl.so.3 /usr/lib/x86_64-linux-gnu/libcrypto.so.3 /opt/zuno-lib/
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
COPY Caddyfile /etc/zuno/Caddyfile
COPY start.sh /usr/local/bin/zuno-start
COPY web/ /srv/web-template/
RUN chmod +x /usr/local/bin/zuno-start
WORKDIR /
ENV PORT=10000
EXPOSE 10000
ENTRYPOINT []
CMD ["/usr/local/bin/zuno-start"]
