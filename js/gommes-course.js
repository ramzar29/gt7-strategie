// Gommes prévues pour la course (0.18.0). Module pur, testé (tests/gommes-course-test.mjs).
// Le mode course calcule seulement avec les gommes cochées au départ. Une gomme cochée sans relevés est ESTIMÉE à partir
// de la plus proche qui est connue, puis remplacée par ses vraies mesures dès qu'elle a roulé.
// Dureté, de la plus dure à la plus tendre. Pluie (IM, W) : pas comparables, jamais estimées.
const RANG = { CH: 0, CM: 1, CS: 2, SH: 3, SM: 4, SS: 5, RH: 6, RM: 7, RS: 8 };
// Écarts INVENTÉS d'un rang au suivant (plus tendre) : tour plus rapide de 0,7 %, usure × 1,4. À corriger avec de vraies courses.
export const PAS_TEMPS = 0.007, PAS_USURE = 1.4;
export const TOURS_MIN = 2;      // tours mesurés avant de croire une gomme apprise pendant la course
const TOURS_SURS = 5;            // au-dessous : perte par tour limitée (un tour raté ferait croire à des pneus finis)
const PERTE_MAX = 0.04;          // s perdues par tour et par % d'usure par tour, au plus

export const estimable = code => code in RANG;
export function estimerGomme(code, deCode, de) {
  if (!estimable(code) || !estimable(deCode) || !(de?.tempsNeuf > 0) || !(de?.usure > 0)) return null;
  const n = RANG[code] - RANG[deCode], k = PAS_USURE ** n;
  return { tempsNeuf: de.tempsNeuf * (1 - PAS_TEMPS * n), perte: (de.perte || 0) * k, usure: de.usure * k };
}

// p = paramètres du calcul, avec p.mesures = { code: { temps (tours mesurés), centre: [âge moyen, temps moyen] } }.
// cochees = gommes prévues ; enPlace = gomme sur la voiture ; apprises = gommes sans données au départ du mode course.
// Rend { gommes, estimees: [{ code, de }], sansDonnees: [codes], manque: null | { code, tours, usure (vrai = lue) } }.
export function gommesDeCourse(p, cochees, enPlace, apprises = []) {
  const complete = c => p.gommes[c]?.tempsNeuf > 0 && p.gommes[c]?.usure > 0;
  const tours = c => p.mesures?.[c]?.temps ?? 0;
  const connue = c => complete(c) && (!apprises.includes(c) || tours(c) >= TOURS_MIN);
  const valeurs = c => {
    const g = p.gommes[c], centre = p.mesures?.[c]?.centre, max = PERTE_MAX * g.usure;
    if (!apprises.includes(c) || tours(c) >= TOURS_SURS || !centre || !(g.perte > max)) return g;
    return { ...g, perte: max, tempsNeuf: centre[1] - max * centre[0] };
  };
  const gommes = {}, estimees = [], sansDonnees = [];
  const sources = Object.keys(p.gommes).filter(c => connue(c) && estimable(c));
  for (const c of [...new Set([...(cochees || []), enPlace])]) {
    if (!c) continue;
    if (connue(c)) { gommes[c] = valeurs(c); continue; }
    const loin = s => Math.abs(RANG[s] - RANG[c]) - (s === enPlace ? 0.5 : 0);   // à égalité, celle qui roule
    const de = estimable(c) ? [...sources].sort((a, b) => loin(a) - loin(b))[0] : null;
    if (de) { gommes[c] = estimerGomme(c, de, valeurs(de)); estimees.push({ code: c, de }); }
    else sansDonnees.push(c);
  }
  const manque = gommes[enPlace] ? null : { code: enPlace, tours: Math.min(tours(enPlace), TOURS_MIN), usure: p.gommes[enPlace]?.usure > 0 };
  return { gommes, estimees, sansDonnees: sansDonnees.filter(c => c !== enPlace), manque };
}
