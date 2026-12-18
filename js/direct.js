// Mode course (temps réel) : suivi de la course d'après les photos, sans écran. Testé par tests/direct-test.mjs.
// Le suivi garde le tour en cours, les temps lus, les jauges lues et les relais (gomme, premier tour, âge des pneus).
// Jauges lues pendant le tour L = état à la fin du tour L − 1 (clé L − 1 ; clé 0 = départ).
import { ecrireTemps } from './calc.js';

export const SAUT_USURE = 10;    // le pire pneu remonte de plus de 10 points : pneus changés
export const SAUT_ESSENCE = 5;   // l'essence remonte de plus de 5 points : essence ajoutée

// suite = relais à suivre [{ gomme, neuf }] en commençant par le premier ; null = partir en neuf (calcul libre).
export function nouveauSuivi({ gomme, essence, suite = null }) {
  return {
    tour: null, attente: null,
    relais: [{ gomme, premierTour: 1, ageDebut: 0, neuf: true, essenceDebut: essence }],
    suite: suite ? suite.map(x => ({ gomme: x.gomme, neuf: x.neuf })) : null,
    temps: {}, jauges: { 0: { essence, usure: [100, 100, 100, 100] } },
    gain: 0,
  };
}

export const relaisEnCours = s => s.relais[s.relais.length - 1];
export const pireUsure = u => { const v = (u || []).filter(x => Number.isFinite(x)); return v.length ? Math.min(...v) : null; };

// Numéro du tour en cours lu sur une photo. Accepté s'il suit (même tour, +1 ou +2), au départ (1 ou 2),
// ou s'il est lu deux fois de suite (correction). Rend true quand le tour change.
export function accepterTour(s, L) {
  if (!Number.isInteger(L) || L < 1) return false;
  if (s.tour === L) { s.attente = null; return false; }
  const suit = s.tour !== null && L > s.tour && L <= s.tour + 2;
  const depart = s.tour === null && L <= 2;
  if (suit || depart || s.attente === L) { s.attente = null; s.tour = L; return true; }
  s.attente = L;
  return false;
}

// Temps lus ([{ tour, temps: 'm:ss.mmm' }]) : seulement les tours finis, le premier lu est gardé.
export function noterTemps(s, tours, lire) {
  const nouveaux = [];
  for (const t of tours || []) {
    const v = lire(t.temps);
    if (v === null || !(t.tour >= 1) || (s.tour !== null && t.tour >= s.tour) || s.temps[t.tour] !== undefined) continue;
    s.temps[t.tour] = v; nouveaux.push(t.tour);
  }
  return nouveaux;
}

// Jauges lues pendant le tour en cours → fin du tour précédent (la première photo du tour est la plus proche).
export function noterJauges(s, essence, usure) {
  if (s.tour === null) return;
  const k = s.tour - 1;
  const j = (s.jauges[k] ||= { essence: null, usure: [null, null, null, null] });
  if (j.essence === null && Number.isFinite(essence)) j.essence = essence;
  (usure || []).forEach((u, i) => { if (j.usure[i] === null && Number.isFinite(u)) j.usure[i] = u; });
}

// Relais auquel appartient la fin du tour k (clé de jauge k).
const relaisDeCle = (s, k) => { let r = s.relais[0]; for (const x of s.relais) if (x.premierTour - 1 <= k) r = x; return r; };

// Essence (%) à la fin du tour k : dernière lecture du même relais moins la consommation, sinon l'essence au début du relais.
export function essenceFin(s, k, conso) {
  const r = relaisDeCle(s, k);
  for (let j = k; j >= r.premierTour - 1; j--) {
    const e = s.jauges[j]?.essence;
    if (Number.isFinite(e)) return Math.max(0, e - (conso || 0) * (k - j));
  }
  return Math.max(0, (r.essenceDebut ?? 100) - (conso || 0) * (k - (r.premierTour - 1)));
}

// Arrêt fait à la fin du tour (premierTour − 1) : nouveau relais. gommeNeuve = null → mêmes pneus.
export function appliquerArret(s, premierTour, gommeNeuve, ajout, conso) {
  const r = relaisEnCours(s);
  const avant = essenceFin(s, premierTour - 1, conso);
  s.relais.push({ gomme: gommeNeuve || r.gomme, premierTour, neuf: !!gommeNeuve,
    ageDebut: gommeNeuve ? 0 : r.ageDebut + (premierTour - r.premierTour), essenceDebut: Math.min(100, avant + (ajout || 0)) });
  if (s.suite) s.suite.shift();
}

