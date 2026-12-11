#!/usr/bin/env python3
"""Zuno Phoenix: red (#D0422C) edition of the Zuno Android app (branch fluxer-android).
Usage: rebrand_phoenix.py <checkout> <red mascot jpg> <mascot_path_inv.txt>"""
import pathlib, re, sys, colorsys
from PIL import Image, ImageDraw
ROOT = pathlib.Path(sys.argv[1]); SRC = pathlib.Path(sys.argv[2]); PATH = pathlib.Path(sys.argv[3]).read_text().strip()
RED = "#D0422C"; MX0, MY0, MX1, MY1 = 213, 312, 1041, 940   # mascot bbox in 1254 path coords
def sub(p, pairs):
    p = ROOT / p; s = p.read_text(encoding="utf-8")
    for a, b in pairs:
        assert a in s, (p, a); s = s.replace(a, b)
    p.write_text(s, encoding="utf-8")

# 1. ids / names
sub("android/app/build.gradle.kts", [('applicationId = "chat.zuno.app2"', 'applicationId = "chat.zuno.phoenix2"')])
g = (ROOT / "android/app/build.gradle.kts").read_text()
g = re.sub(r'manifestPlaceholders\["appLabel"\] = "Zuno"', 'manifestPlaceholders["appLabel"] = "Zuno Phoenix"', g)
# arm64-v8a only (drops other-ABI prebuilts from plugins)
if "abiFilters" not in g:
    g = g.replace('applicationId = "chat.zuno.phoenix2"', 'applicationId = "chat.zuno.phoenix2"\n        ndk { abiFilters += listOf("arm64-v8a") }', 1)
(ROOT / "android/app/build.gradle.kts").write_text(g)
sub("lib/core/api/fluxer_client_properties.dart", [("'Zuno Android'", "'Zuno Phoenix Android'")])
sub("lib/core/instance/instance_constants.dart", [("defaultProductName = 'Zuno'", "defaultProductName = 'Zuno Phoenix'")])

# 2. Flutter theme: brand hue 242/245 (indigo) -> #D0422C (hsl 8,65,49)
h, l, s = colorsys.rgb_to_hls(0xD0 / 255, 0x42 / 255, 0x2C / 255)
H = round(h * 360); S = round(s * 100); L = round(l * 100)
for f in ("coal", "dark", "dark_legacy", "light"):
    p = ROOT / f"lib/core/theme/themes/{f}.dart"; t = p.read_text()
    t = t.replace("final Color brandPrimary = hsl(242, 70 * saturationFactor, 55);", f"final Color brandPrimary = hsl({H}, {S} * saturationFactor, {L});")
    t = t.replace("final Color brandSecondary = hsl(242, 60 * saturationFactor, 49);", f"final Color brandSecondary = hsl({H}, {S - 5} * saturationFactor, {L - 6});")
    t = t.replace("final Color brandPrimaryLight = hsl(242, 100 * saturationFactor, 84);", f"final Color brandPrimaryLight = hsl({H}, 100 * saturationFactor, 84);")
    t = t.replace("hsl(245, 100 * saturationFactor, 80)", f"hsl({H}, 100 * saturationFactor, 80)")
    assert "hsl(242" not in t and "hsl(245" not in t, f
    p.write_text(t)

# 3. icons from the red mascot jpg
src = Image.open(SRC).convert("RGB"); W = src.size[0]
mask = src.split()[1].point(lambda v: max(0, min(255, int((v - 66) * 255 / 189))))   # white mascot alpha (G channel: 66 on red bg)
bb = mask.point(lambda v: 255 if v > 128 else 0).getbbox()
mascot = Image.new("RGBA", src.size, (255, 255, 255, 255)); mascot.putalpha(mask); mascot = mascot.crop(bb)
def full_icon(size, round_=False):
    im = src.resize((size, size), Image.LANCZOS).convert("RGBA")
    if round_:
        m = Image.new("L", (size * 4,) * 2, 0); ImageDraw.Draw(m).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
        im.putalpha(m.resize((size, size), Image.LANCZOS))
    return im
def foreground(size):
    c = Image.new("RGBA", (size, size), (0, 0, 0, 0)); w = int(size * 0.50); h = int(w * mascot.height / mascot.width)
    m = mascot.resize((w, h), Image.LANCZOS); c.paste(m, ((size - w) // 2, (size - h) // 2), m); return c
res = ROOT / "android/app/src/main/res"
for d, f in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    for p in (res / f"mipmap-{d}").glob("*.webp"):
        n = p.stem
        if n.endswith("_foreground"): img = foreground(int(108 * f))
        elif n.endswith("_background"): img = Image.new("RGBA", (int(108 * f),) * 2, RED)
        else: img = full_icon(int(48 * f), round_=n.endswith("_round"))
        img.save(p, "WEBP", lossless=True)
for p in list((res / "values").glob("*background.xml")) + list((ROOT / "android/app/src/canary/res/values").glob("*.xml")):
    p.write_text(re.sub(r"#1AC6FF", RED, p.read_text(), flags=re.I))
for p in (ROOT / "android/app/src/main").glob("*-playstore.png"): full_icon(512).save(p)
# splash: mascot in red, warm stars, dark warm background
for n in ("splash_icon", "splash_logo"):
    p = res / "drawable" / f"{n}.xml"; t = p.read_text()
    assert re.search(r"#FF1AC6FF", t, re.I), n
    p.write_text(re.sub(r"#FF1AC6FF", "#FFD0422C", t, flags=re.I))
p = res / "drawable/splash_starfield.xml"; t = p.read_text()
for a, b in (("D3C7FF", "FFD0C7"), ("D5CAFF", "FFD2CA"), ("EDE7FF", "FFEBE7")): t = re.sub(a, b, t, flags=re.I)
p.write_text(t)
sub("android/app/src/main/res/values/colors.xml", [("#080616", "#160806")])
img = ROOT / "assets/images"; full_icon(1024).save(img / "app_icon.png")
print("phoenix rebrand done; brand hsl", H, S, L)
