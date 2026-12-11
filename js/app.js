// GT7 Stratégie : écrans Course, Relevés et Stratégie.
import { GOMMES, nomGomme, lireTemps, ecrireTemps, lireNombre, analyserGomme, vieMax, chercherStrategies, resumeStrategie } from './calc.js';
import { charger, sauver, nouvelleCourse, courseExemple, reparer, id } from './stockage.js';
import { h, s, toast, fr } from './ui.js';
import { VERSION } from './version.js';

let D = charger();
sauver(D); // le premier lancement garde la course d'exemple
let onglet = localStorage.getItem('gt7-onglet') || 'course';
let resultats = null;   // dernier calcul de stratégie
let ouverte = 0;        // stratégie dont le détail est ouvert

const course = () => D.courses.find(c => c.id === D.active);
const enregistrer = () => sauver(D);

// ---------- Calculs tirés des données ----------

function analyses(c) {
  const parGomme = {};
  for (const r of c.relais) (parGomme[r.gomme] ||= []).push(r);
  const res = {};
  for (const [g, rel] of Object.entries(parGomme)) res[g] = analyserGomme(rel);
  return res;
}
const consoAuto = c => analyserGomme(c.relais).conso;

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
    return { code: g, auto, m, tempsNeuf, perte, usure, choisie: !c.exclues.includes(g) };
  });
}

function parametres(c) {
  const v = valeurs(c);
  const gommes = {};
  for (const x of v) if (x.choisie) gommes[x.code] = { tempsNeuf: x.tempsNeuf, perte: x.perte, usure: x.usure };
  return {
    tours: lireNombre(c.tours), gommes, conso: lireNombre(c.conso) ?? consoAuto(c),
    essenceDepart: lireNombre(c.essenceDepart) ?? 100, ravitaillement: lireNombre(c.ravitaillement),
    pertePuits: lireNombre(c.pertePuits) ?? 0, tempsPneus: lireNombre(c.tempsPneus) ?? 0, ensemble: !!c.ensemble,
    seuilPneu: lireNombre(c.seuilPneu) ?? 0, margeEssence: lireNombre(c.margeEssence) ?? 0,
    deuxGommes: !!c.deuxGommes, arretsMax: lireNombre(c.arretsMax) ?? 3, nbResultats: 8,
  };
}

// ---------- Cadre : en-tête et onglets ----------

function dessinerEntete() {
  const c = course();
  const choix = h('select', { class: 'choix-course', 'aria-label': 'Course', onchange: e => { D.active = e.target.value; resultats = null; enregistrer(); tout(); } },
    D.courses.map(x => h('option', { value: x.id, selected: x.id === c.id }, x.nom || 'Sans nom')));
  const bouton = (texte, titre, f) => h('button', { class: 'icone', title: titre, 'aria-label': titre, onclick: f }, texte);
  document.getElementById('entete').replaceChildren(
    h('div', { class: 'titre' }, 'GT7 Stratégie'),
    h('div', { class: 'ligne-course' }, choix,
      bouton('＋', 'Nouvelle course', () => { const n = nouvelleCourse(); D.courses.push(n); D.active = n.id; onglet = 'course'; resultats = null; enregistrer(); tout(); }),
      bouton('⧉', 'Copier cette course', () => {
        const n = JSON.parse(JSON.stringify(c)); n.id = id(); n.nom = c.nom + ' (copie)'; n.relais.forEach(r => (r.id = id()));
        D.courses.push(n); D.active = n.id; resultats = null; enregistrer(); tout(); toast('Course copiée');
      }),
      bouton('🗑', 'Supprimer cette course', () => {
        if (!confirm(`Supprimer « ${c.nom} » et tous ses relevés ?`)) return;
        D.courses = D.courses.filter(x => x.id !== c.id);
        if (!D.courses.length) D.courses.push(nouvelleCourse());
        D.active = D.courses[0].id; resultats = null; enregistrer(); tout();
      })));
}

const ONGLETS = [['course', '🏁', 'Course'], ['releves', '📋', 'Relevés'], ['strategie', '🏆', 'Stratégie']];
function dessinerOnglets() {
  document.getElementById('onglets').replaceChildren(...ONGLETS.map(([k, i, t]) =>
    h('button', { class: 'onglet' + (k === onglet ? ' actif' : ''), onclick: () => { onglet = k; resultats = null; localStorage.setItem('gt7-onglet', k); tout(); } },
      h('span', { class: 'onglet-icone' }, i), h('span', {}, t))));
}

