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
  // Âge moyen des pneus et temps moyen : la droite des temps passe par ce point.
  if (ptsTemps.length) res.centre = [0, 1].map(k => ptsTemps.reduce((a, p) => a + p[k], 0) / ptsTemps.length);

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
// ---- Rythme économie (0.13.0) ----
// Rouler « d » s plus lentement par tour use moins les pneus et l'essence. p.economie = { rythmes: [0.5, 1] (s par tour),
// usure, essence (fraction gagnée par seconde de lenteur : 0.1 = 1 s plus lent use 10 % de moins) }.
// Chaque gomme reçoit des « codes rythme » (« RS~1 ») : temps neuf + d, perte et usure × (1 − usure·d), essence × (1 − essence·d).
// Garder ses pneus à un arrêt garde le même rythme. Les relais rendus ont gomme = vraie gomme et rythme = d (0 = normal).
export const base = code => String(code).split('~')[0];
export const rythmeDe = code => Number(String(code).split('~')[1] || 0);
export function etendreRythmes(p) {
  const e = p.economie;
  if (!e || !e.rythmes?.length) return p;
  const gommes = {};
  for (const [c, g] of Object.entries(p.gommes)) {
    gommes[c] = g;
    if (!g) continue;
    for (const d of e.rythmes) {
      if (!(d > 0)) continue;
      const fu = Math.max(0.3, 1 - (e.usure || 0) * d), fc = Math.max(0.3, 1 - (e.essence || 0) * d);
      if (fu >= 1 && fc >= 1) continue;   // aucun gain : inutile
      gommes[`${c}~${d}`] = { ...g, tempsNeuf: g.tempsNeuf + d, perte: (g.perte || 0) * fu, usure: g.usure * fu,
        conso: (g.conso ?? p.conso) * fc };
    }
  }
  return { ...p, gommes };
}

// Tampon d'une stratégie qui roule en économie : si les relais doux font perdre plus que prévu, jusqu'où reste-t-elle
// aussi rapide que la meilleure stratégie avec plus d'arrêts ? Rend { tours (tours doux), prevu (s/tour),
// max (s/tour), arrets (arrêts de l'autre stratégie), autre (son temps) } ou null.
export function tampon(s, strategies) {
  const doux = s.relais.filter(r => r.rythme > 0);
  if (!doux.length) return null;
  const tours = doux.reduce((a, r) => a + r.tours, 0);
  const lent = doux.reduce((a, r) => a + r.tours * r.rythme, 0);
  const rivaux = strategies.filter(x => x !== s && x.arrets.length > s.arrets.length);
  if (!rivaux.length) return null;
  const rival = rivaux.reduce((a, x) => (x.total < a.total ? x : a));
  return { tours, prevu: lent / tours, max: (rival.total - (s.total - lent)) / tours, arrets: rival.arrets.length, autre: rival.total };
}

// Effet du rythme appris des relais « économie » : pour chaque gomme qui a des relais normaux et doux, temps perdu
// (différence des temps neufs) et usure / essence gagnées. parGomme = { code: { normal: [relais], doux: [relais] } }.
// Rend { usure, essence (fraction par seconde), lent (s/tour mesuré), n (tours doux mesurés) } ou null.
export function effetEconomie(parGomme) {
  let su = 0, pu = 0, se = 0, pe = 0, sl = 0, n = 0;
  for (const { normal, doux } of Object.values(parGomme)) {
    if (!normal?.length || !doux?.length) continue;
    const a = analyserGomme(normal), b = analyserGomme(doux);
    if (!(a.tempsNeuf > 0) || !(b.tempsNeuf > 0)) continue;
    const d = b.tempsNeuf - a.tempsNeuf;
    if (!(d > 0.1)) continue;
    const w = Math.max(1, b.nTemps);
    if (a.usure > 0 && b.usure > 0) { su += Math.min(0.5, Math.max(0, (1 - b.usure / a.usure) / d)) * w; pu += w; }
    if (a.conso > 0 && b.conso > 0) { se += Math.min(0.5, Math.max(0, (1 - b.conso / a.conso) / d)) * w; pe += w; }
    sl += d * w; n += w;
  }
  if (!n || (!pu && !pe)) return null;
  return { usure: pu ? su / pu : null, essence: pe ? se / pe : null, lent: sl / n, n };
}

