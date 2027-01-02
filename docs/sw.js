// Bei jedem Update hochzählen (zusammen mit VERSION in app.js).
const CACHE = 'formwerk-v84';
// „index.html“ liegt unter „./“, weil Cloudflare die lange Adresse dorthin umleitet.
const FILES = ['./', 'style.css', 'app.js', 'builder.js', 'areas.js', 'longterm.js', 'tpimport.js', 'raceplan.js', 'push.js', 'account.js', 'join.js', ...['lab.js', 'log.js', 'advice.js', 'motion.js', 'pose.js', 'refs.js', 'front.js', 'views.js', 'live.js', 'bikefit.css'].map(n => `bikefit/${n}`), 'share.js', 'overlays.js', 'figures.js', 'athletes.png', 'kraft/atlas.png', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'fonts/inter.woff2',
  // Bereich Kraft: geht auch ohne Netz, deshalb mit allen Bildern.
  ...['kraft', 'logic', 'data', 'plan', 'anim', 'anims', 'musclemap'].map(n => `kraft/${n}.js`),
  ...`ab_wheel ankle_mob back_squat band_dislocate band_pulldown band_row bb_rdl bench_press bird_dog bulgarian cable_abduction cable_row calf_machine calf_sl calf_stretch calf_weighted cat_cow chest_press chest_stretch child_pose clamshell copenhagen dead_bug deep_squat external_rot face_pull glute_bridge goblet ham_slide ham_stretch hip_flexor hip_thrust hip_thrust_bb hollow inverted_row jefferson jump_squat kh_press lat_pulldown leg_press leg_swing lunge_jump monster_walk open_book pallof pigeon pistol_box plank pogo pull_apart pullup pushup quad_stretch rdl row_kh side_leg side_plank side_stretch skip sl_balance sl_hop sl_rdl soleus split_squat split_squat_kh squat_bw step_up suitcase trapbar wgs ytw`.split(' ').map(n => `kraft/bilder/${n}.webp`)];
// Gelenkerkennung im BikeFit Lab, rund 21 MB: lädt erst bei der ersten Messung und bleibt dann in einem eigenen Cache, auch nach Updates der App.
// Ändert sich eine dieser Dateien, die Nummer erhöhen.
const HEAVY = 'formwerk-ki-1', LAZY = ['vision.js', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'pose_full.task'].map(n => `bikefit/vendor/${n}`);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('formwerk-') && k !== CACHE && k !== HEAVY).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Nur Dateien aus der Liste: Cache zuerst, im Hintergrund auffrischen. Antworten des Servers werden nie gespeichert.
self.addEventListener('fetch', e => {
  const { request } = e;
  const scope = self.registration.scope;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const name = request.url.slice(scope.length).split(/[?#]/)[0], file = !name || name === 'index.html' ? './' : name;
  if (LAZY.includes(file)) {
    const key = new URL(file, scope).href;
    e.respondWith((async () => {
      const cache = await caches.open(HEAVY), hit = await cache.match(key); if (hit) return hit;
      const res = await fetch(key);
      if (res.ok && !res.redirected) e.waitUntil(cache.put(key, res.clone()).catch(() => {})); // ohne Platz auf dem Gerät geht es trotzdem
      return res;
    })());
    return;
  }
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
// Mitteilungen: Der Text kommt verschlüsselt vom eigenen Server, das Gerät hat ihn schon entschlüsselt.
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch { /* ohne lesbaren Text */ }
  e.waitUntil(self.registration.showNotification(m.title || '365 Coach', { body: m.body || '', tag: m.tag || 'coach', icon: 'icon-192.png', lang: 'de', data: { go: m.go === 'cal' ? 'cal' : 'home' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const go = e.notification.data?.go || 'home', scope = self.registration.scope;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(scope));
    if (!open) return self.clients.openWindow(`${scope}?go=${go}`);
    open.postMessage({ go });
    return open.focus();
  })());
});
