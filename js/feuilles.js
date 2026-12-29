// Feuilles : limites, modèle météo, mes sites et recherche ParaglidingEarth
import { $, cardinal, el, esc, fetchT, fold, km, kmText, parisParts, store } from "./outils.js";
import { DEFAULT_LIMITS, DEFAULT_LIMITS_G, DEFAULT_SITES, kind, KINDS, LEVEL_NAMES, MODEL_INFO, MODELS } from "./config.js";
import { byHome, homeKm, protectStorage, site, state, storageProtected } from "./etat.js";
import { nearestBeacon } from "./balise.js";
import { banAt, loadTerrains } from "./terrains.js";
import { render } from "./rendu.js";
import { loadOverview, openSite, reevaluate, refresh } from "./chargement.js";

// Limites d'un type de site (celui affiché, ou au choix depuis le tableau) ; le modèle météo est commun
let limitsKind = KINDS.deco;

export function openLimits(K) {
  limitsKind = K;
  const L = state[K.key];
  $("limitsTitle").textContent = K.limitsTitle;
  $("limitsForm").innerHTML = `<div class="levels" role="group" aria-label="Niveau">${Object.entries(LEVEL_NAMES).map(([k, n]) =>
      `<button type="button" data-level="${k}" aria-pressed="false">${n}</button>`).join("")}</div>
    <p class="hint" id="levelHint"></p>` + K.fields.map(([k, label, sub]) =>
    `<label class="field"><span>${label}<small>${sub}</small></span><input type="number" name="${k}" value="${L[k]}" inputmode="numeric"></label>`
  ).join("") + `
    <div class="actions">
      <button type="submit" class="btn primary">Enregistrer les limites</button>
    </div>`;
  markLevel();
  $("limitsDlg").showModal();
}

