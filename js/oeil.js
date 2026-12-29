// Recherche et lecture des barres d'usure en arrière-plan (Web Worker) : l'écran reste fluide.
import { trouverBarres, suivreBarres } from './barres.js';

self.onmessage = e => {
  const { no, img, pose } = e.data, t0 = performance.now();
  let r = null, erreur = null;
  try { r = pose ? suivreBarres(img, pose) : trouverBarres(img); } catch (x) { erreur = x.message; }
  self.postMessage({ no, r, erreur, ms: Math.round(performance.now() - t0) });
};
