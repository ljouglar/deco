// Rendu : en-tête, tableau « Où voler ? », écran d'un site, pied de page
import { $, arrowSvg, cap, cardinal, esc, kmText, parisParts, r0, reasonsHtml } from "./outils.js";
import { FORECAST_DAYS, kind, KINDS, MODEL_SHORT, MODELS } from "./config.js";
import { byHome, homeKm, limitsOf, site, state } from "./etat.js";
import { hhmm, inPlay } from "./regles.js";
import { liveCard, PIOU_STALE } from "./balise.js";
import { terrainBans, terrainCard } from "./terrains.js";
import { flyWelcome } from "./vol.js";

const DAY_SHORT = ["Di", "Lu", "Ma", "Me", "Je", "Ve", "Sa"];

// Voile miniature aux couleurs de l'en-tête, à côté d'un créneau favorable
const MINI_WING = `<svg viewBox="0 0 26 22" aria-hidden="true"><path class="m" d="M1 9 Q13 -3 25 9 L23 11 Q13 2 3 11 Z"/><path class="y" d="M9 4.2 Q13 3 17 4.2 L16.4 6.5 Q13 5.6 9.6 6.5 Z"/><path stroke="currentColor" stroke-width=".8" fill="none" d="M3 11 L13 20 L23 11 M9.6 6.5 L13 20 L16.4 6.5"/></svg>`;

// Manche à air vue du dessus, l'embouchure au mât, la queue sous le vent. Comme les vraies, cinq anneaux :
// chacun se gonfle par tranche d'environ 5,5 km/h (3 nœuds), toute droite vers 28 km/h.
function sockSvg(deg, ws) {
  if (deg == null || ws == null) return "";
  const full = Math.max(0, Math.min(5, Math.round(ws / 5.5)));
  const seg = Array.from({ length: 5 }, (_, i) => {
    const limp = i >= full, k = limp ? .5 : 1;
    const w0 = (8 - i * 1) * k, w1 = (8 - (i + 1) * 1) * k, y0 = 3 + i * 9, y1 = y0 + 9;
    return `<path class="${i % 2 ? "b" : "r"}${limp ? " limp" : ""}" d="M${-w0} ${y0} L${w0} ${y0} L${w1} ${y1} L${-w1} ${y1} Z"/>`;
  }).join("");
  return `<g class="sock" transform="rotate(${deg})">${seg}</g><circle class="mast" r="3.2"/>`;
}

// Rose d'un point : secteur favorable (le déco ; l'atterro n'en a pas, on s'y pose face au vent),
// manche à air pour le vent prévu, flèche pointillée du vent vers 1500 m, flèche de la balise
function dialSvg(sec, h, lv, label) {
  const p = (deg, r) => { const a = deg * Math.PI / 180; return [r * Math.sin(a), -r * Math.cos(a)].map((v) => v.toFixed(2)).join(" "); };
  const span = sec ? (sec.secMax - sec.secMin + 360) % 360 : 0;
  const sector = sec ? `<path class="sector" d="M0 0 L${p(sec.secMin, 50)} A50 50 0 ${span > 180 ? 1 : 0} 1 ${p(sec.secMax, 50)} Z"/>` : "";
  const arrow = (deg, cls, len) => deg == null ? "" :
    `<g transform="rotate(${deg})"><line class="${cls}" x1="0" y1="${-len}" x2="0" y2="${len - 8}"/><path class="${cls}" d="M-6 ${len - 15} L0 ${len - 7} L6 ${len - 15}" fill="none"/></g>`;
  return `<svg class="dial" viewBox="-62 -62 124 124" role="img" aria-label="${label}">
    <circle class="face" r="50"/>
    ${sector}
    <circle class="ring" r="50"/>
    ${["N", "E", "S", "O"].map((c, i) => `<text class="card" x="${p(i * 90, 57).split(" ")[0]}" y="${p(i * 90, 57).split(" ")[1]}">${c}</text>`).join("")}
    ${h && h.d850 != null ? arrow(h.d850, "w850", 34) : ""}
    ${h ? sockSvg(h.wd, h.ws) : ""}
    ${lv ? arrow(lv.wd, "wlive", 50) : ""}
  </svg>`;
}

function skyText(h) {
  const tot = Math.max(h.cl ?? 0, h.cm ?? 0, h.ch ?? 0);
  if ((h.pp ?? 0) >= 50) return "Pluie";
  if ((h.cl ?? 0) >= 70) return "Couvert bas";
  if (tot >= 70) return "Couvert";
  if (tot >= 30) return "Nuageux";
  return "Dégagé";
}

