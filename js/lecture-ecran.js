// Fenêtre « Lire des captures » : capture PS5 (ou photo de la télé), mesure des jauges, lecture des temps,
// puis ajout au relais après vérification.
import { mesurerPneus, mesurerEssence, preparerTexte, lireGomme, redresser, estCapture, ZONES, compterRangees, zoneRangee, deduireTours, lireUnTemps,
  ARC, ZONE_JAUGE, rognerJauge, pourcentDepuisPoint, pointDuPourcent } from './lecture.js';
import { lireNombre, nomGomme, GOMMES } from './calc.js';
import { grouper, consensusTemps, estimerDebuts, lignesDuGroupe, fusionner, gommeDuGroupe, essenceRemonte } from './groupes.js';
import { id } from './stockage.js';
import { h, toast, libelle, pastille, icone } from './ui.js';

const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const PNEUS = ['AvG', 'AvD', 'ArG', 'ArD'];
const MAX = 2600; // une photo plus grande est réduite (plus rapide, assez précis)

// ---------- Lecture du texte (Tesseract, chargé seulement quand on en a besoin) ----------
let lecteur = null;
async function lecteurTexte() {
  if (lecteur) return lecteur;
  if (!window.Tesseract) {
    await new Promise((ok, non) => {
      const s = document.createElement('script'); s.src = TESSERACT; s.onload = ok;
      s.onerror = () => non(new Error('Lecture du texte indisponible (pas d’Internet ?)'));
      document.head.append(s);
    });
  }
  lecteur = await window.Tesseract.createWorker('eng');
  return lecteur;
}
function versCanvas(image) {
  const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
  c.getContext('2d').putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return c;
}
// Liste des temps lue rangée par rangée (numéro foncé sur case claire, temps blanc), puis la gomme.
async function lireTexte(img, progres) {
  const w = await lecteurTexte();
  const n = compterRangees(img);
  const numeros = [], temps = [];
  for (let i = 0; i < n; i++) {
    progres?.(`Lecture des temps… ${i + 1}/${n}`);
    await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' });
    const t = (await w.recognize(versCanvas(preparerTexte(img, zoneRangee(i, 'numero'), 3, false)))).data.text;
    numeros.push(/^\s*\d{1,3}\s*$/.test(t) ? Number(t.trim()) : null);
    await w.setParameters({ tessedit_char_whitelist: '0123456789:.-', tessedit_pageseg_mode: '7' });
    // Plusieurs essais (seuil, taille) tant que le temps lu n'a pas la forme m:ss.mmm ; la rangée du haut n'a pas de temps.
    let lu = '';
    for (const [seuil, k] of i === 0 ? [[150, 3]] : [[150, 3], [185, 3], [120, 4], [165, 2]]) {
      lu = (await w.recognize(versCanvas(preparerTexte(img, zoneRangee(i, 'temps'), k, true, seuil)))).data.text;
      if (lireUnTemps(lu)) break;
    }
    temps.push(lu);
  }
  await w.setParameters({ tessedit_char_whitelist: 'CSRHMIW5', tessedit_pageseg_mode: '7' });
  const gomme = (await w.recognize(versCanvas(preparerTexte(img, ZONES.gomme, 5)))).data.text;
  return { liste: deduireTours(numeros, temps), gomme: lireGomme(gomme) };
}

// Mode course : seulement les 2 rangées du haut (tour en cours, dernier tour fini), plus vite ; gomme si demandée.
export async function lireHaut(img, avecGomme) {
  const w = await lecteurTexte();
  const numeros = [], temps = [];
  for (let i = 0; i < 2; i++) {
    await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' });
    const t = (await w.recognize(versCanvas(preparerTexte(img, zoneRangee(i, 'numero'), 3, false)))).data.text;
    numeros.push(/^\s*\d{1,3}\s*$/.test(t) ? Number(t.trim()) : null);
    let lu = '';
    if (i === 1) {
      await w.setParameters({ tessedit_char_whitelist: '0123456789:.-', tessedit_pageseg_mode: '7' });
      for (const [seuil, k] of [[150, 3], [185, 3], [120, 4]]) {
        lu = (await w.recognize(versCanvas(preparerTexte(img, zoneRangee(i, 'temps'), k, true, seuil)))).data.text;
        if (lireUnTemps(lu)) break;
      }
    }
    temps.push(lu);
  }
  let gomme = null;
  if (avecGomme) {
    await w.setParameters({ tessedit_char_whitelist: 'CSRHMIW5', tessedit_pageseg_mode: '7' });
    gomme = lireGomme((await w.recognize(versCanvas(preparerTexte(img, ZONES.gomme, 5)))).data.text);
  }
  return { liste: deduireTours(numeros, temps), gomme };
}
export { lecteurTexte };

