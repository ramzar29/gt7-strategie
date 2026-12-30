// Usure des pneus lue sur une photo de la télé, sans rien placer (0.16.0). Module pur, testé (tests/barres-test.mjs).
// Idée : les 4 barres du jeu sont toujours espacées pareil. On cherche donc un MOTIF RIGIDE (position, échelle,
// rotation), puis on le cale sur les arêtes des 4 rectangles ensemble : une seule perspective, une seule taille.
// Unité du motif : la hauteur d'une barre ; origine au milieu du bloc. Ordre des barres : AvG, AvD, ArG, ArD.
const REF = { h: 37.5, w: 12, ex: 88, ey: 56.5 };                      // mesuré sur les captures 2000 × 1125
const HX = REF.ex / 2 / REF.h, HY = REF.ey / 2 / REF.h, DW = REF.w / 2 / REF.h;
export const CENTRES = [[-HX, -HY], [HX, -HY], [-HX, HY], [HX, HY]];
// Le contour gris autour de chaque barre est toujours à cette distance de l'arête : il se voit même quand la barre
// blanche se confond avec un capot blanc.
const CONTOUR = 0.095;
// Avec barres : ≥ 0,91 dans les essais ; sans barres : ≤ 0,85.
export const NOTE_MIN = 0.88;

// Blanc ou rouge (même pâle ou rosé, image de télé trop exposée) = haut ; contour gris, ciel bleu, ombre = bas.
const valeur = (r, g, b) => Math.max(0, Math.min(250, (r + g + b) / 3 + 1.5 * (r - (g + b) / 2)));

// ---- Perspective (matrice 3 × 3) : motif → pixels de la photo
const projeter = (M, u, v) => { const z = M[6] * u + M[7] * v + M[8]; return [(M[0] * u + M[1] * v + M[2]) / z, (M[3] * u + M[4] * v + M[5]) / z]; };
const produit = (A, B) => { const R = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return R.map(v => v / R[8]); };

// ---- Image réduite en « valeur »
function reduire(img, max = 480) {
  const k = Math.max(1, Math.max(img.width, img.height) / max), W = Math.floor(img.width / k), H = Math.floor(img.height / k), v = new Float32Array(W * H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k)), y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k));
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const o = (j * img.width + i) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
    v[y * W + x] = valeur(r / n, g / n, b / n);
  }
  return { v, W, H, k };
}
const lire = (m, x, y) => {
  x -= 0.5; y -= 0.5; if (!(x >= 0 && y >= 0 && x < m.W - 1 && y < m.H - 1)) return -1;
  const i = x | 0, j = y | 0, a = x - i, b = y - j, o = j * m.W + i;
  return (m.v[o] * (1 - a) + m.v[o + 1] * a) * (1 - b) + (m.v[o + m.W] * (1 - a) + m.v[o + m.W + 1] * a) * b;
};

// ---- Note d'un motif posé : part du contour des barres qui est « clair dedans, plus sombre juste dehors »
const DI = 0.07, DE = 0.09, POIDS = [0.35, 0.35, 0.15, 0.15];
const CONTOURS = [];
for (let i = 0; i < 9; i++) { const y = -0.44 + i * 0.11; CONTOURS.push([-1, 0, 0, y], [1, 0, 1, y]); }
for (const x of [-0.55, 0, 0.55]) CONTOURS.push([0, -1, 2, x], [0, 1, 3, x]);
function noter(m, f, C = 30, dw = DW, dh = 0.5) {
  let total = 0;
  for (const [cx, cy] of CENTRES) {
    const s = [0, 0, 0, 0], n = [0, 0, 0, 0];
    for (const [nx, ny, c, t] of CONTOURS) {
      const x = nx ? nx * dw : t * dw, y = nx ? t * 2 * dh : ny * dh;
      const a = lire(m, ...f(cx + x - nx * DI, cy + y - ny * DI)), b = lire(m, ...f(cx + x + nx * DE, cy + y + ny * DE));
      s[c] += a < 0 || b < 0 ? -1 : Math.max(-1, Math.min(1, (a - b) / C)); n[c]++;
    }
    for (let c = 0; c < 4; c++) total += POIDS[c] * s[c] / n[c] / 4;
  }
  return total;
}