export function renderChrome() {
  const s = site(), ov = state.view === "overview";
  const has = (k) => state.sites.some((x) => kind(x) === k);
  $("backBtn").hidden = ov;
  $("siteName").textContent = ov ? "Où voler ?" : s ? s.name : "Aucun site";
  $("siteMeta").textContent = ov ? (state.sites.length ? `${state.sites.length} site${state.sites.length > 1 ? "s" : ""}` : "Aucun site pour l'instant")
    : s ? `${kind(s).label} ${s.alt} m, vent favorable ${cardinal(s.secMin)} à ${cardinal(s.secMax)}` : "";
  $("siteBtn").setAttribute("aria-label", ov ? "Mes sites" : "Changer de site");
  $("limitsBtn").hidden = ov;
  if (s) $("limitsBtn").textContent = kind(s).limitsShort;
  $("limitsVolBtn").hidden = !ov || !has(KINDS.deco);
  $("limitsGBtn").hidden = !ov || !has(KINDS.gonflage);
  $("refreshBtn").classList.toggle("spin", ov ? state.loadingOv : state.loadingSite);
}

// Aides communes au tableau et à l'écran du site
const mdot = (level) => `<i class="md ${level == null ? "none" : `l${level}`}"></i>`;

const modelDots = (d) => (d.models ? `<span class="mdots" aria-hidden="true">${d.models.map((x) => mdot(x.level)).join("")}</span>` : "");

const agreeText = (d) => (!d.agree || d.agree.n < 2 ? "" : d.agree.same ? `Les ${d.agree.n} modèles sont d'accord.` : "Modèles en désaccord : à confirmer.");

// Bande horaire : une case par heure de la journée (tes heures de début et de fin), teinte selon le verdict.
// La clarté porte le verdict (favorable foncé, à surveiller hachuré, défavorable pâle) : lisible sans les couleurs.
// Un trait sous l'heure quand les modèles ne s'accordent pas sur son côté favorable : c'est là que le désaccord
// change quelque chose (entre « à surveiller » et « défavorable », il ne ferait que du bruit).
function hourSplit(day, hour) {
  if (!day.models) return false;
  const lv = day.models.map((x) => x.hours && x.hours.find((h) => h.hour === hour)).filter(Boolean).map((h) => h.ev.level);
  return lv.length > 1 && lv.includes(0) && !lv.every((l) => l === 0);
}

function bandSlots(day, L) {
  const slots = [];
  for (let hour = L.startHour; hour <= L.endHour; hour++) {
    const h = day.hours.find((x) => x.hour === hour);
    slots.push({ hour, h, cls: !h ? "nodata" : `l${h.ev.level}${h.past ? " past" : ""}${hourSplit(day, hour) ? " split" : ""}` });
  }
  return slots;
}

const bandHtml = (day, L) => `<span class="band" aria-hidden="true">${bandSlots(day, L).map((x) => `<i class="${x.cls}"></i>`).join("")}</span>`;

const winShort = (w) => (!w ? "" : w.from === w.to ? `${w.from} h` : `${w.from}–${w.to + 1}`);

// Écart en jours avec aujourd'hui (heure de Paris) : 0 aujourd'hui, 1 demain…
const dayOffset = (date) => Math.round((Date.parse(`${date}T12:00Z`) - Date.parse(`${parisParts(Date.now()).date}T12:00Z`)) / 86400000);

function dayLabel(date) {
  const dt = new Date(`${date}T12:00`), today = dayOffset(date) === 0;
  const full = dt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return { short: today ? "Auj" : DAY_SHORT[dt.getDay()], num: dt.getDate(), full, aria: today ? `Aujourd'hui, ${full}` : full };
}

const bannerHtml = (fromCache) => (state.error
  ? `<div class="banner">${esc(state.error)}${fromCache ? " Affichage des dernières prévisions enregistrées." : " Vérifie ta connexion puis actualise."}</div>` : "");

// Écrans d'attente : la mise en page définitive, avec tout ce qu'on sait déjà (sites, jours, heures, secteur)
const WAIT = `<p class="sr-only" role="status">Chargement des prévisions…</p>`;
const bone = (cls = "") => `<span class="skel ${cls}"></span>`;
function nextDates() {
  const t0 = Date.parse(`${parisParts(Date.now()).date}T12:00Z`);
  return Array.from({ length: FORECAST_DAYS }, (_, i) => new Date(t0 + i * 86400000).toISOString().slice(0, 10));
}