// Le niveau dont les valeurs sont celles du formulaire, sinon « personnalisé »
function markLevel() {
  const f = $("limitsForm"), levels = limitsKind.levels;
  const cur = Object.keys(levels).find((k) => Object.entries(levels[k]).every(([n, v]) => +el(f, n).value === v));
  f.querySelectorAll("[data-level]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.level === cur)));
  $("levelHint").textContent = (cur ? `Repères ${LEVEL_NAMES[cur].toLowerCase()}` : "Réglages personnalisés")
    + ", indicatifs : ajuste-les avec ton moniteur.";
}

$("limitsForm").addEventListener("click", (e) => {
  const b = e.target.closest("[data-level]"); if (!b) return;
  const f = $("limitsForm");
  Object.entries(limitsKind.levels[b.dataset.level]).forEach(([n, v]) => { el(f, n).value = v; });
  markLevel();
});

$("limitsForm").addEventListener("input", (e) => { if (e.target.type === "number") markLevel(); });

$("limitsForm").addEventListener("submit", () => {
  const fd = new FormData($("limitsForm")), K = limitsKind;
  const next = { ...state[K.key] };
  for (const [k] of K.fields) { const n = parseFloat(fd.get(k)); if (!Number.isNaN(n)) next[k] = n; }
  state[K.key] = next; store.set(K.key, next);
  reevaluate(); render();
});

export function openModel() {
  $("modelForm").innerHTML = `<p class="hint">Il donne le verdict principal. Météo-France, ICON et ECMWF restent comparés.</p>
    ${Object.entries(MODELS).map(([k, n]) => `<label class="choice"><input type="radio" name="model" value="${k}"${k === state.limits.model ? " checked" : ""}>
      <span><b>${n}</b><small>${MODEL_INFO[k]}</small></span></label>`).join("")}
    <div class="actions"><button type="submit" class="btn primary">Utiliser ce modèle</button></div>`;
  $("modelDlg").showModal();
}

$("modelForm").addEventListener("submit", () => {
  const m = new FormData($("modelForm")).get("model");
  if (!m || m === state.limits.model) return;
  state.limits.model = m; store.set("limits", state.limits);
  refresh();
});

// Une seule feuille, trois vues qui se remplacent : la liste, la recherche d'un déco, le formulaire
let formFrom = "list"; // d'où l'on est venu au formulaire, pour y revenir
export function openSites(view = "list") {
  renderHome(); renderSitesList(); resetSiteForm(); resetSearch(); backupHint();
  formFrom = "list";
  $("sitesDlg").showModal();
  showView(view);
}

function showView(view) {
  $("listView").hidden = view !== "list"; $("addView").hidden = view === "list";
  $("pgeSearch").hidden = view !== "search"; $("siteForm").hidden = view !== "form";
  if (view === "search") $("siteFormTitle").textContent = "Ajouter un site";
  $("sitesDlg").scrollTop = 0;
  $(view === "list" ? "listTitle" : "siteFormTitle").focus({ preventScroll: true });
}

function resetSearch() { $("pge-q").value = ""; $("pgeResults").innerHTML = ""; }

$("addBtn").addEventListener("click", () => { resetSearch(); showView("search"); });
$("manualBtn").addEventListener("click", () => { resetSiteForm(); formFrom = "search"; showView("form"); });
$("siteBack").addEventListener("click", () => showView($("siteForm").hidden ? "list" : formFrom));

// ---------- Chez moi : la commune de résidence, pour classer les sites par distance ----------
// Le service de recherche de communes d'Open-Meteo : gratuit, sans clé, et l'appli lui parle déjà
let homeHits = [], homeGen = 0, homeTimer = null;

function renderHome(editing = false) {
  const h = state.home, now = $("homeNow");
  now.hidden = !h || editing;
  $("homeSearch").hidden = !!h && !editing;
  if (h) now.innerHTML = `<span>Ma commune : <b>${esc(h.name)}</b>${h.area ? ` <small>${esc(h.area)}</small>` : ""}</span>
    <button type="button" class="btn" data-home-edit>Changer</button><button type="button" class="btn" data-home-clear>Retirer</button>`;
  $("home-q").value = ""; $("homeResults").innerHTML = "";
  // Deux boutons côte à côte : on raccourcit pour que les deux se lisent en entier
  $("pgeHome").hidden = !h;
  $("pgeNear").textContent = h ? "Autour de moi" : "Décos autour de moi";
  if (h) $("pgeHome").textContent = `Autour de ${h.name}`;
}

async function homeSearch() {
  const q = $("home-q").value.trim(), out = $("homeResults"), gen = ++homeGen;
  if (q.length < 2) { out.innerHTML = ""; return; }
  try {
    const r = await fetchT(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=fr&format=json`);
    const j = await r.json();
    if (gen !== homeGen) return; // une frappe plus récente a pris le relais
    homeHits = (j.results || []).map((x) => ({ name: x.name, lat: x.latitude, lon: x.longitude,
      area: [x.admin2 || x.admin1, x.country_code !== "FR" ? x.country : null].filter(Boolean).join(", ") }));
    out.innerHTML = homeHits.length ? homeHits.map((x, i) => `<div class="pge-item"><button type="button" class="pge-pick" data-home="${i}">
      <b>${esc(x.name)}</b><small>${esc(x.area)}</small></button></div>`).join("") : `<p class="hint">Aucune commune trouvée.</p>`;
  } catch {
    if (gen === homeGen) out.innerHTML = `<p class="hint">Recherche impossible pour l'instant : vérifie ta connexion.</p>`;
  }
}

function setHome(h) {
  state.home = h;
  store.set("home", h);
  renderHome(); renderSitesList();
  if (state.view === "overview") render(); // le tableau se reclasse derrière la feuille, sans rien recharger
}

// Sous la liste, le champ et ses résultats finiraient sous le clavier : on les remonte
$("home-q").addEventListener("focus", () => $("home").scrollIntoView({ block: "start" }));
$("home-q").addEventListener("input", () => { clearTimeout(homeTimer); homeTimer = setTimeout(homeSearch, 300); });
$("home").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.home) setHome(homeHits[+b.dataset.home]);
  if (b.hasAttribute("data-home-edit")) { renderHome(true); $("home-q").focus(); }
  if (b.hasAttribute("data-home-clear")) setHome(null);
});

