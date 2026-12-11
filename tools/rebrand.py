#!/usr/bin/env python3
"""Rebrand the prebuilt Fluxer web app (app/static from the official release
fluxer-release@2026.1211.21323) into Zuno by editing the built files only.
Writes ONLY the changed files into OUT (to be COPY'd over
/opt/fluxer/current/app/static in the official image).
Usage: rebrand.py <stock app/static dir> <icons dir> <out dir>"""
import base64, brotli, hashlib, json, pathlib, re, shutil, sys

SRC, ICONS, OUT = map(pathlib.Path, sys.argv[1:4])
shutil.rmtree(OUT, ignore_errors=True)
OUT.mkdir(parents=True)
MARK = "zuno-web 2026.1211.21323-zuno1 (fluxer release 2026.1211.21323)"

def sri(b): return "sha384-" + base64.b64encode(hashlib.sha384(b).digest()).decode()

# work on an in-memory copy of every text file we might touch
texts = {}
for p in list(SRC.glob("assets/*.js")) + list(SRC.glob("assets/*.mjs")) + list(SRC.glob("assets/*.css")) + \
         [SRC / n for n in ("index.html", "auth-index.html", "manifest.json", "sw.js", "browserconfig.xml")]:
    texts[p.relative_to(SRC).as_posix()] = p.read_bytes()
orig = dict(texts)

# 1. user-visible word Fluxer -> Zuno. Keep identifiers (useFluxerSans, FluxerSans fonts,
#    __FLUXER_*), HTTP header names (X-Fluxer-*), and the legal seller name.
# plain word, plus inflected forms in other languages (Fluxera, Fluxerin, Fluxers, Fluxerbot ...)
WORD = re.compile(r"(?<![A-Za-z0-9_$])Fluxer(?=[a-z\u00e0-\u017e]|(?![A-Za-z0-9_$]))")
KEEP = [re.compile(rb"X-Fluxer-[A-Za-z-]+"), re.compile(rb"Fluxer Platform AB")]
subs = 0
for k, b in texts.items():
    if b"Fluxer" not in b: continue
    s = b.decode("utf-8")
    held = []
    def hold(m):
        held.append(m.group(0)); return f"\x00{len(held)-1}\x00"
    for rx in KEEP:
        s = re.sub(rx.pattern.decode(), hold, s)
    s, c = WORD.subn("Zuno", s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: held[int(m.group(1))], s)
    subs += c
    texts[k] = s.encode("utf-8")
print("text replacements:", subs)

# 2. html/manifest specifics
def edit(k, f):
    texts[k] = f(texts[k].decode()).encode()
edit("index.html", lambda h: h.replace("<meta charset=\"utf-8\">",
     f"<meta charset=\"utf-8\"><meta name=\"zuno-web\" content=\"{MARK}\">", 1))
def man(s):
    m = json.loads(s)
    m.update(name="Zuno", short_name="Zuno", description="Zuno is a free and open source chat app for friends, groups, and communities.")
    return json.dumps(m, indent=2, ensure_ascii=False)
edit("manifest.json", man)

# 3. fix SRI hashes (runtime chunk, index.html, sw.js reference every asset) until stable
cur = {sri(b): sri(b) for b in orig.values()}   # orig sri -> sri currently referenced
for _ in range(8):
    repl = {}
    for k, b in texts.items():
        o = sri(orig[k]); n = sri(b)
        if cur[o] != n: repl[cur[o]] = n; cur[o] = n
    if not repl: break
    for k, b in list(texts.items()):
        for a, z in repl.items():
            b = b.replace(a.encode(), z.encode())
        texts[k] = b
else:
    raise SystemExit("SRI did not converge")

# write changed text files + fresh .br next to them (stale .br would be served otherwise)
nfiles = 0
for k, b in texts.items():
    if b == orig[k]: continue
    dst = OUT / k; dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(b); nfiles += 1
    if (SRC / (k + ".br")).exists():
        (OUT / (k + ".br")).write_bytes(brotli.compress(b, quality=9))
    if (SRC / (k + ".gz")).exists():
        import gzip; (OUT / (k + ".gz")).write_bytes(gzip.compress(b, 9))
print("changed text files:", nfiles)

# 4. icons (user's mascot on #1AC6FF)
W = OUT / "web"; W.mkdir(exist_ok=True)
for src, dst in {"192.png": "android-chrome-192x192.png", "512.png": "android-chrome-512x512.png",
                 "180.png": "apple-touch-icon.png", "32.png": "favicon-32x32.png",
                 "16.png": "favicon-16x16.png", "icon.ico": "favicon.ico", "192.png ": "mstile-150x150.png"}.items():
    shutil.copy(ICONS / src.strip(), W / dst)
for extra in ("zuno-icon-512.png", "zuno-icon-192.png", "zuno-wordmark.svg", "zuno-wordmark.png", "zuno-symbol.svg"):
    if (ICONS / extra).exists(): shutil.copy(ICONS / extra, W / extra)
print("done", MARK)
