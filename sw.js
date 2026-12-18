// Bump VERSION on every release so the app shows the update banner.
const VERSION = 'fitplan-1.5.2';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.json', 'js/app.js', 'js/db.js', 'js/plan.js', 'js/util.js',
  'js/fit.js', 'js/metrics.js', 'js/match.js', 'js/progress.js', 'js/trends.js','js/charts.js', 'js/reps.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
