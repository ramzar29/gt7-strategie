// Plusieurs captures d'un coup : on les range par relais (calculs purs, sans écran).
// Capture = { L (tour en cours), pneus: [AvG, AvD, ArG, ArD] (% qui reste), essence (%), gomme (code ou null), tours: [{ tour, temps }] }.
// Une capture prise pendant le tour L montre les jauges à la fin du tour L − 1 : c'est le tour L − p du relais
// (p = premier tour de la course fait sur ces pneus).
import { lireNombre, lireTemps, droite } from './calc.js';

export const MARGE_USURE = 3;      // % : une usure qui remonte de plus que ça = pneus neufs, donc nouveau relais
export const LENT_MIN = 6;         // s : un tour plus lent que ça (et 2,5 %) que les autres est un tour d'arrêt aux puits
export const LENT_REL = 0.025;

const nombres = a => (a || []).map(lireNombre).filter(x => x !== null);
const moyenne = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const mediane = v => {
  const s = [...v].sort((a, b) => a - b), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
};
const tourDe = c => lireNombre(c.L);

// Usure moyenne des 4 pneus (% qui reste) ; null si aucune jauge lue.
export const usureMoyenne = c => moyenne(nombres(c.pneus));

// Gomme la plus souvent lue dans un groupe de captures ; null si aucune.
export function gommeDuGroupe(caps) {
  const n = new Map();
  for (const c of caps) if (c.gomme) n.set(c.gomme, (n.get(c.gomme) || 0) + 1);
  let best = null, max = 0;
  for (const [g, k] of n) if (k > max) { best = g; max = k; }
  return best;
}

// Usure par tour (%) d'un groupe, d'après ses captures ; null s'il en faut au moins 2 à des tours différents.
export function usureParTour(caps) {
  const pts = caps.map(c => [tourDe(c), usureMoyenne(c)]).filter(([L, u]) => L !== null && u !== null);
  const d = droite(pts);
  return d && d.pente < 0 ? -d.pente : null;
}

// Les pneus ont été changés (ou la gomme n'est plus la même) depuis la dernière gomme et la dernière usure lues ?
// (une capture sans jauge ou sans gomme lue ne cache pas un changement : on compare avec la dernière valeur connue)
function changement(gommePrec, usurePrec, b) {
  if (gommePrec && b.gomme && gommePrec !== b.gomme) return true;
  const ub = usureMoyenne(b);
  return usurePrec !== null && ub !== null && ub > usurePrec + MARGE_USURE;
}

// Range les captures par relais, dans l'ordre des tours.
// Rend { groupes: [[capture…]], sansTour: [capture…] } (sansTour : tour en cours illisible, à placer à la main).
export function grouper(captures) {
  const placees = captures.filter(c => tourDe(c) !== null).sort((a, b) => tourDe(a) - tourDe(b));
  const groupes = [];
  let gommePrec = null, usurePrec = null;
  for (const c of placees) {
    if (!groupes.length || changement(gommePrec, usurePrec, c)) { groupes.push([]); gommePrec = null; usurePrec = null; }
    groupes.at(-1).push(c);
    if (c.gomme) gommePrec = c.gomme;
    const u = usureMoyenne(c);
    if (u !== null) usurePrec = u;
  }
  return { groupes, sansTour: captures.filter(c => tourDe(c) === null) };
}

// Temps de chaque tour de la course, lus sur toutes les captures : en cas de désaccord, le plus souvent lu gagne
// (à égalité, celui de la capture la plus récente). Rend une Map tour → « 2:04.847 ».
export function consensusTemps(captures) {
  const ordre = [...captures].sort((a, b) => (tourDe(b) ?? -1) - (tourDe(a) ?? -1));
  const votes = new Map();
  for (const c of ordre) for (const t of c.tours || []) {
    if (!votes.has(t.tour)) votes.set(t.tour, new Map());
    const m = votes.get(t.tour);
    m.set(t.temps, (m.get(t.temps) || 0) + 1);
  }
  const res = new Map();
  for (const [tour, m] of votes) {
    let best = null, n = 0;
    for (const [t, k] of m) if (k > n) { best = t; n = k; }
    res.set(tour, best);
  }
  return res;
}

// Un tour est « lent » (arrêt aux puits) s'il dépasse de LENT_MIN s (ou 2,5 %) le temps habituel.
const seuilLent = base => Math.max(LENT_MIN, LENT_REL * base);