function tout() {
  dessinerEntete(); dessinerOnglets();
  const ecran = document.getElementById('ecran');
  ecran.replaceChildren(...({ course: ecranCourse, releves: ecranReleves, strategie: ecranStrategie }[onglet] || ecranCourse)());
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
function caseACocher(c, cle, etiquette, aide) {
  return h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: !!c[cle], onchange: e => { c[cle] = e.target.checked; enregistrer(); } }),
    h('span', {}, h('span', { class: 'etiquette' }, etiquette), aide ? h('span', { class: 'aide' }, aide) : null));
}
const carte = (titre, ...contenu) => h('section', { class: 'carte' }, titre ? h('h2', {}, titre) : null, ...contenu);

// ---------- Écran Course ----------

function ecranCourse() {
  const c = course();
  return [
    carte('Course',
      champ(c, 'nom', 'Nom (voiture, piste)', null, { texte: true, indice: 'ex. RC F GT3, Mount Panorama', apres: dessinerEntete }),
      champ(c, 'tours', 'Nombre de tours', null, { unite: 'tours' }),
      h('div', { class: 'deux' },
        champ(c, 'multUsure', 'Usure des pneus', 'Pour mémoire', { indice: 'x5' }),
        champ(c, 'multEssence', 'Consommation', 'Pour mémoire', { indice: 'x3' })),
      caseACocher(c, 'deuxGommes', '2 gommes différentes obligatoires'),
      h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, "Arrêts au maximum"),
        h('select', { onchange: e => { c.arretsMax = e.target.value; enregistrer(); } },
          [0, 1, 2, 3, 4, 5].map(n => h('option', { value: String(n), selected: String(n) === String(c.arretsMax) }, String(n))))),
      champ(c, 'essenceDepart', 'Essence au départ', null, { unite: '%' })),
    carte('Arrêt aux puits',
      champ(c, 'pertePuits', 'Temps perdu à passer par les puits', "Tour avec arrêt − tour normal, sans rien changer ni mettre d'essence.", { unite: 's' }),
      champ(c, 'tempsPneus', 'Changement des 4 pneus', null, { unite: 's' }),
      champ(c, 'ravitaillement', "Vitesse d'ajout d'essence", 'Chronomètre un plein : % ajoutés ÷ secondes.', { unite: '%/s' }),
      caseACocher(c, 'ensemble', "Pneus et essence en même temps", "Coché : l'arrêt dure le plus long des deux. Sinon, les deux s'additionnent.")),
    carte('Limites',
      champ(c, 'seuilPneu', 'Changer les pneus avant', 'Usure la plus basse permise, sur le pneu le plus usé.', { unite: '% restant' }),
      champ(c, 'margeEssence', "Marge d'essence", 'Ce qui doit rester dans le réservoir à chaque arrêt et à l’arrivée.', { unite: '%' }),
      champ(c, 'conso', 'Consommation par tour', 'Vide = calculée avec les relevés.', { unite: '%/tour', indice: consoAuto(c) ? fr(consoAuto(c), 2) : '' })),
    carte('Sauvegarde',
      h('p', { class: 'aide' }, 'Les données restent dans ce navigateur. Exporter fait un fichier pour les garder ou les copier ailleurs.'),
      h('div', { class: 'boutons' },
        h('button', { onclick: exporter }, '⬇️ Exporter'),
        h('button', { onclick: importer }, '⬆️ Importer'),
        h('button', { class: 'discret', onclick: () => { const e = courseExemple(); D.courses.push(e); D.active = e.id; enregistrer(); tout(); toast("Course d'exemple ajoutée"); } }, "Ajouter l'exemple"))),
    h('p', { class: 'pied' }, `GT7 Stratégie · ${VERSION}`),
  ];
}

function exporter() {
  const blob = new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `gt7-strategie-${new Date().toISOString().slice(0, 10)}.json` });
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
      D.active = d.courses[0].id; enregistrer(); resultats = null; tout(); toast(`${d.courses.length} course(s) importée(s)`);
    } catch { alert("Ce fichier n'est pas une sauvegarde de GT7 Stratégie."); }
  } });
  f.click();
}

// ---------- Écran Relevés ----------

const PNEUS = ['AvG', 'AvD', 'ArG', 'ArD'];