// ---------- Fenêtre ----------
export function fenetre(titre, surFermeture) {
  const corps = h('div', { class: 'fenetre-corps' });
  const fond = h('div', { class: 'fenetre-fond', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre },
    h('div', { class: 'fenetre' },
      h('div', { class: 'fenetre-tete' }, h('h2', {}, titre), h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: () => fermer() }, icone('fermer'))),
      corps));
  const fermer = () => {
    if (!fond.isConnected) return;
    fond.remove();
    if (!document.querySelector('.fenetre-fond')) document.body.classList.remove('sans-defilement');   // une autre fenêtre peut rester ouverte dessous
    surFermeture?.();
  };
  // En plein écran (mode course), seul ce qui est dans l'élément plein écran se voit : la fenêtre s'ouvre dedans.
  (document.fullscreenElement || document.body).append(fond); document.body.classList.add('sans-defilement');
  return { corps, fermer };
}

async function chargerImage(fichier) {
  const bmp = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return { canvas: c, img: ctx.getImageData(0, 0, c.width, c.height) };
}

// Photo : on touche les 4 coins de l'image de la télé.
export function choisirCoins(corps, source, options = {}) {
  return new Promise(ok => {
    const coins = [];
    const NOMS = ['en haut à gauche', 'en haut à droite', 'en bas à droite', 'en bas à gauche'];
    const vue = document.createElement('canvas');
    const k = Math.min(1, 1000 / source.width);
    vue.width = Math.round(source.width * k); vue.height = Math.round(source.height * k);
    vue.className = 'vue-photo';
    const consigne = h('p', { class: 'consigne' });
    const dessiner = () => {
      const ctx = vue.getContext('2d');
      ctx.drawImage(source, 0, 0, vue.width, vue.height);
      ctx.strokeStyle = '#338ced'; ctx.fillStyle = '#338ced'; ctx.lineWidth = 3;
      ctx.beginPath(); coins.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
      if (coins.length === 4) ctx.closePath(); ctx.stroke();
      coins.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x * k, y * k, 8, 0, 7); ctx.fill(); });
      consigne.textContent = coins.length < 4 ? `Touche le coin ${options.objet || "de l'image de la télé"} ${NOMS[coins.length]} (${coins.length + 1}/4).` : 'Les 4 coins sont placés.';
      ok4.disabled = coins.length < 4;
    };
    vue.addEventListener('pointerdown', e => {
      if (coins.length >= 4) return;
      const b = vue.getBoundingClientRect();
      coins.push([((e.clientX - b.left) / b.width) * source.width, ((e.clientY - b.top) / b.height) * source.height]);
      dessiner();
      if (options.auto && coins.length === 4) setTimeout(() => ok(coins.slice()), 250);   // on voit le cadre fermé, puis on continue
    });
    const ok4 = h('button', { class: 'principal', onclick: () => ok(coins) }, options.ok || 'Lire');
    corps.replaceChildren(
      h('p', { class: 'aide' }, options.aide || "C'est une photo de l'écran : pour la redresser, touche les 4 coins de l'image du jeu, dans l'ordre."),
      consigne, vue,
      h('div', { class: 'boutons' }, h('button', { onclick: () => { coins.length = 0; dessiner(); } }, 'Recommencer'), ok4,
        options.sansCapture ? null : h('button', { class: 'discret', onclick: () => ok(null) }, "C'est une capture")));
    dessiner();
  });
}

// Image de la zone de la jauge d'essence, pour la placer à la main (canvas, petit).
const jaugeDe = img => versCanvas(rognerJauge(img));

