// Point d'entrée : événements de l'écran principal, rafraîchissements, démarrage
import { $, store } from "./outils.js";
import { kind, KINDS } from "./config.js";
import { protectStorage, site, state } from "./etat.js";
import { pruneCache } from "./donnees.js";
import { render } from "./rendu.js";
import { load, loadOverview, openSite, refresh, refreshLive } from "./chargement.js";
import { addKnownLandings, openLimits, openModel, openSites, pgeNear } from "./feuilles.js";
import { initUpdates } from "./maj.js";
import { flyHeader } from "./vol.js";
import { closePicks, noteToggled, openPicks } from "./terrains.js";

flyHeader(document.querySelector(".sky .wing"));
pruneCache();
if (state.sites.length) protectStorage();

$("days").addEventListener("click", (e) => {
  const b = e.target.closest("[data-day]"); if (!b) return;
  state.dayIdx = +b.dataset.day; state.hourSel = null; render();
});

// « toggle » ne remonte pas : on l'écoute à la descente, pour garder ouvertes les consignes dépliées
$("main").addEventListener("toggle", (e) => { if (e.target.matches?.("[data-note]")) noteToggled(e.target); }, true);

$("main").addEventListener("click", (e) => {
  const w = e.target.closest("[data-start]");
  if (w) {
    openSites({ near: "search", search: "search", manual: "form" }[w.dataset.start]);
    if (w.dataset.start === "near") pgeNear();
    else if (w.dataset.start === "search") $("pge-q").focus();
    else if (w.dataset.start === "import") $("importFile").click();
    else $("sf-name").focus();
    return;
  }
  const o = e.target.closest("[data-ov-site]");
  if (o) { openSite(o.dataset.ovSite, o.dataset.ovDate || null); return; }
  const tp = e.target.closest("[data-terrain]"), tc = e.target.closest("[data-terrain-change]");
  if (tp || tc) {
    const [part, id] = (tp ? tp.dataset.terrain : `${tc.dataset.terrainChange}:`).split(":"), s = site(), at = part === "land" ? s.land : s;
    if (tp) { at.terrain = +id; closePicks(part, s); } else { delete at.terrain; openPicks(part, s); }
    store.set("sites", state.sites); render();
    return;
  }
  const b = e.target.closest("[data-hour]"); if (!b) return;
  state.hourSel = +b.dataset.hour; render();
  // Choisie dans la liste du bas, l'heure remonte au verdict ; choisie dans la bande, on y est déjà
  if (b.closest(".hours")) document.querySelector(".verdict")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
});

$("refreshBtn").addEventListener("click", () => refresh(true));

$("status").addEventListener("click", (e) => { if (e.target.closest("[data-model]")) openModel(); });

$("backBtn").addEventListener("click", () => { window.scrollTo(0, 0); loadOverview(); });

$("siteBtn").addEventListener("click", () => openSites());

$("sitesBtn").addEventListener("click", () => openSites());

$("limitsBtn").addEventListener("click", () => openLimits(kind(site())));

$("limitsVolBtn").addEventListener("click", () => openLimits(KINDS.deco));

$("limitsGBtn").addEventListener("click", () => openLimits(KINDS.gonflage));

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  const stale = (at) => !at || Date.now() - at > 30 * 60 * 1000;
  if (state.view === "overview") { if (stale(state.ov && state.ov.fetchedAt)) loadOverview(); }
  else if (stale(state.fetchedAt)) load();
  else refreshLive();
});

// La balise émet toutes les ~4 min : on la resuit en continu, sans retoucher aux prévisions
setInterval(() => { if (document.visibilityState === "visible" && state.view === "site") refreshLive(); }, 4 * 60 * 1000);

initUpdates();

// Accès de débogage depuis la console (et pour les pages de contrôle) : les modules ne sont pas globaux
window.deco = { state, site, load, loadOverview, openSite, refresh };

loadOverview();

// Sites d'avant les atterros : on complète ceux que ParaglidingEarth ou les préréglages connaissent, puis on recharge
addKnownLandings().then((changed) => { if (changed) refresh(); }).catch(() => {});
