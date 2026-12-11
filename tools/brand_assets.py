#!/usr/bin/env python3
"""Brand artwork generator for Zuno editions. One mascot, parameterised colour.
make_edition(out_dir, prefix, bg_hex) writes icons/wordmark/avatars for an edition.
The mascot alpha mask comes from the user's blue mascot PNG (white on #1AC6FF)."""
import io, pathlib, re
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
SRC = pathlib.Path("/workspace/files/uploads/1000020833-4612c6ab7e7c.png")
PATH_1254 = (HERE / "mascot_path_inv.txt").read_text().strip()   # absolute M/L/C/Z, 1254 coords, evenodd
BBOX = (213, 312, 1041, 940)

EDITIONS = {"zuno": "#1AC6FF", "phoenix": "#D0422C"}
AVATAR_PALETTES = {
    # index order matches Fluxer's default avatars 0..5 (0 = brand colour)
    "zuno":    ["#1AC6FF", "#F0B100", "#00BBA7", "#2B7FFF", "#AD46FF", "#6A7282"],
    "phoenix": ["#D0422C", "#E8702A", "#B8321F", "#F08A4B", "#9E2A1A", "#7A5A52"],
}

def hex2rgb(h): h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

_mask = None
def mascot_mask():
    """1254x1254 L-mode alpha of the white mascot (soft edges from the red channel)."""
    global _mask
    if _mask is None:
        r = Image.open(SRC).convert("RGB").split()[0]
        _mask = r.point(lambda v: max(0, min(255, int((v - 40) * 255 / 210))))
    return _mask

def icon(size, bg, round_=False, scale=1.0):
    """Square (or round) icon: white mascot on bg. scale<1 shrinks the mascot."""
    S = 1254
    base = Image.new("RGBA", (S, S), hex2rgb(bg) + (255,))
    white = Image.new("RGBA", (S, S), (255, 255, 255, 255))
    m = mascot_mask()
    if scale != 1.0:
        mm = m.resize((int(S * scale),) * 2, Image.LANCZOS)
        m = Image.new("L", (S, S), 0); o = (S - mm.width) // 2; m.paste(mm, (o, o))
    base.paste(white, (0, 0), m)
    im = base.resize((size, size), Image.LANCZOS)
    if round_:
        from PIL import ImageDraw
        k = Image.new("L", (size * 4,) * 2, 0); ImageDraw.Draw(k).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
        im.putalpha(k.resize((size, size), Image.LANCZOS))
    return im

def path_to_box(target=512, inner=300, path=PATH_1254, bbox=BBOX):
    """Mascot path rescaled so its bbox width is `inner` and centred in a target x target box."""
    x0, y0, x1, y1 = bbox
    s = inner / (x1 - x0); cx = (x0 + x1) / 2; cy = (y0 + y1) / 2
    toks = re.findall(r"[MLCZ]|-?\d+(?:\.\d+)?", path)
    out = []; i = 0; k = 0
    for t in toks:
        if t in "MLCZ": out.append(t); k = 0; continue
        v = float(t)
        v = (v - cx) * s + target / 2 if k % 2 == 0 else (v - cy) * s + target / 2
        out.append(f"{v:.2f}" + ("," if k % 2 == 0 else " ")); k += 1
    return re.sub(r"\s+", " ", "".join(out)).replace(" Z", "Z").strip()

def svg_symbol(bg, size=512):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="{size}" height="{size}">'
            f'<circle cx="256" cy="256" r="256" fill="{bg}"/>'
            f'<path fill="#fff" fill-rule="evenodd" d="{path_to_box()}"/></svg>\n')

def svg_wordmark(bg, text="Zuno"):
    p = path_to_box(94, 56)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="94" viewBox="0 0 300 94">'
            f'<circle cx="47" cy="47" r="40" fill="{bg}"/><path fill="#fff" fill-rule="evenodd" d="{p}"/>'
            f'<text x="100" y="66" fill="#fff" font-family="Inter,Segoe UI,Roboto,Helvetica,Arial,sans-serif" '
            f'font-weight="800" font-size="54" letter-spacing="-1">{text}</text></svg>\n')

def png_bytes(im, **kw):
    b = io.BytesIO(); im.save(b, "PNG", optimize=True, **kw); return b.getvalue()

def make_edition(out, name, bg=None):
    """Writes <name>-icon-{16,32,180,192,512}.png, <name>-favicon.ico, <name>-symbol.svg,
    <name>-wordmark.svg, <name>-avatar-{0..5}.webp/png, <name>-manifest icons. Returns list of files."""
    bg = bg or EDITIONS[name]; out = pathlib.Path(out); out.mkdir(parents=True, exist_ok=True); files = []
    for s in (16, 32, 180, 192, 512):
        p = out / f"{name}-icon-{s}.png"; p.write_bytes(png_bytes(icon(s, bg))); files.append(p)
    icon(256, bg).save(out / f"{name}-favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)]); files.append(out / f"{name}-favicon.ico")
    (out / f"{name}-symbol.svg").write_text(svg_symbol(bg)); (out / f"{name}-wordmark.svg").write_text(svg_wordmark(bg))
    for i, c in enumerate(AVATAR_PALETTES[name]):
        im = icon(512, c, scale=0.78).convert("RGB")
        im.save(out / f"{name}-avatar-{i}.png", optimize=True)
    return files

if __name__ == "__main__":
    import sys
    make_edition(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
