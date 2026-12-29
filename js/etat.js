// L'état de l'appli, chargé depuis le téléphone au démarrage
import { km, store } from "./outils.js";
import { DEFAULT_LIMITS, DEFAULT_LIMITS_G, DEFAULT_SITES, kind } from "./config.js";

// Un nouveau téléphone démarre sans site. Les préréglages ne vont qu'aux téléphones qui avaient déjà
// des sites, une seule fois chacun : un site supprimé ne revient plus, les réglages ne sont jamais écrasés.
// La balise Pioupiou 1333 de Saint-Hilaire n'émet plus depuis le 7 octobre 2026 : la balise FFVL 61 prend le relais.
// Seulement si le site a encore le numéro du préréglage : un numéro choisi par le pilote n'est pas touché.
const moveDeadBeacon = (s) => (s.id === "sthilaire" && s.piou === 1333 ? { ...s, piou: null, ffvl: 61 } : { ...s });

function withPresets(saved) {
  const seen = store.get("presets", []);
  const out = Array.isArray(saved) ? saved.map(moveDeadBeacon) : [];
  if (out.length) for (const d of DEFAULT_SITES) if (!seen.includes(d.id) && !out.some((s) => s.id === d.id)) out.push({ ...d });
  store.set("presets", DEFAULT_SITES.map((d) => d.id));
  return out;
}

export const state = {
  sites: withPresets(store.get("sites", null)),
  limits: { ...DEFAULT_LIMITS, ...store.get("limits", {}) },     // vol, et choix du modèle météo
  limitsG: { ...DEFAULT_LIMITS_G, ...store.get("limitsG", {}) }, // gonflage
  siteId: store.get("siteId", "sapenay"),
  dayIdx: 1, hourSel: null, days: [], fcJson: null, fetchedAt: null, fromCache: false, error: null,
  loadingSite: false, loadingOv: false, loadingLive: false, live: null, liveLand: null,
  home: store.get("home", null), // commune de résidence : { name, area, lat, lon }, pour classer les sites
  view: "overview", ov: null, wantDate: null // l'appli s'ouvre sur le tableau « Où voler ? »
};

store.set("sites", state.sites);

// Sites, notes et limites ne vivent que dans le stockage du navigateur : on demande qu'il ne soit pas effacé
// quand le téléphone manque de place (Chrome l'accorde sans question à une appli installée ou très utilisée)
export const protectStorage = () => (navigator.storage && navigator.storage.persist ? navigator.storage.persist().catch(() => false) : Promise.resolve(false));
export const storageProtected = () => (navigator.storage && navigator.storage.persisted ? navigator.storage.persisted().catch(() => false) : Promise.resolve(false));

export const site = () => state.sites.find((s) => s.id === state.siteId) || state.sites[0];

export const limitsOf = (s) => state[kind(s).key];

// Distance depuis chez soi, et sites classés du plus proche au plus loin (sans commune, l'ordre d'ajout)
export const homeKm = (s) => (state.home ? km(state.home.lat, state.home.lon, s.lat, s.lon) : null);
export const byHome = (list, at = (x) => x) => (state.home ? list.slice().sort((a, b) => homeKm(at(a)) - homeKm(at(b))) : list);