// Jauge d'essence à placer à la main : seulement la zone de la jauge, agrandie, avec une aiguille qu'on glisse
// (ou touche) jusqu'au bout de la partie blanche de l'arc. Rend le % (0 = E, 100 = F) ou null si on annule.
function placerJauge(rogne, depart) {
  return new Promise(ok => {
    let valeur = Number.isFinite(depart) ? Math.max(0, Math.min(100, Math.round(depart))) : 50;
    let fini = false, glisse = false;
    const { corps, fermer } = fenetre("Jauge d'essence", () => { if (!fini) { fini = true; ok(null); } });
    const lw = ZONE_JAUGE.x1 - ZONE_JAUGE.x0, lh = ZONE_JAUGE.y1 - ZONE_JAUGE.y0;
    const vue = document.createElement('canvas');
    const k = Math.max(3, Math.ceil(640 / rogne.width));
    vue.width = rogne.width * k; vue.height = rogne.height * k; vue.className = 'vue-jauge';
    const px = x => ((x - ZONE_JAUGE.x0) / lw) * vue.width, py = y => ((y - ZONE_JAUGE.y0) / lh) * vue.height;
    const texte = h('b', { class: 'valeur-jauge' });
    const curseur = h('input', { type: 'range', min: 0, max: 100, step: 1, 'aria-label': 'Essence (%)',
      oninput: e => { valeur = Number(e.target.value); dessiner(); } });
    const dessiner = () => {
      const ctx = vue.getContext('2d');
      ctx.drawImage(rogne, 0, 0, vue.width, vue.height);
      const R = (ARC.r / lw) * vue.width, cx = px(ARC.cx), cy = py(ARC.cy);
      const pt = (p, r) => { const a = Math.PI + (p / 100) * Math.PI; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
      ctx.lineCap = 'round';
      // graduations tous les 10 % (plus longues à 0, 50 et 100)
      ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = Math.max(2, R * 0.04);
      for (let p = 0; p <= 100; p += 10) {
        const long = p % 50 === 0, [x1, y1] = pt(p, R * 1.15), [x2, y2] = pt(p, R * (long ? 1.42 : 1.3));
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.fillStyle = '#ffd54a'; ctx.font = `bold ${Math.round(R * 0.36)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [p, t] of [[0, 'E'], [50, '½'], [100, 'F']]) { const [x, y] = pt(p, R * 1.7); ctx.fillText(t, x, y); }
      // aiguille fine : du centre vers l'arc (trait blanc + trait bleu dessus), avec une petite poignée au bout
      const [bx, by] = pt(valeur, R * 1.5);
      for (const [couleur, largeur] of [['#fff', Math.max(3, R * 0.045)], ['#338ced', Math.max(1.5, R * 0.022)]]) {
        ctx.strokeStyle = couleur; ctx.lineWidth = largeur;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(bx, by); ctx.stroke();
      }
      ctx.fillStyle = '#338ced'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2, R * 0.03);
      ctx.beginPath(); ctx.arc(bx, by, R * 0.11, 0, 7); ctx.fill(); ctx.stroke();
      texte.textContent = `${valeur} %`;
      curseur.value = String(valeur);
    };
    const placer = e => {
      const b = vue.getBoundingClientRect();
      if (!b.width || !b.height) return;
      valeur = pourcentDepuisPoint(ZONE_JAUGE.x0 + ((e.clientX - b.left) / b.width) * lw, ZONE_JAUGE.y0 + ((e.clientY - b.top) / b.height) * lh);
      dessiner();
    };
    vue.addEventListener('pointerdown', e => { glisse = true; try { vue.setPointerCapture?.(e.pointerId); } catch { /* pas grave */ } placer(e); });
    vue.addEventListener('pointermove', e => { if (glisse) placer(e); });
    for (const nom of ['pointerup', 'pointercancel']) vue.addEventListener(nom, () => { glisse = false; });
    const pas = d => () => { valeur = Math.max(0, Math.min(100, valeur + d)); dessiner(); };
    const valider = () => { fini = true; ok(valeur); fermer(); };
    corps.replaceChildren(
      h('p', { class: 'aide' }, "Glisse (ou touche) l'image pour mettre l'aiguille au bout de la partie blanche de l'arc. E = vide, F = plein."),
      vue,
      h('div', { class: 'reglage-jauge' }, h('button', { 'aria-label': 'Moins 1 %', onclick: pas(-1) }, '−'), curseur, h('button', { 'aria-label': 'Plus 1 %', onclick: pas(1) }, '+')),
      h('p', { class: 'centre' }, 'Essence : ', texte),
      h('div', { class: 'boutons' }, h('button', { class: 'principal', onclick: valider }, 'Utiliser ce niveau'), h('button', { onclick: fermer }, 'Annuler')));
    dessiner();
  });
}

// Bouton « placer la jauge » à côté d'un champ d'essence : ouvre la zone de la jauge et range le résultat dans le champ.
function boutonJauge(rogne, champ, aPlacer, apres) {
  return h('button', { type: 'button', class: aPlacer ? 'principal' : '', onclick: async () => {
    const v = await placerJauge(rogne, lireNombre(champ.value));
    if (v === null) return;
    champ.value = String(v);
    apres?.(String(v));
  } }, libelle('jauge', 'Placer la jauge'));
}

// Lit une image et propose les valeurs ; rend true si on a ajouté au relais.
function lireUneImage(r, fichier, numero, total, enregistrer) {
  return new Promise(async fini => {
    const { corps, fermer } = fenetre(`Lecture ${total > 1 ? `${numero}/${total}` : 'de la capture'}`);
    const terminer = v => { fermer(); fini(v); };
    corps.replaceChildren(h('p', { class: 'aide calcul' }, 'Ouverture de l’image…'));
    let image;
    try { image = await chargerImage(fichier); } catch { corps.replaceChildren(h('p', { class: 'erreur' }, "Cette image ne s'ouvre pas.")); return; }
    let img = image.img;
    if (!estCapture(img)) {
      const coins = await choisirCoins(corps, image.canvas);
      if (coins) img = redresser(img, coins);
    }
    const pneus = mesurerPneus(img);
    const essence = mesurerEssence(img);

    // Formulaire (rempli tout de suite avec les jauges ; les temps arrivent après la lecture du texte)
    const premier = h('input', { type: 'text', inputmode: 'numeric', value: r.premierTour || '1', class: 'petit-champ' });
    const enCours = h('input', { type: 'text', inputmode: 'numeric', value: '', class: 'petit-champ', placeholder: '?' });
    const champsPneus = pneus.map((v, i) => h('input', { type: 'text', inputmode: 'decimal', value: v ?? '', 'aria-label': PNEUS[i], placeholder: '?' }));
    const champEss = h('input', { type: 'text', inputmode: 'decimal', value: essence ?? '', placeholder: '?' });
    const zoneTemps = h('div', { class: 'aide' }, 'Lecture des temps au tour…');
    const zoneGomme = h('p', { class: 'aide' });
    let liste = { tours: [], tourEnCours: null };
    const cases = new Map();

    const correspondance = () => {
      const p = lireNombre(premier.value) ?? 1, L = lireNombre(enCours.value);
      return L === null ? 'Indique le tour en cours.' : `Pneus et essence notés à la fin du tour ${L - 1} de la course = tour ${L - p} du relais.`;
    };
    const note = h('p', { class: 'aide' });
    const majNote = () => { note.textContent = correspondance(); };
    premier.addEventListener('input', majNote); enCours.addEventListener('input', majNote);

    const ajouter = () => {
      const p = lireNombre(premier.value) ?? 1, L = lireNombre(enCours.value);
      if (L === null) { toast('Indique le tour en cours'); return; }
      r.premierTour = String(p);
      const ligne = tour => {
        let l = r.lignes.find(x => lireNombre(x.tour) === tour);
        if (!l) { l = { tour: String(tour), temps: '', essence: '', usure: ['', '', '', ''], exclu: false }; r.lignes.push(l); }
        return l;
      };
      let n = 0;
      for (const t of liste.tours) {
        if (!cases.get(t.tour)?.checked) continue;
        const tr = t.tour - p + 1;
        if (tr < 1) continue;
        const l = ligne(tr); l.temps = t.temps; n++;
        if (t.tour === 1 || (tr === 1 && p > 1)) l.exclu = true; // départ arrêté ou tour de sortie des puits
      }
      const lu = ligne(L - p);
      champsPneus.forEach((c, i) => { if (c.value.trim()) lu.usure[i] = c.value.trim(); });
      if (champEss.value.trim()) lu.essence = champEss.value.trim();
      r.lignes.sort((a, b) => (lireNombre(a.tour) ?? 0) - (lireNombre(b.tour) ?? 0));
      enregistrer();
      toast(`${n} temps et les jauges ajoutés`);
      terminer(true);
    };

    corps.replaceChildren(...[
      h('div', { class: 'apercu' }, versCanvas({ width: img.width, height: img.height, data: img.data })),
      h('div', { class: 'deux' },
        h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Tour en cours (LAP)'), enCours),
        h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Relais commencé au tour'), premier)),
      note,
      h('span', { class: 'etiquette' }, 'Pneus (% qui reste)'),
      h('div', { class: 'quatre' }, champsPneus.map((c, i) => h('label', {}, h('span', { class: 'aide' }, PNEUS[i]), c))),
      h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Essence (% qui reste)'), champEss),
      h('div', { class: 'boutons' }, boutonJauge(jaugeDe(img), champEss, essence === null)),
      pneus.includes(null) || essence === null ? h('p', { class: 'avertissement' }, `Une jauge n’a pas été trouvée : vérifie ou tape la valeur.${essence === null ? ' Pour l’essence, place la jauge à la main avec le bouton.' : ''}`) : null,
      zoneGomme,
      h('span', { class: 'etiquette' }, 'Temps au tour lus'), zoneTemps,
      h('div', { class: 'boutons' }, h('button', { class: 'principal', onclick: ajouter }, 'Ajouter au relais'),
        h('button', { onclick: () => terminer(false) }, total > 1 && numero < total ? 'Passer' : 'Annuler'))].filter(Boolean));
    majNote();

    try {
      const t = await lireTexte(img, texte => { zoneTemps.textContent = texte; });
      liste = t.liste;
      if (liste.tourEnCours !== null && !enCours.value) { enCours.value = String(liste.tourEnCours); majNote(); }
      zoneGomme.classList.toggle('avertissement', !!t.gomme && t.gomme !== r.gomme);
      zoneGomme.textContent = t.gomme
        ? (t.gomme === r.gomme ? `Gomme lue : ${t.gomme} (${nomGomme(t.gomme)}).` : `Gomme lue : ${t.gomme}, mais ce relais est en ${r.gomme}.`)
        : '';
      if (!liste.tours.length) zoneTemps.replaceChildren('Aucun temps lu sur cette image.');
      else zoneTemps.replaceChildren(h('div', { class: 'liste-temps' }, liste.tours.map(x => {
        const c = h('input', { type: 'checkbox', checked: true });
        cases.set(x.tour, c);
        return h('label', { class: 'case-temps' }, c, h('span', {}, `Tour ${x.tour}`), h('b', {}, x.temps));
      })), h('p', { class: 'aide' }, 'Décoche un temps mal lu. Le tour 1 (départ) et le tour de sortie des puits sont marqués « Excl. ».'));
    } catch (e) {
      zoneTemps.replaceChildren(h('span', { class: 'erreur' }, `${e.message || 'Lecture du texte impossible'}. Les jauges restent utilisables ; tape le tour en cours.`));
    }
  });
}

// Bouton d'un relais : choisir une ou plusieurs images, puis les lire une par une.
export function boutonLecture(r, enregistrer, apres) {
  const entree = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async () => {
    const fichiers = [...entree.files];
    entree.value = '';
    let ajout = false;
    for (let i = 0; i < fichiers.length; i++) ajout = (await lireUneImage(r, fichiers[i], i + 1, fichiers.length, enregistrer)) || ajout;
    if (ajout) apres();
  } });
  return h('span', {}, entree, h('button', { onclick: () => entree.click() }, libelle('photo', 'Lire des captures')));
}

// ---------- Plusieurs relais d'un coup : toutes les captures ensemble, rangées par relais ----------

const pl = (n, mot) => `${n} ${mot}${n > 1 && !mot.endsWith('s') ? 's' : ''}`;

// Petite image de la capture (redressée si c'était une photo), pour reconnaître chaque capture dans le bilan.
function miniature(img) {
  const source = versCanvas({ width: img.width, height: img.height, data: img.data });
  const k = Math.min(1, 640 / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}

// Lit une capture sans rien demander (sauf les 4 coins pour une photo) : jauges, tour en cours, gomme, temps.
async function lireCapture(fichier, corps, afficher, texte, fermeture) {
  const image = await chargerImage(fichier);
  let img = image.img;
  if (!estCapture(img)) {
    const coins = await Promise.race([choisirCoins(corps, image.canvas), fermeture]);   // fenêtre fermée pendant le choix : on arrête
    if (!corps.isConnected) throw new Error('fenêtre fermée');
    if (coins) img = redresser(img, coins);
  }
  afficher('mesure des jauges…');
  const pneus = mesurerPneus(img);
  const essence = mesurerEssence(img);
  let L = null, gomme = null, tours = [], erreur = null;
  if (texte.ok) {
    try {
      const t = await lireTexte(img, afficher);
      L = t.liste.tourEnCours; gomme = t.gomme; tours = t.liste.tours;
    } catch (e) { erreur = e.message || 'Lecture du texte impossible'; texte.ok = false; }
  }
  return { id: id(), nom: fichier.name || 'image', L, gomme, tours, erreur, groupe: null, miniature: miniature(img), jauge: jaugeDe(img),
    pneus: pneus.map(v => (v === null ? '' : String(v))), essence: essence === null ? '' : String(essence) };
}

async function importerLot(c, fichiers, enregistrer, apres) {
  let signalerFermeture;
  const fermeture = new Promise(ok => { signalerFermeture = () => ok(null); });
  const { corps, fermer } = fenetre('Lecture des captures', () => signalerFermeture());
  let annule = false, zone = null;
  const entete = h('p', { class: 'aide' }, `${pl(fichiers.length, 'capture')} à lire. Garde l'app ouverte. Pour une photo de la télé, il faudra toucher les 4 coins.`);
  const arret = h('div', { class: 'boutons' }, h('button', { onclick: () => { annule = true; afficher('arrêt…'); } }, 'Arrêter et voir ce qui est lu'));
  const afficher = texte => {
    if (!zone || !zone.isConnected) { zone = h('p', { class: 'aide calcul' }); corps.replaceChildren(entete, zone, arret); }
    zone.textContent = texte;
  };
  const captures = [], echecs = [], texte = { ok: true };
  for (let i = 0; i < fichiers.length && !annule && corps.isConnected; i++) {
    const prefixe = `Capture ${i + 1}/${fichiers.length} : `;
    afficher(prefixe + 'ouverture…');
    try { captures.push(await lireCapture(fichiers[i], corps, t => afficher(prefixe + t), texte, fermeture)); }
    catch { echecs.push(fichiers[i].name || `image ${i + 1}`); }
  }
  if (!corps.isConnected) return;
  if (!captures.length) {
    corps.replaceChildren(h('p', { class: 'erreur' }, "Aucune image n'a pu être lue."), h('div', { class: 'boutons' }, h('button', { onclick: fermer }, 'Fermer')));
    return;
  }
  bilan(corps, fermer, c, captures, echecs, texte, enregistrer, apres);
}

// Bilan : un bloc par relais trouvé, avec ses captures et ses temps ; tout se corrige avant d'ajouter.
export function bilan(corps, fermer, c, captures, echecs, texte, enregistrer, apres) {
  const temps = consensusTemps(captures);
  const decoche = new Set();                // tours dont on refuse le temps
  const { groupes: rangees, sansTour } = grouper(captures);
  const debuts = estimerDebuts(rangees, temps);
  const tous = [];
  let precedente = null;
  rangees.forEach((caps, k) => {
    const lue = gommeDuGroupe(caps);
    const g = { id: id(), gomme: lue || precedente || 'RM', gommeLue: !!lue, p: String(debuts[k].p), confiance: debuts[k].confiance, dest: '' };
    precedente = g.gomme;
    caps.forEach(x => (x.groupe = g));
    tous.push(g);
  });
  sansTour.forEach(x => (x.groupe = null));

  const tourDe = x => lireNombre(x.L);
  const membres = g => captures.filter(x => x.groupe === g).sort((a, b) => (tourDe(a) ?? 1e9) - (tourDe(b) ?? 1e9));
  const actifs = () => tous.filter(g => membres(g).length).sort((a, b) => (tourDe(membres(a)[0]) ?? 1e9) - (tourDe(membres(b)[0]) ?? 1e9));
  const premierDe = g => Math.max(1, Math.round(lireNombre(g.p) ?? 1));
  // Dernier tour de course du relais : celui d'avant le début du suivant, sinon le dernier tour fini sur les captures.
  const finDe = (g, liste) => {
    const suivant = liste[liste.indexOf(g) + 1];
    const dernier = Math.max(0, ...membres(g).map(x => tourDe(x) ?? 0)) - 1;
    return Math.max(premierDe(g) - 1, suivant ? premierDe(suivant) - 1 : dernier);
  };
  const lignesDe = (g, liste) => {
    const p = premierDe(g);
    return lignesDuGroupe({ captures: membres(g), p, fin: finDe(g, liste), temps, decoche, tour0: !g.dest,
      essenceDepart: p === 1 && liste[0] === g ? String(c.essenceDepart || '100') : '' });
  };

  const zones = new Map();
  const contenuTemps = (g, liste) => {
    const p = premierDe(g), fin = finDe(g, liste);
    const tours = [];
    for (let t = p; t <= fin; t++) if (temps.get(t)) tours.push(t);
    if (!tours.length) return [h('p', { class: 'aide' }, 'Aucun temps lu pour ces tours.')];
    const exclus = new Set(lignesDe(g, liste).lignes.filter(l => l.exclu).map(l => Number(l.tour) + p - 1));
    return [h('div', { class: 'liste-temps' }, tours.map(t => h('label', { class: 'case-temps' + (exclus.has(t) ? ' exclu' : '') },
      h('input', { type: 'checkbox', checked: !decoche.has(t), onchange: e => { if (e.target.checked) decoche.delete(t); else decoche.add(t); majTemps(); } }),
      h('span', {}, `Tour ${t}`), h('b', {}, temps.get(t)), exclus.has(t) ? h('span', { class: 'aide' }, 'excl.') : null))),
    h('p', { class: 'aide' }, 'Décoche un temps mal lu. « excl. » = tour non utilisé dans le calcul (départ, sortie des puits ou tour d’arrêt).')];
  };
  const majTemps = () => { const liste = actifs(); for (const g of liste) zones.get(g)?.replaceChildren(...contenuTemps(g, liste)); };

  const ligneCapture = (x, liste) => {
    const L = h('input', { type: 'text', inputmode: 'numeric', class: 'petit-champ', value: x.L === null || x.L === undefined ? '' : String(x.L),
      placeholder: '?', 'aria-label': 'Tour en cours', oninput: e => { x.L = e.target.value; }, onchange: () => dessiner() });
    const entrees = x.pneus.map((v, i) => h('input', { type: 'text', inputmode: 'decimal', value: String(v ?? ''), placeholder: '?',
      'aria-label': PNEUS[i], oninput: e => { x.pneus[i] = e.target.value; } }));
    const ess = h('input', { type: 'text', inputmode: 'decimal', class: 'petit-champ', value: String(x.essence ?? ''), placeholder: '?',
      'aria-label': 'Essence', oninput: e => { x.essence = e.target.value; }, onchange: () => dessiner() });
    const options = [h('option', { value: '', selected: !x.groupe }, 'Ne pas utiliser')];
    liste.forEach((g, i) => options.push(h('option', { value: g.id, selected: x.groupe === g }, `Relais ${i + 1}`)));
    options.push(h('option', { value: '+' }, 'Nouveau relais'));
    const place = h('select', { 'aria-label': 'Relais de cette capture', onchange: e => {
      const v = e.target.value;
      if (v === '') x.groupe = null;
      else if (v === '+') {
        const g = { id: id(), gomme: x.gomme || 'RM', gommeLue: !!x.gomme, p: String(Math.max(1, (tourDe(x) ?? 2) - 1)), confiance: 'defaut', dest: '' };
        tous.push(g); x.groupe = g;
      } else x.groupe = tous.find(g => g.id === v) || null;
      dessiner();
    } }, options);
    const ligne = h('div', { class: 'capture' },
      h('div', { class: 'mini', onclick: () => ligne.classList.toggle('agrandie') }, x.miniature),
      h('div', { class: 'capture-champs' },
        h('div', { class: 'deux' }, h('label', {}, h('span', { class: 'aide' }, 'Tour en cours'), L), h('label', {}, h('span', { class: 'aide' }, 'Relais'), place)),
        h('div', { class: 'quatre' }, entrees.map((e, i) => h('label', {}, h('span', { class: 'aide' }, PNEUS[i]), e))),
        h('div', { class: 'deux' }, h('label', {}, h('span', { class: 'aide' }, 'Essence (%)'), ess),
          x.jauge ? h('div', { class: 'bas' }, boutonJauge(x.jauge, ess, lireNombre(x.essence) === null, v => { x.essence = v; dessiner(); })) : null),
        h('span', { class: 'aide' }, x.nom + (x.erreur ? ` · ${x.erreur}` : ''))));
    return ligne;
  };

  // Relais existant où l'on peut ajouter : il faut connaître son tour de départ (sinon les lignes seraient décalées)
  // et qu'aucun autre relais trouvé ne l'ait déjà pris.
  const departConnu = r => lireNombre(r.premierTour) !== null;
  const prisAilleurs = (r, g, liste) => liste.some(x => x !== g && x.dest === r.id);
  const carteGroupe = (g, i, liste) => {
    const caps = membres(g);
    const existant = g.dest ? c.relais.find(r => r.id === g.dest) : null;
    const zone = h('div', {});
    zones.set(g, zone);
    zone.replaceChildren(...contenuTemps(g, liste));
    const avert = [];
    if (!g.gommeLue && !existant) avert.push('Gomme non lue sur ces captures : choisis-la.');
    if (g.confiance === 'usure' || g.confiance === 'defaut') avert.push('Premier tour du relais deviné : vérifie le chiffre.');
    if (caps.some(x => tourDe(x) === null)) avert.push('Une capture n’a pas de tour en cours : tape-le, sinon elle est laissée de côté.');
    const sansEssence = caps.filter(x => lireNombre(x.essence) === null && tourDe(x) !== null).map(tourDe);
    if (sansEssence.length) avert.push(`Essence non lue (capture du tour ${sansEssence.join(', ')}) : touche « Placer la jauge » pour la mettre à la main.`);
    const rem = essenceRemonte(caps);
    if (rem !== null) avert.push(`L'essence remonte au tour ${rem} alors que les pneus sont les mêmes (plein sans changer les pneus) : la consommation de ce relais sera faussée.`);
    return h('section', { class: 'carte groupe' },
      h('div', { class: 'tete-relais' },
        pastille(existant ? existant.gomme : g.gomme),
        h('b', { class: 'titre-groupe' }, `Relais ${i + 1}`),
        h('select', { class: 'gomme', 'aria-label': 'Gomme', disabled: !!existant, onchange: e => { g.gomme = e.target.value; g.gommeLue = true; dessiner(); } },
          GOMMES.map(x => h('option', { value: x.code, selected: x.code === (existant ? existant.gomme : g.gomme) }, `${x.code} · ${x.nom}`)))),
      h('div', { class: 'deux' },
        h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Ajouter à'),
          h('select', { onchange: e => {
            g.dest = e.target.value;
            const r = c.relais.find(x => x.id === g.dest);
            if (r) { g.gomme = r.gomme; g.gommeLue = true; g.p = String(r.premierTour); g.confiance = 'saisi'; }
            dessiner();
          } }, h('option', { value: '' }, 'Un nouveau relais'),
          c.relais.map((r, k) => {
            const raison = !departConnu(r) ? ' (tour de départ inconnu)' : prisAilleurs(r, g, liste) ? ' (déjà choisi)' : '';
            return h('option', { value: r.id, selected: g.dest === r.id, disabled: !!raison && g.dest !== r.id },
              `Existant ${k + 1} · ${r.gomme}${r.note ? ' · ' + r.note : ''}${raison}`);
          }))),
        h('label', { class: 'champ' }, h('span', { class: 'etiquette' }, 'Commencé au tour'),
          h('input', { type: 'text', inputmode: 'numeric', class: 'petit-champ', value: g.p, disabled: !!existant,
            title: existant ? 'Tour de départ du relais existant' : '',
            oninput: e => { g.p = e.target.value; majTemps(); } }))),
      existant ? null : c.relais.some(r => !departConnu(r))
        ? h('p', { class: 'aide' }, 'Un relais tapé à la main ne peut pas recevoir de captures : son tour de départ dans la course n’est pas connu.') : null,
      avert.map(a => h('p', { class: 'avertissement' }, `${a}`)),
      ...caps.map(x => ligneCapture(x, liste)),
      h('span', { class: 'etiquette' }, 'Temps au tour'), zone);
  };

  const ajouter = () => {
    const liste = actifs();
    for (const [i, g] of liste.entries()) {
      if (lireNombre(g.p) === null || lireNombre(g.p) < 1) { toast(`Relais ${i + 1} : indique le tour où il commence`); return; }
      const r = g.dest ? c.relais.find(x => x.id === g.dest) : null;
      if (r && (!departConnu(r) || prisAilleurs(r, g, liste))) { toast(`Relais ${i + 1} : choisis un autre relais où l'ajouter`); return; }
    }
    let relais = 0, laisses = 0;
    for (const g of liste) {
      const existant = g.dest ? c.relais.find(r => r.id === g.dest) : null;
      const p = premierDe(g), fin = finDe(g, liste);
      const { lignes, ignorees } = lignesDe(g, liste);
      laisses += ignorees.length;
      if (existant) { fusionner(existant, lignes); existant.premierTour = String(p); }
      else c.relais.push({ id: id(), gomme: g.gomme, note: `Captures · tours ${p} à ${fin}`, premierTour: String(p), lignes });
      relais++;
    }
    enregistrer();
    toast(`${pl(relais, 'relais')} ajouté${relais > 1 ? 's' : ''}${laisses ? ` (${pl(laisses, 'capture')} laissée${laisses > 1 ? 's' : ''} de côté)` : ''}`);
    fermer();
    apres();
  };

  const dessiner = () => {
    const haut = corps.scrollTop;
    const liste = actifs();
    const ecartees = captures.filter(x => !x.groupe);
    corps.replaceChildren(...[
      h('p', { class: 'aide' }, `${pl(captures.length, 'capture')} lue${captures.length > 1 ? 's' : ''}, ${pl(liste.length, 'relais')} trouvé${liste.length > 1 ? 's' : ''}. Vérifie, corrige si besoin, puis ajoute.`),
      texte.ok ? null : h('p', { class: 'avertissement' }, 'La lecture du texte (tours, temps, gomme) n’a pas marché, sûrement pas d’Internet : tape le tour en cours de chaque capture.'),
      echecs.length ? h('p', { class: 'avertissement' }, `Image non lue : ${echecs.join(', ')}`) : null,
      ...liste.map((g, i) => carteGroupe(g, i, liste)),
      ecartees.length ? h('section', { class: 'carte' }, h('h2', {}, 'Captures non utilisées'),
        h('p', { class: 'aide' }, 'Choisis un relais pour les utiliser (tape d’abord leur tour en cours s’il manque).'),
        ...ecartees.map(x => ligneCapture(x, liste))) : null,
      h('div', { class: 'boutons' },
        h('button', { class: 'principal', disabled: !liste.length, onclick: ajouter }, liste.length ? `Ajouter ${pl(liste.length, 'relais')}` : 'Rien à ajouter'),
        h('button', { onclick: fermer }, 'Annuler'))].filter(Boolean));
    corps.scrollTop = haut;
  };
  dessiner();
}

// Bouton de l'écran Relevés : choisir toutes les captures d'un coup (plusieurs relais), elles sont rangées toutes seules.
export function boutonLectureMultiple(c, enregistrer, apres) {
  const entree = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => {
    const fichiers = [...entree.files];
    entree.value = '';
    if (fichiers.length) importerLot(c, fichiers, enregistrer, apres);
  } });
  return h('span', {}, entree, h('button', { class: 'principal', onclick: () => entree.click() }, libelle('photo', 'Lire toutes les captures (plusieurs relais)')));
}
