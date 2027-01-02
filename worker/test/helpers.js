// Nachgebauter Speicher und nachgebautes Garmin – alle Werte erfunden.
import { deflateRawSync } from 'node:zlib';
import worker, { Accounts, Store } from '../src/index.js';
import { addDays, diffDays, isWeekend, localToUtc } from '../src/model.js';

export const TZ = 'Europe/Berlin';
export const PASSWORD = 'nur-ein-test';

export function fakeStorage() {
  const map = new Map();
  const cap = n => { if (n > 100) throw new Error('mehr als 100 Schlüssel'); };
  return {
    map, alarm: null,
    async getAlarm() { return this.alarm; }, async setAlarm(t) { this.alarm = t; }, async deleteAlarm() { this.alarm = null; },
    async get(k) { return structuredClone(map.get(k)); },
    async put(k, v) {
      const e = typeof k === 'string' ? [[k, v]] : Object.entries(k);
      cap(e.length); for (const [a, b] of e) map.set(a, structuredClone(b));
    },
    async delete(k) { const l = [k].flat(); cap(l.length); const n = l.filter(x => map.delete(x)).length; return Array.isArray(k) ? n : n > 0; },
    async deleteAll() { map.clear(); },
    async list({ prefix = '', start, end, startAfter, limit = Infinity, reverse = false } = {}) {
      const keys = [...map.keys()].filter(k => k.startsWith(prefix) && (!start || k >= start) && (!startAfter || k > startAfter) && (!end || k < end)).sort()[reverse ? 'reverse' : 'slice']().slice(0, limit);
      return new Map(keys.map(k => [k, structuredClone(map.get(k))]));
    },
  };
}

