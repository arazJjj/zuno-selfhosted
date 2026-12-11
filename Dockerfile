# Zuno server + web. Prebuilt upstream image, unchanged binaries; only built web files and
# API text/locale files are overlaid (made by tools/rebrand3.py and tools/rebrand_server.py).
FROM ghcr.io/fluxerapp/fluxer:2026.1211.21323
COPY static/ /opt/fluxer/current/app/static/
COPY server/ /opt/fluxer/current/
