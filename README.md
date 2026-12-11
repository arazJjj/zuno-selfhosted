# Zuno – your own chat server

Zuno is a chat app (text, voice, video, servers, channels) that runs on **your own computer or server**.

Based on Stoat (stoat.chat), AGPL-3.0.
Zuno is a rebranded copy of [Stoat](https://stoat.chat) (formerly Revolt) self-hosted v0.16.5.
Source code: this folder (`zuno-web/` is the web app source), plus
<https://github.com/stoatchat/stoatchat>, <https://github.com/stoatchat/for-web>, <https://github.com/stoatchat/self-hosted>.

---

## What you need

- A computer that stays on: Windows 10/11, Linux, or a VPS (64-bit, x86 or ARM).
- **At least 2 GB of free RAM.** The first start builds the web app and needs about **4 GB** for a few minutes.
- About 10 GB of free disk.
- Internet (to download Docker images the first time).

---

## Step 1 – Install Docker

**Windows**
1. Download **Docker Desktop**: <https://www.docker.com/products/docker-desktop/>
2. Install it and restart the PC if asked.
3. Open Docker Desktop. Wait until it says **running**.
4. Docker Desktop > Settings > Resources: give Docker **4 GB memory** or more.

**Linux / VPS** (Ubuntu, Debian, …)
```
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```
Log out and log in again.

**Mac**: install Docker Desktop from the same link as Windows.

---

## Step 2 – Unzip

Unzip `zuno-selfhosted.zip`. You get a folder called `zuno-selfhosted`.

---

## Step 3 – Run the setup (one command)

**Windows:** open the `zuno-selfhosted` folder and double-click **`setup.cmd`**.
(Or in PowerShell: `powershell -ExecutionPolicy Bypass -File .\setup.ps1`)

**Linux / Mac:** open a terminal in the folder and run:
```
./setup.sh
```

It asks one question: **"Address"**. Just press Enter to use the default:
- **`zunochat.cv`** (default) – the real Zuno address. Zuno gets a free https certificate for it by itself.
  It works only when the domain points to this computer (see "Point zunochat.cv to your computer" below).
- `<your-public-ip>.sslip.io` – fallback, if the domain is not ready yet. No DNS needed.
- `localhost` – only this computer can use it (quick test).

Then it makes secret keys, builds the Zuno web app and starts everything.
**The first time takes 5–20 minutes.** Later starts are fast.

---

## Step 4 – Open Zuno

Open the address in your browser:
- `https://zunochat.cv` (default)
- or `https://5.6.7.8.sslip.io` (fallback) / `http://localhost` (test)

Click **Register** and make your account. Done!

---

## Let friends outside your home join

### 1. Find your public IP
Open <https://api.ipify.org> (the setup script also shows it). Example: `5.6.7.8`.

### 2. Point zunochat.cv to your computer (DNS)
At the company where you bought `zunochat.cv`, open the DNS settings and add:

| Type | Name | Value |
|---|---|---|
| A | `@` | your public IP, e.g. `5.6.7.8` |

Wait 5–30 minutes. Then run the setup again (press Enter for `zunochat.cv`).
The setup checks the DNS and warns you if it is wrong.
Zuno (Caddy) then gets the https certificate for `zunochat.cv` by itself. Ports 80 and 443 must be open (next step).

**Fallback – `<public-ip>.sslip.io`:** if the domain is not ready, use `5.6.7.8.sslip.io` instead.
`sslip.io` is a free name that already points to your IP. No sign-up, no DNS, https still works.
- Linux: `./setup.sh 5.6.7.8.sslip.io` (or `DOMAIN=5.6.7.8.sslip.io ./setup.sh`)
- Windows: `powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Domain 5.6.7.8.sslip.io`

To go back to the domain later: `./setup.sh zunochat.cv` (Windows: `-Domain zunochat.cv`).

### 3. Open ports on your router (port forwarding)
In your router page (often `192.168.1.1`), forward these ports to **the PC that runs Zuno**:

| Port | Type | For |
|---|---|---|
| 80 | TCP | web + getting the https certificate |
| 443 | TCP | web (https) |
| 7881 | TCP | voice / video |
| 50000–50100 | UDP | voice / video |

On a **VPS**, open the same ports in the VPS firewall (for example `sudo ufw allow 80,443,7881/tcp && sudo ufw allow 50000:50100/udp`).
On **Windows**, allow Docker Desktop in Windows Firewall if it asks.

Tip: give your PC a fixed local IP in the router, so the forwards keep working.
If your home IP changes, update the A record of `zunochat.cv` (or use the new `<ip>.sslip.io`).

Note: microphone and camera only work on `https://…` addresses or on `http://localhost`.

---

## Change the logo

There are two logos inside: **clyde** (default) and **chat** (chat bubble, backup).

To switch logo: set LOGO=chat and rebuild.
- Linux: `./setup.sh --logo chat` (or `LOGO=chat ./setup.sh`)
- Windows: `powershell -ExecutionPolicy Bypass -File .\setup.ps1 -Logo chat`
- Or edit `LOGO=chat` in the `.env` file and run the setup again.

Use `clyde` to go back. Logo files are in `brand/` (and `zuno-web/zuno/logos/`).

---

## Everyday commands

Run these inside the `zuno-selfhosted` folder:

| What | Command |
|---|---|
| See what is running | `docker compose ps` |
| See logs | `docker compose logs -f` |
| Stop Zuno | `docker compose down` |
| Start again | `docker compose up -d` |

Zuno starts by itself when the computer (and Docker) starts.

**Backup:** copy the `data` folder and the file `secrets.env`.
**Never lose `secrets.env`** – without it, uploaded files cannot be read.

---

## In Iran (or where Docker Hub / ghcr.io are blocked)

- Docker Hub may block downloads from Iran. Add a Docker registry mirror
  (Docker Desktop > Settings > Docker Engine, or `/etc/docker/daemon.json` on Linux), for example:
  `{ "registry-mirrors": ["https://<a-mirror-you-trust>"] }` then restart Docker.
- If npm is slow or blocked during the build, add a line to `.env`:
  `NPM_REGISTRY=https://<npm-mirror>/` and run the setup again.
- Images also come from `ghcr.io` (GitHub). If that is blocked, use a VPN/proxy for Docker during the first download only.

---

## Settings file (`.env`)

| Setting | Meaning |
|---|---|
| `DOMAIN` | address. Default `zunochat.cv`. Fallback `5.6.7.8.sslip.io`, test `localhost` |
| `LOGO` | `clyde` (default) or `chat` |
| `ZUNO_VIDEO` | `yes` / `no` – camera and screen share |
| `ZUNO_HTTPS` | leave empty = automatic (`on` for names, `off` for localhost / bare IP) |
| `ZUNO_PUBLIC_IP` | optional, IP that voice uses if it cannot be read from the address |
| `NPM_REGISTRY` | optional npm mirror for the build |

After changing `.env`, run the setup again.

---

## License

AGPL-3.0 (see `LICENSE`). Zuno is based on Stoat (stoat.chat), AGPL-3.0.
If you run a changed version for other people, you must offer them its source code.
The web app shows "Based on Stoat (stoat.chat), AGPL-3.0" in Settings and on the login page.

What was changed from Stoat: name "Zuno", logos, icons, accent colour `#0FC4FD`,
setup scripts, compose file. Server programs are the original Stoat v0.16.5 images.
The web app rebrand is applied by `zuno-web/zuno/rebrand.py` (already applied) and
`zuno-web/zuno/apply-logo.mjs` (runs during the build).
