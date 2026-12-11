#!/usr/bin/env python3
"""Post-patch for an already rebranded static/ dir: point user-visible Fluxer links at this Zuno
instance and re-chain SRI hashes. Same LINKS as rebrand3.py step 1b. Usage: patch_links.py <static>"""
import base64, hashlib, pathlib, sys, brotli
R = pathlib.Path(sys.argv[1])
ZUNO_URL = "https://zunochat-app.onrender.com"
LINKS = [('stable:"https://fluxer.com/download"', f'stable:"{ZUNO_URL}"'),
         ('bX:"https://fluxer.com"', f'bX:"{ZUNO_URL}"'),
         ('b="fluxer.dev",y=`https://${b}`', 'b="zunochat-app.onrender.com",y=`https://${b}`'),
         ('rm:"https://play.google.com/store/apps/details?id=com.fluxer"', f'rm:"{ZUNO_URL}"')]
def sri(b): return "sha384-" + base64.b64encode(hashlib.sha384(b).digest()).decode()
files = [p for p in list(R.glob("assets/*.js")) + [R / "index.html", R / "auth-index.html", R / "sw.js"] if p.exists()]
texts = {p: p.read_bytes() for p in files}; orig = dict(texts)
n = 0
for p, b in texts.items():
    for a, z in LINKS:
        if a.encode() in b: b = b.replace(a.encode(), z.encode()); n += 1
    texts[p] = b
print("links replaced:", n)
cur = {}
for _ in range(8):
    repl = {}
    for p, b in texts.items():
        o = cur.get(p, sri(orig[p])); nw = sri(b)
        if o != nw: repl[o] = nw; cur[p] = nw
    if not repl: break
    for p, b in list(texts.items()):
        for a, z in repl.items(): b = b.replace(a.encode(), z.encode())
        texts[p] = b
else: raise SystemExit("SRI did not converge")
for p, b in texts.items():
    if b != orig[p]:
        p.write_bytes(b); print("changed", p.name)
        br = p.with_name(p.name + ".br")
        if br.exists(): br.write_bytes(brotli.compress(b, quality=9))