// ---------- Sauvegarde : exporter et importer ses sites ----------
// Le fichier garde aussi les limites : c'est ce qui sert à retrouver son appli sur un autre téléphone
// Le message par défaut attend la réponse du navigateur : un message plus récent (export, import) passe devant
let hintGen = 0;
async function backupHint(msg) {
  const gen = ++hintGen;
  $("exportBtn").disabled = !state.sites.length;
  if (msg) { $("backupHint").textContent = msg; return; }
  const text = !state.sites.length || await storageProtected() ? ""
    : "Ton téléphone peut effacer tes sites s'il manque de place : exporte-les.";
  if (gen === hintGen) $("backupHint").textContent = text;
}

function exportSites() {
  const data = { app: "deco", version: 1, date: new Date().toISOString(), sites: state.sites, limits: state.limits, limitsG: state.limitsG, home: state.home };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = `deco-sites-${parisParts(Date.now()).date}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  backupHint(`${state.sites.length} site${state.sites.length > 1 ? "s" : ""} exporté${state.sites.length > 1 ? "s" : ""} dans ${a.download}.`);
}

// Un fichier venu d'ailleurs : on ne garde que les champs connus, et des nombres là où il en faut
const SITE_FIELDS = ["id", "name", "type", "lat", "lon", "alt", "secMin", "secMax", "piou", "ffvl", "terrain", "note", "land"];
const NUM = ["lat", "lon", "alt", "secMin", "secMax"];
function cleanSite(s) {
  if (!s || typeof s.id !== "string" || typeof s.name !== "string" || !NUM.every((k) => Number.isFinite(s[k]))) return null;
  const out = Object.fromEntries(SITE_FIELDS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
  out.type = s.type === "gonflage" ? "gonflage" : "deco";
  Object.assign(out, cleanBeacon(s), cleanTerrain(s));
  out.note = typeof s.note === "string" ? s.note : "";
  if (s.land !== undefined) out.land = cleanLand(s.land, out.type); // absent : addKnownLandings le cherchera
  return out;
}

// Le terrain FFVL associé : son numéro, 0 si le pilote n'en veut aucun, rien tant qu'il n'a pas choisi
const cleanTerrain = (s) => (Number.isFinite(s.terrain) ? { terrain: s.terrain } : {});

// Une seule balise, sur l'un des deux réseaux
function cleanBeacon(s) {
  const piou = Number.isFinite(s.piou) ? s.piou : null;
  return { piou, ffvl: !piou && Number.isFinite(s.ffvl) ? s.ffvl : null };
}
const beaconFields = (net, value) => { const id = value.trim() ? Math.round(+value) : null; return net === "ffvl" ? { piou: null, ffvl: id } : { piou: id, ffvl: null }; };
const setBeacon = (x, b) => Object.assign(x, beaconFields(b.net, String(b.id)));
const sameBeacon = (a, b) => a && b && a.net === b.net && a.id === b.id;

// L'atterro d'un déco : une position, et le numéro de sa balise s'il y en a une
const cleanLand = (l, type) => (type === "deco" && l && Number.isFinite(l.lat) && Number.isFinite(l.lon)
  ? { lat: l.lat, lon: l.lon, ...cleanBeacon(l), ...cleanTerrain(l) } : null);
const cleanHome = (h) => (h && typeof h.name === "string" && Number.isFinite(h.lat) && Number.isFinite(h.lon)
  ? { name: h.name, area: typeof h.area === "string" ? h.area : "", lat: h.lat, lon: h.lon } : null);
const cleanLimits = (l, defaults) => ({ ...defaults, ...Object.fromEntries(Object.entries(l && typeof l === "object" ? l : {})
  .filter(([k, v]) => k in defaults && (k === "model" ? v in MODELS : Number.isFinite(v)))) });

async function importSites(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { backupHint("Ce fichier n'est pas lisible."); return; }
  const sites = (Array.isArray(data) ? data : data && data.sites) || [];
  const clean = Array.isArray(sites) ? sites.map(cleanSite) : [];
  if (!clean.length || clean.includes(null)) { backupHint("Ce fichier ne contient pas de sites Déco."); return; }
  if (state.sites.length && !confirm(`Remplacer tes ${state.sites.length} sites et tes limites par les ${clean.length} sites du fichier ?`)) return;
  state.sites = clean; store.set("sites", state.sites);
  if (data.limits) { state.limits = cleanLimits(data.limits, DEFAULT_LIMITS); store.set("limits", state.limits); }
  if (data.limitsG) { state.limitsG = cleanLimits(data.limitsG, DEFAULT_LIMITS_G); store.set("limitsG", state.limitsG); }
  const home = cleanHome(data.home);
  if (home) { state.home = home; store.set("home", home); renderHome(); }
  protectStorage();
  renderSitesList(); backupHint(`${clean.length} site${clean.length > 1 ? "s" : ""} importé${clean.length > 1 ? "s" : ""}.`);
  loadOverview();
}

$("exportBtn").addEventListener("click", exportSites);
$("importBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importSites(f); });

function renderSitesList() {
  $("sitesList").innerHTML = byHome(state.sites).map((s) => `
    <div class="site-row">
      <button class="info" data-use="${esc(s.id)}" aria-label="Ouvrir ${esc(s.name)}"><b>${esc(s.name)}</b><small>${kind(s).label} ${s.alt} m, ${cardinal(s.secMin)} à ${cardinal(s.secMax)}${s.piou ? ` · balise ${esc(s.piou)}` : s.ffvl ? ` · balise FFVL ${esc(s.ffvl)}` : ""}${s.land ? " · atterro" : ""}${state.home ? ` · ${kmText(homeKm(s))}` : ""}</small></button>
      <button class="btn" data-edit="${esc(s.id)}" aria-label="Modifier ${esc(s.name)}">Modifier</button>
    </div>`).join("");
}

function resetSiteForm(s) {
  const f = $("siteForm");
  f.reset();
  el(f, "id").value = s ? s.id : "";
  if (s) ["name", "lat", "lon", "alt", "secMin", "secMax", "note"].forEach((k) => { el(f, k).value = s[k] ?? ""; });
  if (s) { el(f, "net").value = s.ffvl ? "ffvl" : "piou"; el(f, "beacon").value = s.ffvl || s.piou || ""; }
  el(f, "type").value = s && s.type === "gonflage" ? "gonflage" : "deco";
  if (s && s.land) { el(f, "landLat").value = s.land.lat; el(f, "landLon").value = s.land.lon; el(f, "landNet").value = s.land.ffvl ? "ffvl" : "piou"; el(f, "landBeacon").value = s.land.ffvl || s.land.piou || ""; }
  landFieldsShown();
  $("pgeStatus")?.remove();
  $("siteDelete").hidden = !s;
  $("sf-more").open = !!s && !!(s.land || s.piou || s.ffvl || s.note); // des valeurs saisies ne restent pas cachées
  $("siteFormTitle").textContent = s ? `Modifier ${s.name}` : "Ajouter un site";
  $("siteSubmit").textContent = s ? "Enregistrer le site" : "Ajouter le site";
}

// Instantané embarqué (tools/pge_snapshot.py) : l'API n'a ni recherche par nom ni CORS.
// Une ligne : [nom, lat, lon, altitude, orientations N→NO (2 principale, 1 possible), n° PGE, puis lat et lon
// de l'atterro quand ParaglidingEarth le connaît]
const PGE_DIRS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];

let pgeRows = null;

function pgeLoad() {
  pgeRows ??= fetch("sites-fr.json").then((r) => r.json())
    .then((rows) => rows.map((r) => ({ r, key: fold(r[0]) })))
    .catch((e) => { pgeRows = null; throw e; });
  return pgeRows;
}

// Secteur bâti sur les orientations principales seulement : les « possibles » sont souvent très larges
function pgeSector(o) {
  const lvl = o.includes("2") ? "2" : o.includes("1") ? "1" : null;
  if (!lvl) return null;
  const on = [...o].map((c) => c === lvl);
  let best = null;
  if (on.every(Boolean)) best = { i: 0, n: 8 };
  else for (let i = 0; i < 8; i++) {
    if (!on[i] || on[(i + 7) % 8]) continue;
    let n = 0; while (on[(i + n) % 8]) n++;
    if (!best || n > best.n) best = { i, n };
  }
  const run = Array.from({ length: best.n }, (_, k) => (best.i + k) % 8);
  const pad = best.n === 1 ? 22 : 0; // une seule direction : ± un demi-quart
  return {
    min: best.n === 8 ? 0 : (run[0] * 45 - pad + 360) % 360,
    max: best.n === 8 ? 359 : (run[run.length - 1] * 45 + pad) % 360,
    others: [...o].map((c, i) => (c !== "0" && !run.includes(i) ? PGE_DIRS[i] : null)).filter(Boolean)
  };
}

const orientText = (o) => [...o].map((c, i) => (c === "2" ? PGE_DIRS[i] : null)).filter(Boolean).join(" ")
  || [...o].map((c, i) => (c === "1" ? `(${PGE_DIRS[i]})` : null)).filter(Boolean).join(" ") || "orientation inconnue";

async function pgeSearch() {
  const q = fold($("pge-q").value.trim()), out = $("pgeResults");
  if (q.length < 2) { out.innerHTML = ""; return; }
  let rows;
  try { rows = await pgeLoad(); } catch { out.innerHTML = `<p class="hint">Liste des sites indisponible.</p>`; return; }
  await loadTerrains().catch(() => {}); // pour signaler les décos interdits ; la recherche marche sans
  if (fold($("pge-q").value.trim()) !== q) return; // une frappe plus récente a pris le relais
  const words = q.split(/\s+/);
  const hits = rows.filter((x) => words.every((w) => x.key.includes(w)))
    .sort((a, b) => b.key.startsWith(words[0]) - a.key.startsWith(words[0]) || a.key.localeCompare(b.key)).slice(0, 8)
    .map(({ r }) => ({ r, d: state.home ? km(state.home.lat, state.home.lon, r[1], r[2]) : null })); // distance depuis chez toi
  pgeRender(hits, "Aucun déco trouvé. Un terrain de gonflage se saisit à la main.");
}

// Déjà dans mes sites : même fiche, ou un déco à moins de 300 m
const pgeHave = (r) => state.sites.some((s) => s.id === `pge${r[5]}` || (kind(s) === KINDS.deco && km(s.lat, s.lon, r[1], r[2]) < 0.3));

// Toucher le nom remplit le formulaire pour vérifier ; « Ajouter » enregistre tout de suite
function pgeRender(hits, none) {
  $("pgeResults").innerHTML = hits.length ? hits.map(({ r, d }) => `<div class="pge-item">
      <button type="button" class="pge-pick" data-pge="${r[5]}"><b>${esc(r[0])}</b>
        <small>${r[3] != null ? `${r[3]} m · ` : ""}${esc(orientText(r[4]))}${d != null ? ` · ${d.toFixed(d < 10 ? 1 : 0).replace(".", ",")} km` : ""}${banAt(r[1], r[2]) ? ` · <em class="pge-ban">${banAt(r[1], r[2]).toLowerCase()} (FFVL)</em>` : ""}</small></button>
      ${pgeHave(r) ? `<span class="pge-done">Ajouté</span>`
        : pgeSector(r[4]) ? `<button type="button" class="btn pge-add" data-pge-add="${r[5]}" aria-label="Ajouter ${esc(r[0])}">Ajouter</button>` : ""}
    </div>`).join("") : `<p class="hint">${esc(none)}</p>`;
}

// Un déco ParaglidingEarth devenu site : secteur des orientations principales, les autres dans la note
function pgeSite(r) {
  const [name, lat, lon, alt, o, id, llat, llon] = r, sec = pgeSector(o);
  return { sec, site: {
    id: `pge${id}`, type: "deco", name, lat, lon, alt: alt ?? "", secMin: sec ? sec.min : "", secMax: sec ? sec.max : "", piou: null, ffvl: null,
    note: sec && sec.others.length ? `ParaglidingEarth donne aussi : ${sec.others.join(", ")}.` : "",
    land: llat != null ? { lat: llat, lon: llon, piou: null, ffvl: null } : null
  } };
}

async function pgeQuickAdd(id, btn) {
  const { r } = (await pgeLoad()).find((x) => x.r[5] === id);
  const { site: s } = pgeSite(r);
  btn.disabled = true; btn.textContent = "…";
  let near = null;
  try { near = await nearestBeacon(s.lat, s.lon); if (near) setBeacon(s, near); } catch {}
  try { const b = s.land && await nearestBeacon(s.land.lat, s.land.lon); if (b && !sameBeacon(b, near)) setBeacon(s.land, b); } catch {}
  state.sites.push(s); store.set("sites", state.sites); protectStorage();
  renderSitesList();
  if (state.view === "overview") loadOverview(); // le tableau se met à jour derrière la feuille
  btn.outerHTML = `<span class="pge-done">Ajouté</span>`;
}

const NEAR_KM = 60;

async function pgeAround(la, lo) {
  const out = $("pgeResults");
  let rows;
  try { rows = await pgeLoad(); } catch { out.innerHTML = `<p class="hint">Liste des sites indisponible.</p>`; return; }
  await loadTerrains().catch(() => {}); // pour signaler les décos interdits ; la recherche marche sans
  const hits = rows.map((x) => ({ r: x.r, d: km(la, lo, x.r[1], x.r[2]) })).filter((x) => x.d <= NEAR_KM)
    .sort((a, b) => a.d - b.d).slice(0, 12);
  pgeRender(hits, `Aucun déco connu à moins de ${NEAR_KM} km.`);
}

export function pgeNear() {
  const out = $("pgeResults");
  $("pge-q").value = "";
  if (!navigator.geolocation) { out.innerHTML = `<p class="hint">Position indisponible sur cet appareil : cherche par nom.</p>`; return; }
  out.innerHTML = `<p class="hint">Recherche de ta position…</p>`;
  navigator.geolocation.getCurrentPosition((pos) => pgeAround(pos.coords.latitude, pos.coords.longitude), () => {
    out.innerHTML = `<p class="hint">Position refusée ou introuvable : autorise la localisation, ou cherche par nom.</p>`;
  }, { timeout: 10000, maximumAge: 10 * 60 * 1000 });
}

let pgePick = 0;

async function pgeFill(id) {
  const { r } = (await pgeLoad()).find((x) => x.r[5] === id);
  const { site: s, sec } = pgeSite(r), { name, lat, lon } = s, f = $("siteForm"), pick = ++pgePick;
  resetSiteForm();
  ["name", "lat", "lon", "alt", "secMin", "secMax", "note"].forEach((k) => { el(f, k).value = s[k]; });
  if (s.land) { el(f, "landLat").value = s.land.lat; el(f, "landLon").value = s.land.lon; }
  const status = document.createElement("p");
  status.className = "hint"; status.id = "pgeStatus";
  status.textContent = `${name} : ${sec ? "secteur repris des orientations principales" : "pas d'orientation connue, secteur à saisir"}${s.land ? ", atterro connu" : ", atterro inconnu (facultatif)"}. Recherche d'une balise…`;
  f.prepend(status);
  $("sf-more").open = true;
  formFrom = "search"; showView("form");
  try {
    const b = await nearestBeacon(lat, lon);
    if (pick !== pgePick) return;
    if (b) { el(f, "net").value = b.net; el(f, "beacon").value = b.id; }
    const bl = s.land && await nearestBeacon(s.land.lat, s.land.lon).catch(() => null);
    if (pick !== pgePick) return;
    if (bl && !sameBeacon(bl, b)) { el(f, "landNet").value = bl.net; el(f, "landBeacon").value = bl.id; }
    status.textContent = status.textContent.replace("Recherche d'une balise…",
      b ? `Balise ${b.net === "ffvl" ? "FFVL " : ""}n° ${b.id}${b.name ? ` « ${b.name.trim()} »` : ""} à ${b.d.toFixed(1).replace(".", ",")} km.` : "Aucune balise en service à moins de 3 km.");
  } catch {
    if (pick === pgePick) status.textContent = status.textContent.replace("Recherche d'une balise…", "Balises injoignables, numéro à saisir si besoin.");
  }
}

