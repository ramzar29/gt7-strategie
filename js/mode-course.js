// Mode course (temps réel) : le téléphone filme la télé, une photo toutes les N secondes, lecture du tour en cours
// et du dernier temps, stratégie recalculée à chaque tour. Écran rouge PUITS pendant le tour où il faut rentrer ;
// écran jaune « CHANGER » quand une autre stratégie est plus rapide d'au moins le seuil (Réglages).
import { GOMMES, nomGomme, lireTemps, ecrireTemps, lireNombre, chercherDepuis, ordreStrategie } from './calc.js';
import { mesurerPneus, mesurerEssence, redresser } from './lecture.js';
import { lireHaut, choisirCoins, fenetre } from './lecture-ecran.js';
import { nouveauSuivi, accepterTour, noterTemps, noterJauges, passerTour, verifierArret, situation, aProposer, suiteDe,
  releves, relaisEnCours, pireUsure, essenceFin, corrigerPneus, annulerArret, corrigerEssence } from './direct.js';
import { h, toast, fr, icone, libelle, pastille, compteur } from './ui.js';

export const REGLAGES_MODE = { seuil: '5', intervalle: '15' };
const DUREE_PROPOSITION = 60; // s

const pl = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const texteArrets = st => st.arrets.length ? `${pl(st.arrets.length, 'arrêt')} : fin du tour ${st.arrets.map(a => a.tour).join(', ')}` : 'Sans arrêt';
const pastilles = st => h('span', { class: 'pastilles' }, st.relais.map(x => pastille(x.gomme, 'petite', !x.neuf)));
// Arrêt possible sur plusieurs tours pour le même temps total : « (ou jusqu'au tour 13, même temps) ».
const plageTxt = st => { const p = st?.plages?.[0]; return p && p[1] > p[0] ? ` (ou jusqu'au tour ${p[1]}, même temps)` : ''; };
function quoiFaire(a) {
  const ess = a.essence > 0 ? `+${fr(a.essence, 0)} % d'essence` : null;
  const pn = a.pneus ? `pneus ${a.pneus} neufs` : 'mêmes pneus';
  return [pn, ess || (a.pneus ? "pas d'essence" : 'rien à ajouter')].join(' · ');
}

// ---------- Départ : stratégie, gomme et essence ----------
// opts = { c, D, strategies (déjà calculées, ou []), params () → paramètres du calcul, enregistrer, nouvelId, fini }
export function ouvrirModeCourse(opts) {
  const { c, strategies = [] } = opts;
  const { corps, fermer } = fenetre('Mode course');
  let choix = strategies.length ? 0 : -1;   // -1 = partir en neuf
  let gomme = strategies[0]?.relais[0].gomme || '';
  let essence = String(lireNombre(c.essenceDepart) ?? 100);
  const zone = h('div', {});
  const dessiner = () => {
    const st = strategies[choix];
    const cartes = strategies.map((x, i) => h('button', { type: 'button', class: 'choix-strat' + (i === choix ? ' actif' : ''), 'aria-pressed': String(i === choix),
      onclick: () => { choix = i; gomme = x.relais[0].gomme; dessiner(); } },
      h('span', { class: 'rang' }, i === 0 ? 'Meilleure' : `${i + 1}`), pastilles(x),
      h('span', { class: 'aide' }, texteArrets(x)),
      h('span', { class: 'temps' }, i === 0 ? ecrireTemps(x.total, 1) : `+${fr(x.total - strategies[0].total, 1)} s`)));
    const neuf = h('button', { type: 'button', class: 'choix-strat' + (choix === -1 ? ' actif' : ''), 'aria-pressed': String(choix === -1),
      onclick: () => { choix = -1; dessiner(); } }, h('span', { class: 'rang' }, 'Neuf'), h('span', {}, 'Partir en neuf : calcul au fil de la course'));
    zone.replaceChildren(...[
      h('h3', { class: 'titre-section' }, 'Stratégie à suivre'),
      strategies.length ? null : h('p', { class: 'aide' }, "Aucune stratégie calculée pour l'instant (onglet Stratégie) : l'app calculera pendant la course."),
      ...cartes, neuf,
      h('h3', { class: 'titre-section' }, 'Gomme de départ'),
      h('div', { class: 'choix-gommes' }, GOMMES.map(g => h('button', { type: 'button', class: 'choix-gomme' + (g.code === gomme ? ' actif' : ''),
        'aria-pressed': String(g.code === gomme), title: g.nom, onclick: () => { gomme = g.code; dessiner(); } }, pastille(g.code, '', false, g.nom)))),
      st && gomme && gomme !== st.relais[0].gomme ? h('p', { class: 'avertissement' }, `Cette stratégie part en ${st.relais[0].gomme} : elle sera recalculée à partir de ${gomme}.`) : null,
      h('h3', { class: 'titre-section' }, 'Essence au départ'),
      compteur({ valeur: essence, ecrire: v => { essence = v; }, lire: lireNombre, pas: 5, min: 0, unite: '%', etiquette: 'Essence au départ' }),
      h('p', { class: 'aide' }, `Une photo toutes les ${opts.D.modeCourse.intervalle} s (Réglages). Pose le téléphone face à la télé, sur un support qui ne bouge pas. Internet est nécessaire pour lire les chiffres.`),
      h('div', { class: 'boutons' },
        h('button', { class: 'principal', onclick: () => {
          if (!gomme) { toast('Choisis la gomme de départ'); return; }
          const e = Math.min(100, Math.max(0, lireNombre(essence) ?? 100));
          fermer();
          demarrer({ ...opts, gomme, essence: e, suite: choix >= 0 ? suiteDe(strategies[choix]) : null });
        } }, libelle('photo', 'Allumer la caméra')),
        h('button', { onclick: fermer }, 'Annuler'))].filter(Boolean));
  };
  dessiner();
  corps.append(zone);
}