// Baut eine Originaldatei wie von Garmin: ZIP mit FIT. samples: [Sekunde, Puls oder null] mit einem festen Punkt
// oder ganze Messpunkte { t, hr, v, w, c, alt, lat, lon, d }, Fehlendes bleibt leer. laps: { start, sec, m, hr, w }. Alles erfunden.
export function fitZip(samples, { stored = false, big = false, short = false, name = '1_ACTIVITY.fit', cut = 0, laps = [], kcal = 0, rpe = 255, feel = 255, pool = 0, lengths = [] } = {}) {
  const parts = [], bytes = (...b) => parts.push(Buffer.from(b)), n = (v, len) => { const b = Buffer.alloc(len); if (big) b.writeUIntBE(v, 0, len); else b.writeUIntLE(v, 0, len); return b; };
  const T0 = 1100000000;
  bytes(0x41, 0, big ? 1 : 0); parts.push(n(0, 2)); bytes(2, 4, 4, 0x86, 0, 1, 0); bytes(1); parts.push(n(T0, 4)); bytes(4); // file_id, wird übersprungen
  // record: Zeit, Breite, Länge, Puls und ein Feld eines Zusatzgeräts
  const define = time => { bytes(0x60, 0, big ? 1 : 0); parts.push(n(20, 2)); bytes(time ? 4 : 3, ...(time ? [253, 4, 0x86] : []), 0, 4, 0x85, 1, 4, 0x85, 3, 1, 2, 1, 0, 2, 0); };
  const point = hr => { parts.push(n(613566756, 4), n(159072862, 4)); bytes(hr ?? 255, 7, 7); };
  const full = samples.length && !Array.isArray(samples[0]);
  if (full) {
    // Zeit, Breite, Länge, Puls, Strecke, Watt, erweitertes Tempo, altes Tempo, erweiterte Höhe
    bytes(0x40, 0, big ? 1 : 0); parts.push(n(20, 2)); bytes(10, 253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 3, 1, 2, 5, 4, 0x86, 7, 2, 0x84, 73, 4, 0x86, 6, 2, 0x84, 78, 4, 0x86, 4, 1, 2);
    const val = (x, len, none, f) => n(x === undefined || x === null ? none : f(x), len), deg = x => (Math.round(x * 2 ** 31 / 180) + 2 ** 32) % 2 ** 32;
    for (const s of samples) { bytes(0); parts.push(n(T0 + s.t, 4), val(s.lat, 4, 0x7fffffff, deg), val(s.lon, 4, 0x7fffffff, deg), val(s.hr, 1, 255, x => x), val(s.d, 4, 0xffffffff, x => Math.round(x * 100)), val(s.w, 2, 0xffff, x => x), val(s.v, 4, 0xffffffff, x => Math.round(x * 1000)), n(0xffff, 2), val(s.alt, 4, 0xffffffff, x => Math.round((x + 500) * 5)), val(s.c, 1, 255, x => x)); }
  } else define(true);
  if (!full) samples.forEach(([t, hr], i) => {
    if (short && i === 1) define(false);
    if (short && i) bytes(0x80 | ((T0 + t) & 31)); else { bytes(0); parts.push(n(T0 + t, 4)); }
    point(hr);
  });
  if (laps.length) { // Runden: Ende, Beginn, Zeit, Meter, Puls, Watt
    bytes(0x41, 0, big ? 1 : 0); parts.push(n(19, 2)); bytes(6, 253, 4, 0x86, 2, 4, 0x86, 8, 4, 0x86, 9, 4, 0x86, 15, 1, 2, 19, 2, 0x84);
    for (const l of laps) { bytes(1); parts.push(n(T0 + l.start + l.sec, 4), n(T0 + l.start, 4), n(l.sec * 1000, 4), n(l.m * 100, 4), n(l.hr ?? 255, 1), n(l.w ?? 65535, 2)); }
  }
  if (kcal || rpe < 255 || feel < 255) { bytes(0x42, 0, big ? 1 : 0); parts.push(n(18, 2)); bytes(3, 11, 2, 0x84, 192, 1, 2, 193, 1, 2); bytes(2); parts.push(n(kcal || 65535, 2)); bytes(feel, rpe); }
  if (pool) { bytes(0x43, 0, big ? 1 : 0); parts.push(n(18, 2)); bytes(1, 44, 2, 0x84); bytes(3); parts.push(n(pool * 100, 2)); }
  if (lengths.length) { // Bahnen: Beginn, Zeit, Züge, Stil, Art (0 = Pause)
    bytes(0x44, 0, big ? 1 : 0); parts.push(n(101, 2)); bytes(5, 2, 4, 0x86, 4, 4, 0x86, 5, 2, 0x84, 7, 1, 0, 12, 1, 0);
    for (const l of lengths) { bytes(4); parts.push(n(T0 + l.start, 4), n(Math.round(l.sec * 1000), 4), n(l.strokes ?? 65535, 2)); bytes(l.style ?? 255, l.idle ? 0 : 1); }
  }
  const body = Buffer.concat(parts), head = Buffer.alloc(14); head[0] = 14; head[1] = 32; head.writeUInt32LE(body.length, 4); head.write('.FIT', 8);
  const fit = Buffer.concat([head, body, Buffer.alloc(2)]).subarray(0, cut ? -cut : undefined), data = stored ? fit : deflateRawSync(fit), file = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(file.length, 26);
  const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(stored ? 0 : 8, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(fit.length, 24); dir.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + file.length, 12); end.writeUInt32LE(30 + file.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, file, data, dir, file, end])).buffer;
}

const jwt = (n, exp) => `x.${btoa(JSON.stringify({ exp, n })).replace(/=/g, '')}.y`;