$("pge-q").addEventListener("input", pgeSearch);

$("pge-q").addEventListener("focus", () => { pgeLoad().catch(() => {}); });

$("pgeResults").addEventListener("click", (e) => {
  const a = e.target.closest("[data-pge-add]"); if (a) { pgeQuickAdd(+a.dataset.pgeAdd, a); return; }
  const b = e.target.closest("[data-pge]"); if (b) pgeFill(+b.dataset.pge);
});

$("pgeNear").addEventListener("click", pgeNear);
$("pgeHome").addEventListener("click", () => { $("pge-q").value = ""; pgeAround(state.home.lat, state.home.lon); });

$("sitesList").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.use) { $("sitesDlg").close(); openSite(b.dataset.use); }
  if (b.dataset.edit) {
    resetSiteForm(state.sites.find((s) => s.id === b.dataset.edit));
    formFrom = "list"; showView("form");
  }
});

$("siteDelete").addEventListener("click", () => {
  const s = state.sites.find((x) => x.id === el($("siteForm"), "id").value);
  if (!s || !confirm(`Supprimer ${s.name} ?`)) return;
  state.sites = state.sites.filter((x) => x.id !== s.id); store.set("sites", state.sites); backupHint();
  const shown = state.siteId === s.id;
  if (shown && state.sites.length) { state.siteId = state.sites[0].id; store.set("siteId", state.siteId); }
  // Le site affiché disparaît, ou plus aucun site : retour au tableau (et à l'accueil s'il est vide)
  if (state.view === "overview" || shown) loadOverview();
  renderSitesList(); showView("list");
});