// ---- Recherche dans toute l'image
// Une passe : d'abord les rectangles isolés qui ressemblent à une barre (à toutes les tailles), puis chaque paire de
// rectangles donne une position, une échelle et une rotation ; le motif complet doit alors tomber juste.
function passe(m, rot) {
  const cand = [], co = Math.cos(rot), si = Math.sin(rot);
  const P = (x, y, u, v) => lire(m, x + co * u - si * v, y + si * u + co * v);
  const sondes = [[-DW, -0.35, -1], [-DW, 0, -1], [-DW, 0.35, -1], [DW, -0.35, 1], [DW, 0, 1], [DW, 0.35, 1]];
  for (let h = 9; h <= Math.min(m.W, m.H) * 0.42; h *= 1.12) {
    const pas = Math.max(1, h * 0.07), loc = [];
    for (let y = h * 0.55; y < m.H - h * 0.55; y += pas) for (let x = h * 0.3; x < m.W - h * 0.3; x += pas) {
      let g = 0, d = 0, mauvais = 0;
      for (const [px, py, n] of sondes) {
        const q = Math.max(-1, Math.min(1, (P(x, y, (px - n * DI) * h, py * h) - P(x, y, (px + n * DE) * h, py * h)) / 30));
        if (q < 0 && ++mauvais > 1) break;
        if (n < 0) g += q; else d += q;
      }
      if (mauvais > 1) continue;
      let s = Math.min(g, d) / 3; if (s < 0.4) continue;
      for (const n of [-1, 1]) s += 0.3 * Math.max(-1, Math.min(1, (P(x, y, 0, n * (0.5 - DI) * h) - P(x, y, 0, n * (0.5 + DE) * h)) / 30));
      if (s > 0.5) loc.push({ x, y, h, s });
    }
    loc.sort((a, b) => b.s - a.s);
    const garde = [];
    for (const c of loc) { if (garde.every(q => Math.abs(q.x - c.x) > h * 0.16 || Math.abs(q.y - c.y) > h * 0.2)) garde.push(c); if (garde.length >= 25) break; }
    cand.push(...garde);
  }
  const sols = [];
  for (const A of cand) for (const B of cand) {
    if (A === B || B.h / A.h > 1.25 || A.h / B.h > 1.25) continue;
    const dx = B.x - A.x, dy = B.y - A.y;
    // e : motif resserré en largeur (télé vue de côté).
    for (const e of [1, 0.84, 0.7]) for (const [p, q] of [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3], [1, 2]]) {
      const ux = (CENTRES[q][0] - CENTRES[p][0]) * e, uy = CENTRES[q][1] - CENTRES[p][1];
      const h = Math.hypot(dx, dy) / Math.hypot(ux, uy); if (h / A.h > 1.22 || A.h / h > 1.22) continue;
      const a = Math.atan2(dy, dx) - Math.atan2(uy, ux); if (Math.abs(a - rot) > 0.24) continue;
      const mx = e * (CENTRES[p][0] + CENTRES[q][0]) / 2, my = (CENTRES[p][1] + CENTRES[q][1]) / 2, c = Math.cos(a) * h, s = Math.sin(a) * h;
      const x = (A.x + B.x) / 2 - c * mx + s * my, y = (A.y + B.y) / 2 - s * mx - c * my;
      const p6 = [x, y, c * e, -s, s * e, c];
      sols.push({ x, y, h, p6, note: noter(m, affine(p6)) });
    }
  }
  sols.sort((a, b) => b.note - a.note);
  // Ajustement fin des meilleures solutions (position, échelles, rotation, par petits pas).
  let meilleur = null; const vus = [];
  for (const s of sols.slice(0, 400)) {
    if (vus.some(q => Math.hypot(q.x - s.x, q.y - s.y) < s.h * 0.25 && Math.abs(q.h / s.h - 1) < 0.1)) continue;
    vus.push(s); if (vus.length > 10) break;
    let p = s.p6;
    for (const [C, d0, fin] of [[30, 0.1, 0.008], [110, 0.05, 0.006]]) {
      let n = noter(m, affine(p), C);
      for (let d = s.h * d0; d > s.h * fin; d /= 2) for (let t = 0, mieux = true; mieux && t < 12; t++) {
        mieux = false;
        for (let i = 0; i < 6; i++) for (const e of [-d, d]) { const q = [...p]; q[i] += e; const nn = noter(m, affine(q), C); if (nn > n + 1e-4) { p = q; n = nn; mieux = true; } }
      }
    }
    const note = noter(m, affine(p));
    if (!meilleur || note > meilleur.note) meilleur = { note, p };
  }
  return meilleur;
}
const affine = p => (u, v) => [p[0] + p[2] * u + p[3] * v, p[1] + p[4] * u + p[5] * v];