// opts: today, nights, skip:Set(Tage ohne Nacht), day:(date,i)=>Zusatzfelder, acts:[…], fail:{Pfadteil:status}
export function fakeGarmin(clock, opts) {
  const g = { calls: [], tokens: 0, badTokens: new Set(), fail: {}, acts: [], files: {}, skip: new Set(), nights: 120, day: () => ({}), delay: 0, ...opts };
  const all = (a, b) => { const l = []; for (let d = a; d <= b; d = addDays(d, 1)) l.push(d); return l; };
  const index = d => diffDays(g.today, d);
  const has = d => index(d) >= 0 && index(d) < g.nights && !g.skip.has(d);
  const wave = (d, amp) => Math.round(Math.sin(index(d) * 1.7) * amp);
  const sleep = d => {
    const total = 27600 + wave(d, 2400), end = Date.parse(`${d}T${isWeekend(d) ? '08:10' : '06:40'}:00Z`);
    return {
      calendarDate: d, sleepTimeSeconds: total, deepSleepSeconds: Math.round(total * 0.18), remSleepSeconds: Math.round(total * 0.22), lightSleepSeconds: Math.round(total * 0.6),
      awakeSleepSeconds: 1200, sleepStartTimestampLocal: end - total * 1000 - 1200000, sleepEndTimestampLocal: end, sleepScores: { overall: { value: 78 + wave(d, 9) } }, ...g.day(d, index(d)).sleep,
    };
  };
  g.fetch = async (url, { method, headers }) => {
    const u = new URL(url), p = u.pathname + u.search;
    g.calls.push(p);
    if (g.delay) await new Promise(r => setTimeout(r, g.delay));
    for (const [part, status] of Object.entries(g.fail)) if (p.includes(part)) return new Response('Fehler', { status });
    if (p.includes('/token')) {
      if (method !== 'POST' || !headers.Authorization.startsWith('ApiKey ')) return new Response('', { status: 400 });
      g.tokens++;
      return new Response(jwt(g.tokens, Math.floor(clock.now / 1000) + 86400));
    }
    const bearer = headers.Authorization.replace('Bearer ', '');
    if (g.badTokens.has(bearer) || g.badTokens.has('*')) return new Response('', { status: 401 });
    const q = u.searchParams;
    const [a, b] = q.get('startDate') ? [q.get('startDate'), q.get('endDate')] : (p.match(/\d{4}-\d{2}-\d{2}/g) || []);
    const nights = a ? all(a, b || a).filter(has) : [];
    const hrv = d => ({ calendarDate: d, lastNightAvg: 58 + wave(d, 6), ...g.day(d, index(d)).hrv });
    if (p.startsWith('/download-service/files/activity/')) { const f = g.files[p.split('/').at(-1)]; return f ? new Response(f) : new Response('', { status: 404 }); }
    const J = x => new Response(JSON.stringify(x));
    if (p.startsWith('/hrv-service/hrv/daily')) return J({ hrvSummaries: nights.map(hrv) });
    if (p.startsWith('/hrv-service')) return has(a) ? J({ hrvSummary: hrv(a) }) : new Response(null, { status: 204 });
    if (p.includes('dailySleepSummariesByDate')) return J(nights.map(sleep));
    if (p.includes('dailySleep?')) { const d = q.get('date'); return J({ dailySleepDTO: has(d) ? sleep(d) : { calendarDate: d, sleepTimeSeconds: null } }); }
    if (p.includes('dailysummaries')) return J({ summaries: all(a, b).filter(d => index(d) >= 0 && index(d) < g.nights).map(d => ({
      calendarDate: d, heartRate: { restingValue: 51 + wave(d, 2) }, movement: { steps: { value: 7800 + wave(d, 2500) } },
      stress: { avgLevel: 28 + wave(d, 6), uncategorizedDurationInMillis: 1200000 }, bodyBattery: { maxValue: 88 + wave(d, 6), minValue: 22, latestValue: 61 },
      wellnessChronology: { endTimestampLocal: Date.parse(d + (index(d) ? 'T23:59:00Z' : 'T07:05:00Z')) }, ...g.day(d, index(d)).daily,
    })) });
    if (p.includes('bodyBattery/reports')) return J(nights.map(d => ({ date: d, bodyBatteryValuesArray: Array.from({ length: 200 }, (_, i) => [localToUtc(d, '00:00', TZ) + i * 432000, Math.round(55 + 33 * Math.sin(i / 45))]) })));
    if (p.includes('activities/search')) return J(g.acts.filter(x => x.startTimeLocal.slice(0, 10) >= a && x.startTimeLocal.slice(0, 10) <= b));
    if (p.includes('heartRateZones')) return J([{ sport: 'RUNNING', maxHeartRateUsed: 1 }, { sport: 'DEFAULT', maxHeartRateUsed: 188, restingHeartRateUsed: 50 }]);
    if (p.includes('weight-service')) return J({ dailyWeightSummaries: nights.filter(d => index(d) % 3 === 0).map(d => ({ summaryDate: d, latestWeight: { weight: 80000 + wave(d, 600) } })) });
    return J([]);
  };
  g.lastToken = () => jwt(g.tokens, Math.floor(clock.now / 1000) + 86400);
  return g;
}