// Un champ refusé dans la partie repliée : on la déplie, sinon le navigateur ne peut pas le montrer
$("siteForm").addEventListener("invalid", (e) => { if ($("sf-more").contains(e.target)) $("sf-more").open = true; }, true);

$("siteForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  const s = {
    id: el(f, "id").value || `s${Date.now()}`, name: el(f, "name").value.trim(), type: el(f, "type").value,
    lat: +el(f, "lat").value, lon: +el(f, "lon").value, alt: Math.round(+el(f, "alt").value),
    secMin: ((+el(f, "secMin").value % 360) + 360) % 360, secMax: ((+el(f, "secMax").value % 360) + 360) % 360,
    ...beaconFields(el(f, "net").value, el(f, "beacon").value),
    note: el(f, "note").value.trim()
  };
  const ll = el(f, "landLat").value.trim(), lo = el(f, "landLon").value.trim();
  s.land = cleanLand({ lat: ll ? +ll : NaN, lon: lo ? +lo : NaN, ...beaconFields(el(f, "landNet").value, el(f, "landBeacon").value) }, s.type);
  const i = state.sites.findIndex((x) => x.id === s.id);
  // Le terrain FFVL se choisit sur l'écran du site : le formulaire le garde tant que le point ne bouge pas
  const was = state.sites[i];
  if (was && was.lat === s.lat && was.lon === s.lon && was.terrain !== undefined) s.terrain = was.terrain;
  if (was && was.land && s.land && was.land.lat === s.land.lat && was.land.lon === s.land.lon && was.land.terrain !== undefined) s.land.terrain = was.land.terrain;
  if (i >= 0) state.sites[i] = s; else state.sites.push(s);
  store.set("sites", state.sites); protectStorage();
  $("sitesDlg").close();
  if (state.view === "overview") loadOverview(); else openSite(s.id);
});