function siteWait(s, L) {
  const rose = (sec, label) => `<figure class="rose">${dialSvg(sec, null, null, label)}<figcaption><b>${label}</b></figcaption></figure>`;
  $("days").innerHTML = nextDates().map((d) => { const l = dayLabel(d);
    return `<span class="day"><span class="d1">${l.short}</span> <span class="d2">${l.num}</span>${bone("band")}</span>`; }).join("");
  $("main").innerHTML = `${WAIT}<section class="verdict lnull" aria-hidden="true">
      <div class="vhead"><div>${bone("title")}${bone("line")}</div>${s.land ? "" : `<div class="rose">${dialSvg(s, null, null, "Déco")}</div>`}</div>
      ${s.land ? `<div class="roses">${rose(s, "Déco")}${rose(null, "Atterro")}</div>` : ""}
      <div class="dayband">${bandSlots({ hours: [] }, L).map((x) => `<span><span>${x.hour}</span></span>`).join("")}</div>
      ${bone("line")}
    </section>
    <section class="detail" aria-hidden="true">${bone("line")}${bone("block")}</section>`;
}

let unfolded = false;

function renderOverview() {
  const ov = state.ov;
  $("app").classList.remove("first");
  $("days").innerHTML = "";
  $("banner").innerHTML = bannerHtml(ov && ov.fromCache);
  if (!state.sites.length) {
    $("main").innerHTML = welcomeHtml(); $("app").classList.add("first");
    flyWelcome($("main").querySelector(".welcome-sky .wing"));
    renderStatus(); return;
  }

  // Colonnes : les dates connues d'au moins un site (Météo-France s'arrête plus tôt que les autres)
  const known = ov ? [...new Set(ov.rows.flatMap((r) => r.days.map((d) => d.date)))].sort().slice(0, FORECAST_DAYS) : [];
  const waiting = !known.length && state.loadingOv;
  const dates = waiting ? nextDates() : known, all = waiting ? state.sites.map((s) => ({ s, days: [] })) : ov ? ov.rows : [];
  if (!dates.length) { $("main").innerHTML = `<p class="empty">Aucune prévision pour l'instant. Actualise pour charger les données.</p>`; renderStatus(); return; }
  // Au-delà de J+2, la colonne le dit en toutes lettres plutôt que d'affadir ses bandes (le vert pâlirait)
  const head = dates.map((date) => { const l = dayLabel(date); return `<div class="hd">${l.short} <small>${l.num}</small><em>${dayOffset(date) >= 3 ? "tendance" : ""}</em></div>`; }).join("");

  const groups = [KINDS.deco, KINDS.gonflage].map((K) => {
    const rows = byHome(all.filter((r) => kind(r.s) === K), (r) => r.s);
    if (!rows.length) return "";
    return `<h2 class="grp">${K.kicker}</h2>` + rows.map((r) =>
      `<button class="nm" data-ov-site="${esc(r.s.id)}"><b>${esc(r.s.name)}</b> <small>${r.s.alt} m${state.home ? ` · ${kmText(homeKm(r.s))}` : ""}</small></button>`
      + dates.map((date) => (waiting ? `<span class="c" aria-hidden="true">${bone("band")}<span class="win"></span></span>` : overviewCell(r, date))).join("")).join("");
  }).join("");

  $("main").innerHTML = `${waiting ? WAIT : ""}<div class="ov">${head}${groups}</div>
    <div class="ov-legend">
      <p class="keys"><span><i class="sw l0"></i>Favorable</span><span><i class="sw l1"></i>À surveiller</span><span><i class="sw l2"></i>Défavorable</span><span><i class="sw split"></i>Modèles en désaccord</span></p>
      <p>Une bande : ta journée, heure par heure. Touche-la pour le détail.</p>
    </div>`;
  // Au premier tableau de l'ouverture, les bandes se déplient comme la journée qui se déroule ; ensuite plus d'animation
  if (!unfolded && !waiting) { unfolded = true; $("main").classList.add("unfold"); setTimeout(() => $("main").classList.remove("unfold"), 2000); }
  // Le nombre de colonnes passe par le CSSOM : la politique de sécurité interdit les styles écrits dans le HTML
  $("main").querySelector(".ov").style.setProperty("--n", dates.length);
  renderStatus();
}

