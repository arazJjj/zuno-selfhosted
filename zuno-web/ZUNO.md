# Zuno web client

Rebranded build of Stoat for Web (https://github.com/stoatchat/for-web), commit 7e46da7
(the build the Stoat self-hosted v0.16.5 compose file uses). Based on Stoat (stoat.chat), AGPL-3.0.

Changes (all already applied to this source tree):
- `zuno/rebrand.py`  – user-visible "Stoat"/"Revolt" -> "Zuno" (code + all translations), PWA manifest,
  page title, theme colour, default accent #0FC4FD (pinned in light and dark), attribution line in
  Settings and on the login page, Donate button hidden on self-hosted instances. Idempotent.
- `zuno/apply-logo.mjs` – copies a logo set from `zuno/logos/<clyde|chat>` into the app icons and
  builds the wordmark. The Dockerfile runs it with build arg `LOGO` (default `clyde`).

Build: `docker build --build-arg LOGO=clyde -t zuno-web .`
License: AGPL-3.0 (see LICENSE).
