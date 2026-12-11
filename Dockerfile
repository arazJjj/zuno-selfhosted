# Zuno = official prebuilt Fluxer (AGPL-3.0-or-later, https://github.com/fluxerapp/fluxer)
# with the web app's built files rebranded to Zuno (see tools/rebrand.py). Nothing is compiled here.
FROM ghcr.io/fluxerapp/fluxer:2026.1211.21323
COPY static/ /opt/fluxer/current/app/static/
