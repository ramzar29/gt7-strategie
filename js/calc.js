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
  // Séparateurs au choix : « : », « . » ou « , » (le clavier des chiffres du téléphone n'a souvent pas « : »).
  // 3 groupes = minutes, secondes, millièmes (2:01.000 = 02,01.000 = 2.01,000) ;
  // 2 groupes avec « : » = minutes:secondes (2:01) ; sinon secondes avec décimales (121,5).
  const t = String(texte).trim().replace(/\s+/g, '');
  if (!t) return null;
  let m = t.match(/^(\d+)[:.,](\d{1,2})[:.,](\d+)$/);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) + Number('0.' + m[3]) : null;
  m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  m = t.match(/^(\d+)(?:[.,](\d+))?$/);
  return m ? Number(m[1] + '.' + (m[2] || '0')) : null;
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
// p = { mode: 'tours' | 'duree', tours, duree (minutes), gommes: { code: { tempsNeuf, perte, usure } }, conso,
//       essenceDepart, ravitaillement, pertePuits, tempsPneus, seuilPneu, margeEssence,
//       gommesMin (gommes différentes obligatoires, 1 à 3), arretsMin (arrêts obligatoires), nbResultats }
// Arrêt = perte aux puits + pneus (si changés) + essence ÷ vitesse : les deux se font l'un après l'autre.
// Durée : quand le compteur arrive à 0, on finit le tour en cours. La meilleure stratégie fait le plus de tours,
// puis le moins de temps. Rend { strategies, tours, evaluees, coupe, erreur }.
export function chercherStrategies(p) {
  const res = { strategies: [], tours: null, evaluees: 0, coupe: false, erreur: null };
  const codes = Object.keys(p.gommes).filter(c => {
    const g = p.gommes[c];
    return g && Number.isFinite(g.tempsNeuf) && g.tempsNeuf > 0 && Number.isFinite(g.perte) && Number.isFinite(g.usure) && g.usure > 0;
  });
  const gommesMin = Math.max(1, Math.round(p.gommesMin || 1));
  const arretsOblig = Math.max(0, Math.round(p.arretsMin || 0));
  const duree = p.mode === 'duree' ? p.duree * 60 : null;
  if (p.mode === 'duree' ? !(duree > 0) : !(Math.round(p.tours) >= 1)) { res.erreur = p.mode === 'duree' ? 'Durée de la course manquante.' : 'Nombre de tours manquant.'; return res; }
  if (!codes.length) { res.erreur = 'Aucune gomme complète : il faut des relevés (ou des valeurs tapées) avec un temps et une usure.'; return res; }
  if (codes.length < gommesMin) { res.erreur = `${gommesMin} gommes différentes sont obligatoires, mais seulement ${codes.length} ont des données.`; return res; }
  if (!(p.conso > 0)) { res.erreur = 'Consommation d’essence manquante.'; return res; }
  if (!(p.ravitaillement > 0)) { res.erreur = 'Vitesse d’ajout d’essence manquante (onglet Course).'; return res; }

  const q = { ...p, codes, gommesMin, arretsOblig, duree };
  if (duree === null) {
    Object.assign(res, chercherPourTours(q, Math.round(p.tours)));
    res.tours = Math.round(p.tours);
  } else {
    // Du plus grand nombre de tours possible vers le plus petit : le premier qui marche est le meilleur.
    const minNeuf = Math.min(...codes.map(c => p.gommes[c].tempsNeuf));
    // Pour N tours : les meilleures stratégies (comme une course en tours), puis on garde celles dont le dernier tour
    // commence avant la fin du compteur. Plus N est grand, plus c'est long : la première qui marche est la bonne.
    const debutDernier = s => { const r = s.relais.at(-1), g = p.gommes[r.gomme]; return s.total - (g.tempsNeuf + g.perte * (r.ageDebut + r.tours - 1)); };
    // Point de départ : le plus grand N dont le temps minimal possible (tours au plus vite, arrêts minimaux,
    // essence à remettre) laisse commencer le dernier tour avant la fin.
    const vieLongue = Math.max(...codes.map(c => vieMax(p.gommes[c].usure, p.seuilPneu || 0)));
    const parPlein = Math.floor((100 - (p.margeEssence || 0)) / p.conso + 1e-9);
    const debutMin = N => {
      const arrets = Math.max(arretsOblig, Math.ceil(N / Math.min(vieLongue, parPlein)) - 1, gommesMin - 1);
      const essence = Math.max(0, p.conso * N + (p.margeEssence || 0) - Math.min(100, p.essenceDepart ?? 100)) / p.ravitaillement;
      return (N - 1) * minNeuf + arrets * (p.pertePuits || 0) + essence;
    };
    let Nhaut = Math.floor(duree / minNeuf) + 1;
    while (Nhaut > 1 && debutMin(Nhaut) >= duree) Nhaut--;
    for (let N = Nhaut; N >= 1; N--) {
      const r = chercherPourTours({ ...q, nbResultats: (p.nbResultats || 10) * 3 }, N);
      res.evaluees += r.evaluees; res.coupe ||= r.coupe;
      const bonnes = r.strategies.filter(s => debutDernier(s) < duree);
      if (bonnes.length) { res.strategies = bonnes.slice(0, p.nbResultats || 10); res.tours = N; break; }
      if (r.coupe) break;
    }
  }
  if (!res.strategies.length && !res.erreur) {
    res.erreur = 'Aucune stratégie possible : vérifie l’essence, l’usure, les gommes et les arrêts obligatoires.';
  }
  return res;
}

