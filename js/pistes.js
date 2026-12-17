// Pistes de GT7 et leurs tracés (layouts), plus le temps perdu aux puits réglé pour chaque piste ou tracé.
// Liste : https://gt-engine.com/gt7/tracks/track-maps.html (version 1.65 du jeu). Les noms des tracés sont ceux du site.
// puits = { idPiste: { tous: '25', layouts: { idTracé: '27' } } } ; perso = { pistes: [{ id, nom }], layouts: { idPiste: [{ id, nom }] } }
import { lireNombre } from './calc.js';

const slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// [piste, [tracés]]
const DONNEES = [
  ['Alsace', ['Village', 'Village Reverse', 'Test Course', 'Test Course Reverse']],
  ['Autopolis', ['Autopolis', 'Autopolis Shortcut']],
  ['Barcelona-Catalunya', ['GP', 'GP No Chicane', 'National', 'Rallycross']],
  ['Blue Moon Bay', ['Speedway', 'Speedway Reverse', 'Infield A', 'Infield A Reverse',
    'Infield B', 'Infield B Reverse']],
  ['Brands Hatch', ['GP', 'Indy']],
  ['Broad Bean', ['Broad Bean', 'Broad Bean Reverse']],
  ['Colorado Springs', ['Lake', 'Lake Reverse']],
  ['Daytona', ['Tri-Oval', 'Road Course']],
  ['Deep Forest', ['Deep Forest', 'Deep Forest Reverse']],
  ['Dragon Trail', ['Seaside', 'Seaside Reverse', 'Gardens', 'Gardens Reverse']],
  ['Eiger Nordwand', ['Eiger Nordwand', 'Eiger Nordwand Reverse']],
  ['Fishermans Ranch', ['Fishermans Ranch', 'Fishermans Ranch Reverse']],
  ['Fuji', ['Fuji', 'Fuji Short']],
  ['Gilles-Villeneuve', ['Gilles-Villeneuve']],
  ['Goodwood', ['Goodwood']],
  ['Grand Valley', ['Highway 1', 'Highway 1 Reverse', 'South', 'South Reverse']],
  ['High Speed Ring', ['High Speed Ring', 'High Speed Ring Reverse']],
  ['Interlagos', ['Interlagos']],
  ['Kyoto Driving Park', ['Kyoto Miyabi', 'Kyoto Yamagiwa', 'Kyoto Yamagiwa Reverse',
    'Kyoto Yamagiwa + Miyabi', 'Kyoto Yamagiwa + Miyabi Reverse']],
  ['Lago Maggiore', ['Full Course', 'Full Course Reverse', 'Centre', 'Centre Reverse',
    'East', 'East Reverse', 'East End', 'East End Reverse',
    'West', 'West Reverse', 'West End', 'West End Reverse']],
  ['Laguna Seca', ['Laguna Seca']],
  ['Lake Louise', ['Long Track', 'Long Track Reverse', 'Short Track', 'Short Track Reverse',
    'Tri-Oval', 'Tri-Oval Reverse']],
  // Absent de la page lue, mais la page annonce 41 pistes et 121 tracés alors que je n'en lis que 40 et 120 : il manque exactement 1 piste à 1 tracé.
  // C'est Le Mans (un seul tracé dans le jeu). Ajouté à la main, à confirmer.
  ['Le Mans', ['Circuit de la Sarthe']],
  ['Monza', ['Monza', 'Monza No Chicane']],
  ['Mount Panorama', ['Mount Panorama']],
  ['Northern Isle', ['Northern Isle', 'Northern Isle Infield']],
  ['Nürburgring', ['Nürburgring GP', 'Nürburgring Sprint', 'Nürburgring 24h', 'Nürburgring Endurance',
    'Nürburgring Endurance II', 'Nürburgring Nordschleife', 'Nürburgring Nordschleife Tourist']],
  ['Red Bull Ring', ['Red Bull Ring', 'Red Bull Ring Short']],
  ['Road Atlanta', ['Road Atlanta']],
  ['Sainte-Croix', ['A', 'A Reverse', 'B', 'B Reverse', 'C', 'C Reverse']],
  ['Sardegna Road Track', ['Road A', 'Road A Reverse', 'Road B', 'Road B Reverse',
    'Road C', 'Road C Reverse']],
  ['Sardegna Windmills', ['Windmills', 'Windmills Reverse']],
  ['Spa-Francorchamps', ['Spa-Francorchamps', 'Spa 24h Layout']],
  ['Special Stage', ['Special Stage Route X']],
  ['Suzuka', ['Suzuka', 'Suzuka East']],
  ['Tokyo Expressway', ['Central Clockwise', 'Central CCW', 'East Clockwise',
    'East Counterclockwise', 'South Clockwise', 'South Counterclockwise']],
  ['Trial Mountain', ['Trial Mountain', 'Trial Mountain Reverse']],
  ['Tsukuba', ['Tsukuba']],
  ['Watkins Glen', ['Long Course', 'Short Course']],
  ['Willow Springs', ['Big Willow', 'Horse Thief Mile', 'Horse Thief Mile Reverse',
    'Streets of Willow Springs', 'Streets of Willow Springs Reverse']],
  ['Yas Marina', ['Yas Marina']],
];

