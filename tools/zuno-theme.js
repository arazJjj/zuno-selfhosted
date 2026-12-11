/* Zuno brand runtime: edition switch (Zuno blue default / __ALTNAME__), icon swaps, welcome popup,
   AGPL credit line. No reload needed: everything is CSS variables + attribute swaps. */
(() => {
  const HAS_ALT = __HAS_ALT__, ALT = "__ALTNAME__", KEY = "zuno:edition";
  const COL = { zuno: "__BRAND__", [ALT]: "__ALT__" };
  const AVMAP = __AVMAP__;
  const D = "__MASCOT_D__";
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