// ---- Calage des 4 rectangles ensemble, à partir d'une pose { M, dw, dh } proche
function resoudre(A, b) {
  const n = b.length, T = A.map((l, i) => [...l, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let i = c; i < n; i++) if (Math.abs(T[i][c]) > Math.abs(T[p][c])) p = i;
    [T[c], T[p]] = [T[p], T[c]]; if (Math.abs(T[c][c]) < 1e-12) return null;
    for (let i = 0; i < n; i++) if (i !== c) { const f = T[i][c] / T[c][c]; for (let j = c; j <= n; j++) T[i][j] -= f * T[c][j]; }
  }
  return T.map((l, i) => l[n] / l[i]);
}
export function calerBarres(img, pose) {
  const d = img.data;
  const at = (x, y) => {
    x = Math.max(0, Math.min(img.width - 2, x - 0.5)); y = Math.max(0, Math.min(img.height - 2, y - 0.5));
    const i = x | 0, j = y | 0, a = x - i, b = y - j, o = (j * img.width + i) * 4, q = o + img.width * 4;
    const w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b;
    return valeur(w0 * d[o] + w1 * d[o + 4] + w2 * d[q] + w3 * d[q + 4], w0 * d[o + 1] + w1 * d[o + 5] + w2 * d[q + 1] + w3 * d[q + 5], w0 * d[o + 2] + w1 * d[o + 6] + w2 * d[q + 2] + w3 * d[q + 6]);
  };
  let { M, dw, dh } = pose;
  for (const marge of [0.15, 0.09, 0.06, 0.05]) {
    // Points trouvés, en unités du motif : [x, y, 0 = côté / 1 = bout, centre, sens, poids, écart à l'arête].
    const pts = [];
    for (const [cx, cy] of CENTRES) {
      const val = (u, v) => at(...projeter(M, cx + u, cy + v));
      const arete = (g, attendu, sens) => {
        let m = null;
        for (let t = attendu - marge; t <= attendu + marge + 1e-9; t += 0.006) {
          let s = 0; for (const e of [0.02, 0.04, 0.06]) s += g(t - sens * e) - g(t + sens * e);
          s = s / 3 - Math.abs(t - attendu) * 80; if (!m || s > m.s) m = { s, t };
        }
        return m;
      };
      const creux = (g, attendu, sens) => {
        const c = attendu + sens * CONTOUR; let m = null;
        for (let t = c - marge; t <= c + marge + 1e-9; t += 0.006) {
          const relief = Math.min(g(t - 0.045), g(t + 0.045)) - (g(t - 0.006) + g(t) + g(t + 0.006)) / 3, s = relief - Math.abs(t - c) * 60;
          if (relief > 9 && (!m || s > m.s)) m = { s, t, relief };
        }
        return m;
      };
      const cote = (g, demi, s, ajouter) => {
        let k = creux(g, s * demi, s); const a = arete(g, s * demi, s);
        // Creux bien plus faible que l'arête et mal placé : une rayure de la télé, pas le contour.
        if (k && k.relief < a.s * 0.25 && Math.abs((k.t - a.t) * s - CONTOUR) > 0.028) k = null;
        if (k) ajouter(k.t, CONTOUR, Math.min(80, 25 + k.relief));
        // Une « arête » mal placée par rapport au contour est le bord du contour lui-même (barre blanche sur capot blanc).
        if (a.s > 10 && !(k && Math.abs((k.t - a.t) * s - CONTOUR) > 0.028)) ajouter(a.t, 0, Math.min(a.s, 80));
      };
      for (let v = -0.42; v <= 0.421; v += 0.07) for (const s of [-1, 1]) cote(t => val(t, v), dw, s, (t, o, p) => pts.push([cx + t, cy + v, 0, cx, s, p, o]));
      // En haut et en bas, le contour compte moins : un fond très clair déborde dessus.
      for (let u = -0.1; u <= 0.101; u += 0.025) for (const s of [-1, 1]) cote(t => val(u, t), dh, s, (t, o, p) => pts.push([cx + u, cy + t, 1, cy, s, o ? p * 0.12 : p, o]));
    }
    if (pts.length < 40) return null;
    // Petite correction (8 nombres de perspective + largeur + hauteur) par moindres carrés, sans les points aberrants.
    const res = (q, [x, y, bout, c, s, , o]) => {
      const e = q[6] * x + q[7] * y;
      return bout ? y - (q[3] * x + q[4] * y + q[5]) + e * y - (c + s * (dh + q[9] + o)) : x - (q[0] * x + q[1] * y + q[2]) + e * x - (c + s * (dw + q[8] + o));
    };
    let q = new Array(10).fill(0);
    for (let it = 0; it < 12; it++) {
      const A = Array.from({ length: 10 }, () => new Array(10).fill(0)), b = new Array(10).fill(0), seuil = Math.max(0.018, marge * (it < 4 ? 0.8 : 0.35));
      for (const p of pts) {
        const r = res(q, p); if (Math.abs(r) > seuil) continue;
        const [x, y, bout, , s] = p, w = p[5] / 80 * (1 - (r / seuil) ** 2) ** 2;
        const J = bout ? [0, 0, 0, -x, -y, -1, x * y, y * y, 0, -s] : [-x, -y, -1, 0, 0, 0, x * x, x * y, -s, 0];
        for (let i = 0; i < 10; i++) { b[i] -= w * J[i] * r; for (let j = 0; j < 10; j++) A[i][j] += w * J[i] * J[j]; }
      }
      const raideur = [0.5, 0.5, 0.1, 0.5, 0.5, 0.1, 3, 3, 1, 1];
      for (let i = 0; i < 10; i++) { A[i][i] += raideur[i]; b[i] -= raideur[i] * q[i] * 0.02; }
      const pas = resoudre(A, b); if (!pas) return null;
      q = q.map((v, i) => v + pas[i]);
    }
    dw = Math.max(0.12, Math.min(0.21, dw + q[8])); dh = Math.max(0.46, Math.min(0.55, dh + q[9]));
    M = produit(M, [1 + q[0], q[1], q[2], q[3], 1 + q[4], q[5], q[6], q[7], 1]);
    if (!M.every(Number.isFinite)) return null;
  }
  return { M, dw, dh };
}