function ecranReleves() {
  const c = course();
  const zoneAnalyse = h('div', {});
  let attente;
  const rafraichir = () => { clearTimeout(attente); attente = setTimeout(() => zoneAnalyse.replaceChildren(blocAnalyse(c)), 250); };
  zoneAnalyse.append(blocAnalyse(c));

  const cartes = c.relais.map(r => carteRelais(c, r, rafraichir));
  return [
    h('p', { class: 'explication' }, 'Un relais = des tours sur les mêmes pneus. ',
      h('b', {}, 'Tour 0'), ' = départ, pneus neufs. Usure et essence = ce qui reste ', h('b', {}, 'à la fin'),
      ' du tour. Coche ', h('b', {}, 'Excl.'), " pour un tour gâché (départ arrêté, trafic, sortie) : son temps n'est pas utilisé."),
    ...cartes,
    h('div', { class: 'boutons' }, h('button', { class: 'principal', onclick: () => {
      c.relais.push({ id: id(), gomme: c.relais.at(-1)?.gomme || 'RM', note: '', lignes: [
        { tour: '0', temps: '', essence: '100', usure: ['100', '100', '100', '100'], exclu: false }] });
      enregistrer(); tout(); window.scrollTo(0, document.body.scrollHeight);
    } }, '＋ Nouveau relais')),
    carte('Résultats par gomme', zoneAnalyse),
  ];
}

function carteRelais(c, r, rafraichir) {
  const lignes = h('tbody', {});
  const dessinerLignes = () => lignes.replaceChildren(...r.lignes.map((l, i) => ligneReleve(c, r, l, i, rafraichir, dessinerLignes)));
  dessinerLignes();
  return h('section', { class: 'carte relais' },
    h('div', { class: 'tete-relais' },
      h('select', { class: 'gomme', onchange: e => { r.gomme = e.target.value; enregistrer(); rafraichir(); } },
        GOMMES.map(g => h('option', { value: g.code, selected: g.code === r.gomme }, `${g.code} · ${g.nom}`))),
      h('button', { class: 'icone', title: 'Supprimer ce relais', 'aria-label': 'Supprimer ce relais', onclick: () => {
        if (!confirm('Supprimer ce relais et ses tours ?')) return;
        c.relais = c.relais.filter(x => x !== r); enregistrer(); tout();
      } }, '🗑')),
    h('input', { type: 'text', class: 'note', placeholder: 'Note (date, réglages…)', value: r.note || '', oninput: e => { r.note = e.target.value; enregistrer(); } }),
    h('div', { class: 'defile' }, h('table', { class: 'releves' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Tour'), h('th', {}, 'Temps'), h('th', {}, 'Ess. %'),
        PNEUS.map(p => h('th', {}, p)), h('th', {}, 'Excl.'), h('th', {}))),
      lignes)),
    h('div', { class: 'boutons' }, h('button', { onclick: () => {
      const dernier = lireNombre(r.lignes.at(-1)?.tour);
      r.lignes.push({ tour: String(dernier === null ? 0 : dernier + 1), temps: '', essence: '', usure: ['', '', '', ''], exclu: false });
      enregistrer(); dessinerLignes(); rafraichir();
      lignes.lastElementChild?.querySelectorAll('input')[1]?.focus();
    } }, '＋ Tour')));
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
      onclick: () => { r.lignes.splice(i, 1); enregistrer(); redessiner(); rafraichir(); } }, '✕')));
}

