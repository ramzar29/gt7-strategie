// Mode course (temps réel) : données de la PS5 (télémétrie GT7 sur le Wi-Fi, module Android Gt7Telemetrie) :
// tour en cours, temps au tour, essence, températures des pneus. Stratégie recalculée à chaque tour.
// Écran rouge PUITS pendant le tour où il faut rentrer ; écran jaune « CHANGER » quand une autre stratégie est plus
// rapide d'au moins le seuil (Réglages). Usure des pneus : caméra facultative sur les barres, ou bouton « Usure ».
import { GOMMES, nomGomme, ecrireTemps, lireNombre, chercherDepuis, ordreStrategie, tampon } from './calc.js';
import { fenetre } from './lecture-ecran.js';
import { nouveauSuivi, accepterTour, noterJauges, passerTour, verifierArret, situation, aProposer, suiteDe,
  releves, relaisEnCours, pireUsure, essenceFin, corrigerPneus, annulerArret, corrigerEssence, pleinFait, arretAuPassage } from './direct.js';
import { recevoir, nouveauFlux, pourcentEssence, adoucir, couleurTemp, couleurUsure, simulateur, nouvelleLiaison, recevoirUsure, etatLiaison, ETATS_CAMERA } from './ps5.js';
import { ouvrirCameraBarres } from './camera-barres.js';
import { ouvrirVueCamera } from './vue-camera.js';
import { gommesDeCourse, estimable, TOURS_MIN } from './gommes-course.js';
import { h, toast, fr, icone, libelle, pastille, compteur } from './ui.js';

import { REGLAGES_MODE } from './stockage.js';
export { REGLAGES_MODE };

export const plugin = () => window.Capacitor?.Plugins?.Gt7Telemetrie || null;
const ESSAI = new URLSearchParams(location.search).has('essai');   // fausse PS5 dans le navigateur
const DUREE_PROPOSITION = 60; // s
const RAPPEL_CAMERA = 3000;   // ms : la Caméra renvoie sa dernière mesure (le Pilote sait qu'elle est là)
const REFUS_RESEAU = 'Réseau local refusé : Paramètres › Applications › GT7 Stratégie › Autorisations › Appareils à proximité › Autoriser';
// Android 17 : permission « Réseau local » (PS5 et téléphone Caméra). Rend false seulement si elle est refusée.
async function autoriserReseau() {
  const P = plugin();
  if (!P) return true;
  try { const r = await P.autoriserReseau(); return r?.ok !== false; } catch { return true; }   // ancienne app / pas besoin
}

// Liaison avec un 2e téléphone « Caméra » : module Android (Wi-Fi), ou entre deux onglets du navigateur pour l'essai.
function liaison() {
  const P = plugin();
  if (P) return {
    envoyer: (msg, ip) => P.envoyerUsure({ ...msg, ip: String(ip || '').trim() }).catch(() => {}),
    ecouter: async cb => {
      const e = await P.addListener('usure', cb);
      await P.ecouterCamera().catch(() => {});
      return () => { e?.remove?.(); P.arreterCamera().catch(() => {}); };
    },
    // Vue de la caméra (0.17.0) : la Caméra répond aux questions du Pilote (TCP, sur le Wi-Fi seulement).
    servir: async cb => {
      const e = await P.addListener('demande', async ({ id, texte }) => P.repondreDemande({ id, texte: JSON.stringify(await reponseA(cb, texte)) }).catch(() => {}));
      await P.servirCamera().catch(() => {});
      return () => { e?.remove?.(); P.arreterServir().catch(() => {}); };
    },
    demander: async (ip, d) => JSON.parse((await P.demanderCamera({ ip: String(ip || ''), texte: JSON.stringify(d) })).texte),
  };
  if (typeof BroadcastChannel === 'undefined') return null;
  return {
    envoyer: msg => { const ch = new BroadcastChannel('gt7-usure'); ch.postMessage({ ...msg, de: 'autre onglet' }); ch.close(); },
    ecouter: async cb => { const ch = new BroadcastChannel('gt7-usure'); ch.onmessage = e => cb(e.data); return () => ch.close(); },
    servir: async cb => {
      const ch = new BroadcastChannel('gt7-vue');
      ch.onmessage = async e => { if (e.data.texte) ch.postMessage({ id: e.data.id, r: await reponseA(cb, e.data.texte) }); };
      return () => ch.close();
    },
    demander: (_ip, d) => new Promise((ok, non) => {
      const ch = new BroadcastChannel('gt7-vue'), id = Math.random().toString(36).slice(2);
      const fin = setTimeout(() => { ch.close(); non(new Error('pas de réponse')); }, 9000);
      ch.onmessage = e => { if (e.data.id === id && e.data.r) { clearTimeout(fin); ch.close(); ok(e.data.r); } };
      ch.postMessage({ id, texte: JSON.stringify(d) });
    }),
  };
}
async function reponseA(cb, texte) { try { return await cb(JSON.parse(texte)); } catch (e) { return { erreur: e.message }; } }

