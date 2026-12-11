#!/usr/bin/env python3
"""One-time source rebrand Stoat/Revolt -> Zuno for stoatchat/for-web @ 7e46da7.
Idempotent: running it twice is harmless. Run from zuno-web/ root."""
import re, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
C = ROOT / "packages/client"
WORD = re.compile(r"\bStoat\b|\bRevolt\b")
SKIP = {"components/auth/src/flows/MailProvider.tsx"}  # mail-provider label for revolt.wtf webmail

def sub_file(p, pairs, regex=False):
    s = p.read_text(encoding="utf-8"); o = s
    for a, b in pairs:
        s = re.sub(a, b, s) if regex else s.replace(a, b)
    if s != o:
        p.write_text(s, encoding="utf-8"); print("patched", p.relative_to(ROOT))
    return s != o

# 1. user-visible strings in TS/TSX (word-boundary: identifiers like isStoat/StoatFile untouched)
for d in ("components", "src"):
    for p in (C / d).rglob("*"):
        if p.suffix in (".ts", ".tsx") and str(p.relative_to(C)) not in SKIP:
            s = p.read_text(encoding="utf-8")
            # keep the attribution line "Based on Stoat (stoat.chat)" intact
            n = "\n".join(l if "Based on Stoat" in l else WORD.sub("Zuno", l) for l in s.split("\n"))
            if n != s:
                p.write_text(n, encoding="utf-8"); print("strings", p.relative_to(ROOT))

# 2. translation catalogs (msgid + msgstr kept in sync so translations survive lingui extract)
for p in (C / "components/i18n/catalogs").rglob("messages.po"):
    s = p.read_text(encoding="utf-8")
    n = WORD.sub("Zuno", s).replace("ستوت", "زونو")
    # inflected forms inside translations (Stoatin, Stoatu, 登出Stoat...): msgstr lines only
    n = "\n".join(re.sub(r"(?<![A-Za-z])(Stoat|Revolt)", "Zuno", l) if l.startswith(("msgstr", '"', "#~ msgstr", '#~ "')) else l
                   for l in n.split("\n"))
    if n != s: p.write_text(n, encoding="utf-8")

# 3. index.html
sub_file(C / "index.html", [
    ("<title>Stoat</title>", "<title>Zuno</title>"),
    ('<meta name="theme-color" content="#000">', '<meta name="theme-color" content="#0FC4FD">'),
    ('<link rel="shortcut icon" type="image/png" href="./public/assets/web/icon.ico">',
     '<link rel="shortcut icon" href="./public/assets/web/icon.ico">\n  <link rel="icon" type="image/png" sizes="32x32" href="./public/assets/web/favicon-32x32.png">\n  <link rel="apple-touch-icon" sizes="180x180" href="./public/assets/web/apple-touch-icon.png">'),
])

# 4. PWA manifest
sub_file(C / "vite.config.ts", [
    ('name: "Stoat",', 'name: "Zuno",'),
    ('short_name: "Stoat",', 'short_name: "Zuno",'),
    ('description: "User-first open source chat platform.",',
     'description: "Zuno chat. Based on Stoat (stoat.chat), AGPL-3.0.",'),
    ('background_color: "#101823",', 'background_color: "#0FC4FD",'),
    ('theme_color: "#101823",', 'theme_color: "#0FC4FD",'),
])

# 5. accent #0FC4FD by default (light + dark), offered in the palette
sub_file(C / "components/state/stores/Theme.ts", [('m3Accent: "#5470ec",', 'm3Accent: "#0FC4FD",')])
sub_file(C / "components/app/interface/settings/user/appearance/AppearanceMenu.tsx",
         [('"#FF5733",\n', '"#0FC4FD",\n                "#FF5733",\n')] if '"#0FC4FD"' not in
         (C / "components/app/interface/settings/user/appearance/AppearanceMenu.tsx").read_text() else [])
mt = C / "components/ui/themes/materialTheme.ts"
if "ZUNO_BRAND" not in mt.read_text():
    sub_file(mt, [("""  return {
    primary: hexFromArgb(scheme.primary),
    "on-primary": hexFromArgb(scheme.onPrimary),""",
"""  // ZUNO_BRAND: with the default Zuno accent, pin primary to exactly #0FC4FD
  // in both light and dark mode (Material You would otherwise shift its tone).
  const zunoBrand = accent.toLowerCase() === "#0fc4fd";
  return {
    primary: zunoBrand ? "#0FC4FD" : hexFromArgb(scheme.primary),
    "on-primary": zunoBrand ? "#00242F" : hexFromArgb(scheme.onPrimary),""")])

# 6. Attribution in Settings sidebar footer (About)
us = C / "components/app/interface/settings/UserSettings.tsx"
if "Based on Stoat" not in us.read_text():
    sub_file(us, [("""            <span class={css({ userSelect: "all" })}>{pkg.version}</span>
          </Text>""", """            <span class={css({ userSelect: "all" })}>{pkg.version}</span>
          </Text>
          <Text class="label">
            <a
              href="https://github.com/stoatchat/for-web"
              target="_blank"
              rel="noreferrer"
            >
              Zuno. Based on Stoat (stoat.chat), AGPL-3.0. Source code
            </a>
          </Text>""")])

# 7. Login page footer: replace Stoat's legal/social links with attribution + source
ap = C / "components/auth/src/AuthPage.tsx"
s = ap.read_text()
if "Based on Stoat" not in s:
    if True:
        s = s.replace("""              <a href="https://stoat.chat/terms" target="_blank">
                <Trans>Terms</Trans>
              </a>
              <a href="https://stoat.chat/privacy" target="_blank">
                <Trans>Privacy</Trans>
              </a>
              <a href="https://support.stoat.chat/" target="_blank">
                <Trans>Help</Trans>
              </a>""", """              <a href="https://github.com/stoatchat/for-web" target="_blank">
                Zuno. Based on Stoat (stoat.chat), AGPL-3.0
              </a>""")
        ap.write_text(s); print("patched AuthPage footer")

# 8. Home: hide "Donate" (it pays upstream Stoat) on non-official instances
hm = C / "src/interface/Home.tsx"
s = hm.read_text()
if "ZUNO_HIDE_DONATE" not in s:
    i = s.find("<Trans>Donate to Zuno</Trans>")
    start = s.rfind("<CategoryButton", 0, i)
    end = s.find("</CategoryButton>", i) + len("</CategoryButton>")
    if i > 0:
        s = s[:start] + "{/* ZUNO_HIDE_DONATE */}\n            <Show when={instance.isStoat}>\n            " + s[start:end] + "\n            </Show>" + s[end:]
        hm.write_text(s); print("patched Home donate")

# 9. package metadata
sub_file(C / "package.json", [('"name": "client"', '"name": "client"')])
print("rebrand done")
