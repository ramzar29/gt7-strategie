// Caméra facultative du mode course : téléphone posé près de la télé, pointé sur les 4 barres d'usure des pneus.
// On touche les 4 coins du bloc des barres, on vérifie les 4 %, puis une photo toutes les N s ; valeur rendue =
// médiane des 3 dernières mesures. Mise au point continue et zoom − / + quand le téléphone le permet.
import { mesurerBloc, medianeUsure } from './lecture.js';
import { choisirCoins, fenetre } from './lecture-ecran.js';
import { h, toast, fr } from './ui.js';

// conteneur : où mettre la petite vidéo ; opts = { intervalle (s), mesure(usure[4]) , etat(texte) }.
// Rend { recaler(), arreter() } ou null si la caméra ne s'ouvre pas.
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
  try { if (cap.focusMode?.includes('continuous')) await piste.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* tant pis */ }
  let zoom = cap.zoom ? (piste.getSettings?.().zoom ?? cap.zoom.min) : null;
  const video = h('video', { class: 'mc-video', autoplay: true, muted: true, playsinline: true });
  video.muted = true; video.setAttribute('playsinline', '');
  video.srcObject = flux;
  await video.play().catch(() => {});
  if (!video.videoWidth) await new Promise(ok => video.addEventListener('loadedmetadata', ok, { once: true }));
  conteneur.replaceChildren(video);

  let coins = null, minuterie = null, occupe = false, dernieres = [];
  const capturer = () => {
    const cv = document.createElement('canvas'); cv.width = video.videoWidth; cv.height = video.videoHeight;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0);
    return { canvas: cv, img: ctx.getImageData(0, 0, cv.width, cv.height) };
  };
  const photo = () => {
    if (occupe || !coins) return;
    occupe = true;
    try {
      const u = mesurerBloc(capturer().img, coins);
      if (u.some(Number.isFinite)) {
        dernieres = [...dernieres.slice(-2), u];
        opts.mesure(medianeUsure(dernieres));
        opts.etat?.(`Caméra : ${u.map(v => (v === null ? '?' : `${v} %`)).join(' · ')}`);
      } else opts.etat?.('Caméra : barres introuvables (Recaler ?)');
    } catch (e) { opts.etat?.(`Caméra : ${e.message}`); } finally { occupe = false; }
  };
  // La caméra vient de s'ouvrir : sa première image peut être noire (exposition pas prête). On attend une image
  // qui n'est pas presque noire, au plus 3 s.
  const attendreImage = async () => {
    const petit = document.createElement('canvas'); petit.width = 48; petit.height = 27;
    const ctx = petit.getContext('2d', { willReadFrequently: true });
    const fin = Date.now() + 3000;
    while (Date.now() < fin) {
      if (video.videoWidth && video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, petit.width, petit.height);
        const d = ctx.getImageData(0, 0, petit.width, petit.height).data;
        let somme = 0;
        for (let i = 0; i < d.length; i += 4) somme += d[i] + d[i + 1] + d[i + 2];
        if (somme / (d.length / 4) / 3 > 12) return true;
      }
      await new Promise(ok => setTimeout(ok, 150));
    }
    return false;
  };
  const changerZoom = async sens => {
    if (!cap.zoom) return;
    zoom = Math.min(cap.zoom.max, Math.max(cap.zoom.min, zoom + sens * Math.max(cap.zoom.step || 0.1, (cap.zoom.max - cap.zoom.min) / 10)));
    try { await piste.applyConstraints({ advanced: [{ zoom }] }); } catch { /* tant pis */ }
  };

  async function recaler() {
    clearInterval(minuterie); minuterie = null;
    let fini = false;
    // Fenêtre fermée par ✕ : les photos reprennent avec les coins d'avant (sinon la caméra ne mesurerait plus rien).
    const { corps, fermer } = fenetre('Caméra sur les barres d’usure', () => {
      fini = true;
      if (minuterie) return;
      if (coins) demarrerPhotos();
      else opts.etat?.('Caméra : coins pas placés (Recaler)');
    });
    const zoneBoutons = h('div', { class: 'boutons' },
      h('button', { onclick: () => refaire() }, 'Nouvelle image'),
      cap.zoom ? h('button', { onclick: async () => { await changerZoom(-1); refaire(); } }, 'Zoom −') : null,
      cap.zoom ? h('button', { onclick: async () => { await changerZoom(1); refaire(); } }, 'Zoom +') : null);
    const zone = h('div', {});
    corps.append(zoneBoutons, zone);
    let essai = 0;
    const refaire = async () => {
      const no = ++essai;
      zone.replaceChildren(h('p', { class: 'aide' }, 'Image de la caméra…'));
      await attendreImage();
      if (fini || no !== essai) return;
      const { canvas } = capturer();
      // Vérification dès le 4e coin (le bouton sous l'image pouvait être hors de l'écran).
      const choisis = await choisirCoins(zone, canvas, { ok: 'Vérifier', sansCapture: true, auto: true, objet: 'du bloc des 4 barres',
        aide: 'Touche les 4 coins du rectangle qui entoure les 4 barres des pneus (le haut des barres avant, le bas des barres arrière). Ensuite, ne bouge plus le téléphone.' });
      if (fini || !choisis || no !== essai) return;
      const u = mesurerBloc(capturer().img, choisis);
      corps.scrollTop = 0;
      zone.replaceChildren(...[
        h('p', {}, 'Usure lue (avant gauche, avant droit, arrière gauche, arrière droit) :'),
        h('p', { class: 'mc-moyen' }, u.map(v => (v === null ? '?' : `${fr(v, 0)} %`)).join(' · ')),
        u.some(v => v === null) ? h('p', { class: 'avertissement' }, 'Une barre n’est pas trouvée : recommence en serrant mieux les coins, ou zoome.') : null,
        h('div', { class: 'boutons' },
          h('button', { class: 'principal', onclick: () => { coins = choisis; dernieres = [u]; opts.mesure(u); fini = true; fermer(); demarrerPhotos(); } }, 'C’est bon'),
          h('button', { onclick: refaire }, 'Recommencer'))].filter(Boolean));
    };
    refaire();
  }
  const demarrerPhotos = () => {
    clearInterval(minuterie);
    minuterie = setInterval(photo, Math.max(5, opts.intervalle || 15) * 1000);
  };
  const arreter = () => { clearInterval(minuterie); flux.getTracks().forEach(t => t.stop()); conteneur.replaceChildren(); };
  await recaler();
  return { recaler, arreter };
}
