// Lecture d'une capture d'écran GT7 (calculs purs, testés par tests/lecture-test.mjs).
// Image = { width, height, data } (RGBA, comme un ImageData de canvas).
// Les positions viennent de captures en 2000 × 1125 (2026-12-11) ; elles sont mises à l'échelle de l'image.

export const REF = { w: 2000, h: 1125 };

// Barres des pneus : colonne au milieu de la barre, haut et bas exacts de la barre (le décor derrière peut être rouge).
export const BARRES = [
  { nom: 'AvG', x: 366, y0: 1000, y1: 1036 }, { nom: 'AvD', x: 454, y0: 1000, y1: 1036 },
  { nom: 'ArG', x: 366, y0: 1056, y1: 1093 }, { nom: 'ArD', x: 454, y0: 1056, y1: 1093 },
];
// Jauge d'essence : arc en demi-cercle de E (gauche, 180°) à F (droite, 0°).
export const ARC = { cx: 545, cy: 1044, r: 38 };
// Zones de texte : gomme (au-dessus de la voiture).
export const ZONES = {
  gomme: { x0: 393, y0: 982, x1: 430, y1: 1008 },
};
// Liste des temps au tour (à droite) : une rangée tous les 35,375 px ; en haut le tour en cours (« --:--.--- »),
// puis les tours précédents. Chaque rangée a une case claire avec le numéro (chiffres foncés) et le temps (blanc).
export const LISTE = { y0: 371, pas: 35.375, demi: 15, xCase: 1806, numero: { x0: 1800, x1: 1843 }, temps: { x0: 1850, x1: 1962 } };

// Nombre de rangées de la liste (cases claires l'une sous l'autre, à partir du haut).
export function compterRangees(img) {
  const sx = img.width / REF.w, sy = img.height / REF.h;
  let n = 0;
  for (let i = 0; i < 30; i++) {
    const y = (LISTE.y0 + i * LISTE.pas) * sy;
    let clairs = 0;
    for (let d = -6; d <= 6; d += 3) for (const dx of [-2, 0, 2]) {
      const c = px(img, (LISTE.xCase + dx) * sx, y + d * sy);
      if (Math.min(...c) > 170 && Math.max(...c) - Math.min(...c) < 45) clairs++;
    }
    if (clairs < 12) break;
    n++;
  }
  return n;
}
export const zoneRangee = (i, quoi) => ({ ...LISTE[quoi], y0: LISTE.y0 + i * LISTE.pas - LISTE.demi, y1: LISTE.y0 + i * LISTE.pas + LISTE.demi });