export const activity = (id, date, time, type, min, extra = {}) => ({
  activityId: id, startTimeLocal: `${date} ${time}:00`, activityName: extra.name || type, activityType: { typeKey: type }, duration: min * 60, averageHR: 132, maxHR: 165,
  hrTimeInZone_1: min * 12, hrTimeInZone_2: min * 24, hrTimeInZone_3: min * 18, hrTimeInZone_4: min * 6, hrTimeInZone_5: 0, ...extra,
});

export function setup({ iso = '2026-03-10T06:30:00Z', garmin = {}, env = {} } = {}) {
  const clock = { now: Date.parse(iso) };
  const storage = fakeStorage();
  const g = fakeGarmin(clock, { today: iso.slice(0, 10), ...garmin });
  const seen = {};
  const e = { APP_PASSWORD: PASSWORD, GARMIN_API_KEY: 'erfunden', ALLOWED_ORIGIN: 'https://app.test', TZ, ...env };
  // Nachgebaute Speicher: je Kennung ein eigenes Objekt. Erfundene Kennungen werfen wie bei Cloudflare einen Fehler.
  const space = (make, tag) => {
    const made = new Map(), known = new Set(), idOf = hex => { known.add(hex); return { jurisdiction: 'eu', toString: () => hex }; }, code = n => (tag + [...n].map(c => c.charCodeAt(0).toString(16)).join('')).padEnd(64, '0');
    const ns = { made, idFromName: n => idOf(code(n)), newUniqueId: () => idOf(tag + Array.from({ length: 62 }, () => Math.floor(Math.random() * 16).toString(16)).join('')), idFromString: h => { if (!known.has(h)) throw new TypeError('unbekannte Kennung'); return idOf(h); },
      get: id => { const k = id.toString(); if (!made.has(k)) made.set(k, make(id)); return made.get(k); } };
    return { ns, jurisdiction: j => { seen.jurisdiction = j; return ns; } };
  };
  const mails = []; const mailbox = { send: async m => { if (mailbox.fail) throw Object.assign(new Error('geheim@example.test'), { code: 'E_TEST' }); mails.push(m); return { messageId: '1' }; } };
  const stores = space(id => { const st = new Store({ storage: id.toString() === stores.ns.idFromName('formwerk').toString() ? storage : fakeStorage(), id }, e); st.now = () => clock.now; st.http = g.fetch; return st; }, 'aa');
  const books = space(id => { const a = new Accounts({ storage: fakeStorage(), id }, e); a.now = () => clock.now; return a; }, 'bb');
  e.STORE = stores; e.KONTEN = books;
  const store = stores.ns.get(stores.ns.idFromName('formwerk')), book = books.ns.get(books.ns.idFromName('konten'));
  const mailOn = () => { e.EMAIL = mailbox; e.MAIL_FROM = 'coach@example.test'; };
  // Konto wie nach einer angenommenen Einladung, ohne den Weg über den Link
  const addAccount = async (mail, zugang = { plus: false, data: { at: clock.now, v: 1 }, ai: null }) => { const id = stores.ns.newUniqueId(); await book.db.put({ ['k:' + id]: { id: id.toString(), owner: false, mail, verified: true, pass: null, plus: !!zugang?.plus, created: clock.now }, ['m:' + mail]: id.toString() }); const st = stores.ns.get(id); if (zugang) await st.db.put('zugang', zugang); return st; };
  const operatorOn = () => Object.assign(e, { BETREIBER_NAME: 'Erika Beispiel', BETREIBER_ANSCHRIFT: 'Beispielweg 1, 12345 Musterstadt', BETREIBER_MAIL: 'hallo@example.test' });
  const call = async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request('https://server.test' + path, {
      method, headers: { Authorization: 'Bearer ' + PASSWORD, ...headers }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }), e);
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: res.status, headers: res.headers, text, data };
  };
  const send = request => worker.fetch(request, e); // ganze Anfrage, z. B. mit Cookie statt Passwort
  return { stores: stores.ns.made, book, mails, mailbox, mailOn, operatorOn, addAccount, send, clock, storage, garmin: g, store, env: e, seen, call, get: p => call('GET', p), post: (p, b) => call('POST', p, b), alarm: async () => { storage.alarm = null; await store.alarm(); }, cron: () => worker.scheduled({}, e), pushCron: () => worker.scheduled({ cron: '*/5 * * * *' }, e), later: min => { clock.now += min * 60000; } };
}

