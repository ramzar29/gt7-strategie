// Calcul de la stratégie en arrière-plan (Web Worker) : l'écran reste fluide pendant une longue recherche.
// Mode course (direct) : la stratégie suivie (suite imposée) et la meilleure possible, depuis la situation en cours.
import { chercherStrategies, chercherDepuis } from './calc.js';

self.onmessage = e => {
  const { no, p, direct } = e.data;
  const t0 = performance.now();
  if (direct) {
    const suivie = direct.suite ? chercherDepuis(p, direct.sit, direct.suite) : null;
    const libre = chercherDepuis(p, direct.sit);
    self.postMessage({ no, r: { suivie, libre, ms: performance.now() - t0 } });
    return;
  }
  const r = chercherStrategies(p);
  self.postMessage({ no, r: { ...r, ms: performance.now() - t0 } });
};
