#!/usr/bin/env node
// Zuno config generator. Node.js port of Stoat self-hosted generate_config.sh
// (v0.16.5) with no prompts and no openssl/bash needed, so it runs the same on
// Linux, macOS and Windows (setup scripts run it inside a node container if
// Node is not installed).
//
// Reads ./.env  (DOMAIN [default zunochat.cv], ZUNO_HTTPS, ZUNO_HTTP_PORT, ZUNO_HTTPS_PORT, ZUNO_VIDEO, LOGO)
// Keeps     ./secrets.env  (never overwrites an existing secret)
// Writes    ./Revolt.toml ./livekit.yml ./.env.web ./zuno.json (old copies -> *.old)
// Copies    ./brand/<LOGO>/ icons into ./assets/web
//
// Based on Stoat (stoat.chat), AGPL-3.0.

import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";

const dir = process.cwd();
const f = (n) => path.join(dir, n);

function readEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"')))
      v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

const env = readEnv(f(".env"));
const DEFAULT_DOMAIN = "zunochat.cv";
const DOMAIN = (process.argv[2] || process.env.DOMAIN || env.DOMAIN || env.ZUNO_DOMAIN || DEFAULT_DOMAIN).trim().toLowerCase()
  .replace(/^https?:\/\//, "").replace(/\/+$/, "");
const LOGO = (env.LOGO || "clyde").trim().toLowerCase();
const VIDEO = !/^(0|no|false|off)$/i.test(env.ZUNO_VIDEO || "yes");

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const isLocal = DOMAIN === "localhost" || DOMAIN === "127.0.0.1";
const isBareIp = IPV4.test(DOMAIN);
// sslip.io names: 1.2.3.4.sslip.io, 1-2-3-4.sslip.io, anything.1.2.3.4.sslip.io
let sslipIp = null;
const m = DOMAIN.match(/(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})\.(sslip\.io|nip\.io)$/);
if (m) sslipIp = m.slice(1, 5).join(".");

// HTTPS is automatic for real names (Caddy gets a free Let's Encrypt cert).
// localhost and bare IPs cannot get a public cert, so they use plain http.
let https;
if (/^(1|yes|true|on)$/i.test(env.ZUNO_HTTPS || "")) https = true;
else if (/^(0|no|false|off)$/i.test(env.ZUNO_HTTPS || "")) https = false;
else https = !(isLocal || isBareIp);

const httpPort = env.ZUNO_HTTP_PORT || "80";
const httpsPort = env.ZUNO_HTTPS_PORT || "443";
const port = https ? (httpsPort === "443" ? "" : `:${httpsPort}`) : (httpPort === "80" ? "" : `:${httpPort}`);
const H = `${https ? "https" : "http"}://${DOMAIN}${port}`;
const W = `${https ? "wss" : "ws"}://${DOMAIN}${port}`;

// IP that friends' browsers use to reach voice/video (LiveKit)
let nodeIp = env.ZUNO_PUBLIC_IP || sslipIp || (isBareIp ? DOMAIN : null);
if (isLocal) nodeIp = "127.0.0.1";

console.log(`Configuring Zuno for ${H}`);

// ---------- secrets ----------
const secretsFile = f("secrets.env");
if (!fs.existsSync(secretsFile)) fs.copyFileSync(f("secrets.env.example"), secretsFile);
const sec = readEnv(secretsFile);
const add = [];
const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

if (!sec.REVOLT__PUSHD__VAPID__PRIVATE_KEY && !sec.REVOLT__PUSHD__VAPID__PUBLIC_KEY) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  // same format as upstream: base64url of the SEC1 PEM text, and raw 65-byte public point
  const pem = privateKey.export({ type: "sec1", format: "pem" });
  const jwk = publicKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  sec.REVOLT__PUSHD__VAPID__PRIVATE_KEY = b64url(pem);
  sec.REVOLT__PUSHD__VAPID__PUBLIC_KEY = b64url(raw);
  add.push("REVOLT__PUSHD__VAPID__PRIVATE_KEY", "REVOLT__PUSHD__VAPID__PUBLIC_KEY");
} else if (!sec.REVOLT__PUSHD__VAPID__PRIVATE_KEY || !sec.REVOLT__PUSHD__VAPID__PUBLIC_KEY) {
  console.error("secrets.env has only one of the two VAPID keys. Fix secrets.env and run again.");
  process.exit(1);
}
if (!sec.REVOLT__FILES__ENCRYPTION_KEY) {
  sec.REVOLT__FILES__ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
  add.push("REVOLT__FILES__ENCRYPTION_KEY");
}
if (!sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__SECRET && !sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__KEY) {
  sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__SECRET = crypto.randomBytes(24).toString("hex");
  sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__KEY = crypto.randomBytes(6).toString("hex");
  add.push("REVOLT__API__LIVEKIT__NODES__WORLDWIDE__SECRET", "REVOLT__API__LIVEKIT__NODES__WORLDWIDE__KEY");
} else if (!sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__SECRET || !sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__KEY) {
  console.error("secrets.env has only one of the two LiveKit keys. Fix secrets.env and run again.");
  process.exit(1);
}
if (add.length) {
  fs.appendFileSync(secretsFile, "\n" + add.map((k) => `${k}='${sec[k]}'`).join("\n") + "\n");
  console.log(`New secrets saved to secrets.env (${add.length}). Keep this file safe!`);
} else console.log("Using existing secrets from secrets.env.");
try { fs.chmodSync(secretsFile, 0o600); } catch {}