function overviewCell(r, date) {
  const day = r.days.find((d) => d.date === date), name = esc(r.s.name), full = dayLabel(date).full;
  const at = `data-ov-site="${esc(r.s.id)}" data-ov-date="${date}"`;
  if (!day) return `<span class="c none" aria-label="${name}, ${full} : pas de prévision"></span>`;
  const v = day.verdict;
  if (v.level == null) return `<button class="c over" ${at} aria-label="${name}, ${full} : journée terminée">${bandHtml(day, limitsOf(r.s))}<span class="win">fini</span></button>`;
  const w = winShort(v.win), icon = v.level === 0 ? MINI_WING : "";
  return `<button class="c" ${at}
    aria-label="${name}, ${full} : ${esc(v.title)}${w ? `, créneau ${w} h` : ""}. ${agreeText(day)}">${bandHtml(day, limitsOf(r.s))}<span class="win">${icon}${w}</span></button>`;
}

// La grande voile de l'accueil reprend celle de l'en-tête
const welcomeHtml = () => `<div class="welcome-sky" aria-hidden="true"><div class="wing">${document.querySelector(".sky .wing").innerHTML}</div></div>
  <section class="welcome">
    <h2>Bienvenue</h2>
    <p>Ajoute tes sites : l'appli te dira, jour par jour, où les conditions restent dans tes limites.</p>
    <button class="btn primary" data-start="near">Décos autour de moi</button>
    <button class="btn" data-start="search">Chercher un déco par son nom</button>
    <button class="btn" data-start="manual">Saisir un site à la main</button>
    <button class="btn" data-start="import">Importer des sites exportés</button>
  </section>`;

export function render() {
  renderChrome();
  if (state.view === "overview") { renderOverview(); return; }
  const s = site(), K = kind(s), L = limitsOf(s);
  $("app").classList.remove("first");
  if (!state.days.length && state.loadingSite) { $("banner").innerHTML = ""; siteWait(s, L); renderStatus(); return; }
  renderTabs(L);
  $("banner").innerHTML = bannerHtml(state.fromCache);

  const day = state.days[state.dayIdx];
  if (!day) { $("main").innerHTML = `<p class="empty">Aucune prévision enregistrée pour ce site.</p>`; renderStatus(); return; }
  if (state.hourSel == null) {
    // Le milieu du créneau ; aujourd'hui sans créneau, l'heure en cours plutôt que 13 h déjà passé
    const v = day.verdict, nowH = dayOffset(day.date) === 0 ? parisParts(Date.now()).hour : null;
    state.hourSel = v.win ? Math.round((v.win.from + v.win.to) / 2) : nowH != null && nowH >= 7 && nowH <= 20 ? nowH : 13;
  }
  const sel = day.hours.find((h) => h.hour === state.hourSel) || day.hours[0];
  // La balise dit ce qui se passe maintenant : elle n'a sa place qu'aujourd'hui, sous le détail de l'heure
  const live = dayOffset(day.date) === 0 ? liveCard() : "";
  $("main").innerHTML = verdictHtml(s, K, L, day, sel) + detailHtml(s, K, sel) + (live ? `<div id="live">${live}</div>` : "") + hoursHtml(K, L, day, sel) + terrainCard();
  renderStatus();
}

function renderTabs(L) {
  $("days").innerHTML = state.days.map((d, i) => {
    const l = dayLabel(d.date);
    return `<button class="day" role="tab" aria-selected="${i === state.dayIdx}" data-day="${i}" aria-label="${l.aria} : ${esc(d.verdict.title.toLowerCase())}">
      <span class="d1">${l.short}</span> <span class="d2">${l.num}</span>${bandHtml(d, L)}</button>`;
  }).join("");
}

