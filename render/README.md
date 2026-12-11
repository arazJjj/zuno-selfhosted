# Zuno on Render (text-only)

One Docker web service: Zuno API + events + web client + Redis + LavinMQ.
Database is MongoDB Atlas (free M0). Voice/video and file uploads are off.

Render settings: Runtime Docker, Root Directory `render`, Dockerfile `./Dockerfile`.
Env vars: `APP_URL` (public https URL), `MONGODB_URI` (Atlas connection string).

## Web client

`web/` is the prebuilt Stoat for Web bundle from `ghcr.io/stoatchat/for-web:main`
(version 0.18.3, revision aeeed86), rebranded to Zuno in the built files only (text, icons,
wordmark, title, manifest). Based on Stoat (stoat.chat), AGPL-3.0; source:
https://github.com/stoatchat/for-web. `start.sh` fills the `__VITE_*__` placeholders at startup.