// Le tour vient de changer (de « ancien » au tour en cours) : arrêt prévu à la fin d'un des tours finis → fait.
// prevu = { tour, pneus (gomme ou null), essence (ajout %) }.
export function passerTour(s, ancien, prevu, conso) {
  if (!prevu || ancien === null) return false;
  if (prevu.tour >= ancien && prevu.tour < s.tour && relaisEnCours(s).premierTour <= prevu.tour) {
    appliquerArret(s, prevu.tour + 1, prevu.pneus || null, prevu.essence || 0, conso);
    return true;
  }
  return false;
}

// Photo du tour en cours comparée à la dernière lecture du relais : arrêt pas prévu (pneus ou essence qui remontent),
// ou gomme mal supposée juste après un arrêt. Rend 'pneus' | 'essence' | 'gomme' | null.
export function verifierArret(s, gommeLue, essence, usure, conso) {
  if (s.tour === null) return null;
  const r = relaisEnCours(s), L = s.tour;
  const pire = pireUsure(usure);
  if (r.premierTour === L) {
    if (gommeLue && gommeLue !== r.gomme && r.neuf && pire !== null && pire >= 90) { r.gomme = gommeLue; return 'gomme'; }
    return null;
  }
  let avant = null;
  for (let j = L - 1; j >= r.premierTour - 1; j--) if (s.jauges[j]) { avant = s.jauges[j]; break; }
  if (!avant) return null;
  const pireAvant = pireUsure(avant.usure);
  // Nouveau relais au tour en cours ; la lecture de cette photo devient l'état au début du relais.
  const nouveau = gomme => {
    appliquerArret(s, L, gomme, 0, conso);
    if (Number.isFinite(essence)) relaisEnCours(s).essenceDebut = essence;
    s.jauges[L - 1] = { essence: Number.isFinite(essence) ? essence : null, usure: (usure || []).map(u => (Number.isFinite(u) ? u : null)) };
  };
  if (pire !== null && pireAvant !== null && pire - pireAvant > SAUT_USURE) { nouveau(gommeLue || r.gomme); return 'pneus'; }
  if (Number.isFinite(essence) && essence - essenceFin(s, L - 1, conso) > SAUT_ESSENCE) { nouveau(null); return 'essence'; }
  return null;
}

// Corrections à la main (bouton « Corriger » du mode course).
// Pneus neufs posés au dernier arrêt (fin du tour précédent) : gomme choisie ; sinon seule la gomme en place change.
// PS5 : l'essence vient de remonter (plein aux puits) pendant le tour en cours.
// - Relais commencé à ce tour (arrêt prévu déjà compté au passage de la ligne) : on corrige l'essence du début.
// - Arrêt prévu à la fin de ce tour (stand avant la ligne) : rien, le passage de la ligne fera l'arrêt.
// - Sinon arrêt pas prévu : au début du tour (stand juste après la ligne) → nouveau relais ici ; plus tard → rend
//   'attendre' (l'arrêt sera fait au passage de la ligne par `arretAuPassage`).
// debut = vrai si le plein arrive dans le premier tiers du tour.
export function pleinFait(s, essence, conso, arretPrevuCeTour, debut) {
  if (s.tour === null) return null;
  const r = relaisEnCours(s), L = s.tour;
  if (r.premierTour === L) {
    r.essenceDebut = essence;
    s.jauges[L - 1] = { ...(s.jauges[L - 1] || { usure: [null, null, null, null] }), essence };
    return 'corrige';
  }
  if (arretPrevuCeTour) return null;
  if (debut) {
    appliquerArret(s, L, null, 0, conso);
    relaisEnCours(s).essenceDebut = essence;
    s.jauges[L - 1] = { essence, usure: [null, null, null, null] };
    return 'essence';
  }
  return 'attendre';
}

// Arrêt vu pendant le tour précédent (plein après le premier tiers) et pas encore compté : mêmes pneus, nouveau relais.
export function arretAuPassage(s, conso) {
  if (s.tour === null || relaisEnCours(s).premierTour === s.tour) return false;
  appliquerArret(s, s.tour, null, 0, conso);
  return true;
}