function blocAnalyse(c) {
  const a = analyses(c);
  const seuil = lireNombre(c.seuilPneu) ?? 0;
  const codes = Object.keys(a);
  if (!codes.length) return h('p', { class: 'aide' }, 'Aucun relevé.');
  const conso = consoAuto(c);
  return h('div', {},
    h('div', { class: 'defile' }, h('table', { class: 'analyse' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Gomme'), h('th', {}, 'Temps neuf'), h('th', {}, 'Perte / tour'), h('th', {}, 'Usure / tour'), h('th', {}, 'Tient'), h('th', {}, 'Essence / tour'))),
      h('tbody', {}, codes.map(g => {
        const x = a[g];
        const vie = vieMax(x.usure, seuil);
        return h('tr', {}, h('td', {}, h('b', {}, g)), h('td', {}, x.tempsNeuf ? ecrireTemps(x.tempsNeuf) : '–'),
          h('td', {}, x.perte === null ? '–' : `${fr(x.perte, 3)} s`), h('td', {}, x.usure ? `${fr(x.usure)} %` : '–'),
          h('td', {}, Number.isFinite(vie) ? `${vie} tours` : '–'), h('td', {}, x.conso ? `${fr(x.conso)} %` : '–'));
      })))),
    h('p', { class: 'aide' }, `« Tient » = tours avant que le pneu le plus usé arrive à ${fr(seuil, 0)} %. `,
      conso ? `Essence, tous relais : ${fr(conso, 2)} % par tour, environ ${Math.floor(100 / conso)} tours avec un plein.` : ''),
    codes.flatMap(g => a[g].notes.map(n => h('p', { class: 'note-analyse' }, `${g} : ${n}`))));
}

// ---------- Écran Stratégie ----------

function ecranStrategie() {
  const c = course();
  const zone = h('div', {});
  const calculer = () => {
    const p = parametres(c);
    const t0 = performance.now();
    resultats = { ...chercherStrategies(p), p, ms: performance.now() - t0 };
    ouverte = 0;
    zone.replaceChildren(blocResultats(c));
  };
  if (!resultats) calculer(); else zone.replaceChildren(blocResultats(c));
  return [carteValeurs(c, calculer), h('div', { class: 'boutons' }, h('button', { class: 'principal', onclick: calculer }, '🏆 Calculer')), zone];
}

function carteValeurs(c, calculer) {
  const v = valeurs(c);
  const seuil = lireNombre(c.seuilPneu) ?? 0;
  const manquantes = GOMMES.filter(g => !v.some(x => x.code === g.code));
  const entree = (g, cle, auto, format, lire) => {
    const e = h('input', { type: 'text', inputmode: 'decimal', value: c.manuels[g]?.[cle] ?? '', placeholder: auto,
      oninput: ev => {
        (c.manuels[g] ||= {})[cle] = ev.target.value; enregistrer();
        e.classList.toggle('invalide', ev.target.value.trim() !== '' && lire(ev.target.value) === null);
      } });
    return e;
  };
  return carte('Valeurs utilisées',
    h('p', { class: 'aide' }, 'En gris : la valeur tirée des relevés. Tape une valeur pour la remplacer (vide = revenir aux relevés). Décoche une gomme pour la laisser de côté.'),
    h('div', { class: 'defile' }, h('table', { class: 'valeurs' },
      h('thead', {}, h('tr', {}, h('th', {}), h('th', {}, 'Gomme'), h('th', {}, 'Temps neuf'), h('th', {}, 'Perte s/tour'), h('th', {}, 'Usure %/tour'), h('th', {}, 'Tient'))),
      h('tbody', {}, v.map(x => {
        const vie = vieMax(x.usure, seuil);
        return h('tr', {},
          h('td', {}, h('input', { type: 'checkbox', checked: x.choisie, 'aria-label': `Utiliser ${x.code}`, onchange: e => {
            c.exclues = c.exclues.filter(g => g !== x.code); if (!e.target.checked) c.exclues.push(x.code); enregistrer();
          } })),
          h('td', { title: nomGomme(x.code) }, h('b', {}, x.code)),
          h('td', {}, entree(x.code, 'tempsNeuf', x.auto.tempsNeuf ? ecrireTemps(x.auto.tempsNeuf) : 'm:ss.mmm', ecrireTemps, lireTemps)),
          h('td', {}, entree(x.code, 'perte', x.auto.perte === null || x.auto.perte === undefined ? '' : fr(x.auto.perte, 3), fr, lireNombre)),
          h('td', {}, entree(x.code, 'usure', x.auto.usure ? fr(x.auto.usure, 2) : '', fr, lireNombre)),
          h('td', { class: 'nombre' }, Number.isFinite(vie) ? `${vie} t.` : '–'));
      })))),
    manquantes.length ? h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Ajouter une gomme sans relevé'),
      h('select', { onchange: e => { if (!e.target.value) return; c.manuels[e.target.value] = { tempsNeuf: '', perte: '', usure: '' }; enregistrer(); tout(); } },
        h('option', { value: '' }, '—'), manquantes.map(g => h('option', { value: g.code }, `${g.code} · ${g.nom}`)))) : null,
    h('div', { class: 'deux' },
      champ(c, 'conso', 'Essence par tour', null, { unite: '%', indice: consoAuto(c) ? fr(consoAuto(c), 2) : '' }),
      champ(c, 'tours', 'Tours', null, {})));
}

