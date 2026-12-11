#!/usr/bin/env python3
"""Zuno rebrand v3 of the prebuilt Fluxer web app (release 2026.1211.21323).
Edits built files only; writes ONLY changed/new files into OUT, which the Dockerfile COPYs over
/opt/fluxer/current/app/static.
  rebrand3.py <stock app/static> <out> [--brand '#1AC6FF'] [--alt-name phoenix --alt '#D0422C']
Brand colour + logo are parameters (brand_assets.EDITIONS). The alt edition (Phoenix) is a runtime
theme handled by web/zuno-theme.js; pass --no-alt to ship blue Zuno only."""
import argparse, base64, brotli, gzip, hashlib, json, pathlib, re, shutil, sys
from PIL import Image, ImageDraw
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import brand_assets as BA

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out")
ap.add_argument("--brand", default=BA.EDITIONS["zuno"])
ap.add_argument("--alt-name", default="phoenix"); ap.add_argument("--alt", default=BA.EDITIONS["phoenix"])
ap.add_argument("--with-alt", action="store_true", help="also ship the alt edition (off by default)")
A = ap.parse_args()
SRC, OUT = pathlib.Path(A.src), pathlib.Path(A.out)
HERE = pathlib.Path(__file__).resolve().parent
shutil.rmtree(OUT, ignore_errors=True); OUT.mkdir(parents=True)
MARK = "zuno-web 2026.1211.21323-zuno3 (fluxer release 2026.1211.21323)"

def sri(b): return "sha384-" + base64.b64encode(hashlib.sha384(b).digest()).decode()

texts = {}
for p in list(SRC.glob("assets/*.js")) + list(SRC.glob("assets/*.mjs")) + list(SRC.glob("assets/*.css")) + \
         [SRC / n for n in ("index.html", "auth-index.html", "manifest.json", "sw.js")]:
    if p.exists(): texts[p.relative_to(SRC).as_posix()] = p.read_bytes()
orig = dict(texts)

# 1. user-visible word Fluxer (+ inflections like Fluxeru/Fluxera) -> Zuno; keep identifiers,
#    X-Fluxer-* header names and the legal name.
WORD = re.compile(r"(?<![A-Za-z0-9_$])Fluxer(?=[a-z\u00e0-\u017e]|(?![A-Za-z0-9_$]))")
KEEP = [r"X-Fluxer-[A-Za-z-]+", r"Fluxer Platform AB"]
# 2. Fluxer symbol (both path encodings) -> Zuno mascot, evenodd so the eyes stay cut out
MASCOT_D = BA.path_to_box(512, 300)
SYM_ABS = re.compile(r'd:"M121\.272 233\.143C[^"]*"')
SYM_REL = re.compile(r'd:"M121\.272 233\.143c[^"]*"')
stats = {"word": 0, "symbol": 0, "wordmark_fallback": 0, "brandcircle": 0}
for k, b in texts.items():
    if b"Fluxer" not in b and b"M121.272 233.143" not in b and b"#4641D9" not in b and b".L.productName){" not in b: continue
    s = b.decode("utf-8"); held = []
    def hold(m): held.append(m.group(0)); return f"\x00{len(held)-1}\x00"
    for rx in KEEP: s = re.sub(rx, hold, s)
    s, c = WORD.subn("Zuno", s); stats["word"] += c
    s = re.sub(r"\x00(\d+)\x00", lambda m: held[int(m.group(1))], s)
    s, c1 = SYM_ABS.subn(f'fillRule:"evenodd",d:"{MASCOT_D}"', s)
    s, c2 = SYM_REL.subn(f'fillRule:"evenodd",d:"{MASCOT_D}"', s); stats["symbol"] += c1 + c2
    # bundled circle logo: brand circle follows the active edition colour
    s, c = re.subn(r'fill:"#4641D9",d:"M512 256C512 114\.615', 'fill:"var(--zuno-logo-bg,%s)",d:"M512 256C512 114.615' % A.brand, s)
    stats["brandcircle"] += c
    # inline Fluxer wordmark art is never used: always fall back to the text wordmark ("Zuno")
    s, c = re.subn(r'if\((\w)!==(\w)\.L\.productName\)\{let e=\{alignItems:"center"', r'if(!0){let e={alignItems:"center"', s)
    stats["wordmark_fallback"] += c
    texts[k] = s.encode("utf-8")
