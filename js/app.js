// GT7 Stratégie : écrans Course, Relevés, Stratégie et Réglages.
import { GOMMES, nomGomme, lireTemps, ecrireTemps, lireNombre, analyserGomme, vieMax, chercherStrategies, resumeStrategie, autresOrdres, effetEconomie, tampon } from './calc.js';
import { charger, sauver, nouvelleCourse, courseExemple, reparer, fusionnerReglages, id, REGLAGES_ECO } from './stockage.js';
import { listePistes, puitsPour } from './pistes.js';
import { h, s, toast, fr, icone, libelle, pastille, classeGomme, aide, compteur } from './ui.js';
import { VERSION } from './version.js';
import { boutonLecture, boutonLectureMultiple, fenetre } from './lecture-ecran.js';
import { ouvrirModeCourse, REGLAGES_MODE, plugin } from './mode-course.js';
import { lireConfig, ecrireConfig, synchroniser, appeler, lienInvitation, lireInvitation } from './partage.js';
import qrcode from './qrcode.js';

let D = charger();
sauver(D); // le premier lancement garde la course d'exemple
let onglet = localStorage.getItem('gt7-onglet') || 'course';
let resultats = null;   // dernier calcul de stratégie
let ouverte = 0;        // stratégie dont le détail est ouvert

const course = () => D.courses.find(c => c.id === D.active);
const enregistrer = () => { sauver(D); planifierSynchro(); };

// ---------- Calculs tirés des données ----------

// Relais roulés au rythme normal (les relais « économie » sont mis à part, sauf s'il n'y a qu'eux pour une gomme).
const normaux = rel => (rel.some(r => !r.economie) ? rel.filter(r => !r.economie) : rel);
function analyses(c) {
  const parGomme = {};
  for (const r of c.relais) (parGomme[r.gomme] ||= []).push(r);
  const res = {};
  for (const [g, rel] of Object.entries(parGomme)) res[g] = analyserGomme(normaux(rel));
  return res;
}
const consoAuto = c => analyserGomme(normaux(c.relais)).conso;

// Rythme économie : effet appris des relais « économie » (comparés aux relais normaux de la même gomme), sinon Réglages.
function effetAppris(c) {
  const parGomme = {};
  for (const r of c.relais) (parGomme[r.gomme] ||= { normal: [], doux: [] })[r.economie ? 'doux' : 'normal'].push(r);
  return effetEconomie(parGomme);
}
function economie(c) {
  const R = { ...REGLAGES_ECO, ...(D.economie || {}) };
  if (R.actif === 'non') return null;
  const a = effetAppris(c);
  const usure = a?.usure ?? (lireNombre(R.usure) ?? 0) / 100;
  const essence = a?.essence ?? (lireNombre(R.essence) ?? 0) / 100;
  if (!(usure > 0) && !(essence > 0)) return null;
  return { rythmes: [0.5, 1], usure, essence, appris: !!a };
}

// Valeurs utilisées pour chaque gomme : celle tapée à la main, sinon celle des relevés.
function valeurs(c) {
  const a = analyses(c);
  const codes = GOMMES.map(g => g.code).filter(g => a[g] || c.manuels[g]);
  return codes.map(g => {
    const auto = a[g] || {};
    const m = c.manuels[g] || {};
    const tempsNeuf = lireTemps(m.tempsNeuf) ?? auto.tempsNeuf ?? null;
    const perte = lireNombre(m.perte) ?? auto.perte ?? null;
    const usure = lireNombre(m.usure) ?? auto.usure ?? null;
    // Gomme ajoutée sans relevé : il faut au moins le temps neuf et l'usure tapés à la main.
    const aCompleter = !a[g] && (!tempsNeuf || !usure);
    return { code: g, auto, m, tempsNeuf, perte, usure, choisie: !c.exclues.includes(g), sansReleve: !a[g], aCompleter };
  });
}

// cochees : gommes prévues pour la course (mode course), gardées même si elles sont « laissées de côté » dans Stratégie.
function parametres(c, cochees = []) {
  const v = valeurs(c);
  const gommes = {}, mesures = {};
  for (const x of v) mesures[x.code] = { temps: x.auto.nTemps ?? 0, centre: x.auto.centre ?? null };
  for (const x of v) if ((x.choisie || cochees.includes(x.code)) && !x.aCompleter) gommes[x.code] = { tempsNeuf: x.tempsNeuf, perte: x.perte ?? 0, usure: x.usure };
  return {
    mode: c.mode === 'duree' ? 'duree' : 'tours', tours: lireNombre(c.tours), duree: lireNombre(c.duree),
    gommes, mesures, conso: lireNombre(c.conso) ?? consoAuto(c),
    essenceDepart: lireNombre(c.essenceDepart) ?? 100, ravitaillement: lireNombre(c.ravitaillement),
    pertePuits: lireNombre(c.pertePuits) ?? puitsPour(D.puits, c.piste, c.layout).valeur ?? 0, tempsPneus: lireNombre(c.tempsPneus) ?? 0,
    seuilPneu: lireNombre(c.seuilPneu) ?? 0, margeEssence: lireNombre(c.margeEssence) ?? 0,
    gommesMin: lireNombre(c.gommesMin) ?? 1, arretsMin: lireNombre(c.arretsMin) ?? 0, nbResultats: 8, economie: economie(c),
  };
}

// Tours (relevés non exclus) mesurés pour une gomme : sous 3, le résultat est approximatif.
const PEU_DE_TOURS = 3;
const avertissement = (a, code) => a && a.nTemps < PEU_DE_TOURS
  ? h('p', { class: 'avertissement' }, `${code} : ${a.nTemps} tour${a.nTemps > 1 ? 's' : ''} mesuré${a.nTemps > 1 ? 's' : ''} seulement, résultat approximatif (vise 3 à 5 tours).`)
  : null;

// Calcul en arrière-plan (worker) ; sans worker (vieux navigateur), calcul direct.
let travailleur = null, noCalcul = 0;
try { travailleur = new Worker('js/travail.js', { type: 'module' }); } catch { travailleur = null; }
function calculer(p, fini) {
  const no = ++noCalcul;
  if (!travailleur) {
    const t0 = performance.now();
    fini({ ...chercherStrategies(p), ms: performance.now() - t0 });
    return;
  }
  travailleur.onmessage = e => { if (e.data.no === noCalcul) fini(e.data.r); };
  travailleur.onerror = () => { travailleur = null; calculer(p, fini); };
  travailleur.postMessage({ no, p });
}

// ---------- Cadre : en-tête et onglets ----------

let nouvelleVersion = null;   // { version, url } quand un APK plus récent est publié
function dessinerEntete() {
  const c = course();
  const choix = h('select', { class: 'choix-course', 'aria-label': 'Course', onchange: e => { D.active = e.target.value; resultats = null; enregistrer(); tout(); } },
    D.courses.map(x => h('option', { value: x.id, selected: x.id === c.id }, x.nom || 'Sans nom')));
  const bouton = (texte, titre, f) => h('button', { class: 'icone', title: titre, 'aria-label': titre, onclick: f }, texte);
  document.getElementById('entete').replaceChildren(
    h('div', { class: 'titre' }, 'GT7 Stratégie'),
    nouvelleVersion ? h('a', { class: 'bandeau-maj', href: nouvelleVersion.url, target: '_blank', rel: 'noopener' },
      `Nouvelle version ${nouvelleVersion.version} : installer`) : '',
    h('div', { class: 'ligne-course' }, choix,
      bouton(icone('plus'), 'Nouvelle course', () => { const n = nouvelleCourse(); D.courses.push(n); D.active = n.id; onglet = 'course'; resultats = null; enregistrer(); tout(); }),
      bouton(icone('copier'), 'Copier cette course', () => {
        const n = JSON.parse(JSON.stringify(c)); n.id = id(); n.nom = c.nom + ' (copie)'; n.relais.forEach(r => (r.id = id()));
        D.courses.push(n); D.active = n.id; resultats = null; enregistrer(); tout(); toast('Course copiée');
      }),
      bouton(icone('poubelle'), 'Supprimer cette course', () => {
        if (!confirm(`Supprimer « ${c.nom} » et tous ses relevés ?`)) return;
        D.courses = D.courses.filter(x => x.id !== c.id);
        if (!D.courses.length) D.courses.push(nouvelleCourse());
        D.active = D.courses[0].id; resultats = null; enregistrer(); tout();
      })));
}

const ONGLETS = [['course', 'drapeau', 'Course'], ['releves', 'liste', 'Relevés'], ['strategie', 'trophee', 'Stratégie'], ['parametres', 'reglages', 'Réglages']];
function dessinerOnglets() {
  document.getElementById('onglets').replaceChildren(...ONGLETS.map(([k, i, t]) =>
    h('button', { class: 'onglet' + (k === onglet ? ' actif' : ''), onclick: () => { onglet = k; resultats = null; localStorage.setItem('gt7-onglet', k); tout(); } },
      h('span', { class: 'onglet-icone' }, icone(i)), h('span', {}, t))));
}

function tout() {
  dessinerEntete(); dessinerOnglets();
  const ecran = document.getElementById('ecran');
  ecran.replaceChildren(...({ course: ecranCourse, releves: ecranReleves, strategie: ecranStrategie, parametres: ecranParametres }[onglet] || ecranCourse)());
  window.scrollTo(0, 0);
}

// ---------- Champs ----------

