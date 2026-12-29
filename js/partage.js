// Partage des données entre téléphones (0.15.0) : Google Sheets « GT7 Stratégie » + petit script Google (apps-script/Code.gs).
// Un élément = une course (« course:<id> ») ou les réglages communs (« reglages »). Le changement le plus récent gagne.
// Ce qui est propre au téléphone n'est pas partagé : course ouverte (active), rôle Pilote / Caméra, adresse du Pilote.
// Partie pure (testée par tests/partage-test.mjs) + appels au serveur (fetch donné en paramètre pour les essais).

import { REGLAGES_MODE, REGLAGES_ECO, reparer, nouvelleCourse } from './stockage.js';

const CLE = 'gt7-partage';   // localStorage : { u, j, depuis, meta: { cle: { m, h, envoye } } }

export function lireConfig() {
  try { const c = JSON.parse(localStorage.getItem(CLE)); if (c && c.u && c.j) return { depuis: 0, meta: {}, ...c }; } catch { /* abîmé */ }
  return null;
}
export const ecrireConfig = c => (c ? localStorage.setItem(CLE, JSON.stringify(c)) : localStorage.removeItem(CLE));

// Petite empreinte d'un texte (pour savoir s'il a changé depuis le dernier envoi).
export function empreinte(t) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + t.length.toString(36);
}

const reglagesDe = D => ({
  puits: D.puits || {}, perso: D.perso || { pistes: [], layouts: {} },
  modeCourse: Object.fromEntries(Object.keys(REGLAGES_MODE).map(k => [k, D.modeCourse?.[k] ?? REGLAGES_MODE[k]])),
  economie: Object.fromEntries(Object.keys(REGLAGES_ECO).map(k => [k, D.economie?.[k] ?? REGLAGES_ECO[k]])),
});

// Éléments du téléphone : { cle: texte JSON }.
export function elementsLocaux(D) {
  const e = { reglages: JSON.stringify(reglagesDe(D)) };
  for (const c of D.courses) e['course:' + c.id] = JSON.stringify(c);
  return e;
}

// Note les changements faits sur ce téléphone depuis la dernière fois (nouvelle empreinte → modifieLe = maintenant,
// à envoyer) ; une course disparue → supprimée. Rend la liste des clés à envoyer.
export function noterChangements(D, cfg, maintenant = Date.now()) {
  const loc = elementsLocaux(D);
  for (const [cle, json] of Object.entries(loc)) {
    const h = empreinte(json), m = cfg.meta[cle];
    if (!m || m.h !== h || m.supprime) cfg.meta[cle] = { m: Math.max(maintenant, (m?.m || 0) + 1), h, envoye: false };
  }
  for (const [cle, m] of Object.entries(cfg.meta)) {
    if (!(cle in loc) && !m.supprime) cfg.meta[cle] = { m: Math.max(maintenant, (m.m || 0) + 1), h: '', supprime: true, envoye: false };
  }
  return Object.keys(cfg.meta).filter(k => !cfg.meta[k].envoye);
}

export function aEnvoyer(D, cfg) {
  const loc = elementsLocaux(D);
  return Object.entries(cfg.meta).filter(([, m]) => !m.envoye)
    .map(([cle, m]) => (m.supprime ? { cle, modifieLe: m.m, supprime: true } : { cle, modifieLe: m.m, json: loc[cle] }))
    .filter(x => x.supprime || typeof x.json === 'string');
}

// Applique les éléments reçus du serveur quand ils sont plus récents que ceux du téléphone. Rend le nombre de changements.
export function appliquer(D, cfg, elements) {
  let n = 0;
  for (const el of elements || []) {
    const cle = String(el.cle || ''), m = cfg.meta[cle];
    if (m && m.m >= el.modifieLe) continue;              // le téléphone a déjà aussi récent (ou plus)
    let obj = null;
    if (!el.supprime) { try { obj = JSON.parse(el.json); } catch { continue; } }
    if (cle === 'reglages') {
      if (!obj) continue;
      D.puits = obj.puits || {};
      D.perso = obj.perso || { pistes: [], layouts: {} };
      D.modeCourse = { ...(D.modeCourse || {}), ...(obj.modeCourse || {}) };   // rôle et adresse du Pilote restent
      D.economie = { ...REGLAGES_ECO, ...(obj.economie || {}) };
    } else if (cle.startsWith('course:')) {
      const id = cle.slice(7);
      const i = D.courses.findIndex(c => c.id === id);
      if (el.supprime) { if (i >= 0) D.courses.splice(i, 1); }
      else if (obj && obj.id === id) { if (i >= 0) D.courses[i] = obj; else D.courses.push(obj); }
      else continue;
    } else continue;
    n++;
    cfg.meta[cle] = { m: el.modifieLe, h: '', supprime: !!el.supprime, envoye: true };
  }
  if (n) {
    if (!D.courses.length) D.courses.push(nouvelleCourse());
    reparer(D);
    // Empreintes après réparation (sinon la réparation passerait pour un changement à renvoyer).
    const loc = elementsLocaux(D);
    for (const [cle, m] of Object.entries(cfg.meta)) if (!m.supprime && m.envoye && m.h === '' && loc[cle]) m.h = empreinte(loc[cle]);
  }
  return n;
}