print("replacements:", stats)

# 1b. user-visible Fluxer links (download / homepage / docs / store buttons) -> this Zuno instance.
#     Link-recognition lists (fluxer.gg invites etc.) and the legal name are left alone.
ZUNO_URL = "https://zunochat-app.onrender.com"
LINKS = [('stable:"https://fluxer.com/download"', f'stable:"{ZUNO_URL}"'),
         ('bX:"https://fluxer.com"', f'bX:"{ZUNO_URL}"'),
         ('b="fluxer.dev",y=`https://${b}`', 'b="zunochat-app.onrender.com",y=`https://${b}`'),
         ('rm:"https://play.google.com/store/apps/details?id=com.fluxer"', f'rm:"{ZUNO_URL}"')]
for k, b in texts.items():
    s = b.decode("utf-8", "replace") if any(a.encode() in b for a, _ in LINKS) else None
    if s is None: continue
    for a, z in LINKS:
        if a in s: s = s.replace(a, z); stats["links"] = stats.get("links", 0) + 1
    texts[k] = s.encode("utf-8")
print("links:", stats.get("links", 0))

# 3. html / manifest
alt_js = "" if (not A.with_alt) else ""
def edit(k, f): texts[k] = f(texts[k].decode()).encode()
HEAD_INJECT = ('<meta name="zuno-web" content="%s">'
               '<link rel="stylesheet" href="{{STATIC_CDN_ENDPOINT}}/web/zuno-theme.css">'
               '<script defer nonce="{{CSP_NONCE_PLACEHOLDER}}" src="{{STATIC_CDN_ENDPOINT}}/web/zuno-theme.js"></script>' % MARK)
for k in ("index.html", "auth-index.html"):
    if k not in texts: continue
    edit(k, lambda h: h.replace('<meta charset="utf-8">', '<meta charset="utf-8">' + HEAD_INJECT, 1)
         .replace("#4641D9", A.brand).replace("#4641d9", A.brand))
def man(s):
    m = json.loads(s)
    m.update(name="Zuno", short_name="Zuno",
             description="Zuno is a free and open source chat app for friends, groups, and communities.")
    for ic in m.get("icons", []):
        ic["src"] = re.sub(r"android-chrome-(\d+)x\d+\.png", r"android-chrome-\1x\1.png", ic["src"])
    return json.dumps(m, indent=2, ensure_ascii=False)
edit("manifest.json", man)

# 4. SRI hashes
cur = {sri(b): sri(b) for b in orig.values()}
for _ in range(8):
    repl = {}
    for k, b in texts.items():
        o = sri(orig[k]); n = sri(b)
        if cur[o] != n: repl[cur[o]] = n; cur[o] = n
    if not repl: break
    for k, b in list(texts.items()):
        for a, z in repl.items(): b = b.replace(a.encode(), z.encode())
        texts[k] = b
else: raise SystemExit("SRI did not converge")

nfiles = 0
for k, b in texts.items():
    if b == orig[k]: continue
    dst = OUT / k; dst.parent.mkdir(parents=True, exist_ok=True); dst.write_bytes(b); nfiles += 1
    if (SRC / (k + ".br")).exists(): (OUT / (k + ".br")).write_bytes(brotli.compress(b, quality=9))
    if (SRC / (k + ".gz")).exists(): (OUT / (k + ".gz")).write_bytes(gzip.compress(b, 9))
print("changed text files:", nfiles)

# 5. icons + edition artwork
W = OUT / "web"; W.mkdir(exist_ok=True)
BA.make_edition(W, "zuno", A.brand)
if not (not A.with_alt): BA.make_edition(W, A.alt_name, A.alt)
for s, dst in ((192, "android-chrome-192x192.png"), (512, "android-chrome-512x512.png"), (180, "apple-touch-icon.png"),
               (32, "favicon-32x32.png"), (16, "favicon-16x16.png"), (192, "mstile-150x150.png")):
    shutil.copy(W / f"zuno-icon-{s}.png", W / dst)
shutil.copy(W / "zuno-favicon.ico", W / "favicon.ico")

