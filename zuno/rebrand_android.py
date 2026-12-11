#!/usr/bin/env python3
"""Rebrand fluxerapp/flutter_client (canary ee607b9) into Zuno.
Usage: rebrand_android.py <flutter_client checkout> <icons dir with mascot_path_inv.txt + source png>"""
import io, pathlib, re, sys, shutil
from PIL import Image
import numpy as np

ROOT = pathlib.Path(sys.argv[1]); WORK = pathlib.Path(sys.argv[2])
HOST = "zuno-fluxer.onrender.com"
SRC_ICON = pathlib.Path("/workspace/files/uploads/1000020833-9bda0f02c050.png")
BG = "#1AC6FF"
PATH = (WORK / "mascot_path_inv.txt").read_text().strip()   # 1254x1254 coords, evenodd
MX0, MY0, MX1, MY1 = 213, 312, 1041, 940                       # mascot bbox in source

def sub_file(p, pairs, count_check=True):
    p = ROOT / p; s = p.read_text(encoding="utf-8"); o = s
    for a, b in pairs:
        if count_check: assert a in s, (p, a)
        s = s.replace(a, b)
    p.write_text(s, encoding="utf-8")

# 1. default server = Zuno
sub_file("lib/core/instance/instance_constants.dart", [
    ("'https://fluxer.com/api/v1'", f"'https://{HOST}/api/v1'"),
    ("'wss://gateway.fluxer.com'", f"'wss://{HOST}/gateway'"),
    ("defaultInstanceInputUrl = 'fluxer.com'", f"defaultInstanceInputUrl = '{HOST}'"),
    ("defaultProductName = 'Fluxer'", "defaultProductName = 'Zuno'"),
])

# 2. user-visible text Fluxer -> Zuno (keep identifiers, X-Fluxer-* headers, client-properties names, legal name)
PLAIN = re.compile(r"(?<![A-Za-z0-9_$])Fluxer(?![A-Za-z0-9_$])")
INFL = re.compile(r"(?<![A-Za-z0-9_$])Fluxer(?=[a-z\u00e0-\u017e])")
KEEP = re.compile(r"X-Fluxer-[A-Za-z-]+|Fluxer Platform AB")
SKIP = {"lib/core/api/fluxer_client_properties.dart"}
total = 0
def rebrand_text(s, inflect):
    held = []
    s = KEEP.sub(lambda m: (held.append(m.group(0)), f"\x00{len(held)-1}\x00")[1], s)
    s, n1 = PLAIN.subn("Zuno", s); n2 = 0
    if inflect: s, n2 = INFL.subn("Zuno", s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: held[int(m.group(1))], s)
    return s, n1 + n2
files = list((ROOT / "lib").rglob("*.dart")) + list((ROOT / "lib/l10n").glob("*.arb"))
for p in files:
    rel = p.relative_to(ROOT).as_posix()
    if rel in SKIP: continue
    s = p.read_text(encoding="utf-8")
    if "Fluxer" not in s: continue
    inflect = rel.startswith("lib/l10n/")
    s2, n = rebrand_text(s, inflect)
    if n: p.write_text(s2, encoding="utf-8"); total += n
print("text replacements:", total)

# 3. Android app id / label
sub_file("android/app/build.gradle.kts", [
    ('applicationId = "com.fluxer"', 'applicationId = "chat.zuno.fluxer"'),
    ('manifestPlaceholders["appLabel"] = "Fluxer"\n        manifestPlaceholders["buildEnvironment"] = "stable"\n        manifestPlaceholders["pushProvider"]',
     'manifestPlaceholders["appLabel"] = "Zuno"\n        manifestPlaceholders["buildEnvironment"] = "stable"\n        manifestPlaceholders["pushProvider"]'),
])
g = (ROOT / "android/app/build.gradle.kts").read_text()
g = g.replace('manifestPlaceholders["appLabel"] = "Fluxer Canary"', 'manifestPlaceholders["appLabel"] = "Zuno Canary"')
g = g.replace('manifestPlaceholders["appLabel"] = "Fluxer Beta"', 'manifestPlaceholders["appLabel"] = "Zuno Beta"')
g = g.replace('manifestPlaceholders["appLabel"] = "Fluxer"', 'manifestPlaceholders["appLabel"] = "Zuno"')
(ROOT / "android/app/build.gradle.kts").write_text(g)
# activity-alias names are built from appIconAliasPrefix (com.fluxer.MainActivity) relative to namespace: keep.

# 4. icons
src = Image.open(SRC_ICON).convert("RGBA")
a = np.asarray(src.convert("RGB")).astype(int)
white = (a.min(axis=2) > 200) & ((a.max(axis=2) - a.min(axis=2)) < 40)
mascot = Image.new("RGBA", src.size, (255, 255, 255, 0))
alpha = Image.fromarray((white * 255).astype("uint8"))
mascot.putalpha(alpha)
mascot = mascot.crop((MX0, MY0, MX1 + 1, MY1 + 1))      # white mascot on transparent