// Champ texte relié à c[cle] ; « apres » est appelé à chaque frappe.
function champ(c, cle, etiquette, aide, opts = {}) {
  const entree = h('input', { type: 'text', inputmode: opts.texte ? 'text' : 'decimal', value: c[cle] ?? '', placeholder: opts.indice || '',
    oninput: e => { c[cle] = e.target.value; enregistrer(); verifier(e.target); opts.apres?.(); } });
  const verifier = el => el.classList.toggle('invalide', !opts.texte && el.value.trim() !== '' && lireNombre(el.value) === null);
  verifier(entree);
  return h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, etiquette),
    h('span', { class: 'saisie' }, entree, opts.unite ? h('span', { class: 'unite' }, opts.unite) : null),
    aide ? h('span', { class: 'aide' }, aide) : null);
}
// Boutons côte à côte (un seul choisi) reliés à c[cle].
// Réglages › Rythme économie : le calcul essaie de rouler 0,5 s ou 1 s plus lentement par tour pour faire moins d'arrêts.
function carteEconomie() {
  const E = (D.economie ||= { ...REGLAGES_ECO });
  const a = effetAppris(course());
  return carte('Rythme économie',
    h('span', { class: 'etiquette' }, 'Essayer de rouler plus doucement'),
    segments(E, 'actif', [['oui', 'Essayer'], ['non', 'Non']], REGLAGES_ECO.actif, () => { resultats = null; }),
    aide('Le calcul essaie 0,5 s et 1 s plus lent par tour, relais par relais.', 'Rouler plus doucement use moins les pneus et l’essence : un relais peut durer plus longtemps et un arrêt de moins peut devenir rentable. Le calcul ne le fait que pour allonger un relais. Il prend un peu plus de temps.'),
    a ? h('p', { class: 'aide' }, h('b', {}, 'Mesuré sur tes relevés (cette course) : '),
      `1 s plus lent = usure −${a.usure !== null ? fr(a.usure * 100, 0) : '?'} %, essence −${a.essence !== null ? fr(a.essence * 100, 0) : '?'} %. Les valeurs ci-dessous servent seulement à défaut de mesure.`) : null,
    ligneReglage('1 s plus lent par tour : usure en moins', compteur({ valeur: E.usure, lire: lireNombre, min: 0, max: 50, pas: 1, unite: '%',
      indice: REGLAGES_ECO.usure, etiquette: 'Usure en moins', ecrire: v => { E.usure = v; resultats = null; enregistrer(); } })),
    ligneReglage('1 s plus lent par tour : essence en moins', compteur({ valeur: E.essence, lire: lireNombre, min: 0, max: 50, pas: 1, unite: '%',
      indice: REGLAGES_ECO.essence, etiquette: 'Essence en moins', ecrire: v => { E.essence = v; resultats = null; enregistrer(); } })),
    aide('Valeurs de départ inventées : mesure-les.', 'Fais un relais normal, puis un relais plus doux avec la même gomme, et coche « Relais roulé en économie » sur le second (onglet Relevés). L’app compare les deux et remplace ces valeurs par ta mesure.'));
}

// « Adresse de ce téléphone : … » (app Android seulement), à taper sur le téléphone Caméra si besoin.
function adresseTelephone() {
  const el = h('p', { class: 'aide' });
  plugin()?.adresse?.().then(r => { if (r?.ip) el.textContent = `Adresse de ce téléphone : ${r.ip}`; }).catch(() => {});
  return el;
}

function segments(c, cle, options, defaut, apres) {
  const zone = h('div', { class: 'segments', style: `grid-template-columns:repeat(${options.length},1fr)` });
  const dessiner = () => zone.replaceChildren(...options.map(([v, t]) => {
    const actif = String(c[cle] || defaut) === v;
    return h('button', { type: 'button', class: 'segment' + (actif ? ' actif' : ''), 'aria-pressed': String(actif),
      onclick: () => { c[cle] = v; enregistrer(); dessiner(); apres?.(); } }, t);
  }));
  dessiner();
  return zone;
}
// Étiquette à gauche, réglage à droite.
const ligneReglage = (etiquette, reglage) => h('div', { class: 'ligne-reglage' }, h('span', { class: 'etiquette' }, etiquette), reglage);
const compteurDe = (c, cle, etiquette, opts) => compteur({ valeur: c[cle], ecrire: v => { c[cle] = v; enregistrer(); }, lire: lireNombre, etiquette, ...opts });
const carte = (titre, ...contenu) => h('section', { class: 'carte' }, titre ? h('h2', {}, titre) : null, ...contenu);

// ---------- Écran Course ----------

// Deux listes : la piste, puis son tracé (layout). Choisir une piste prend son premier tracé ; une course sans nom prend le nom de la piste.
function choixPiste(c) {
  const pistes = listePistes(D.perso);
  const p = pistes.find(x => x.id === c.piste);
  if (c.piste && !p) { c.piste = ''; c.layout = ''; }   // piste ajoutée à la main puis retirée
  if (p && !p.layouts.some(l => l.id === c.layout)) c.layout = p.layouts[0].id;
  const choisir = () => { enregistrer(); tout(); };
  return h('div', {},
    h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Piste'),
      h('select', { 'aria-label': 'Piste', onchange: e => {
        c.piste = e.target.value;
        const n = pistes.find(x => x.id === c.piste);
        c.layout = n ? n.layouts[0].id : '';
        if (n && (!c.nom.trim() || c.nom === 'Nouvelle course')) c.nom = n.nom;
        choisir();
      } }, h('option', { value: '' }, '— Choisir une piste —'),
      pistes.map(x => h('option', { value: x.id, selected: x.id === c.piste }, x.nom)))),
    h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Tracé (layout)'),
      h('select', { 'aria-label': 'Tracé', disabled: !p, onchange: e => { c.layout = e.target.value; choisir(); } },
        p ? p.layouts.map(l => h('option', { value: l.id, selected: l.id === c.layout }, l.nom)) : h('option', { value: '' }, '—'))));
}

// Carte du haut : piste en grand, tracé et nom dessous ; un toucher ouvre les listes et le nom.
let pisteOuverte = false;
function cartePiste(c) {
  const listes = choixPiste(c);   // corrige aussi c.layout
  const p = listePistes(D.perso).find(x => x.id === c.piste);
  const l = p?.layouts.find(x => x.id === c.layout);
  const sous = h('span', { class: 'piste-sous' });
  const majSous = () => { sous.textContent = [l && p.layouts.length > 1 ? l.nom : null, c.nom && c.nom !== p?.nom ? c.nom : null].filter(Boolean).join(' · ') || ' '; };
  majSous();
  const d = h('details', { class: 'carte carte-piste', ontoggle: () => { pisteOuverte = d.open; } },
    h('summary', {},
      h('span', { class: 'piste-texte' }, h('span', { class: 'etiquette' }, 'Piste · tracé'),
        h('span', { class: 'piste-nom' }, p ? p.nom : 'Choisir une piste'), sous),
      h('span', { class: 'chevron' }, icone('chevron'))),
    h('div', { class: 'piste-corps' }, listes,
      champ(c, 'nom', 'Nom de la course (voiture, piste)', null, { texte: true, indice: 'ex. RC F GT3, Mount Panorama', apres: () => { majSous(); dessinerEntete(); } }),
      h('div', { class: 'deux' },
        champ(c, 'multUsure', 'Usure des pneus', 'Pour mémoire', { indice: 'x5' }),
        champ(c, 'multEssence', 'Consommation', 'Pour mémoire', { indice: 'x3' }))));
  d.open = pisteOuverte || !p;
  return d;
}

// Format : tours ou durée, gommes et arrêts obligatoires.
function carteFormat(c) {
  const zone = h('div', {});
  const dessiner = () => {
    const duree = c.mode === 'duree';
    zone.replaceChildren(...[
      segments(c, 'mode', [['tours', 'Tours'], ['duree', 'Durée']], 'tours', dessiner),
      duree ? ligneReglage('Durée', compteurDe(c, 'duree', 'Durée', { pas: 5, min: 1, unite: 'min' }))
        : ligneReglage('Nombre de tours', compteurDe(c, 'tours', 'Nombre de tours', { min: 1, unite: 'tours' })),
      duree ? aide('Compteur à 0 : on finit le tour en cours.') : null,
      h('span', { class: 'etiquette' }, 'Gommes différentes obligatoires'),
      segments(c, 'gommesMin', [['1', 'Aucune'], ['2', '2'], ['3', '3']], '1'),
      aide('Une gomme compte dès qu’elle fait 1 tour.', 'Le tour de sortie des puits suffit.'),
      ligneReglage('Arrêts obligatoires', compteurDe(c, 'arretsMin', 'Arrêts obligatoires', { min: 0, indice: '0' })),
      aide("S'arrêter sans rien faire compte comme un arrêt.")].filter(Boolean));
  };
  dessiner();
  return carte('Format', zone);
}

function ecranCourse() {
  const c = course();
  const puits = puitsPour(D.puits, c.piste, c.layout);
  const sourcePuits = puits.valeur !== null
    ? `Puits vide = ${fr(puits.valeur, 1)} s, réglé dans Réglages pour ${puits.source === 'layout' ? 'ce tracé' : 'cette piste'}.`
    : 'Puits vide = 0 s ; un temps par piste se règle dans Réglages.';
  return [
    cartePiste(c),
    carteFormat(c),
    carte('Arrêt aux puits',
      h('div', { class: 'trois' },
        champ(c, 'pertePuits', 'Puits', null, { unite: 's', indice: puits.valeur !== null ? fr(puits.valeur, 1) : '' }),
        champ(c, 'tempsPneus', '4 pneus', null, { unite: 's' }),
        champ(c, 'ravitaillement', 'Essence', null, { unite: '%/s' })),
      aide('Puits = tour avec arrêt − tour normal.',
        `Sans rien changer ni mettre d'essence. ${sourcePuits} Essence = vitesse du plein : chronomètre un plein, % ajoutés ÷ secondes. À chaque arrêt : essence, pneus, les deux (les durées s'additionnent) ou rien.`)),
    carte('Limites',
      h('div', { class: 'trois' },
        champ(c, 'seuilPneu', 'Usure minimale', null, { unite: '%' }),
        champ(c, 'margeEssence', "Marge d'essence", null, { unite: '%' }),
        champ(c, 'essenceDepart', 'Essence au départ', null, { unite: '%' })),
      aide('Usure minimale : sur le pneu le plus usé.', "Changer les pneus avant d'arriver sous ce %. Marge d'essence : ce qui doit rester dans le réservoir à chaque arrêt et à l'arrivée."),
      champ(c, 'conso', 'Consommation par tour', 'Vide = calculée avec les relevés.', { unite: '%/tour', indice: consoAuto(c) ? fr(consoAuto(c), 2) : '' })),
    h('p', { class: 'pied' }, `GT7 Stratégie · ${VERSION}`),
  ];
}

