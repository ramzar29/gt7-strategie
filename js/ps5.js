// Données de la PS5 (télémétrie GT7) : logique pure, testée par tests/ps5-test.mjs.
// Le module Android (Gt7Telemetrie.java) envoie ~10 fois par seconde :
// { tour (tour en cours, 0 avant le départ), tours (total), dernier (ms du dernier tour), meilleur, essence (litres),
//   capacite, vitesse (m/s), temps: [AvG, AvD, ArG, ArD] °C (moyenne depuis l'envoi précédent), recu (ms) }.

export const REMPLISSAGE = 2;     // l'essence remonte de plus de 2 points d'un coup : on fait le plein
export const ATTENTE_TEMPS = 2000; // ms : le dernier temps peut arriver un peu après le changement de tour

export const pourcentEssence = d => (d && d.capacite > 0 && Number.isFinite(d.essence) ? Math.max(0, Math.min(100, (d.essence / d.capacite) * 100)) : null);

export function nouveauFlux() {
  return { tour: null, dernierAvant: null, changeA: null, attendu: null, essence: null, debutTour: null };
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
  const e = pourcentEssence(d);
  if (e !== null) {
    if (f.essence !== null && e - f.essence > REMPLISSAGE) out.plein = e;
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