// Écran gardé allumé tant que `racine` est affichée ; rend la fonction qui le libère.
function garderEcranAllume(racine) {
  const P = plugin();
  let verrou = null;
  const garder = async () => {
    if (P) { P.garderEcran({ oui: true }).catch(() => {}); return; }
    try { verrou = await navigator.wakeLock?.request('screen'); } catch { verrou = null; }
  };
  const auRetour = () => { if (document.visibilityState === 'visible' && racine.isConnected) garder(); };
  document.addEventListener('visibilitychange', auRetour);
  garder();
  return () => {
    if (P) P.garderEcran({ oui: false }).catch(() => {});
    verrou?.release?.().catch(() => {});
    document.removeEventListener('visibilitychange', auRetour);
  };
}

const pl = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const texteArrets = st => st.arrets.length ? `${pl(st.arrets.length, 'arrêt')} : fin du tour ${st.arrets.map(a => a.tour).join(', ')}` : 'Sans arrêt';
const pastilles = st => h('span', { class: 'pastilles' }, st.relais.map(x => pastille(x.gomme, 'petite', !x.neuf)));
// Arrêt possible sur plusieurs tours pour le même temps total : « (ou jusqu'au tour 13, même temps) ».
const plageTxt = st => { const p = st?.plages?.[0]; return p && p[1] > p[0] ? ` (ou jusqu'au tour ${p[1]}, même temps)` : ''; };
// Rythme économie : relais en cours roulé plus doucement → temps visé ; tampon de la stratégie (combien ces tours peuvent
// coûter avant qu'une stratégie avec plus d'arrêts redevienne aussi rapide).
function ligneDoux(plan, autres, tour) {
  if (!plan) return null;
  const r = plan.relais.find(x => tour !== null && x.debut <= tour && x.fin >= tour) || plan.relais[0];
  const t = tampon(plan, [plan, ...autres]);
  const parts = [];
  if (r?.rythme > 0) parts.push(`Économie : vise ${ecrireTemps(r.g.tempsNeuf + r.g.perte * (r.ageDebut + Math.max(0, (tour ?? r.debut) - r.debut)), 1)} (${fr(r.rythme, 1)} s/tour plus lent)`);
  else if (plan.relais.some(x => x.rythme > 0)) parts.push('Économie prévue plus tard');
  if (t && t.max > 0) parts.push(`tampon ${fr(t.max, 1)} s/tour avant ${t.arrets} arrêt${t.arrets > 1 ? 's' : ''}`);
  return parts.length ? h('div', { class: 'mc-doux' }, parts.join(' · ')) : null;
}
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
  // Gommes de la course : cochées la dernière fois, sinon celles qui ont des données. Toujours cochées : la gomme de
  // départ et celles de la stratégie choisie.
  const connues = Object.entries(opts.params().gommes).filter(([, g]) => g.tempsNeuf > 0 && g.usure > 0).map(([k]) => k);
  const cochees = new Set(opts.c.gommesCourse || connues);
  const forcees = () => new Set([gomme, ...(choix >= 0 ? strategies[choix].relais.map(x => x.gomme) : [])].filter(Boolean));
  const prevues = () => GOMMES.map(g => g.code).filter(g => cochees.has(g) || forcees().has(g));
  const basculer = g => {
    if (forcees().has(g)) { toast(g === gomme ? `${g} est la gomme de départ` : `${g} est dans la stratégie choisie`); return; }
    if (cochees.has(g)) cochees.delete(g); else cochees.add(g);
    dessiner();
  };
  const noteGommes = () => {
    const l = prevues(), sans = l.filter(g => !connues.includes(g)), pluie = sans.filter(g => !estimable(g)), min = opts.params().gommesMin;
    const parts = [];
    if (sans.length && !connues.some(estimable)) parts.push(`Aucune donnée : l’app apprend avec la gomme de départ (${TOURS_MIN} tours mesurés, usure par la caméra ou le bouton Usure), puis propose l’arrêt.`);
    else if (sans.length > pluie.length) parts.push(`Sans relevés, donc estimée${sans.length - pluie.length > 1 ? 's' : ''} au début : ${sans.filter(estimable).join(', ')}.`);
    if (pluie.length) parts.push(`${pluie.join(', ')} : pas de relevés, ne peut pas être estimée.`);
    return [parts.length ? h('p', { class: 'aide' }, parts.join(' ')) : null,
      l.length < min ? h('p', { class: 'avertissement' }, `Cette course oblige ${min} gommes différentes : coches-en au moins ${min}.`) : null];
  };
  const zone = h('div', {});
  const M = (opts.D.modeCourse ||= {});
  const role = () => (M.role === 'camera' ? 'camera' : 'pilote');
  const choixRole = h('div', { class: 'segments', style: 'grid-template-columns:repeat(2,1fr)', role: 'group', 'aria-label': 'Ce téléphone' }, [['pilote', 'Pilote'], ['camera', 'Caméra']].map(([v, t]) =>
    h('button', { type: 'button', class: 'segment' + (role() === v ? ' actif' : ''), 'aria-pressed': String(role() === v),
      onclick: () => { M.role = v; opts.enregistrer?.(); [...choixRole.children].forEach((b, i) => { const a = (i === 0) === (v === 'pilote'); b.classList.toggle('actif', a); b.setAttribute('aria-pressed', String(a)); }); dessiner(); } }, t)));
  const dessinerCamera = () => zone.replaceChildren(...[
    h('p', {}, 'Ce téléphone se pose près de la télé et filme les 4 barres d’usure. Il envoie l’usure au téléphone Pilote par le Wi-Fi.'),
    h('p', { class: 'aide' }, 'Les deux téléphones doivent être sur le même Wi-Fi. Démarre aussi le mode course sur le Pilote. Branche ce téléphone : la caméra use la batterie.'),
    M.ipPilote ? h('p', { class: 'aide' }, `Envoi aussi à l’adresse du Pilote : ${M.ipPilote}.`) : null,
    h('div', { class: 'boutons' },
      h('button', { class: 'principal', onclick: () => { fermer(); demarrerCamera(opts); } }, 'Démarrer la caméra'),
      h('button', { onclick: fermer }, 'Annuler'))].filter(Boolean));
  const dessiner = () => {
    if (role() === 'camera') { dessinerCamera(); return; }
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
      h('h3', { class: 'titre-section' }, 'Gommes de la course'),
      h('p', { class: 'aide' }, 'Celles que tu penses utiliser. L’app propose seulement celles-là.'),
      h('div', { class: 'choix-gommes', role: 'group', 'aria-label': 'Gommes de la course' }, GOMMES.map(g => { const oui = prevues().includes(g.code);
        return h('button', { type: 'button', class: 'choix-gomme coche' + (oui ? ' actif' : ''), 'aria-pressed': String(oui), title: g.nom,
          onclick: () => basculer(g.code) }, pastille(g.code, '', false, g.nom)); })),
      ...noteGommes(),
      h('h3', { class: 'titre-section' }, 'Essence au départ'),
      compteur({ valeur: essence, ecrire: v => { essence = v; }, lire: lireNombre, pas: 5, min: 0, unite: '%', etiquette: 'Essence au départ' }),
      h('p', { class: 'aide' }, opts.D.modeCourse?.ip ? `PS5 : ${opts.D.modeCourse.ip}. Le téléphone et la PS5 doivent être sur le même Wi-Fi.` : ESSAI ? 'Essai : fausse PS5.' : null),
      !opts.D.modeCourse?.ip && !ESSAI ? h('p', { class: 'avertissement' }, 'Indique l’adresse IP de la PS5 dans Réglages › Mode course.') : null,
      h('div', { class: 'boutons' },
        h('button', { class: 'principal', onclick: () => {
          if (!gomme) { toast('Choisis la gomme de départ'); return; }
          if (!opts.D.modeCourse?.ip && !ESSAI) { toast('Adresse IP de la PS5 manquante (Réglages)'); return; }
          const e = Math.min(100, Math.max(0, lireNombre(essence) ?? 100));
          opts.c.gommesCourse = prevues(); opts.enregistrer?.();
          fermer();
          demarrer({ ...opts, gomme, essence: e, suite: choix >= 0 ? suiteDe(strategies[choix]) : null });
        } }, 'Démarrer'),
        h('button', { onclick: fermer }, 'Annuler'))].filter(Boolean));
  };
  dessiner();
  corps.append(h('h3', { class: 'titre-section' }, 'Ce téléphone'), choixRole, zone);
}