// ---- Lien d'invitation (montré en code QR, jamais envoyé ailleurs). Depuis 0.15.1 : page web
// PAGE_PARTAGE#partage=<base64 { u, j }> (l'appareil photo du téléphone l'ouvre ; ce qui suit « # » n'est pas envoyé
// au site), qui ouvre l'app par gt7strategie://rejoindre?partage=<…>. Ancien format accepté : gt7-partage:<…>.
export const PAGE_PARTAGE = 'https://ramzar29.github.io/gt7-strategie/';
const encoder = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const lienInvitation = cfg => PAGE_PARTAGE + '#partage=' + encoder({ u: cfg.u, j: cfg.j });
export function lireInvitation(texte) {
  const m = String(texte || '').trim().match(/(?:gt7-partage:|[#?&]partage=)([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const b = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
    if (typeof o.u === 'string' && /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(o.u)
      && typeof o.j === 'string' && /^[A-Za-z0-9]{20,100}$/.test(o.j)) return { u: o.u, j: o.j };
  } catch { /* lien abîmé */ }
  return null;
}

// ---- Serveur
export async function appeler(cfg, action, donnees = {}, f = fetch) {
  const rep = await f(cfg.u, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ jeton: cfg.j, action, ...donnees }), redirect: 'follow' });
  if (!rep.ok) throw new Error('HTTP ' + rep.status);
  let json;
  try { json = await rep.json(); } catch { throw new Error('reponse-illisible'); }
  if (!json.ok) throw new Error(json.erreur || 'erreur-serveur');
  return json;
}

// Temps aux puits et pistes ajoutées du téléphone qui manquent dans le partage (première synchro seulement).
export function garderReglagesLocaux(D, avant) {
  for (const [pid, e] of Object.entries(avant.puits || {})) {
    const m = (D.puits[pid] ||= { tous: '', layouts: {} });
    m.layouts ||= {};
    if (!String(m.tous ?? '').trim() && String(e?.tous ?? '').trim()) m.tous = e.tous;
    for (const [l, v] of Object.entries(e?.layouts || {})) if (!String(m.layouts[l] ?? '').trim() && String(v ?? '').trim()) m.layouts[l] = v;
  }
  for (const p of avant.perso?.pistes || []) if (!D.perso.pistes.some(x => x.id === p.id)) D.perso.pistes.push(p);
  for (const [k, liste] of Object.entries(avant.perso?.layouts || {})) {
    const m = (D.perso.layouts[k] ||= []);
    for (const l of liste) if (!m.some(x => x.id === l.id)) m.push(l);
  }
}

// Une synchro complète : note les changements locaux, lit ce qui est nouveau (si lireAussi), puis envoie.
// Rend { recus, envoyes }. cfg est modifié (à enregistrer ensuite, même en cas d'erreur).
export async function synchroniser(D, cfg, { lireAussi = true, f = fetch } = {}) {
  let recus = 0;
  if (cfg.premier) {
    // Téléphone qui vient de rejoindre : on prend d'abord ce qui est déjà partagé (réglages compris), puis on ajoute
    // ses propres courses. Ses temps aux puits et pistes ajoutées qui manquent au partage sont gardés.
    const avant = reglagesDe(D);
    const r = await appeler(cfg, 'lire', { depuis: 0 }, f);
    recus = appliquer(D, cfg, r.elements);
    garderReglagesLocaux(D, avant);
    cfg.depuis = Math.max(0, (r.heure || 0) - 120000);
    delete cfg.premier;
    lireAussi = false;
  }
  noterChangements(D, cfg);
  if (lireAussi) {
    const r = await appeler(cfg, 'lire', { depuis: cfg.depuis || 0 }, f);
    recus = appliquer(D, cfg, r.elements);
    // Marge de 2 min : une écriture arrivée pendant la lecture ne sera pas manquée (relue, puis ignorée si pas plus récente).
    cfg.depuis = Math.max(0, (r.heure || 0) - 120000);
  }
  const liste = aEnvoyer(D, cfg);
  if (liste.length) {
    await appeler(cfg, 'ecrire', { elements: liste }, f);
    for (const x of liste) if (cfg.meta[x.cle]?.m === x.modifieLe) cfg.meta[x.cle].envoye = true;
  }
  return { recus, envoyes: liste.length };
}
