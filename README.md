# Zuno — server + web

Zuno is a free chat app for friends, groups and communities: servers, channels, DMs,
roles and moderation, in the browser and on Android.

Zuno is based on Fluxer, AGPL-3.0 — source: https://github.com/arazJjj/zuno-selfhosted/tree/fluxer

## What is in this branch
- `Dockerfile` — the prebuilt upstream image (tag pinned in the file), plus two overlays:
  - `static/` — the rebranded built web app: Zuno name in every language, Zuno mascot logo,
    default avatars and badge art, blue Zuno colours, credit line in Settings.
  - `server/` — API text, error and email strings with the Zuno name.
- `tools/` — the scripts that produce both overlays from the upstream release files:
  `rebrand3.py` (web; brand colour is a parameter; an alternate colour edition exists behind
  `--with-alt` and is OFF in this build),
  `brand_assets.py` (icons, wordmark, avatars from the mascot), `rebrand_server.py` (API text),
  `zuno-theme.css` / `zuno-theme.js` (brand colours, icon swaps, credit line).

## Hosting
One Render free web service (Docker), proxy mode on port 8080, external PostgreSQL (Neon free).
All settings are Render environment variables; no secrets are kept in this repo.
Search, voice and link previews are off; uploads live on the container disk.

## License
AGPL-3.0-or-later, same as upstream. This branch is the corresponding source of what runs.
