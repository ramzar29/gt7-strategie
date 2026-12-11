// Calculs purs (sans écran) : lecture des temps, analyse des relevés, recherche de la meilleure stratégie.
// Testé par tests/calc-test.mjs (npm test).

export const GOMMES = [
  { code: 'CH', nom: 'Confort dur' }, { code: 'CM', nom: 'Confort moyen' }, { code: 'CS', nom: 'Confort tendre' },
  { code: 'SH', nom: 'Sport dur' }, { code: 'SM', nom: 'Sport moyen' }, { code: 'SS', nom: 'Sport tendre' },
  { code: 'RH', nom: 'Course dur' }, { code: 'RM', nom: 'Course moyen' }, { code: 'RS', nom: 'Course tendre' },
  { code: 'IM', nom: 'Intermédiaire' }, { code: 'W', nom: 'Pluie forte' },
];
export const nomGomme = code => (GOMMES.find(g => g.code === code) || { nom: code }).nom;

// « 2:04.627 », « 2:04,627 », « 124.6 » → secondes (nombre) ; vide ou illisible → null.
export function lireTemps(texte) {
  if (texte === null || texte === undefined) return null;
  const t = String(texte).trim().replace(',', '.');
  if (!t) return null;
  const m = t.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const s = (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  return Number.isFinite(s) ? s : null;
}

// Secondes → « 2:04.627 » (ou « 1:02:04.6 » au-delà d'une heure avec decimales = 1).
export function ecrireTemps(s, decimales = 3) {
  if (s === null || s === undefined || !Number.isFinite(s)) return '';
  const signe = s < 0 ? '-' : '';
  s = Math.abs(s);
  const f = 10 ** decimales;
  let total = Math.round(s * f) / f;
  const h = Math.floor(total / 3600); total -= h * 3600;
  const m = Math.floor(total / 60);
  const sec = (total - m * 60).toFixed(decimales).padStart(decimales ? decimales + 3 : 2, '0');
  return signe + (h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`);
}

// Nombre écrit avec virgule ou point → nombre, sinon null.
export function lireNombre(texte) {
  if (texte === null || texte === undefined) return null;
  if (typeof texte === 'number') return Number.isFinite(texte) ? texte : null;
  const t = String(texte).trim().replace(',', '.').replace('%', '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// Droite des moindres carrés y = origine + pente·x. null s'il faut au moins 2 x différents.
export function droite(points) {
  const n = points.length;
  if (n < 2) return null;
  const mx = points.reduce((a, p) => a + p[0], 0) / n;
  const my = points.reduce((a, p) => a + p[1], 0) / n;
  let sxx = 0, sxy = 0;
  for (const [x, y] of points) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); }
  if (sxx === 0) return null;
  const pente = sxy / sxx;
  return { pente, origine: my - pente * mx };
}

const pireUsure = u => {
  const v = (u || []).map(lireNombre).filter(x => x !== null);
  return v.length ? Math.min(...v) : null;
};

// Analyse des relais d'une même gomme.
// Ligne = { tour, temps, essence, usure: [AvG, AvD, ArG, ArD], exclu }.
// tour = nombre de tours faits sur ces pneus à la fin de la ligne (0 = départ, pneus neufs).
// Usure et essence = ce qui reste (%), relevé à la fin du tour.
export function analyserGomme(relais) {
  const ptsTemps = [], ptsUsure = [], ptsEssence = [];
  for (const r of relais) {
    const essenceRelais = [];
    for (const l of r.lignes || []) {
      const tour = lireNombre(l.tour);
      if (tour === null || tour < 0) continue;
      const temps = lireTemps(l.temps);
      if (temps !== null && tour >= 1 && !l.exclu) ptsTemps.push([tour - 1, temps]);
      const u = pireUsure(l.usure);
      if (u !== null) ptsUsure.push([tour, u]);
      const e = lireNombre(l.essence);
      if (e !== null) essenceRelais.push([tour, e]);
    }
    // L'essence de chaque relais a sa propre droite (le plein n'est pas le même d'un relais à l'autre).
    if (essenceRelais.length >= 2) ptsEssence.push(essenceRelais);
  }
  const notes = [];
  const res = { tempsNeuf: null, perte: null, usure: null, conso: null, nTemps: ptsTemps.length, nUsure: ptsUsure.length, notes };

  if (ptsTemps.length === 1) { res.tempsNeuf = ptsTemps[0][1]; res.perte = 0; notes.push('Un seul temps : perte par tour inconnue (mise à 0).'); }
  else if (ptsTemps.length >= 2) {
    const d = droite(ptsTemps);
    if (d) {
      res.perte = d.pente; res.tempsNeuf = d.origine;
      if (d.pente < 0) {
        notes.push(`Les temps baissent avec l'usure (${d.pente.toFixed(3)} s/tour) : sûrement le trafic ou l'essence qui s'allège. Perte mise à 0.`);
        res.perte = 0;
        res.tempsNeuf = ptsTemps.reduce((a, p) => a + p[1], 0) / ptsTemps.length;
      }
    } else {
      res.tempsNeuf = ptsTemps.reduce((a, p) => a + p[1], 0) / ptsTemps.length; res.perte = 0;
    }
  }

  // Usure du pire pneu : droite qui part de 100 % au tour 0 (pneus neufs).
  const pu = ptsUsure.filter(p => p[0] > 0);
  if (pu.length) {
    const sxx = pu.reduce((a, p) => a + p[0] * p[0], 0);
    const sxy = pu.reduce((a, p) => a + p[0] * (p[1] - 100), 0);
    const u = -sxy / sxx;
    if (u > 0) res.usure = u; else notes.push("L'usure ne baisse pas : vérifie les relevés.");
  }

  // Consommation : moyenne pondérée des pentes de chaque relais.
  let somme = 0, poids = 0;
  for (const pts of ptsEssence) {
    const d = droite(pts);
    if (!d) continue;
    const n = pts.length; somme += -d.pente * n; poids += n;
  }
  if (poids) { const c = somme / poids; if (c > 0) res.conso = c; else notes.push("L'essence ne baisse pas : vérifie les relevés."); }
  return res;
}