// L'altitude d'un point, d'après le relief d'Open-Meteo
async function fillAlt(lat, lon) {
  try {
    const r = await fetchT(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`);
    const j = await r.json();
    if (j.elevation) el($("siteForm"), "alt").value = Math.round(j.elevation[0]);
  } catch {}
}

$("geoBtn").addEventListener("click", () => {
  const b = $("geoBtn"), f = $("siteForm");
  if (!navigator.geolocation) { b.textContent = "Indisponible"; return; }
  b.textContent = "Recherche…";
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude, longitude } = pos.coords;
    el(f, "lat").value = latitude.toFixed(4); el(f, "lon").value = longitude.toFixed(4);
    await fillAlt(latitude, longitude);
    b.textContent = "Utiliser ma position";
  }, () => { b.textContent = "Position refusée"; }, { enableHighAccuracy: true, timeout: 10000 });
});

// Des coordonnées collées d'un bloc, telles que les copient Google Maps ou Géoportail :
// « 45.7936, 4.9578 », « 45,7936 4,9578 » ou « 45°47'37.0"N 4°57'28.1"E »
export function parseCoords(text) {
  const t = String(text).trim();
  const dms = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*['′’]\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:["″”]|'')\s*)?([NSEOW])/gi)];
  let ll = null;
  if (dms.length === 2) {
    const deg = (m) => { const n = (x) => (x ? +x.replace(",", ".") : 0); const v = n(m[1]) + n(m[2]) / 60 + n(m[3]) / 3600;
      return /[SOW]/i.test(m[4]) ? -v : v; };
    const [a, b] = dms, aLat = /[NS]/i.test(a[4]);
    ll = aLat ? [deg(a), deg(b)] : [deg(b), deg(a)];
  } else {
    const m = t.match(/^(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)$/);
    if (m) ll = [+m[1].replace(",", "."), +m[2].replace(",", ".")];
  }
  return ll && Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180 ? ll.map((v) => Math.round(v * 1e5) / 1e5) : null;
}

// Coller dans un champ de latitude ou de longitude remplit les deux ; pour le site, l'altitude suit si elle est vide
$("siteForm").addEventListener("paste", (e) => {
  const name = e.target.name, pair = { lat: ["lat", "lon"], lon: ["lat", "lon"], landLat: ["landLat", "landLon"], landLon: ["landLat", "landLon"] }[name];
  const ll = pair && parseCoords(e.clipboardData && e.clipboardData.getData("text"));
  if (!ll) return; // un nombre seul se colle normalement
  e.preventDefault();
  const f = $("siteForm");
  el(f, pair[0]).value = ll[0]; el(f, pair[1]).value = ll[1];
  if (pair[0] === "lat" && !el(f, "alt").value) fillAlt(ll[0], ll[1]);
});

document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

// Fermer une feuille en touchant le fond. La cible seule ne suffit pas : un toucher dans la marge de la feuille,
// ou un défilement entre l'appui et le relâché (focus de la recherche), donne aussi la feuille pour cible
document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => {
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
}));

// Un terrain de gonflage n'a pas d'atterro : c'est le terrain lui-même
function landFieldsShown() {
  const g = el($("siteForm"), "type").value === "gonflage";
  $("sf-land").hidden = g;
  $("secHint").textContent = `D'où vient le vent : 0 nord, 90 est, 180 sud, 270 ouest.${g ? " Écarte les directions où il passe par des haies ou des arbres." : ""}`;
}
$("sf-type").addEventListener("change", landFieldsShown);

// Sites ajoutés avant que l'appli connaisse les atterros : on reprend celui de ParaglidingEarth (sites « pge… »)
// ou du préréglage, une seule fois (un atterro effacé à la main reste effacé : land vaut alors null)
export async function addKnownLandings() {
  const todo = state.sites.filter((s) => kind(s) === KINDS.deco && s.land === undefined);
  if (!todo.length) return false;
  let rows = [];
  if (todo.some((s) => /^pge\d+$/.test(s.id))) try { rows = await pgeLoad(); } catch { return false; }
  for (const s of todo) {
    const preset = DEFAULT_SITES.find((d) => d.id === s.id);
    const m = /^pge(\d+)$/.exec(s.id), hit = m && rows.find((x) => x.r[5] === +m[1]);
    s.land = preset && preset.land ? { ...preset.land } : hit ? pgeSite(hit.r).site.land : null;
  }
  store.set("sites", state.sites);
  return todo.some((s) => s.land);
}
