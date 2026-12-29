// Données de la PS5 (télémétrie GT7) : logique pure, testée par tests/ps5-test.mjs.
// Le module Android (Gt7Telemetrie.java) envoie ~10 fois par seconde :
// { tour (tour en cours, 0 avant le départ), tours (total), dernier (ms du dernier tour), meilleur, essence (litres),
//   capacite, vitesse (m/s), temps: [AvG, AvD, ArG, ArD] °C (moyenne depuis l'envoi précédent), recu (ms) }.

export const REMPLISSAGE = 2;     // l'essence remonte de plus de 2 points (sur FENETRE_PLEIN) : on fait le plein
export const FENETRE_PLEIN = 5000; // ms : on compare au plus bas de ces dernières secondes (plein d'un coup ou peu à peu)
export const ATTENTE_TEMPS = 2000; // ms : le dernier temps peut arriver un peu après le changement de tour

export const pourcentEssence = d => (d && d.capacite > 0 && Number.isFinite(d.essence) ? Math.max(0, Math.min(100, (d.essence / d.capacite) * 100)) : null);

export function nouveauFlux() {
  return { tour: null, dernierAvant: null, changeA: null, attendu: null, essence: null, debutTour: null,
    recentes: [], remplit: false, plein: null };
}

// À chaque envoi : rend { change (tour qui commence ou null), temps: { tour, s } ou null, plein (% après le plein) ou null }.
export function recevoir(f, d, maintenant = d.recu ?? Date.now()) {
  const out = { change: null, temps: null, plein: null };
  const L = d.tour;
  if (Number.isInteger(L) && L >= 1 && L !== f.tour) {
    if (f.tour !== null && L === f.tour + 1) { f.attendu = f.tour; f.changeA = maintenant; }
    else f.attendu = null;
    f.tour = L; f.debutTour = maintenant; out.change = L;
  }
  // Temps du tour qui vient de finir : la nouvelle valeur de « dernier », sinon celle qui est là après 2 s.
  if (f.attendu !== null && d.dernier > 0) {
    if (d.dernier !== f.dernierAvant || maintenant - f.changeA >= ATTENTE_TEMPS) {
      out.temps = { tour: f.attendu, s: d.dernier / 1000 };
      f.attendu = null;
    }
  }
  if (f.attendu === null || out.temps) f.dernierAvant = d.dernier;
  // Plein : l'essence dépasse de plus de REMPLISSAGE le plus bas des FENETRE_PLEIN dernières ms. Tant qu'elle
  // continue de monter, chaque nouvelle valeur est rendue (le suivi corrige l'essence du début du relais).
  const e = pourcentEssence(d);
  if (e !== null) {
    f.recentes ||= [];
    f.recentes = f.recentes.filter(x => maintenant - x.t <= FENETRE_PLEIN && x.t <= maintenant);
    const bas = f.recentes.length ? Math.min(...f.recentes.map(x => x.e)) : f.essence;   // trou dans les données : dernière valeur
    if (f.remplit) {
      if (e > f.plein + 0.05) { out.plein = e; f.plein = e; }
      else if (e < f.plein - 0.5) { f.remplit = false; f.recentes = []; }   // le plein est fini, on roule (oublier les valeurs du plein)
    } else if (bas !== null && e - bas > REMPLISSAGE) { out.plein = e; f.remplit = true; f.plein = e; }
    f.recentes.push({ t: maintenant, e });
    f.essence = e;
  }
  return out;
}

// Moyenne glissante : tau = adoucissement (s) ; 0 = valeur brute.
export function adoucir(prec, valeur, dt, tau) {
  if (!Number.isFinite(valeur)) return prec;
  if (!Number.isFinite(prec) || !(tau > 0)) return valeur;
  return prec + (valeur - prec) * (1 - Math.exp(-Math.max(0, dt) / tau));
}

