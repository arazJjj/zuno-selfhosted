// Copies the chosen Zuno logo set into the web client's assets.
// Usage: node zuno/apply-logo.mjs [clyde|chat]   (or env LOGO=clyde|chat). Default: clyde.
import { copyFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const logo = (process.argv[2] || process.env.LOGO || "clyde").trim().toLowerCase();
const src = join(here, "logos", logo);
if (!existsSync(src)) {
  console.error(`Unknown LOGO "${logo}". Use one of: clyde, chat`);
  process.exit(1);
}
const out = join(here, "..", "packages", "client", "scripts", "assets_fallback", "web");
const map = {
  "icon-192.png": ["android-chrome-192x192.png"],
  "icon-512.png": ["android-chrome-512x512.png", "masking-512x512.png"],
  "icon-180.png": ["apple-touch-icon.png"],
  "icon-32.png": ["favicon-32x32.png"],
  "icon-16.png": ["favicon-16x16.png"],
  "favicon.ico": ["icon.ico"],
};
for (const [from, tos] of Object.entries(map))
  for (const to of tos) copyFileSync(join(src, from), join(out, to));

// Wordmark: logo + "Zuno". Text takes the surrounding fill colour.
const b64 = readFileSync(join(src, "icon-64.png")).toString("base64");
writeFileSync(
  join(out, "wordmark.svg"),
  `<svg width="300" height="94" viewBox="0 0 300 94" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <image x="0" y="7" width="80" height="80" href="data:image/png;base64,${b64}" xlink:href="data:image/png;base64,${b64}"/>
  <text x="98" y="70" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="64" font-weight="700">Zuno</text>
</svg>
`,
);
console.log(`Zuno logo set "${logo}" applied.`);