export function chercherStrategies(p0) {
  const p = etendreRythmes(p0);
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
  const vraies = [...new Set(codes.map(base))];
  if (new Set([...vraies, ...(p.dejaUtilisees || [])]).size < gommesMin) { res.erreur = `${gommesMin} gommes différentes sont obligatoires, mais seulement ${vraies.length} ont des données.`; return res; }
  if (p.depart && !codes.includes(p.depart.c)) { res.erreur = `Pas encore assez de relevés pour la gomme en place (${p.depart.c}).`; return res; }
  if (!(p.conso > 0)) { res.erreur = 'Consommation d’essence manquante.'; return res; }
  if (!(p.ravitaillement > 0)) { res.erreur = 'Vitesse d’ajout d’essence manquante (onglet Course).'; return res; }

  const consoMin = Math.min(...codes.map(c => p.gommes[c].conso ?? p.conso));
  const q = { ...p, codes, gommesMin, arretsOblig, duree, consoMin };
  if (duree === null) {
    Object.assign(res, chercherPourTours(q, Math.round(p.tours)));
    res.tours = Math.round(p.tours);
  } else {
    // Du plus grand nombre de tours possible vers le plus petit : le premier qui marche est le meilleur.
    const minNeuf = Math.min(...codes.map(c => p.gommes[c].tempsNeuf));
    // Pour N tours : les meilleures stratégies (comme une course en tours), puis on garde celles dont le dernier tour
    // commence avant la fin du compteur. Plus N est grand, plus c'est long : la première qui marche est la bonne.
    const debutDernier = s => { const r = s.relais.at(-1), g = p.gommes[r.code || r.gomme]; return s.total - (g.tempsNeuf + g.perte * (r.ageDebut + r.tours - 1)); };
    // Point de départ : le plus grand N dont le temps minimal possible (tours au plus vite, arrêts minimaux,
    // essence à remettre) laisse commencer le dernier tour avant la fin.
    const vieLongue = Math.max(...codes.map(c => vieMax(p.gommes[c].usure, p.seuilPneu || 0)));
    const parPlein = Math.floor((100 - (p.margeEssence || 0)) / consoMin + 1e-9);
    const debutMin = N => {
      const arrets = Math.max(arretsOblig, Math.ceil(N / Math.min(vieLongue, parPlein)) - 1, gommesMin - 1);
      const essence = Math.max(0, consoMin * N + (p.margeEssence || 0) - Math.min(100, p.essenceDepart ?? 100)) / p.ravitaillement;
      return (N - 1) * minNeuf + arrets * (p.pertePuits || 0) + essence;
    };
    // Un tour ne dure jamais plus que maxTour : une stratégie dont le temps dépasse duree + maxTour ne peut pas convenir.
    const maxTour = Math.max(...codes.map(c => { const g = p.gommes[c]; return g.tempsNeuf + (g.perte || 0) * ((p.depart?.age || 0) + 100 / g.usure); }));
    let Nhaut = Math.floor(duree / minNeuf) + 1;
    while (Nhaut > 1 && debutMin(Nhaut) >= duree) Nhaut--;
    for (let N = Nhaut; N >= 1; N--) {
      const r = chercherPourTours({ ...q, nbResultats: (p.nbResultats || 10) + 2, plafondTotal: duree + maxTour }, N);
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

// Recherche depuis le milieu de la course (mode course).
// sit = { fait (tours finis), gomme et age (tours déjà faits sur les pneus en place), essence (% au début du tour en cours),
//         arretsFaits, gommesUtilisees [codes], ecoule (s depuis le départ, pour une course à durée) }.
// suite (facultatif) = relais à suivre, en commençant par celui en cours : [{ gomme, neuf }] ; seuls les tours des
// arrêts et l'essence sont alors choisis. Les tours rendus sont ceux de la course (pas comptés depuis maintenant).
export function chercherDepuis(p, sit, suite = null) {
  const fait = Math.max(0, Math.round(sit.fait || 0));
  const q = { ...p, essenceDepart: sit.essence ?? p.essenceDepart, depart: { c: sit.gomme, age: Math.max(0, Math.round(sit.age || 0)) },
    arretsMin: Math.max(0, Math.round(p.arretsMin || 0) - (sit.arretsFaits || 0)), dejaUtilisees: sit.gommesUtilisees || [] };
  if (suite) { q.suite = suite; q.nbResultats = 1; }
  if (p.mode === 'duree') {
    q.duree = (p.duree * 60 - (sit.ecoule || 0)) / 60;
    if (!(q.duree > 0)) return { strategies: [], tours: fait + 1, evaluees: 0, coupe: false, erreur: null, dernier: true };
  } else {
    q.tours = Math.round(p.tours) - fait;
    if (q.tours < 1) return { strategies: [], tours: fait, evaluees: 0, coupe: false, erreur: null, fini: true };
  }
  const r = chercherStrategies(q);
  if (r.tours !== null) r.tours += fait;
  for (const s of r.strategies) {
    for (const x of s.relais) { x.debut += fait; x.fin += fait; }
    for (const a of s.arrets) a.tour += fait;
    s.plages = (s.plages || []).map(([a, b]) => [a + fait, b + fait]);
  }
  return r;
}

// Écart (s) jusqu'où un autre ordre du même groupe est signalé (« Même chose dans un autre ordre »).
export const VARIANTE = 2;

function chercherPourTours(p, N) {
  const { codes, gommesMin, arretsOblig } = p;
  const cs = c => p.gommes[c].conso ?? p.conso;   // essence par tour de chaque code (rythme économie : moins)
  const marge = p.margeEssence || 0;
  const seuil = p.seuilPneu || 0;
  const pertePuits = p.pertePuits || 0;
  const tempsPneus = p.tempsPneus || 0;
  const K = p.nbResultats || 10;
  const LIMITE = 3e6; // nombre max de relais évalués (protection)
  const res = { strategies: [], evaluees: 0, coupe: false };
  const minNeuf = Math.min(...codes.map(c => p.gommes[c].tempsNeuf));
  const vies = Object.fromEntries(codes.map(c => [c, vieMax(p.gommes[c].usure, seuil)]));
  const vieLongue = Math.max(...Object.values(vies));
  const toursParPlein = Math.floor((100 - marge) / (p.consoMin ?? p.conso) + 1e-9);
  const deja = p.dejaUtilisees || [];   // gommes déjà utilisées avant (mode course)
  const suite = p.suite || null;        // relais imposés (mode course : stratégie choisie)
  const meilleurs = []; // triés du plus rapide au plus lent
  let arretsVoulus = 0;  // la recherche se fait à n arrêts, puis n+1… (les premiers résultats écartent vite les autres)

  // Groupe (« famille ») : mêmes trains de pneus neufs (combien de chaque gomme) et même nombre d'arrêts.
  // L'ordre des relais et le tour des arrêts ne comptent pas : on ne garde que la meilleure de chaque groupe,
  // et on note le meilleur temps de chaque autre ordre (variantes) pour « Même chose dans un autre ordre ».
  // Même ordre et même temps (à 0,05 s près) : pour chaque arrêt, la plage de tours où il peut se faire (plages).
  const cle = s => s.relais.map(r => r.code + (r.neuf ? '' : '=')).join('>');
  const inserer = s => {
    let bas = 0, haut = meilleurs.length; // insertion à la bonne place (liste déjà triée)
    while (bas < haut) { const m = (bas + haut) >> 1; if (meilleurs[m].total <= s.total) bas = m + 1; else haut = m; }
    meilleurs.splice(bas, 0, s);
  };
  const noterVariante = (m, k, s) => {
    const v = m.variantes.find(x => x.cle === k);
    if (!v) m.variantes.push({ cle: k, texte: ordreStrategie(s), total: s.total });
    else if (s.total < v.total) v.total = s.total;
  };
  function garder(s) {
    const k = cle(s), f = famille(s.relais, s.arrets.length);
    const i = meilleurs.findIndex(m => m.famille === f);
    if (i >= 0) {
      const m = meilleurs[i];
      if (m.cle === k && Math.abs(m.total - s.total) < 0.05) {
        s.arrets.forEach((a, j) => { const pl = m.plages[j]; pl[0] = Math.min(pl[0], a.tour); pl[1] = Math.max(pl[1], a.tour); });
        return;
      }
      if (s.total >= m.total) { if (k !== m.cle) noterVariante(m, k, s); return; }
      // Plus rapide que la meilleure du groupe : elle la remplace (l'ancienne devient une variante si l'ordre diffère).
      meilleurs.splice(i, 1);
      s.cle = k; s.famille = f; s.plages = s.arrets.map(a => [a.tour, a.tour]);
      s.variantes = m.variantes.filter(v => v.cle !== k);
      if (m.cle !== k) noterVariante(s, m.cle, m);
      inserer(s);
      return;
    }
    s.cle = k; s.famille = f; s.plages = s.arrets.map(a => [a.tour, a.tour]); s.variantes = [];
    inserer(s);
    if (meilleurs.length > K) meilleurs.pop();
  }
  // plafondTotal (course en durée) : au-delà, la stratégie finit trop tard, inutile de la chercher.
  const pire = () => Math.min(p.plafondTotal ?? Infinity, meilleurs.length < K ? Infinity : meilleurs[meilleurs.length - 1].total);

  // Minimum d'arrêts pour faire R tours de plus (chaque relais est limité par les pneus et par le réservoir).
  const arretsMin = R => (R <= 0 ? 0 : Math.max(1, Math.ceil(R / Math.min(vieLongue, toursParPlein))));
  // Meilleur temps possible pour finir la course depuis une situation, sans compter la règle des gommes différentes
  // (donc jamais plus que le vrai meilleur temps) : sert de borne pour abandonner tôt les chemins trop lents.
  // Calcul exact, gardé en mémoire par situation. La situation compte les arrêts qui restent (et si les arrêts
  // obligatoires sont faits) plutôt que les arrêts faits : la mémoire sert pour tous les nombres d'arrêts essayés.
  const memoReste = new Map();
  const numEss = new Map();   // essence (arrondie) → petit numéro, pour une clé en nombre (plus rapide)
  // Rythme économie sur des pneus neufs : seulement pour un relais plus long que ce que permet le rythme normal
  // (pneus ou réservoir) ; plus court, rouler plus lentement ne fait que perdre du temps. Même règle pour la borne.
  function longueurMin(c, age, ess, arret) {
    if (age !== 0 || !(rythmeDe(c) > 0)) return 1;
    const v = base(c);
    if (vies[v] === undefined) return 1;
    return Math.min(vies[v], Math.floor(((arret ? 100 : ess) - marge) / cs(v) + 1e-9)) + 1;
  }
  const idx = Object.fromEntries(codes.map((c, i) => [c, i]));
  const ARRET = { P: 1, E: 2 };
  // Depuis le début d'un relais (arret : null = départ, 'P' = pneus neufs, 'E' = mêmes pneus) ; faits = arrêts faits avant.
  function reste(fait, c, age, ess, arret, faits) {
    const ke = Math.round(ess * 1000);
    let ie = numEss.get(ke);
    if (ie === undefined) { ie = numEss.size; numEss.set(ke, ie); }
    const restants = arretsVoulus - faits, oblig = faits >= arretsOblig ? 1 : 0;
    const k = (((((fait * 64 + idx[c]) * 1024 + age) * 4 + (arret ? ARRET[arret] : 0)) * 2 + oblig) * 128 + restants) * 4096 + ie;
    const vu = memoReste.get(k);
    if (vu !== undefined) return vu;
    const g = p.gommes[c];
    const R0 = N - fait, maxPneu = Math.max(fait === 0 ? 1 : 0, vies[c] - age); // pneus en place : on finit au moins le tour en cours
    const faitsApres = faits + (arret ? 1 : 0), n0 = arretsVoulus - faitsApres;
    let best = Infinity;
    const conso = cs(c);
    for (let L = longueurMin(c, age, ess, arret); L <= Math.min(R0, maxPneu); L++) {
      let e = ess, tArret = 0;
      if (arret) {
        const ajout = Math.max(0, conso * L + marge - e);
        if (e + ajout > 100 + 1e-9) break;
        if (arret === 'E' && ajout <= 0 && faits >= arretsOblig) continue;
        tArret = pertePuits + (arret === 'P' ? tempsPneus : 0) + ajout / p.ravitaillement;
        e += ajout;
      }
      const eFin = e - conso * L;
      if (eFin < marge - 1e-9) break;
      const R = R0 - L;
      if (R > 0 && n0 < arretsMin(R)) continue;
      if (R === 0 && n0 !== 0) continue;
      const v = tArret + tempsRelais(g, age, L) + fin(fait + L, c, age + L, eFin, faitsApres);
      if (v < best) best = v;
    }
    memoReste.set(k, best);
    return best;
  }
  // Après un relais fini au tour « fait » : course finie, ou arrêt (pneus neufs de chaque gomme, ou mêmes pneus).
  function fin(fait, c, age, ess, faits) {
    if (fait >= N) return faits === arretsVoulus ? 0 : Infinity;
    let best = reste(fait, c, age, ess, 'E', faits);
    for (const x of codes) best = Math.min(best, reste(fait, x, 0, ess, 'P', faits));
    return best;
  }

  // Mémoire des situations déjà vues : même tour, mêmes pneus, même essence, même arrêt en cours, mêmes arrêts faits
  // et mêmes gommes utilisées = même suite possible. Pour chaque situation, on note les temps d'arrivée par groupe
  // des relais déjà faits (même suite + groupes de départ différents = groupes d'arrivée différents). On abandonne ce chemin :
  //   - si K autres groupes y sont déjà arrivés plus vite (il ne peut plus être dans les K meilleurs groupes) ;
  //   - si son groupe y est déjà arrivé plus de VARIANTE s plus vite (il ne donnerait qu'un autre ordre trop lent),
  //     ou déjà K fois plus vite.
  const vus = new Map();
  const indexGomme = Object.fromEntries([...new Set(codes.map(base))].map((c, i) => [c, i]));
  function dejaMieux(fait, pneu, essence, t, plan, arret) {
    let masque = 0;
    if (gommesMin > 1) for (const r of plan.relais) masque |= 1 << indexGomme[r.gomme];
    const k = `${fait}|${pneu.c}|${pneu.age}|${essence.toFixed(3)}|${arret ? (arret.pneus ? 'P' : 'E') : '-'}|${plan.arrets.length}|${arretsVoulus}|${masque}`;
    const f = famille(plan.relais, 0);
    let m = vus.get(k);
    if (!m) { vus.set(k, new Map([[f, [t]]])); return false; }
    let plusVite = 0;
    for (const [g, l] of m) if (g !== f && l[0] < t - 1e-9 && ++plusVite >= K) return true;
    const l = m.get(f);
    if (!l) { m.set(f, [t]); return false; }
    if (t > l[0] + 0.05) return true;
    if (l.length >= K && t >= l[l.length - 1] - 1e-9) return true;
    l.push(t); l.sort((a, b) => a - b); if (l.length > K) l.pop();
    return false;
  }

  // fait = tours finis ; pneu = { c, age } ; essence = % au début du relais ; t = temps jusqu'ici.
  function relais(fait, pneu, essence, t, plan, arretEnCours) {
    if (fait > 0 && dejaMieux(fait, pneu, essence, t, plan, arretEnCours)) return;
    const g = p.gommes[pneu.c], conso = cs(pneu.c), vraie = base(pneu.c);
    const reste = N - fait;
    const maxPneu = Math.max(fait === 0 ? 1 : 0, vies[pneu.c] - pneu.age);
    // Rythme économie sur des pneus neufs : seulement pour un relais plus long que ce que permet le rythme normal
    // (pneus ou réservoir). Plus court, rouler plus lentement ne fait que perdre du temps.
    for (let L = longueurMin(pneu.c, pneu.age, essence, arretEnCours); L <= Math.min(reste, maxPneu); L++) {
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
        arret = { ...arret, pneus: arret.pneus ? base(arret.pneus) : null, essence: ajout, duree: tArret };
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
      if (tot + fin(fait + L, pneu.c, pneu.age + L, essFin, faits) >= pire() - 1e-6) continue;
      const r = { gomme: vraie, code: pneu.c, rythme: rythmeDe(pneu.c), neuf: pneu.age === 0, debut: fait + 1, fin: fait + L, tours: L,
        ageDebut: pneu.age, usureFin: 100 - g.usure * (pneu.age + L), essenceFin: essFin, temps: tR,
        g: { tempsNeuf: g.tempsNeuf, perte: g.perte, usure: g.usure, conso } };
      const nPlan = { relais: [...plan.relais, r], arrets: arret ? [...plan.arrets, arret] : plan.arrets };
      if (R === 0) {
        if (new Set([...deja, ...nPlan.relais.map(x => x.gomme)]).size < gommesMin) continue;
        if (suite && nPlan.relais.length !== suite.length) continue;
        garder({ total: tot, ...nPlan });
        continue;
      }
      // Arrêt après ce relais : pneus neufs (chaque gomme) ou mêmes pneus (essence seulement, ou rien).
      // Avec une suite imposée : seulement le relais suivant de la suite.
      const suivant = suite ? suite[nPlan.relais.length] : null;
      if (suite && !suivant) continue;
      for (const c of codes) {
        if (suivant && !(suivant.neuf && suivant.gomme === base(c))) continue;
        relais(fait + L, { c, age: 0 }, essFin, tot, nPlan, { tour: fait + L, pneus: c });
      }
      if (!suivant || (!suivant.neuf && suivant.gomme === vraie)) relais(fait + L, { c: pneu.c, age: pneu.age + L }, essFin, tot, nPlan, { tour: fait + L, pneus: null });
      if (res.coupe) return;
    }
  }
  const depart = Math.min(100, p.essenceDepart ?? 100);
  // Pneus en place (mode course) : on part avec cette gomme et cet âge ; sinon pneus neufs de chaque gomme.
  const dep = p.depart || null;
  const age0 = dep ? dep.age : 0;
  const premieres = dep ? codes.filter(c => base(c) === dep.c) : suite ? codes.filter(c => base(c) === suite[0].gomme) : codes;
  // Pas de maximum d'arrêts : on en ajoute tant qu'un arrêt de plus peut encore être plus rapide.
  // Suite imposée : nombre d'arrêts fixé par la suite.
  const plafond = suite ? suite.length - 1 : Math.max(arretsOblig, Math.min(N - 1, p.plafondArrets ?? 60)); // plafondArrets : pour les tests
  for (arretsVoulus = suite ? plafond : arretsOblig; arretsVoulus <= plafond && !res.coupe; arretsVoulus++) {
    if (N * minNeuf + arretsVoulus * pertePuits >= pire()) break;
    if (arretsVoulus + 1 < Math.ceil(N / Math.min(vieLongue, toursParPlein))) continue;
    for (const c of premieres) {
      if (reste(0, c, age0, depart, null, 0) >= pire() - 1e-6) continue;
      relais(0, { c, age: age0 }, depart, 0, { relais: [], arrets: [] }, null);
    }
  }
  res.strategies = meilleurs;
  return res;
}

// Groupe d'une stratégie : trains de pneus neufs (gommes triées) et nombre d'arrêts. « RM+RS+RS|2 ».
export function famille(relais, nbArrets) {
  return relais.filter(r => r.neuf).map(r => r.gomme).sort().join('+') + '|' + nbArrets;
}

// Ordre des gommes seulement : « RM → RS → = RS » (« doux » = relais roulé en économie).
export function ordreStrategie(s) {
  return s.relais.map((r, i) => (i && !r.neuf ? '= ' : '') + r.gomme + (r.rythme ? ' doux' : '')).join(' → ');
}

// Autres ordres du même groupe à moins de « ecart » secondes de la meilleure : [{ texte, plus }].
export function autresOrdres(s, ecart = VARIANTE) {
  return (s.variantes || []).map(v => ({ texte: v.texte, plus: v.total - s.total }))
    .filter(v => v.plus <= ecart).sort((a, b) => a.plus - b.plus);
}

// Résumé court : « RS 13 → RM 17 » (« = » quand on garde les pneus).
// Avec des plages d'arrêt (égalités) : « RS → RS, arrêt entre les tours 6 et 13 » se lit mieux que des tours précis.
export function resumeStrategie(s) {
  const libre = (s.plages || []).some(p => p[1] > p[0]);
  if (libre) return ordreStrategie(s);
  return s.relais.map((r, i) => (i && !r.neuf ? '= ' : '') + r.gomme + (r.rythme ? ' doux' : '') + ' ' + r.tours).join(' → ');
}