function verdictHtml(s, K, L, day, sel) {
  const v = day.verdict, off = dayOffset(day.date);
  const winTxt = v.level == null ? "Regarde demain"
    : v.win ? (v.win.from === v.win.to ? `Créneau vers ${v.win.from} h` : `Créneau ${v.win.from} h – ${v.win.to + 1} h`) : "Pas de créneau favorable";
  const why = v.level == null ? ""
    : v.level === 0 ? (v.top.length ? `Hors créneau : ${v.top.join(", ")}.` : "Conditions dans tes limites sur la journée.")
    : (v.top.length ? `${cap(v.top.join(", "))}.` : "");
  const last = day.hours[day.hours.length - 1].hour;
  const caveat = [
    off >= 3 ? `À J+${off}, c'est une tendance : à reconfirmer la veille.` : "",
    last < 20 ? `Ce modèle ne prévoit pas au-delà de ${last + 1} h ce jour-là.` : ""
  ].filter(Boolean).join(" ");
  // Modèles d'accord : une ligne suffit ; sinon le verdict de chacun
  const names = day.models ? day.models.filter((x) => x.level != null).map((x) => MODEL_SHORT[x.m]) : [];
  const models = !day.models || v.level == null ? ""
    : day.agree.same ? `<p class="models">${modelDots(day)} ${esc(names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names.at(-1)}` : names.join(""))} sont d'accord.</p>`
    : `<p class="models split">${day.models.map((x) => `<span>${mdot(x.level)}${esc(MODEL_SHORT[x.m])} ${x.level == null ? "–" : esc(x.title.toLowerCase())}</span>`).join("")}<em>${esc(agreeText(day))}</em></p>`;
  const band = `<div class="dayband" role="group" aria-label="Heures de la journée">${bandSlots(day, L).map((x) => x.h
      ? `<button class="${x.cls}" data-hour="${x.hour}" aria-pressed="${x.hour === sel.hour}" aria-label="${x.hour} h : ${esc(K.titles[x.h.ev.level].toLowerCase())}"><span>${x.hour}</span></button>`
      : `<span class="nodata"><span>${x.hour}</span></span>`).join("")}</div>`;
  // La flèche « balise » n'a de sens qu'en regard d'aujourd'hui, et seulement si la mesure est fraîche
  const fresh = (lv) => (lv && !lv.failed && lv.wd != null && lv.ws >= 3 && Date.now() - (lv.date || lv.at) <= PIOU_STALE && off === 0 ? lv : null);
  const dialLive = fresh(state.live), landLive = fresh(state.liveLand);
  const decoRose = dialSvg(s, sel, dialLive, "Secteur favorable du déco, et manche à air orientée et gonflée selon le vent prévu");
  const legend = `<div class="dial-legend"><span><i class="sock"></i>vent prévu à ${sel.hour} h</span> <span><i class="alt"></i>vers 1500 m</span>${dialLive || landLive ? ` <span><i class="bal"></i>balise</span>` : ""}</div>`;
  // Atterro connu : deux roses côte à côte, sous le verdict ; sinon la rose du déco à droite du verdict
  const landAlt = state.fcJson && state.fcJson.land && state.fcJson.land.elevation;
  const roses = s.land ? `<div class="roses">
      <figure class="rose">${decoRose}<figcaption><b>Déco</b> ${s.alt} m</figcaption></figure>
      <figure class="rose land">${dialSvg(null, sel.land, landLive, "Atterro : manche à air orientée et gonflée selon le vent prévu")}
        <figcaption><b>Atterro</b>${landAlt != null ? ` ${Math.round(landAlt)} m` : ""}${sel.land && sel.land.ws != null ? "" : "<br>pas de prévision"}</figcaption></figure>
    </div>${legend}` : "";
  return `<section class="verdict l${v.level}" aria-live="polite">
      <div class="vhead">
        <div>
          <h1>${v.title}</h1>
          <p class="window">${winTxt}</p>
          ${day.sunset != null ? `<p class="sun">Coucher du soleil ${hhmm(day.sunset)}</p>` : ""}
        </div>
        ${s.land ? "" : `<div class="rose">${decoRose}${legend}</div>`}
      </div>
      ${terrainBans(s).map((b) => `<p class="ban l${b.l}">${esc(b.msg)}</p>`).join("")}
      ${roses}
      ${band}
      ${why ? `<p class="why">${esc(why)}</p>` : ""}
      ${models}
      ${caveat ? `<p class="why">${esc(caveat)}</p>` : ""}
    </section>`;
}

