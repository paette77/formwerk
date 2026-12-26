// Bei jedem Update hochzählen (zusammen mit VERSION in app.js).
const CACHE = 'formwerk-v3';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'fonts/inter.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('formwerk-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Eigene Dateien: Cache zuerst, im Hintergrund auffrischen. Antworten des Servers werden nie gespeichert.
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request, { ignoreSearch: true });
    const fresh = fetch(request, { cache: 'no-cache' }).then(async res => {
      if (res.ok) await cache.put(request.url.split(/[?#]/)[0], res.clone());
      return res;
    });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  })());
});
