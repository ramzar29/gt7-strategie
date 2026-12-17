// Petits outils d'écran.

// h('div', { class: 'x', onclick: f }, enfant, …) ; les enfants null/false sont ignorés.
export function h(tag, attrs = {}, ...enfants) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) el.append(e instanceof Node ? e : String(e));
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...enfants) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) el.append(e instanceof Node ? e : String(e));
  return el;
}

// Icônes simples dessinées au trait (24 × 24), à la place des emojis.
const ICONES = {
  drapeau: ['M5 21V4', 'M5 4h11l-2 4 2 4H5'],
  liste: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'],
  trophee: ['M8 21h8', 'M12 17v4', 'M7 4h10v5a5 5 0 0 1-10 0V4z', 'M7 6H4v1a3 3 0 0 0 3 3', 'M17 6h3v1a3 3 0 0 1-3 3'],
  reglages: ['M4 6h9', 'M17 6h3', 'M15 4v4', 'M4 12h3', 'M11 12h9', 'M9 10v4', 'M4 18h11', 'M19 18h1', 'M17 16v4'],
  plus: ['M12 5v14', 'M5 12h14'],
  copier: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  poubelle: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  photo: ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  jauge: ['M4 17a8 8 0 1 1 16 0', 'M12 17l4-5'],
  arret: ['M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z'],
  fermer: ['M6 6l12 12', 'M18 6L6 18'],
};
export function icone(nom) {
  return s('svg', { viewBox: '0 0 24 24', class: 'icone-svg', 'aria-hidden': 'true' }, (ICONES[nom] || []).map(d => s('path', { d })));
}
// Bouton avec icône et texte.
export const libelle = (nom, texte) => h('span', { class: 'avec-icone' }, icone(nom), texte);

// Pastille d'une gomme : 2 lettres ; couleur = dureté (soft rouge, medium jaune, hard blanc, IM vert, W bleu),
// épaisseur de l'anneau = catégorie (Confort fin, Sport moyen, Racing épais). taille : '' | 'grande' | 'petite'.
export function pastille(code, taille = '', memes = false, titre = '') {
  const c = String(code || '');
  let d = 'i', k = 's';
  if (c === 'W') d = 'w';
  else if (c.length === 2 && 'CSR'.includes(c[0]) && 'SMH'.includes(c[1])) { k = c[0].toLowerCase(); d = c[1].toLowerCase(); }
  return h('span', { class: `pastille d-${d} k-${k}${taille ? ' ' + taille : ''}${memes ? ' memes' : ''}`, title: titre || null }, c);
}
// Classe de couleur d'une gomme (pour la barre des relais).
export const classeGomme = code => (code === 'W' ? 'd-w' : code === 'IM' ? 'd-i' : `d-${String(code || ' ').slice(-1).toLowerCase()}`);

let minuterie;
export function toast(texte) {
  let t = document.querySelector('.toast');
  if (!t) { t = h('div', { class: 'toast' }); document.body.append(t); }
  t.textContent = texte; t.classList.add('visible');
  clearTimeout(minuterie); minuterie = setTimeout(() => t.classList.remove('visible'), 2500);
}

// Nombre affiché à la française : 1,25
export const fr = (n, dec = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toFixed(dec).replace('.', ','));
