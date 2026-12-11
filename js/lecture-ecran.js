// Fenêtre « Lire des captures » : capture PS5 (ou photo de la télé), mesure des jauges, lecture des temps,
// puis ajout au relais après vérification.
import { mesurerPneus, mesurerEssence, preparerTexte, lireGomme, redresser, estCapture, ZONES, compterRangees, zoneRangee, deduireTours, lireUnTemps } from './lecture.js';
import { lireNombre, nomGomme } from './calc.js';
import { h, toast } from './ui.js';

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

// ---------- Fenêtre ----------
function fenetre(titre) {
  const corps = h('div', { class: 'fenetre-corps' });
  const fond = h('div', { class: 'fenetre-fond', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre },
    h('div', { class: 'fenetre' },
      h('div', { class: 'fenetre-tete' }, h('h2', {}, titre), h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: () => fermer() }, '✕')),
      corps));
  const fermer = () => { fond.remove(); document.body.classList.remove('sans-defilement'); };
  document.body.append(fond); document.body.classList.add('sans-defilement');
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
function choisirCoins(corps, source) {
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
      consigne.textContent = coins.length < 4 ? `Touche le coin de l'image de la télé ${NOMS[coins.length]} (${coins.length + 1}/4).` : 'Les 4 coins sont placés.';
      ok4.disabled = coins.length < 4;
    };
    vue.addEventListener('pointerdown', e => {
      if (coins.length >= 4) return;
      const b = vue.getBoundingClientRect();
      coins.push([((e.clientX - b.left) / b.width) * source.width, ((e.clientY - b.top) / b.height) * source.height]);
      dessiner();
    });
    const ok4 = h('button', { class: 'principal', onclick: () => ok(coins) }, 'Lire');
    corps.replaceChildren(
      h('p', { class: 'aide' }, "C'est une photo de l'écran : pour la redresser, touche les 4 coins de l'image du jeu, dans l'ordre."),
      consigne, vue,
      h('div', { class: 'boutons' }, h('button', { onclick: () => { coins.length = 0; dessiner(); } }, 'Recommencer'), ok4,
        h('button', { class: 'discret', onclick: () => ok(null) }, "C'est une capture")));
    dessiner();
  });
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
      pneus.includes(null) || essence === null ? h('p', { class: 'avertissement' }, '⚠️ Une jauge n’a pas été trouvée : vérifie ou tape la valeur.') : null,
      zoneGomme,
      h('span', { class: 'etiquette' }, 'Temps au tour lus'), zoneTemps,
      h('div', { class: 'boutons' }, h('button', { class: 'principal', onclick: ajouter }, 'Ajouter au relais'),
        h('button', { onclick: () => terminer(false) }, total > 1 && numero < total ? 'Passer' : 'Annuler'))].filter(Boolean));
    majNote();

    try {
      const t = await lireTexte(img, texte => { zoneTemps.textContent = texte; });
      liste = t.liste;
      if (liste.tourEnCours !== null && !enCours.value) { enCours.value = String(liste.tourEnCours); majNote(); }
      zoneGomme.textContent = t.gomme
        ? (t.gomme === r.gomme ? `Gomme lue : ${t.gomme} (${nomGomme(t.gomme)}).` : `⚠️ Gomme lue : ${t.gomme}, mais ce relais est en ${r.gomme}.`)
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
  return h('span', {}, entree, h('button', { onclick: () => entree.click() }, '📷 Lire des captures'));
}
