// Caméra du mode course : téléphone pointé sur les 4 barres d'usure de la télé. Rien à placer (0.16.0) : l'app cherche
// les barres seule (barres.js, dans un worker), les suit à chaque photo et les recherche si elle les perd.
// Rectangles modifiés depuis la vue (vue-camera.js) : `repondre`.
// Mesure = 5 images en 1 s, valeur du milieu. Mise au point continue, exposition baissée et zoom si le téléphone le permet.
import { cadres, centres, memeEndroit, mediane, confirmer, poseDepuisCentres } from './barres.js';
import { FAIRE } from './oeil.js';
import { h, s, toast } from './ui.js';

const IMAGES = 5, ENTRE_IMAGES = 200;   // une mesure
const FOIS = 3;                         // mêmes barres trouvées 3 fois de suite avant d'y croire
const EXPOSITIONS = [-1, 0, -2];        // essayées tour à tour tant que rien n'est trouvé (télé trop claire à l'image)

// conteneur : où mettre la vidéo ; opts = { intervalle (s), mesure(usure[4]), etat({ etat, texte, ms }) }.
// etat : 'cherche' (pas encore trouvées), 'trouvees', 'perdues', 'manuel' (rectangles gardés tels que placés à la main).
// Rend { chercher(), zoomer(sens) ou null, repondre(question), arreter() } ou null si la caméra ne s'ouvre pas.
export async function ouvrirCameraBarres(conteneur, opts) {
  let flux;
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) {
    toast(`Caméra impossible à ouvrir${e?.name === 'NotAllowedError' ? ' : permission refusée' : ''}`);
    return null;
  }
  const piste = flux.getVideoTracks()[0];
  const cap = piste.getCapabilities?.() || {};
  const regler = async o => { try { await piste.applyConstraints({ advanced: [o] }); return true; } catch { return false; } };
  if (cap.focusMode?.includes('continuous')) await regler({ focusMode: 'continuous' });
  let zoom = cap.zoom ? (piste.getSettings?.().zoom ?? cap.zoom.min) : null;
  let noExposition = 0;
  const exposer = async () => {
    const c = cap.exposureCompensation; if (!c) return;
    await regler({ exposureCompensation: Math.min(c.max, Math.max(c.min, EXPOSITIONS[noExposition % EXPOSITIONS.length])) });
  };
  await exposer();

  const video = h('video', { class: 'mc-video', autoplay: true, muted: true, playsinline: true });
  video.muted = true; video.setAttribute('playsinline', '');
  video.srcObject = flux;
  await video.play().catch(() => {});
  if (!video.videoWidth) await new Promise(ok => video.addEventListener('loadedmetadata', ok, { once: true }));
  const lignes = s('svg', { class: 'mc-lignes', 'aria-hidden': 'true' });
  conteneur.replaceChildren(h('div', { class: 'mc-vue' }, video, lignes));

  // ---- Calcul dans un worker ; sinon ici même
  let ouvrier = (() => { try { return new Worker('js/oeil.js', { type: 'module' }); } catch { return null; } })();
  let no = 0; const attentes = new Map();
  if (ouvrier) {
    ouvrier.onmessage = e => { attentes.get(e.data.no)?.(e.data); attentes.delete(e.data.no); };
    ouvrier.onerror = () => { ouvrier = null; attentes.forEach(ok => ok({ r: null, ms: 0 })); attentes.clear(); };
  }
  const calculer = (img, mode, pose = null) => {
    if (!ouvrier) { const t = performance.now(), r = FAIRE[mode](img, pose); return Promise.resolve({ r, ms: Math.round(performance.now() - t) }); }
    return new Promise(ok => { attentes.set(++no, ok); ouvrier.postMessage({ no, img: { width: img.width, height: img.height, data: img.data }, mode, pose }, [img.data.buffer]); });
  };

  const toile = document.createElement('canvas'), ctx = toile.getContext('2d', { willReadFrequently: true });
  const capturer = () => {
    if (!video.videoWidth || video.readyState < 2) return null;
    if (toile.width !== video.videoWidth || toile.height !== video.videoHeight) { toile.width = video.videoWidth; toile.height = video.videoHeight; }
    ctx.drawImage(video, 0, 0);
    return ctx.getImageData(0, 0, toile.width, toile.height);
  };

  let vivant = true, tache = 0, reveil = null;
  let pose = null, taille = null, vue = null, fois = 0, echecs = 0, doutes = 0, dejaTrouvees = false, memoire = { bon: null, doute: null };
  let fixe = false, etatDit = 'cherche', derniereUsure = null, derniereMesure = 0;   // fixe : pose gardée telle que placée à la main
  const dormir = ms => new Promise(ok => { const t = setTimeout(ok, ms); reveil = () => { clearTimeout(t); ok(); }; });
  const dire = (etat, texte, ms = null) => { etatDit = etat; if (vivant) opts.etat?.({ etat, texte, ms }); };
  const dessiner = p => {
    lignes.setAttribute('viewBox', `0 0 ${video.videoWidth || 16} ${video.videoHeight || 9}`);
    lignes.replaceChildren(...(p ? cadres(p).map(c => s('polygon', { points: c.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ') })) : []));
  };
  const oublier = () => { pose = null; fixe = false; derniereUsure = null; vue = null; fois = 0; doutes = 0; dessiner(null); };

  // Une recherche dans toute l'image. Rend la pause avant la suite (ms).
  async function rechercher(t) {
    const img = capturer(); if (!img) return 300;
    const w = img.width, H = img.height, { r, ms } = await calculer(img, 'trouver');
    if (!vivant || t !== tache) return 0;
    const etat = dejaTrouvees && !r ? 'perdues' : 'cherche';   // vues mais pas encore 3 fois : pas « perdues »
    if (!r) {
      vue = null; fois = 0; dessiner(null);
      if (++echecs % 4 === 0) { noExposition++; await exposer(); }
      dire(etat, null, ms);
      return echecs > 60 ? 3000 : 800;   // longtemps sans rien (menus du jeu) : on ménage la batterie
    }
    fois = vue && memeEndroit(vue, r) ? fois + 1 : 1;
    vue = r; dessiner(r);
    if (fois < FOIS) { dire(etat, `vues ${fois} fois sur ${FOIS}`, ms); return 250; }
    pose = r; taille = [w, H]; echecs = 0; dejaTrouvees = true;
    dire('trouvees', null, ms);
    return 0;
  }

  // Une mesure : 5 images, les barres suivies de l'une à l'autre.
  async function mesurer(t) {
    const lectures = [], bon = fixe ? 'manuel' : 'trouvees'; let total = 0, p = pose;
    derniereMesure = performance.now();
    for (let i = 0; i < IMAGES; i++) {
      const debut = performance.now(), img = capturer();
      if (img && img.width === taille[0] && img.height === taille[1]) {   // téléphone tourné : l'image change de forme
        const { r, ms } = await calculer(img, fixe ? 'lire' : 'suivre', p);
        if (!vivant || t !== tache) return 0;
        total += ms; if (r) { p = r; lectures.push(r.usure); }
      }
      if (i - lectures.length >= 2) break;   // 3 images ratées : perdues
      if (i < IMAGES - 1) await dormir(Math.max(0, ENTRE_IMAGES - (performance.now() - debut)));
      if (!vivant || t !== tache) return 0;
    }
    if (lectures.length < 3) { oublier(); echecs = 0; dire('perdues'); return 0; }
    pose = p; dessiner(p);
    const u = confirmer(memoire, mediane(lectures));
    if (!u) {
      // Saut étonnant : relu tout de suite. Les barres sont toujours là : on les garde. S'il change sans arrêt, recherche
      // complète, au cas où on suivrait autre chose : on ne change d'endroit que si elle trouve mieux ailleurs.
      if (!fixe && ++doutes % 3 === 0) {
        const img = capturer(), { r } = img ? await calculer(img, 'trouver') : { r: null };
        if (!vivant || t !== tache) return 0;
        if (r && !memeEndroit(r, p) && r.note > p.note) { pose = r; taille = [img.width, img.height]; dessiner(r); }
      }
      dire(bon, 'valeur à confirmer', total);
      return 1500;
    }
    derniereUsure = u; doutes = 0;
    if (u.some(Number.isFinite)) opts.mesure(u);
    dire(bon, null, total);
    return Math.max(5, opts.intervalle || 15) * 1000;
  }

  (async () => {
    dire('cherche');
    while (vivant) {
      let pause = 1000;
      try { pause = await (pose ? mesurer(tache) : rechercher(tache)); } catch (e) { dire(dejaTrouvees ? 'perdues' : 'cherche', e.message); }
      if (vivant && pause > 0) await dormir(pause);
    }
  })();

  const chercher = () => { tache++; oublier(); echecs = 0; memoire = { bon: null, doute: null }; dire('cherche'); reveil?.(); };
  const zoomer = async sens => {
    zoom = Math.min(cap.zoom.max, Math.max(cap.zoom.min, zoom * (sens > 0 ? 1.2 : 1 / 1.2)));
    await regler({ zoom });
    chercher();
  };

  // ---- Questions de la vue (cet appareil, ou le Pilote par le Wi-Fi) : { q: 'voir' | 'zoom' | 'chercher' | 'poser', pres, … }
  const toileVue = document.createElement('canvas');
  function voir({ pres }) {
    const W = video.videoWidth, H = video.videoHeight; if (!W || video.readyState < 2) return { erreur: 'caméra pas prête' };
    const p = pose || vue; let x = 0, y = 0, w = W, h2 = H;
    if (pres && p) {   // de près : le bloc des barres et un peu autour
      const c = cadres(p).flat(), xs = c.map(q => q[0]), ys = c.map(q => q[1]), l = Math.max(...xs) - Math.min(...xs), m = Math.max(...ys) - Math.min(...ys);
      x = Math.max(0, Math.floor(Math.min(...xs) - l * 0.35)); y = Math.max(0, Math.floor(Math.min(...ys) - m * 0.35));
      w = Math.min(W - x, Math.ceil(l * 1.7)); h2 = Math.min(H - y, Math.ceil(m * 1.7));
      if (w < 20 || h2 < 20) { x = 0; y = 0; w = W; h2 = H; }
    }
    const k = Math.min(1, 1100 / Math.max(w, h2));
    toileVue.width = Math.round(w * k); toileVue.height = Math.round(h2 * k);
    toileVue.getContext('2d').drawImage(video, x, y, w, h2, 0, 0, toileVue.width, toileVue.height);
    // Quelqu'un regarde : mesures plus rapprochées, pour que les rectangles suivent l'image.
    if (pose && performance.now() - derniereMesure > 4000) reveil?.();
    return { image: toileVue.toDataURL('image/jpeg', 0.7), x, y, w, h: h2, etat: etatDit, usure: derniereUsure, zoom: !!cap.zoom,
      ...(p ? { cadres: cadres(p), centres: centres(p), dw: p.dw, dh: p.dh } : {}) };
  }
  async function poser(d) {
    const p = poseDepuisCentres(d.centres, d.dw, d.dh), img = capturer();
    if (!p || !img) return { erreur: p ? 'caméra pas prête' : 'forme impossible' };
    const w = img.width, H = img.height;
    const r = d.fixe ? p : (await calculer(img, 'caler', p)).r;
    if (!r) return { ...voir(d), cale: false };
    tache++; oublier();
    pose = r; taille = [w, H]; fixe = !!d.fixe; dejaTrouvees = true; echecs = 0; memoire = { bon: null, doute: null };
    dessiner(r); dire(fixe ? 'manuel' : 'trouvees'); reveil?.();
    return { ...voir(d), cale: true };
  }
  async function repondre(d) {
    if (d.q === 'poser') return poser(d);
    if (d.q === 'zoom' && cap.zoom) await zoomer(d.sens > 0 ? 1 : -1);
    if (d.q === 'chercher') chercher();
    return voir(d);
  }
  const arreter = () => { vivant = false; reveil?.(); ouvrier?.terminate(); flux.getTracks().forEach(t => t.stop()); conteneur.replaceChildren(); };
  return { chercher, zoomer: cap.zoom ? zoomer : null, repondre, arreter };
}