// ---- Lecture de l'usure, cadres posés : % qui reste (blanc) dans chaque barre, le rouge est l'usé
// Télé filmée de près : des rayures roses et bleues (moiré) traversent le blanc. On lit donc presque toute la largeur de la
// barre, on cherche UNE seule coupure (rouge en haut, blanc en bas), et l'écart doit être celui d'un vrai rouge.
const ECART_ROUGE = 0.2;   // vrai rouge, même pâle : ≈ 0,45 de plus que le blanc ; rayures : ≤ 0,13
export function lireUsure(img, { M, dw = DW, dh }) {
  const d = img.data, L = Math.min(0.11, dw * 0.7);
  return CENTRES.map(([cx, cy]) => {
    const N = 160, COUPE = 0.024, som = [0]; let dehors = 0;   // COUPE : bouts flous de la barre, pas regardés
    for (let i = 0; i < N; i++) {
      const v = (-1 + 2 * (i + 0.5) / N) * (dh - COUPE); let r = 0, g = 0, b = 0;
      for (let k = -5; k <= 5; k++) {
        const [x, y] = projeter(M, cx + L * k / 5, cy + v), X = Math.floor(x), Y = Math.floor(y);
        if (X < 0 || Y < 0 || X >= img.width || Y >= img.height) { dehors++; continue; }
        const o = (Y * img.width + X) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2];
      }
      // Rougeur rapportée à la lumière : se compare au blanc de CETTE barre, pas à un rouge fixe.
      som.push(som[i] + (r - (g + b) / 2) / Math.max(130, r));
    }
    if (dehors > N * 11 / 20) return null;
    let use = 0, mieux = 0;
    for (let k = 1; k < N; k++) {
      const e = som[k] / k - (som[N] - som[k]) / (N - k), gain = e * e * k * (N - k);
      if (e >= ECART_ROUGE && gain > mieux) { mieux = gain; use = k; }
    }
    if (!use) return som[N] / N > 0.25 ? 0 : 100;
    return Math.round(100 * ((1 - use / N) * (dh - COUPE) * 2 + COUPE) / (2 * dh));   // le bout du bas, coupé, est du blanc
  });
}

// ---- Fonctions utilisées par la caméra
// Les 4 rectangles verts, en pixels de la photo : [[x, y] × 4 coins] × 4 barres.
export const cadres = ({ M, dw, dh }) => CENTRES.map(([x, y]) => [[-dw, -dh], [dw, -dh], [dw, dh], [-dw, dh]].map(([a, b]) => projeter(M, x + a, y + b)));
const raisonnable = (img, pose) => cadres(pose).flat().every(([x, y]) => x > -img.width * 0.1 && y > -img.height * 0.1 && x < img.width * 1.1 && y < img.height * 1.1);
function conclure(img, m, pose) {
  if (!pose || !raisonnable(img, pose)) return null;
  const note = noter(m, (u, v) => projeter(pose.M, u, v).map(z => z / m.k), 30, pose.dw, pose.dh);
  return note >= NOTE_MIN ? { ...pose, note, usure: lireUsure(img, pose) } : null;
}
// Cherche les barres dans toute la photo. Rend { M, dw, dh, note, usure } ou null (pas de barres : on ne devine pas).
export function trouverBarres(img) {
  const m = reduire(img);
  let r = passe(m, 0);
  // Pas assez net : téléphone plus penché, on recommence avec des barres inclinées.
  if (!r || r.note < 0.93) for (const a of [-0.26, 0.26]) { const q = passe(m, a); if (q && (!r || q.note > r.note)) r = q; }
  if (!r || r.note < NOTE_MIN) return null;
  const k = m.k, p = r.p;
  return conclure(img, m, calerBarres(img, { M: [p[2] * k, p[3] * k, p[0] * k, p[4] * k, p[5] * k, p[1] * k, 0, 0, 1], dw: DW, dh: 0.5 }));
}
// Photo suivante : les barres sont à peu près au même endroit. null si elles n'y sont plus.
export const suivreBarres = (img, pose) => conclure(img, reduire(img), calerBarres(img, pose));

