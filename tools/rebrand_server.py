#!/usr/bin/env python3
"""User-visible "Fluxer" -> "Zuno" in the prebuilt API (dist JS + locale JSON: API errors, emails, receipts).
  rebrand_server.py <release root (has api/dist)> <out root>   -> writes only changed files under out/api/dist
Keeps identifiers, X-Fluxer-* header names, the legal name and UPSTREAM_PRODUCT_NAME (used for logic)."""
import pathlib, re, sys
REL, OUT = map(pathlib.Path, sys.argv[1:3])
WORD = re.compile(r"(?<![A-Za-z0-9_$])Fluxer(?=[a-z\u00e0-\u017e]|(?![A-Za-z0-9_$]))")
KEEP = [r"X-Fluxer-[A-Za-z-]+", r"Fluxer Platform AB", r'UPSTREAM_PRODUCT_NAME = "Fluxer"']
n = files = 0
for p in list((REL / "api/dist").glob("*.js")) + list((REL / "api/dist/locales").rglob("*.json")):
    s = p.read_text(encoding="utf-8")
    if "Fluxer" not in s: continue
    held = []
    def hold(m): held.append(m.group(0)); return f"\x00{len(held)-1}\x00"
    t = s
    for rx in KEEP: t = re.sub(rx, hold, t)
    t, c = WORD.subn("Zuno", t)
    t = re.sub(r"\x00(\d+)\x00", lambda m: held[int(m.group(1))], t)
    if c:
        d = OUT / p.relative_to(REL); d.parent.mkdir(parents=True, exist_ok=True); d.write_text(t, encoding="utf-8")
        n += c; files += 1
print(f"server: {n} replacements in {files} files")