function chercherPourTours(p, N) {
  const { codes, gommesMin, arretsOblig } = p;
  const conso = p.conso;
  const marge = p.margeEssence || 0;
  const seuil = p.seuilPneu || 0;
  const pertePuits = p.pertePuits || 0;
  const tempsPneus = p.tempsPneus || 0;
  const K = p.nbResultats || 10;
  const LIMITE = 3e6; // nombre max de relais évalués (protection)
  const res = { strategies: [], evaluees: 0, coupe: false };
  const minNeuf = Math.min(...codes.map(c => p.gommes[c].tempsNeuf));
  const minPerte = Math.max(0, Math.min(...codes.map(c => p.gommes[c].perte)));
  const vies = Object.fromEntries(codes.map(c => [c, vieMax(p.gommes[c].usure, seuil)]));
  const vieLongue = Math.max(...Object.values(vies));
  const toursParPlein = Math.floor((100 - marge) / conso + 1e-9);
  const meilleurs = []; // triés du plus rapide au plus lent
  let arretsVoulus = 0;  // la recherche se fait à n arrêts, puis n+1… (les premiers résultats écartent vite les autres)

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
    const essence = Math.max(0, conso * R + marge - ess) / p.ravitaillement;
    return R * minNeuf + n * pertePuits + essence + minPerte * R * Math.max(0, R / n - 1) / 2;
  }

  // Mémoire des situations déjà vues : même tour, mêmes pneus, même essence, même arrêt en cours, mêmes arrêts faits
  // et mêmes gommes utilisées = même suite possible. Si on y est déjà arrivé K fois plus vite, ce chemin ne peut pas
  // donner une des K meilleures.
  const vus = new Map();
  const indexGomme = Object.fromEntries(codes.map((c, i) => [c, i]));
  function dejaMieux(fait, pneu, essence, t, plan, arret) {
    let masque = 0;
    if (gommesMin > 1) for (const r of plan.relais) masque |= 1 << indexGomme[r.gomme];
    const k = `${fait}|${pneu.c}|${pneu.age}|${essence.toFixed(3)}|${arret ? (arret.pneus ? 'P' : 'E') : '-'}|${plan.arrets.length}|${arretsVoulus}|${masque}`;
    let l = vus.get(k);
    if (!l) { vus.set(k, [t]); return false; }
    if (l.length >= K && t >= l[l.length - 1] - 1e-9) return true;
    l.push(t); l.sort((a, b) => a - b); if (l.length > K) l.pop();
    return false;
  }

  // fait = tours finis ; pneu = { c, age } ; essence = % au début du relais ; t = temps jusqu'ici.
  function relais(fait, pneu, essence, t, plan, arretEnCours) {
    if (fait > 0 && dejaMieux(fait, pneu, essence, t, plan, arretEnCours)) return;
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
        // Arrêt sans pneus ni essence : seulement pour un arrêt obligatoire.
        if (!arret.pneus && ajout <= 0 && plan.arrets.length >= arretsOblig) continue;
        tArret = pertePuits + (arret.pneus ? tempsPneus : 0) + ajout / p.ravitaillement;
        ess += ajout;
        arret = { ...arret, essence: ajout, duree: tArret };
      }
      const essFin = ess - conso * L;
      if (essFin < marge - 1e-9) break;
      const tR = tempsRelais(g, pneu.age, L);
      const tot = t + tArret + tR;
      const R = reste - L;
      const faits = plan.arrets.length + (arret ? 1 : 0);
      const n = arretsVoulus - faits; // arrêts encore à faire
      if (R > 0 && n < arretsMin(R)) continue; // il faudrait plus d'arrêts que prévu
      if (R === 0 && n !== 0) continue;
      if (tot + tempsMin(R, n, essFin) >= pire()) continue;
      const r = { gomme: pneu.c, neuf: pneu.age === 0, debut: fait + 1, fin: fait + L, tours: L,
        ageDebut: pneu.age, usureFin: 100 - g.usure * (pneu.age + L), essenceFin: essFin, temps: tR };
      const nPlan = { relais: [...plan.relais, r], arrets: arret ? [...plan.arrets, arret] : plan.arrets };
      if (R === 0) {
        if (new Set(nPlan.relais.map(x => x.gomme)).size < gommesMin) continue;
        garder({ total: tot, ...nPlan });
        continue;
      }
      // Arrêt après ce relais : pneus neufs (chaque gomme) ou mêmes pneus (essence seulement, ou rien).
      for (const c of codes) relais(fait + L, { c, age: 0 }, essFin, tot, nPlan, { tour: fait + L, pneus: c });
      relais(fait + L, { c: pneu.c, age: pneu.age + L }, essFin, tot, nPlan, { tour: fait + L, pneus: null });
      if (res.coupe) return;
    }
  }
  const depart = Math.min(100, p.essenceDepart ?? 100);
  // Pas de maximum d'arrêts : on en ajoute tant qu'un arrêt de plus peut encore être plus rapide.
  const plafond = Math.max(arretsOblig, Math.min(N - 1, p.plafondArrets ?? 60)); // plafondArrets : pour les tests
  for (arretsVoulus = arretsOblig; arretsVoulus <= plafond && !res.coupe; arretsVoulus++) {
    if (N * minNeuf + arretsVoulus * pertePuits >= pire()) break;
    if (arretsVoulus + 1 < Math.ceil(N / Math.min(vieLongue, toursParPlein))) continue;
    for (const c of codes) relais(0, { c, age: 0 }, depart, 0, { relais: [], arrets: [] }, null);
  }
  res.strategies = meilleurs;
  return res;
}

// Résumé court : « RS 13 → RM 17 » (« = » quand on garde les pneus).
// Avec des plages d'arrêt (égalités) : « RS → RS, arrêt entre les tours 6 et 13 » se lit mieux que des tours précis.
export function resumeStrategie(s) {
  const libre = (s.plages || []).some(p => p[1] > p[0]);
  if (libre) return s.relais.map((r, i) => (i && !r.neuf ? '= ' : '') + r.gomme).join(' → ');
  return s.relais.map((r, i) => (i && !r.neuf ? '= ' : '') + r.gomme + ' ' + r.tours).join(' → ');
}