// ---------- config files ----------
function write(name, content) {
  const p = f(name);
  if (fs.existsSync(p) && fs.readFileSync(p, "utf8") !== content) fs.copyFileSync(p, p + ".old");
  fs.writeFileSync(p, content);
}

const KEY = sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__KEY;
const SECRET = sec.REVOLT__API__LIVEKIT__NODES__WORLDWIDE__SECRET;

let toml = `# Generated by scripts/generate-config.mjs. Secrets live in secrets.env.
# This file is rewritten on every setup run (old copy -> Revolt.toml.old).
[hosts]
app = "${H}"
api = "${H}/api"
events = "${W}/ws"
autumn = "${H}/autumn"
january = "${H}/january"
gifbox = "${H}/gifbox"

[features]
assets = "${H}/stoat-assets"

[hosts.livekit]
worldwide = "${W}/livekit"

[api.livekit.nodes.worldwide]
url = "http://livekit:7880"
lat = 0.0
lon = 0.0
`;
if (VIDEO)
  toml += `
[features.limits.new_user]
video_resolution = [1920, 1080]
video_aspect_ratio = [0.3, 10]

[features.limits.default]
video_resolution = [1920, 1080]
video_aspect_ratio = [0.3, 10]
`;
write("Revolt.toml", toml);

write("livekit.yml", `rtc:
${nodeIp ? `  use_external_ip: false\n  node_ip: ${nodeIp}` : "  use_external_ip: true"}
  port_range_start: 50000
  port_range_end: 50100
  tcp_port: 7881

redis:
  address: redis:6379

turn:
  enabled: false

keys:
  ${KEY}: ${SECRET}

webhook:
  api_key: ${KEY}
  urls:
  - "http://voice-ingress:8500/worldwide"
`);

// Caddy site address: "https" names get automatic TLS; http ones do not.
const caddySite = https ? DOMAIN : `http://${DOMAIN}`;
write(".env.web", `HOSTNAME=${caddySite}
VITE_HOST=${DOMAIN}${port}
VITE_API_URL=${H}/api
VITE_DEV_GIFBOX_URL=${H}/gifbox
`);
write("zuno.json", JSON.stringify({ api: `${H}/api` }));

// Network alias so containers can reach the public name through Caddy.
// (Not for localhost / bare IPs.)
const envText = fs.existsSync(f(".env")) ? fs.readFileSync(f(".env"), "utf8") : "";
const alias = isLocal || isBareIp ? "caddy" : DOMAIN;
const setKey = (txt, k, v) => (new RegExp(`^${k}=.*$`, "m").test(txt) ? txt.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`) : txt.replace(/\n?$/, `\n${k}=${v}\n`));
let newEnv = setKey(envText.replace(/^ZUNO_DOMAIN=.*\n?/m, ""), "DOMAIN", DOMAIN);
newEnv = setKey(newEnv, "ZUNO_DOMAIN_ALIAS", alias);
newEnv = setKey(newEnv, "LOGO", LOGO);
fs.writeFileSync(f(".env"), newEnv.replace(/^\n+/, ""));

// ---------- logo for server-side assets ----------
const brand = f(path.join("brand", LOGO));
if (!fs.existsSync(brand)) {
  console.error(`Unknown LOGO "${LOGO}". Use clyde or chat.`);
  process.exit(1);
}
const aw = f(path.join("assets", "web"));
fs.mkdirSync(aw, { recursive: true });
for (const [from, to] of [
  ["icon-192.png", "android-chrome-192x192.png"],
  ["icon-512.png", "android-chrome-512x512.png"],
  ["icon-512.png", "masking-512x512.png"],
  ["favicon.ico", "icon.ico"],
]) fs.copyFileSync(path.join(brand, from), path.join(aw, to));

console.log(`Done. Address: ${H}   Logo: ${LOGO}`);

// ---------- DNS check for real domain names (e.g. zunochat.cv) ----------
if (!isLocal && !isBareIp && !sslipIp) {
  let pub = env.ZUNO_PUBLIC_IP || "";
  if (!pub) {
    try {
      const r = await fetch("https://api.ipify.org", { signal: AbortSignal.timeout(5000) });
      pub = (await r.text()).trim();
    } catch {}
  }
  let addrs = [];
  try { addrs = (await dns.resolve4(DOMAIN)); } catch {}
  if (!addrs.length) {
    console.log(`WARNING: ${DOMAIN} has no DNS A record yet. Point it to this machine's public IP${pub ? ` (${pub})` : ""},`);
    console.log(`         or use the fallback address ${pub ? pub : "<public-ip>"}.sslip.io. Without it, https will not work.`);
  } else if (pub && !addrs.includes(pub)) {
    console.log(`WARNING: ${DOMAIN} points to ${addrs.join(", ")}, but this machine's public IP is ${pub}.`);
    console.log(`         Fix the A record at your domain registrar, or use the fallback ${pub}.sslip.io.`);
  } else {
    console.log(`DNS OK: ${DOMAIN} -> ${addrs.join(", ")}`);
  }
  // LiveKit (voice/video) must announce the public IP
  if (!nodeIp && pub) console.log(`Tip: put ZUNO_PUBLIC_IP=${pub} in .env if voice does not connect.`);
}
if (!https && !isLocal)
  console.log("Note: plain http on an IP works for chat, but browsers block microphone/camera on http. Use <ip>.sslip.io for https.");
