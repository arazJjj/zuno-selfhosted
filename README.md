# Zuno (Fluxer edition) — server + web

Zuno is a rebranded deployment of **Fluxer**, a free and open source chat app
(https://github.com/fluxerapp/fluxer), licensed **AGPL-3.0-or-later**.
Fluxer is made by Fluxer Platform AB and its contributors; all credit for the
software goes to them. Fluxer artwork is CC BY-SA; Zuno replaces the logos with
its own mascot icon.

## What is in this branch
- `Dockerfile` — uses the **official prebuilt image** `ghcr.io/fluxerapp/fluxer:2026.1211.21323`
  unchanged, and only copies rebranded web files over `/opt/fluxer/current/app/static`.
- `static/` — the changed built files: user-visible "Fluxer" text → "Zuno"
  (identifiers, `X-Fluxer-*` headers and the legal name "Fluxer Platform AB" kept),
  fixed SRI hashes, fresh `.br` files, Zuno icons.
- `tools/rebrand.py` + `tools/icons/` — the script that produced `static/` from the
  release's `app/static` (`fluxer-2026.1211.21323-linux-amd64.tar.zst`).

## Source (AGPL §13)
Corresponding source: upstream https://github.com/fluxerapp/fluxer at the tag
`fluxer-release@2026.1211.21323` (commit 506ff4b13bdfb99083528349f93ae8c495844063),
plus the modifications in this branch.

## Hosting
Render free web service (Docker), `FLUXER_EDGE_MODE=proxy` on port 8080, external
PostgreSQL (Neon free) via `FLUXER_POSTGRES_URL`, search/voice/link previews off.
All settings are Render environment variables; no secrets in this repo.