async function exporter() {
  const nom = `gt7-strategie-${new Date().toISOString().slice(0, 10)}.json`;
  const P = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null;
  if (P?.Filesystem && P?.Share) {
    // App Android : la WebView ne télécharge pas les fichiers → fichier dans le cache, puis « Partager » (Drive, courriel…).
    try {
      const f = await P.Filesystem.writeFile({ path: nom, data: JSON.stringify(D, null, 1), directory: 'CACHE', encoding: 'utf8' });
      await P.Share.share({ title: nom, files: [f.uri] });
    } catch (e) { if (!/cancel/i.test(e?.message || '')) toast(`Export impossible : ${e?.message || e}`); }
    return;
  }
  const blob = new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: nom });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function importer() {
  const f = h('input', { type: 'file', accept: '.json,application/json', onchange: async () => {
    try {
      const d = JSON.parse(await f.files[0].text());
      if (d.format !== 'gt7-strategie' || !Array.isArray(d.courses)) throw new Error('format');
      // Ajoute les courses du fichier (une course déjà là avec le même identifiant est remplacée).
      for (const c of reparer(d).courses) { D.courses = D.courses.filter(x => x.id !== c.id); D.courses.push(c); }
      fusionnerReglages(D, d);
      D.active = d.courses[0].id; enregistrer(); resultats = null; tout(); toast(`${d.courses.length} course(s) importée(s)`);
    } catch { alert("Ce fichier n'est pas une sauvegarde de GT7 Stratégie."); }
  } });
  f.click();
}

// ---------- Écran Réglages : temps perdu aux puits, par piste et par tracé ----------