# 6. default avatars (plain + neutral + hashed copies in assets/) -> mascot on matching colour
def rgb(f): return Image.open(f).convert("RGB").getpixel((3, 3))
stock_cols = {i: rgb(SRC / f"avatars/{i}.png") for i in range(6)}
av_map = {}   # filename -> index
for d in ("avatars", "avatars/neutral"):
    (OUT / d).mkdir(parents=True, exist_ok=True)
    for i in range(6):
        shutil.copy(W / f"zuno-avatar-{i}.png", OUT / d / f"{i}.png")
stock_bytes = {}
for d in ("avatars", "avatars/neutral"):
    for i in range(6): stock_bytes.setdefault(i, []).append((SRC / d / f"{i}.png").read_bytes())
for p in SRC.glob("assets/*.png"):
    try: im = Image.open(p)
    except Exception: continue
    if im.size != (512, 512): continue
    c = im.convert("RGB").getpixel((3, 3))
    for i, sc in stock_cols.items():
        if c == sc:
            shutil.copy(W / f"zuno-avatar-{i}.png", OUT / "assets" / p.name); av_map[p.name] = i
print("hashed avatars:", len(av_map))
(W / "zuno-avatars.json").write_text(json.dumps(av_map))

# 7. Operator Pass art (badge with the Fluxer symbol): recolour indigo -> brand, mascot in the disc
def pass_art(p):
    im = Image.open(p).convert("RGBA"); r, g, b, a = im.split()
    hsv = im.convert("RGB").convert("HSV"); h, s, v = hsv.split()
    th = int(Image.new("RGB", (1, 1), BA.hex2rgb(A.brand)).convert("HSV").getpixel((0, 0))[0])
    # indigo hue ~ 172/255 (242deg); move hues 150..200 to brand hue
    h = h.point(lambda x: th if 150 <= x <= 200 else x)
    im2 = Image.merge("HSV", (h, s, v)).convert("RGB"); im2.putalpha(a)
    cx, cy, R = 311, 344, 61
    ImageDraw.Draw(im2).ellipse((cx - R, cy - R, cx + R, cy + R), fill=(250, 250, 252, 255))
    m = BA.mascot_mask().crop(BA.BBOX); w = int(R * 1.25); hh = int(w * m.height / m.width)
    m = m.resize((w, hh), Image.LANCZOS)
    im2.paste(Image.new("RGBA", m.size, BA.hex2rgb(A.brand) + (255,)), (cx - w // 2, cy - hh // 2), m)
    return im2
for name in ("f700b45736c6ff29.webp", "08e78ec3f1e26d7f.avif"):
    p = SRC / "assets" / name
    if p.exists():
        out = pass_art(p)
        out.save(OUT / "assets" / name, "WEBP" if name.endswith("webp") else "AVIF", quality=85)

# 8. runtime theme (blue default + optional alt edition), credit line, hidden store nagbar
for f in ("zuno-theme.css", "zuno-theme.js"):
    t = (HERE / f).read_text()
    t = t.replace("__BRAND__", A.brand).replace("__ALT__", A.alt).replace("__ALTNAME__", A.alt_name)
    t = t.replace("__HAS_ALT__", "false" if (not A.with_alt) else "true").replace("__AVMAP__", json.dumps(av_map))
    t = t.replace("__MASCOT_D__", MASCOT_D)
    if f.endswith(".css") and not A.with_alt:   # alt edition off: drop its rules entirely
        t = re.sub(r'/\* Phoenix[^*]*\*/\n', "", t)
        t = re.sub(r'(?s)html\[data-zuno-edition[^{]*\{[^}]*\}\n?', "", t)
        t = re.sub(r'(?s)/\* edition picker.*?(?=/\* license credit)', "", t)
    (W / f).write_text(t)
if not (not A.with_alt):
    m = json.loads(texts["manifest.json"].decode())
    for ic in m.get("icons", []):
        sz = re.search(r"(\d+)x\d+", ic["src"]); sz = sz.group(1) if sz else "512"
        ic["src"] = f"/web/{A.alt_name}-icon-{'192' if sz == '192' else '512'}.png"
    (W / f"{A.alt_name}-manifest.json").write_text(json.dumps(m, indent=2, ensure_ascii=False))
print("done", MARK)
