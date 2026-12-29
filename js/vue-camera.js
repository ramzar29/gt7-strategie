// Vue de la caméra des barres (0.17.0) : image, rectangles verts et usure, depuis le Pilote (caméra d'un autre téléphone
// par le Wi-Fi, ou caméra de cet appareil). « Modifier » : bouger, agrandir ou tourner les rectangles, ou une seule barre.
// Toutes les coordonnées sont en pixels de la caméra (le SVG a la même échelle que l'image).
import { poseDepuisCentres, cadres } from './barres.js';
import { fenetre } from './lecture-ecran.js';
import { ETATS_CAMERA } from './ps5.js';
import { h, s, toast } from './ui.js';

const PAUSE = 900;   // ms entre deux images

// demander(question) → réponse de camera-barres.js (`repondre`) ; eteindre : caméra de cet appareil seulement.
export function ouvrirVueCamera({ demander, eteindre = null }) {
  let ouverte = true, minuterie = null, pres = true, vue = null, edition = null, occupe = false;
  const { corps, fermer } = fenetre('Caméra', () => { ouverte = false; clearTimeout(minuterie); });
  const etat = h('p', { class: 'aide', role: 'status' }, 'Image de la caméra…');
  const image = s('image', { preserveAspectRatio: 'none' }), dessin = s('g', {});
  const svg = s('svg', { class: 'vue-camera', role: 'img', 'aria-label': 'Image de la caméra' }, image, dessin);
  const boutons = h('div', { class: 'boutons' });
  corps.append(etat, svg, boutons);

  // ---- Affichage
  const polygone = (c, classe) => s('polygon', { class: classe, points: c.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ') });
  const dessiner = () => {
    if (!vue) return;
    svg.setAttribute('viewBox', `${vue.x} ${vue.y} ${vue.w} ${vue.h}`);
    svg.style.aspectRatio = `${vue.w} / ${vue.h}`;
    for (const [k, v] of Object.entries({ href: vue.image, x: vue.x, y: vue.y, width: vue.w, height: vue.h })) image.setAttribute(k, v);
    if (edition) {
      const p = poseDepuisCentres(edition.centres, edition.dw, edition.dh);
      dessin.replaceChildren(...(p ? cadres(p) : []).map((c, i) => polygone(c, i === edition.choisie ? 'choisie' : 'modifiee')));
      return;
    }
    const taille = Math.max(12, vue.h * 0.045);
    dessin.replaceChildren(...(vue.cadres || []).flatMap((c, i) => {
      const u = vue.usure?.[i], x = (c[2][0] + c[3][0]) / 2, y = Math.max(c[2][1], c[3][1]) + taille * 1.1;
      return [polygone(c, ''), Number.isFinite(u) ? s('text', { x, y, 'font-size': taille, 'text-anchor': 'middle' }, `${Math.round(u)} %`) : null];
    }).filter(Boolean));
  };
  const bouton = (texte, action, classe = '') => h('button', { class: classe, onclick: action }, texte);
  const dessinerBoutons = () => {
    if (edition) {
      boutons.replaceChildren(
        bouton('−', () => transformer(1 / 1.04, 0)), bouton('+', () => transformer(1.04, 0)),
        bouton('↺', () => transformer(1, -1)), bouton('↻', () => transformer(1, 1)),
        bouton('Caler sur les barres', () => poser(false), 'principal'), bouton('Garder tel quel', () => poser(true)),
        bouton('Annuler', () => { edition = null; dessiner(); dessinerBoutons(); suite(0); }));
      ['Plus petit', 'Plus grand', 'Tourner à gauche', 'Tourner à droite'].forEach((t, i) => boutons.children[i].setAttribute('aria-label', t));
      return;
    }
    boutons.replaceChildren(...[
      vue?.zoom ? bouton('Zoom −', () => commander({ q: 'zoom', sens: -1 })) : null,
      vue?.zoom ? bouton('Zoom +', () => commander({ q: 'zoom', sens: 1 })) : null,
      vue?.cadres ? bouton(pres ? 'Voir tout' : 'Voir de près', () => { pres = !pres; dessinerBoutons(); suite(0); }) : null,
      vue ? bouton('Modifier', modifier, 'principal') : null,
      vue ? bouton(vue.etat === 'manuel' ? 'Automatique' : 'Chercher', () => commander({ q: 'chercher' })) : null,
      eteindre ? bouton('Éteindre la caméra', () => { fermer(); eteindre(); }, 'discret') : null].filter(Boolean));
  };

  // ---- Échanges avec la caméra
  const suite = ms => { clearTimeout(minuterie); if (ouverte && !edition) minuterie = setTimeout(() => commander({ q: 'voir' }), ms); };
  async function commander(d) {
    if (occupe) { if (d.q !== 'voir') setTimeout(() => ouverte && commander(d), 200); else suite(200); return null; }
    occupe = true; clearTimeout(minuterie);
    let r = null;
    try {
      r = await demander({ ...d, pres });
      if (!r || r.erreur) throw new Error(r?.erreur || 'pas de réponse');
      if (!ouverte) return null;
      if (!edition || d.q === 'poser') {
        const avant = vue; vue = r;
        etat.textContent = `Caméra : ${ETATS_CAMERA[r.etat] || '…'}`; etat.className = r.etat === 'perdues' ? 'avertissement' : 'aide';
        if (d.q === 'poser' && r.cale !== false) edition = null;
        dessiner();
        if (d.q === 'poser' || !avant || avant.etat !== r.etat || !!avant.cadres !== !!r.cadres || avant.zoom !== r.zoom) dessinerBoutons();
      }
    } catch (e) {
      if (ouverte) { etat.textContent = `Image pas reçue (${e.message}). Nouvel essai…`; etat.className = 'avertissement'; }
      r = null;
    } finally { occupe = false; }
    suite(PAUSE);
    return r;
  }

  // ---- Modifier les rectangles
  function modifier() {
    if (!vue) return;
    clearTimeout(minuterie);
    let { centres, dw, dh } = vue;
    if (!centres) {   // rien de trouvé : motif droit au milieu de l'image
      const H = vue.h * 0.12, X = vue.x + vue.w / 2, Y = vue.y + vue.h / 2;
      centres = [[-1.17, -0.753], [1.17, -0.753], [-1.17, 0.753], [1.17, 0.753]].map(([a, b]) => [X + a * H, Y + b * H]); dw = 0.17; dh = 0.5;
    }
    edition = { centres: centres.map(c => [...c]), dw, dh, choisie: null };
    etat.className = 'aide';
    etat.textContent = 'Glisse à côté des barres pour tout bouger, ou une barre pour elle seule. Deux doigts : agrandir et tourner.';
    dessiner(); dessinerBoutons();
  }
  const milieu = () => [0, 1].map(k => edition.centres.reduce((t, c) => t + c[k], 0) / 4);
  function transformer(echelle, degres, autour = milieu()) {
    const a = degres * Math.PI / 180, c = Math.cos(a) * echelle, d = Math.sin(a) * echelle;
    appliquer(edition.centres.map(([x, y]) => { x -= autour[0]; y -= autour[1]; return [autour[0] + c * x - d * y, autour[1] + d * x + c * y]; }));
  }
  // Refuse une forme impossible (barres croisées).
  const appliquer = centres => { if (poseDepuisCentres(centres, edition.dw, edition.dh)) edition.centres = centres; dessiner(); };
  async function poser(fixe) {
    const r = await commander({ q: 'poser', centres: edition.centres, dw: edition.dw, dh: edition.dh, fixe });
    if (r?.cale === false) toast('Pas de barres à cet endroit : approche mieux les lignes, ou « Garder tel quel »');
    else if (r) toast(fixe ? 'Lignes gardées telles quelles' : 'Lignes calées sur les barres');
  }
  const doigts = new Map();
  const point = e => { const m = svg.getScreenCTM().inverse(); return [m.a * e.clientX + m.c * e.clientY + m.e, m.b * e.clientX + m.d * e.clientY + m.f]; };
  svg.addEventListener('pointerdown', e => {
    if (!edition) return;
    e.preventDefault(); try { svg.setPointerCapture(e.pointerId); } catch { /* pointeur simulé */ }
    const p = point(e); doigts.set(e.pointerId, p);
    if (doigts.size > 1) { edition.choisie = null; dessiner(); return; }
    const c = edition.centres, haut = Math.hypot(c[2][0] - c[0][0], c[2][1] - c[0][1]) / 1.506;   // hauteur d'une barre
    const d = c.map(q => Math.hypot(q[0] - p[0], q[1] - p[1])), i = d.indexOf(Math.min(...d));
    edition.choisie = d[i] < haut * 0.6 ? i : null; dessiner();
  });
  svg.addEventListener('pointermove', e => {
    const a = doigts.get(e.pointerId); if (!edition || !a) return;
    const b = point(e), autre = [...doigts].find(([id]) => id !== e.pointerId)?.[1];
    if (autre) {   // deux doigts : l'autre reste le centre
      const v = [a[0] - autre[0], a[1] - autre[1]], w = [b[0] - autre[0], b[1] - autre[1]], l = Math.hypot(...v);
      if (l > 1) transformer(Math.hypot(...w) / l, (Math.atan2(w[1], w[0]) - Math.atan2(v[1], v[0])) * 180 / Math.PI, autre);
    } else appliquer(edition.centres.map((c, i) => (edition.choisie === null || edition.choisie === i ? [c[0] + b[0] - a[0], c[1] + b[1] - a[1]] : c)));
    doigts.set(e.pointerId, b);
  });
  for (const t of ['pointerup', 'pointercancel']) svg.addEventListener(t, e => doigts.delete(e.pointerId));

  dessinerBoutons();
  commander({ q: 'voir' });
  return fermer;
}
