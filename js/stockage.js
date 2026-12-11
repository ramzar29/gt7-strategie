// Données gardées dans le navigateur (localStorage), en un seul objet JSON.
// { format: 'gt7-strategie', version: 1, active: id, courses: [course…] }
// course = réglages (textes tels que tapés) + manuels { gomme: { tempsNeuf, perte, usure } } + exclues [gommes]
//          + relais [{ id, gomme, note, lignes: [{ tour, temps, essence, usure: [AvG, AvD, ArG, ArD], exclu }] }]

const CLE = 'gt7-strategie';

export const id = () => Math.random().toString(36).slice(2, 10);

export function nouvelleCourse(nom = 'Nouvelle course') {
  return {
    id: id(), nom, tours: '20', multUsure: '', multEssence: '', deuxGommes: false, arretsMax: '3',
    essenceDepart: '100', pertePuits: '', tempsPneus: '', ravitaillement: '', ensemble: false,
    seuilPneu: '10', margeEssence: '2', conso: '', manuels: {}, exclues: [], relais: [],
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
  return { format: 'gt7-strategie', version: 1, active: c.id, courses: [c] };
}

// Ajoute les champs manquants (fichier plus ancien ou importé).
export function reparer(d) {
  d.courses = d.courses.map(c => ({ ...nouvelleCourse(), ...c, manuels: c.manuels || {}, exclues: c.exclues || [], relais: c.relais || [] }));
  if (!d.courses.some(c => c.id === d.active)) d.active = d.courses[0].id;
  return d;
}

export function sauver(d) {
  localStorage.setItem(CLE, JSON.stringify(d));
}
