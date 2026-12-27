// Start: node test/worker.test.js  –  nachgebauter Speicher, nachgebautes Garmin.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { PASSWORD, activity, setup, fakeAI } from './helpers.js';
import { addDays, localToUtc } from '../src/model.js';
import * as N from '../src/normalize.js';
import { chunks } from '../src/garmin.js';

const eq = assert.equal, T = '2026-03-10', TZ = 'Europe/Berlin';
let ok = 0;
const test = async (name, fn) => { try { await fn(); ok++; } catch (e) { console.error(`FEHLER: ${name}\n  ${e.stack}`); process.exitCode = 1; } };
const byId = (s, id) => s.muscles.find(m => m.id === id);
const session = (id, date, extra = {}) => {
  const start = localToUtc(date, '18:00', TZ);
  return { id, date, start, end: start + 3600000, name: 'Test', sig: 'v1', exercises: [{ id: 'bank', name: 'Bankdrücken', muscles: { primary: ['chest', 'quatsch'], secondary: ['triceps'] }, sets: Array(5).fill({ reps: 8, kg: 60, rir: 1 }) }], ...extra };
};

await test('Anmeldung', async () => {
  const s = setup();
  for (const h of [{ Authorization: '' }, { Authorization: 'Bearer falsch' }]) {
    const t = Date.now(), r = await s.call('GET', '/v1/summary', undefined, h);
    eq(r.status, 401); eq(r.data.error, 'auth'); assert.ok(Date.now() - t >= 780);
  }
  eq(s.garmin.calls.length, 0);
  eq((await setup({ env: { APP_PASSWORD: '' } }).get('/v1/ping')).status, 503);
  const p = await s.get('/v1/ping'); eq(p.status, 200); eq(p.data.garminKey, true); assert.ok(!p.text.includes('erfunden'));
  eq(s.seen.jurisdiction, 'eu'); eq(p.data.region, 'eu');
  eq((await s.get('/v1/quatsch')).status, 404); eq((await s.get('/cron')).status, 404);
});
const SITE = 'https://server.test', DAY = 1440;
const browser = s => {
  const b = { cookie: '' };
  b.call = async (method, path, body, headers = {}) => {
    const r = await s.send(new Request(SITE + path, { method, headers: { ...(b.cookie && { Cookie: b.cookie }), ...(method !== 'GET' && { Origin: SITE }), ...headers }, body: body && JSON.stringify(body) }));
    b.set = r.headers.get('Set-Cookie'); if (b.set) b.cookie = b.set.split(';')[0];
    return { status: r.status, data: await r.json(), headers: r.headers };
  };
  b.login = (password = PASSWORD, headers) => b.call('POST', '/v1/login', { password }, headers);
  return b;
};
await test('Anmeldung mit Cookie', async () => {
  const s = setup(), b = browser(s);
  eq((await b.call('GET', '/v1/ping')).status, 401);
  eq((await b.login('falsch')).status, 401); eq(b.set, null);
  eq((await b.login(PASSWORD, { Origin: 'https://boese.test' })).status, 403);
  eq((await b.login(PASSWORD, { Origin: 'https://app.test' })).status, 403);
  eq((await b.login(5)).status, 401);
  const r = await b.login(); eq(r.status, 200);
  assert.match(b.set, /^__Host-formwerk=[0-9a-f]{64}; Path=\/; Max-Age=5184000; Secure; HttpOnly; SameSite=Strict$/);
  const token = b.cookie.split('=')[1]; assert.ok(!JSON.stringify(r.data).includes(token));
  assert.ok(!JSON.stringify([...s.storage.map]).includes(token), 'Schlüssel darf nicht gespeichert sein'); assert.ok(!JSON.stringify([...s.storage.map]).includes(PASSWORD));
  const sum = await b.call('GET', '/v1/summary'); eq(sum.status, 200); eq(sum.data.status.logins, 1); eq(sum.data.status.ownApp, true); eq(b.set, null);
  // Schreiben nur von der eigenen Seite
  eq((await b.call('POST', '/v1/checkin', { feel: 2 }, { Origin: 'https://boese.test' })).status, 403);
  eq((await b.call('POST', '/v1/checkin', { feel: 2 }, { Origin: 'https://app.test' })).status, 403);
  eq((await s.send(new Request(SITE + '/v1/delete-all', { method: 'POST', headers: { Cookie: b.cookie }, body: '{"confirm":"ALLES LÖSCHEN"}' }))).status, 403);
  eq((await b.call('POST', '/v1/checkin', { feel: 2 })).status, 200);
  // Ein falsches Passwort gewinnt nicht durch ein gültiges Cookie
  eq((await b.call('GET', '/v1/ping', null, { Authorization: 'Bearer falsch' })).status, 401);
  const x = (await b.call('GET', '/v1/export')).data; eq(x.logins.length, 1); assert.deepEqual(Object.keys(x.logins[0]).sort(), ['created', 'last', 'until']);
  // Abmelden: Das alte Cookie gilt auch dann nicht mehr, wenn es jemand kopiert hat
  const old = b.cookie; eq((await b.call('POST', '/v1/logout', {})).status, 200); assert.match(b.set, /Max-Age=0/);
  b.cookie = old; eq((await b.call('GET', '/v1/ping')).status, 401);
});
await test('Anmeldung läuft ab und wird verlängert', async () => {
  const s = setup(), b = browser(s); await b.login();
  s.later(59 * DAY); eq((await b.call('GET', '/v1/ping')).status, 200); assert.match(b.set, /Max-Age=5184000/);
  s.later(59 * DAY); eq((await b.call('GET', '/v1/ping')).status, 200);
  s.later(61 * DAY); eq((await b.call('GET', '/v1/ping')).status, 401);
  await b.login(); for (let i = 0; i < 7; i++) { s.later(50 * DAY); eq((await b.call('GET', '/v1/ping')).status, 200); }
  assert.match(b.set, /Max-Age=1296000/); s.later(16 * DAY); eq((await b.call('GET', '/v1/ping')).status, 401); // höchstens ein Jahr
  await b.login(); eq([...s.storage.map.keys()].filter(k => k.startsWith('l:')).length, 1); // Abgelaufenes ist aufgeräumt
});
await test('Alle Geräte abmelden, Passwort ändern, alles löschen', async () => {
  const s = setup(), a = browser(s), b = browser(s); await a.login(); await b.login();
  eq((await a.call('GET', '/v1/ping')).status, 200);
  await a.call('POST', '/v1/logout-all', {}); eq((await b.call('GET', '/v1/ping')).status, 401);
  eq((await s.get('/v1/ping')).status, 200); // Trainings-App mit Passwort bleibt verbunden
  await a.login(); s.env.APP_PASSWORD = 'neues-passwort'; eq((await a.call('GET', '/v1/ping')).status, 401); s.env.APP_PASSWORD = PASSWORD;
  await a.login(); await b.login(); eq((await a.call('POST', '/v1/delete-all', { confirm: 'ALLES LÖSCHEN' })).status, 200); assert.match(a.set, /Max-Age=0/);
  assert.deepEqual([...s.storage.map.keys()], ['meta']); eq((await b.call('GET', '/v1/ping')).status, 401);
  for (let i = 0; i < 25; i++) { s.later(1); await b.login(); } eq([...s.storage.map.keys()].filter(k => k.startsWith('l:')).length, 20);
});
await test('Sperre nach zehn verschiedenen falschen Passwörtern', async () => {
  const s = setup(), b = browser(s), c = browser(s); await c.login();
  const wrong = p => s.call('GET', '/v1/ping', undefined, { Authorization: 'Bearer ' + p });
  await Promise.all(Array.from({ length: 12 }, () => wrong('altes-geraet'))); eq((await s.get('/v1/ping')).status, 200); // immer dasselbe zählt einmal
  await Promise.all(Array.from({ length: 9 }, (_, i) => wrong('x' + i)));
  const r = await b.login(); eq(r.status, 429); assert.match(r.data.message, /15 Minuten/); eq((await s.get('/v1/ping')).status, 429);
  eq((await c.call('GET', '/v1/ping')).status, 200); // angemeldete Geräte bleiben angemeldet
  assert.ok(!JSON.stringify([...s.storage.map]).includes('altes-geraet'));
  s.later(16); eq((await b.login()).status, 200);
});
await test('Cloudflare erlaubt in index.js nur Klassen und Handler als Export', async () => {
  assert.deepEqual(Object.keys(await import('../src/index.js')).sort(), ['Store', 'default']);
});
await test('CORS und Kopfzeilen', async () => {
  const s = setup();
  const good = await s.call('OPTIONS', '/v1/summary', undefined, { Origin: 'https://app.test' });
  eq(good.status, 204); eq(good.headers.get('Access-Control-Allow-Origin'), 'https://app.test');
  const bad = await s.call('GET', '/v1/ping', undefined, { Origin: 'https://boese.test' });
  eq(bad.headers.get('Access-Control-Allow-Origin'), null); eq(bad.headers.get('Cache-Control'), 'no-store');
  assert.match((await s.get('/test')).text, /Testseite/);
});
await test('Erster Abruf: 120 Tage, unter 50 Anfragen', async () => {
  const s = setup({ garmin: { nights: 200, acts: [activity(1, '2026-03-08', '10:00', 'road_biking', 60)] } });
  const { data } = await s.get('/v1/summary');
  assert.ok(s.garmin.calls.length < 50, 'Anfragen: ' + s.garmin.calls.length);
  eq([...s.storage.map.keys()].filter(k => k.startsWith('d:')).length, 120);
  eq(data.recovery.status, 'ok'); eq(data.history.length, 90); eq(data.history.filter(h => h.recovery !== null).length, 90);
  eq(data.status.error, null); assert.ok(data.sleep.bedtime.bed); eq(data.bodyBattery.curve.length, 48);
  assert.deepEqual(s.storage.map.get('hr'), { max: 188, rest: 50 }); assert.ok(data.load.yesterday >= 0);
  assert.deepEqual(chunks('2026-01-01', '2026-02-10'), [['2026-01-01', '2026-01-28'], ['2026-01-29', '2026-02-10']]);
});
await test('Sperrzeiten', async () => {
  const s = setup(); const n = () => { const c = s.garmin.calls.length; s.garmin.calls.length = 0; return c; };
  await s.get('/v1/summary'); assert.ok(n() > 0);
  s.later(29); await s.get('/v1/summary'); eq(n(), 0);
  await s.get('/v1/summary?force=1'); assert.ok(n() > 0);
  s.later(1); await s.get('/v1/summary?force=1'); eq(n(), 0);
  s.later(18); await s.cron(); eq(n(), 0); s.later(2); await s.cron(); assert.ok(n() > 0);
  s.later(31); await s.get('/v1/summary'); assert.ok(n() > 0);
  const m = setup({ garmin: { skip: new Set([T]) } });
  eq((await m.get('/v1/summary')).data.recovery.status, 'estimated'); // Uhr war synchronisiert, aber ohne Schlaf
  m.garmin.calls.length = 0; m.later(2); await m.get('/v1/summary'); eq(m.garmin.calls.length, 0);
  m.later(1); await m.get('/v1/summary'); assert.ok(m.garmin.calls.length > 0);
});
await test('Nie zwei Abrufe gleichzeitig', async () => {
  const one = setup({ garmin: { delay: 2 } }); await one.get('/v1/summary');
  const two = setup({ garmin: { delay: 2 } }); await Promise.all([two.get('/v1/summary'), two.get('/v1/summary'), two.cron()]);
  eq(two.garmin.calls.length, one.garmin.calls.length); eq(two.garmin.tokens, 1);
});
await test('Teil-Ausfall löscht nichts', async () => {
  const s = setup({ garmin: { acts: [activity(1, T, '06:00', 'running', 30)] } });
  await s.get('/v1/summary');
  const before = structuredClone(s.storage.map.get('d:' + T));
  s.garmin.fail = { '/hrv-service': 500, activitylist: 500 }; s.garmin.acts = []; s.later(40);
  const { data } = await s.get('/v1/summary');
  eq(data.status.error.kind, 'partial'); eq(s.storage.map.get('d:' + T).hrv, before.hrv); eq(s.storage.map.get('a:' + T).length, 1);
  s.garmin.fail = {}; s.later(40);
  eq((await s.get('/v1/summary')).data.status.error, null); eq(s.storage.map.has('a:' + T), false); // gelöschte Aktivität verschwindet
  s.garmin.nights = 0; s.later(40); await s.get('/v1/summary');
  eq(s.storage.map.get('d:' + T).hrv, before.hrv); eq(s.storage.map.get('d:' + T).sleep.total, before.sleep.total);
});
await test('Fehlerarten', async () => {
  const key = setup({ garmin: { fail: { '/token': 401 } } });
  eq((await key.get('/v1/summary')).data.status.error.kind, 'key'); eq(key.garmin.calls.length, 1);
  const rate = setup({ garmin: { fail: { '/hrv-service': 429 } } });
  eq((await rate.get('/v1/summary')).data.status.error.kind, 'rate'); assert.ok(rate.garmin.calls.length <= 8);
  const down = setup({ garmin: { fail: { service: 503 } } });
  eq((await down.get('/v1/summary')).data.status.error.kind, 'other');
  const weight = setup({ garmin: { fail: { 'weight-service': 500 } } });
  eq((await weight.get('/v1/summary')).data.status.error, null);
  eq((await setup({ env: { GARMIN_API_KEY: '' } }).get('/v1/summary')).data.recovery.status, 'nodata');
});
await test('401 holt genau ein neues Token', async () => {
  const s = setup(); await s.get('/v1/summary'); eq(s.garmin.tokens, 1);
  s.garmin.badTokens.add(s.garmin.lastToken()); s.later(40);
  eq((await s.get('/v1/summary')).data.status.error, null); eq(s.garmin.tokens, 2);
  s.garmin.badTokens.add('*'); s.later(40);
  eq((await s.get('/v1/summary')).data.status.error.kind, 'key'); eq(s.garmin.tokens, 3);
  const t = setup(); await t.get('/v1/summary'); t.later(23 * 60 + 5); await t.get('/v1/summary'); eq(t.garmin.tokens, 2); // 1 h Puffer
});
await test('Einheiten neu, geändert, gelöscht', async () => {
  const s = setup(); await s.get('/v1/summary');
  const y = addDays(T, -1);
  let r = await s.post('/v1/sessions', { sessions: [session('a', y), session('zukunft', addDays(T, 2)), session('alt', addDays(T, -401)), { id: 'böse id', date: y }] });
  eq(r.data.saved, 1); eq(r.data.rejected.length, 3); assert.deepEqual(r.data.have, { a: 'v1' });
  assert.deepEqual(s.storage.map.get('s:a').exercises[0].muscles.primary, ['chest']);
  const f1 = byId((await s.get('/v1/summary')).data, 'brust').fatigue; assert.ok(f1 > 50);
  r = await s.post('/v1/sessions', { sessions: [session('a', y, { sig: 'v2', exercises: [] })] });
  assert.deepEqual(r.data.have, { a: 'v2' }); eq(byId((await s.get('/v1/summary')).data, 'brust').fatigue, 0);
  r = await s.post('/v1/sessions', { deleted: ['a'] }); assert.deepEqual(r.data.have, {});
  eq((await s.post('/v1/sessions', { sessions: Array(201).fill({}) })).status, 400);
  await s.storage.put('s:uralt', session('uralt', '2024-01-01')); await s.post('/v1/sessions', {}); eq(s.storage.map.has('s:uralt'), false);
  eq((await s.call('POST', '/v1/sessions', '{kaputt')).status, 400);
});
await test('Morgen-Check ändert Muskeln und Empfehlung', async () => {
  const s = setup(); const a = (await s.get('/v1/summary')).data;
  eq(a.checkin, null); eq(byId(a, 'vorn').state, 'ready');
  let b = (await s.post('/v1/checkin', { date: T, sore: { vorn: 4, quatsch: 5, brust: 9 }, pain: { knie: 3 }, feel: 1, alc: true })).data;
  eq(byId(b.summary, 'vorn').fatigue, 70); assert.deepEqual(b.checkin.sore, { vorn: 4 }); assert.ok(b.summary.recommendation.tired.includes('Beine vorn'));
  assert.ok(b.summary.recommendation.notes.some(n => /Alkohol/.test(n)));
  b = (await s.post('/v1/checkin', { sick: true })).data; eq(b.summary.recommendation.title, 'Krank – Pause');
  eq((await s.post('/v1/checkin', { date: addDays(T, 1) })).status, 400); eq((await s.post('/v1/checkin', { date: '2026-02-31' })).status, 400);
  eq((await s.get('/v1/checkin')).data.checkin.sick, true);
});
await test('Gewicht und Ziele', async () => {
  const s = setup(); await s.get('/v1/summary');
  eq((await s.post('/v1/weight', { kg: 24 })).status, 400); eq((await s.post('/v1/weight', { kg: 'abc' })).status, 400);
  eq((await s.post('/v1/weight', { kg: 77.77 })).data.summary.weight.latest.kg, 77.8);
  eq((await s.post('/v1/weight', { kg: null })).data.summary.weight.latest.manual, false);
  const r = await s.call('PUT', '/v1/settings', { strengthGoal: 3, fremd: 1 }); assert.deepEqual(r.data.settings, { strengthGoal: 3, rideGoal: 3, stepGoal: 7500 });
  eq((await s.call('PUT', '/v1/settings', { stepGoal: -1 })).status, 400);
});
await test('Saison: Wettkampf und Wochenziel', async () => {
  const s = setup();
  const body = { name: ' Stadtlauf ', date: addDays(T, 60), type: 'sprint' };
  let r = await s.post('/v1/race', body); eq(r.status, 200);
  const [race] = r.data.summary.season.races; assert.deepEqual([race.name, race.peak, race.main], ['Stadtlauf', 7, true]);
  const monday = r.data.summary.season.weeks[1].monday;
  r = await s.post('/v1/week', { monday, hours: 4.5 }); eq(r.data.summary.season.weeks[1].target, 16200);
  r = await s.post('/v1/week', { monday, hours: null }); eq(r.data.summary.season.weeks[1].own, false);
  for (const bad of [{ ...body, type: 'x' }, { ...body, name: '' }, { ...body, date: addDays(T, 500) }, { ...body, id: 'nein' }]) eq((await s.post('/v1/race', bad)).status, 400);
  eq((await s.post('/v1/week', { monday: addDays(monday, 1), hours: 4 })).status, 400);
  await s.post('/v1/week', { monday, hours: 6 });
  const x = (await s.get('/v1/export')).data; eq(x.races.length, 1); eq(x.weekTargets.length, 1);
  r = await s.post('/v1/race', { delete: race.id }); eq(r.data.summary.season.main, null);
});
await test('Athletenprofil', async () => {
  const s = setup(), put = b => s.call('PUT', '/v1/profile', b);
  eq((await s.get('/v1/summary')).data.profile, null);
  let r = await put({ time: { normal: 12, max: 20, days: [{ rest: true, min: 60, swim: true }, { min: 90, swim: true, double: true }] } }); eq(r.status, 200);
  const { days, max } = r.data.summary.profile.time;
  eq(max, 20); eq(days.length, 7); assert.deepEqual(days.slice(0, 2), [{ min: null, rest: true, swim: false, double: false }, { min: 90, rest: false, swim: true, double: true }]);
  r = await put({ perf: { ftp: 200, runPace: '' , fremd: 1 } });
  assert.deepEqual(r.data.summary.profile.perf, { ftp: 200, runPace: null, css: null, lthrRun: null, lthrRide: null, hrMax: null, date: T });
  eq(r.data.summary.profile.time.max, 20); eq(r.data.summary.zones.length, 1); // andere Abschnitte bleiben
  await put({ experience: { since: 2020, good: 'x'.repeat(400) }, body: { born: 1980, height: 180, strength: 'quatsch', gear: 'Hantel' } });
  r = await put({ results: [{ name: 'Alt', year: 2020, type: 'middle', times: { total: 19000 } }, { name: 'Neu', year: 2024, type: 'x' }] });
  const p = r.data.summary.profile; assert.deepEqual(p.results.map(x => [x.name, x.type]), [['Neu', 'other'], ['Alt', 'middle']]);
  eq(p.experience.good.length, 300); eq(p.body.strength, '');
  for (const bad of [{}, { perf: { ftp: 5 } }, { perf: { ftp: 'abc' } }, { time: [] }, { results: {} }, { results: [{ name: '' }] }, { time: { normal: 21, max: 20 } }, { body: { born: 2025 } }]) eq((await put(bad)).status, 400);
  assert.deepEqual((await s.get('/v1/export')).data.profile, p);
  // Obergrenze gilt für Wochenziel und KI.
  const monday = '2026-03-16';
  eq((await s.post('/v1/week', { monday, hours: 20.5 })).status, 400); eq((await s.post('/v1/week', { monday, hours: 20 })).status, 200);
  const ai = fakeAI(s);
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  eq((await s.post('/v1/ai-draft', { monday, hours: 21 })).status, 400); eq(ai.calls.length, 0);
  await s.post('/v1/race', { name: 'Geheimrennen', date: addDays(T, 60), type: 'middle', goal: { total: 17999 } });
  eq((await s.post('/v1/ai-draft', { monday, hours: 10 })).status, 200);
  // Nichts aus dem Profil an die KI.
  assert.doesNotMatch(ai.calls[0].body.messages[0].content, /ftp|200|1980|180|Hantel|xxx|Alt|17999|Geheim|profil/i);
  // Zielzeiten: ältere App ohne „goal“ lässt sie stehen, null löscht sie.
  const race = async b => (await s.post('/v1/race', b)).data.summary.season.races[0];
  let x = await race({ id: (await s.get('/v1/export')).data.races[0].id, name: 'Rennen', date: addDays(T, 60), type: 'middle' });
  eq(x.goal.total, 17999); eq(x.pace.rest, 17999);
  x = await race({ id: x.id, name: 'Rennen', date: x.date, type: 'middle', goal: null }); eq(x.goal, null); eq(x.pace, null);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); eq((await s.get('/v1/export')).data.profile, null);
});
await test('KI-Plan: Ziel, Entwurf, Übernehmen', async () => {
  const s = setup(), monday = '2026-03-09';
  const goal = { aim: 'time', time: 'unter 3 h', weak: 'swim', strong: 'ride', focus: { swim: 30, ride: 30, run: 30, strength: 10 }, wishes: 'kurz' };
  eq((await s.post('/v1/ai-draft', { monday, hours: 6 })).status, 409);
  const ai = fakeAI(s);
  eq((await s.post('/v1/ai-draft', { monday, hours: 6 })).status, 400); // Ziel fehlt
  eq((await s.call('PUT', '/v1/goal', { ...goal, focus: { swim: 90 } })).status, 400);
  eq((await s.call('PUT', '/v1/goal', goal)).status, 200);
  await s.post('/v1/checkin', { date: T, sick: true, feel: 1 });
  let r = await s.post('/v1/ai-draft', { monday, hours: 6 }); eq(r.status, 200);
  assert.deepEqual(r.data.units.map(u => [u.date, u.sport, u.dur, u.dist]), [[T, 'swim', 2700, 1800], ['2026-03-11', 'run', 2400, 0]]);
  const { body, headers } = ai.calls[0];
  eq(body.model, 'claude-opus-5-6'); eq(headers['x-api-key'], 'erfunden-ki');
  // Keine Messwerte an die KI.
  assert.doesNotMatch(body.messages[0].content, /hrv|rhr|puls|schlaf|gewicht|sick|krank|sleep|weight/i);
  eq((await s.get('/v1/export')).data.plans.length, 0); // der Entwurf wird nicht gespeichert
  await s.post('/v1/plan', { date: T, sport: 'ride', name: 'selbst', dur: 600 });
  await s.post('/v1/ai-apply', { monday, units: r.data.units });
  await s.post('/v1/ai-apply', { monday, units: r.data.units });
  // Eigene Einheiten kennt die KI, aber ohne Titel; frühere KI-Einheiten nicht, sie werden ersetzt.
  await s.post('/v1/ai-draft', { monday, hours: 6 });
  const sent = ai.calls.at(-1).body.messages[0].content;
  assert.deepEqual(JSON.parse(sent).bereits_geplant, [{ datum: T, sportart: 'ride', minuten: 10, meter: 0 }]); assert.doesNotMatch(sent, /selbst/);
  const x = (await s.get('/v1/export')).data;
  assert.deepEqual(x.plans.map(p => p.name).sort(), ['Dauerlauf', 'Technik <b>', 'selbst']); eq(x.goal.aim, 'time'); eq(x.aiRequests.n, 2);
  eq((await s.post('/v1/ai-draft', { monday: '2026-03-02', hours: 6 })).status, 400);
  for (const [status, stop, error, text] of [[401, '', '', /Schlüssel/], [400, '', 'Your credit balance is too low', /Guthaben/], [529, '', '', /ausgelastet/], [200, 'refusal', '', /vollständigen/]]) {
    Object.assign(ai, { status, stop, error });
    const f = await s.post('/v1/ai-draft', { monday, hours: 6 }); eq(f.status, 502); assert.match(f.data.message, text);
  }
  Object.assign(ai, { status: 200, stop: 'end_turn' });
  for (let i = 0; i < 4; i++) await s.post('/v1/ai-draft', { monday, hours: 6 });
  eq((await s.post('/v1/ai-draft', { monday, hours: 6 })).status, 429);
});
await test('Planen: anlegen, verschieben, löschen', async () => {
  const s = setup();
  const later = addDays(T, 3), body = { date: later, sport: 'run', name: ' Dauerlauf ', note: 'locker', dur: 2700, dist: 8000, fremd: 1 };
  let r = await s.post('/v1/plan', body); eq(r.status, 200);
  const found = () => r.data.summary.calendar.flatMap(w => w.days.flatMap(d => d.planned));
  const [p] = found(); assert.deepEqual([p.date, p.name, p.dur, p.dist, 'fremd' in p], [later, 'Dauerlauf', 2700, 8000, false]);
  r = await s.post('/v1/plan', { ...p, date: addDays(T, 5) }); assert.deepEqual(found().map(x => [x.id, x.date]), [[p.id, addDays(T, 5)]]);
  for (const bad of [{ ...body, sport: 'golf' }, { ...body, date: addDays(T, 120) }, { ...body, date: 'x' }, { ...body, id: 'gibtsnicht' }]) eq((await s.post('/v1/plan', bad)).status, 400);
  eq((await s.get('/v1/export')).data.plans.length, 1);
  r = await s.post('/v1/plan', { delete: p.id }); eq(found().length, 0); eq((await s.get('/v1/export')).data.plans.length, 0);
});
await test('Export ohne Zugangsdaten', async () => {
  const s = setup(); await s.get('/v1/summary'); await s.post('/v1/checkin', { feel: 3 }); await s.post('/v1/weight', { kg: 80 });
  const { data, text } = await s.get('/v1/export');
  eq(data.days.length, 120); eq(data.checkins.length, 1); eq(data.weights.length, 1);
  assert.ok(!text.includes('nur-ein-test') && !text.includes('erfunden') && !text.includes(s.garmin.lastToken()));
});
await test('Alles löschen', async () => {
  const s = setup(); await s.get('/v1/summary');
  eq((await s.post('/v1/delete-all', {})).status, 400); assert.ok(s.storage.map.size > 100);
  eq((await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' })).status, 200);
  assert.deepEqual([...s.storage.map], [['meta', { paused: true }]]);
  s.garmin.calls.length = 0; s.later(60); const r = await s.get('/v1/summary?force=1'); await s.cron();
  eq(s.garmin.calls.length, 0); eq(r.data.status.paused, true); eq(r.data.recovery.status, 'nodata');
  eq((await s.post('/v1/refetch', {})).data.summary.recovery.status, 'ok');
  // Löschen, während ein Abruf läuft: Der Abruf darf danach nichts mehr speichern.
  const p = setup({ garmin: { delay: 5 } }); const run = p.get('/v1/summary');
  await new Promise(r => setTimeout(r, 12)); await p.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); await run;
  assert.deepEqual([...p.storage.map.keys()], ['meta']);
});
await test('Neu laden und Rohdaten', async () => {
  const s = setup(); await s.get('/v1/summary'); eq((await s.post('/v1/refetch', {})).status, 429);
  s.later(5); s.garmin.calls.length = 0; eq((await s.post('/v1/refetch', {})).status, 200); assert.ok(s.garmin.calls.length > 30);
  s.garmin.fail = { '/hrv-service': 500 }; const { data } = await s.get('/v1/raw?days=7');
  eq(data.calls.filter(c => !c.ok).length, 2); eq(Object.keys(data.read.days).length, 7); eq(data.read.hr.max, 188);
  eq((await s.get('/v1/today')).data.date, T);
});
await test('Sommerzeit-Wechsel', async () => {
  for (const [iso, day] of [['2026-03-29T05:00:00Z', '2026-03-29'], ['2026-10-25T06:00:00Z', '2026-10-25'], ['2026-03-28T23:30:00Z', '2026-03-29'], ['2026-03-29T22:30:00Z', '2026-03-30']]) {
    const s = setup({ iso, garmin: { today: day } }); const { data } = await s.get('/v1/summary');
    eq(data.today, day); eq(data.recovery.status, 'ok'); eq(new Set(data.history.map(h => h.date)).size, 90); eq(data.history.at(-1).date, day);
  }
});
await test('Tolerantes Auslesen', () => {
  eq(N.normHrv([{ hrvSummary: { calendarDate: T, lastNightAvg: null, lastNightAverage: 51 } }])[T].hrv, 51);
  const s = N.normSleep({ dailySleepDTO: { calendarDate: T, totalSleepSeconds: 20000, sleepScore: 70, sleepStartTimestampGMT: 1, sleepEndTimestampGMT: 2 } })[T].sleep;
  eq(s.total, 20000); eq(s.score, 70); eq(s.local, false);
  eq('stress' in (N.normDaily([{ calendarDate: T, averageStressLevel: -1, restingHeartRate: 50 }], TZ)[T]), false);
  eq(N.normDaily([{ calendarDate: T, wellnessChronology: { endTimestampLocal: '2026-03-10T07:00:00.0' } }], TZ)[T].syncedUntil, Date.UTC(2026, 2, 10, 6));
  assert.deepEqual(N.normBattery([{ date: T, bodyBatteryValuesArray: [[1000, 'MEASURED', 45, 2]] }])[T].bbCurve, [[1000, 45]]);
  eq(N.normWeight([{ calendarDate: T, weight: 81250 }])[T].gKg, 81.3);
  for (const f of [N.normHrv, N.normSleep, N.normBattery, N.normWeight, N.normActivities, j => N.normDaily(j, TZ)]) for (const j of [null, undefined, [], {}, 'x', 5, [null]]) assert.deepEqual(f(j), {});
});
await test('docs/ ist eine genaue Kopie von app/', () => {
  const root = new URL('../../', import.meta.url);
  const files = dir => readdirSync(new URL(dir, root), { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => (f.parentPath + '/' + f.name).replaceAll('\\', '/').split(`/${dir}`)[1].replace(/^\/+/, '')).sort();
  if (!existsSync(new URL('app/index.html', root))) return;
  const a = files('app/'); assert.deepEqual(files('docs/').filter(f => f !== '.nojekyll'), a);
  for (const f of a) assert.ok(readFileSync(new URL('app/' + f, root)).equals(readFileSync(new URL('docs/' + f, root))), f + ' ist verschieden');
  // Die Offline-Liste muss jede Datei kennen.
  const sw = readFileSync(new URL('app/sw.js', root), 'utf8'); for (const f of a) if (!/^(sw\.js|_headers|.*\.txt)$/.test(f)) assert.ok(sw.includes(f), f + ' fehlt in sw.js');
});
console.log(`Server: ${ok} Prüfungen bestanden${process.exitCode ? ', es gibt FEHLER' : ''}`);
