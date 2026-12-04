const CACHE = 'gearsaga-v14';
const FILES = ['./', 'index.html', 'css/style.css', 'icon.svg', 'manifest.webmanifest', 'vendor/three.min.js',
  'js/main.js', 'js/data.js', 'js/state.js', 'js/carModel.js', 'js/track.js', 'js/race.js', 'js/garage.js', 'js/ui.js', 'js/audio.js', 'js/look.js', 'js/geom.js', 'js/bodies.js', 'js/post.js', 'js/models.js',
  'vendor/addons/loaders/GLTFLoader.js', 'vendor/addons/utils/BufferGeometryUtils.js', 'vendor/addons/utils/SkeletonUtils.js', 'models/stallion.gltf.json', 'models/r34.gltf.json', 'models/jeep.gltf.json', 'models/supra.gltf.json', 'models/kit.gltf.json'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', e => e.respondWith(fetch(e.request).catch(() => caches.match(e.request))));