// ---- Décisions de la caméra (testées)
// Même endroit que la fois d'avant ? (centre et taille du bloc)
export function memeEndroit(a, b, tolerance = 0.35) {
  const p = q => { const [x, y] = projeter(q.M, 0, 0), [u, v] = projeter(q.M, 0, 1); return { x, y, h: Math.hypot(u - x, v - y) }; }, A = p(a), B = p(b);
  return Math.hypot(A.x - B.x, A.y - B.y) < A.h * tolerance && Math.abs(A.h / B.h - 1) < 0.12;
}
// Valeur du milieu de plusieurs lectures, barre par barre (un reflet passager ne compte pas). null = pas assez de lectures.
export const mediane = (lectures, min = 2) => [0, 1, 2, 3].map(i => {
  const v = lectures.map(u => u[i]).filter(Number.isFinite).sort((a, b) => a - b);
  return v.length < min ? null : v[v.length >> 1];
});
// Une valeur qui saute de plus de `saut` points (changement de pneus… ou erreur) doit être lue 2 fois de suite avant
// d'être crue. S = { bon, doute }. Rend l'usure à utiliser, ou null = à relire.
export function confirmer(S, u, saut = 12, pareil = 6) {
  const loin = (a, b, e) => a.some((v, i) => Number.isFinite(v) && Number.isFinite(b[i]) && Math.abs(v - b[i]) > e);
  if (S.bon && loin(u, S.bon, saut) && !(S.doute && !loin(u, S.doute, pareil))) { S.doute = u; return null; }
  S.doute = null; S.bon = u.map((v, i) => v ?? S.bon?.[i] ?? null);
  return u;
}

// ---- Rectangles modifiés à la main (0.17.0)
export const centres = ({ M }) => CENTRES.map(([x, y]) => projeter(M, x, y));
// Pose dont les 4 barres ont ces centres (AvG, AvD, ArG, ArD, en pixels) : 4 points = une perspective. null si la forme
// est impossible (barres croisées ou presque alignées).
export function poseDepuisCentres(P, dw = DW, dh = 0.5) {
  if (!Array.isArray(P) || P.length !== 4 || !P.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return null;
  const tour = [P[0], P[1], P[3], P[2]], aire = i => { const [a, b, c] = [tour[i], tour[(i + 1) % 4], tour[(i + 2) % 4]]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); };
  if (![0, 1, 2, 3].every(i => aire(i) > 40)) return null;
  const A = [], b = [];
  CENTRES.forEach(([u, v], i) => { const [x, y] = P[i]; A.push([u, v, 1, 0, 0, 0, -u * x, -v * x], [0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(x, y); });
  const m = resoudre(A, b); if (!m || !m.every(Number.isFinite)) return null;
  const borne = (v, a, c, d) => (Number.isFinite(v) ? Math.max(a, Math.min(c, v)) : d);
  return { M: [...m, 1], dw: borne(dw, 0.12, 0.21, DW), dh: borne(dh, 0.46, 0.55, 0.5) };
}
// Rectangles posés à la main un peu à côté : on cale depuis cette pose et ses alentours, la meilleure note gagne.
export function calerAutour(img, pose) {
  const m = reduire(img), P = centres(pose), h = Math.hypot(P[2][0] - P[0][0], P[2][1] - P[0][1]) / (2 * HY); let r = null;
  for (const dx of [0, -0.22, 0.22]) for (const dy of [0, -0.22, 0.22]) {
    const p = poseDepuisCentres(P.map(([x, y]) => [x + dx * h, y + dy * h]), pose.dw, pose.dh), q = p && conclure(img, m, calerBarres(img, p));
    if (q && (!r || q.note > r.note + 0.005)) r = q;
  }
  return r;
}