export const PISTES = DONNEES.map(([nom, traces]) => ({
  id: slug(nom), nom,
  layouts: traces.map(n => ({ id: slug(n), nom: n })),
}));

const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' });

// Toutes les pistes (de la liste + celles ajoutées à la main), par ordre alphabétique, avec leurs tracés.
export function listePistes(perso) {
  const ajoutes = perso?.layouts || {};
  const officielles = PISTES.map(p => ({ ...p, layouts: [...p.layouts, ...(ajoutes[p.id] || [])] }));
  const siennes = (perso?.pistes || []).map(p => ({ id: p.id, nom: p.nom, perso: true, layouts: [{ id: 'complet', nom: 'Circuit complet' }, ...(ajoutes[p.id] || [])] }));
  return [...officielles, ...siennes].sort(parNom);
}

// Temps perdu aux puits pour une piste et un tracé : celui du tracé s'il y en a un, sinon celui de la piste.
// Rend { valeur: secondes ou null, source: 'layout' | 'piste' | null }.
export function puitsPour(puits, pisteId, layoutId) {
  const e = pisteId ? puits?.[pisteId] : null;
  if (!e) return { valeur: null, source: null };
  const l = layoutId ? lireNombre(e.layouts?.[layoutId]) : null;
  if (l !== null) return { valeur: l, source: 'layout' };
  const t = lireNombre(e.tous);
  return t !== null ? { valeur: t, source: 'piste' } : { valeur: null, source: null };
}

// ---------- Anciennes listes (0.5.x) : { ancienne piste: [nouvelle piste, { ancien tracé: nouveau tracé }] } ----------
// Un tracé sans équivalent sûr n'est pas déplacé (la course reprend alors le premier tracé de la piste).
const ANCIENS = {
  'autopolis-international-racing-course': ['autopolis', { 'circuit-complet': 'autopolis', 'circuit-court': 'autopolis-shortcut' }],
  'broad-bean-raceway': ['broad-bean', { 'circuit-complet': 'broad-bean', 'inverse': 'broad-bean-reverse' }],
  'fuji-international-speedway': ['fuji', { 'circuit-complet': 'fuji', 'circuit-court': 'fuji-short' }],
  'high-speed-ring': ['high-speed-ring', { 'circuit-complet': 'high-speed-ring', 'inverse': 'high-speed-ring-reverse' }],
  'kyoto-driving-park': ['kyoto-driving-park', { 'yamagiwa': 'kyoto-yamagiwa', 'miyabi': 'kyoto-miyabi', 'yamagiwa-miyabi': 'kyoto-yamagiwa-miyabi' }],
  'mount-panorama-motor-racing-circuit': ['mount-panorama', { 'circuit-complet': 'mount-panorama' }],
  'suzuka-circuit': ['suzuka', { 'circuit-complet': 'suzuka', 'circuit-est': 'suzuka-east' }],
  'tsukuba-circuit': ['tsukuba', { 'circuit-complet': 'tsukuba' }],
  'autodromo-jose-carlos-pace-interlagos': ['interlagos', { 'circuit-complet': 'interlagos' }],
  'blue-moon-bay-speedway': ['blue-moon-bay', { 'circuit-complet': 'speedway' }],
  'colorado-springs': ['colorado-springs', {}],
  'daytona-international-speedway': ['daytona', { 'tri-oval-superspeedway': 'tri-oval' }],
  'fishermans-ranch': ['fishermans-ranch', { 'circuit-complet': 'fishermans-ranch', 'inverse': 'fishermans-ranch-reverse' }],
  'northern-isle-speedway': ['northern-isle', { 'circuit-complet': 'northern-isle' }],
  'special-stage-route-x': ['special-stage', { 'circuit-complet': 'special-stage-route-x' }],
  'trial-mountain-circuit': ['trial-mountain', { 'circuit-complet': 'trial-mountain', 'inverse': 'trial-mountain-reverse' }],
  'weathertech-raceway-laguna-seca': ['laguna-seca', { 'circuit-complet': 'laguna-seca' }],
  'willow-springs-international-raceway': ['willow-springs', {}],
  '24-heures-du-mans-circuit-de-la-sarthe': ['le-mans', { 'circuit-complet': 'circuit-de-la-sarthe' }],
  'autodrome-lago-maggiore': ['lago-maggiore', { 'circuit-complet': 'full-course', 'est': 'east', 'fin-est-east-end': 'east-end', 'ouest': 'west', 'fin-ouest-west-end': 'west-end' }],
  'autodromo-nazionale-monza': ['monza', { 'circuit-complet': 'monza', 'sans-chicane': 'monza-no-chicane' }],
  'brands-hatch': ['brands-hatch', { 'grand-prix': 'gp' }],
  'circuit-de-barcelona-catalunya': ['barcelona-catalunya', { 'grand-prix': 'gp', 'grand-prix-sans-chicane': 'gp-no-chicane' }],
  'circuit-de-sainte-croix': ['sainte-croix', { 'trace-a': 'a', 'trace-b': 'b', 'trace-c': 'c' }],
  'circuit-de-spa-francorchamps': ['spa-francorchamps', { 'circuit-complet': 'spa-francorchamps' }],
  'deep-forest-raceway': ['deep-forest', { 'circuit-complet': 'deep-forest', 'inverse': 'deep-forest-reverse' }],
  'goodwood-motor-circuit': ['goodwood', { 'circuit-complet': 'goodwood' }],
  'red-bull-ring': ['red-bull-ring', { 'circuit-complet': 'red-bull-ring', 'circuit-court': 'red-bull-ring-short' }],
  'sardegna-road-track': ['sardegna-road-track', { 'trace-a': 'road-a', 'trace-b': 'road-b', 'trace-c': 'road-c' }],
  'sardegna-windmills': ['sardegna-windmills', { 'circuit-complet': 'windmills' }],
  'nurburgring': ['nurburgring', { 'nordschleife': 'nurburgring-nordschleife', '24h': 'nurburgring-24h', 'grand-prix': 'nurburgring-gp' }],
  'tokyo-expressway': ['tokyo-expressway', {}],
};