function detailHtml(s, K, sel) {
  const ev = sel.ev;
  const fact = (dt, dd) => `<div><dt>${dt}</dt><dd>${dd}</dd></div>`;
  const specific = K === KINDS.gonflage
    ? fact("Écart rafales", sel.ws != null && sel.wg != null ? `${r0(sel.wg - sel.ws)} km/h` : "–")
      + fact("Pluie", sel.pp != null ? `${r0(sel.pp)} %` : `${r0(sel.pr)} mm`)
    : fact("Base nuages", ev.base != null ? `${Math.round(ev.base / 50) * 50} m` : "–")
      + fact("Plafond thermique", sel.blh != null ? `${Math.round((s.alt + sel.blh) / 100) * 100} m` : "–");
  const ens = sel.ens
    ? `<p class="ens">Vent / rafales par modèle : ${sel.ens.map((x) => `${esc(MODEL_SHORT[x.m])} ${x.ws == null ? "–" : `${r0(x.ws)} / ${r0(x.wg)}`}`).join(" · ")} km/h</p>` : "";
  // Le vent d'atterro sans alerte est déjà dans le tableau de valeurs, juste au-dessus
  const reasons = ev.reasons.filter((r) => r.l > 0 || !r.msg.startsWith("Atterro :")).sort((a, b) => b.l - a.l);
  return `<section class="detail">
      <h2>${sel.hour} h</h2>
      <dl class="facts">
        ${fact(`Vent au ${K.place}`, `${r0(sel.ws)} km/h ${cardinal(sel.wd)}`)}${fact("Rafales", `${r0(sel.wg)} km/h`)}
        ${fact("Vers 1500 m", `${r0(sel.w850)} km/h ${cardinal(sel.d850)}`)}${specific}${fact("Température", `${r0(sel.t)} °C`)}
        ${sel.land && sel.land.ws != null ? fact("Vent à l'atterro", `${r0(sel.land.ws)} km/h ${cardinal(sel.land.wd)}`) + fact("Rafales atterro", `${r0(sel.land.wg)} km/h`) : ""}
      </dl>
      ${ens}
      <ul class="reasons">${reasonsHtml(reasons)}</ul>
      ${s.note ? `<p class="site-note">${esc(s.note)}</p>` : ""}
    </section>`;
}

function hoursHtml(K, L, day, sel) {
  return `<div class="hours-head"><span>Heure</span><span>Vent / rafales</span><span>1500 m</span><span>Ciel</span><span></span></div>
    <div class="hours">${day.hours.map((h) => `<button class="hour l${h.ev.level}${inPlay(h, L) ? "" : " closed"}" aria-pressed="${h.hour === sel.hour}" data-hour="${h.hour}">
        <span class="h">${h.hour} h</span>
        <span class="w">${arrowSvg(h.wd)}<span><b>${r0(h.ws)}</b> <small>/ ${r0(h.wg)}</small></span></span>
        <span class="w">${arrowSvg(h.d850)}<span>${r0(h.w850)}</span></span>
        <span class="nebu">${skyText(h)}</span>
        <i class="sw l${h.ev.level}${hourSplit(day, h.hour) ? " split" : ""}" role="img" aria-label="${K.titles[h.ev.level].toLowerCase()}"></i>
      </button>`).join("")}</div>`;
}

// Appelée en fin de chaque rendu : c'est aussi elle qui découvre la barre et le pied de page au premier
// Mentions dues aux deux réseaux, pour la balise du site et celle de son atterro
function beaconCredits(s) {
  const all = s ? [s, s.land].filter(Boolean) : [], piou = all.find((x) => x.piou), ffvl = all.find((x) => x.ffvl);
  return (piou ? `<p>Mesures de la balise <a href="https://www.openwindmap.org/PIOU_${esc(piou.piou)}">OpenWindMap</a> (© contributeurs du réseau OpenWindMap).</p>` : "")
    + (ffvl ? `<p>Mesures de la balise <a href="https://www.balisemeteo.com/balise.php?idBalise=${esc(ffvl.ffvl)}">FFVL</a> (source FFVL sur <a href="https://www.data.gouv.fr/organizations/federation-francaise-de-vol-libre/datasets">data.gouv.fr</a>, Licence Ouverte).</p>` : "");
}

function renderStatus() {
  delete $("app").dataset.loading;
  const ov = state.view === "overview", at = ov ? state.ov && state.ov.fetchedAt : state.fetchedAt;
  const t = at ? new Date(at).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : null;
  $("status").innerHTML = `
    <p>Données <a href="https://open-meteo.com/">Open-Meteo</a>${t ? `, mises à jour ${t}` : ""}. Verdict principal : modèle ${esc(MODELS[state.limits.model] || state.limits.model)}. <button type="button" class="link" data-model>Changer de modèle</button></p>
    <p>Vent en km/h, flèches dans le sens où souffle le vent.</p>
    ${!ov ? beaconCredits(site()) : ""}
    <p>Aide à la préparation : la décision se prend ${ov ? "sur place" : kind(site()).here}, avec la balise et la manche à air sous les yeux.</p>`;
}