function blocResultats(c) {
  const r = resultats;
  if (r.erreur) return carte(null, h('p', { class: 'erreur' }, '⚠️ ' + r.erreur));
  const meilleur = r.strategies[0].total;
  const liste = r.strategies.map((st, i) => {
    const detail = h('div', { class: 'detail' });
    const ouvrir = () => {
      ouverte = ouverte === i ? -1 : i;
      document.querySelectorAll('.strategie').forEach((el, k) => el.classList.toggle('ouverte', k === ouverte));
      document.querySelectorAll('.strategie .detail').forEach((el, k) => el.replaceChildren(...(k === ouverte ? detailStrategie(st, r.p) : [])));
    };
    if (i === ouverte) detail.append(...detailStrategie(st, r.p));
    return h('section', { class: 'carte strategie' + (i === ouverte ? ' ouverte' : '') },
      h('button', { class: 'tete-strategie', onclick: ouvrir, 'aria-expanded': String(i === ouverte) },
        h('span', { class: 'rang' }, `${i + 1}`),
        h('span', { class: 'resume' }, h('b', {}, resumeStrategie(st)),
          h('span', { class: 'aide' }, `${st.arrets.length} arrêt${st.arrets.length > 1 ? 's' : ''}`,
            st.arrets.length ? ' : fin du tour ' + st.plages.map(([a, b]) => (a === b ? `${a}` : `${a} à ${b}`)).join(', ') : '')),
        h('span', { class: 'temps' }, ecrireTemps(st.total, 1), h('span', { class: 'ecart' }, i ? `+${fr(st.total - meilleur, 1)} s` : 'la meilleure'))),
      detail);
  });
  return h('div', {}, ...liste,
    h('p', { class: 'aide' }, `Temps total sans le départ arrêté ni le trafic. ${r.evaluees.toLocaleString('fr-CA')} relais essayés en ${Math.round(r.ms)} ms.`,
      r.coupe ? ' Recherche arrêtée avant la fin (trop de possibilités) : réduis le nombre d’arrêts.' : ''));
}

function detailStrategie(st, p) {
  const lignes = [];
  st.relais.forEach((r, i) => {
    if (i) {
      const a = st.arrets[i - 1];
      lignes.push(h('li', { class: 'arret' }, h('span', { class: 'puce' }, '⛽'),
        h('span', {}, h('b', {}, `Arrêt fin du tour ${a.tour}`), ' : ',
          a.pneus ? `pneus ${a.pneus} neufs` : 'on garde les pneus', a.essence > 0 ? `, +${fr(a.essence, 0)} % d'essence` : ', pas d’essence',
          h('span', { class: 'aide' }, ` (${fr(a.duree, 1)} s)`),
          st.plages[i - 1][1] > st.plages[i - 1][0]
            ? h('span', { class: 'aide bloc' }, `Même temps total si tu t'arrêtes à la fin d'un tour entre ${st.plages[i - 1][0]} et ${st.plages[i - 1][1]}.`) : null)));
    }
    lignes.push(h('li', { class: 'relais-li' }, h('span', { class: 'puce gomme-puce' }, r.gomme),
      h('span', {}, h('b', {}, `Tours ${r.debut} à ${r.fin}`), ` (${r.tours}) · ${nomGomme(r.gomme)}${r.neuf ? '' : ' (mêmes pneus)'}`,
        h('span', { class: 'aide' }, ` · fin : pneu ${fr(r.usureFin, 0)} %, essence ${fr(r.essenceFin, 0)} %`))));
  });
  return [h('ol', { class: 'etapes' }, lignes), graphique(st, p)];
}

// ---------- Graphique : temps au tour (haut) et usure / essence (bas), curseur commun ----------

function parTour(st, p) {
  const tours = [];
  for (const r of st.relais) {
    const g = p.gommes[r.gomme];
    const essDebut = r.essenceFin + p.conso * r.tours;
    for (let j = 0; j < r.tours; j++) {
      tours.push({ tour: r.debut + j, gomme: r.gomme, temps: g.tempsNeuf + g.perte * (r.ageDebut + j),
        usure: 100 - g.usure * (r.ageDebut + j + 1), essence: essDebut - p.conso * (j + 1) });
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

tout();

// Hors ligne + mises à jour automatiques (pas sur le serveur local du PC, pour toujours voir les fichiers du jour).
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