const existe = (pisteId, layoutId) => !!PISTES.find(p => p.id === pisteId)?.layouts.some(l => l.id === layoutId);

// Nouvel (piste, tracé) pour un ancien : tracé de la table, sinon le même s'il existe déjà dans la nouvelle liste (donc sans risque à refaire), sinon ''.
function nouveau(piste, layout) {
  const m = ANCIENS[piste];
  if (!m) return { piste, layout };
  return { piste: m[0], layout: m[1][layout] ?? (existe(m[0], layout) ? layout : '') };
}

// Met à jour les courses et les temps aux puits enregistrés avec l'ancienne liste (0.5.x). Sans risque à refaire.
export function migrerPistes(d) {
  for (const c of d.courses || []) if (c.piste && ANCIENS[c.piste]) { const n = nouveau(c.piste, c.layout); c.piste = n.piste; c.layout = n.layout; }
  const puits = {};
  for (const [p, e] of Object.entries(d.puits || {})) {
    const cible = ANCIENS[p] ? ANCIENS[p][0] : p;
    const sortie = (puits[cible] ||= { tous: '', layouts: {} });
    if (String(e?.tous ?? '').trim() && !String(sortie.tous ?? '').trim()) sortie.tous = e.tous;
    const orphelins = [];   // tracés sans équivalent dans la nouvelle liste
    for (const [l, v] of Object.entries(e?.layouts || {})) {
      if (!String(v ?? '').trim()) continue;
      const n = ANCIENS[p] ? nouveau(p, l).layout : l;
      if (n) sortie.layouts[n] = v; else orphelins.push(v);
    }
    // Plutôt que de perdre leur temps, il devient celui de toute la piste (si elle n'en a pas déjà un).
    if (orphelins.length && !String(sortie.tous ?? '').trim()) sortie.tous = orphelins[0];
  }
  for (const [p, e] of Object.entries(puits)) if (!String(e.tous ?? '').trim() && !Object.keys(e.layouts).length) delete puits[p];
  d.puits = puits;
  if (d.perso?.layouts) {
    const layouts = {};
    for (const [p, liste] of Object.entries(d.perso.layouts)) (layouts[ANCIENS[p] ? ANCIENS[p][0] : p] ||= []).push(...liste);
    d.perso.layouts = layouts;
  }
  return d;
}
