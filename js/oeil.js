// Recherche et lecture des barres d'usure en arrière-plan (Web Worker) : l'écran reste fluide.
import { trouverBarres, suivreBarres, calerAutour, lireUsure } from './barres.js';

// mode : 'trouver' (toute l'image), 'suivre' (depuis pose), 'caler' (autour d'une pose faite à la main), 'lire' (pose gardée telle quelle).
export const FAIRE = {
  trouver: img => trouverBarres(img), suivre: suivreBarres, caler: calerAutour,
  lire: (img, pose) => ({ ...pose, usure: lireUsure(img, pose) }),
};

if (typeof document === 'undefined') self.onmessage = e => {
  const { no, img, mode, pose } = e.data, t0 = performance.now();
  let r = null, erreur = null;
  try { r = FAIRE[mode](img, pose); } catch (x) { erreur = x.message; }
  self.postMessage({ no, r, erreur, ms: Math.round(performance.now() - t0) });
};