// Nachgebautes Gerät für Mitteilungen: eigene Schlüssel, liest wie ein echtes. box.got sind die gelesenen Nachrichten, box.status die Antwort des Dienstes.
export async function fakePhone(s, host = 'web.push.apple.com', name = 'geraet-1') {
  const { subtle } = crypto, b = x => Buffer.from(x).toString('base64url'), pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), auth = crypto.getRandomValues(new Uint8Array(16)), pub = Buffer.from(await subtle.exportKey('raw', pair.publicKey));
  const box = { got: [], calls: [], status: 201, endpoint: `https://${host}/${name}`, keys: { p256dh: b(pub), auth: b(auth) } }, before = s.store.http, T = t => Buffer.from(t);
  const kdf = async (key, salt, info, n) => Buffer.from(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']), n * 8));
  s.store.http = async (url, init) => {
    if (url !== box.endpoint) return before(url, init);
    box.calls.push(init); if (box.status > 299) return new Response('x', { status: box.status });
    const m = Buffer.from(init.body), salt = m.subarray(0, 16), theirs = m.subarray(21, 86);
    const shared = Buffer.from(await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256)), ikm = await kdf(shared, auth, Buffer.concat([T('WebPush: info\0'), pub, theirs]), 32);
    const key = await subtle.importKey('raw', await kdf(ikm, salt, T('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']), open = Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv: await kdf(ikm, salt, T('Content-Encoding: nonce\0'), 12) }, key, m.subarray(86)));
    box.got.push(JSON.parse(open.subarray(0, -1))); return new Response(null, { status: 201 });
  };
  return box;
}

