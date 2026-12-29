// Données gardées dans le navigateur (localStorage), en un seul objet JSON.
// { format: 'gt7-strategie', version: 1, active: id, courses: [course…], puits: {…}, perso: {…} }  (puits et perso : voir pistes.js)
// course = réglages (textes tels que tapés), dont piste et layout (identifiants de pistes.js) + manuels { gomme: { tempsNeuf, perte, usure } } + exclues [gommes]
//          + relais [{ id, gomme, note, lignes: [{ tour, temps, essence, usure: [AvG, AvD, ArG, ArD], exclu }] }]

import { GOMMES } from './calc.js';
import { migrerPistes } from './pistes.js';

// Réglages du mode course (D.modeCourse ; textes, comme les autres réglages). 0.11.0 : PS5, proposition, voix, températures.
export const REGLAGES_MODE = { seuil: '5', intervalle: '15', ip: '', proposition: 'demander', voix: 'non',
  temp: 'oui', froid: '60', chaud: '95', adoucir: '3', ecart: '2' };

// Rythme économie (D.economie, 0.13.0) : essayé par le calcul ; effet de 1 s plus lent par tour, en % gagnés, tant qu'il
// n'est pas mesuré sur des relais « économie ». Valeurs de départ inventées.
export const REGLAGES_ECO = { actif: 'oui', usure: '10', essence: '8' };

const CLE = 'gt7-strategie';

export const id = () => Math.random().toString(36).slice(2, 10);

export function nouvelleCourse(nom = 'Nouvelle course') {
  return {
    id: id(), nom, piste: '', layout: '', mode: 'tours', tours: '20', duree: '', multUsure: '', multEssence: '', gommesMin: '1', arretsMin: '0',
    essenceDepart: '100', pertePuits: '', tempsPneus: '', ravitaillement: '',
    seuilPneu: '10', margeEssence: '2', conso: '', manuels: {}, exclues: [], relais: [],
    gommesCourse: null,   // gommes cochées au départ du mode course (null = pas encore choisi)
  };
}

// Tes deux captures du 2026-12-11 (Mount Panorama, Course tendre). Les valeurs des puits sont des exemples à mesurer.
export function courseExemple() {
  const c = nouvelleCourse('Exemple : Mount Panorama');
  Object.assign(c, { tours: '20', pertePuits: '25', tempsPneus: '6', ravitaillement: '2' });
  c.relais.push({ id: id(), gomme: 'RS', note: 'Captures du 11 déc. (tours 1 à 8)', lignes: [
    { tour: '0', temps: '', essence: '100', usure: ['100', '100', '100', '100'], exclu: false },
    { tour: '1', temps: '2:12.669', essence: '', usure: ['', '', '', ''], exclu: true },
    { tour: '2', temps: '2:04.627', essence: '', usure: ['', '', '', ''], exclu: false },
    { tour: '3', temps: '2:04.617', essence: '', usure: ['', '', '', ''], exclu: false },
    { tour: '4', temps: '2:05.275', essence: '', usure: ['', '', '', ''], exclu: false },
    { tour: '5', temps: '2:04.303', essence: '', usure: ['', '', '', ''], exclu: false },
    { tour: '6', temps: '2:03.739', essence: '', usure: ['', '', '', ''], exclu: false },
    { tour: '7', temps: '2:04.354', essence: '', usure: ['', '', '', ''], exclu: false },
    { tour: '8', temps: '2:04.847', essence: '42', usure: ['68', '58', '73', '68'], exclu: false },
  ] });
  return c;
}

export function charger() {
  try {
    const d = JSON.parse(localStorage.getItem(CLE));
    if (d && d.format === 'gt7-strategie' && Array.isArray(d.courses) && d.courses.length) return reparer(d);
  } catch { /* données illisibles : on repart */ }
  const c = courseExemple();
  return { format: 'gt7-strategie', version: 1, active: c.id, courses: [c], puits: {}, perso: { pistes: [], layouts: {} }, modeCourse: { ...REGLAGES_MODE }, economie: { ...REGLAGES_ECO } };
}

// Ajoute les champs manquants (fichier plus ancien ou importé).
export function reparer(d) {
  d.courses = d.courses.map(c => {
    const n = { ...nouvelleCourse(), ...c, manuels: c.manuels || {}, exclues: c.exclues || [], relais: c.relais || [] };
    // 0.1.x : case « 2 gommes obligatoires », arrêts maximum et « pneus et essence en même temps » (retirés en 0.2.0).
    if ('deuxGommes' in c && !('gommesMin' in c)) n.gommesMin = c.deuxGommes ? '2' : '1';
    n.gommesCourse = Array.isArray(c.gommesCourse) ? c.gommesCourse.filter(g => GOMMES.some(x => x.code === g)) : null;
    delete n.deuxGommes; delete n.arretsMax; delete n.ensemble;
    return n;
  });
  if (!d.courses.some(c => c.id === d.active)) d.active = d.courses[0].id;
  // 0.5.0 : temps aux puits par piste / tracé, et pistes ou tracés ajoutés à la main
  d.puits = d.puits && typeof d.puits === 'object' ? d.puits : {};
  d.perso = { pistes: d.perso?.pistes || [], layouts: d.perso?.layouts || {} };
  // 0.10.0 : réglages du mode course (seuil de changement de stratégie en s, intervalle des photos en s)
  d.modeCourse = { ...REGLAGES_MODE, ...(d.modeCourse && typeof d.modeCourse === 'object' ? d.modeCourse : {}) };
  d.economie = { ...REGLAGES_ECO, ...(d.economie && typeof d.economie === 'object' ? d.economie : {}) };
  return migrerPistes(d);   // 0.7.0 : nouvelle liste des pistes et tracés (ceux de 0.5.x sont déplacés)
}

// Reprend les réglages (temps aux puits, pistes ajoutées) d'un fichier importé ; ceux du fichier gagnent.
export function fusionnerReglages(D, d) {
  // Piste par piste et tracé par tracé : une valeur du fichier remplace la nôtre, les autres restent.
  for (const [pid, e] of Object.entries(d.puits || {})) {
    const m = (D.puits[pid] ||= { tous: '', layouts: {} });
    m.layouts ||= {};
    if (String(e?.tous ?? '').trim()) m.tous = e.tous;
    for (const [l, v] of Object.entries(e?.layouts || {})) if (String(v ?? '').trim()) m.layouts[l] = v;
  }
  for (const k of Object.keys(REGLAGES_MODE)) if (String(d.modeCourse?.[k] ?? '').trim()) (D.modeCourse ||= {})[k] = d.modeCourse[k];
  for (const k of Object.keys(REGLAGES_ECO)) if (String(d.economie?.[k] ?? '').trim()) (D.economie ||= {})[k] = d.economie[k];
  for (const p of d.perso?.pistes || []) if (!D.perso.pistes.some(x => x.id === p.id)) D.perso.pistes.push(p);
  for (const [k, liste] of Object.entries(d.perso?.layouts || {})) {
    const m = (D.perso.layouts[k] ||= []);
    for (const l of liste) if (!m.some(x => x.id === l.id)) m.push(l);
  }
}

export function sauver(d) {
  localStorage.setItem(CLE, JSON.stringify(d));
}