def full_icon(size, round_=False):
    im = src.resize((size, size), Image.LANCZOS)
    if round_:
        m = Image.new("L", (size * 4, size * 4), 0)
        from PIL import ImageDraw
        ImageDraw.Draw(m).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
        im.putalpha(m.resize((size, size), Image.LANCZOS))
    return im

def foreground(size):   # adaptive foreground 108dp canvas, mascot inside the 66dp safe zone
    c = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    w = int(size * 0.50); h = int(w * mascot.height / mascot.width)
    c.paste(mascot.resize((w, h), Image.LANCZOS), ((size - w) // 2, (size - h) // 2), mascot.resize((w, h), Image.LANCZOS))
    return c

res = ROOT / "android/app/src/main/res"
dens = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
for d, f in dens.items():
    md = res / f"mipmap-{d}"
    for p in md.glob("*.webp"):
        n = p.stem
        if n.endswith("_foreground"): img = foreground(int(108 * f))
        elif n.endswith("_background"): img = Image.new("RGBA", (int(108 * f),) * 2, BG)
        else: img = full_icon(int(48 * f), round_=n.endswith("_round"))
        img.save(p, "WEBP", lossless=True)

# vector mascot (for monochrome + notification + splash), viewport = mascot bbox padded
def vector(width_dp, pad, color="#FFFFFFFF", bg=None):
    vw = (MX1 - MX0) * (1 + 2 * pad); vh = vw  # square
    tx = -MX0 + (vw - (MX1 - MX0)) / 2; ty = -MY0 + (vh - (MY1 - MY0)) / 2
    bgp = f'\n    <path android:fillColor="{bg}" android:pathData="M0,0h{vw:.1f}v{vh:.1f}h-{vw:.1f}z"/>' if bg else ""
    return f'''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="{width_dp}dp" android:height="{width_dp}dp"
    android:viewportWidth="{vw:.1f}" android:viewportHeight="{vh:.1f}">{bgp}
  <group android:translateX="{tx:.1f}" android:translateY="{ty:.1f}">
    <path android:fillColor="{color}" android:fillType="evenOdd" android:pathData="{PATH}"/>
  </group>
</vector>
'''
dr = res / "drawable"
(dr / "ic_stat_fluxer.xml").write_text(vector(24, 0.06))
(dr / "ic_launcher_monochrome.xml").write_text(vector(108, 0.62))
(dr / "ic_launcher_foreground.xml").write_text(vector(108, 0.62))
for n in ("fluxer_icon_default_brutalist_foreground", "fluxer_icon_default_canary_brutalist_foreground",
          "fluxer_icon_greyscale_brutalist_foreground", "fluxer_icon_greyscale_foreground"):
    (dr / f"{n}.xml").write_text(vector(108, 0.62))
for n in ("splash_icon", "splash_logo"):
    if (dr / f"{n}.xml").exists():
        old = (dr / f"{n}.xml").read_text()
        wdp = re.search(r'android:width="(\d+)dp"', old).group(1)
        (dr / f"{n}.xml").write_text(vector(int(wdp), 0.9, color=BG.replace("#", "#FF")))
# every adaptive icon: Zuno mascot on #1AC6FF
for p in (res / "mipmap-anydpi-v26").glob("*.xml"):
    p.write_text('''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
''')
for p in list((res / "values").glob("*background.xml")) + list((ROOT / "android/app/src/canary/res/values").glob("*.xml")):
    p.write_text(re.sub(r"#[0-9A-Fa-f]{6,8}", BG, p.read_text()))
for p in (ROOT / "android/app/src/main").glob("*-playstore.png"):
    full_icon(512).save(p)

# 5. Flutter-side artwork
W = 1254
mono = f'<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="{MX0-40} {MY0-140} {MX1-MX0+80} {MX1-MX0+80}"><path fill="currentColor" fill-rule="evenodd" d="{PATH}"/></svg>\n'
sym = mono.replace('fill="currentColor"', 'fill="#fff"')
img = ROOT / "assets/images"
(img / "fluxer-logo-monochrome.svg").write_text(mono)
(img / "fluxer-symbol.svg").write_text(sym)
vb_w = (MX1 - MX0) * 3.6
word = (f'<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="{MX0-20} {MY0-20} {vb_w:.0f} {MY1-MY0+40}">'
        f'<path fill="currentColor" fill-rule="evenodd" d="{PATH}"/>'
        f'<text x="{MX1+70}" y="{MY1-120}" fill="currentColor" font-family="sans-serif" font-weight="700" font-size="560">Zuno</text></svg>\n')
(img / "fluxer-logo-wordmark-monochrome.svg").write_text(word)
(img / "fluxer-logo-text.svg").write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 1374 366"><text x="0" y="300" fill="currentColor" font-family="sans-serif" font-weight="700" font-size="360">Zuno</text></svg>\n')
full_icon(1024).save(img / "app_icon.png")
print("done")
