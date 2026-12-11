/* Zuno brand runtime: edition switch (Zuno blue default / phoenix), icon swaps, welcome popup,
   AGPL credit line. No reload needed: everything is CSS variables + attribute swaps. */
(() => {
  const HAS_ALT = false, ALT = "phoenix", KEY = "zuno:edition";
  const COL = { zuno: "#1AC6FF", [ALT]: "#D0422C" };
  const AVMAP = {"1ade7b97ba42e9e3.png": 2, "20d829632824955f.png": 5, "244b701b31f00db7.png": 2, "303631b8bf18468b.png": 3, "55731d8a820bc13d.png": 0, "5b9b0fae9b292620.png": 1, "673294e84c0618b3.png": 1, "76826dab026cf0b5.png": 0, "8f5f86e0d978a094.png": 4, "cab9555d8ab0e47f.png": 5, "f31953b0276509c5.png": 3, "fad8e8a29dc20a37.png": 4};
  const D = "M180.82,369.77 C180.42,369.59 176.98,368.36 173.21,367.01 C161.11,362.74 144.62,355.31 133.36,349.01 C123.43,343.46 108.28,333.54 107.81,332.23 C107.30,330.89 106.76,325.09 106.33,315.78 C105.57,299.80 106.62,282.88 109.48,264.33 C114.51,231.62 128.07,197.78 148.93,165.78 L151.87,161.25 L156.94,159.01 C173.21,151.83 189.19,146.87 207.45,143.32 C211.07,142.59 212.88,142.41 213.32,142.63 C214.04,143.03 215.38,145.60 218.68,152.92 C219.95,155.71 221.14,158.21 221.36,158.50 C221.62,158.83 222.23,158.93 223.39,158.79 C224.30,158.64 228.03,158.17 231.72,157.67 C242.59,156.22 248.83,155.89 260.09,156.11 C270.17,156.33 275.46,156.76 284.73,158.17 C287.30,158.57 289.77,158.90 290.13,158.90 C290.64,158.90 291.11,158.21 291.98,156.25 C294.44,150.64 298.39,142.99 299.01,142.67 C300.13,142.05 313.43,144.95 325.24,148.36 C336.51,151.58 349.30,156.22 357.81,160.09 C360.93,161.51 360.96,161.54 365.49,168.68 C394.22,213.93 407.34,259.77 406.25,311.25 C406.04,321.25 405.31,330.64 404.66,332.34 C403.97,334.12 390.06,343.32 378.54,349.62 C365.31,356.91 346.98,364.84 333.86,369.01 C328.72,370.67 329.01,370.78 326.04,366.22 C319.15,355.67 313.46,345.93 313.68,344.95 C313.75,344.55 315.20,343.79 317.78,342.78 C325.71,339.70 335.89,334.77 337.34,333.32 C338.39,332.23 337.96,331.43 335.13,329.30 L332.38,327.23 L330.89,327.81 C330.06,328.14 327.81,329.08 325.93,329.91 C303.79,339.70 279.15,344.15 250.75,343.57 C236.33,343.28 225.53,341.91 212.52,338.79 C203.14,336.51 191.94,332.63 183.57,328.79 C181.91,327.99 180.42,327.38 180.24,327.38 C180.09,327.38 178.75,328.21 177.23,329.22 C174.84,330.82 174.48,331.18 174.48,332.12 C174.48,333.17 174.73,333.32 181.29,336.54 C187.12,339.44 191.54,341.40 197.38,343.83 C198.21,344.15 198.75,344.62 198.75,344.99 C198.75,346.25 192.41,357.20 186.87,365.49 C184.01,369.80 183.72,370.13 182.67,370.09 C182.05,370.09 181.22,369.95 180.82,369.77ZM211.00,297.81 C216.69,296.65 221.33,294.01 225.46,289.55 C228.25,286.54 229.88,284.01 231.33,280.38 C233.25,275.67 233.72,272.99 233.68,267.05 C233.64,262.27 233.54,261.22 232.67,258.43 C228.97,246.11 219.80,238.28 207.99,237.30 C203.86,236.94 199.30,237.92 194.77,240.13 C191.47,241.72 190.53,242.38 187.85,245.09 C181.76,251.22 178.79,258.46 178.75,267.23 C178.72,276.29 181.51,283.54 187.41,289.73 C192.12,294.66 197.01,297.16 203.83,298.17 C205.96,298.46 208.39,298.36 211.00,297.81ZM313.10,297.27 C321.04,294.84 327.27,289.26 330.96,281.29 C332.92,277.12 333.57,274.26 333.79,269.30 C334.22,259.70 331.36,251.83 325.06,245.20 C319.70,239.55 310.49,236.36 302.85,237.52 C296.65,238.46 292.12,240.86 287.34,245.64 C283.83,249.19 281.76,252.52 280.09,257.45 C276.25,268.75 279.62,282.81 288.10,290.75 C292.88,295.24 296.51,296.98 303.46,298.17 C305.38,298.50 310.67,298.03 313.10,297.27Z";
  const root = document.documentElement;
  const get = () => { try { const v = localStorage.getItem(KEY); return HAS_ALT && v === ALT ? ALT : "zuno"; } catch { return "zuno"; } };
  const logo = (c) => `<svg viewBox="0 0 512 512" aria-hidden="true"><circle cx="256" cy="256" r="256" fill="${c}"/><path fill="#fff" fill-rule="evenodd" d="${D}"/></svg>`;

  // ---- image swaps -------------------------------------------------------------------------
  const altSrc = (src) => {
    let m;
    if (/\/web\/zuno-icon-(\d+)\.png/.test(src)) return src.replace(/\/web\/zuno-icon-/, `/web/${ALT}-icon-`);
    if (/\/web\/zuno-wordmark\.svg/.test(src)) return src.replace("/web/zuno-wordmark.svg", `/web/${ALT}-wordmark.svg`);
    if (/\/web\/(favicon-(16|32)x\d+\.png)/.test(src)) return src.replace(/\/web\/favicon-(\d+)x\d+\.png/, `/web/${ALT}-icon-$1.png`);
    if (/\/web\/apple-touch-icon\.png/.test(src)) return src.replace("/web/apple-touch-icon.png", `/web/${ALT}-icon-180.png`);
    if ((m = src.match(/\/avatars\/(?:neutral\/)?([0-5])\.png/))) return src.replace(m[0], `/web/${ALT}-avatar-${m[1]}.png`);
    if ((m = src.match(/\/assets\/([0-9a-f]{16}\.png)/)) && m[1] in AVMAP) return src.replace(m[0], `/web/${ALT}-avatar-${AVMAP[m[1]]}.png`);
    return null;
  };
  const swapEl = (el, attr, ed) => {
    const cur = el.getAttribute(attr); if (!cur) return;
    if (ed === ALT) {
      if (cur.includes(`/web/${ALT}-`)) return;
      const n = altSrc(cur); if (!n) return;
      el.setAttribute("data-zuno-orig", cur); el.setAttribute(attr, n);
    } else {
      const orig = el.getAttribute("data-zuno-orig"); if (!orig) return;
      el.removeAttribute("data-zuno-orig"); if (cur.includes(`/web/${ALT}-`)) el.setAttribute(attr, orig);
    }
  };
  const swapAll = (ed, scope = document) => {
    scope.querySelectorAll?.("img[src]").forEach((i) => swapEl(i, "src", ed));
    if (scope === document) {
      document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"]').forEach((l) => swapEl(l, "href", ed));
      const man = document.querySelector('link[rel="manifest"]');
      if (man) man.setAttribute("href", ed === ALT ? `/web/${ALT}-manifest.json` : "/manifest.json");
      document.querySelectorAll('meta[name="msapplication-TileColor"],meta[name="msapplication-navbutton-color"]').forEach((m) => m.setAttribute("content", COL[ed]));
    }
  };

  // ---- apply -------------------------------------------------------------------------------
  const apply = (ed) => {
    if (ed === ALT) root.setAttribute("data-zuno-edition", ALT); else root.removeAttribute("data-zuno-edition");
    swapAll(ed); syncPicker();
  };
  const welcome = (ed) => {
    document.querySelector(".zuno-welcome")?.remove();
    const w = document.createElement("div"); w.className = "zuno-welcome"; w.setAttribute("role", "dialog"); w.setAttribute("aria-modal", "true");
    const t = ed === ALT ? "Welcome to Zuno Phoenix" : "Welcome back to Zuno";
    const s = ed === ALT ? "Red-orange, lighter and quicker. Switch back anytime in Appearance." : "Classic blue Zuno is back.";
    w.innerHTML = `<div class="zuno-welcome-card" style="background:${COL[ed]}">${logo(COL[ed])}<h2></h2><p></p><button type="button" style="color:${COL[ed]}">OK</button></div>`;
    w.querySelector("h2").textContent = t; w.querySelector("p").textContent = s;
    w.querySelector("svg circle").setAttribute("fill", "rgba(255,255,255,.18)");
    const close = () => w.remove();
    w.querySelector("button").onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k, true); } }, true);
    document.body.appendChild(w); w.querySelector("button").focus();
  };
  const setEdition = (ed) => {
    if (ed === get()) return;
    try { localStorage.setItem(KEY, ed); } catch {}
    apply(ed); welcome(ed);
    try { window.dispatchEvent(new CustomEvent("zuno:edition", { detail: ed })); } catch {}
  };
  window.zunoSetEdition = setEdition; window.zunoGetEdition = get;

  // ---- picker in Settings > Appearance -----------------------------------------------------
  function syncPicker() {
    const ed = get();
    document.querySelectorAll(".zuno-ed-btn").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.ed === ed)));
  }
  const addPicker = () => {
    if (!HAS_ALT) return;
    const g = document.querySelector('[data-flx="user.appearance-tab.theme.theme-tab-content.theme-button-group"]');
    if (!g || g.parentElement.querySelector(".zuno-ed")) return;
    const box = document.createElement("div"); box.className = "zuno-ed";
    box.innerHTML = `<div class="zuno-ed-title">Zuno style</div><div class="zuno-ed-row" role="radiogroup" aria-label="Zuno style">
      <button type="button" role="radio" class="zuno-ed-btn" data-ed="zuno">${logo(COL.zuno)}<span>Zuno</span></button>
      <button type="button" role="radio" class="zuno-ed-btn" data-ed="${ALT}">${logo(COL[ALT])}<span>Phoenix</span></button></div>
      <div class="zuno-ed-note">Phoenix: red-orange look, quicker animations. Works with any light/dark theme above.</div>`;
    box.querySelectorAll(".zuno-ed-btn").forEach((b) => (b.onclick = () => setEdition(b.dataset.ed)));
    g.insertAdjacentElement("afterend", box); syncPicker();
  };
  const addCredit = () => {
    document.querySelectorAll('[data-flx="app.desktop-settings-view.footer-content"],[data-flx="app.mobile-settings-components.mobile-settings-list.footer"]').forEach((f) => {
      if (f.querySelector(".zuno-credit")) return;
      const c = document.createElement("div"); c.className = "zuno-credit";
      c.innerHTML = 'Zuno is based on Fluxer, AGPL-3.0 · <a href="https://github.com/arazJjj/zuno-selfhosted/tree/fluxer" target="_blank" rel="noopener">source</a>';
      f.appendChild(c);
    });
  };

  // ---- boot --------------------------------------------------------------------------------
  const ed0 = get(); if (ed0 === ALT) root.setAttribute("data-zuno-edition", ALT);
  let queued = false;
  const tick = () => { queued = false; const ed = get(); if (ed === ALT) swapAll(ed); addPicker(); addCredit(); };
  const start = () => {
    apply(get()); tick();
    new MutationObserver((ms) => {
      if (get() === ALT) for (const m of ms) if (m.type === "attributes" && m.target.tagName === "IMG") swapEl(m.target, "src", ALT);
      if (!queued) { queued = true; requestAnimationFrame(tick); }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  };
  window.addEventListener("storage", (e) => { if (e.key === KEY) apply(get()); });
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
