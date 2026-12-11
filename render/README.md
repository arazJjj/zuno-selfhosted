# Zuno on Render (text-only)

One Docker web service: Zuno API + events + web client + Redis + LavinMQ.
Database is MongoDB Atlas (free M0). Voice/video and file uploads are off.

Render settings: Runtime Docker, Root Directory `render`, Dockerfile `./Dockerfile`.
Env vars: `APP_URL` (public https URL), `MONGODB_URI` (Atlas connection string).
