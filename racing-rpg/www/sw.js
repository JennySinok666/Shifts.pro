const CACHE = 'gearsaga-v6';
const FILES = ['./', 'index.html', 'css/style.css', 'icon.svg', 'manifest.webmanifest', 'vendor/three.min.js',
  'js/main.js', 'js/data.js', 'js/state.js', 'js/carModel.js', 'js/track.js', 'js/race.js', 'js/garage.js', 'js/ui.js', 'js/audio.js', 'js/look.js', 'js/geom.js', 'js/bodies.js', 'js/post.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', e => e.respondWith(fetch(e.request).catch(() => caches.match(e.request))));
