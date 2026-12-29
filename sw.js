// Service worker : l'app marche sans Internet et prend toute seule la nouvelle version.
// Réseau d'abord (toujours la version en ligne quand il y a Internet), sinon la copie gardée.
// Monter VERSION à chaque publication (même valeur que js/version.js).
const VERSION = '0.18.0';
const CACHE = 'gt7-strategie-' + VERSION;
const FICHIERS = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'js/app.js', 'js/calc.js', 'js/stockage.js',
  'js/ui.js', 'js/version.js', 'js/travail.js', 'js/lecture.js', 'js/lecture-ecran.js', 'js/groupes.js', 'js/pistes.js', 'js/direct.js', 'js/gommes-course.js', 'js/mode-course.js', 'js/ps5.js', 'js/camera-barres.js', 'js/barres.js', 'js/oeil.js', 'js/vue-camera.js', 'js/partage.js', 'js/qrcode.js', 'js/jsqr.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(cles => Promise.all(cles.filter(k => k.startsWith('gt7-strategie-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then(rep => {
      if (rep.ok) { const copie = rep.clone(); caches.open(CACHE).then(c => c.put(req, copie)); }
      return rep;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