// Nombre de tours qu'un pneu neuf tient avant d'arriver au seuil.
export function vieMax(usure, seuil) {
  if (!usure || usure <= 0) return Infinity;
  return Math.floor((100 - seuil) / usure + 1e-9);
}

// Temps d'un relais : L tours sur une gomme, pneus qui ont déjà « age » tours.
export function tempsRelais(g, age, L) {
  return L * g.tempsNeuf + g.perte * (L * age + (L * (L - 1)) / 2);
}

// Recherche des meilleures stratégies.
// p = { tours, gommes: { code: { tempsNeuf, perte, usure } }, conso, essenceDepart, ravitaillement, pertePuits,
//       tempsPneus, ensemble, seuilPneu, margeEssence, deuxGommes, arretsMax, nbResultats }
// Rend { strategies: [...], evaluees, coupe } ; chaque stratégie = { total, relais: [...], arrets: [...] }.
export function chercherStrategies(p) {
  const N = Math.round(p.tours);
  const codes = Object.keys(p.gommes).filter(c => {
    const g = p.gommes[c];
    return g && Number.isFinite(g.tempsNeuf) && Number.isFinite(g.perte) && Number.isFinite(g.usure) && g.usure > 0;
  });
  const conso = p.conso;
  const marge = p.margeEssence || 0;
  const seuil = p.seuilPneu || 0;
  const K = p.nbResultats || 10;
  const arretsMax = Math.max(0, Math.min(5, Math.round(p.arretsMax ?? 3)));
  const LIMITE = 3e6; // nombre max de relais évalués (protection)
  const res = { strategies: [], evaluees: 0, coupe: false, erreur: null };
  if (!(N >= 1)) { res.erreur = 'Nombre de tours manquant.'; return res; }
  if (!codes.length) { res.erreur = 'Aucune gomme complète (temps neuf, perte et usure).'; return res; }
  if (!(conso > 0)) { res.erreur = 'Consommation d’essence manquante.'; return res; }
  if (!(p.ravitaillement > 0) && arretsMax > 0) { res.erreur = 'Vitesse de ravitaillement manquante.'; return res; }
  const minNeuf = Math.min(...codes.map(c => p.gommes[c].tempsNeuf));
  const minPerte = Math.max(0, Math.min(...codes.map(c => p.gommes[c].perte)));
  const vies = Object.fromEntries(codes.map(c => [c, vieMax(p.gommes[c].usure, seuil)]));
  const vieLongue = Math.max(...Object.values(vies));
  const toursParPlein = Math.floor((100 - marge) / conso + 1e-9);
  const meilleurs = []; // triés du plus rapide au plus lent
  let arretsVoulus = 0;  // la recherche se fait à 0 arrêt, puis 1, puis 2… (les premiers résultats écartent vite les autres)

  // Même suite de gommes, même nombre d'arrêts et même temps (à 0,05 s près) = une seule stratégie,
  // avec pour chaque arrêt la plage de tours où il peut se faire (plages).
  const cle = s => s.relais.map(r => r.gomme + (r.neuf ? '' : '=')).join('>');
  function garder(s) {
    const k = cle(s);
    const pareille = meilleurs.find(m => m.cle === k && Math.abs(m.total - s.total) < 0.05);
    if (pareille) {
      s.arrets.forEach((a, i) => { const pl = pareille.plages[i]; pl[0] = Math.min(pl[0], a.tour); pl[1] = Math.max(pl[1], a.tour); });
      return;
    }
    s.cle = k; s.plages = s.arrets.map(a => [a.tour, a.tour]);
    let bas = 0, haut = meilleurs.length; // insertion à la bonne place (liste déjà triée)
    while (bas < haut) { const m = (bas + haut) >> 1; if (meilleurs[m].total <= s.total) bas = m + 1; else haut = m; }
    meilleurs.splice(bas, 0, s);
    if (meilleurs.length > K) meilleurs.pop();
  }
  const pire = () => (meilleurs.length < K ? Infinity : meilleurs[meilleurs.length - 1].total);

  // Minimum d'arrêts pour faire R tours de plus (chaque relais est limité par les pneus et par le réservoir).
  const arretsMin = R => (R <= 0 ? 0 : Math.max(1, Math.ceil(R / Math.min(vieLongue, toursParPlein))));
  // Temps minimal pour R tours de plus, avec n arrêts, en partant avec « ess » % d'essence.
  function tempsMin(R, n, ess) {
    if (R <= 0) return 0;
    const essence = Math.max(0, conso * R + marge - ess) / (p.ravitaillement || Infinity);
    const tEss = p.ensemble ? Math.max(0, essence - n * p.tempsPneus) : essence;
    const k = n; // R tours répartis en n relais au moins : l'usure coûte au moins ça
    return R * minNeuf + n * p.pertePuits + tEss + minPerte * R * Math.max(0, R / k - 1) / 2;
  }

  // fait = tours finis ; pneu = { c, age } ; essence = % au début du relais ; t = temps jusqu'ici.
  function relais(fait, pneu, essence, t, plan, arretEnCours) {
    const g = p.gommes[pneu.c];
    const reste = N - fait;
    const maxPneu = vies[pneu.c] - pneu.age;
    for (let L = 1; L <= Math.min(reste, maxPneu); L++) {
      if (++res.evaluees > LIMITE) { res.coupe = true; return; }
      let ess = essence, arret = arretEnCours, tArret = 0;
      if (arret) {
        // Essence juste assez pour ce relais (+ marge), jamais plus que le réservoir.
        const besoin = conso * L + marge;
        const ajout = Math.max(0, besoin - ess);
        if (ess + ajout > 100 + 1e-9) break; // relais plus long = encore plus d'essence
        if (!arret.pneus && ajout <= 0) continue; // arrêt qui ne sert à rien
        const tEss = ajout / p.ravitaillement;
        const tPn = arret.pneus ? p.tempsPneus : 0;
        tArret = p.pertePuits + (p.ensemble ? Math.max(tEss, tPn) : tEss + tPn);
        ess += ajout;
        arret = { ...arret, essence: ajout, duree: tArret };
      }
      const essFin = ess - conso * L;
      if (essFin < marge - 1e-9) break;
      const tR = tempsRelais(g, pneu.age, L);
      const tot = t + tArret + tR;
      const R = reste - L;
      const faits = plan.arrets.length + (arret ? 1 : 0);
      const nMin = arretsMin(R);
      if (R > 0 && faits + nMin > arretsVoulus) continue; // trop court : il faudrait plus d'arrêts que prévu
      if (R > 0 && faits >= arretsVoulus) continue;
      if (tot + tempsMin(R, arretsVoulus - faits, essFin) >= pire()) continue;
      const r = { gomme: pneu.c, neuf: pneu.age === 0, debut: fait + 1, fin: fait + L, tours: L,
        ageDebut: pneu.age, usureFin: 100 - g.usure * (pneu.age + L), essenceFin: essFin, temps: tR };
      const nPlan = { relais: [...plan.relais, r], arrets: arret ? [...plan.arrets, arret] : plan.arrets };
      if (R === 0) {
        if (nPlan.arrets.length !== arretsVoulus) continue;
        if (p.deuxGommes && new Set(nPlan.relais.map(x => x.gomme)).size < 2) continue;
        garder({ total: tot, ...nPlan });
        continue;
      }
      // Arrêt après ce relais : nouveaux pneus (chaque gomme) ou on garde les mêmes (essence seulement).
      for (const c of codes) relais(fait + L, { c, age: 0 }, essFin, tot, nPlan, { tour: fait + L, pneus: c });
      relais(fait + L, { c: pneu.c, age: pneu.age + L }, essFin, tot, nPlan, { tour: fait + L, pneus: null });
      if (res.coupe) return;
    }
  }
  const depart = Math.min(100, p.essenceDepart ?? 100);
  for (arretsVoulus = 0; arretsVoulus <= arretsMax && !res.coupe; arretsVoulus++) {
    for (const c of codes) relais(0, { c, age: 0 }, depart, 0, { relais: [], arrets: [] }, null);
  }
  res.strategies = meilleurs;
  if (!meilleurs.length) res.erreur = 'Aucune stratégie possible avec ces limites (essence, pneus, nombre d’arrêts ou 2 gommes).';
  return res;
}

// Résumé court : « RS 13 → RM 17 » (« = » quand on garde les pneus).
// Avec des plages d'arrêt (égalités) : « RS → RS, arrêt entre les tours 6 et 13 » se lit mieux que des tours précis.
export function resumeStrategie(s) {
  const libre = (s.plages || []).some(p => p[1] > p[0]);
  if (libre) return s.relais.map((r, i) => (i && !r.neuf ? '= ' : '') + r.gomme).join(' → ');
  return s.relais.map((r, i) => (i && !r.neuf ? '= ' : '') + r.gomme + ' ' + r.tours).join(' → ');
}