// ---------- Téléphone « Caméra » : filme les barres et envoie l'usure au Pilote ----------
async function demarrerCamera(opts) {
  const { D } = opts;
  const M = D.modeCourse || {};
  const lien = liaison();
  const serie = Date.now().toString(36);
  let k = 0, derniere = null, envoyeA = null, etatCam = null, detail = '', duree = null, probleme = null, rappel = null, montre = null, camera = null, arreterServir = null;

  const racine = h('div', { class: 'mc mc-seule avec-camera', role: 'dialog', 'aria-label': 'Caméra du mode course' });
  const zoneCamera = h('div', { class: 'mc-camera' });
  const contenu = h('div', { class: 'mc-contenu' });
  const statut = h('div', { class: 'mc-statut' });
  const zoneZoom = h('span', { class: 'mc-zoom' });
  const pied = h('div', { class: 'mc-pied' }, statut,
    h('div', { class: 'mc-boutons' },
      zoneZoom,
      h('button', { onclick: () => camera?.chercher() }, 'Chercher'),
      h('button', { 'aria-label': 'Arrêter la caméra', onclick: () => { if (confirm('Arrêter la caméra ?')) quitter(); } }, icone('fermer'))));
  racine.append(zoneCamera, contenu, pied);
  document.body.append(racine); document.body.classList.add('sans-defilement');
  racine.requestFullscreen?.().catch(() => {});
  const liberer = garderEcranAllume(racine);

  const quitter = () => {
    clearInterval(rappel); clearInterval(montre);
    arreterServir?.();
    camera?.arreter();
    liberer();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    racine.remove();
    if (!document.querySelector('.fenetre-fond')) document.body.classList.remove('sans-defilement');
    opts.fini?.();
  };
  const envoyer = () => { if (etatCam && lien) { lien.envoyer({ n: `${serie}-${k}`, e: etatCam, ...(derniere ? { u: derniere } : {}) }, M.ipPilote); envoyeA = Date.now(); } };
  const cases = [0, 1, 2, 3].map(() => h('span', { class: 'mc-temp-case' }));
  const afficher = () => {
    if (!racine.isConnected) return;
    cases.forEach((el, i) => { const v = derniere?.[i]; el.textContent = Number.isFinite(v) ? `${fr(v, 0)} %` : '–'; });
    contenu.replaceChildren(h('div', { class: 'mc-infos' }, h('div', { class: 'mc-col' },
      h('span', { class: 'mc-etiquette' }, 'Usure envoyée au Pilote'),
      h('div', { class: 'mc-temp mc-usure', 'aria-label': 'Usure des 4 pneus' }, ...cases),
      h('p', { class: 'aide' }, ['trouvees', 'manuel'].includes(etatCam)
        ? 'Barres trouvées (en vert). Tu peux aller rouler : si ce téléphone bouge, l’app les recherche seule.'
        : 'Pointe la caméra sur les 4 barres des pneus et zoome : le bloc doit prendre au moins le quart de l’image. L’app les trouve seule, dès que la course est affichée.'))));
    const parts = [];
    if (!lien) parts.push('Envoi impossible sur cet appareil');
    else if (envoyeA) parts.push(`Envoyé au Pilote ✓ (il y a ${Math.round((Date.now() - envoyeA) / 1000)} s)`);
    if (probleme) parts.push(probleme);
    if (etatCam) parts.push(`Caméra : ${ETATS_CAMERA[etatCam]}${detail ? `, ${detail}` : ''}`);
    if (duree) parts.push(`calcul ${fr(duree / 1000, 1)} s`);
    statut.textContent = parts.join(' · ') || 'Caméra prête';
    statut.classList.toggle('mauvais', !lien || !!probleme || etatCam === 'perdues');
  };
  afficher();
  if (!(await autoriserReseau())) { probleme = REFUS_RESEAU; afficher(); toast('Sans « Réseau local », l’usure ne peut pas partir'); }
  camera = await ouvrirCameraBarres(zoneCamera, {
    intervalle: lireNombre(M.intervalle) ?? lireNombre(REGLAGES_MODE.intervalle),
    mesure: u => { derniere = u.map(v => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null)); k++; envoyer(); afficher(); },
    etat: o => {
      const change = o.etat !== etatCam;
      etatCam = o.etat; detail = o.texte || ''; if (o.ms) duree = o.ms;
      if (change) envoyer();
      afficher();
    },
  });
  if (!camera) { quitter(); return; }
  if (camera.zoomer) zoneZoom.replaceChildren(
    h('button', { 'aria-label': 'Zoom moins', onclick: () => camera.zoomer(-1) }, 'Zoom −'),
    h('button', { 'aria-label': 'Zoom plus', onclick: () => camera.zoomer(1) }, 'Zoom +'));
  arreterServir = await lien?.servir?.(d => camera.repondre(d));
  rappel = setInterval(envoyer, RAPPEL_CAMERA);
  montre = setInterval(afficher, 1000);
}