// Numéros et temps lus rangée par rangée → { tourEnCours, tours: [{ tour, temps }] }.
// Le numéro de la rangée i vaut (tour en cours − i) : on garde le tour en cours le plus souvent trouvé.
export function deduireTours(numeros, textesTemps) {
  const votes = new Map();
  numeros.forEach((n, i) => { if (Number.isInteger(n) && n > 0) votes.set(n + i, (votes.get(n + i) || 0) + 1); });
  if (!votes.size) return { tourEnCours: null, tours: [] };
  const L = [...votes.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const tours = [];
  textesTemps.forEach((t, i) => {
    const temps = lireUnTemps(t);
    if (i > 0 && temps && L - i >= 1) tours.push({ tour: L - i, temps });
  });
  return { tourEnCours: L, tours: tours.sort((a, b) => a.tour - b.tour) };
}
// « 2:04.847 » dans un texte lu (O → 0, l → 1…) ; null si absent.
export function lireUnTemps(texte) {
  const t = String(texte ?? '').replace(/[Oo]/g, '0').replace(/[|Il]/g, '1').replace(/\s+/g, '');
  const m = t.match(/(\d{1,2})[:.](\d{2})[.,:](\d{3})/);
  return m && Number(m[2]) < 60 ? `${Number(m[1])}:${m[2]}.${m[3]}` : null;
}

const px = (img, x, y) => {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return [0, 0, 0];
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
const estBlanc = ([r, g, b]) => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 60;
const estRouge = ([r, g, b]) => r > 120 && r > g * 1.7 && r > b * 1.7;

// Usure des 4 pneus (% qui reste) : partie blanche ÷ (blanche + rouge) de chaque barre.
// Rend [AvG, AvD, ArG, ArD] ; null pour une barre introuvable.
export function mesurerPneus(img) {
  const sx = img.width / REF.w, sy = img.height / REF.h;
  return BARRES.map(b => {
    let meilleur = null;
    for (let dx = -3; dx <= 3; dx++) {
      let blanc = 0, rouge = 0;
      for (let y = (b.y0 + 1) * sy; y <= (b.y1 - 1) * sy; y++) {
        const c = px(img, (b.x + dx) * sx, y);
        if (estBlanc(c)) blanc++; else if (estRouge(c)) rouge++;
      }
      if (!meilleur || blanc + rouge > meilleur.blanc + meilleur.rouge) meilleur = { blanc, rouge };
    }
    const attendu = 34 * sy; // une barre fait environ 37 px de haut en 1125
    if (!meilleur || meilleur.blanc + meilleur.rouge < attendu * 0.6) return null;
    return Math.round((meilleur.blanc / (meilleur.blanc + meilleur.rouge)) * 100);
  });
}

// Essence (% qui reste) : jusqu'où l'arc est blanc en partant de E. null si l'arc est introuvable.
export function mesurerEssence(img) {
  const sx = img.width / REF.w, sy = img.height / REF.h;
  const blancA = a => {
    const t = (a * Math.PI) / 180;
    for (let d = -4; d <= 4; d++) {
      const r = ARC.r + d;
      const c = px(img, (ARC.cx + r * Math.cos(t)) * sx, (ARC.cy - r * Math.sin(t)) * sy);
      if (Math.min(...c) > 205) return true;
    }
    return false;
  };
  // Le bout E (175 à 180°) est blanc dès qu'il reste de l'essence ; sinon pas de jauge lisible (ou réservoir vide).
  let dernier = null, trou = 0;
  for (let a = 180; a >= 0; a -= 0.5) {
    if (blancA(a)) { dernier = a; trou = 0; } else if (dernier !== null && ++trou > 8) break;
    if (dernier === null && a < 172) return null;
  }
  if (dernier === null) return null;
  return Math.round(((180 - dernier) / 180) * 100);
}

// Zone autour de la jauge d'essence (pour la placer à la main quand la lecture échoue).
export const ZONE_JAUGE = { x0: 465, y0: 970, x1: 625, y1: 1065 };

// Découpe la zone de la jauge d'essence de l'image → { width, height, data }.
export function rognerJauge(img) {
  const sx = img.width / REF.w, sy = img.height / REF.h;
  const x0 = Math.max(0, Math.round(ZONE_JAUGE.x0 * sx)), y0 = Math.max(0, Math.round(ZONE_JAUGE.y0 * sy));
  const w = Math.max(1, Math.min(img.width - x0, Math.round((ZONE_JAUGE.x1 - ZONE_JAUGE.x0) * sx)));
  const hh = Math.max(1, Math.min(img.height - y0, Math.round((ZONE_JAUGE.y1 - ZONE_JAUGE.y0) * sy)));
  const data = new Uint8ClampedArray(w * hh * 4);
  for (let y = 0; y < hh; y++) {
    const debut = ((y0 + y) * img.width + x0) * 4;
    data.set(img.data.subarray(debut, debut + w * 4), y * w * 4);
  }
  return { width: w, height: hh, data };
}

// Point de la jauge (en pixels de l'image de référence 2000 × 1125) → essence en %.
// E = à gauche (0 %), F = à droite (100 %) ; un point sous la ligne du centre compte pour le bout le plus proche.
export function pourcentDepuisPoint(x, y) {
  const a = (Math.atan2(ARC.cy - y, x - ARC.cx) * 180) / Math.PI;   // 0 à 180 au-dessus du centre
  const sur = a >= 0 ? a : a < -90 ? 180 : 0;
  return Math.round(((180 - sur) / 180) * 100);
}
// Essence en % → point de la jauge à la distance r du centre (r par défaut : sur l'arc).
export function pointDuPourcent(p, r = ARC.r) {
  const t = ((180 - p * 1.8) * Math.PI) / 180;
  return { x: ARC.cx + r * Math.cos(t), y: ARC.cy - r * Math.sin(t) };
}

// Transforme une zone de texte en texte noir sur fond blanc, agrandie (pour la lecture du texte).
// clair = texte blanc sur fond sombre ; sinon texte foncé sur fond clair. Rend { width, height, data }.
export function preparerTexte(img, zone, agrandir = 3, clair = true, seuil = clair ? 150 : 110) {
  const sx = img.width / REF.w, sy = img.height / REF.h;
  const x0 = zone.x0 * sx, y0 = zone.y0 * sy, w = (zone.x1 - zone.x0) * sx, hh = (zone.y1 - zone.y0) * sy;
  const W = Math.round(w * agrandir), H = Math.round(hh * agrandir);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = px(img, x0 + x / agrandir, y0 + y / agrandir);
    const v = (clair ? Math.min(...c) > seuil : Math.max(...c) < seuil) ? 0 : 255;
    const i = (y * W + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}

// Texte lu dans la liste des temps → { tours: [{ tour, temps }], tourEnCours }.
// Lignes du genre « 8 2:04.847 » ; la ligne « 9 --:--.--- » est le tour en cours.
export function lireListeTemps(texte) {
  const tours = [];
  let tourEnCours = null;
  for (const brut of String(texte).split(/\n/)) {
    const l = brut.replace(/[Oo]/g, '0').replace(/[|Il]/g, '1').replace(/\s+/g, ' ').trim();
    const m = l.match(/^(\d{1,3})\s*[^\d-]?\s*(\d{1,2})[:.](\d{2})[.,:](\d{3})/);
    if (m) {
      tours.push({ tour: Number(m[1]), temps: `${Number(m[2])}:${m[3]}.${m[4]}` });
      continue;
    }
    const c = l.match(/^(\d{1,3})\s*-/);
    if (c) tourEnCours = Number(c[1]);
  }
  const vus = new Set();
  const uniques = tours.filter(t => (vus.has(t.tour) ? false : vus.add(t.tour)));
  if (tourEnCours === null && uniques.length) tourEnCours = Math.max(...uniques.map(t => t.tour)) + 1;
  return { tours: uniques.sort((a, b) => a.tour - b.tour), tourEnCours };
}

// Gomme lue (« RS », « R5 »…) → code connu ou null.
export function lireGomme(texte) {
  const t = String(texte).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/5/g, 'S').replace(/0/g, 'C');
  const m = t.match(/(CH|CM|CS|SH|SM|SS|RH|RM|RS|IM|W)/);
  return m ? m[1] : null;
}

// ---------- Photo de l'écran prise de biais : redressement par les 4 coins ----------

// Homographie qui envoie les 4 points « de » sur les 4 points « vers » ([[x, y] × 4]).
// Rend une fonction (x, y) → [x', y'].
export function homographie(de, vers) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = de[i], [u, v] = vers[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  const h = resoudre(A, B);
  return (x, y) => {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
}

function resoudre(A, B) {
  const n = B.length;
  const M = A.map((l, i) => [...l, B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    [M[c], M[p]] = [M[p], M[c]];
    for (let i = 0; i < n; i++) {
      if (i === c) continue;
      const f = M[i][c] / M[c][c];
      for (let j = c; j <= n; j++) M[i][j] -= f * M[c][j];
    }
  }
  return M.map((l, i) => l[n] / l[i]);
}

// Photo + 4 coins de l'écran (haut-gauche, haut-droit, bas-droit, bas-gauche) → image redressée en 2000 × 1125.
export function redresser(img, coins, W = REF.w, H = REF.h) {
  const versPhoto = homographie([[0, 0], [W, 0], [W, H], [0, H]], coins);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [sx, sy] = versPhoto(x + 0.5, y + 0.5);
    const c = px(img, sx, sy);
    const i = (y * W + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}

// Une capture PS5 a le format 16:9 ; une photo d'écran, en général non.
export const estCapture = img => Math.abs(img.width / img.height - 16 / 9) < 0.04;

// Caméra posée près de la télé et pointée sur les 4 barres des pneus seulement (mode course).
// BLOC = rectangle qui entoure les 4 barres, en coordonnées de capture ; coins = ses 4 coins sur la photo
// (haut gauche, haut droite, bas droite, bas gauche). On lit chaque barre à travers l'homographie.
// Image floue : les pixels du passage rouge/blanc ne sont ni l'un ni l'autre et ne comptent pas.
export const BLOC = { x0: 361, y0: 1000, x1: 459, y1: 1093 };
export function mesurerBloc(img, coins) {
  const versPhoto = homographie([[BLOC.x0, BLOC.y0], [BLOC.x1, BLOC.y0], [BLOC.x1, BLOC.y1], [BLOC.x0, BLOC.y1]], coins);
  const [ax, ay] = versPhoto(BLOC.x0, BLOC.y0), [bx, by] = versPhoto(BLOC.x0, BLOC.y1);
  const pas = Math.max(0.25, Math.min(1, (BLOC.y1 - BLOC.y0) / Math.max(1, Math.hypot(bx - ax, by - ay))));  // ~1 pixel de photo
  return BARRES.map(b => {
    let meilleur = null;
    for (let dx = -3; dx <= 3; dx++) {
      let blanc = 0, rouge = 0, n = 0;
      for (let y = b.y0 + 1; y <= b.y1 - 1; y += pas) {
        const [x, yy] = versPhoto(b.x + dx, y);
        const c = px(img, x, yy); n++;
        if (estBlanc(c)) blanc++; else if (estRouge(c)) rouge++;
      }
      if (!meilleur || blanc + rouge > meilleur.blanc + meilleur.rouge) meilleur = { blanc, rouge, n };
    }
    if (!meilleur || meilleur.blanc + meilleur.rouge < meilleur.n * 0.5) return null;
    return Math.round((meilleur.blanc / (meilleur.blanc + meilleur.rouge)) * 100);
  });
}

// Médiane de chaque pneu sur les dernières mesures (une photo ratée ne fait pas sauter la valeur).
export function medianeUsure(liste) {
  return [0, 1, 2, 3].map(i => {
    const v = liste.map(u => u?.[i]).filter(Number.isFinite).sort((a, b) => a - b);
    return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
  });
}