const sansAccent = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let ajoutOuvert = false;
function ecranParametres() {
  const c = course();
  const pistes = listePistes(D.perso);
  const rester = () => { const y = window.scrollY; tout(); window.scrollTo(0, y); };

  // cle null = toute la piste ; sinon l'identifiant du tracé
  const ecrirePuits = (pisteId, cle, valeur) => {
    const e = (D.puits[pisteId] ||= { tous: '', layouts: {} });
    e.layouts ||= {};
    if (cle === null) e.tous = valeur; else e.layouts[cle] = valeur;
    resultats = null; enregistrer();
  };
  const saisie = (valeur, indice, ecrire) => {
    const e = h('input', { type: 'text', inputmode: 'decimal', value: valeur ?? '', placeholder: indice,
      oninput: ev => { ecrire(ev.target.value); verifier(); } });
    const verifier = () => e.classList.toggle('invalide', e.value.trim() !== '' && lireNombre(e.value) === null);
    verifier();
    return e;
  };

  const cartePiste = p => {
    const e = D.puits[p.id] || {};
    const resume = h('span', { class: 'valeur' });
    const entreesTraces = [];
    const maj = () => {
      const t = lireNombre(D.puits[p.id]?.tous);
      const n = Object.values(D.puits[p.id]?.layouts || {}).filter(v => lireNombre(v) !== null).length;
      resume.textContent = [t !== null ? `${fr(t, 1)} s` : null, n ? `${n} tracé${n > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ') || '—';
      resume.classList.toggle('vide', t === null && !n);
      for (const x of entreesTraces) x.placeholder = t !== null ? fr(t, 1) : '–';
    };
    const tous = h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, p.layouts.length > 1 ? 'Toute la piste (tous les tracés)' : 'Temps perdu aux puits'),
      h('span', { class: 'saisie' }, saisie(e.tous, '25', v => { ecrirePuits(p.id, null, v); maj(); }), h('span', { class: 'unite' }, 's')));
    const traces = p.layouts.length > 1 ? p.layouts.map(l => {
      const entree = saisie(e.layouts?.[l.id], '–', v => { ecrirePuits(p.id, l.id, v); maj(); });
      entreesTraces.push(entree);
      return h('label', { class: 'ligne-puits' }, h('span', {}, l.nom), h('span', { class: 'saisie' }, entree, h('span', { class: 'unite' }, 's')));
    }) : [];
    maj();
    return h('details', { class: 'piste', open: p.id === c.piste },
      h('summary', {}, h('span', {}, p.nom), resume),
      tous,
      traces.length ? aide('Tracé vide = temps de la piste.') : null,
      ...traces);
  };

  const liste = h('div', {});
  const dessinerListe = filtre => {
    const f = sansAccent(filtre.trim());
    const vues = pistes.filter(p => !f || sansAccent(p.nom).includes(f));
    liste.replaceChildren(...(vues.length ? vues.map(cartePiste) : [h('p', { class: 'aide' }, 'Aucune piste ne correspond.')]));
  };
  dessinerListe('');
  const recherche = h('label', { class: 'recherche' }, icone('loupe'),
    h('input', { type: 'search', placeholder: 'Chercher une piste…', 'aria-label': 'Chercher une piste', oninput: e => dessinerListe(e.target.value) }));

  // Compléter la liste : une piste ou un tracé qui manque.
  const nomPiste = h('input', { type: 'text', placeholder: 'Nom de la piste', 'aria-label': 'Nom de la piste à ajouter' });
  const choixPisteAjout = h('select', { 'aria-label': 'Piste du tracé à ajouter' }, pistes.map(p => h('option', { value: p.id, selected: p.id === c.piste }, p.nom)));
  const nomTrace = h('input', { type: 'text', placeholder: 'Nom du tracé', 'aria-label': 'Nom du tracé à ajouter' });
  const ajouterPiste = () => {
    const nom = nomPiste.value.trim();
    if (!nom) { toast('Écris le nom de la piste'); return; }
    if (pistes.some(p => sansAccent(p.nom) === sansAccent(nom))) { toast('Cette piste existe déjà'); return; }
    D.perso.pistes.push({ id: id(), nom }); enregistrer(); rester(); toast('Piste ajoutée');
  };
  const ajouterTrace = () => {
    const nom = nomTrace.value.trim(), p = pistes.find(x => x.id === choixPisteAjout.value);
    if (!p) return;
    if (!nom) { toast('Écris le nom du tracé'); return; }
    if (p.layouts.some(l => sansAccent(l.nom) === sansAccent(nom))) { toast('Ce tracé existe déjà'); return; }
    (D.perso.layouts[p.id] ||= []).push({ id: id(), nom }); enregistrer(); rester(); toast('Tracé ajouté');
  };
  const nomDe = pid => pistes.find(p => p.id === pid)?.nom || '?';
  const siens = [
    ...D.perso.pistes.map(p => ({ texte: `${p.nom} (piste ajoutée)`, retirer: () => {
      D.perso.pistes = D.perso.pistes.filter(x => x.id !== p.id); delete D.perso.layouts[p.id]; delete D.puits[p.id]; } })),
    ...Object.entries(D.perso.layouts).flatMap(([pid, ls]) => ls.map(l => ({ texte: `${nomDe(pid)} : ${l.nom}`, retirer: () => {
      D.perso.layouts[pid] = ls.filter(x => x.id !== l.id); if (D.puits[pid]?.layouts) delete D.puits[pid].layouts[l.id]; } }))),
  ];

  return [
    carte('Mode course',
      h('label', { class: 'etiquette', for: 'ip-ps5' }, 'Adresse IP de la PS5'),
      h('input', { id: 'ip-ps5', type: 'text', inputmode: 'decimal', placeholder: '192.168.1.50', value: D.modeCourse.ip || '',
        onchange: e => { D.modeCourse.ip = e.target.value.trim(); enregistrer(); } }),
      aide('PS5 › Paramètres › Réseau › État de la connexion.', "Le téléphone et la PS5 doivent être sur le même Wi-Fi. L'app reçoit de la PS5 le tour en cours, les temps, l'essence et la température des pneus (pas l'usure : caméra ou bouton « Usure »)."),
      ligneReglage('Proposer une autre stratégie si plus rapide de', compteur({ valeur: D.modeCourse.seuil, lire: lireNombre, min: 0, pas: 1, unite: 's',
        indice: REGLAGES_MODE.seuil, etiquette: 'Seuil de changement de stratégie', ecrire: v => { D.modeCourse.seuil = v; enregistrer(); } })),
      h('span', { class: 'etiquette' }, 'Stratégie plus rapide'),
      segments(D.modeCourse, 'proposition', [['demander', 'Demander'], ['auto', 'Changer seul'], ['jamais', 'Jamais']], REGLAGES_MODE.proposition),
      aide('« Changer seul » : utile si le téléphone est loin de toi.', "Demander : grand écran jaune CHANGER / Garder pendant 1 minute. Changer seul : l'app prend la stratégie plus rapide sans rien demander. Jamais : elle garde ta stratégie (sauf si elle devient impossible)."),
      h('span', { class: 'etiquette' }, 'Annonces vocales'),
      segments(D.modeCourse, 'voix', [['non', 'Éteintes'], ['oui', 'Allumées']], REGLAGES_MODE.voix),
      aide('PUITS et changements de stratégie dits à voix haute.', 'La voix sort par le haut-parleur du téléphone ou par les écouteurs branchés sur le téléphone.'),
      h('span', { class: 'etiquette' }, 'Température des pneus'),
      segments(D.modeCourse, 'temp', [['oui', 'Afficher'], ['non', 'Cacher']], REGLAGES_MODE.temp),
      ligneReglage('Froid sous', compteur({ valeur: D.modeCourse.froid, lire: lireNombre, pas: 1, unite: '°', indice: REGLAGES_MODE.froid,
        etiquette: 'Froid sous', ecrire: v => { D.modeCourse.froid = v; enregistrer(); } })),
      ligneReglage('Trop chaud au-dessus de', compteur({ valeur: D.modeCourse.chaud, lire: lireNombre, pas: 1, unite: '°', indice: REGLAGES_MODE.chaud,
        etiquette: 'Trop chaud au-dessus de', ecrire: v => { D.modeCourse.chaud = v; enregistrer(); } })),
      h('span', { class: 'etiquette' }, 'Caméra sur les barres : une mesure toutes les'),
      segments(D.modeCourse, 'intervalle', [['10', '10 s'], ['15', '15 s'], ['30', '30 s']], REGLAGES_MODE.intervalle),
      aide('Un 2e téléphone peut servir de caméra.', 'Installe l’app sur un 2e téléphone, choisis « Caméra » au départ du mode course et pose-le face à la télé, zoomé sur les 4 barres des pneus. Il trouve les barres seul (rien à placer). Sur le Pilote, le bouton « Caméra » montre son image et permet de corriger les lignes vertes. Il envoie l’usure au téléphone Pilote par le Wi-Fi, sans rien taper. Si ton routeur bloque cet envoi, tape ci-dessous, sur le téléphone Caméra, l’adresse du Pilote.'),
      h('details', { class: 'avance' }, h('summary', {}, 'Avancé'),
        h('label', { class: 'etiquette', for: 'ip-pilote' }, 'Téléphone Caméra : adresse du téléphone Pilote (facultatif)'),
        h('input', { id: 'ip-pilote', type: 'text', inputmode: 'decimal', placeholder: 'trouvé tout seul', value: D.modeCourse.ipPilote || '',
          onchange: e => { D.modeCourse.ipPilote = e.target.value.trim(); enregistrer(); } }),
        adresseTelephone(),
        ligneReglage('Adoucissement de la température', compteur({ valeur: D.modeCourse.adoucir, lire: lireNombre, min: 0, max: 10, pas: 1, unite: 's',
          indice: REGLAGES_MODE.adoucir, etiquette: 'Adoucissement', ecrire: v => { D.modeCourse.adoucir = v; enregistrer(); } })),
        h('p', { class: 'aide' }, '0 s = valeur brute, qui bouge à chaque freinage ; 3 s = conseillé ; 5 à 10 s = très calme, mais un vrai réchauffement apparaît plus lentement.'),
        ligneReglage('Écart avant de changer de couleur', compteur({ valeur: D.modeCourse.ecart, lire: lireNombre, min: 0, max: 5, pas: 1, unite: '°',
          indice: REGLAGES_MODE.ecart, etiquette: 'Écart de couleur', ecrire: v => { D.modeCourse.ecart = v; enregistrer(); } })),
        h('p', { class: 'aide' }, 'Une case passe au rouge seulement à cet écart au-dessus de la limite, et revient au vert à cet écart en dessous : la couleur ne clignote pas.')),
      aide('Le mode course se lance depuis l’onglet Stratégie.', "La stratégie est recalculée à chaque tour. Écran rouge PUITS pendant le tour où il faut rentrer.")),
    carteEconomie(),
    recherche,
    carte('Temps perdu aux puits',
      aide('Tour avec arrêt − tour normal, sans rien changer.',
        "Le temps d'une piste vaut pour tous ses tracés ; un temps tapé sur un tracé ne change que lui. Dans l'écran Course, la case « Puits » reprend ce temps quand elle est vide."),
      liste),
    cartePartage(),
    carte('Sauvegarde',
      aide('Les données restent dans ce navigateur.', 'Exporter fait un fichier pour les garder ou les copier sur un autre appareil ; Importer ajoute les courses et réglages de ce fichier.'),
      h('div', { class: 'boutons' },
        h('button', { onclick: exporter }, libelle('exporter', 'Exporter')),
        h('button', { onclick: importer }, libelle('importer', 'Importer')),
        h('button', { class: 'discret', onclick: () => { const e = courseExemple(); D.courses.push(e); D.active = e.id; enregistrer(); onglet = 'course'; tout(); toast("Course d'exemple ajoutée"); } }, "Ajouter l'exemple"))),
    h('details', { class: 'carte ajout-piste', open: ajoutOuvert, ontoggle: e => { ajoutOuvert = e.target.open; } },
      h('summary', {}, libelle('plus', 'Ajouter une piste ou un tracé')),
      h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Ajouter une piste'), nomPiste),
      h('div', { class: 'boutons' }, h('button', { onclick: ajouterPiste }, libelle('plus', 'Ajouter la piste'))),
      h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Ajouter un tracé à une piste'), choixPisteAjout),
      h('label', { class: 'champ' }, nomTrace),
      h('div', { class: 'boutons' }, h('button', { onclick: ajouterTrace }, libelle('plus', 'Ajouter le tracé'))),
      siens.length ? h('ul', { class: 'resume-gommes' }, siens.map(x => h('li', {}, h('span', { class: 'texte' }, x.texte),
        h('button', { class: 'retirer', 'aria-label': `Retirer ${x.texte}`, title: 'Retirer',
          onclick: () => { if (!confirm(`Retirer « ${x.texte} » ?`)) return; x.retirer(); enregistrer(); rester(); } }, icone('fermer'))))) : null),
    h('p', { class: 'pied' }, `GT7 Stratégie · ${VERSION}`),
  ];
}

// ---------- Écran Relevés ----------

const PNEUS = ['AvG', 'AvD', 'ArG', 'ArD'];

function ecranReleves() {
  const c = course();
  const zoneAnalyse = h('div', {});
  let attente;
  const rafraichir = () => { clearTimeout(attente); attente = setTimeout(() => zoneAnalyse.replaceChildren(...blocAnalyse(c)), 250); };
  zoneAnalyse.append(...blocAnalyse(c));

  const cartes = c.relais.map(r => carteRelais(c, r, rafraichir));
  return [
    h('p', { class: 'explication' }, 'Un relais = des tours sur les mêmes pneus. ',
      h('b', {}, 'Tour 0'), ' = départ, pneus neufs. Usure et essence = ce qui reste ', h('b', {}, 'à la fin'),
      ' du tour. Coche ', h('b', {}, 'Excl.'), " pour un tour gâché (départ arrêté, trafic, sortie) : son temps n'est pas utilisé."),
    h('div', { class: 'boutons' }, boutonLectureMultiple(c, enregistrer, () => { resultats = null; tout(); })),
    ...cartes,
    h('div', { class: 'boutons' }, h('button', { class: 'ajout', onclick: () => {
      c.relais.push({ id: id(), gomme: c.relais.at(-1)?.gomme || 'RM', note: '', lignes: [
        { tour: '0', temps: '', essence: '100', usure: ['100', '100', '100', '100'], exclu: false }] });
      enregistrer(); tout(); window.scrollTo(0, document.body.scrollHeight);
    } }, libelle('plus', 'Nouveau relais'))),
    h('div', { class: 'titre-section' }, 'Ce que disent les relevés'),
    zoneAnalyse,
  ];
}

function carteRelais(c, r, rafraichir) {
  const lignes = h('tbody', {});
  const dessinerLignes = () => lignes.replaceChildren(...r.lignes.map((l, i) => ligneReleve(c, r, l, i, rafraichir, dessinerLignes)));
  dessinerLignes();
  const puce = h('span', {}, pastille(r.gomme, 'grande'));
  const sousTitre = h('div', { class: 'sous-titre-relais' });
  const majTete = () => { puce.replaceChildren(pastille(r.gomme, 'grande')); sousTitre.replaceChildren(...resumeRelais(c, r)); };
  majTete();
  const avant = rafraichir;
  rafraichir = () => { majTete(); avant(); };
  return h('section', { class: 'carte relais' },
    h('div', { class: 'tete-relais' }, puce,
      h('select', { class: 'gomme', 'aria-label': 'Gomme du relais', onchange: e => { r.gomme = e.target.value; enregistrer(); rafraichir(); } },
        GOMMES.map(g => h('option', { value: g.code, selected: g.code === r.gomme }, `${g.code} · ${g.nom}`))),
      h('button', { class: 'icone', title: 'Supprimer ce relais', 'aria-label': 'Supprimer ce relais', onclick: () => {
        if (!confirm('Supprimer ce relais et ses tours ?')) return;
        c.relais = c.relais.filter(x => x !== r); enregistrer(); tout();
      } }, icone('poubelle'))),
    sousTitre,
    h('input', { type: 'text', class: 'note', placeholder: 'Note (date, réglages…)', value: r.note || '', oninput: e => { r.note = e.target.value; enregistrer(); } }),
    h('label', { class: 'case case-economie' }, h('input', { type: 'checkbox', checked: !!r.economie,
      onchange: e => { r.economie = e.target.checked; enregistrer(); rafraichir(); } }), ' Relais roulé en économie (plus doucement)'),
    h('div', { class: 'defile' }, h('table', { class: 'releves' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Tour'), h('th', {}, 'Temps'), h('th', {}, 'Ess. %'),
        PNEUS.map(p => h('th', {}, p)), h('th', {}, 'Excl.'), h('th', {}))),
      lignes)),
    h('div', { class: 'boutons' }, h('button', { onclick: () => {
      const dernier = lireNombre(r.lignes.at(-1)?.tour);
      r.lignes.push({ tour: String(dernier === null ? 0 : dernier + 1), temps: '', essence: '', usure: ['', '', '', ''], exclu: false });
      enregistrer(); dessinerLignes(); rafraichir();
      lignes.lastElementChild?.querySelectorAll('input')[1]?.focus();
    } }, libelle('plus', 'Tour')),
    boutonLecture(r, enregistrer, () => { dessinerLignes(); rafraichir(); })));
}

// Sous l'en-tête d'un relais : tours mesurés et pneu le plus usé au dernier relevé (barre verte, jaune près du seuil, rouge en dessous).
function resumeRelais(c, r) {
  const mesures = r.lignes.filter(l => !l.exclu && lireTemps(l.temps) !== null).length;
  const tours = r.lignes.map(l => lireNombre(l.tour)).filter(x => x !== null);
  const derniere = [...r.lignes].reverse().find(l => l.usure.some(u => lireNombre(u) !== null) && lireNombre(l.tour) > 0);
  const pire = derniere ? Math.min(...derniere.usure.map(lireNombre).filter(x => x !== null)) : null;
  const seuil = lireNombre(c.seuilPneu) ?? 0;
  const texte = `${tours.length ? `Jusqu'au tour ${Math.max(...tours)}` : 'Aucun tour'} · ${mesures} temps mesuré${mesures > 1 ? 's' : ''}`;
  if (pire === null) return [h('span', {}, texte)];
  const niveau = pire <= seuil ? ' bas' : pire <= seuil + 20 ? ' moyen' : '';
  return [h('span', {}, texte), h('span', { class: 'barre-usure' + niveau, title: `Pneu le plus usé : ${fr(pire, 0)} %` },
    h('span', { style: `width:${Math.max(0, Math.min(100, pire))}%` })), h('span', {}, `${fr(pire, 0)} %`)];
}

function ligneReleve(c, r, l, i, rafraichir, redessiner) {
  const cellule = (valeur, ecrire, classe, lire = lireNombre) => {
    const e = h('input', { type: 'text', inputmode: 'decimal', class: classe, value: valeur ?? '',
      oninput: ev => { ecrire(ev.target.value); enregistrer(); marquer(); rafraichir(); } });
    const marquer = () => e.classList.toggle('invalide', e.value.trim() !== '' && lire(e.value) === null);
    marquer();
    return h('td', {}, e);
  };
  return h('tr', { class: l.exclu ? 'exclu' : '' },
    cellule(l.tour, v => (l.tour = v), 'c-tour'),
    cellule(l.temps, v => (l.temps = v), 'c-temps', lireTemps),
    cellule(l.essence, v => (l.essence = v), 'c-pc'),
    l.usure.map((u, k) => cellule(u, v => (l.usure[k] = v), 'c-pc')),
    h('td', {}, h('input', { type: 'checkbox', checked: !!l.exclu, 'aria-label': 'Exclure ce temps',
      onchange: e => { l.exclu = e.target.checked; e.target.closest('tr').classList.toggle('exclu', l.exclu); enregistrer(); rafraichir(); } })),
    h('td', {}, h('button', { class: 'icone petit', title: 'Supprimer ce tour', 'aria-label': 'Supprimer ce tour',
      onclick: () => { r.lignes.splice(i, 1); enregistrer(); redessiner(); rafraichir(); } }, icone('fermer'))));
}

// Ligne « Rythme économie » sous l'analyse : effet mesuré sur les relais « économie », ou ce qu'il faudrait pour le mesurer.
function ligneEconomie(c) {
  const a = effetAppris(c);
  const doux = c.relais.filter(r => r.economie).length;
  if (a) return h('p', { class: 'ligne-essence' }, h('span', { class: 'etiquette' }, 'Rythme économie, mesuré'),
    h('span', {}, h('b', {}, `${fr(a.lent, 1)} s/tour plus lent`), ' → ',
      a.usure !== null ? `usure −${fr(a.usure * a.lent * 100, 0)} %` : 'usure ?', ', ',
      a.essence !== null ? `essence −${fr(a.essence * a.lent * 100, 0)} %` : 'essence ?'));
  if (!doux) return null;
  return h('p', { class: 'aide' }, 'Rythme économie : pas encore mesurable. Il faut, pour la même gomme, un relais normal et un relais « économie » plus lent, avec des temps, l’usure et l’essence.');
}

// « Ce que disent les relevés » : une carte par gomme (temps neuf, puis tient / usure / perte), essence à part.
function blocAnalyse(c) {
  const a = analyses(c);
  const seuil = lireNombre(c.seuilPneu) ?? 0;
  const codes = Object.keys(a);
  if (!codes.length) return [h('p', { class: 'aide' }, 'Aucun relevé.')];
  const conso = consoAuto(c);
  const chiffre = (valeur, texte) => h('div', { class: 'chiffre' }, h('b', {}, valeur), h('span', {}, texte));
  return [
    ...codes.map(g => {
      const x = a[g];
      const vie = vieMax(x.usure, seuil);
      return h('section', { class: 'carte gomme-releve' },
        h('div', { class: 'tete-gomme' }, pastille(g, 'grande', false, nomGomme(g)),
          h('span', { class: 'nom-gomme' }, nomGomme(g), h('span', { class: 'aide' }, 'temps neuf')),
          h('span', { class: 'temps-neuf' }, x.tempsNeuf ? ecrireTemps(x.tempsNeuf) : '–')),
        h('div', { class: 'chiffres' },
          chiffre(Number.isFinite(vie) ? `${vie}` : '–', 'tours tenus'),
          chiffre(x.usure ? fr(x.usure) : '–', 'usure %/tour'),
          chiffre(x.perte === null ? '–' : fr(x.perte, 3), 'perte s/tour')),
        avertissement(x, g),
        x.notes.map(n => h('p', { class: 'note-analyse' }, n)));
    }),
    ligneEconomie(c),
    h('p', { class: 'ligne-essence' }, h('span', { class: 'etiquette' }, 'Essence, tous relais'),
      conso ? h('span', {}, h('b', {}, `${fr(conso, 2)} %/tour`), ` · environ ${Math.floor(100 / conso)} tours avec un plein`) : h('span', {}, 'inconnue')),
  ];
}

// ---------- Écran Stratégie (se recalcule tout seul) ----------

function ecranStrategie() {
  const c = course();
  const zone = h('div', {});
  let attente;
  const relancer = () => {
    clearTimeout(attente);
    attente = setTimeout(() => {
      const p = parametres(c);
      zone.classList.add('en-calcul');
      if (!resultats) zone.replaceChildren(h('p', { class: 'aide calcul' }, 'Calcul…'));
      calculer(p, r => {
        resultats = { ...r, p }; ouverte = 0;
        zone.classList.remove('en-calcul');
        zone.replaceChildren(blocResultats(c));
      });
    }, 300);
  };
  relancer();
  const boutonDirect = h('button', { class: 'principal mode-course-bouton', onclick: () => ouvrirModeCourse({
    c, D, strategies: resultats && !resultats.erreur ? resultats.strategies : [], params: () => parametres(c, c.gommesCourse || []), enregistrer, nouvelId: id,
    fini: () => { resultats = null; tout(); } }) }, 'Mode course (temps réel)');
  return [boutonDirect, carteValeurs(c, relancer), zone];
}

// Résumé en lecture seule de ce que le calcul utilise (refait à chaque correction à la main).
// ✕ d'une ligne : gomme avec relevés → laissée de côté (relevés gardés) ; gomme sans relevé → supprimée.
function retirerGomme(c, x) {
  if (x.sansReleve) { delete c.manuels[x.code]; c.exclues = c.exclues.filter(g => g !== x.code); }
  else if (!c.exclues.includes(x.code)) c.exclues.push(x.code);
  enregistrer(); tout();
}
function remettreGomme(c, code) { c.exclues = c.exclues.filter(g => g !== code); enregistrer(); tout(); }

function resumeValeurs(c) {
  const a = analyses(c);
  const seuil = lireNombre(c.seuilPneu) ?? 0;
  const tous = valeurs(c);
  const v = tous.filter(x => x.choisie);
  const deCote = tous.filter(x => !x.choisie);
  const conso = lireNombre(c.conso) ?? consoAuto(c);
  return h('div', {},
    v.length ? h('ul', { class: 'resume-gommes' }, v.map(x => {
      const vie = vieMax(x.usure, seuil);
      const modifie = !x.sansReleve && ['tempsNeuf', 'perte', 'usure'].some(k => String(x.m[k] ?? '').trim() !== '');
      const n = a[x.code]?.nTemps ?? 0;
      return h('li', {}, pastille(x.code, '', false, nomGomme(x.code)),
        h('span', { class: 'texte' }, h('b', { title: nomGomme(x.code) }, nomGomme(x.code)), ' : ',
          x.tempsNeuf ? ecrireTemps(x.tempsNeuf) : 'temps ?', ' · ',
          Number.isFinite(vie) ? `tient ${vie} tours` : 'usure ?',
          h('span', { class: 'discret' }, x.sansReleve ? ' (sans relevé)' : ` (${n} tour${n > 1 ? 's' : ''} mesuré${n > 1 ? 's' : ''})`),
          x.aCompleter ? h('span', { class: 'etiquette-completer' }, 'à compléter') : null,
          modifie ? h('span', { class: 'etiquette-modifie' }, 'modifié') : null),
        h('button', { class: 'retirer', 'aria-label': `Retirer ${x.code}`,
          title: x.sansReleve ? 'Supprimer cette gomme' : 'Laisser cette gomme de côté (relevés gardés)',
          onclick: () => retirerGomme(c, x) }, icone('fermer')));
    })) : h('p', { class: 'aide' }, 'Aucune gomme : entre des tours dans Relevés.'),
    deCote.length ? h('p', { class: 'aide de-cote' }, 'Laissées de côté : ',
      deCote.map(x => h('span', { class: 'gomme-de-cote' }, h('b', {}, x.code),
        h('button', { class: 'lien', onclick: () => remettreGomme(c, x.code) }, 'remettre')))) : null,
    h('p', { class: 'aide' }, conso ? `Essence : ${fr(conso, 2)} % par tour${lireNombre(c.conso) !== null ? ' (modifié)' : ''}.` : 'Essence par tour : inconnue.'));
}

const remplir = (el, ...enfants) => { for (const e of enfants.flat()) if (e) el.append(e); return el; };

// « Corriger à la main » : ouvert si l'utilisateur l'a ouvert, ou tant qu'une gomme sans relevé est à compléter.
let corrigerOuvert = false;

function carteValeurs(c, relancerCalcul) {
  const tous = valeurs(c);
  const v = tous.filter(x => x.choisie);
  const a = analyses(c);
  const seuil = lireNombre(c.seuilPneu) ?? 0;
  const manquantes = GOMMES.filter(g => !tous.some(x => x.code === g.code));
  const resume = h('div', {}, resumeValeurs(c));
  const doitRester = () => valeurs(c).some(x => x.choisie && x.aCompleter);
  const titreCorriger = () => doitRester() ? 'Corriger à la main : valeurs à compléter' : 'Corriger à la main (facultatif)';
  const sommaire = h('summary', {}, titreCorriger());
  const relancer = () => { resume.replaceChildren(resumeValeurs(c)); sommaire.textContent = titreCorriger(); relancerCalcul(); };
  const details = h('details', { class: 'corriger', ontoggle: () => {
    if (doitRester()) { details.open = true; return; } // il manque des valeurs : on garde ouvert
    corrigerOuvert = details.open;
  } });
  details.open = corrigerOuvert || doitRester();
  const entree = (g, cle, auto, lire) => {
    const e = h('input', { type: 'text', inputmode: 'decimal', value: c.manuels[g]?.[cle] ?? '', placeholder: auto,
      oninput: ev => {
        (c.manuels[g] ||= {})[cle] = ev.target.value; enregistrer();
        e.classList.toggle('invalide', ev.target.value.trim() !== '' && lire(ev.target.value) === null);
        relancer();
      } });
    return e;
  };
  const longueurTxt = c.mode === 'duree' ? `${c.duree || '?'} min` : `${c.tours || '?'} tours`;
  const regles = [longueurTxt,
    Number(c.gommesMin) > 1 ? `${c.gommesMin} gommes obligatoires` : null,
    Number(c.arretsMin) > 0 ? `${c.arretsMin} arrêt${Number(c.arretsMin) > 1 ? 's' : ''} obligatoire${Number(c.arretsMin) > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ');
  return carte('Ce que le calcul utilise',
    h('p', { class: 'regles' }, regles, h('button', { class: 'lien', onclick: () => { onglet = 'course'; tout(); } }, 'modifier')),
    resume,
    v.map(x => (!x.sansReleve && !c.manuels[x.code]?.tempsNeuf ? avertissement(a[x.code], x.code) : null)),
    remplir(details,
    sommaire,
    h('p', { class: 'aide' }, 'Gomme avec relevés : rien à remplir, la valeur en gris vient des relevés ; tape une valeur pour la remplacer (vide = revenir aux relevés). Gomme sans relevé : tape au moins le temps neuf et l\'usure par tour (perte vide = 0), sinon elle n\'est pas utilisée.'),
    h('div', { class: 'defile' }, h('table', { class: 'valeurs' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Gomme'), h('th', {}, 'Temps neuf'), h('th', {}, 'Perte s/tour'), h('th', {}, 'Usure %/tour'), h('th', {}, 'Tient'))),
      h('tbody', {}, v.map(x => {
        const vie = vieMax(x.usure, seuil);
        return h('tr', {},
          h('td', { title: nomGomme(x.code) }, h('b', {}, x.code)),
          h('td', {}, entree(x.code, 'tempsNeuf', x.auto.tempsNeuf ? ecrireTemps(x.auto.tempsNeuf) : 'm:ss.mmm', lireTemps)),
          h('td', {}, entree(x.code, 'perte', x.auto.perte === null || x.auto.perte === undefined ? '' : fr(x.auto.perte, 3), lireNombre)),
          h('td', {}, entree(x.code, 'usure', x.auto.usure ? fr(x.auto.usure, 2) : '', lireNombre)),
          h('td', { class: 'nombre' }, Number.isFinite(vie) ? `${vie} t.` : '–'));
      })))),
    manquantes.length ? h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Ajouter une gomme sans relevé'),
      h('select', { onchange: e => { if (!e.target.value) return; c.manuels[e.target.value] = { tempsNeuf: '', perte: '', usure: '' }; enregistrer(); tout(); } },
        h('option', { value: '' }, '—'), manquantes.map(g => h('option', { value: g.code }, `${g.code} · ${g.nom}`)))) : null,
    champ(c, 'conso', 'Essence par tour', 'Vide = calculée avec les relevés.', { unite: '%', indice: consoAuto(c) ? fr(consoAuto(c), 2) : '', apres: relancer })));
}

// « Même chose dans un autre ordre : RM → RS → RS (même temps) » (autres ordres du même groupe à moins de 2 s).
function ligneAutresOrdres(st) {
  const v = autresOrdres(st).slice(0, 3);
  if (!v.length) return null;
  return h('span', { class: 'autre-ordre' }, 'Même chose dans un autre ordre : ',
    v.flatMap((x, k) => [k ? ' ; ' : '', h('b', {}, x.texte), x.plus < 0.05 ? ' (même temps)' : ` (+${fr(x.plus, 1)} s)`]));
}
// Relais roulés plus doucement et tampon : jusqu'où ces tours peuvent coûter avant qu'une stratégie avec plus d'arrêts
// redevienne aussi rapide.
function ligneTampon(st, liste) {
  const doux = st.relais.filter(r => r.rythme > 0);
  if (!doux.length) return null;
  const tours = doux.reduce((a, r) => a + r.tours, 0);
  const t = tampon(st, liste);
  const quoi = `Économie : ${fr(doux.reduce((a, r) => a + r.rythme * r.tours, 0) / tours, 1)} s/tour plus lent sur ${tours} tour${tours > 1 ? 's' : ''}`;
  if (!t || !(t.max > 0)) return h('span', { class: 'tampon' }, `${quoi}.`);
  return h('span', { class: 'tampon' }, `${quoi}. ` , h('b', {}, `Tampon : ${fr(t.max, 1)} s/tour`),
    ` : tant que ces tours ne coûtent pas plus, c'est aussi rapide que ${t.arrets} arrêts.`);
}
const texteArrets = st => `${st.arrets.length} arrêt${st.arrets.length > 1 ? 's' : ''}` +
  (st.arrets.length ? ' : fin du tour ' + st.plages.map(([a, b]) => (a === b ? `${a}` : `${a} à ${b}`)).join(', ') : '');

// Barre des relais : un morceau par relais, de la couleur de sa gomme (pointillés = mêmes pneus), largeur = nombre de tours.
function barreRelais(st) {
  const N = st.relais.at(-1).fin;
  return h('div', {},
    h('div', { class: 'barre-relais', role: 'img', 'aria-label': resumeStrategie(st) },
      st.relais.map(r => h('span', { class: `${classeGomme(r.gomme)}${r.neuf ? '' : ' memes'}${r.rythme ? ' doux' : ''}`, style: `flex:${r.tours}`,
        title: `${nomGomme(r.gomme)} · tours ${r.debut} à ${r.fin}${r.rythme ? ` · ${fr(r.rythme, 1)} s/tour plus lent` : ''}` },
        `${r.neuf ? '' : '= '}${r.gomme} · ${r.tours}${r.rythme ? ' · doux' : ''}`))),
    h('div', { class: 'reperes' }, h('span', { class: 'debut' }, 'T1'),
      st.arrets.map(a => h('span', { class: 'arret-rep', style: `left:${(a.tour / N) * 100}%` }, `${a.tour}`)),
      h('span', { class: 'fin' }, `T${N}`)));
}

function blocResultats(c) {
  const r = resultats;
  if (r.erreur) return carte(null, h('p', { class: 'erreur avertissement' }, r.erreur));
  const meilleur = r.strategies[0].total;
  const enDuree = r.p.mode === 'duree';
  const ouvrir = i => {
    ouverte = ouverte === i ? -1 : i;
    document.querySelectorAll('.strategie').forEach((el, k) => {
      el.classList.toggle('ouverte', k === ouverte);
      el.querySelector('.detail').replaceChildren(...(k === ouverte ? detailStrategie(r.strategies[k], r.p) : []));
      const b = el.querySelector('[aria-expanded]'); if (b) b.setAttribute('aria-expanded', String(k === ouverte));
      const t = el.querySelector('.ouvrir-detail'); if (t) t.textContent = k === ouverte ? 'Cacher le détail' : 'Voir le détail tour par tour';
    });
  };
  const liste = r.strategies.map((st, i) => {
    const detail = h('div', { class: 'detail' });
    if (i === ouverte) detail.append(...detailStrategie(st, r.p));
    if (i === 0) {
      return h('section', { class: 'carte strategie meilleure' + (i === ouverte ? ' ouverte' : '') },
        h('div', { class: 'vedette' },
          h('div', { class: 'ligne' }, h('span', { class: 'etiquette-vedette' }, 'Meilleure stratégie'),
            h('span', { class: 'aide' }, `${st.arrets.length} arrêt${st.arrets.length > 1 ? 's' : ''}`)),
          h('div', { class: 'total' }, ecrireTemps(st.total, 1)),
          barreRelais(st),
          h('div', { class: 'arrets-txt' }, st.arrets.length ? texteArrets(st) : 'Sans arrêt'),
          ligneTampon(st, r.strategies),
          ligneAutresOrdres(st)),
        h('button', { class: 'ouvrir-detail', 'aria-expanded': String(i === ouverte), onclick: () => ouvrir(i) },
          i === ouverte ? 'Cacher le détail' : 'Voir le détail tour par tour'),
        detail);
    }
    return h('section', { class: 'carte strategie' + (i === ouverte ? ' ouverte' : '') },
      h('button', { class: 'tete-strategie', onclick: () => ouvrir(i), 'aria-expanded': String(i === ouverte) },
        h('span', { class: 'rang' }, `${i + 1}`),
        h('span', { class: 'resume' },
          h('span', { class: 'pastilles', title: resumeStrategie(st) }, st.relais.map(x => pastille(x.gomme, 'petite', !x.neuf))),
          h('span', { class: 'aide' }, texteArrets(st)),
          ligneTampon(st, r.strategies),
          ligneAutresOrdres(st)),
        h('span', { class: 'temps' }, `+${fr(st.total - meilleur, 1)} s`, h('span', { class: 'ecart' }, ecrireTemps(st.total, 1)))),
      detail);
  });
  return h('div', {},
    enDuree ? h('p', { class: 'bandeau' }, `En ${fr(r.p.duree, 0)} min : ${r.tours} tours. Le compteur arrive à 0 pendant le ${r.tours}e tour.`) : null,
    liste[0],
    liste.length > 1 ? h('div', { class: 'titre-section' }, 'Autres choix, vraiment différents') : null,
    ...liste.slice(1),
    h('p', { class: 'aide' }, `Temps total sans le départ arrêté ni le trafic. Une stratégie par groupe : mêmes trains de pneus et même nombre d'arrêts, dans le meilleur ordre. ${r.evaluees.toLocaleString('fr-CA')} relais essayés en ${Math.round(r.ms)} ms.`,
      r.coupe ? ' Recherche arrêtée avant la fin (trop de possibilités) : le résultat peut ne pas être le meilleur.' : ''));
}

function texteArret(a) {
  const ess = a.essence > 0 ? `${fr(a.essence, 0)} % d'essence` : null;
  const pn = a.pneus ? `pneus ${a.pneus} neufs` : null;
  if (pn && ess) return `${pn}, puis +${ess}`;
  if (pn) return `${pn}, pas d'essence`;
  if (ess) return `+${ess}, on garde les pneus`;
  return 'arrêt obligatoire : rien à faire, on repart';
}

function detailStrategie(st, p) {
  const lignes = [];
  st.relais.forEach((r, i) => {
    if (i) {
      const a = st.arrets[i - 1];
      lignes.push(h('li', { class: 'arret' }, h('span', { class: 'puce' }, icone('arret')),
        h('span', {}, h('b', {}, `Arrêt fin du tour ${a.tour}`), ' : ', texteArret(a),
          h('span', { class: 'aide' }, ` (${fr(a.duree, 1)} s)`),
          st.plages[i - 1][1] > st.plages[i - 1][0]
            ? h('span', { class: 'aide bloc' }, `Même temps total si tu t'arrêtes à la fin d'un tour entre ${st.plages[i - 1][0]} et ${st.plages[i - 1][1]}.`) : null)));
    }
    lignes.push(h('li', { class: 'relais-li' }, h('span', { class: 'puce' }, pastille(r.gomme, '', !r.neuf)),
      h('span', {}, h('b', {}, `Tours ${r.debut} à ${r.fin}`), ` (${r.tours}) · ${nomGomme(r.gomme)}${r.neuf ? '' : ' (mêmes pneus)'}`,
        r.rythme ? h('b', { class: 'doux' }, ` · économie : ${fr(r.rythme, 1)} s/tour plus lent (vise ${ecrireTemps(r.g.tempsNeuf + r.g.perte * r.ageDebut)})`) : null,
        h('span', { class: 'aide' }, ` · fin : pneu ${fr(r.usureFin, 0)} %, essence ${fr(r.essenceFin, 0)} %`))));
  });
  return [h('ol', { class: 'etapes' }, lignes), graphique(st, p)];
}

// ---------- Graphique : temps au tour (haut) et usure / essence (bas), curseur commun ----------

function parTour(st, p) {
  const tours = [];
  for (const r of st.relais) {
    const g = r.g || p.gommes[r.gomme], conso = r.g?.conso ?? p.conso;
    const essDebut = r.essenceFin + conso * r.tours;
    for (let j = 0; j < r.tours; j++) {
      tours.push({ tour: r.debut + j, gomme: r.gomme, temps: g.tempsNeuf + g.perte * (r.ageDebut + j),
        usure: 100 - g.usure * (r.ageDebut + j + 1), essence: essDebut - conso * (j + 1) });
    }
  }
  return tours;
}

function graphique(st, p) {
  const T = parTour(st, p);
  const N = T.length;
  // Largeur proche de celle d'un téléphone : le texte garde à peu près sa taille réelle.
  const W = 360, G = 50, Dr = 58, A0 = 22, A1 = 120, B0 = 150, B1 = 250, H = 272;
  const x = t => G + ((t - 0.5) / N) * (W - G - Dr);
  let tmin = Math.min(...T.map(t => t.temps)), tmax = Math.max(...T.map(t => t.temps));
  if (tmax - tmin < 0.5) { const m = (tmax + tmin) / 2; tmin = m - 0.25; tmax = m + 0.25; }
  const pad = (tmax - tmin) * 0.1; tmin -= pad; tmax += pad;
  const yA = v => A1 - ((v - tmin) / (tmax - tmin)) * (A1 - A0);
  const yB = v => B1 - (Math.max(0, Math.min(100, v)) / 100) * (B1 - B0);

  const el = [];
  // Grille discrète
  for (const k of [0, 0.5, 1]) {
    const v = tmin + k * (tmax - tmin);
    el.push(s('line', { x1: G, x2: W - Dr, y1: yA(v), y2: yA(v), class: 'g-grille' }),
      s('text', { x: G - 6, y: yA(v) + 4, class: 'g-axe', 'text-anchor': 'end' }, ecrireTemps(v, 1)));
  }
  for (const v of [0, 50, 100]) {
    el.push(s('line', { x1: G, x2: W - Dr, y1: yB(v), y2: yB(v), class: 'g-grille' }),
      s('text', { x: G - 6, y: yB(v) + 4, class: 'g-axe', 'text-anchor': 'end' }, `${v} %`));
  }
  const seuil = p.seuilPneu;
  if (seuil > 0) el.push(s('line', { x1: G, x2: W - Dr, y1: yB(seuil), y2: yB(seuil), class: 'g-seuil' }));
  el.push(s('text', { x: G, y: 14, class: 'g-titre' }, 'Temps au tour'), s('text', { x: G, y: B0 - 8, class: 'g-titre' }, 'Ce qui reste (%)'));
  // Tours sur l'axe du bas
  const pas = Math.max(1, Math.ceil(N / 10));
  for (let t = 1; t <= N; t += pas) el.push(s('text', { x: x(t), y: H - 6, class: 'g-axe', 'text-anchor': 'middle' }, String(t)));
  // Arrêts
  for (const a of st.arrets) {
    const xa = x(a.tour + 0.5);
    el.push(s('line', { x1: xa, x2: xa, y1: A0 - 4, y2: B1, class: 'g-arret' }),
      s('text', { x: xa + 4, y: A0 + 6, class: 'g-axe' }, a.pneus || '='));
  }
  // Courbes, coupées à chaque arrêt
  const chemin = (y, cle) => st.relais.map(r => {
    const pts = T.filter(t => t.tour >= r.debut && t.tour <= r.fin);
    return 'M' + pts.map(t => `${x(t.tour).toFixed(1)},${y(t[cle]).toFixed(1)}`).join('L');
  }).join(' ');
  el.push(s('path', { d: chemin(yA, 'temps'), class: 'g-ligne s1' }),
    s('path', { d: chemin(yB, 'usure'), class: 'g-ligne s1' }),
    s('path', { d: chemin(yB, 'essence'), class: 'g-ligne s2' }));
  // Étiquettes au bout des lignes du bas (couleur = repère, texte = encre normale)
  const fin = T.at(-1);
  let yu = yB(fin.usure) + 4, ye = yB(fin.essence) + 4;
  if (Math.abs(yu - ye) < 13) { if (yu < ye) { yu -= 7; ye += 7; } else { yu += 7; ye -= 7; } }
  el.push(s('circle', { cx: W - Dr + 8, cy: yu - 4, r: 4, class: 'g-point s1' }), s('text', { x: W - Dr + 15, y: yu, class: 'g-etiq' }, 'Pneu'),
    s('circle', { cx: W - Dr + 8, cy: ye - 4, r: 4, class: 'g-point s2' }), s('text', { x: W - Dr + 15, y: ye, class: 'g-etiq' }, 'Essence'));

  // Curseur et bulle
  const curseur = s('line', { y1: A0 - 4, y2: B1, class: 'g-curseur', visibility: 'hidden' });
  const ptA = s('circle', { r: 4, class: 'g-point s1', visibility: 'hidden' });
  const ptU = s('circle', { r: 4, class: 'g-point s1', visibility: 'hidden' });
  const ptE = s('circle', { r: 4, class: 'g-point s2', visibility: 'hidden' });
  const zone = s('rect', { x: G, y: A0 - 4, width: W - G - Dr, height: B1 - A0 + 4, fill: 'transparent' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'graphique', role: 'img',
    'aria-label': `Temps au tour, usure du pneu le plus usé et essence, tour par tour, pour ${resumeStrategie(st)}` },
  ...el, curseur, ptA, ptU, ptE, zone);
  const bulle = h('div', { class: 'bulle', hidden: true });
  const montrer = ev => {
    const b = svg.getBoundingClientRect();
    const vx = ((ev.clientX - b.left) / b.width) * W;
    const t = Math.max(1, Math.min(N, Math.round(((vx - G) / (W - G - Dr)) * N + 0.5)));
    const d = T[t - 1], xt = x(t);
    for (const [pt, y] of [[ptA, yA(d.temps)], [ptU, yB(d.usure)], [ptE, yB(d.essence)]]) { pt.setAttribute('cx', xt); pt.setAttribute('cy', y); pt.setAttribute('visibility', 'visible'); }
    curseur.setAttribute('x1', xt); curseur.setAttribute('x2', xt); curseur.setAttribute('visibility', 'visible');
    bulle.replaceChildren(h('b', {}, `Tour ${t} · ${d.gomme}`), h('div', {}, ecrireTemps(d.temps)),
      h('div', {}, `Pneu ${fr(d.usure, 0)} %`), h('div', {}, `Essence ${fr(d.essence, 0)} %`));
    bulle.hidden = false;
    const gauche = ((xt / W) * b.width);
    bulle.style.left = `${gauche > b.width / 2 ? gauche - bulle.offsetWidth - 12 : gauche + 12}px`;
  };
  const cacher = () => { bulle.hidden = true; [curseur, ptA, ptU, ptE].forEach(e => e.setAttribute('visibility', 'hidden')); };
  zone.addEventListener('pointermove', montrer);
  zone.addEventListener('pointerdown', montrer);
  zone.addEventListener('pointerleave', cacher);
  return h('div', { class: 'cadre-graphique' }, svg, bulle);
}

// ---------- Partage entre téléphones (0.15.0, partage.js) ----------

let etatPartage = { texte: '', erreur: false };
let synchroEnCours = false, synchroRedemandee = false, minuteurSynchro = 0;
const occupe = () => !!document.querySelector('.mc, .fenetre-fond')
  || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
const heureCourte = d => d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
const MESSAGES_PARTAGE = { 'jeton-invalide': 'lien refusé par le serveur (invitation à refaire)', 'Failed to fetch': 'pas d’Internet' };

function planifierSynchro(delai = 2000) {
  if (!lireConfig()) return;
  clearTimeout(minuteurSynchro);
  minuteurSynchro = setTimeout(() => synchro(), delai);
}

async function synchro() {
  const cfg = lireConfig();
  if (!cfg) return;
  if (synchroEnCours) { synchroRedemandee = true; return; }
  synchroEnCours = true;
  // Pendant le mode course, une fenêtre ouverte ou une saisie : on envoie seulement (rien ne change sous les doigts).
  const lireAussi = !occupe();
  try {
    const { recus } = await synchroniser(D, cfg, { lireAussi });
    ecrireConfig(cfg);
    sauver(D);
    etatPartage = { texte: `Synchronisé à ${heureCourte(new Date())}`, erreur: false };
    if (recus) { resultats = null; if (!occupe()) tout(); }
  } catch (e) {
    ecrireConfig(cfg);
    const m = String(e?.message || e);
    etatPartage = { texte: 'En attente : ' + (MESSAGES_PARTAGE[m] || m), erreur: m === 'jeton-invalide' };
  } finally {
    synchroEnCours = false;
    document.querySelectorAll('.etat-partage').forEach(x => { x.textContent = etatPartage.texte; x.classList.toggle('erreur', etatPartage.erreur); });
    if (synchroRedemandee) { synchroRedemandee = false; planifierSynchro(500); }
  }
}

async function rejoindre(texte) {
  const inv = lireInvitation(texte);
  if (!inv) { toast('Ce n’est pas un lien de partage GT7 Stratégie'); return false; }
  try { await appeler(inv, 'ping'); }
  catch (e) { toast('Serveur injoignable : ' + (MESSAGES_PARTAGE[e.message] || e.message)); return false; }
  ecrireConfig({ ...inv, depuis: 0, meta: {}, premier: true });
  etatPartage = { texte: 'Première synchro…', erreur: false };
  await synchro();
  toast('Partage activé');
  tout();
  return true;
}

function fenetreColler() {
  const { corps, fermer } = fenetre('Coller le lien de partage');
  const zone = h('textarea', { rows: 4, placeholder: 'https://ramzar29.github.io/gt7-strategie/#partage=…', style: 'width:100%' });
  corps.append(h('p', {}, 'Colle ici le lien copié sur l’autre téléphone (Réglages › Partage › Copier le lien).'), zone,
    h('div', { class: 'boutons' }, h('button', { class: 'principal', onclick: async () => { if (await rejoindre(zone.value)) fermer(); } }, 'Rejoindre')));
}

async function fenetreScanner() {
  let flux = null, fini = false;
  const { corps, fermer } = fenetre('Scanner le code du partage', () => { fini = true; flux?.getTracks().forEach(p => p.stop()); });
  const video = h('video', { playsinline: '', muted: '', autoplay: '', style: 'width:100%;border-radius:8px;background:#000' });
  const etat = h('p', { class: 'aide' }, 'Vise le code QR montré par l’autre téléphone (Réglages › Partage › Inviter un téléphone).');
  corps.append(video, etat);
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (fini) { flux.getTracks().forEach(p => p.stop()); return; }
    video.srcObject = flux; await video.play();
    // Lecteur du téléphone s'il y en a un (BarcodeDetector), sinon jsQR (chargé à la demande).
    let lecteur = null;
    try { if ('BarcodeDetector' in window) lecteur = new BarcodeDetector({ formats: ['qr_code'] }); } catch { lecteur = null; }
    const jsQR = lecteur ? null : (await import('./jsqr.js')).default;
    const toile = document.createElement('canvas'), ctx = toile.getContext('2d', { willReadFrequently: true });
    const lire = async () => {
      if (lecteur) return (await lecteur.detect(video).catch(() => [])).map(c => c.rawValue);
      const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
      toile.width = Math.round(video.videoWidth * k); toile.height = Math.round(video.videoHeight * k);
      ctx.drawImage(video, 0, 0, toile.width, toile.height);
      const r = jsQR(ctx.getImageData(0, 0, toile.width, toile.height).data, toile.width, toile.height, { inversionAttempts: 'dontInvert' });
      return r ? [r.data] : [];
    };
    while (!fini) {
      await new Promise(r => setTimeout(r, 300));
      if (fini || video.readyState < 2 || !video.videoWidth) continue;
      const bon = (await lire()).find(v => lireInvitation(v));
      if (bon) { fermer(); await rejoindre(bon); return; }
    }
  } catch (e) {
    etat.textContent = 'Caméra impossible à ouvrir (' + (e?.message || e) + '). Utilise « Coller un lien ».';
  }
}

function fenetreInvitation(cfg) {
  const lien = lienInvitation(cfg);
  const qr = qrcode(0, 'M'); qr.addData(lien, 'Byte'); qr.make();
  const n = qr.getModuleCount(), marge = 4, taille = 6;
  const toile = h('canvas', { role: 'img', 'aria-label': 'Code QR du partage', style: 'width:100%;max-width:320px;display:block;margin:0 auto;image-rendering:pixelated' });
  toile.width = toile.height = (n + marge * 2) * taille;
  const c = toile.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, toile.width, toile.height); c.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) c.fillRect((k + marge) * taille, (r + marge) * taille, taille, taille);
  const { corps } = fenetre('Inviter un téléphone');
  corps.append(toile,
    h('p', {}, 'Sur l’autre téléphone : vise ce code avec l’appareil photo, touche le lien, puis « Ouvrir dans GT7 Stratégie ». Ou dans l’app : Réglages › Partage › Scanner le code.'),
    h('p', { class: 'aide' }, 'Ce code donne accès à tes données : ne le montre qu’à tes propres téléphones.'));
}

async function copierLien(cfg) {
  const lien = lienInvitation(cfg);
  try { await navigator.clipboard.writeText(lien); toast('Lien copié'); }
  catch {
    const { corps } = fenetre('Lien de partage');
    const zone = h('textarea', { rows: 4, readonly: '', style: 'width:100%' }); zone.value = lien;
    corps.append(h('p', {}, 'Copie ce lien (appui long) :'), zone);
  }
}

function cartePartage() {
  const cfg = lireConfig();
  if (!cfg) return carte('Partage entre téléphones',
    aide('Pas de partage : les données restent sur ce téléphone.',
      'Avec le partage, les courses, relevés et réglages sont les mêmes sur tous tes téléphones (Google Sheets « GT7 Stratégie »). Le rôle Pilote / Caméra et l’adresse du Pilote restent propres à chaque téléphone.'),
    h('div', { class: 'boutons' },
      h('button', { class: 'principal', onclick: fenetreScanner }, 'Scanner le code'),
      h('button', { onclick: fenetreColler }, 'Coller un lien')));
  return carte('Partage entre téléphones',
    h('p', { class: 'etat-partage' + (etatPartage.erreur ? ' erreur' : '') }, etatPartage.texte || 'Partage activé'),
    aide('Envoi 2 s après un changement, à l’ouverture et chaque minute.', 'Si deux téléphones changent la même course, le changement le plus récent gagne. Pendant le mode course, l’app envoie seulement (elle reprend les changements des autres après).'),
    h('div', { class: 'boutons' },
      h('button', { class: 'principal', onclick: () => { etatPartage = { texte: 'Synchro…', erreur: false }; document.querySelectorAll('.etat-partage').forEach(x => { x.textContent = etatPartage.texte; }); synchro(); } }, 'Synchroniser'),
      h('button', { onclick: () => fenetreInvitation(cfg) }, 'Inviter un téléphone'),
      h('button', { onclick: () => copierLien(cfg) }, 'Copier le lien'),
      h('button', { class: 'discret', onclick: () => { if (!confirm('Quitter le partage ? Les données restent sur ce téléphone, mais ne seront plus envoyées.')) return; ecrireConfig(null); etatPartage = { texte: '', erreur: false }; tout(); toast('Partage arrêté'); } }, 'Quitter le partage')));
}

tout();

// Sans partage, synchro() ne fait rien.
synchro();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') synchro(); });
setInterval(() => { if (document.visibilityState === 'visible') synchro(); }, 60000);

// Lien d'invitation ouvert depuis la page web (code QR lu par l'appareil photo) : gt7strategie://rejoindre?partage=…
// Aussi dans le navigateur (essai) : adresse avec #partage=…
function invitationRecue(url) {
  const inv = lireInvitation(url);
  if (!inv) return;
  const cfg = lireConfig();
  if (cfg && cfg.u === inv.u && cfg.j === inv.j) { toast('Ce téléphone est déjà relié au partage'); return; }
  const { corps, fermer } = fenetre('Rejoindre le partage ?');
  corps.append(
    h('p', {}, cfg ? 'Ce téléphone est déjà relié à un autre partage : il sera remplacé par celui-ci.'
      : 'Tes courses, relevés et réglages seront les mêmes que sur tes autres téléphones. Ce qui est sur ce téléphone est gardé et ajouté.'),
    h('div', { class: 'boutons' },
      h('button', { class: 'principal', onclick: async () => { fermer(); await rejoindre(url); } }, 'Oui, rejoindre'),
      h('button', { onclick: fermer }, 'Non')));
}
if (/[#&]partage=/.test(location.hash)) { const u = location.hash; history.replaceState(null, '', location.pathname + location.search); invitationRecue(u); }
const pluginApp = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.App : null;
if (pluginApp) {
  pluginApp.addListener('appUrlOpen', e => invitationRecue(e?.url));
  pluginApp.getLaunchUrl?.().then(r => { if (r?.url) invitationRecue(r.url); }).catch(() => {});
}

// App Android : nouvelle version publiée sur GitHub (release « vX.Y.Z » avec l'APK) → bandeau « installer »,
// qui ouvre le téléchargement dans le navigateur. Le site web n'a plus de service worker à installer.
const estNatif = !!window.Capacitor?.isNativePlatform?.();
const plusRecente = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function verifierMaj() {
  try {
    const r = await fetch('https://api.github.com/repos/ramzar29/gt7-strategie/releases/latest', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const v = String(j.tag_name || '').replace(/^v/, '');
    const apk = (j.assets || []).find(a => a.name?.endsWith('.apk'));
    if (apk && plusRecente(v, VERSION)) { nouvelleVersion = { version: v, url: apk.browser_download_url }; dessinerEntete(); }
  } catch { /* pas d'Internet : on réessaiera au prochain démarrage */ }
}
if (estNatif) { verifierMaj(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !nouvelleVersion) verifierMaj(); }); }
else if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