// ---------- Écran plein écran ----------
async function demarrer(opts) {
  const { c, D, params, enregistrer, nouvelId } = opts;
  const reglage = k => lireNombre(D.modeCourse?.[k]) ?? lireNombre(REGLAGES_MODE[k]);
  const s = nouveauSuivi({ gomme: opts.gomme, essence: opts.essence, suite: opts.suite });
  const note = `Mode course ${new Date().toLocaleDateString('fr-CA')}`;
  let plan = null, libre = null, message = null, erreurCalcul = null, derniere = null, coins = null, enPause = true;
  let occupe = false, minuterie = null, verrou = null, flux = null, proposition = null, puitsVu = null, calculEnCours = false, chrono = null;
  const travailleur = (() => { try { return new Worker('js/travail.js', { type: 'module' }); } catch { return null; } })();
  let noCalcul = 0;

  const video = h('video', { class: 'mc-video', autoplay: true, muted: true, playsinline: true });
  video.muted = true; video.setAttribute('playsinline', '');
  const racine = h('div', { class: 'mc', role: 'dialog', 'aria-label': 'Mode course' });
  const contenu = h('div', { class: 'mc-contenu' });
  const pied = h('div', { class: 'mc-pied' });
  // La vidéo reste toujours dans la page (une vidéo retirée de la page s'arrête) : grande pour placer les coins, petite ensuite.
  racine.append(h('div', { class: 'mc-camera' }, video), contenu, pied);
  document.body.append(racine); document.body.classList.add('sans-defilement');
  try { await racine.requestFullscreen?.(); } catch { /* pas de plein écran : tant pis */ }

  // Écran gardé allumé (repris quand on revient sur l'app).
  const garderAllume = async () => { try { verrou = await navigator.wakeLock?.request('screen'); } catch { verrou = null; } };
  const auRetour = () => { if (document.visibilityState === 'visible' && racine.isConnected) garderAllume(); };
  document.addEventListener('visibilitychange', auRetour);
  garderAllume();

  // Rotation : l'image de la caméra tourne, les coins ne vont plus → pause et coins à replacer.
  const orientation = matchMedia('(orientation: portrait)');
  const tourne = () => { if (!coins) return; coins = null; mettreEnPause(true); toast('Le téléphone a tourné : replace les 4 coins'); afficher(); };
  orientation.addEventListener('change', tourne);

  const quitter = () => {
    clearInterval(minuterie); clearInterval(chrono);
    flux?.getTracks().forEach(t => t.stop());
    verrou?.release?.().catch(() => {});
    document.removeEventListener('visibilitychange', auRetour);
    orientation.removeEventListener('change', tourne);
    travailleur?.terminate();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    racine.remove();
    if (!document.querySelector('.fenetre-fond')) document.body.classList.remove('sans-defilement');
    opts.fini?.();
  };

  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    video.srcObject = flux;
    await video.play().catch(() => {});
  } catch (e) {
    contenu.replaceChildren(h('div', { class: 'mc-centre' },
      h('p', { class: 'erreur' }, `Caméra impossible à ouvrir${e?.name === 'NotAllowedError' ? ' : permission refusée' : ''}.`),
      h('p', { class: 'aide' }, "Autorise la caméra pour ce site dans le navigateur, puis réessaie."),
      h('button', { class: 'principal', onclick: quitter }, 'Fermer')));
    return;
  }

  // ---- Photos ----
  const capturer = () => {
    const W = video.videoWidth, H = video.videoHeight;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, W, H);
    return { canvas: cv, img: ctx.getImageData(0, 0, W, H) };
  };
  async function placerCoins() {
    mettreEnPause(true);
    if (!video.videoWidth) await new Promise(ok => video.addEventListener('loadedmetadata', ok, { once: true }));
    const { canvas } = capturer();
    const zone = h('div', { class: 'mc-coins' });
    contenu.replaceChildren(zone);
    racine.classList.add('choix-coins');
    pied.replaceChildren(h('button', { onclick: () => { if (confirm('Quitter le mode course ?')) quitter(); } }, 'Quitter'));
    const choisis = await choisirCoins(zone, canvas, { ok: 'Démarrer', sansCapture: true,
      aide: "Touche les 4 coins de l'image du jeu sur la télé, dans l'ordre. Ensuite, ne bouge plus le téléphone." });
    coins = choisis;
    mettreEnPause(false);
  }
  function mettreEnPause(oui) {
    enPause = oui;
    clearInterval(minuterie); minuterie = null;
    if (!oui && coins) {
      const ms = Math.max(5, reglage('intervalle') || 15) * 1000;
      minuterie = setInterval(photo, ms);
      photo();
    }
    afficher();
  }

  async function photo() {
    if (occupe || enPause || !coins || !video.videoWidth) return;
    occupe = true;
    const t0 = performance.now();
    try {
      const img = redresser(capturer().img, coins);
      const usure = mesurerPneus(img), essence = mesurerEssence(img);
      const r = relaisEnCours(s);
      const avecGomme = s.tour === null || r.premierTour >= s.tour - 1 || (pireUsure(usure) ?? 0) >= 90;
      const lu = await lireHaut(img, avecGomme);
      const p = params();
      const ancien = s.tour;
      const change = accepterTour(s, lu.liste.tourEnCours);
      let arret = false;
      if (change) arret = passerTour(s, ancien, plan?.arrets[0] || null, p.conso);
      noterTemps(s, lu.liste.tours, lireTemps);
      const v = verifierArret(s, lu.gomme, essence, usure, p.conso);
      noterJauges(s, essence, usure);
      derniere = { quand: Date.now(), ok: lu.liste.tourEnCours !== null, tourLu: lu.liste.tourEnCours, ms: performance.now() - t0,
        essence, usure: pireUsure(usure) };
      if (v === 'pneus') toast('Pneus changés : nouveau relais');
      else if (v === 'essence') toast('Essence ajoutée : nouveau relais');
      if (change || v || arret) { sauverReleves(); recalculer(); }
    } catch (e) {
      derniere = { quand: Date.now(), ok: false, erreur: e.message || 'lecture impossible', ms: performance.now() - t0 };
    } finally { occupe = false; afficher(); }
  }

  function sauverReleves() {
    for (const r of releves(s, nouvelId, note)) {
      const i = c.relais.findIndex(x => x.id === r.id);
      if (i >= 0) c.relais[i] = r; else c.relais.push(r);
    }
    enregistrer();
  }

  // ---- Calcul : stratégie suivie (mêmes relais) et meilleure possible ----
  function recalculer() {
    if (s.tour === null) return;
    const p = params();
    const direct = { sit: situation(s, p), suite: s.suite };
    const no = ++noCalcul;
    calculEnCours = true; afficher();
    const fini = r => {
      if (no !== noCalcul || !racine.isConnected) return;
      calculEnCours = false;
      appliquer(r);
      afficher();
    };
    if (!travailleur) {
      setTimeout(() => fini({ suivie: direct.suite ? chercherDepuis(p, direct.sit, direct.suite) : null, libre: chercherDepuis(p, direct.sit) }), 0);
      return;
    }
    travailleur.onmessage = e => fini(e.data.r);
    travailleur.postMessage({ no, p, direct });
  }
  function appliquer(r) {
    message = null; erreurCalcul = null;
    const L = r.libre;
    if (L.fini || L.dernier) { plan = null; libre = null; message = L.fini ? 'Course finie.' : 'Dernier tour : plus d’arrêt.'; return; }
    libre = L.strategies[0] || null;
    const suivie = r.suivie?.strategies[0] || null;
    if (suivie) plan = suivie;
    else if (libre) {
      if (s.suite) message = 'Ta stratégie n’est plus possible : l’app passe à la meilleure.';
      plan = libre; s.suite = suiteDe(libre); s.gain = 0;
    } else { plan = null; erreurCalcul = L.erreur || 'Aucune stratégie possible.'; return; }
    if (plan !== libre && !enPuits()) {
      const gain = aProposer(plan, libre, reglage('seuil') ?? 5, s.gain);
      if (gain !== null) proposer(libre, gain);
    }
  }
  const enPuits = () => !!(plan && plan.arrets[0] && s.tour !== null && plan.arrets[0].tour === s.tour);

  function proposer(st, gain) {
    proposition = { st, gain, fin: Date.now() + DUREE_PROPOSITION * 1000 };
  }
  const fermerProposition = changer => {
    if (!proposition) return;
    if (changer) { plan = proposition.st; s.suite = suiteDe(plan); s.gain = 0; toast('Stratégie changée'); }
    else s.gain = proposition.gain;
    proposition = null; afficher();
  };
  // Chaque seconde : fin de la proposition après 1 min, barre du temps qui reste, âge de la dernière photo.
  chrono = setInterval(() => {
    if (proposition && Date.now() >= proposition.fin) fermerProposition(false); else if (proposition) majBarre();
    majStatut();
  }, 1000);
  let barre = null, resteTxt = null;
  const majBarre = () => {
    if (!barre || !proposition) return;
    const reste = Math.max(0, (proposition.fin - Date.now()) / 1000);
    barre.style.width = `${(reste / DUREE_PROPOSITION) * 100}%`;
    resteTxt.textContent = `${Math.ceil(reste)} s`;
  };

  // ---- Correction à la main ----
  function corriger() {
    const { corps, fermer } = fenetre('Corriger');
    const r = relaisEnCours(s);
    let g = r.gomme, neufs = false;
    const p = params();
    let tour = String(s.tour ?? 1);
    let ess = s.tour !== null ? String(Math.round(essenceFin(s, s.tour - 1, p.conso))) : '';
    const zone = h('div', {});
    const dessiner = () => zone.replaceChildren(
      h('h3', { class: 'titre-section' }, 'Tour en cours'),
      compteur({ valeur: tour, ecrire: v => { tour = v; }, lire: lireNombre, min: 1, etiquette: 'Tour en cours' }),
      h('h3', { class: 'titre-section' }, 'Pneus en place'),
      h('div', { class: 'choix-gommes' }, GOMMES.map(x => h('button', { type: 'button', class: 'choix-gomme' + (x.code === g ? ' actif' : ''), title: x.nom,
        onclick: () => { g = x.code; dessiner(); } }, pastille(x.code, '', false, x.nom)))),
      h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: neufs, onchange: e => { neufs = e.target.checked; } }),
        ' Pneus neufs posés à la fin du tour précédent'),
      h('h3', { class: 'titre-section' }, 'Essence maintenant'),
      compteur({ valeur: ess, ecrire: v => { ess = v; }, lire: lireNombre, pas: 1, min: 0, unite: '%', etiquette: 'Essence' }),
      h('div', { class: 'boutons' },
        h('button', { class: 'principal', onclick: () => {
          const t = Math.round(lireNombre(tour) ?? 0);
          if (t >= 1 && t !== s.tour) {
            const ancien = s.tour; s.tour = t; s.attente = null;
            if (ancien !== null && t > ancien) passerTour(s, ancien, plan?.arrets[0] || null, p.conso);
          }
          if (s.tour === null) { toast('Indique le tour en cours'); return; }
          if (g !== relaisEnCours(s).gomme || neufs) corrigerPneus(s, g, neufs, p.conso);
          const e = lireNombre(ess); if (e !== null) corrigerEssence(s, Math.min(100, Math.max(0, e)));
          fermer(); sauverReleves(); recalculer(); afficher();
        } }, 'Valider'),
        s.relais.length > 1 ? h('button', { onclick: () => { annulerArret(s); fermer(); sauverReleves(); recalculer(); afficher(); toast('Dernier arrêt annulé'); } },
          "Le dernier arrêt n'a pas eu lieu") : null,
        h('button', { onclick: fermer }, 'Annuler')));
    dessiner();
    corps.append(zone);
  }

  // ---- Affichage ----
  const statut = h('div', { class: 'mc-statut' });
  function majStatut() {
    if (!racine.isConnected) return;
    const parts = [];
    if (enPause) parts.push(coins ? 'En pause' : 'Coins à placer');
    else if (occupe) parts.push('Lecture…');
    if (derniere) {
      const il = Math.round((Date.now() - derniere.quand) / 1000);
      parts.push(derniere.ok ? `Photo lue il y a ${il} s (${fr(derniere.ms / 1000, 1)} s)` : `Photo illisible il y a ${il} s${derniere.erreur ? ` : ${derniere.erreur}` : ''}`);
    } else if (!enPause) parts.push('Première photo…');
    if (calculEnCours) parts.push('calcul…');
    statut.textContent = parts.join(' · ');
    statut.classList.toggle('mauvais', !!derniere && !derniere.ok);
  }

  function afficher() {
    if (!racine.isConnected) return;
    racine.classList.toggle('sans-coins', !coins);
    racine.classList.toggle('choix-coins', !coins && !!contenu.querySelector('.mc-coins'));
    if (!coins) {
      if (!contenu.querySelector('.mc-coins')) {
        contenu.replaceChildren(h('div', { class: 'mc-centre' },
          h('p', {}, 'Pose le téléphone face à la télé, l’image du jeu en entier dans la caméra.'),
          h('button', { class: 'principal grand', onclick: placerCoins }, 'Placer les 4 coins')));
        pied.replaceChildren(h('button', { onclick: () => { if (confirm('Quitter le mode course ?')) quitter(); } }, 'Quitter'));
      }
      return;
    }
    const p = params();
    const r = relaisEnCours(s);
    racine.classList.toggle('puits', enPuits());
    racine.classList.toggle('jaune', !!proposition && !enPuits());
    if (enPuits()) {
      if (puitsVu !== s.tour) { puitsVu = s.tour; navigator.vibrate?.([400, 150, 400, 150, 400]); }
      if (proposition) { s.gain = proposition.gain; proposition = null; }
      const a = plan.arrets[0];
      contenu.replaceChildren(h('div', { class: 'mc-puits' },
        h('div', { class: 'mc-puits-mot' }, 'PUITS'),
        h('div', { class: 'mc-puits-quoi' }, quoiFaire(a)),
        h('div', { class: 'mc-puits-tour' }, `Fin du tour ${a.tour}`, plageTxt(plan))));
      pied.replaceChildren(statut);
      majStatut();
      return;
    }
    if (proposition) {
      const st = proposition.st;
      barre = h('span', { class: 'mc-barre-reste' }); resteTxt = h('span', {});
      contenu.replaceChildren(h('div', { class: 'mc-proposition' },
        h('div', { class: 'mc-prop-titre' }, `PLUS RAPIDE : −${fr(proposition.gain, 1)} s`),
        h('div', { class: 'mc-prop-strat' }, pastilles(st), h('span', {}, ordreStrategie(st))),
        h('div', { class: 'mc-prop-arrets' }, texteArrets(st)),
        h('div', { class: 'mc-prop-boutons' },
          h('button', { class: 'mc-changer', onclick: () => fermerProposition(true) }, 'CHANGER'),
          h('button', { class: 'mc-garder', onclick: () => fermerProposition(false) }, 'Garder')),
        h('div', { class: 'mc-barre' }, barre), h('div', { class: 'mc-reste' }, resteTxt)));
      majBarre();
      pied.replaceChildren(statut);
      majStatut();
      return;
    }
    const total = p.mode === 'duree' ? (plan ? plan.relais.at(-1).fin : null) : Math.round(p.tours);
    const dernier = s.tour !== null ? s.temps[s.tour - 1] : undefined;
    const avant = s.tour !== null ? s.temps[s.tour - 2] : undefined;
    const a = plan?.arrets[0] || null;
    const age = s.tour !== null ? r.ageDebut + (s.tour - r.premierTour) : 0;
    const ess = s.tour !== null ? essenceFin(s, s.tour - 1, p.conso) : null;
    const usure = s.tour !== null ? pireUsure(s.jauges[s.tour - 1]?.usure) : null;
    contenu.replaceChildren(h('div', { class: 'mc-infos' },
      h('div', { class: 'mc-col' },
        h('div', { class: 'mc-tour' }, h('span', { class: 'mc-etiquette' }, 'Tour'),
          h('span', { class: 'mc-grand' }, s.tour ?? '–', total ? h('small', {}, ` / ${total}`) : null)),
        h('div', { class: 'mc-temps' }, h('span', { class: 'mc-etiquette' }, 'Dernier tour'),
          h('span', { class: 'mc-moyen' }, dernier !== undefined ? ecrireTemps(dernier) : '–:––.–––'),
          dernier !== undefined && avant !== undefined ? h('span', { class: dernier <= avant ? 'mc-ecart bon' : 'mc-ecart' }, `${dernier <= avant ? '−' : '+'}${fr(Math.abs(dernier - avant), 3)}`) : null),
        h('div', { class: 'mc-pneus' }, pastille(r.gomme, '', !r.neuf, nomGomme(r.gomme)),
          h('span', {}, `${pl(age, 'tour')} sur ces pneus`,
            usure !== null ? ` · pneu ${fr(usure, 0)} %` : '', ess !== null ? ` · essence ${fr(ess, 0)} %` : ''))),
      h('div', { class: 'mc-col' },
        h('div', { class: 'mc-arret' }, h('span', { class: 'mc-etiquette' }, 'Prochain arrêt'),
          a ? h('span', { class: 'mc-moyen' }, `fin du tour ${a.tour}`) : h('span', { class: 'mc-moyen' }, plan ? 'aucun : jusqu’à l’arrivée' : '–'),
          a ? h('span', { class: 'aide' }, plageTxt(plan)) : null,
          a && s.tour !== null ? h('span', { class: 'mc-dans' }, a.tour - s.tour === 0 ? 'ce tour-ci' : `dans ${pl(a.tour - s.tour, 'tour')}`) : null,
          a ? h('span', { class: 'mc-quoi' }, '→ ', quoiFaire(a)) : null),
        plan ? h('div', { class: 'mc-plan' }, pastilles(plan), h('span', { class: 'aide' }, texteArrets(plan))) : null,
        message ? h('p', { class: 'avertissement erreur' }, message) : null,
        erreurCalcul ? h('p', { class: 'avertissement' }, erreurCalcul) : null,
        s.tour === null ? h('p', { class: 'aide' }, 'En attente du numéro du tour (liste des temps à droite de l’écran du jeu).') : null)));
    pied.replaceChildren(statut,
      h('div', { class: 'mc-boutons' },
        h('button', { onclick: () => mettreEnPause(!enPause) }, enPause ? 'Reprendre' : 'Pause'),
        h('button', { onclick: placerCoins }, 'Coins'),
        h('button', { onclick: corriger }, 'Corriger'),
        h('button', { 'aria-label': 'Quitter le mode course', onclick: () => { if (confirm('Quitter le mode course ?')) quitter(); } }, icone('fermer'))));
    majStatut();
  }

  afficher();
}
