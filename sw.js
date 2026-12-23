// Хранит сам плеер в телефоне, чтобы он открывался без интернета. Песни лежат отдельно, в IndexedDB.
const CACHE = 'pesni-player-v1';
const SHELL = ['./', 'style.css', 'app.js', 'flower.js', 'tags.js', 'manifest.webmanifest',
  'fonts/yeseva-cyrillic.woff2', 'fonts/yeseva-latin.woff2', 'fonts/golos-cyrillic.woff2', 'fonts/golos-latin.woff2',
  'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('pesni-player-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/songs')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok) cache.put(e.request, fresh.clone());
      return fresh;
    } catch (error) {
      const saved = await cache.match(e.request, { ignoreSearch: true })
        || (e.request.mode === 'navigate' && await cache.match('./'));
      if (saved) return saved;
      throw error;
    }
  })());
});