// Nachgebaute KI: merkt sich die Anfragen und plant an den ersten beiden erlaubten Tagen. Antwortet in kleinen Stücken wie die echte.
const step = (part, sport, o) => ({ part, sport, repeat: 1, seconds: 0, meters: 0, zone: 1, rest: 0, text: '', ...o });
export function fakeAI(s, { status = 200, stop = 'end_turn', error = '' } = {}) {
  s.env.ANTHROPIC_API_KEY = 'erfunden-ki';
  const ai = { batches: new Map(), batchCalls: [], batchStatus: 200, batchOpen: false, batchFails: false, calls: [], status, stop, error, wait: null, cut: false, usage: { input_tokens: 3000, output_tokens: 8000 } }, garmin = s.store.http;
  s.store.http = async (url, init) => {
    if (!url.startsWith('https://api.anthropic.com/')) return garmin(url, init);
    // Sammelaufträge: anlegen, Stand, Antwort, abbrechen, löschen
    const batch = /\/batches(?:\/([\w-]+))?(?:\/(results|cancel))?$/.exec(url), J = (x, status = 200) => new Response(JSON.stringify(x), { status });
    if (batch) {
      const [, id, what] = batch, job = ai.batches.get(id); ai.batchCalls.push(`${init.method} ${what || (id ? 'id' : 'neu')}`);
      if (ai.batchStatus !== 200) return J({ error: { message: 'x' } }, ai.batchStatus);
      if (!id) { const n = 'msgbatch_' + (ai.batches.size + 1), { requests: [q] } = JSON.parse(init.body); ai.batches.set(n, { params: q.params, headers: init.headers }); return J({ id: n, processing_status: 'in_progress' }); }
      if (what === 'results') {
        const res = await s.store.http('https://api.anthropic.com/v1/messages', { headers: job.headers, body: JSON.stringify(job.params) }), all = (await res.text()).split('\n').filter(l => l.startsWith('data:')).map(l => JSON.parse(l.slice(5)));
        return new Response(JSON.stringify({ custom_id: 'woche', result: ai.batchFails ? { type: 'errored', error: {} } : { type: 'succeeded', message: { model: job.params.model, stop_reason: 'end_turn', usage: ai.usage, content: [{ type: 'text', text: all.filter(e => e.delta?.type === 'text_delta').map(e => e.delta.text).join('') }] } } }) + '\n');
      }
      if (init.method === 'DELETE') { ai.batches.set(id, { gone: true }); return J({ id, type: 'message_batch_deleted' }); }
      return J({ id, processing_status: ai.batchOpen ? 'in_progress' : 'ended' });
    }
    const body = JSON.parse(init.body);
    ai.calls.push({ headers: init.headers, body });
    if (ai.wait) await ai.wait;
    if (ai.status !== 200) return new Response(JSON.stringify({ error: { message: ai.error } }), { status: ai.status });
    const props = body.output_config.format.schema.properties, rows = l => l.map(([id, part, sets, reps, seconds, rest = 60, why = '']) => ({ id, part, sets, reps, seconds, rest, why }));
    // Prüfung bei Beschwerden: tauscht die Kniebeuge und schlägt eine neue Übung vor.
    const check = () => ({ summary: 'Weniger Druck aufs Knie <b>.', strong_spots: ai.strong || [], units: [{ nr: 1, exercises: rows(ai.checked || [['cat_cow', 'warm', 1, 8, 0, 15], ['glute_bridge', 'main', 3, 12, 0, 60, 'Belastet das Knie wenig.'], ['neu_1', 'main', 3, 0, 30, 45, 'Ruhiges Halten.'], ['plank', 'main', 3, 0, 40]]) }],
      new_exercises: [{ id: 'neu_1', name: 'Brücke halten <i>', pattern: 'hinge', eq: 'koerper', level: 1, type: 'time', per_side: false, cue: 'Rückenlage, Füße aufstellen. Becken heben und halten.', why: 'Kräftigt Gesäß und Beinrückseite.', targets: ['beinbeuger'], muscles: ['glute', 'ham'] }, ...(ai.more || [])] });
    if (props.strong_spots && ai.checkFails) return new Response('{}', { status: 529 });
    const days = props.strong_spots ? [] : body.output_config.format.schema.properties.units.items.properties.date.enum, [a, b = a] = days, c = days[2] || b;
    const coached = !!props.units.items.properties.exercises;
    const plan = props.strong_spots ? check() : ai.plan || { summary: 'Ruhige Woche mit Schwerpunkt Schwimmen.', strength_summary: 'Kraft für den Rumpf <i>, weit weg von harten Läufen.', units: ai.empty ? [] : [
      { date: a, sport: 'swim', title: 'Technik <b>', minutes: 45, distance_m: 0, note: 'Saubere Technik.', exercises: [], steps: [
        step('warmup', 'swim', { meters: 300 }), step('main', 'swim', { repeat: 12, meters: 100, zone: 4, rest: 20, text: 'gleichmäßig <i>' }), step('cooldown', 'swim', { meters: 300, zone: 0 })] },
      { date: b, sport: 'run', title: 'Dauerlauf', minutes: 40, distance_m: 0, note: 'Locker.', exercises: [], steps: [step('main', 'run', { seconds: 2400, zone: 2 })] },
      ...(ai.full ? [
        { date: b, sport: 'multi', title: 'Koppeltraining', minutes: 5, distance_m: 0, note: 'Wechsel üben.', exercises: [], steps: [
          step('warmup', 'ride', { seconds: 900 }), step('main', 'ride', { repeat: 4, seconds: 480, zone: 4, rest: 180 }), step('main', 'run', { seconds: 1200, zone: 3 }), step('cooldown', 'run', { seconds: 300 })] },
        { date: c, sport: 'strength', title: 'Ganzkörper', minutes: 45, distance_m: 0, note: 'Stabil bleiben.', steps: [step('warmup', 'strength', { seconds: 600, text: 'Mobilisieren' })], exercises: coached ? rows(ai.power || [['cat_cow', 'warm', 1, 8, 0, 15], ['squat_bw', 'main', 3, 12, 0], ['back_squat', 'main', 4, 6, 0, 120], ['plank', 'main', 3, 0, 40], ['hip_flexor', 'cool', 1, 0, 40, 15]]) : [
          { name: 'Kniebeuge', sets: 3, reps: '8 bis 10', reserve: 2, rest: 120 }, { name: 'Unterarmstütz', sets: 3, reps: '45 Sekunden', reserve: -1, rest: 60 }] }] : []),
      { date: '1999-01-01', sport: 'run', title: 'falsch', minutes: 40, distance_m: 0, note: '', steps: [], exercises: [] }] };
    const json = JSON.stringify(plan), half = json.length >> 1;
    const events = [
      { type: 'message_start', message: { model: body.model, usage: { input_tokens: ai.usage.input_tokens, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }, { type: 'content_block_stop', index: 0 },
      { type: 'ping' }, { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      ...[json.slice(0, half), json.slice(half)].map(text => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })),
      ...(ai.cut ? [] : [{ type: 'content_block_stop', index: 1 }, { type: 'message_delta', delta: { stop_reason: ai.stop }, usage: ai.usage }, { type: 'message_stop' }]),
    ];
    const bytes = new TextEncoder().encode(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
    return new Response(new ReadableStream({ start(ctl) { for (let i = 0; i < bytes.length; i += 97) ctl.enqueue(bytes.slice(i, i + 97)); ctl.close(); } })); // Schnitte auch mitten in Umlauten
  };
  return ai;
}

// Erfundene Runde, die endet, wo sie beginnt.
// speed(t) in m/s, hr(t), watts(t). Kreis um einen erfundenen Mittelpunkt mit dem Umfang der Strecke.
// Erfundene Einheit im Becken. sets: { n: Bahnen, sec: je Bahn, strokes, style, rest: Sekunden danach, lap: neue Runde }. Zahl oder Funktion (Bahn, Serie).
export function poolSwim(sets, { hr = () => 130, idle = true } = {}) {
  const lengths = [], laps = [], val = (x, ...a) => (typeof x === 'function' ? x(...a) : x); let t = 0;
  sets.forEach((s, k) => {
    const from = t; for (let i = 0; i < s.n; i++) { const sec = val(s.sec, i, k); lengths.push({ start: Math.round(t), sec, strokes: val(s.strokes, i, k), style: s.style ?? 0 }); t += sec; }
    laps.push({ start: Math.round(from), sec: Math.round(t - from), m: s.n * 25 });
    if (s.rest) { if (idle) lengths.push({ start: Math.round(t), sec: s.rest, idle: true }); laps.push({ start: Math.round(t), sec: s.rest, m: 0 }); t += s.rest; }
  });
  return { samples: Array.from({ length: Math.round(t) }, (_, i) => [i, hr(i)]), laps, lengths, pool: 25, dur: Math.round(t), dist: lengths.filter(l => !l.idle).length * 25 };
}
export function loop({ sec, speed, hr = () => 140, watts = null, c = () => 84, lat = 10, lon = 20, laps = 1 }) {
  const out = []; let d = 0; const total = Array.from({ length: sec }, (_, t) => speed(t)).reduce((s, v) => s + v, 0), radius = total / laps / 2 / Math.PI;
  for (let t = 0; t < sec; t++) {
    const a = d / total * laps * 2 * Math.PI, m = 180 / Math.PI / 6371000;
    out.push({ t, hr: hr(t), v: speed(t), w: watts ? watts(t) : null, c: c(t), alt: Math.round(100 + 30 * Math.sin(a)), lat: lat + radius * Math.sin(a) * m, lon: lon + radius * (1 - Math.cos(a)) * m / Math.cos(lat * Math.PI / 180), d });
    d += speed(t);
  }
  return out;
}