// Premier tour de course de chaque relais. Rend [{ p, confiance }] :
//   depart = relais 1, supposé parti au tour 1 · exact · temps (tour d'arrêt repéré) · usure (estimé avec l'usure) · defaut (deviné).
export function estimerDebuts(groupes, temps) {
  const gommes = groupes.map(gommeDuGroupe);
  const usures = groupes.map(usureParTour);
  const usureGomme = code => moyenne(usures.filter((u, i) => u !== null && gommes[i] === code));
  const secondes = lap => lireTemps(temps.get(lap));
  return groupes.map((g, k) => {
    const Lb = tourDe(g[0]), wb = usureMoyenne(g[0]);
    const u = usures[k] ?? (gommes[k] ? usureGomme(gommes[k]) : null);
    const borne = (x, min, max) => Math.max(min, Math.min(max, x));
    const parUsure = (min, max) => (u && wb !== null ? borne(Math.round(Lb - (100 - wb) / u), min, max) : null);

    // Pneus à 100 % : aucun tour fait avec, le relais commence au tour de la capture.
    if (wb !== null && wb >= 99.5) return { p: Lb, confiance: k === 0 && Lb === 1 ? 'depart' : 'usure' };

    if (k === 0) {
      const est = parUsure(1, Math.max(1, Lb - 1));
      if (est !== null && est >= 4) return { p: est, confiance: 'usure' };   // départ très en retard sur le tour 1 : on se fie à l'usure
      return { p: 1, confiance: 'depart' };
    }

    const La = tourDe(groupes[k - 1].at(-1));
    const lo = La, hi = Math.max(La, Lb - 1);   // p est entre le tour de la dernière capture d'avant et celui d'avant la capture
    if (lo === hi) return { p: lo, confiance: Lb - 1 === La ? 'exact' : 'defaut' };

    // Tour d'arrêt : le tour le plus lent entre les deux relais, s'il dépasse nettement le temps habituel du relais d'avant.
    // Le tour où on passe aux puits compte comme 1er tour du nouveau relais (tour de sortie, exclu du calcul), comme dans le cas exact.
    // Il ne peut pas être avant La : la capture du tour La montre encore les anciens pneus.
    const avant = [];
    for (const [lap] of temps) if (lap > 1 && lap <= La - 1) avant.push(secondes(lap));
    const base = mediane(avant.filter(x => x !== null)) ?? mediane([...temps.keys()].filter(l => l > 1).map(secondes).filter(x => x !== null));
    let Q = null, max = -Infinity;
    for (let lap = lo; lap <= hi; lap++) {
      const s = secondes(lap);
      if (s !== null && s > max) { max = s; Q = lap; }
    }
    if (Q !== null && base !== null && max - base > seuilLent(base)) return { p: Q, confiance: 'temps' };

    const est = parUsure(lo, hi);
    if (est !== null) return { p: est, confiance: 'usure' };
    return { p: hi, confiance: 'defaut' };
  });
}

// Lignes d'un relais, au format de l'app { tour, temps, essence, usure, exclu }.
//   captures : celles du relais · p : premier tour de course du relais · fin : dernier tour dont on garde le temps
//   temps : Map tour → temps · decoche : tours dont le temps est refusé · tour0 : ajoute la ligne de départ (pneus neufs)
// Sont marqués « Excl. » : le tour 1 (départ arrêté), le tour de sortie des puits et les tours lents (arrêt aux puits).
export function lignesDuGroupe({ captures, p, fin, temps, decoche = new Set(), tour0 = true, essenceDepart = '' }) {
  const lignes = new Map();
  const ligne = tr => {
    if (!lignes.has(tr)) lignes.set(tr, { tour: String(tr), temps: '', essence: '', usure: ['', '', '', ''], exclu: false });
    return lignes.get(tr);
  };
  if (tour0) { const l = ligne(0); l.essence = String(essenceDepart ?? ''); l.usure = ['100', '100', '100', '100']; }

  const tours = [];
  for (let lap = p; lap <= fin; lap++) if (!decoche.has(lap) && temps.get(lap)) tours.push([lap, temps.get(lap)]);
  const sortie = lap => lap === p && p > 1;
  const normaux = tours.filter(([lap]) => lap !== 1 && !sortie(lap)).map(([, t]) => lireTemps(t)).filter(x => x !== null);
  const autres = [...temps].filter(([lap]) => lap !== 1).map(([, t]) => lireTemps(t)).filter(x => x !== null);
  const base = normaux.length >= 3 ? mediane(normaux) : mediane(normaux.length ? normaux : autres);
  for (const [lap, t] of tours) {
    const tr = lap - p + 1, l = ligne(tr), s = lireTemps(t);
    l.temps = t;
    l.exclu = lap === 1 || sortie(lap) || (base !== null && s !== null && s - base > seuilLent(base));
  }

  const ignorees = [];
  for (const c of captures) {
    const L = tourDe(c);
    const tr = L === null ? -1 : L - p;
    if (tr < 0) { ignorees.push(c); continue; }
    const l = ligne(tr);
    (c.pneus || []).forEach((v, i) => { if (String(v ?? '').trim()) l.usure[i] = String(v).trim(); });
    if (String(c.essence ?? '').trim()) l.essence = String(c.essence).trim();
  }
  return { lignes: [...lignes.values()].sort((a, b) => Number(a.tour) - Number(b.tour)), ignorees };
}

// Ajoute des lignes à un relais qui existe déjà (même tour = on complète la ligne).
export function fusionner(relais, lignes) {
  for (const n of lignes) {
    const l = relais.lignes.find(x => lireNombre(x.tour) === lireNombre(n.tour));
    if (!l) { relais.lignes.push(n); continue; }
    if (n.temps) { l.temps = n.temps; l.exclu = !!n.exclu; }   // nouveau temps : sa marque « Excl. » remplace l'ancienne
    n.usure.forEach((v, i) => { if (v) l.usure[i] = v; });
    if (n.essence) l.essence = n.essence;
  }
  relais.lignes.sort((a, b) => (lireNombre(a.tour) ?? 0) - (lireNombre(b.tour) ?? 0));
}

// Avertissement sur un groupe : l'essence remonte sans que les pneus changent = ravitaillement sans changement de pneus.
export function essenceRemonte(caps) {
  const v = [...caps].filter(c => tourDe(c) !== null && lireNombre(c.essence) !== null).sort((a, b) => tourDe(a) - tourDe(b));
  for (let i = 1; i < v.length; i++) if (lireNombre(v[i].essence) > lireNombre(v[i - 1].essence) + 3) return tourDe(v[i]);
  return null;
}
