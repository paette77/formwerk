// Bei jedem Update hochzählen (zusammen mit VERSION in app.js).
const CACHE = 'formwerk-v11';
// „index.html“ liegt unter „./“, weil Cloudflare die lange Adresse dorthin umleitet.
const FILES = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'fonts/inter.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('formwerk-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Nur Dateien aus der Liste: Cache zuerst, im Hintergrund auffrischen. Antworten des Servers werden nie gespeichert.
self.addEventListener('fetch', e => {
  const { request } = e;
  const scope = self.registration.scope;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const name = request.url.slice(scope.length).split(/[?#]/)[0], file = !name || name === 'index.html' ? './' : name;
  if (!FILES.includes(file)) return; // auch /v1/… liegt unter der eigenen Adresse und darf nie in den Cache
  const key = new URL(file, scope).href;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key);
    const fresh = fetch(key, { cache: 'no-cache' }).then(async res => {
      if (res.ok && !res.redirected) await cache.put(key, res.clone());
      return res;
    });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  })());
});
