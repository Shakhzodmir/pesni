// Плеер открывается из памяти устройства, без ожидания сети. Песни здесь не хранятся: они в IndexedDB.
// Список файлов и версию подставляет сборка (vite.config.ts).
const FILES = __FILES__;
const SHELL = 'madina-shell-__VERSION__', PHOTOS = 'madina-photos-__PHOTOS__';
// На этом же адресе живут другие сайты, поэтому трогаем только свои кэши.
const mine = name => name.startsWith('madina-') || name.startsWith('pesni-player-');

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(SHELL);
  await cache.addAll(FILES.map(url => new Request(url, {cache: 'reload'})));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(n => mine(n) && n !== SHELL && n !== PHOTOS).map(n => caches.delete(n)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const {request} = e, url = new URL(request.url), scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  // Музыку браузер запрашивает кусками, это лучше оставить ему самому.
  if (path.startsWith('music/')) return;
  e.respondWith((async () => {
    const shell = await caches.open(SHELL);
    const saved = await shell.match(request.mode === 'navigate' ? './' : request, {ignoreSearch: true});
    if (saved) return saved;
    if (!path.startsWith('photos/')) return fetch(request);
    const photos = await caches.open(PHOTOS);
    const known = await photos.match(request);
    if (known) return known;
    const fresh = await fetch(request);
    if (fresh.ok) e.waitUntil(photos.put(request, fresh.clone()).catch(() => {}));
    return fresh;
  })());
});