export function corrigerPneus(s, gomme, neufsCeTour, conso) {
  const r = relaisEnCours(s);
  if (!neufsCeTour) { r.gomme = gomme; return; }
  if (r.premierTour === s.tour) Object.assign(r, { gomme, neuf: true, ageDebut: 0 });
  else appliquerArret(s, s.tour, gomme, 0, conso);
}
// Le dernier arrêt n'a pas eu lieu : le relais d'avant continue.
export function annulerArret(s) {
  if (s.relais.length < 2) return false;
  const r = s.relais.pop();
  if (s.suite) s.suite.unshift({ gomme: r.gomme, neuf: r.neuf });
  return true;
}
// Essence lue à la main pour le tour en cours.
export function corrigerEssence(s, essence) {
  if (s.tour === null || !Number.isFinite(essence)) return;
  const j = (s.jauges[s.tour - 1] ||= { essence: null, usure: [null, null, null, null] });
  j.essence = essence;
}

// Situation au début du tour en cours, pour chercherDepuis.
export function situation(s, p) {
  const r = relaisEnCours(s), fait = s.tour - 1;
  const connus = Object.values(s.temps);
  const moyen = connus.length ? connus.reduce((a, b) => a + b, 0) / connus.length : (p.gommes?.[r.gomme]?.tempsNeuf || 0);
  let ecoule = 0;
  for (let k = 1; k <= fait; k++) ecoule += s.temps[k] ?? moyen;
  return { fait, gomme: r.gomme, age: r.ageDebut + (s.tour - r.premierTour), essence: Math.min(100, essenceFin(s, fait, p.conso)),
    arretsFaits: s.relais.length - 1, gommesUtilisees: [...new Set(s.relais.map(x => x.gomme))], ecoule };
}

export const suiteDe = st => st.relais.map(x => ({ gomme: x.gomme, neuf: x.neuf }));

// Une autre stratégie est-elle à proposer ? Gain d'au moins « seuil » s, et d'au moins « seuil » de plus que la
// dernière proposition. Rend le gain (s) ou null.
export function aProposer(suivie, libre, seuil, gainDeja = 0) {
  if (!suivie || !libre) return null;
  const gain = suivie.total - libre.total;
  if (gain < Math.max(seuil, 0.05) - 1e-9) return null;   // même avec un seuil de 0 : jamais pour le même temps
  if (gainDeja > 0 && gain < gainDeja + seuil - 1e-9) return null;
  return gain;
}

// Relevés tirés du suivi, un relais de la course par relais du suivi (ids gardés dans s.relais[i].id).
// Tour d'un relevé = tours faits sur ces pneus ; 1er tour de la course et 1er tour après un arrêt exclus.
export function releves(s, nouvelId, note = 'Mode course') {
  const fini = (s.tour ?? 1) - 1;
  return s.relais.map((r, i) => {
    r.id ||= nouvelId();
    const dernier = i + 1 < s.relais.length ? s.relais[i + 1].premierTour - 1 : fini;
    const age = k => r.ageDebut + (k - r.premierTour + 1);
    const lignes = [];
    const jauge = (k, l) => {
      const j = s.jauges[k];
      if (!j) return;
      if (Number.isFinite(j.essence)) l.essence = String(j.essence);
      l.usure = j.usure.map(u => (Number.isFinite(u) ? String(u) : ''));
    };
    const zero = { tour: String(r.ageDebut), temps: '', essence: '', usure: ['', '', '', ''], exclu: false };
    if (r.neuf) zero.usure = ['100', '100', '100', '100'];
    if (i === 0 && Number.isFinite(r.essenceDebut)) zero.essence = String(r.essenceDebut);
    jauge(r.premierTour - 1, zero);
    if (zero.essence || zero.usure.some(Boolean)) lignes.push(zero);
    for (let k = r.premierTour; k <= dernier; k++) {
      const l = { tour: String(age(k)), temps: s.temps[k] !== undefined ? ecrireTemps(s.temps[k]) : '', essence: '', usure: ['', '', '', ''],
        exclu: k === 1 || (i > 0 && k === r.premierTour) };
      if (!(i + 1 < s.relais.length && k === dernier)) jauge(k, l);   // lue après l'arrêt : ligne 0 du relais suivant
      if (l.temps || l.essence || l.usure.some(Boolean)) lignes.push(l);   // tour pas vu (mode lancé en route, photo illisible) : pas de ligne
    }
    return { id: r.id, gomme: r.gomme, note, premierTour: String(r.premierTour), lignes };
  });
}