// Couleur d'un pneu : 'froid' | 'bon' | 'chaud', avec un écart pour ne pas clignoter autour d'une limite.
export function couleurTemp(prec, t, froid, chaud, ecart = 2) {
  if (!Number.isFinite(t)) return prec || 'bon';
  if (!prec) return t > chaud ? 'chaud' : t < froid ? 'froid' : 'bon';   // première valeur : limites seules
  if (t > chaud + ecart) return 'chaud';
  if (t < froid - ecart) return 'froid';
  if (prec === 'chaud' && t > chaud - ecart) return 'chaud';
  if (prec === 'froid' && t < froid + ecart) return 'froid';
  return 'bon';
}

// Couleur de l'usure d'un pneu (ce qui reste, en %) : 'bon' (≥ 50), 'moyen', 'use' (sous 25 ou sous le seuil de la course).
export const USURE_BONNE = 50, USURE_FAIBLE = 25;
export function couleurUsure(v, seuil = 0) {
  if (!Number.isFinite(v)) return null;
  if (v < Math.max(USURE_FAIBLE, Number.isFinite(seuil) ? seuil : 0)) return 'use';
  return v >= USURE_BONNE ? 'bon' : 'moyen';
}

// ---- Liaison avec un 2e téléphone « Caméra » (usure des pneus) ----
// La Caméra envoie { n, u, e } : n = numéro de la mesure (change à chaque mesure), u = usure des 4 pneus en % (absente tant
// que rien n'est lu), e = état de la recherche des barres ('cherche', 'trouvees', 'perdues', 'manuel' ; absent avant la 0.16.0).
// Elle renvoie la dernière mesure toutes les quelques secondes : le Pilote sait ainsi qu'elle est toujours là.
export const MUETTE = 60000;   // ms sans message : la caméra est muette (avertissement)
export const ETATS_CAMERA = { cherche: 'cherche les barres…', trouvees: 'barres trouvées', perdues: 'barres perdues (rapproche ou zoome)', manuel: 'lignes placées à la main' };
export const nouvelleLiaison = () => ({ vue: null, n: null, de: null, etat: null });
// Rend l'usure (4 valeurs, null = pas lue) quand c'est une nouvelle mesure, sinon null.
export function recevoirUsure(L, msg, maintenant) {
  if (!msg) return null;
  if (Object.hasOwn(ETATS_CAMERA, msg.e)) { L.etat = msg.e; L.vue = maintenant; if (msg.de) L.de = msg.de; }
  if (!Array.isArray(msg.u) || msg.u.length !== 4) return null;
  const u = msg.u.map(v => (Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null));
  if (!u.some(v => v !== null)) return null;
  L.vue = maintenant;
  if (msg.de) L.de = msg.de;
  if (msg.n === L.n) return null;
  L.n = msg.n;
  return u;
}
// 'attente' (rien reçu), 'connectee' ou 'muette' (plus rien depuis MUETTE).
export const etatLiaison = (L, maintenant, muette = MUETTE) => (L.vue === null ? 'attente' : maintenant - L.vue > muette ? 'muette' : 'connectee');

// Fausse PS5 pour essayer dans le navigateur (adresse avec ?essai) : un tour toutes les `duree` s.
export function simulateur(envoyer, { duree = 20, tours = 30 } = {}) {
  let t = 0, tour = 1, dernier = 0, essence = 50;
  const id = setInterval(() => {
    t += 0.1;
    if (t >= duree) { t = 0; tour++; dernier = Math.round((118 + Math.random() * 2 + tour * 0.1) * 1000); }
    essence = Math.max(0, essence - 2.4 / (duree * 10));
    const base = 75 + 10 * Math.sin(Date.now() / 3000);
    envoyer({ tour, tours, dernier, meilleur: dernier, essence, capacite: 100, vitesse: 50,
      temps: [base + Math.random() * 8, base + 4 + Math.random() * 8, base - 6, base - 3], recu: Date.now() });
  }, 100);
  return () => clearInterval(id);
}
