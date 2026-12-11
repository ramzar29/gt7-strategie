// Calcul de la stratégie en arrière-plan (Web Worker) : l'écran reste fluide pendant une longue recherche.
import { chercherStrategies } from './calc.js';

self.onmessage = e => {
  const { no, p } = e.data;
  const t0 = performance.now();
  const r = chercherStrategies(p);
  self.postMessage({ no, r: { ...r, ms: performance.now() - t0 } });
};