// ---------- Écran plein écran ----------
async function demarrer(opts) {
  const { c, D, params, enregistrer, nouvelId } = opts;
  const reglage = k => lireNombre(D.modeCourse?.[k]) ?? lireNombre(REGLAGES_MODE[k]);
  const choixReglage = k => D.modeCourse?.[k] ?? REGLAGES_MODE[k];
  const s = nouveauSuivi({ gomme: opts.gomme, essence: opts.essence, suite: opts.suite });
  const note = `Mode course ${new Date().toLocaleDateString('fr-CA')}`;
  let plan = null, libre = null, autres = [], message = null, erreurCalcul = null, proposition = null, puitsVu = null, calculEnCours = false;
  // Gommes de la course : seules les cochées servent au calcul ; celles sans données au départ sont estimées, puis apprises.
  const auDepart = params(), prevues = c.gommesCourse || Object.keys(auDepart.gommes);
  const apprises = GOMMES.map(g => g.code).filter(g => !(auDepart.gommes[g]?.usure > 0));
  const deCourse = p => gommesDeCourse(p, prevues, relaisEnCours(s).gomme, apprises);
  let estimees = [], apprend = false;   // apprend : gomme en place encore inconnue
  let chrono = null, camera = null, fermerVue = null, etatCamera = '', usureCam = null, usureQuand = 0, arretEnAttente = false;
  const L = nouvelleLiaison();
  let arreterLiaison = null, muetteDite = false;
  let connecte = false, erreurPs5 = null, dernierRecu = null, debutTour = Date.now(), dernierTempsTour = null, arreterSimu = null;
  const flux = nouveauFlux();
  const T = [null, null, null, null], couleurs = [null, null, null, null];
  let tPrec = null;
  const travailleur = (() => { try { return new Worker('js/travail.js', { type: 'module' }); } catch { return null; } })();
  let noCalcul = 0;
  const P = plugin();
  const ecouteurs = [];

  const racine = h('div', { class: 'mc', role: 'dialog', 'aria-label': 'Mode course' });
  const contenu = h('div', { class: 'mc-contenu' });
  const pied = h('div', { class: 'mc-pied' });
  const zoneCamera = h('div', { class: 'mc-camera' });
  racine.append(zoneCamera, contenu, pied);
  document.body.append(racine); document.body.classList.add('sans-defilement');
  racine.requestFullscreen?.().catch(() => {});   // sans attendre : la promesse peut rester en suspens

  const liberer = garderEcranAllume(racine);

  const parler = texte => {
    if (choixReglage('voix') !== 'oui') return;
    if (P) P.parler({ texte }).catch(() => {});
    else try { speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(texte), { lang: 'fr-CA' })); } catch { /* pas de voix */ }
  };

  const quitter = () => {
    clearInterval(chrono);
    arreterSimu?.();
    fermerVue?.();
    if (P) { P.arreter().catch(() => {}); ecouteurs.forEach(e => e?.remove?.()); }
    arreterLiaison?.();
    camera?.arreter();
    liberer();
    travailleur?.terminate();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    racine.remove();
    if (!document.querySelector('.fenetre-fond')) document.body.classList.remove('sans-defilement');
    opts.fini?.();
  };

  // ---- Données de la PS5 ----
  function recu(d) {
    const maintenant = Date.now();
    dernierRecu = maintenant; erreurPs5 = null;
    if (!connecte) { connecte = true; afficher(); }
    const dt = tPrec === null ? 0 : (maintenant - tPrec) / 1000; tPrec = maintenant;
    (d.temps || []).forEach((v, i) => { T[i] = adoucir(T[i], v, dt, Math.min(10, Math.max(0, reglage('adoucir') ?? 3))); });
    const e = pourcentEssence(d);
    const p = params();
    if (s.tour === null && e !== null) { s.jauges[0].essence = e; s.relais[0].essenceDebut = e; }
    const r = recevoir(flux, d, maintenant);
    let changeAlgo = false;
    if (d.tour >= 1) {
      const ancien = s.tour;
      if (accepterTour(s, d.tour)) {
        // Usure lue pendant le tour qui finit ; plus vieille (barres perdues) : pas notée, elle ferait croire à des pneus qui ne s'usent pas.
        const usure = usureQuand >= debutTour ? usureCam : null;
        if (arretEnAttente) { noterJauges(s, e, usure); arretAuPassage(s, p.conso); arretEnAttente = false; }
        else { passerTour(s, ancien, plan?.arrets[0] || null, p.conso); noterJauges(s, e, usure); }
        if (ancien !== null && debutTour) dernierTempsTour = maintenant - debutTour;
        debutTour = maintenant;
        changeAlgo = true;
      }
    }
    if (r.temps && s.temps[r.temps.tour] === undefined && s.tour !== null && r.temps.tour < s.tour) { s.temps[r.temps.tour] = r.temps.s; changeAlgo = true; }
    if (r.plein !== null && s.tour !== null) {
      const tiers = (dernierTempsTour || 120000) / 3;
      const v = pleinFait(s, r.plein, p.conso, plan?.arrets[0]?.tour === s.tour, maintenant - debutTour < tiers);
      if (v === 'attendre') arretEnAttente = true;
      else if (v === 'essence') toast('Essence ajoutée : nouveau relais');
      if (v === 'essence' || v === 'corrige') changeAlgo = true;
    }
    if (changeAlgo) { sauverReleves(); recalculer(); afficher(); }
  }
  function etat(e) {
    connecte = !!e.connecte;
    if (e.erreur) erreurPs5 = e.erreur;
    afficher();
  }
  let reseauRefuse = false;
  if (P && !(await autoriserReseau())) { reseauRefuse = true; toast('Sans « Réseau local », rien n’arrive de la PS5 ni de la Caméra'); }
  if (P) {
    ecouteurs.push(await P.addListener('donnees', recu), await P.addListener('etat', etat));
    try { await P.demarrer({ ip: String(D.modeCourse?.ip || '').trim() }); } catch (e) { erreurPs5 = e.message; }
  } else if (ESSAI) arreterSimu = simulateur(recu, { duree: Number(new URLSearchParams(location.search).get('essai')) || 15, tours: Math.round(params().tours) || 30 });
  else erreurPs5 = 'Le mode course demande l’app Android.';
  // Usure envoyée par un 2e téléphone « Caméra » (même traitement que la caméra de ce téléphone).
  const lien = liaison();
  if (lien) arreterLiaison = await lien.ecouter(m => {
    const u = recevoirUsure(L, m, Date.now());
    muetteDite = false;
    if (u) usureLue(u); else majStatut();
  });

  // ---- Usure : caméra (facultative) ou à la main ----
  function usureLue(u) {
    usureCam = u; usureQuand = Date.now();
    if (s.tour === null) return;
    // Arrêt prévu à la fin de ce tour et pneus changés avant la ligne : le passage de la ligne le compte (sinon compté 2 fois).
    const v = plan?.arrets[0]?.tour === s.tour ? null : verifierArret(s, null, null, u, params().conso);
    noterJauges(s, null, u);
    if (v === 'pneus') { toast('Pneus changés : nouveau relais'); sauverReleves(); recalculer(); }
    else if (apprend) { sauverReleves(); recalculer(); }
    afficher();
  }
  async function allumerCamera() {
    if (camera) return;
    camera = await ouvrirCameraBarres(zoneCamera, { intervalle: reglage('intervalle'), mesure: usureLue, etat: o => { etatCamera = `Caméra de cet appareil : ${ETATS_CAMERA[o.etat]}`; majStatut(); } });
    afficher();
  }
  // Bouton « Caméra » : vue de la caméra du 2e téléphone s'il est là, sinon de celle de cet appareil (à allumer).
  function voirCamera() {
    if (etatLiaison(L, Date.now()) === 'connectee' && L.etat) { fermerVue = ouvrirVueCamera({ demander: d => lien.demander(L.de, d) }); return; }
    if (camera) {
      fermerVue = ouvrirVueCamera({ demander: d => (camera ? camera.repondre(d) : Promise.reject(new Error('caméra éteinte'))),
        eteindre: () => { camera?.arreter(); camera = null; etatCamera = ''; afficher(); } });
      return;
    }
    const { corps, fermer } = fenetre('Caméra');
    corps.append(h('p', {}, 'Aucun téléphone « Caméra » n’est connecté. Tu peux aussi pointer la caméra de cet appareil sur les barres des pneus.'),
      h('div', { class: 'boutons' },
        h('button', { class: 'principal', onclick: async () => { fermer(); await allumerCamera(); if (camera) voirCamera(); } }, 'Utiliser cette caméra'),
        h('button', { onclick: fermer }, 'Annuler')));
  }
  function usureMain() {
    const { corps, fermer } = fenetre('Usure du pire pneu');
    let v = String(pireUsure(usureCam) ?? pireUsure(s.jauges[(s.tour ?? 1) - 1]?.usure) ?? 100);
    corps.append(h('p', { class: 'aide' }, 'Ce qui reste au pneu le plus usé (barre blanche), en %.'),
      compteur({ valeur: v, ecrire: x => { v = x; }, lire: lireNombre, pas: 1, min: 0, unite: '%', etiquette: 'Usure' }),
      h('div', { class: 'boutons' },
        h('button', { class: 'principal', onclick: () => {
          const n = lireNombre(v); if (n === null || s.tour === null) { fermer(); return; }
          const u = [n, n, n, n].map(x => Math.min(100, Math.max(0, x)));
          s.jauges[s.tour - 1] = { essence: s.jauges[s.tour - 1]?.essence ?? null, usure: u };
          fermer(); sauverReleves(); recalculer(); afficher();
        } }, 'Valider'), h('button', { onclick: fermer }, 'Annuler')));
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
    const q = params(), g = deCourse(q), p = { ...q, gommes: g.gommes };
    estimees = g.estimees; apprend = !!g.manque;
    const no = ++noCalcul;
    if (g.manque) {   // gomme en place encore inconnue : on l'apprend avant de proposer quoi que ce soit
      calculEnCours = false; plan = null; libre = null; autres = []; erreurCalcul = null; proposition = null;
      message = `J’apprends la gomme ${g.manque.code} : ${pl(g.manque.tours, 'tour')} mesuré${g.manque.tours > 1 ? 's' : ''} sur ${TOURS_MIN} (le tour du départ ne compte pas)${g.manque.usure ? '' : ', usure pas encore lue (caméra ou bouton Usure)'}.`;
      return;
    }
    const direct = { sit: situation(s, p), suite: s.suite };
    calculEnCours = true;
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
    libre = L.strategies[0] || null; autres = L.strategies || [];
    const suivie = r.suivie?.strategies[0] || null;
    if (suivie) plan = suivie;
    else if (libre) {
      if (s.suite) message = 'Ta stratégie n’est plus possible : l’app passe à la meilleure.';
      plan = libre; s.suite = suiteDe(libre); s.gain = 0;
    } else { plan = null; erreurCalcul = L.erreur || 'Aucune stratégie possible.'; return; }
    if (plan !== libre && !enPuits()) {
      const gain = aProposer(plan, libre, reglage('seuil') ?? 5, s.gain);
      if (gain === null) return;
      const mode = choixReglage('proposition');
      if (mode === 'jamais') s.gain = gain;
      else if (mode === 'auto') { plan = libre; s.suite = suiteDe(plan); s.gain = 0; toast(`Stratégie changée : −${fr(gain, 1)} s`); parler(`Stratégie changée. ${Math.round(gain)} secondes de gagnées.`); }
      else { proposition = { st: libre, gain, fin: Date.now() + DUREE_PROPOSITION * 1000 }; parler(`Stratégie plus rapide de ${Math.round(gain)} secondes.`); }
    }
  }
  const enPuits = () => !!(plan && plan.arrets[0] && s.tour !== null && plan.arrets[0].tour === s.tour);

  const fermerProposition = changer => {
    if (!proposition) return;
    if (changer) { plan = proposition.st; s.suite = suiteDe(plan); s.gain = 0; toast('Stratégie changée'); }
    else s.gain = proposition.gain;
    proposition = null; afficher();
  };
  // Deux fois par seconde : températures, fin de la proposition après 1 min, état de la PS5.
  chrono = setInterval(() => {
    if (proposition && Date.now() >= proposition.fin) fermerProposition(false); else if (proposition) majBarre();
    if (connecte && dernierRecu && Date.now() - dernierRecu > 3000) { connecte = false; afficher(); }
    majTemp();
    majStatut();
  }, 500);
  let barre = null, resteTxt = null;
  const majBarre = () => {
    if (!barre || !proposition) return;
    const reste = Math.max(0, (proposition.fin - Date.now()) / 1000);
    barre.style.width = `${(reste / DUREE_PROPOSITION) * 100}%`;
    resteTxt.textContent = `${Math.ceil(reste)} s`;
  };

  // ---- Températures des pneus (4 cases placées comme les roues) ----
  const cases = [0, 1, 2, 3].map(() => h('span', { class: 'mc-temp-case' }));
  const blocTemp = h('div', { class: 'mc-temp', 'aria-label': 'Température des pneus' }, ...cases);
  function majTemp() {
    if (choixReglage('temp') === 'non') return;
    const froid = reglage('froid') ?? 60, chaud = reglage('chaud') ?? 95, ecart = Math.min(5, Math.max(0, reglage('ecart') ?? 2));
    cases.forEach((el, i) => {
      couleurs[i] = Number.isFinite(T[i]) ? couleurTemp(couleurs[i], T[i], froid, chaud, ecart) : null;
      el.textContent = Number.isFinite(T[i]) ? `${Math.round(T[i])}°` : '–';
      el.className = 'mc-temp-case' + (couleurs[i] ? ` ${couleurs[i]}` : '');
    });
  }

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
    if (reseauRefuse) parts.push(REFUS_RESEAU);
    if (connecte) parts.push(ESSAI && !P ? 'Fausse PS5 (essai)' : 'PS5 connectée');
    else parts.push(erreurPs5 ? `PS5 : ${erreurPs5}` : 'PS5 : en attente des données… (même Wi-Fi ? GT7 en course ?)');
    if (camera && etatCamera) parts.push(etatCamera);
    const el = etatLiaison(L, Date.now());
    if (el === 'connectee') parts.push(L.etat ? `Caméra : ${ETATS_CAMERA[L.etat]}` : 'Caméra connectée');
    else if (el === 'muette') {
      parts.push(`Caméra muette depuis ${Math.max(1, Math.round((Date.now() - L.vue) / 60000))} min`);
      if (!muetteDite) { muetteDite = true; toast('La caméra n’envoie plus rien : vérifie le téléphone Caméra, ou utilise « Usure ».'); }
    }
    if (calculEnCours) parts.push('calcul…');
    statut.textContent = parts.join(' · ');
    statut.classList.toggle('mauvais', !connecte || el === 'muette' || (el === 'connectee' && L.etat === 'perdues') || reseauRefuse);
  }

  function afficher() {
    if (!racine.isConnected) return;
    const p = params();
    const r = relaisEnCours(s);
    racine.classList.toggle('avec-camera', !!camera);
    racine.classList.toggle('puits', enPuits());
    racine.classList.toggle('jaune', !!proposition && !enPuits());
    if (enPuits()) {
      const a = plan.arrets[0];
      if (puitsVu !== s.tour) { puitsVu = s.tour; fermerVue?.(); navigator.vibrate?.([400, 150, 400, 150, 400]); parler(`Puits à la fin de ce tour. ${quoiFaire(a)}.`); }
      if (proposition) { s.gain = proposition.gain; proposition = null; }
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
    const a = plan?.arrets.find(x => s.tour === null || x.tour >= s.tour) || null;   // ligne passée, calcul pas fini : pas l'arrêt déjà fait
    const age = s.tour !== null ? r.ageDebut + (s.tour - r.premierTour) : 0;
    const ess = s.tour !== null ? essenceFin(s, s.tour - 1, p.conso) : null;
    const usure = pireUsure(usureCam) ?? (s.tour !== null ? pireUsure(s.jauges[s.tour - 1]?.usure) : null);
    // Usure des 4 pneus (Caméra, caméra de ce téléphone ou bouton Usure), placée comme les roues, comme la température.
    const u4 = (usureCam && usureCam.some(Number.isFinite)) ? usureCam : (s.tour !== null ? s.jauges[s.tour - 1]?.usure : null);
    const blocUsure = h('div', { class: 'mc-temp', 'aria-label': 'Usure des pneus' }, ...[0, 1, 2, 3].map(i => {
      const v = u4?.[i];
      const c = couleurUsure(v, p.seuilPneu);
      return h('span', { class: 'mc-temp-case' + (c ? ` ${c}` : ' vide') }, Number.isFinite(v) ? `${fr(v, 0)} %` : '–');
    }));
    const avecTemp = choixReglage('temp') !== 'non';
    const blocRoues = h('div', { class: 'mc-roues' },
      avecTemp ? h('div', {}, h('span', { class: 'mc-etiquette' }, 'Température'), blocTemp) : null,
      h('div', {}, h('span', { class: 'mc-etiquette' }, 'Usure'), blocUsure));
    contenu.replaceChildren(h('div', { class: 'mc-infos' },
      h('div', { class: 'mc-col' },
        h('div', { class: 'mc-tour' }, h('span', { class: 'mc-etiquette' }, 'Tour'),
          h('span', { class: 'mc-grand' }, s.tour ?? '–', total ? h('small', {}, ` / ${total}`) : null)),
        h('div', { class: 'mc-temps' }, h('span', { class: 'mc-etiquette' }, 'Dernier tour'),
          h('span', { class: 'mc-moyen' }, dernier !== undefined ? ecrireTemps(dernier) : '–:––.–––'),
          dernier !== undefined && avant !== undefined ? h('span', { class: dernier <= avant ? 'mc-ecart bon' : 'mc-ecart' }, `${dernier <= avant ? '−' : '+'}${fr(Math.abs(dernier - avant), 3)}`) : null),
        h('div', { class: 'mc-pneus' }, pastille(r.gomme, '', !r.neuf, nomGomme(r.gomme)),
          h('span', {}, `${pl(age, 'tour')} sur ces pneus`,
            usure !== null ? ` · pneu ${fr(usure, 0)} %` : '', ess !== null ? ` · essence ${fr(ess, 0)} %` : '')),
        blocRoues),
      h('div', { class: 'mc-col' },
        h('div', { class: 'mc-arret' }, h('span', { class: 'mc-etiquette' }, 'Prochain arrêt'),
          a ? h('span', { class: 'mc-moyen' }, `fin du tour ${a.tour}`) : h('span', { class: 'mc-moyen' }, plan ? 'aucun : jusqu’à l’arrivée' : '–'),
          a ? h('span', { class: 'aide' }, plageTxt(plan)) : null,
          a && s.tour !== null ? h('span', { class: 'mc-dans' }, a.tour - s.tour === 0 ? 'ce tour-ci' : `dans ${pl(a.tour - s.tour, 'tour')}`) : null,
          a ? h('span', { class: 'mc-quoi' }, '→ ', quoiFaire(a)) : null),
        plan ? h('div', { class: 'mc-plan' }, pastilles(plan), h('span', { class: 'aide' }, texteArrets(plan))) : null,
        ligneDoux(plan, autres, s.tour),
        plan && estimees.length ? h('p', { class: 'aide' }, `Estimé : ${estimees.map(x => `${x.code} (d’après ${x.de})`).join(', ')}. Remplacé par tes vrais tours dès que tu roules avec.`) : null,
        message ? h('p', { class: 'avertissement' + (message.startsWith('J’apprends') ? '' : ' erreur') }, message) : null,
        erreurCalcul ? h('p', { class: 'avertissement' }, erreurCalcul) : null,
        s.tour === null ? h('p', { class: 'aide' }, 'En attente du départ (la PS5 donne le tour en cours).') : null)));
    pied.replaceChildren(statut,
      h('div', { class: 'mc-boutons' },
        h('button', { onclick: usureMain }, 'Usure'),
        h('button', { onclick: voirCamera }, 'Caméra'),
        h('button', { onclick: corriger }, 'Corriger'),
        h('button', { 'aria-label': 'Quitter le mode course', onclick: () => { if (confirm('Quitter le mode course ?')) quitter(); } }, icone('fermer'))));
    majTemp();
    majStatut();
  }

  afficher();
}
