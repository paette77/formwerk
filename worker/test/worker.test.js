// Start: node test/worker.test.js  –  nachgebauter Speicher, nachgebautes Garmin.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import * as Push from '../src/push.js';
import { fakePhone, fitZip, poolSwim, loop, PASSWORD, activity, setup, fakeAI } from './helpers.js';
import { addDays, localToUtc } from '../src/model.js';
import * as N from '../src/normalize.js';
import { chunks } from '../src/garmin.js';
import { intensity, conceptFor, styleHints } from '../src/session.js';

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
await test('Eigene Trainingsbereiche im Plan', async () => {
  const s = setup(), row = (name, from, level) => ({ name, from, level }), step = x => ({ part: 'main', sport: 'ride', repeat: 1, seconds: 600, meters: 0, rest: 0, text: '', ...x });
  const seven = { name: 'Geheimer Name', basis: 'thr', rows: [row('R', null, 1), row('G', 56, 2), row('T', 80, 3), row('S', 91, 4), row('V', 106, 5), row('A', 121, 5)] };
  eq((await s.call('PUT', '/v1/profile', { perf: { ftp: 200 }, areas: { ftp: seven } })).status, 200); eq((await s.call('PUT', '/v1/profile', { areas: { ftp: { ...seven, rows: [] } } })).status, 400);
  const r = await s.post('/v1/plan', { build: true, date: T, sport: 'ride', name: 'Test', steps: [step({ zone: 5, area: 'ftp:6' }), step({ zone: 5 }), step({ pct: [78, 78] }), step({ zone: 2, area: 'css:1' }), step({ zone: 2, area: 'ftp:6' })] }); eq(r.status, 200);
  const steps = async () => (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days).flatMap(d => d.planned).find(p => p.name === 'Test').steps; let l = await steps();
  assert.deepEqual(l.map(x => x.label), ['A', 'V bis A', 'G', 'G', 'G']); eq(l[0].targets[0].from, 242); eq(l[1].targets[0].from, 212); eq(l[2].zone, 2); eq(l[3].area, undefined);
  eq((await s.post('/v1/plan', { build: true, date: T, sport: 'ride', name: 'Serie', steps: [step({ repeat: 4, rest: 300, pct: [88, 94], restPct: [60, 50] }), step({ rest: 300, restPct: [50, 60] })] })).status, 200);
  const serie = (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days).flatMap(d => d.planned).find(p => p.name === 'Serie').steps; assert.deepEqual(serie[0].restPct, [50, 60]); eq(serie[0].restTargets[0].from, 100); eq(serie[1].restPct, undefined);
  await s.call('PUT', '/v1/profile', { areas: { ftp: null } }); l = await steps(); eq(l[0].label, undefined); eq(l[0].targets[0].from, 212); // ohne eigene Bereiche gilt die Stufe
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.ok(!JSON.stringify([...s.storage.map]).includes('Geheimer Name'));
});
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
const person = (s, mail) => { const b = browser(s); b.pass = password => b.call('POST', '/v1/login', { mail, password }); b.ask = () => b.call('POST', '/v1/login-code', { mail }); b.code = code => b.call('POST', '/v1/login', { mail, code }); return b; };
const codeIn = m => /Dein Code: (\d{6})/.exec(m.text)[1], settled = () => new Promise(r => setTimeout(r, 30)), wrongCode = c => (c === '000000' ? '000001' : '000000');
const GOOD = 'ein-langes-Testpasswort';
await test('Konten: Jeder sieht nur seine eigenen Daten', async () => {
  const s = setup(); s.mailOn(); s.env.ANTHROPIC_API_KEY = 'erfunden-ki'; const own = browser(s); await own.login(); await own.call('POST', '/v1/weight', { kg: 80 }); await own.call('GET', '/v1/summary');
  const store = await s.addAccount('anna@example.test'), anna = person(s, 'Anna@Example.test '); eq((await anna.ask()).status, 200); await settled();
  eq((await anna.code(codeIn(s.mails[0]))).status, 200); assert.match(anna.set, /^__Host-formwerk=[0-9a-f]{64}\.[0-9a-f]{64}; Path=\/; .*HttpOnly; SameSite=Strict$/);
  const calls = s.garmin.calls.length, sum = await anna.call('GET', '/v1/summary?force=1'); eq(sum.status, 200);
  eq(s.garmin.calls.length, calls, 'nie Garmin-Daten des Besitzers'); eq(sum.data.status.garminKey, false); eq(sum.data.status.aiKey, false); eq(sum.data.status.owner, false);
  eq((await anna.call('POST', '/v1/refetch', {})).status, 409); eq((await anna.call('POST', '/v1/ai-draft', {})).status, 409);
  assert.deepEqual((await anna.call('GET', '/v1/weight')).data.weights, []); await anna.call('POST', '/v1/weight', { kg: 60 });
  eq((await own.call('GET', '/v1/weight')).data.weights[0].kg, 80); eq((await anna.call('GET', '/v1/weight')).data.weights[0].kg, 60);
  const a = (await anna.call('GET', '/v1/export')).data, o = (await own.call('GET', '/v1/export')).data;
  eq(a.account.mail, 'anna@example.test'); eq(a.days.length, 0); assert.ok(o.days.length > 50); assert.ok(!JSON.stringify(o).includes('anna')); assert.ok(!JSON.stringify(a).includes('pass":{'));
  // Kennungen und Schlüssel lassen sich nicht mischen
  const [id, token] = anna.cookie.split('=')[1].split('.'), mine = own.cookie.split('=')[1], ownId = s.store.ctx.id.toString(), use = async c => { const x = browser(s); x.cookie = '__Host-formwerk=' + c; return (await x.call('GET', '/v1/weight')).status; };
  eq(await use(`${id}.${token}`), 200); eq(await use(mine), 200); eq(await use(`${ownId}.${mine}`), 200); // derselbe Speicher, derselbe Schlüssel
  for (const c of [token, `${ownId}.${token}`, `${id}.${mine}`, `${'c'.repeat(64)}.${token}`, `${id}.${'0'.repeat(64)}`, id]) eq(await use(c), 401, c.slice(0, 8));
  eq((await anna.call('GET', '/v1/weight', null, { Authorization: 'Bearer falsch' })).status, 401);
  // Das App-Passwort öffnet auch direkt keinen fremden Speicher, interne Wege sind von außen zu
  eq((await store.fetch(new Request(SITE + '/v1/weight', { headers: { Authorization: 'Bearer ' + PASSWORD } }))).status, 401);
  eq((await store.fetch(new Request(SITE + '/v1/login', { method: 'POST', body: JSON.stringify({ password: PASSWORD }) }))).status, 401);
  for (const p of ['/session', '/v1/session', '/create', '/act', '/ids', '/v1/ids']) eq((await anna.call('POST', p, {})).status, 404, p);
  // Löschen trifft nur das eigene Konto, auch in der Kontenliste
  eq((await anna.call('POST', '/v1/delete-all', { confirm: 'ALLES LÖSCHEN' })).status, 200); eq(store.db.map.size, 0); assert.ok(![...s.book.db.map.keys()].some(k => k.startsWith('k:') || k.startsWith('m:')));
  eq((await own.call('GET', '/v1/weight')).data.weights[0].kg, 80); s.later(2); await anna.ask(); await settled(); eq(s.mails.length, 1);
});
await test('Konten: Codes gelten einmal, kurz und nicht für fremde Zwecke', async () => {
  const s = setup(), anna = person(s, 'anna@example.test'), none = person(s, 'niemand@example.test'); await s.addAccount('anna@example.test');
  eq((await anna.call('GET', '/v1/login-options')).data.mail, false); eq((await anna.ask()).status, 409); s.mailOn(); eq((await anna.call('GET', '/v1/login-options')).data.mail, true);
  const a = await anna.ask(), n = await none.ask(); await settled(); assert.deepEqual([a.status, a.data], [n.status, n.data]); eq(s.mails.length, 1); eq(s.mails[0].to, 'anna@example.test'); assert.ok(!/\d{6}/.test(s.mails[0].subject));
  const code = codeIn(s.mails[0]); assert.ok(!JSON.stringify([...s.book.db.map]).includes(code));
  const x = await anna.code(wrongCode(code)), y = await none.code(code); assert.deepEqual([x.status, x.data], [y.status, y.data]); eq(x.status, 401);
  eq((await anna.code(code)).status, 200); eq((await anna.code(code)).status, 401); // nur einmal
  await anna.ask(); await settled(); eq(s.mails.length, 1); // höchstens einer je Minute
  s.later(2); await anna.ask(); await settled(); const two = codeIn(s.mails[1]); s.later(11); eq((await anna.code(two)).status, 401); // abgelaufen
  await anna.ask(); await settled(); const three = codeIn(s.mails[2]); await Promise.all(Array.from({ length: 5 }, () => anna.code(wrongCode(three)))); eq((await anna.code(three)).status, 401); // fünf Versuche
  s.later(2); await anna.ask(); s.later(2); await anna.ask(); s.later(2); await anna.ask(); await settled(); eq(s.mails.length, 5); // fünf je Stunde
  eq((await anna.call('POST', '/v1/login-code', { mail: 'anna@example.test' }, { Origin: 'https://boese.test' })).status, 403);
  const before = anna.cookie; eq((await anna.call('GET', '/v1/account')).data.mail, 'anna@example.test'); s.later(61); anna.cookie = before;
  eq((await anna.call('POST', '/v1/account', { action: 'proof-code' })).status, 200); eq((await anna.code(codeIn(s.mails[5]))).status, 401); // Code zum Ausweisen ist keine Anmeldung
  s.later(1500); await s.pushCron(); assert.ok(![...s.book.db.map.keys()].some(k => /^[cnf]:/.test(k))); // Abgelaufenes ist weg
});
await test('Konten: Passwort festlegen, Sperre, andere Geräte abmelden', async () => {
  const s = setup(); s.mailOn(); const store = await s.addAccount('anna@example.test'), a = person(s, 'anna@example.test'), b = person(s, 'anna@example.test');
  eq((await a.pass(GOOD)).status, 401); eq((await a.pass('')).status, 401); s.later(2); // ohne Passwort kein Zugang damit
  await a.ask(); await settled(); await a.code(codeIn(s.mails[0])); s.later(2); await b.ask(); await settled(); await b.code(codeIn(s.mails[1]));
  const set = body => a.call('POST', '/v1/account', { action: 'password', password: GOOD, ...body });
  eq((await set({})).status, 400); eq((await set({ proof: PASSWORD })).status, 400); eq((await set({ proofCode: '123' })).status, 400);
  s.later(2); await a.call('POST', '/v1/account', { action: 'proof-code' }); const c = codeIn(s.mails[2]);
  for (const password of ['kurz', 'aaaaaaaaaaaaaa', 'x'.repeat(201)]) eq((await set({ proofCode: c, password })).status, 400);
  const r = await set({ proofCode: c }); eq(r.status, 200); eq(r.data.account.password, true); assert.ok(!JSON.stringify([...s.book.db.map]).includes(GOOD)); await settled(); assert.match(s.mails.at(-1).text, /Passwort deines Kontos wurde geändert/);
  eq((await a.call('GET', '/v1/ping')).status, 200); eq((await b.call('GET', '/v1/ping')).status, 401); // das andere Gerät ist abgemeldet
  eq((await b.pass(GOOD)).status, 200); const wrong = await b.pass('falsch-falsch-falsch'), none = await person(s, 'niemand@example.test').pass('falsch-falsch-falsch'); assert.deepEqual([wrong.status, wrong.data], [none.status, none.data]);
  await Promise.all(Array.from({ length: 15 }, (_, i) => b.pass('geraten-geraten-' + i))); eq((await b.pass(GOOD)).status, 401); eq((await a.call('GET', '/v1/ping')).status, 200); s.later(16); eq((await b.pass(GOOD)).status, 200);
  await b.ask(); eq((await a.call('POST', '/v1/account', { action: 'no-password', proof: GOOD })).status, 200); eq((await b.pass(GOOD)).status, 401);
  eq(store.owner, false); eq(s.store.owner, true);
});
await test('Konten: Besitzer mit App-Passwort und E-Mail-Adresse', async () => {
  const s = setup(), b = browser(s); await b.login(); const act = body => b.call('POST', '/v1/account', body);
  assert.deepEqual((await b.call('GET', '/v1/account')).data, { owner: true, mail: null, verified: false, password: false, plus: false, created: null, mailReady: false });
  eq((await act({ action: 'password', password: GOOD, proof: PASSWORD })).status, 400); eq((await act({ action: 'mail', mail: 'quatsch', proof: PASSWORD })).status, 400); eq((await act({ action: 'mail', mail: 'ich@example.test', proof: 'falsch' })).status, 400); eq((await act({ action: 'mail', mail: 'ich@example.test' })).status, 400);
  let r = await act({ action: 'mail', mail: 'Ich@example.test', proof: PASSWORD }); eq(r.status, 200); eq(r.data.account.verified, false);
  eq((await act({ action: 'password', password: GOOD, proof: PASSWORD })).status, 200);
  const me = person(s, 'ich@example.test'); eq((await me.pass(GOOD)).status, 200); assert.match(me.set, /^__Host-formwerk=[0-9a-f]{64};/); eq((await me.call('GET', '/v1/summary')).data.status.owner, true);
  // Mit E-Mail-Versand: Eine nicht bestätigte Adresse bekommt keinen Code zum Anmelden
  s.mailOn(); await me.ask(); await settled(); eq(s.mails.length, 0);
  r = await act({ action: 'mail', mail: 'ich@example.test', proof: GOOD }); eq(r.data.sent, true); eq((await act({ action: 'mail-confirm', code: codeIn(s.mails[0]) })).status, 200); eq((await b.call('GET', '/v1/account')).data.verified, true);
  // Neue Adresse erst nach dem Code, fremde Adresse nie
  await s.addAccount('anna@example.test'); s.later(2); eq((await act({ action: 'mail', mail: 'anna@example.test', proof: GOOD })).data.sent, true); eq(s.mails.length, 1);
  await act({ action: 'mail', mail: 'neu@example.test', proof: PASSWORD }); eq(s.mails.at(-1).to, 'neu@example.test'); eq((await b.call('GET', '/v1/account')).data.mail, 'ich@example.test');
  await act({ action: 'mail-confirm', code: codeIn(s.mails.at(-1)) }); await settled(); eq((await b.call('GET', '/v1/account')).data.mail, 'neu@example.test'); eq(s.mails.at(-1).to, 'ich@example.test'); eq((await me.pass(GOOD)).status, 401);
  // Alles löschen nimmt auch die Zugangsdaten mit, das App-Passwort gilt weiter
  eq((await act({ action: 'x' })).status, 400); eq((await b.call('POST', '/v1/delete-all', { confirm: 'ALLES LÖSCHEN' })).status, 200); assert.ok(!JSON.stringify([...s.book.db.map]).includes('neu@')); eq((await b.login()).status, 200);
});
await test('Konten: Mitteilungen für alle, ein Fehler hält niemanden auf', async () => {
  const s = setup(), ran = [], a = await s.addAccount('anna@example.test'), c = await s.addAccount('carl@example.test'); a.pushDue = async () => { throw new Error('kaputt'); }; c.pushDue = async () => { ran.push('carl'); }; s.store.pushDue = async () => { ran.push('besitzer'); };
  const log = console.error; console.error = () => {}; await s.pushCron(); console.error = log; assert.deepEqual(ran.sort(), ['besitzer', 'carl']);
  const before = s.garmin.calls.length; a.refresh = c.refresh = () => { throw new Error('nie'); }; await s.cron(); assert.ok(s.garmin.calls.length > before);
});
await test('Konten: E-Mail-Fehler protokolliert keine Adresse, zu viele Versuche je Anschluss', async () => {
  const s = setup(), lines = [], log = console.error; s.mailOn(); s.mailbox.fail = true; await s.addAccount('anna@example.test'); const b = person(s, 'anna@example.test');
  console.error = (...x) => lines.push(x.join(' ')); eq((await b.ask()).status, 200); await settled(); console.error = log; eq(lines.length, 1); assert.ok(!lines[0].includes('@'));
  const from = ip => b.call('POST', '/v1/login-code', { mail: 'x@example.test' }, { 'CF-Connecting-IP': ip }); for (let i = 0; i < 30; i++) await from('2001:db8:1:2::' + i);
  eq((await from('2001:db8:1:2::ffff')).status, 429); eq((await from('203.0.113.5')).status, 200); s.later(11); eq((await from('2001:db8:1:2::1')).status, 200); assert.ok(!JSON.stringify([...s.book.db.map]).includes('2001'));
});
await test('Cloudflare erlaubt in index.js nur Klassen und Handler als Export', async () => {
  assert.deepEqual(Object.keys(await import('../src/index.js')).sort(), ['Accounts', 'Store', 'default']);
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
const FIVE = { energy: 4, sleep: 4, muscles: 4, calm: 4, drive: 4 };
await test('Morgen-Check mit fünf Fragen', async () => {
  const s = setup(); await s.get('/v1/summary');
  const { checkin: c, summary } = (await s.post('/v1/checkin', { scales: { ...FIVE, energy: 5, calm: 2, fremd: 9 }, health: 'weak', note: ' x '.repeat(200), pain: { nacken: 2, fuss: 5, unsinn: 3 } })).data;
  assert.deepEqual(c.scales, { ...FIVE, energy: 5, calm: 2 }); assert.deepEqual([c.feel, c.stress, c.sick, c.health], [3, true, false, 'weak']); assert.ok(c.note.length <= 300); assert.deepEqual(c.pain, { nacken: 2, fuss: 5 });
  assert.deepEqual(c.yesterday, []); const past = (await s.post('/v1/checkin', { scales: FIVE, yesterday: ['nap', 'late', 'late', 'fremd', 5], alc: true })).data;
  assert.deepEqual([past.checkin.yesterday, past.checkin.alc], [['late', 'nap'], true]); eq(past.summary.adapt.level, 0); // ändert den Plan nie
  assert.deepEqual((await s.post('/v1/checkin', { scales: FIVE, yesterday: 'late' })).data.checkin.yesterday, []);
  const neu = (await s.post('/v1/checkin', { scales: FIVE, past: 2, yesterday: ['boots', 'late', 'coffee'] })).data.checkin; assert.deepEqual([neu.past, neu.yesterday], [2, ['coffee', 'boots']]); eq(past.checkin.past, undefined);
  eq(summary.history.at(-1).check, 19); eq(summary.history.at(-2).check, null);
  for (const scales of [{ energy: 3 }, { ...FIVE, sleep: 0 }, { ...FIVE, sleep: 2.5 }, { ...FIVE, drive: '' }]) eq((await s.post('/v1/checkin', { scales })).status, 400);
  // Alte Einträge und alte App bleiben gültig
  await s.storage.put('c:' + addDays(T, -1), { date: addDays(T, -1), sore: {}, pain: {}, feel: 1, alc: false, stress: false, sick: false, sleepEst: null });
  eq((await s.get('/v1/summary')).status, 200); eq((await s.post('/v1/checkin', { feel: 3 })).data.checkin.feel, 3);
  eq((await s.post('/v1/checkin', { scales: FIVE, health: 'sick' })).data.summary.recommendation.title, 'Krank – Pause');
});
await test('Plan an die Erholung anpassen', async () => {
  const s = setup(); await s.get('/v1/summary');
  const run = (zone, seconds) => [{ part: 'main', sport: 'run', repeat: 1, seconds, meters: 0, zone, rest: 0, text: '' }];
  const put = p => s.storage.put('p:' + p.id, { name: 'Tempolauf', note: 'geheim', dur: 3600, dist: 0, sport: 'run', date: T, created: 1, steps: run(4, 3600), ...p });
  await put({ id: 'a', ai: true });
  const act = (action, id = 'a') => s.post('/v1/adapt', { id, action }), A = async () => (await s.get('/v1/summary')).data.adapt;
  let a = await A(); eq(a.level, 0); assert.deepEqual(a.units[0].options, []); eq((await act('light')).status, 400); eq((await act('keep')).status, 400);
  // Ein Anzeichen ändert nichts
  a = (await s.post('/v1/checkin', { scales: { ...FIVE, energy: 1 } })).data.summary.adapt; assert.deepEqual([a.level, a.units[0].options.length, a.signs.join()], [1, 0, 'feel']);
  // Zwei Anzeichen: leichter oder verschieben
  await s.post('/v1/checkin', { date: addDays(T, -1), scales: { ...FIVE, sleep: 2 } });
  a = (await s.post('/v1/checkin', { scales: { ...FIVE, energy: 1, sleep: 1 } })).data.summary.adapt;
  assert.deepEqual([a.level, a.units[0].options.map(o => o.action).join()], [2, 'light,move']); assert.ok(a.units[0].options[1].date > T);
  // Behalten, wieder zeigen, übernehmen
  a = (await act('keep')).data.summary.adapt; assert.deepEqual([a.units[0].kept, a.units[0].options.length], [true, 0]);
  a = (await act('undo')).data.summary.adapt; eq(a.units[0].options.length, 2);
  const res = (await act('light')).data.summary, day = res.calendar.flatMap(w => w.days).find(d => d.date === T);
  assert.deepEqual([day.planned[0].dur, day.planned[0].orig.name, day.planned[0].orig.dur], [3000, 'Tempolauf', 3600]); assert.ok(day.planned[0].adapt.reasons.length === 2); eq(res.adapt.units[0].options.length, 0);
  assert.ok(!JSON.stringify(s.storage.map.get('p:a')).includes('targets'));
  // Krank geht auch nach dem Anpassen vor, Ruhetag zählt nicht zur Woche, Original kommt genau zurück
  a = (await s.post('/v1/checkin', { scales: FIVE, health: 'sick' })).data.summary.adapt; assert.deepEqual(a.units[0].options, [{ action: 'rest' }]);
  const off = (await act('rest')).data.summary, w = off.calendar.find(x => x.days.some(d => d.date === T)); eq(w.planTotal, 0); eq(w.days.find(d => d.date === T).planned[0].off, true); eq(off.adapt.units.length, 0);
  assert.ok(JSON.stringify((await s.get('/v1/export')).data.plans).includes('orig'));
  await act('undo'); assert.deepEqual(s.storage.map.get('p:a'), { name: 'Tempolauf', note: 'geheim', dur: 3600, dist: 0, sport: 'run', date: T, created: 1, steps: run(4, 3600), id: 'a', ai: true });
  // Verschieben und danach von Hand ändern: Original bleibt
  await s.post('/v1/checkin', { scales: { ...FIVE, energy: 1, sleep: 1 } }); await act('move');
  const moved = s.storage.map.get('p:a'); assert.ok(moved.date > T); await s.post('/v1/plan', { ...moved, dur: 1800 }); eq(s.storage.map.get('p:a').orig.date, T);
  // Schmerz unter 4: nur ein Hinweis. Ab 4: Pause
  await put({ id: 'b' }); a = (await s.post('/v1/checkin', { scales: FIVE, pain: { knie: 2 } })).data.summary.adapt; eq(a.units.find(u => u.id === 'b').options.length, 0); assert.match(a.notes[0], /Knie.*Laufen/);
  a = (await s.post('/v1/checkin', { scales: FIVE, pain: { knie: 4 } })).data.summary.adapt; eq(a.level, 4);
  // Am Wettkampftag kein Vorschlag aus den Anzeichen
  await s.post('/v1/checkin', { scales: { ...FIVE, energy: 1, sleep: 1 } }); await s.post('/v1/race', { date: T, type: 'sprint', name: 'Rennen' }); eq((await A()).units.find(u => u.id === 'b').options.length, 0);
  for (const b of [{}, { id: 'gibtsnicht', action: 'rest' }, { id: 'b', action: 'quatsch' }]) eq((await s.post('/v1/adapt', b)).status, 400);
});
await test('Belastungssteuerung', async () => {
  const acts = Array.from({ length: 40 }, (_, i) => activity(i + 1, addDays(T, -1 - i), '06:00', 'running', 50, { distance: 8000 })), s = setup({ garmin: { acts } }), sum = async () => (await s.get('/v1/summary')).data;
  let d = await sum(), g = d.load.guide; assert.ok(g.limit > 20 && g.limit < 100); assert.deepEqual([g.plan, g.state, g.unknown], [null, 'ok', 0]); assert.ok('pct' in d.sleep.ring); eq(g.calc, undefined);
  await s.storage.put('p:x', { id: 'x', created: 1, date: T, sport: 'run', name: 'Lang', note: '', dur: 14400, dist: 30000 });
  d = await sum(); eq(d.load.guide.state, 'over'); const u = d.adapt.units[0]; eq(u.cause, 'load'); assert.ok(u.options.some(o => o.action === 'cut')); assert.match(d.adapt.notes.join(), /30,0 km.*8,0 km/); assert.equal(s.storage.map.get('p:x').dur, 14400); // nur ein Vorschlag
  const r = (await s.post('/v1/adapt', { id: 'x', action: 'cut' })).data.summary; assert.ok(r.load.guide.state !== 'over'); const p = s.storage.map.get('p:x'); assert.deepEqual([p.orig.dur, p.orig.dist, p.adapt.kind], [14400, 30000, 'cut']); assert.ok(p.dur < 14400 && p.dist < 30000);
  await s.post('/v1/adapt', { id: 'x', action: 'undo' }); eq(s.storage.map.get('p:x').dur, 14400);
  // Krank: heute keine Belastung, Wettkampftag: keine Grenze
  eq((await s.post('/v1/checkin', { scales: FIVE, health: 'sick' })).data.summary.load.guide.limit, 0); await s.post('/v1/checkin', { scales: FIVE }); await s.post('/v1/race', { date: T, type: 'sprint', name: 'Rennen' }); d = await sum(); assert.deepEqual([d.load.guide.limit, d.load.guide.why, d.adapt.units[0].options.length], [null, 'race', 0]);
  const x = await s.get('/v1/export'); assert.ok(!x.text.includes('"guide"'));
  eq((await setup({ garmin: { nights: 10, acts: [] } }).get('/v1/summary')).data.load.guide.why, 'data');
});
await test('Volle Woche ändert Grenze und Plan nicht', async () => {
  const acts = Array.from({ length: 40 }, (_, i) => activity(i + 1, addDays(T, -1 - i), '06:00', 'running', i < 6 ? 110 : 50, { distance: 8000 })), s = setup({ garmin: { acts } });
  await s.get('/v1/summary'); await s.storage.put('p:y', { id: 'y', created: 1, date: addDays(T, 2), sport: 'ride', name: 'Riesig', note: '', dur: 64800, dist: 0 });
  const d = (await s.get('/v1/summary')).data; assert.deepEqual([d.load.guide.why, d.load.guide.week.state, d.adapt.units.length, d.adapt.week, d.draftLoad], ['day', 'over', 0, undefined, undefined]); eq((await s.post('/v1/adapt', { id: 'y', action: 'cut' })).status, 400);
});
await test('Anstrengung und Befinden vom Garmin-Gerät', async () => {
  const s = setup({ garmin: { acts: [activity(1, T, '06:00', 'running', 60), activity(2, addDays(T, -1), '06:00', 'running', 60)], files: { 1: fitZip(loop({ sec: 3600, speed: () => 3, hr: () => 135 }), { rpe: 80, feel: 25 }), 2: fitZip(loop({ sec: 3600, speed: () => 3, hr: () => 135 })) } } });
  const find = (d, id) => d.calendar.flatMap(w => w.days).flatMap(x => x.units).find(x => x.id === id), of = u => [u.rpe, u.device.rpe, u.feel];
  await s.get('/v1/summary'); await s.storage.put('p:a', { id: 'a', date: T, sport: 'run', name: 'Lauf', note: '', dur: 3600, dist: 0, created: 1, steps: [{ part: 'main', sport: 'run', repeat: 1, seconds: 3600, meters: 0, zone: 2, rest: 0, text: '' }] });
  await s.alarm(); let d = (await s.get('/v1/summary')).data; assert.deepEqual(of(find(d, 'g1')), [8, true, 2]); eq(find(d, 'g1').check.felt, true); assert.deepEqual(of(find(d, 'g2')), [null, false, null]); assert.ok(!s.storage.map.has('e:g1'));
  d = (await s.post('/v1/rating', { id: 'g1', rpe: 3 })).data.summary; assert.deepEqual(of(find(d, 'g1')), [3, false, 2]); // eigene Angabe geht vor
  // Befinden selbst eintragen, auch allein und ohne Werte vom Gerät
  d = (await s.post('/v1/rating', { id: 'g1', feel: 5 })).data.summary; let u = find(d, 'g1'); assert.deepEqual([u.rpe, u.feel, u.device], [3, 5, { rpe: false, feel: false }]);
  d = (await s.post('/v1/rating', { id: 'g2', rpe: null, feel: 4 })).data.summary; u = find(d, 'g2'); assert.deepEqual([u.rpe, u.feel, u.own], [null, 4, true]); assert.deepEqual(s.storage.map.get('e:g2'), { id: 'g2', date: addDays(T, -1), feel: 4 });
  for (const b of [{ feel: 0 }, { feel: 6 }, { feel: 2.5 }, { feel: '' }, { rpe: 5, feel: 9 }]) eq((await s.post('/v1/rating', { id: 'g2', ...b })).status, 400, JSON.stringify(b));
  d = (await s.post('/v1/rating', { id: 'g2', rpe: null, feel: null })).data.summary; u = find(d, 'g2'); assert.deepEqual([u.rpe, u.feel, u.own], [null, null, false]); assert.ok(!s.storage.map.has('e:g2'));
  d = (await s.post('/v1/rating', { id: 'g1', rpe: 3, feel: null })).data.summary; u = find(d, 'g1'); assert.deepEqual([u.rpe, u.feel, u.device], [3, 2, { rpe: false, feel: true }]);
  const h = `h:${T}:1`; await s.storage.put(h, { ...s.storage.map.get(h), v: 3 }); await s.alarm(); assert.deepEqual(of(find((await s.get('/v1/summary')).data, 'g1')), [3, false, 2]); // auch nach neuem Einlesen
  d = (await s.post('/v1/rating', { id: 'g1', rpe: null })).data.summary; assert.deepEqual(of(find(d, 'g1')), [8, true, 2]);
  const x = (await s.get('/v1/export')).data.files.find(f => f.id === '1'); assert.deepEqual([x.rpe, x.feel], [8, 2]);
  const ai = fakeAI(s); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } }); eq((await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 })).status, 200);
  const sent = JSON.stringify(ai.calls[0].body.messages); for (const t of ['rpe', 'feel', 'nstrengung', 'efinden', 'device']) assert.ok(!sent.includes(t), t);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Räder: automatisch und von Hand', async () => {
  const day = i => addDays(T, -i), s = setup({ garmin: { acts: [activity(1, T, '06:00', 'road_biking', 15), activity(2, day(1), '06:00', 'gravel_cycling', 15), activity(3, day(2), '06:00', 'running', 15), activity(4, day(3), '06:00', 'indoor_cycling', 15)] } });
  const post = async (p, b) => { const r = await s.post(p, b); return r.data.summary; }, bike = (d, id) => d.calendar.flatMap(w => w.days).flatMap(x => x.units).find(x => x.id === id).bike;
  let d = (await s.get('/v1/summary')).data; assert.deepEqual(d.bikes, []); assert.deepEqual(bike(d, 'g1'), { id: '', auto: '', own: false }); eq(bike(d, 'g3'), undefined);
  d = await post('/v1/bikes', { name: ' Rennrad ', kinds: ['road', 'indoor', 'quatsch'] }); const r = d.bikes[0].id; assert.deepEqual(d.bikes, [{ id: r, name: 'Rennrad', kinds: ['road', 'indoor'] }]);
  d = await post('/v1/bikes', { name: 'Gravelrad', kinds: ['gravel', 'indoor'] }); const g = d.bikes[1].id; assert.deepEqual(d.bikes[0].kinds, ['road']); assert.deepEqual(['g1', 'g2', 'g4'].map(i => bike(d, i).id), [r, g, g]);
  for (const b of [{}, { name: '  ' }, { name: 'rennrad' }, { id: 'fremd', name: 'X' }, { delete: 'fremd' }]) eq((await s.post('/v1/bikes', b)).status, 400, JSON.stringify(b));
  d = await post('/v1/unit-bike', { id: 'g1', bike: g }); assert.deepEqual(bike(d, 'g1'), { id: g, auto: r, own: true }); assert.deepEqual(s.storage.map.get('b:g1'), { id: 'g1', date: T, bike: g });
  d = await post('/v1/unit-bike', { id: 'g2', bike: '' }); assert.deepEqual(bike(d, 'g2'), { id: '', auto: g, own: true }); d = await post('/v1/unit-bike', { id: 'g2', bike: null }); assert.deepEqual(bike(d, 'g2'), { id: g, auto: g, own: false });
  for (const b of [{ id: 'g3', bike: r }, { id: 'g99', bike: r }, { id: 'g1', bike: 'fremd' }, { id: 'g1' }, { id: 'g1', bike: 5 }]) eq((await s.post('/v1/unit-bike', b)).status, 400, JSON.stringify(b));
  d = await post('/v1/bikes', { id: r, name: 'Rennrad neu', kinds: ['road'] }); eq(d.bikes[0].name, 'Rennrad neu'); eq(d.bikes.length, 2);
  let x = (await s.get('/v1/export')).data; eq(x.bikes.length, 2); assert.deepEqual(x.bikeChoices, [{ id: 'g1', date: T, bike: g }]);
  const ai = fakeAI(s); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } }); eq((await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 })).status, 200); const sent = JSON.stringify(ai.calls[0].body.messages); for (const t of ['Rennrad', 'Gravel', 'bike']) assert.ok(!sent.includes(t), t);
  d = await post('/v1/bikes', { delete: g }); assert.deepEqual(bike(d, 'g1'), { id: r, auto: r, own: false }); assert.ok(!s.storage.map.has('b:g1')); assert.ok(!s.garmin.calls.some(c => c.includes('gear')));
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Trainingsanalyse und Anstrengung', async () => {
  const s = setup({ garmin: { acts: [activity(1, T, '06:00', 'running', 60), activity(2, addDays(T, -1), '18:00', 'strength_training', 50)] } }); await s.get('/v1/summary');
  await s.storage.put('p:a', { id: 'a', date: T, sport: 'run', name: 'Dauerlauf', note: '', dur: 3600, dist: 0, created: 1, steps: [{ part: 'main', sport: 'run', repeat: 1, seconds: 3600, meters: 0, zone: 2, rest: 0, text: '' }] });
  const units = d => d.calendar.flatMap(w => w.days).flatMap(x => x.units), get = async () => (await s.get('/v1/summary')).data;
  let d = await get(), u = units(d).find(x => x.id === 'g1'); assert.deepEqual([u.check.time, u.check.effort, u.check.doneHard, u.rpe], ['ok', 'harder', 40, null]); eq(d.analysis.weeks.at(-1).easy, 60); eq(d.analysis.weeks.at(-1).plan, 100);
  d = (await s.post('/v1/rating', { id: 'g1', rpe: 8 })).data.summary; u = units(d).find(x => x.id === 'g1'); assert.deepEqual([u.rpe, u.check.felt], [8, true]);
  assert.deepEqual(s.storage.map.get('e:g1'), { id: 'g1', date: T, rpe: 8 }); assert.deepEqual((await s.get('/v1/export')).data.ratings, [{ id: 'g1', date: T, rpe: 8 }]);
  for (const b of [{}, { id: 'g99', rpe: 5 }, { id: 'g1', rpe: 0 }, { id: 'g1', rpe: 11 }, { id: 'g1', rpe: 5.5 }, { id: 'g1', rpe: '' }, { id: 'g1' }]) eq((await s.post('/v1/rating', b)).status, 400, JSON.stringify(b));
  // Angabe zu einer Einheit aus der Trainings-App bleibt, wenn später die Uhr dieselbe Einheit liefert
  const start = localToUtc(addDays(T, -1), '18:00', TZ); await s.storage.put('e:sx1', { id: 'sx1', date: addDays(T, -1), rpe: 6 });
  await s.post('/v1/sessions', { sessions: [{ id: 'x1', date: addDays(T, -1), start, end: start + 3000000, name: 'Kraft', sig: '1', exercises: [{ id: 'b', name: 'Bank', muscles: { primary: ['chest'], secondary: [] }, sets: [{ reps: 8, kg: 60, rir: 1 }] }] }] });
  eq(units(await get()).find(x => x.id === 'g2').rpe, 6); eq(units(await get()).some(x => x.id === 'sx1'), false);
  await s.storage.put('e:alt', { id: 'alt', date: addDays(T, -500), rpe: 3 }); eq(units((await s.post('/v1/rating', { id: 'g1', rpe: null })).data.summary).find(x => x.id === 'g1').rpe, null); assert.ok(!s.storage.map.has('e:g1') && !s.storage.map.has('e:alt'));
  // Die Analyse verändert den Plan nicht, die KI erfährt nichts davon, Löschen entfernt alles
  assert.ok(!('check' in s.storage.map.get('p:a'))); const ai = fakeAI(s); await s.post('/v1/rating', { id: 'g1', rpe: 8 });
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } }); eq((await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 })).status, 200);
  const sent = JSON.stringify(ai.calls[0].body.messages); for (const t of ['rpe', 'nstrengung', 'analysis', 'doneHard', 'intensiver', 'habits']) assert.ok(!sent.includes(t), t);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Fortschritt: gerechnet, nicht gespeichert', async () => {
  const s = setup({ garmin: { acts: [activity(1, addDays(T, -1), '07:00', 'running', 60)] } }); await s.get('/v1/summary'); const before = [...s.storage.map.keys()].length, get = q => s.get('/v1/progress' + q); let r = await get('');
  eq(r.status, 200); eq(r.data.range, 'q'); eq(r.data.first, addDays(T, -119)); eq(r.data.sports.run.n, 1); assert.ok(r.data.sports.run.load > 0); assert.ok(r.data.rest.sleep > 0 && r.data.rest.hrv > 0 && r.data.rest.rhr > 0);
  r = await get(`?range=m&day=${addDays(T, -30)}`); eq(r.data.running, false); assert.ok(r.data.before); r = await get(`?range=c&from=${addDays(T, -5)}&to=${T}`); eq(r.data.parts.length, 6); eq(r.data.sports.run.n, 1);
  for (const q of [`?range=c&from=${T}&to=${addDays(T, -1)}`, `?range=c&from=${addDays(T, -800)}&to=${T}`, `?range=m&day=${addDays(T, 1)}`, '?range=c&from=quatsch']) eq((await get(q)).status, 400);
  eq((await get('?range=zz')).data.range, 'q'); eq([...s.storage.map.keys()].length, before); eq((await s.call('GET', '/v1/progress', undefined, { Authorization: 'Bearer falsch' })).status, 401);
});
await test('Ältere Daten: in Schritten, nur auf Knopfdruck', async () => {
  const s = setup({ garmin: { nights: 300, acts: [activity(1, addDays(T, -1), '07:00', 'running', 60), activity(2, '2025-09-05', '07:00', 'running', 60), activity(3, '2025-01-01', '07:00', 'road_biking', 90)] } }), has = k => s.storage.map.has(k), rec = () => s.storage.map.get('aelter');
  const later = async () => { s.later(1); await s.alarm(); }, run = async () => { for (let i = 0; i < 60 && rec().state === 'run'; i++) await later(); };
  assert.deepEqual((await s.get('/v1/older')).data.options, []); eq((await s.post('/v1/older', { goal: '2025-01-01' })).status, 400);
  await s.get('/v1/summary'); for (let i = 0; i < 6; i++) await later();
  let r = (await s.get('/v1/older')).data; assert.deepEqual(r.options, ['2025-01-01', '2024-01-01', '2023-01-01']); eq(r.state, 'none'); eq(r.at, addDays(T, -119)); assert.ok(!has('aelter'));
  for (const goal of ['2022-01-01', '2025-02-01', 'x', undefined]) eq((await s.post('/v1/older', { goal })).status, 400);
  r = await s.post('/v1/older', { goal: '2025-01-01' }); eq(r.status, 200); eq(r.data.state, 'run'); eq(r.data.pct, 0); eq(s.storage.alarm, s.clock.now + 1000);
  s.garmin.calls.length = 0; await later(); eq(s.garmin.calls.filter(c => /28|hrv|sleep|dailysummaries|activities/.test(c)).length, 4); assert.ok(!s.garmin.calls.some(c => /weight|bodyBattery|stress|steps/.test(c))); eq(rec().at, addDays(T, -147)); eq(s.storage.alarm, s.clock.now + 20000);
  const day = s.storage.map.get('d:' + addDays(T, -130)); assert.deepEqual(Object.keys(day).sort(), ['date', 'hrv', 'noMeasureMin', 'rhr', 'sleep']);
  // Bremse: eine Stunde warten, nichts verlieren. Störung: noch einmal, beim dritten Mal mit Lücke weiter.
  s.garmin.fail = { 'hrv-service': 429 }; let at = rec().at; await later(); eq(rec().at, at); eq(rec().error, 'rate'); eq(s.storage.alarm, s.clock.now + 3600000); s.garmin.calls.length = 0; await later(); eq(s.garmin.calls.length, 0); eq(s.storage.alarm, rec().next);
  s.garmin.fail = { 'hrv-service': 500 }; s.later(60); await later(); eq(rec().tries, 1); s.later(6); await later(); eq(rec().tries, 2); eq(rec().at, at); s.later(6); await later(); eq(rec().gaps, 1); eq(rec().at, addDays(at, -28)); eq(rec().error, null);
  // Schlüssel abgelehnt: anhalten, dann weiter
  s.garmin.fail = { 'hrv-service': 403 }; await later(); eq(rec().state, 'stop'); eq(rec().error, 'key'); eq((await s.post('/v1/older', { goal: '2025-01-01' })).data.state, 'run'); s.garmin.fail = { service: 503 }; for (let i = 0; i < 3; i++) { s.later(6); await later(); } eq(rec().state, 'stop'); eq(rec().error, 'other'); s.garmin.fail = {};
  eq((await s.post('/v1/older', { goal: '2025-01-01' })).data.error, null); eq((await s.post('/v1/older', { stop: true })).data.state, 'stop'); at = rec().at; await later(); eq(rec().at, at);
  await s.post('/v1/older', { goal: '2025-01-01' }); await s.storage.put('d:2025-07-01', { date: '2025-07-01', hrv: 1 }); s.storage.alarm = null; await s.get('/v1/older'); assert.ok(s.storage.alarm); // verlorener Wecker
  await run(); eq(rec().state, 'done'); eq(rec().at, '2025-01-01'); eq(s.storage.map.get('d:2025-07-01').hrv, 1); assert.ok(has('a:2025-09-05') && has('a:2025-01-01') && !has('d:2025-02-01')); eq(s.storage.map.get('a:2025-01-01').length, 1);
  r = (await s.get('/v1/progress?range=y')).data; assert.deepEqual(r.older.options, ['2024-01-01', '2023-01-01']); eq(r.older.pct, 100); eq(r.before.sports.ride.n, 1);
  assert.ok((await s.get('/v1/export')).data.olderLoad); eq((await s.call('POST', '/v1/older', { goal: '2024-01-01' }, { Authorization: 'Bearer falsch' })).status, 401);
  // Während eines Abrufs angehalten oder alles gelöscht: nichts kommt danach zurück
  await s.post('/v1/older', { goal: '2024-01-01' }); s.garmin.delay = 30; s.later(1); let going = s.alarm(); await new Promise(x => setTimeout(x, 10)); await s.post('/v1/older', { stop: true }); await going; eq(rec().at, '2025-01-01'); eq(rec().state, 'stop');
  await s.post('/v1/older', { goal: '2024-01-01' }); s.later(1); going = s.alarm(); await new Promise(x => setTimeout(x, 10)); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); await going; assert.deepEqual([...s.storage.map.keys()], ['meta']); eq(s.storage.alarm, null);
});
await test('Krafttraining in der App', async () => {
  const y = addDays(T, -1), acts = [activity(1, y, '18:05', 'strength_training', 55)], s = setup({ garmin: { acts } }), get = async () => (await s.get('/v1/summary')).data;
  assert.deepEqual((await get()).strength, { setup: null, custom: [], last: {}, logs: [] });
  // Einstellungen: nur Bekanntes, ergänzen statt ersetzen, null entfernt
  const put = b => s.call('PUT', '/v1/strength', b);
  let r = await put({ level: 2, equipment: ['gym', 'quatsch', 'band'], weak: ['knie', 'x'], weakness: 'rad', own: [null, ['band']], swaps: { 'kraft:A:0': 'goblet', 'böse': 'goblet', 'kraft:A:1': '<b>' }, weights: { goblet: { kg: 20 }, row_kh: { kg: 900 } }, fremd: 1 });
  eq(r.status, 200); const st = r.data.summary.strength.setup;
  assert.deepEqual(st, { level: 2, equipment: ['band', 'gym'], days: [], weak: ['knie'], weakness: 'rad', own: [null, ['band']], swaps: { 'kraft:A:0': 'goblet' }, weights: { goblet: { kg: 20, at: s.clock.now } }, tests: {} });
  r = await put({ swaps: { 'kraft:A:mw0': 'wgs' }, weights: { goblet: null } }); assert.deepEqual(r.data.summary.strength.setup.swaps, { 'kraft:A:0': 'goblet', 'kraft:A:mw0': 'wgs' }); assert.deepEqual(r.data.summary.strength.setup.weights, {}); eq(r.data.summary.strength.setup.level, 2);
  assert.deepEqual((await put({ swaps: null })).data.summary.strength.setup.swaps, {}); eq((await put({ level: 9 })).status, 400);
  // Athletik-Tests: nur bekannte Tests, echte Tage bis heute, höchstens 400 Tage alt, nach Datum
  r = await put({ tests: { [`plank:${T}`]: 95.4, [`plank:${y}`]: 80, [`plank:${addDays(T, 1)}`]: 99, [`plank:${addDays(T, -401)}`]: 70, 'plank:2026-02-31': 5, [`fremd:${T}`]: 5, [`calf:${T}`]: -1, [`pushup:${T}`]: 0 } });
  assert.deepEqual(r.data.summary.strength.setup.tests, { [`plank:${y}`]: 80, [`plank:${T}`]: 95, [`pushup:${T}`]: 0 }); eq(r.data.summary.strength.setup.level, 2);
  r = await put({ tests: { [`plank:${y}`]: null } }); assert.deepEqual(r.data.summary.strength.setup.tests, { [`plank:${T}`]: 95, [`pushup:${T}`]: 0 }); assert.deepEqual((await s.get('/v1/export')).data.strength.tests, { [`plank:${T}`]: 95, [`pushup:${T}`]: 0 });
  // Einheit mit Anstrengung, Notiz und Platz im Plan. Dieselbe Einheit von der Uhr zählt nicht doppelt.
  const own = session('fw-1', y, { rpe: 7, note: 'ging gut', plan: { phase: 'kraft', key: 'A' }, exercises: [{ id: 'goblet', name: 'Goblet Squat', muscles: { primary: ['quads'], secondary: ['abs'] }, sets: [{ reps: 6, kg: 22 }, { reps: 6, kg: 22 }] }] });
  r = await s.post('/v1/sessions', { sessions: [own, session('morgen', addDays(T, 1))], summary: true }); eq(r.data.saved, 1); assert.deepEqual(r.data.rejected, ['morgen']);
  let d = r.data.summary; const day = d.calendar.flatMap(w => w.days).find(x => x.date === y);
  eq(day.units.length, 1); eq(day.units[0].log, 'fw-1'); eq(day.units[0].rpe, 7); eq(d.strength.last.goblet.rpe, 7); assert.deepEqual(d.strength.last.goblet.sets[0], { reps: 6, kg: 22, sec: null }); assert.deepEqual(d.strength.logs[0].plan, { phase: 'kraft', key: 'A' }); eq(d.strength.logs[0].note, 'ging gut');
  // Trennen: zwei Einheiten, auch nach erneutem Senden. Wieder zusammenfügen: eine.
  const units = x => x.calendar.flatMap(w => w.days).find(z => z.date === y).units, pair = b => s.post('/v1/pair', b);
  r = await pair({ log: 'fw-1', apart: true }); eq(r.status, 200); assert.deepEqual(units(r.data.summary).map(u => [u.id[0], u.log, u.apart]).sort(), [['g', undefined, undefined], ['s', 'fw-1', true]]);
  await s.post('/v1/sessions', { sessions: [own] }); eq(units(await get()).length, 2); eq((await s.get('/v1/export')).data.sessions[0].apart, true);
  r = await pair({ log: 'fw-1', apart: false }); assert.deepEqual(units(r.data.summary).map(u => [u.id[0], u.log]), [['g', 'fw-1']]); eq('apart' in s.storage.map.get('s:fw-1'), false);
  eq((await pair({ log: 'fehlt', apart: true })).status, 400); eq((await pair({ log: 'fw-1' })).status, 400);
  // Später geänderte Anstrengung gilt, auch wenn die Einheit noch einmal ankommt
  await s.storage.put('e:sfw-1', { id: 'sfw-1', date: y, rpe: 9 }); await s.post('/v1/sessions', { sessions: [own] }); eq((await get()).strength.last.goblet.rpe, 9);
  await s.post('/v1/sessions', { sessions: Array.from({ length: 12 }, (_, i) => session('alt' + i, addDays(T, -20 - i))) }); eq((await get()).strength.logs.length, 8); eq((await s.get('/v1/strength')).data.logs.length, 13);
  // Export ja, KI nein, Löschen ganz
  const ex = (await s.get('/v1/export')).data; eq(ex.strength.level, 2); eq(ex.sessions.find(x => x.id === 'fw-1').note, 'ging gut');
  const ai = fakeAI(s); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } }); eq((await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 })).status, 200);
  const sent = JSON.stringify(ai.calls[0].body.messages); for (const t of ['goblet', 'Goblet', 'knie', 'Knie', 'ging gut', '"kg"', 'chwachstelle']) assert.ok(!sent.includes(t), t);
  await s.post('/v1/sessions', { deleted: ['fw-1'] }); assert.ok(!s.storage.map.has('s:fw-1') && !s.storage.map.has('e:sfw-1'));
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Kraft im Kalender: geplant, vorgezogen, kurze Einheit', async () => {
  const s = setup(), get = async () => (await s.get('/v1/summary')).data, at = addDays(T, 2), start = Date.parse(T + 'T04:00:00Z');
  const plan = async (b = {}) => { await s.post('/v1/plan', { date: at, sport: 'strength', name: 'Kraft', dur: 2700, ...b }); return [...s.storage.map.values()].filter(p => p?.sport === 'strength' && p.created).at(-1).id; };
  const days = d => Object.fromEntries(d.calendar.flatMap(w => w.days).map(x => [x.date, x])), send = (id, min, x = {}) => s.post('/v1/sessions', { sessions: [session(id, T, { start, end: start + min * 60000, ...x })] });
  const id = await plan();
  // Dehnen zählt weder als Krafteinheit noch erfüllt es einen Plan
  const today = await plan({ date: T }); await send('q1', 10, { quick: true }); let d = await get();
  eq(d.week.strength.done, 0); eq(days(d)[T].units[0].short, true); eq(days(d)[T].units[0].plan, undefined); assert.notEqual(d.recommendation.level, 'done'); await s.post('/v1/plan', { delete: today });
  // Heute statt in zwei Tagen: Der Plan zieht mit um und ist erfüllt. Kommt die Einheit noch einmal, bleibt ein neuer Tag stehen.
  await send('fw-9', 45, { unit: id }); d = await get(); eq(s.storage.map.get('p:' + id).date, T); eq(days(d)[at].planned.length, 0); eq(days(d)[T].units.find(u => u.log === 'fw-9').plan.id, id); eq(d.week.strength.done, 1);
  await s.post('/v1/plan', { id, date: at, sport: 'strength', name: 'Kraft', dur: 2700 }); await send('fw-9', 45, { unit: id }); eq(s.storage.map.get('p:' + id).date, at);
  // Unbekannte, fremde oder unlesbare Kennung ändert nichts
  await s.post('/v1/plan', { date: at, sport: 'run', dur: 1800 }); const run = [...s.storage.map.values()].find(p => p?.sport === 'run').id;
  for (const [k, unit] of [['a1', run], ['a2', 'gibtsnicht'], ['a3', { x: 1 }], ['a4', 'p:x']]) eq((await send(k, 45, { unit })).data.saved, 1); eq(s.storage.map.get('p:' + run).date, at); eq('unit' in s.storage.map.get('s:a4'), false);
});
await test('Pulsverlauf aus den Originaldateien', async () => {
  const day = i => addDays(T, -i), secs = (n, hr) => Array.from({ length: n }, (_, i) => [i, hr(i)]);
  const file = fitZip(secs(3600, i => (i < 2700 ? 135 : 150))); // Uhr: 40 % intensiv, Profil ab 141: 25 %
  const acts = [1, 2, 3, 4, 5, 6, 7].map(i => activity(i, day(i - 1), '06:00', 'running', 60)).concat(activity(8, day(1), '18:00', 'strength_training', 50), activity(9, day(2), '18:00', 'road_biking', 60, { averageHR: null }));
  const s = setup({ garmin: { acts, files: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(i => [i, file]).concat([[9, fitZip([[0, null], [3600, null]])]])) } }), files = () => s.garmin.calls.filter(c => c.includes('download-service'));
  const get = async () => (await s.get('/v1/summary')).data, unit = (d, id) => d.calendar.flatMap(w => w.days).flatMap(x => x.units).find(x => x.id === id);
  await s.call('PUT', '/v1/profile', { perf: { lthrRun: 157, lthrRide: 157 } });
  let d = await get(); assert.deepEqual(d.status.files, { all: 8, done: 0, open: 8, error: null }); assert.deepEqual(unit(d, 'g1').split, { sec: 3600, hard: 1440 });
  const before0 = d; eq(files().length, 0); eq(s.storage.alarm, s.clock.now + 1000); const at = s.storage.alarm; await get(); eq(s.storage.alarm, at); // nicht im selben Aufruf, nur ein Wecker
  const before = s.garmin.calls.length; await s.alarm(); eq(files().length, 5); eq(s.garmin.calls.length - before, 5); eq(s.storage.alarm, s.clock.now + 20000); await s.alarm(); eq(files().length, 8); eq(s.storage.alarm, null);
  d = await get(); assert.deepEqual(d.status.files, { all: 8, done: 8, open: 0, error: null }); assert.deepEqual(unit(d, 'g1').split, { sec: 3600, hard: 900, own: true }); eq(d.analysis.weeks.at(-1).easy, 75); eq(d.analysis.weeks.at(-1).watch, 0); eq(s.storage.alarm, null);
  // Alles am selben Punkt liegt im Umkreis von Start und Ziel: keine Strecke gespeichert.
  assert.deepEqual(s.storage.map.get(`h:${T}:1`), { id: '1', date: T, sec: { 135: 2700, 150: 900 }, v: 5, rev: 1 }); assert.ok(![...s.storage.map.keys()].some(k => k.startsWith('g:'))); eq((await s.get('/v1/export')).data.files.length, 8);
  assert.ok(d.load.today !== before0.load.today, 'Belastung nach Profil');
  // Neue Schwelle im Profil: gilt sofort für alles, ohne neuen Abruf
  await s.call('PUT', '/v1/profile', { perf: { lthrRun: 140 } }); eq(unit(await get(), 'g1').split.hard, 3600); eq(files().length, 8);
  await s.call('PUT', '/v1/profile', { perf: {} }); await s.storage.put('profile', {}); eq(unit(await get(), 'g1').split.own, undefined);
  // Bei Garmin gelöscht: Pulswerte verschwinden mit
  s.garmin.acts.splice(0, 1); s.later(31); await get(); await s.alarm(); assert.ok(!s.storage.map.has(`h:${T}:1`)); eq([...s.storage.map.keys()].filter(k => k.startsWith('h:')).length, 7);
  await s.get('/v1/summary'); await s.storage.setAlarm(1); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']); eq(s.storage.alarm, null); await s.alarm(); await get(); assert.deepEqual([...s.storage.map.keys()], ['meta']); eq(s.storage.alarm, null);
});
await test('Pulsverlauf: Fehler von Garmin und kaputte Dateien', async () => {
  const acts = [1, 2, 3].map(i => activity(i, addDays(T, 1 - i), '06:00', 'running', 60)), good = fitZip(Array.from({ length: 3000 }, (_, i) => [i, 130]));
  const s = setup({ garmin: { acts, files: { 1: new TextEncoder().encode('kein zip').buffer, 2: fitZip([[0, null], [1, null]]), 3: good }, fail: { 'download-service': 403 } } }), get = async () => (await s.get('/v1/summary')).data.status.files;
  await get(); await s.alarm(); assert.deepEqual(await get(), { all: 3, done: 0, open: 3, error: { kind: 'key', status: 403 } }); eq(s.garmin.calls.filter(c => c.includes('download')).length, 1); eq(s.storage.alarm, s.clock.now + 86400000);
  s.garmin.fail = { 'download-service': 429 }; await s.alarm(); eq((await get()).error.kind, 'rate'); eq(s.storage.alarm, s.clock.now + 3600000); eq(s.storage.map.get(`h:${T}:1`).n, 0);
  s.garmin.fail = { 'download-service': 500 }; await s.alarm(); eq((await get()).open, 3); eq(s.storage.alarm, s.clock.now + 3600000);
  // Kaputte Datei: höchstens drei Versuche. Ohne Puls: nur einer.
  s.garmin.fail = {}; for (let i = 0; i < 5; i++) await s.alarm(); const n = id => s.garmin.calls.filter(c => c.endsWith('/activity/' + id)).length; eq(s.storage.map.get(`h:${T}:1`).n, 3); eq(n(2), 1); eq(n(3), 1);
  let p = await get(); assert.deepEqual([p.done, p.open], [2, 0]); eq(s.storage.alarm, null); eq((await s.get('/v1/summary')).data.analysis.weeks.at(-1).easy, 60);
  // „Garmin neu laden“ versucht es noch einmal
  s.garmin.files[1] = good; s.later(3); eq((await s.post('/v1/refetch')).status, 200); await s.alarm(); p = await get(); assert.deepEqual([p.done, p.error], [3, null]);
  // Während des Ladens alles gelöscht: Danach steht nichts mehr da
  s.garmin.files = { 1: good, 2: good, 3: good }; await s.storage.delete([`h:${T}:1`]); s.garmin.delay = 30; const run = s.alarm(); await new Promise(r => setTimeout(r, 10)); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); await run; assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Strecke, private Orte und Einheit im Detail', async () => {
  const on = t => t >= 900 && t < 2700 && (t - 900) % 360 < 240, track = loop({ sec: 3600, speed: t => (on(t) ? 3.4 : 2.4), hr: t => (on(t) ? 160 : 130) });
  const ids = [1, 2, 3], s = setup({ garmin: { acts: ids.map(i => activity(i, addDays(T, 1 - i), '06:00', 'running', 60, { distance: 10000 })), files: Object.fromEntries(ids.map(i => [i, fitZip(track, i === 1 ? { kcal: 700, laps: [{ start: 0, sec: 900, m: 2160, hr: 130 }, { start: 900, sec: 2700, m: 7000, hr: 150 }] } : {})])) } });
  await s.call('PUT', '/v1/profile', { perf: { runPace: 300, lthrRun: 160 } }); const plan = { id: 'p1', date: T, sport: 'run', name: 'Intervalle', dur: 3600, dist: 0, created: 1, steps: [{ part: 'main', sport: 'run', repeat: 5, seconds: 240, meters: 0, zone: 4, rest: 120, text: '' }] }; await s.storage.put('p:p1', plan);
  const unit = async (q = '') => (await s.get(`/v1/unit?id=g1&date=${T}${q}`)).data, keys = p => [...s.storage.map.keys()].filter(k => k.startsWith(p)), far = (q, m) => Math.hypot(q.lat - m.lat, q.lon - m.lon) * 111195;
  // Alter Eintrag aus 1.9.1 bleibt gültig, bis die Datei neu gelesen ist
  await s.storage.put(`h:${T}:1`, { id: '1', date: T, sec: { 130: 3600 }, tries: 1 }); let d = (await s.get('/v1/summary')).data; eq(d.status.files.done, 0); eq(d.calendar.flatMap(w => w.days).flatMap(x => x.units).find(x => x.id === 'g1').split.own, true);
  let u = await unit(); eq(u.ready, false); eq(u.route.length, 0); eq(u.routeState, 'wait');
  await s.alarm(); u = await unit('&plan=p1'); eq(u.ready, true); eq(u.intervals.list.length, 5); assert.ok(u.intervals.list.every(x => x.state === 'ok')); eq(u.zones.length, 5); assert.ok(u.route.flat().length > 200); assert.ok(u.route.flat().every(q => far(q, track[0]) > 390)); eq(u.current, true); eq(u.kcal, 700); eq(u.laps.own, true); eq(u.laps.list.length, 2); eq((await s.get(`/v1/unit?id=g2&date=${addDays(T, -1)}`)).data.laps.own, false); assert.ok(u.load.points > 50 && u.load.factor < 1); eq(u.planned.about, true); assert.ok(u.curves.hr.length <= 360 && u.curves.v && !('alt' in u.curves)); eq(u.times.hr.own, true); eq(u.peaks.length, 4);
  // Nach einem Update bleibt der alte Stand sichtbar, bis die Datei neu gelesen ist
  const now = s.storage.map.get(`h:${T}:1`); await s.storage.put(`h:${T}:1`, { ...now, v: 2 }); const old = await unit('&plan=p1'); eq(old.ready, true); eq(old.current, false); assert.ok(old.route.length); eq((await s.get('/v1/summary')).data.status.files.open, 1); await s.alarm(); eq((await unit()).current, true);
  eq((await unit()).intervals, null); eq((await unit('&plan=fremd')).intervals, null);
  for (const q of ['id=g9&date=' + T, 'id=g1&date=2026-03-09']) eq((await s.get('/v1/unit?' + q)).status, 404); for (const q of ['', 'id=s1&date=' + T, 'id=g1&date=x', 'id=g1']) eq((await s.get('/v1/unit?' + q)).status, 400);
  // Privater Ort: sofort alle Strecken weg, dann neu gelesen. Koordinaten nie in der Übersicht, aber im Export.
  const spot = track[1800]; let r = await s.post('/v1/privacy', { add: { name: 'ORTSNAME', lat: spot.lat, lon: spot.lon, r: 400 } }); eq(r.status, 200); eq(keys('g:').length, 0); eq((await unit()).routeState, 'wait'); assert.deepEqual(Object.keys(r.data.summary.status.privacy.places[0]), ['id', 'name', 'r']); for (const v of [spot.lat, spot.lon]) assert.ok(!JSON.stringify(r.data.summary).includes(v.toFixed(3)));
  eq(r.data.summary.status.files.open, 3); await s.alarm(); assert.ok((await unit()).route.flat().every(q => far(q, spot) > 390 && far(q, track[0]) > 390)); eq(keys('g:').length, 3);
  const e = (await s.get('/v1/export')).data; eq(e.routes.length, 3); eq(e.streams.length, 3); eq(e.privacy.places[0].name, 'ORTSNAME');
  eq((await s.post('/v1/privacy', { ends: 300 })).status, 400); eq(keys('g:').length, 3); await s.post('/v1/privacy', { on: true }); eq(keys('g:').length, 3); // nichts geändert
  // Einstellung ändert sich, während eine Datei lädt: Es gilt die neue
  await s.post('/v1/privacy', { remove: r.data.summary.status.privacy.places[0].id }); s.garmin.delay = 30; let run = s.alarm(); await new Promise(x => setTimeout(x, 10)); await s.post('/v1/privacy', { on: false }); await run; s.garmin.delay = 0; for (let i = 0; i < 3; i++) await s.alarm(); eq(keys('g:').length, 0); u = await unit(); eq(u.routeState, 'off'); eq(u.route.length, 0); eq(keys('t:').length, 3); eq((await s.get('/v1/summary')).data.status.files.open, 0);
  await s.post('/v1/privacy', { on: true, ends: 200 }); await s.alarm(); eq(keys('g:').length, 3); assert.ok((await unit()).route.flat().some(q => far(q, track[0]) < 390));
  // Alte Verläufe verschwinden, Bei Garmin Gelöschtes auch
  await s.storage.put({ 't:2025-01-01:77': { id: '77' }, 'g:2025-01-01:77': { id: '77' } }); s.garmin.acts.splice(0, 1); s.later(31); await s.get('/v1/summary'); await s.alarm(); eq(keys('g:').length, 2); eq(keys('t:').length, 2);
  // Nichts davon erfährt die KI
  const ai = fakeAI(s); await s.post('/v1/privacy', { add: { name: 'ORTSNAME', lat: 1, lon: 1, r: 400 } }); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } }); await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 }); eq(ai.calls.length, 1); for (const t of ['ORTSNAME', 'route', 'drift', 'places']) assert.ok(!JSON.stringify(ai.calls[0].body.messages).includes(t), t);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Schwimmen: Bahnen, Serien und Zonen nach der CSS', async () => {
  const swim = poolSwim([{ n: 16, sec: 30, strokes: 17, rest: 30 }, ...Array.from({ length: 8 }, () => ({ n: 4, sec: 25, strokes: 18, rest: 20 })), { n: 8, sec: 32, strokes: 16 }]), day = i => addDays(T, -i);
  const water = loop({ sec: 1800, speed: () => 1, hr: () => 135 }), acts = [activity(1, T, '06:00', 'lap_swimming', Math.round(swim.dur / 60), { distance: swim.dist }), activity(2, day(1), '06:00', 'open_water_swimming', 30, { distance: 1800 }), activity(3, day(2), '06:00', 'running', 40, { distance: 8000 })];
  const s = setup({ garmin: { acts, files: { 1: fitZip(swim.samples, swim), 2: fitZip(water), 3: fitZip(loop({ sec: 2400, speed: () => 3 })) } } }), unit = async (id, i, q = '') => (await s.get(`/v1/unit?id=${id}&date=${day(i)}${q}`)).data, find = (d, id) => d.calendar.flatMap(w => w.days).flatMap(x => x.units).find(x => x.id === id);
  await s.call('PUT', '/v1/profile', { perf: { lthrRide: 160 } }); await s.get('/v1/summary'); await s.alarm(); let d = (await s.get('/v1/summary')).data; eq(d.status.files.open, 0); const load = JSON.stringify(d.load ?? d.training ?? d.form); eq(find(d, 'g1').split.pace, undefined);
  let u = await unit('g1', 0); eq(u.load.reason, 'target'); eq(u.times.v, undefined); eq(u.swim.count, 56);
  await s.call('PUT', '/v1/profile', { perf: { lthrRide: 160, css: 100 } }); d = (await s.get('/v1/summary')).data; eq(JSON.stringify(d.load ?? d.training ?? d.form), load); // die Belastung zählt weiter nach dem Puls
  eq(find(d, 'g1').split.pace, true); eq(find(d, 'g1').split.hard, 800); eq(find(d, 'g2').split.hard, 1800); eq(find(d, 'g3').split?.pace, undefined);
  await s.storage.put('p:sw', { id: 'sw', date: T, sport: 'swim', name: 'Serien', dur: 2400, dist: 0, created: 1, steps: [{ part: 'main', sport: 'swim', repeat: 8, seconds: 0, meters: 100, zone: 4, rest: 20, text: '' }] });
  u = await unit('g1', 0, '&plan=sw'); assert.deepEqual([u.swim.pool, u.swim.sec, u.swim.rest, u.swim.sets.length], [25, 1536, 190, 10]); assert.deepEqual(u.swim.goals, { ok: 8, n: 8 }); eq(u.curves.v, undefined); assert.ok(u.load.points > 0 && u.planned.points > 0); eq(u.times.v.rows[3].sec, 800); eq(u.intervals, null);
  u = await unit('g2', 1); eq(u.swim, null); assert.ok(u.route.length); assert.ok(Math.abs(u.load.factor - 1) < 0.02);
  // Nur Schwimmen wird nach dem Update neu gelesen. Bis dahin gilt der alte Stand.
  for (const [i, id] of [[0, 1], [2, 3]]) { const k = `h:${day(i)}:${id}`, { pace, ...old } = s.storage.map.get(k); await s.storage.put(k, { ...old, v: 4 }); } { const { pool, ...old } = s.storage.map.get(`t:${T}:1`); await s.storage.put(`t:${T}:1`, old); }
  d = (await s.get('/v1/summary')).data; eq(d.status.files.open, 1); u = await unit('g1', 0); eq(u.ready, true); eq(u.current, false); eq(u.swim, null); eq((await unit('g3', 2)).current, true); await s.alarm(); eq((await unit('g1', 0)).swim.count, 56);
  const e = (await s.get('/v1/export')).data; eq(e.streams.find(x => x.id === '1').pool.lengths.length, 56); assert.ok(e.files.find(x => x.id === '1').pace);
  const ai = fakeAI(s); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } }); await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 }); eq(ai.calls.length, 1); for (const t of ['css', 'CSS', 'pool', 'strokes', 'hardSwim', 'pace']) assert.ok(!JSON.stringify(ai.calls[0].body.messages).includes(t), t);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('KI erfährt nichts von Morgen-Check und Anpassung', async () => {
  const s = setup(), ai = fakeAI(s); await s.get('/v1/summary');
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 } });
  await s.post('/v1/checkin', { scales: FIVE, health: 'sick', note: 'NOTIZ', past: 2, yesterday: ['trip', 'boots'] }); await s.post('/v1/plan', { date: T, sport: 'run', dur: 3600, name: 'EIGEN' });
  const id = [...s.storage.map.keys()].find(k => k.startsWith('p:')).slice(2); eq((await s.post('/v1/adapt', { id, action: 'rest' })).status, 200);
  eq((await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6 })).status, 200);
  const sent = JSON.stringify(ai.calls[0].body.messages); for (const t of ['krank', 'NOTIZ', 'EIGEN', 'reasons', 'orig', 'scales', 'yesterday', 'trip', 'boots', 'ausgesetzt']) assert.ok(!sent.includes(t), t);
  assert.ok(/bereits_geplant[^[]*\[\]/.test(sent));
});
await test('Gewicht und Ziele', async () => {
  const s = setup(); await s.get('/v1/summary');
  eq((await s.post('/v1/weight', { kg: 24 })).status, 400); eq((await s.post('/v1/weight', { kg: 'abc' })).status, 400);
  eq((await s.post('/v1/weight', { kg: 77.77 })).data.summary.weight.latest.kg, 77.8);
  eq((await s.post('/v1/weight', { kg: null })).data.summary.weight.latest.manual, false);
  const r = await s.call('PUT', '/v1/settings', { strengthGoal: 3, fremd: 1 }); assert.deepEqual(r.data.settings, { strengthGoal: 3, rideGoal: 3, stepGoal: 7500, aiBudget: null });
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
await test('Wettkampf A, B oder C', async () => {
  const s = setup(), post = async b => (await s.post('/v1/race', { type: 'sprint', ...b })).data, by = (r, n) => r.summary.season.races.find(x => x.name === n), pick = x => [x.prio, x.main];
  let r = await post({ name: 'Eins', date: addDays(T, 60), prio: 'A' }); r = await post({ name: 'Zwei', date: addDays(T, 130), prio: 'A' }); assert.deepEqual([pick(by(r, 'Eins')), pick(by(r, 'Zwei'))], [['A', true], ['A', true]]); eq(new Set(r.summary.season.weeks.map(w => w.race)).size, 2);
  r = await post({ name: 'Drei', date: addDays(T, 25), prio: 'B' }); const three = by(r, 'Drei'); assert.deepEqual(pick(three), ['B', false]); eq(r.summary.season.weeks.filter(w => w.b === three.id).length, 1);
  // Eine ältere App schickt nur „main“
  r = await post({ id: three.id, name: 'Drei', date: three.date, main: false }); assert.deepEqual(pick(by(r, 'Drei')), ['B', false]); r = await post({ id: three.id, name: 'Drei', date: three.date, main: true }); assert.deepEqual(pick(by(r, 'Drei')), ['A', true]);
  eq((await s.post('/v1/race', { type: 'sprint', name: 'X', date: addDays(T, 9), prio: 'D' })).status, 400); assert.deepEqual((await s.get('/v1/export')).data.races.map(x => x.prio), ['A', 'A', 'A']);
  const old = s.storage.map.get('r:' + three.id); delete old.prio; old.main = false; await s.storage.put('r:' + three.id, old); assert.deepEqual(pick(by({ summary: (await s.get('/v1/summary')).data }, 'Drei')), ['C', false]);
});
await test('Athletenprofil', async () => {
  const s = setup(), put = b => s.call('PUT', '/v1/profile', b);
  eq((await s.get('/v1/summary')).data.profile, null);
  let r = await put({ time: { normal: 12, max: 20, days: [{ rest: true, min: 60, swim: true }, { min: 90, swim: true, double: true }] } }); eq(r.status, 200);
  const { days, max } = r.data.summary.profile.time;
  eq(max, 20); eq(days.length, 7); assert.deepEqual(days.slice(0, 2), [{ min: null, rest: true, swim: false, double: false }, { min: 90, rest: false, swim: true, double: true }]);
  r = await put({ perf: { ftp: 200, runPace: '' , fremd: 1 } });
  assert.deepEqual(r.data.summary.profile.perf, { ftp: 200, runPace: null, css: null, lthrRun: null, lthrRide: null, hrMax: null, hrRest: null, date: T });
  eq(r.data.summary.profile.time.max, 20); eq(r.data.summary.zones.length, 1); // andere Abschnitte bleiben
  await put({ experience: { since: 2020, good: 'x'.repeat(400) }, body: { born: 1980, height: 180, strength: 'quatsch', gear: 'Hantel' } });
  r = await put({ results: [{ name: 'Alt', year: 2020, type: 'middle', times: { total: 19000 } }, { name: 'Neu', year: 2024, type: 'x' }] });
  const p = r.data.summary.profile; assert.deepEqual(p.results.map(x => [x.name, x.type]), [['Neu', 'other'], ['Alt', 'middle']]);
  eq(p.experience.good.length, 300); eq(p.body.strength, '');
  { const b = async () => (await s.get('/v1/summary')).data.profile.body, old = await b(); await put({ body: { gear: 'TRX' } }); assert.deepEqual(await b(), { ...old, gear: 'TRX' }); await put({ body: { born: '', height: 181 } }); assert.deepEqual(await b(), { ...old, born: null, height: 181, gear: 'TRX' }); await put({ body: old }); assert.deepEqual(await b(), old); }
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
  // Freigegeben sind nur Zeiten je Tag und Obergrenze. Kraftübungen wählt die App, deshalb gehen Erfahrung und Geräte nicht mit.
  const sent = ai.calls[0].body.messages[0].content, input = JSON.parse(sent);
  assert.doesNotMatch(sent, /ftp|200|1980|180|xxx|Alt|17999|Geheim|profil/i);
  eq(input.obergrenze_stunden_pro_woche, 20); assert.equal('krafttraining' in input, false); assert.doesNotMatch(JSON.stringify(ai.calls[0].body), /Hantel|"exercises"|"reps"/);
  assert.deepEqual(input.zu_planende_tage.slice(0, 3), [{ datum: monday, wochentag: 'Montag', ruhetag: true }, { datum: addDays(monday, 1), wochentag: 'Dienstag', 'höchstens_minuten': 90, schwimmtag: true, 'zwei_einheiten_möglich': true }, { datum: addDays(monday, 2), wochentag: 'Mittwoch', schwimmtag: false, 'zwei_einheiten_möglich': false }]);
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
await test('KI-Plan: Ablauf, eigene Werte, Hinweise', async () => {
  const s = setup(), ai = fakeAI(s), monday = '2026-03-16', day = n => addDays(monday, n); ai.full = true;
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  await s.call('PUT', '/v1/profile', { perf: { ftp: 200, runPace: 300, css: 100, lthrRide: 160, lthrRun: 170 }, body: { strength: 'viel', born: 1980 }, results: [{ name: 'Altrennen' }], experience: { likes: 'Geheimwunsch' },
    time: { normal: 13, max: 20, days: [{ rest: true }, { swim: true }, { min: 60 }, {}, { swim: true }] } });
  let r = await s.post('/v1/ai-draft', { monday, hours: 10 }); eq(r.status, 200);
  // Keine Leistungswerte, kein Geburtsjahr, keine Ergebnisse, keine Vorlieben an die KI – weder in den Daten noch in den Regeln.
  const { system, messages } = ai.calls[0].body; assert.doesNotMatch(system + messages[0].content, /ftp|\b200\b|\b300\b|\b100\b|\b160\b|\b170\b|1980|Altrennen|Geheimwunsch|\b13\b/i);
  const [swim, run, multi, power] = r.data.units;
  eq(swim.dist, 1800); eq(swim.dur, 2700); assert.deepEqual(swim.steps[1].targets, [{ key: 'css', unit: 'min/100 m', from: 102, to: 98 }]); assert.deepEqual(swim.steps[2].targets, []);
  eq(run.dur, 2400); assert.deepEqual(run.steps[0].targets.map(t => t.key), ['runPace', 'lthrRun']);
  eq(multi.sport, 'multi'); eq(multi.dur, 900 + 4 * 480 + 3 * 180 + 1200 + 300); assert.deepEqual(multi.steps[1].targets[0], { key: 'ftp', unit: 'W', from: 182, to: 211 }); eq(multi.steps[2].targets[0].key, 'runPace');
  // Kraft: Übungen der KI zählen nicht, die wählt die App.
  eq(power.dur, 2700); eq('exercises' in power, false); eq('steps' in power, false);
  const h = r.data.hints.join('|');
  assert.match(h, /Montag ist in deinem Profil ein Ruhetag/); assert.match(h, /Dienstag ist dein Schwimmtag/); assert.match(h, /Freitag ist dein Schwimmtag/); assert.doesNotMatch(h, /Donnerstag|mehr als eine/);
  // Gespeichert werden nur Zonen; die eigenen Werte folgen dem Profil.
  await s.post('/v1/ai-apply', { monday, units: r.data.units });
  let x = (await s.get('/v1/export')).data; assert.doesNotMatch(JSON.stringify(x.plans), /targets/); eq(x.aiDraft, null);
  await s.call('PUT', '/v1/profile', { perf: { ftp: 300 } });
  const plans = async () => (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days.flatMap(d => d.planned)), find = async sport => (await plans()).find(p => p.sport === sport);
  let m = await find('multi'); eq(m.steps[1].targets[0].from, 273);
  // Verschieben behält den Ablauf, andere Sportart oder steps: null entfernen ihn.
  await s.post('/v1/plan', { ...m, date: day(3) }); m = await find('multi'); eq(m.date, day(3)); eq(m.steps.length, 4);
  await s.post('/v1/plan', { id: m.id, date: day(3), sport: 'ride', name: 'Rad', dur: 600 }); eq('steps' in await find('ride'), false);
  // Pläne von vor 1.14 behalten ihre Übungen.
  const old = [...s.storage.map.values()].find(p => p?.sport === 'strength' && p.ai); await s.storage.put('p:' + old.id, { ...old, exercises: [{ name: 'Kniebeuge', sets: 3, reps: '8', reserve: 2, rest: 120 }, { name: 'Unterarmstütz', sets: 3, reps: '45 Sekunden', reserve: null, rest: 60 }] });
  const k = await find('strength'); await s.post('/v1/plan', { ...k, steps: undefined, exercises: undefined }); eq((await find('strength')).exercises.length, 2);
  await s.post('/v1/plan', { ...k, steps: null }); eq('exercises' in await find('strength'), false);
});
await test('KI-Coach: Krafteinheiten, Beschwerden, neue Übungen', async () => {
  const s = setup(), ai = fakeAI(s), monday = '2026-03-16'; ai.full = true;
  const draft = (o = {}) => { s.storage.map.delete('ki'); return s.post('/v1/ai-draft', { monday, hours: 10, ...o }); }, power = r => r.data.units.find(u => u.sport === 'strength'), ids = u => u.exercises.map(e => e.id), body = i => ai.calls.at(i).body, user = i => JSON.parse(body(i).messages[0].content);
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 }, wishes: 'WUNSCHTEXT' });
  await s.call('PUT', '/v1/strength', { level: 2, equipment: ['kh'], weak: ['achilles'], weights: { goblet: { kg: 33, at: 1 } } });
  // Ohne Antwort zu Beschwerden (ältere App) bleibt es bei Tag und Dauer.
  let r = await draft(); eq('exercises' in power(r), false); eq('krafttraining' in user(-1), false); eq(r.data.coach, false);
  // Keine Beschwerden: ein Aufruf, Übungen aus der Datenbank, Unpassendes wird ersetzt (keine Langhantel vorhanden).
  let n = ai.calls.length; r = await draft({ focus: [] }); eq(ai.calls.length, n + 1); eq(r.status, 200);
  let k = power(r); eq(k.exercises.length, 5); assert.ok(!ids(k).includes('back_squat')); eq(k.exercises[1].name, 'Kniebeuge'); eq(k.exercises[3].time, 40); eq(k.exercises[3].reps, '40 Sekunden'); assert.deepEqual(k.exercises.map(e => e.part), ['warm', 'main', 'main', 'main', 'cool']);
  const sent = body(-1).messages[0].content, all = user(-1).krafttraining; eq(all.erfahrung, 'Fortgeschritten'); assert.deepEqual(all.geräte, ['Kurzhanteln / Kettlebell']); assert.ok(all.übungen.length > 30 && !all.übungen.some(e => /Studio|Klimmzug/.test(e.gerät)));
  assert.doesNotMatch(sent, /Achilles.*schwach|weak|\b33\b|angaben/i); eq(body(-1).output_config.format.schema.properties.units.items.properties.exercises.items.properties.id.enum.length, all.übungen.length);
  // Schwerpunkte: nur bekannte, sie gehen in den Wochenplan.
  r = await draft({ focus: ['knie', 'quatsch', 'rumpf'] }); assert.deepEqual(user(-1).krafttraining.schwerpunkte, ['Knie', 'Rumpf']); assert.deepEqual(r.data.focus, ['Knie', 'Rumpf']); assert.doesNotMatch(JSON.stringify(body(-1).messages), /quatsch/);
  await draft({ focus: ['hand', 'beweglich', 'maxkraft'] }); assert.deepEqual(user(-1).krafttraining.schwerpunkte, ['Maximalkraft', 'Beweglichkeit', 'Handgelenk']); assert.match(body(-1).system, /"Maximalkraft": schwere/);
  // Freitext zu Beschwerden und Ergänzungen nur mit Zustimmung.
  const note = 'zieht beim Treppensteigen', focus = ['knie']; n = ai.calls.length;
  for (const o of [{ focus, note }, { focus: 'knie' }]) eq((await draft(o)).status, 400);
  eq(ai.calls.length, n); await draft({ note, noteOk: true }); eq(ai.calls.length, n + 1); assert.doesNotMatch(JSON.stringify(ai.calls), /Treppensteigen/); // ohne Schwerpunkte-Feld: ältere App
  n = ai.calls.length; r = await draft({ focus, note: ` ${note} ${'x'.repeat(600)}`, noteOk: true }); eq(ai.calls.length, n + 2); eq(user(-1).angaben.length, 500);
  n = ai.calls.length; r = await draft({ focus, note, noteOk: true }); assert.doesNotMatch(JSON.stringify(ai.calls[n].body.messages), /angaben|Treppensteigen/i); // der Wochenplan entsteht ohne den Text
  const q = user(-1), text = JSON.stringify(body(-1).messages); eq(q.angaben, note);
  assert.doesNotMatch(text, /WUNSCHTEXT|2026|wettkampf|\b33\b/i); assert.deepEqual(Object.keys(q), ['angaben', 'schwerpunkte', 'erfahrung', 'geräte', 'kraftphase', 'einheiten_pro_woche', 'übungen', 'einheiten']);
  k = power(r); const fresh = r.data.added[0]; assert.match(fresh.id, /^ki_[0-9a-f]{12}$/); assert.deepEqual(ids(k), ['cat_cow', 'glute_bridge', fresh.id, 'plank']); eq(k.exercises[1].why, 'Belastet das Knie wenig.'); assert.ok(k.gone.includes('Kniebeuge'));
  assert.match(r.data.check, /Druck/); eq(r.data.note, note); assert.match(r.data.hints.join(), /gilt nur fürs Krafttraining/); eq(k.dur % 300, 0); eq((await s.get('/v1/summary')).data.strength.custom.length, 0);
  // Ohne Zustimmung fällt die neue Übung weg, untergeschobene auch. Danach mit Zustimmung.
  const apply = add => s.post('/v1/ai-apply', { monday, units: r.data.units, ...(add ? { add } : {}) }), plan = async () => (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days.flatMap(d => d.planned)).find(p => p.sport === 'strength');
  await apply(['ki_fremd']); assert.deepEqual(ids(await plan()), ['cat_cow', 'glute_bridge', 'plank']); eq((await s.get('/v1/export')).data.exercises.length, 0);
  r = await draft({ focus, note, noteOk: true }); const id = r.data.added[0].id; await apply([id]); assert.ok(ids(await plan()).includes(id)); let x = (await s.get('/v1/export')).data; eq(x.exercises[0].id, id); eq(x.aiDraft, null); assert.deepEqual((await s.get('/v1/summary')).data.strength.custom.map(e => e.name), ['Brücke halten <i>']);
  // Die KI kennt sie beim nächsten Mal.
  await draft({ focus: [] }); assert.ok(user(-1).krafttraining.übungen.some(e => e.id === id));
  // Tauschen im Plan, Verschieben behält die Übungen, leichter kürzt sie.
  let p = await plan(); eq((await s.post('/v1/plan-swap', { id: p.id, from: 'glute_bridge', to: 'gibtsnicht' })).status, 400); eq((await s.post('/v1/plan-swap', { id: p.id, from: 'glute_bridge', to: 'plank' })).status, 400);
  eq((await s.post('/v1/plan-swap', { id: p.id, from: 'glute_bridge', to: 'rdl', sets: 3, reps: 10, rest: 60 })).status, 200); p = await plan(); const e = p.exercises.find(y => y.id === 'rdl'); eq(e.count, 10); eq('why' in e, false);
  await s.post('/v1/plan', { id: p.id, date: addDays(monday, 4), sport: 'strength', name: 'Kraft', dur: 1800 }); eq((await plan()).exercises.length, 4);
  // Löschen aus der Datenbank
  await s.post('/v1/exercise', { delete: id }); eq((await s.get('/v1/summary')).data.strength.custom.length, 0);
  // Stark: nichts, was das Knie belastet, auch wenn die KI es trotzdem vorschlägt. Neue Übungen mit gesperrtem Muster auch nicht.
  ai.strong = ['knie']; ai.checked = [['squat_bw', 'main', 3, 12, 0], ['split_squat', 'main', 3, 10, 0], ['plank', 'main', 3, 0, 40], ['neu_2', 'main', 3, 10, 0]]; ai.more = [{ id: 'neu_2', name: 'Kniebeuge neu', pattern: 'squat', eq: 'koerper', level: 1, type: 'reps', per_side: false, cue: 'x', why: '', targets: [], muscles: ['quad'] }];
  r = await draft({ focus, note, noteOk: true }); assert.deepEqual(ids(power(r)), ['plank']); assert.match(r.data.hints.join(), /Starke Beschwerden \(Knie\)[^]*ärztlich/); eq(r.data.added.length, 0);
  ai.checked = [['squat_bw', 'main', 3, 12, 0]]; r = await draft({ focus, note, noteOk: true }); eq(power(r), undefined); assert.match(r.data.hints.join(), /fällt weg/);
  // Prüfung klappt nicht: Krafteinheiten fehlen, der Rest bleibt.
  ai.checkFails = true; r = await draft({ focus, note, noteOk: true }); eq(r.status, 200); eq(power(r), undefined); assert.ok(r.data.units.length >= 2); assert.match(r.data.hints.join(), /Prüfung der Krafteinheiten hat nicht geklappt/);
  // Keine Krafteinheit: Der Text verlässt den Server nicht.
  ai.checkFails = false; ai.full = false; n = ai.calls.length; s.later(DAY); r = await draft({ focus, note, noteOk: true }); eq(ai.calls.length, n + 1); assert.match(r.data.hints.join(), /ging deshalb nicht/);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('KI-Plan entfernen: nur offene KI-Einheiten ab heute', async () => {
  const s = setup(), T = '2026-03-10', at = d => new Date(Date.parse(T + 'T12:00:00Z') + d * 864e5).toISOString().slice(0, 10), names = () => [...s.storage.map].filter(([k]) => k.startsWith('p:')).map(([, p]) => p.name).sort();
  const put = (id, date, o) => s.storage.put('p:' + id, { id, date, sport: 'run', name: id, note: '', dur: 3600, dist: 0, created: 1, ...o }), info = async () => (await s.get('/v1/summary')).data.status.aiPlan;
  assert.deepEqual(await info(), { n: 0, from: null, to: null }); eq((await s.post('/v1/ai-clear', {})).data.removed, 0);
  const steps = [{ part: 'main', repeat: 1, seconds: 3600, meters: 0, rest: 0, zone: 2, text: '' }];
  await put('gestern', at(-1), { ai: true }); await put('heute', T, { ai: true }); await put('fern', at(40), { ai: true, steps }); await put('eigen', at(1), {}); await put('frueher', at(2), { steps }); await put('eigenleichter', at(3), { steps, orig: { dur: 3600 } }); await put('aus', at(4), { ai: true, off: true });
  await put('kraft', T, { ai: true, sport: 'strength' }); await s.post('/v1/sessions', { sessions: [{ id: 'fw-1', date: T, start: Date.parse(T + 'T05:00:00Z'), duration: 3000, unit: 'kraft', exercises: [{ name: 'Kniebeuge', sets: [{ reps: 8 }], muscles: { primary: ['quads'], secondary: [] } }] }] });
  // Von Hand verschoben: zählt für die nächste KI-Planung als eigene Einheit, gehört aber weiter zum KI-Plan.
  await put('verschoben', at(5), { ai: true }); eq((await s.post('/v1/plan', { id: 'verschoben', date: at(6), sport: 'run', name: 'verschoben', dur: 3600 })).status, 200); await s.post('/v1/plan', { id: 'verschoben', date: at(7), sport: 'swim', name: 'verschoben', dur: 3600 }); eq(s.storage.map.get('p:verschoben').fromAi, true); eq('ai' in s.storage.map.get('p:verschoben'), false);
  await s.post('/v1/race', { date: at(30), type: 'olympic', name: 'Rennen', main: true });
  assert.deepEqual(await info(), { n: 5, from: T, to: at(40) });
  const r = await s.post('/v1/ai-clear', {}); eq(r.data.removed, 5); eq(r.data.summary.status.aiPlan.n, 0);
  assert.deepEqual(names(), ['eigen', 'eigenleichter', 'gestern', 'kraft']); eq([...s.storage.map.keys()].filter(k => k.startsWith('s:') || k.startsWith('r:')).length, 2);
});
await test('KI-Entwurf entsteht im Hintergrund', async () => {
  const s = setup(), ai = fakeAI(s), monday = '2026-03-09', state = async () => (await s.get('/v1/ai-draft')).data.draft; let go;
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  eq(await state(), null);
  const start = () => { ai.wait = new Promise(r => { go = r; }); return s.post('/v1/ai-draft', { monday, hours: 6, async: true }); }, done = async () => { go(); ai.wait = null; await s.store.job; };
  assert.deepEqual((await start()).data, { ok: true, running: true });
  eq((await state()).state, 'running'); eq((await s.get('/v1/summary')).data.status.draft.state, 'running'); eq((await s.post('/v1/ai-draft', { monday, hours: 6 })).status, 409);
  await done(); const d = await state(); eq(d.state, 'ready'); eq(d.units.length, 2); eq('own' in d, false); eq((await s.get('/v1/export')).data.aiDraft.state, 'ready');
  await s.post('/v1/ai-discard', {}); eq(await state(), null);
  ai.stop = 'schema_enforcement_failed'; await start(); await done(); assert.match((await state()).message, /vollständigen/); ai.stop = 'end_turn';
  ai.cut = true; await start(); await done(); eq((await state()).state, 'error'); ai.cut = false;
  await start(); const job = s.store.job; s.store.job = null; assert.match((await state()).message, /unterbrochen/); go(); ai.wait = null; await job; // Server neu gestartet
  await start(); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); await done(); assert.deepEqual([...s.storage.map.keys()], ['meta']); // Löschen während der Entwurf entsteht
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }); await s.post('/v1/ai-draft', { monday, hours: 6 }); s.later(7 * DAY); eq(await state(), null); // Woche vorbei
});
await test('Trainingsprinzip 80:20', async () => {
  const st = (sport, zone, o) => ({ sport, zone, repeat: 1, seconds: 0, meters: 0, rest: 0, ...o });
  // Zeit und Pausen, Kraft und Zone 0 zählen nicht
  assert.deepEqual(intensity([{ dur: 9999, steps: [st('ride', 2, { seconds: 2400 }), st('ride', 4, { repeat: 4, seconds: 300, rest: 100 }), st('ride', 0, { seconds: 500 })] }, { dur: 3600, steps: [st('strength', 1, { seconds: 600 })] }]), { sec: 3900, easy: 69, tempo: 0, top: 0, sports: { ride: 69 } });
  // Meter: 1000 s abzüglich 100 s Pause, verteilt auf 400 + 500 m
  assert.deepEqual(intensity([{ dur: 1000, steps: [st('swim', 1, { meters: 400 }), st('swim', 4, { repeat: 5, meters: 100, rest: 25 })] }]), { sec: 1000, easy: 50, tempo: 0, top: 0, sports: { swim: 50 } });
  // Koppeln zählt je Sportart
  assert.deepEqual(intensity([{ dur: 200, steps: [st('ride', 1, { seconds: 100 }), st('run', 3, { seconds: 100 })] }]).sports, { ride: 100, run: 0 });
  eq(intensity([]), null); eq(intensity([{ dur: 600 }]), null); eq(intensity([{ dur: 0, steps: [st('swim', 1, { meters: 100 })] }]), null);
  const h = (easy, phase = 'build', sec = 14400, style = '8020') => styleHints(style, { easy, sec }, phase).length;
  assert.deepEqual([69, 70, 74, 75, 90, 91].map(x => h(x)), [1, 1, 1, 0, 0, 1]); assert.match(styleHints('8020', { easy: 69, sec: 14400 }, 'base')[0], /deutlich/);
  assert.deepEqual([['pyr', 69], ['pyr', 70], ['mix', 70], ['thr', 49], ['thr', 50], ['thr', 80], ['thr', 81]].map(([s, e]) => h(e, 'build', 14400, s)), [1, 0, 0, 1, 0, 0, 1]);
  const m = (style, phase, tempo, top) => styleHints(style, { easy: 78, sec: 14400, tempo, top }, phase).join(); // Verteilung im intensiven Teil
  assert.match(m('8020', 'base', 15, 2), /überwiegend in Zone 3/); eq(m('8020', 'base', 4, 15), ''); eq(m('mix', 'base', 15, 2), ''); assert.match(m('mix', 'build', 15, 2), /Zone 3/); assert.match(m('pyr', 'build', 2, 15), /überwiegend in Zone 5/); eq(m('pyr', 'recover', 2, 15), '');
  assert.deepEqual([['mix', 'base'], ['mix', 'recover'], ['mix', undefined], ['mix', 'build'], ['mix', 'race'], ['thr', 'build'], ['', 'base']].map(x => conceptFor(...x)), ['pyr', 'pyr', 'pyr', '8020', '8020', 'thr', '']);
  assert.deepEqual([h(95, 'Entlastung'), h(95, 'recover'), h(95, null), h(50, 'taper'), h(50, 'race'), h(50, 'build', 14399), h(50, 'build', 14400, ''), h(50, null)], [0, 0, 0, 0, 0, 0, 0, 1]);
  const s = setup(), ai = fakeAI(s), goal = { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }, monday = '2026-03-16', draft = () => s.post('/v1/ai-draft', { monday, hours: 10 }), input = () => JSON.parse(ai.calls.at(-1).body.messages[0].content); ai.full = true;
  await s.call('PUT', '/v1/goal', goal); let r = await draft(); eq('trainingskonzept' in input(), false); eq(r.data.style, ''); assert.deepEqual(Object.keys(r.data.intensity.sports), ['swim', 'ride', 'run']);
  await s.call('PUT', '/v1/goal', { ...goal, style: '8020' }); r = await draft(); eq(input().trainingskonzept, 'polarisiert 80:20'); eq(r.data.style, '8020'); eq('phase' in r.data, false);
  r = await s.post('/v1/ai-draft', { monday, hours: 10, style: 'thr' }); eq(input().trainingskonzept, 'schwelle'); eq(r.data.style, 'thr'); await s.post('/v1/ai-draft', { monday, hours: 10, style: 'x' }); eq((await s.get('/v1/summary')).data.goal.style, 'thr'); await s.post('/v1/ai-draft', { monday, hours: 10, style: '8020' });
  eq((await s.call('PUT', '/v1/goal', goal)).data.summary.goal.style, '8020'); // ältere App schickt das Feld nicht mit
  eq((await s.call('PUT', '/v1/goal', { ...goal, style: 'x' })).data.summary.goal.style, '8020'); eq((await s.call('PUT', '/v1/goal', { ...goal, style: '' })).data.summary.goal.style, '');
});
await test('KI-Plan bis zum Rennen: Laufen, Woche für Woche, Übernehmen', async () => {
  const s = setup(), ai = fakeAI(s), D = addDays(T, 110), goal = { aim: 'time', time: 'unter 9 h', weak: 'swim', strong: 'ride', focus: { swim: 30, ride: 30, run: 30, strength: 10 }, wishes: 'kurz' };
  const go = b => s.post('/v1/ai-race', b), plan = async () => (await s.get('/v1/ai-race')).data.plan, input = i => JSON.parse(ai.calls.at(i).body.messages[0].content), stored = p => [...s.storage.map.keys()].filter(k => k.startsWith(p));
  await s.call('PUT', '/v1/profile', { perf: { ftp: 200, runPace: 300 }, time: { days: [{ rest: true }, { swim: true }] } });
  let r = await s.post('/v1/race', { name: 'Geheimlauf', date: D, type: 'olympic', prio: 'C', goal: { total: 12600 } }); const id = r.data.summary.season.races[0].id;
  eq((await go({ action: 'start', race: id })).status, 400); await s.call('PUT', '/v1/goal', goal);
  for (const bad of [{ race: 'x' }, { race: id, type: 'golf' }, { race: id, type: 'run_10', focus: { run: 90 } }]) eq((await go({ action: 'start', ...bad })).status, 400);
  eq((await go({ action: 'quatsch' })).status, 400); eq(ai.calls.length, 0); assert.equal(await plan(), null);
  r = await go({ action: 'start', race: id, type: 'run_marathon', peak: 9, start: 'next', style: 'mix', focus: { swim: 0, ride: 10, run: 75, strength: 15 }, time: 'unter 4 h', strength: ['rumpf'] }); eq(r.status, 200);
  const race = r.data.summary.season.races[0], total = r.data.summary.status.racePlan.total; assert.deepEqual([race.type, race.prio, race.main, race.pace.run.perKm, race.start !== undefined], ['run_marathon', 'A', true, 299, true]); eq(total, 4); eq(r.data.summary.status.racePlan.all, 15);
  eq((await go({ action: 'start', race: id })).status, 409); eq((await s.post('/v1/ai-draft', { monday: '2026-03-16', hours: 6 })).status, 409); eq((await go({ action: 'apply' })).status, 400);
  await s.alarm(); await s.alarm(); eq(ai.calls.length, 2); eq((await plan()).done, 2); eq(stored('p:').length, 0);
  // Was an die KI geht: Lauf statt Triathlon, kein Name, keine Leistungswerte, die Woche davor nur mit Titel und Dauer.
  const one = input(0), two = input(1), sys = ai.calls[0].body.system;
  assert.match(sys, /Lauftrainer[^]*Der Zielwettkampf ist ein Lauf[^]*Plan bis zum Wettkampf/); assert.deepEqual(one.wettkampf, { sportart: 'Laufen', art: 'Marathon', datum: D }); eq(one.zielzeit, 'unter 4 h'); eq('schwächste_sportart' in one, false);
  assert.deepEqual(one.schwerpunkte_prozent, { swim: 0, ride: 10, run: 75, strength: 15 }); assert.deepEqual(one.plan, { woche: 1, wochen_gesamt: 15, wochen_bis_wettkampf: 14 }); eq(one.vorherige_planwochen.length, 0); assert.deepEqual(two.vorherige_planwochen.map(w => w.einheiten.map(u => Object.keys(u).join()).at(0)), ['sportart,titel,minuten']);
  assert.deepEqual(ai.calls[0].body.output_config.format.schema.properties.units.items.properties.sport.enum, ['ride', 'run', 'strength']); assert.doesNotMatch(JSON.stringify(ai.calls.map(c => c.body.messages)), /Geheim|12600|schwimmtag|\bftp\b|unter 9 h/i); eq(one.zu_planende_tage[0].ruhetag, true); assert.deepEqual(one.krafttraining.schwerpunkte, ['Rumpf']);
  assert.ok((await plan()).weeks[0].units.every(u => u.sport !== 'swim')); eq((await plan()).weeks[0].hints.some(h => /Schwimm/.test(h)), false); // die nachgebaute KI schlägt Schwimmen vor, der Server lässt es weg
  // Anhalten, Kostengrenze, ausgelastete KI, Weiter
  await go({ action: 'stop' }); eq((await plan()).state, 'stop'); await s.alarm(); eq(ai.calls.length, 2);
  await s.call('PUT', '/v1/settings', { aiBudget: 0.1 }); await go({ action: 'go' }); await s.alarm(); assert.match((await plan()).message, /Kostengrenze/); eq(ai.calls.length, 2); await s.call('PUT', '/v1/settings', { aiBudget: null });
  ai.status = 529; await go({ action: 'go' }); await s.alarm(); eq((await plan()).state, 'run'); await s.alarm(); eq(ai.calls.length, 3); s.later(3); await s.alarm(); s.later(3); await s.alarm(); assert.match((await plan()).message, /ausgelastet/); eq((await plan()).state, 'stop'); eq(ai.calls.length, 5); ai.status = 200;
  await go({ action: 'go' }); for (let i = 0; i < 20 && (await plan()).state === 'run'; i++) await s.alarm();
  const p = await plan(); assert.deepEqual([p.state, p.done, p.weeks.length], ['ready', 4, 15]); eq(p.weeks[4].open, true); assert.ok(p.weeks[4].hours > 0);
  const x = (await s.get('/v1/export')).data; eq(x.racePlan.state, 'ready'); eq(x.racePlanWeeks.length, 4);
  // Übernehmen: eigene Einheit bleibt, alte der KI im Zeitraum geht, davor bleibt sie. Der Kalender reicht bis zum Rennen.
  await s.storage.put('p:own', { id: 'own', date: '2026-03-18', sport: 'run', name: 'Eigen', note: '', dur: 60, dist: 0, created: 1 }); for (const [k, date] of [['alt', '2026-03-18'], ['vor', T]]) await s.storage.put('p:' + k, { id: k, date, sport: 'run', name: k, note: '', dur: 60, dist: 0, ai: true, created: 1 });
  r = await go({ action: 'apply' }); eq(r.status, 200); { const st = r.data.summary.status.racePlan; assert.deepEqual([st.state, st.until, st.due, st.open, st.auto, st.undo], ['on', '2026-04-12', '2026-04-06', false, false, false]); } eq((await go({ action: 'apply' })).status, 400); eq((await go({ action: 'next' })).status, 400); eq(stored('j:').length, 0);
  const ids = stored('p:'); eq(ids.includes('p:own') && ids.includes('p:vor') && !ids.includes('p:alt'), true); 
  // Block für Block bis zum Rennen, von Hand angestoßen. Jeder kommt als Vorschlag.
  const sizes = []; for (let n = 0; n < 9 && (await plan())?.state === 'on'; n++) {
    s.clock.now = Date.parse((await plan()).due + 'T10:00:00Z'); await s.pushCron(); await s.pushCron(); eq((await plan()).state, 'on'); // ohne Zustimmung nie von selbst
    eq((await go({ action: 'next' })).status, 200); for (let i = 0; i < 20 && (await plan()).state === 'run'; i++) await s.alarm(); sizes.push((await plan()).total); const last = await plan(); r = await go({ action: 'apply' }); eq(r.status, 200);
    if (last.weeks.at(-1).done) { eq(last.weeks.at(-1).phase, 'race'); eq(last.weeks.at(-1).units.every(u => u.date < D), true); }
  }
  assert.deepEqual(sizes, [4, 4, 3]); eq(r.data.summary.status.racePlan, null); eq(input(-1).plan.wochen_bis_wettkampf, 0); eq(input(-1).zu_planende_tage.some(d => d.datum >= D), false); eq(input(-1).vorherige_planwochen.length, 3); eq(ai.batches.size, 0);
  const konzept = [...new Set(ai.calls.map(c => JSON.parse(c.body.messages[0].content).trainingskonzept))]; assert.deepEqual(konzept, ['pyramidal', 'polarisiert 80:20']); eq((await s.get('/v1/summary')).data.goal.style, 'mix'); // Grundlage pyramidal, ab dem Aufbau polarisiert
  const cal = r.data.summary.calendar;
  // Eine späte Woche lässt sich danach einzeln neu planen, mit den Schwerpunkten des Rennens.
  const late = cal.at(-2).monday; eq((await s.post('/v1/ai-draft', { monday: late, hours: 6, focus: [] })).status, 200); eq(input(-1).schwerpunkte_prozent.run, 75); eq('plan' in input(-1), false); eq((await s.post('/v1/ai-clear', {})).data.summary.status.aiPlan.n, 0); { const day = new Date(s.clock.now).toISOString().slice(0, 10); eq([...s.storage.map.values()].some(x => x?.ai && x.date >= day), false); eq(ids.includes('p:own') && s.storage.map.has('p:own'), true); }
});
const planOn = async (s, { days = 110, ...more } = {}) => {
  const go = b => s.post('/v1/ai-race', b), plan = async () => (await s.get('/v1/ai-race')).data.plan, run = async () => { for (let i = 0; i < 60 && (await plan()).state === 'run'; i++) { s.later(6); await s.alarm(); } return plan(); };
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }); const race = (await s.post('/v1/race', { name: 'Geheimlauf', date: addDays(T, days), type: 'olympic', prio: 'A' })).data.summary.season.races[0];
  eq((await go({ action: 'start', race: race.id, start: 'next', auto: true, ...more })).status, 200); await run(); return { go, plan, run, race };
};
const at = (s, date, time = '10:00') => { s.clock.now = Date.parse(`${date}T${time}:00Z`); };
await test('KI-Plan in Blöcken: fragt nach, plant eine Woche vorher weiter, halber Preis, beim Besitzer als Vorschlag', async () => {
  const s = setup(), ai = fakeAI(s), phone = await fakePhone(s), { go, plan } = await planOn(s), said = () => phone.got.map(m => m.body), input = i => JSON.parse(ai.calls.at(i).body.messages[0].content);
  await s.post('/v1/push', { action: 'save', endpoint: phone.endpoint, keys: phone.keys, topics: { coach: true }, times: { today: '07:00', check: '08:00' } });
  eq((await plan()).state, 'ready'); await go({ action: 'apply' }); const before = (await s.get('/v1/summary')).data.status.ai.usd, n = ai.calls.length, hours = (await plan()).weeks.slice(4, 8).map(w => w.hours), kept = [...s.storage.map.values()].filter(x => x?.ai).length;
  at(s, '2026-04-02'); await s.pushCron(); eq(said().length, 0); at(s, '2026-04-03', '05:00'); await s.pushCron(); eq(said().length, 0); at(s, '2026-04-03'); await s.pushCron(); await s.pushCron(); assert.deepEqual(said(), ['Bald kommen deine nächsten Wochen. Ist etwas anders, sag es vorher in der App.']); eq((await plan()).open, true);
  at(s, '2026-04-05'); await s.pushCron(); eq((await plan()).state, 'on'); at(s, '2026-04-06', '05:00'); await s.pushCron(); eq((await plan()).state, 'on'); at(s, '2026-04-06', '08:00'); await s.pushCron(); let p = await plan(); assert.deepEqual([p.state, p.later, p.total], ['run', true, 4]);
  // Sammelauftrag: ohne Ersatzmodell und Datenstrom, wartet, wird danach gelöscht
  ai.batchOpen = true; await s.alarm(); await s.alarm(); s.later(6); await s.alarm(); eq(ai.calls.length, n); const q = ai.batches.get('msgbatch_1'); assert.ok(!('stream' in q.params) && !('fallbacks' in q.params) && !q.headers['anthropic-beta']); eq((await s.post('/v1/ai-draft', { monday: '2026-04-06', hours: 5 })).status, 200);
  const one = ai.calls.length; ai.batchOpen = false; const spent = (await s.get('/v1/summary')).data.status.ai.usd; for (let i = 0; i < 30 && (await plan()).state === 'run'; i++) { s.later(6); await s.alarm(); } p = await plan(); eq(p.state, 'ready'); eq(ai.calls.length, one + 4); assert.ok([...ai.batches.values()].every(b => b.gone)); eq(ai.batchCalls.filter(c => c === 'DELETE id').length, 4);
  const cost = (await s.get('/v1/summary')).data.status.ai.usd - spent; assert.ok(Math.abs(cost - 4 * (3000 * 4 + 8000 * 20) / 1e6 / 2) < 1e-6, String(cost)); assert.ok(before > 0);
  // Umfang nach Phase, obwohl zuletzt nichts trainiert wurde. Die KI kennt die Wochen davor.
  assert.deepEqual(p.weeks.slice(4, 8).map(w => w.hours), hours); eq(input(-4).stunden_diese_woche, hours[0]); eq(input(-4).plan.woche, 5); eq(input(-4).vorherige_planwochen.length, 3); eq('wiedereinstieg' in input(-4).plan, false);
  eq(said().at(-1), 'Deine nächsten Wochen sind geplant. Sieh dir den Vorschlag an.'); eq([...s.storage.map.values()].filter(x => x?.ai).length, kept); eq(p.direct, false);
  // Verwerfen: Der Kalender bleibt, es kommt nichts mehr von selbst. Einschalten geht wieder.
  await go({ action: 'discard' }); p = await plan(); assert.deepEqual([p.state, p.auto, p.until], ['on', false, '2026-04-12']); at(s, '2026-04-08'); await s.pushCron(); eq((await plan()).state, 'on'); await go({ action: 'auto', on: true }); await s.pushCron(); eq((await plan()).state, 'run');
  // Nachts ruht es, nach zwölf Stunden ohne Antwort fragt der Server direkt
  ai.batchOpen = true; at(s, '2026-04-08', '12:00'); await s.alarm(); const calls = ai.batchCalls.length; at(s, '2026-04-08', '23:00'); await s.alarm(); eq(ai.batchCalls.length, calls); at(s, '2026-04-09', '09:00'); await s.alarm(); eq(ai.batchCalls.at(-1), 'POST cancel'); const direct = ai.calls.length; await s.alarm(); eq(ai.calls.length, direct + 1); eq(ai.calls.at(-1).body.stream, true); eq((await plan()).done, 1);
  ai.batchOpen = false; ai.batchFails = true; for (let i = 0; i < 30 && (await plan()).state === 'run'; i++) { s.later(6); await s.alarm(); } eq((await plan()).state, 'ready'); // fehlgeschlagene Aufträge gehen direkt
  // „KI-Plan entfernen“ beendet auch das Weiterplanen
  await go({ action: 'apply' }); await s.post('/v1/ai-clear', {}); eq(await plan(), null); eq([...s.storage.map.keys()].some(k => k.startsWith('j:')), false);
});
await test('KI-Plan in Blöcken: krank, frei und weniger Zeit nur nach Angabe', async () => {
  const s = setup(), ai = fakeAI(s), { go, plan, run } = await planOn(s), input = i => JSON.parse(ai.calls.at(i).body.messages[0].content); await go({ action: 'apply' }); at(s, '2026-03-24');
  for (const bad of [{}, { pause: 'x' }, { pause: 'constructor' }, { from: '2026-03-30' }, { from: '2026-03-30', to: '2026-03-29' }, { from: '2026-02-01', to: '2026-02-02' }, { from: '2026-02-31', to: '2026-04-01' }, { max: 0 }, { note: 'Knie' }]) eq((await go({ action: 'change', ...bad })).status, 400, JSON.stringify(bad));
  const full = (await plan()).weeks.map(w => w.hours), n = ai.calls.length, old = [...s.storage.map.values()].filter(x => x?.ai).map(x => x.id);
  eq((await go({ action: 'change', pause: 'mid' })).status, 200); let p = await plan(); assert.deepEqual([p.state, p.redo, p.total, p.later], ['run', true, 2, false]); p = await run(); eq(p.state, 'ready'); eq(ai.calls.length, n + 2);
  const close = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ${b}`); close(p.weeks[1].hours, full[1] * 0.5); close(p.weeks[2].hours, full[2] * 0.75); eq(input(-1).plan.wiedereinstieg, true); assert.doesNotMatch(JSON.stringify(ai.calls.map(c => c.body.messages)), /krank|pause"/i);
  await go({ action: 'discard' }); p = await plan(); assert.deepEqual([p.state, p.auto, p.change], ['on', true, null]); assert.deepEqual([...s.storage.map.values()].filter(x => x?.ai).map(x => x.id), old); // verworfen: alles wie vorher
  await go({ action: 'change', from: '2026-03-30', to: '2026-04-05', max: null }); p = await run(); eq(p.total, 1); eq(p.weeks[2].units.length, 0); await go({ action: 'apply' }); assert.ok(![...s.storage.map.values()].some(x => x?.ai && x.date >= '2026-03-30' && x.date <= '2026-04-05')); assert.ok([...s.storage.map.values()].some(x => x?.ai && x.date > '2026-04-05'));
  // Frei erst im nächsten Block: keine Anfrage jetzt, aber dann
  const m = ai.calls.length; await go({ action: 'change', from: '2026-04-15', to: '2026-05-20' }); eq((await plan()).state, 'on'); eq(ai.calls.length, m); at(s, '2026-04-03'); await s.pushCron(); at(s, '2026-04-06'); await s.pushCron(); p = await run(); eq(p.weeks[4].units.every(u => u.date < '2026-04-15'), true); eq(p.weeks[5].units.length, 0); close(p.weeks[4].hours, full[4] * 2 / 7); await go({ action: 'apply' }); eq((await plan()).change.off.to, '2026-05-20');
  await go({ action: 'change', max: 1, note: 'Knie zwickt', noteOk: true }); eq((await plan()).state, 'run'); assert.match(JSON.stringify(s.storage.map.get('rennplan')), /zwickt/); p = await run(); assert.ok(p.weeks.slice(3, 8).every(w => !w.done || w.placed || w.hours <= 1)); assert.doesNotMatch(JSON.stringify([...s.storage.map]), /zwickt/);
  await go({ action: 'apply' }); await go({ action: 'end' }); eq(await plan(), null); assert.ok([...s.storage.map.values()].some(x => x?.ai));
});
await test('KI-Plan in Blöcken: bei anderen Konten direkt im Kalender, mit Rückgängig', async () => {
  const base = setup(); fakeAI(base); base.mailOn(); const store = await base.addAccount('anna@example.test', { plus: true, data: { at: 1, v: 1 }, ai: { at: 1 } }), anna = person(base, 'anna@example.test'); await anna.ask(); await settled(); eq((await anna.code(codeIn(base.mails[0]))).status, 200);
  store.http = base.store.http;
  const s = { ...base, storage: store.db, get: p => anna.call('GET', p), post: (p, b) => anna.call('POST', p, b), call: (m, p, b) => anna.call(m, p, b), alarm: async () => { store.db.alarm = null; await store.alarm(); } };
  const { go, plan, run } = await planOn(s), mine = () => [...s.storage.map.values()].filter(x => x?.ai); let p = await plan(); assert.deepEqual([p.state, p.direct, p.undo, p.until], ['on', true, true, '2026-04-12']); const first = mine().length; assert.ok(first > 4);
  await s.storage.put('p:alt', { id: 'alt', date: '2026-04-14', sport: 'run', name: 'alt', note: '', dur: 60, dist: 0, ai: true, created: 1 });
  at(s, '2026-04-03'); await s.pushCron(); at(s, '2026-04-06'); await s.pushCron(); p = await run(); assert.deepEqual([p.state, p.until, p.undo], ['on', '2026-05-10', true]); assert.ok(mine().length > first); eq(s.storage.map.has('p:alt'), false);
  eq((await go({ action: 'undo' })).status, 200); p = await plan(); assert.deepEqual([p.until, p.auto, p.undo], ['2026-04-12', false, false]); eq(s.storage.map.has('p:alt'), true); eq(mine().length, first + 1); eq((await go({ action: 'undo' })).status, 400);
  await go({ action: 'next' }); await run(); at(s, '2026-04-14'); eq((await go({ action: 'undo' })).status, 400); // der Block läuft schon
  // Anpassen und zurücknehmen: dieselben Einheiten wie vorher
  const ids = mine().filter(x => x.date >= '2026-04-14').map(x => x.id).sort(), texts = { ...s.storage.map.get('wochentexte'), '2026-04-13': { text: 'vorher', power: '' } }; s.storage.map.set('wochentexte', texts); await go({ action: 'change', pause: 'short' }); p = await run(); eq(p.undo, true); assert.notDeepEqual(mine().filter(x => x.date >= '2026-04-14').map(x => x.id).sort(), ids); await go({ action: 'undo' }); assert.deepEqual(mine().filter(x => x.date >= '2026-04-14').map(x => x.id).sort(), ids); assert.deepEqual(s.storage.map.get('wochentexte'), texts); eq((await plan()).until, '2026-05-10');
  // Rennen verschoben oder gelöscht
  await go({ action: 'auto', on: true }); const race = (await s.get('/v1/summary')).data.season.races[0]; await s.post('/v1/race', { ...race, date: '2026-05-31' }); at(s, '2026-05-02'); await s.pushCron(); at(s, '2026-05-04'); await s.pushCron(); p = await run(); assert.deepEqual([p.all, p.date, p.until], [11, '2026-05-31', '2026-05-31']);
  eq(p.due, null); at(s, '2026-05-31'); await s.pushCron(); eq(s.storage.map.has('rennplan'), false);
});
await test('Geplante Einheit mit Uhrzeit', async () => {
  const s = setup(), put = b => s.post('/v1/plan', { date: T, sport: 'run', name: 'Lauf', ...b }), today = async () => (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days).find(d => d.date === T).planned;
  await put({ name: 'ohne' }); await put({ name: 'spät', time: '18:30' }); await put({ name: 'früh', time: '06:15' }); eq((await put({ time: '25:00' })).status, 400); eq((await put({ time: '<b>' })).status, 400);
  let l = await today(); assert.deepEqual(l.map(p => [p.name, p.time]), [['früh', '06:15'], ['spät', '18:30'], ['ohne', undefined]]);
  await put({ id: l[0].id, name: 'früh', dur: 600 }); eq((await today())[0].time, '06:15'); await put({ id: l[0].id, name: 'früh', time: '' }); eq((await today()).filter(p => p.time).length, 1);
  await s.post('/v1/plan', { ...l[1], date: addDays(T, 1) }); eq(s.storage.map.get('p:' + l[1].id).time, '18:30');
  const r = await s.post('/v1/library', { plan: l[1].id }), u = r.data.items[0]; eq('time' in u, false); await s.post('/v1/plan', { library: u.id, date: T, time: '12:00' }); eq((await today())[0].time, '12:00');
  const ai = fakeAI(s); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }); await s.post('/v1/ai-draft', { monday: l[1].date && '2026-03-09', hours: 5 }); assert.doesNotMatch(JSON.stringify(ai.calls[0].body.messages), /18:30|12:00/);
});
await test('KI: Krafttrainings pro Woche, Studio und zu Hause', async () => {
  const s = setup(), ai = fakeAI(s), mon = T.slice(0, 8) + '16', day = n => addDays(mon, n), put = b => s.call('PUT', '/v1/strength', b), sent = i => JSON.parse(ai.calls.at(i).body.messages[0].content);
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  eq((await put({ perWeek: 9 })).status, 400); let r = await put({ level: 2, equipment: ['band', 'gym'], days: ['gym', 'home', 'off', 'home', 'home', 'home', 'home'], perWeek: 2 });
  eq(r.data.summary.settings.strengthGoal, 2); eq(r.data.summary.strength.setup.days[0], 'gym'); eq('perWeek' in s.storage.map.get('kraft'), false); eq((await put({ days: ['gym', 'x'] })).data.summary.strength.setup.days.length, 0); await put({ days: ['gym', 'home', 'off', 'home', 'home', 'home', 'home'] });
  const ex = id => ({ id, part: 'main', sets: 3, reps: 8, seconds: 0, rest: 60 }), unit = (n, ids) => ({ date: day(n), sport: 'strength', title: 'Kraft', minutes: 40, distance_m: 0, note: '', steps: [], exercises: ids.map(ex) });
  ai.plan = { summary: 'x', units: [unit(0, ['leg_press']), unit(1, ['leg_press', 'pushup']), unit(2, ['pushup']), unit(4, ['pushup'])] };
  r = await s.post('/v1/ai-draft', { monday: mon, hours: 5, focus: [] }); const input = sent(-1), k = input.krafttraining;
  assert.deepEqual(input.zu_planende_tage.map(d => d.krafttraining), ['Studio', 'Zuhause', 'nein', 'Zuhause', 'Zuhause', 'Zuhause', 'Zuhause']); eq(k.einheiten_pro_woche, 2); assert.deepEqual(Object.keys(k.geräte), ['Studio', 'Zuhause']); assert.ok(!k.geräte.Zuhause.some(g => /Studio/.test(g)));
  const d = r.data.draft || r.data, kraft = d.units.filter(u => u.sport === 'strength'); assert.deepEqual(kraft.map(u => u.date), [day(0), day(1)]); eq(kraft[0].exercises[0].id, 'leg_press'); eq(kraft[1].exercises.some(e => e.id === 'leg_press'), false); assert.match(JSON.stringify(d.hints), /Tag ohne Krafttraining/);
});
await test('KI: Schwachstellen und Ergänzungen nur mit Zustimmung, widerrufbar', async () => {
  const s = setup(), ai = fakeAI(s), put = body => s.call('PUT', '/v1/profile', { body }), ask = async (more = {}) => { eq((await s.post('/v1/ai-draft', { monday: T.slice(0, 8) + '16', hours: 5, focus: [], ...more })).status, 200); return JSON.parse(ai.calls.at(more.note ? -2 : -1).body.messages[0].content).krafttraining; };
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  eq((await s.call('PUT', '/v1/strength', { level: 2, equipment: ['kh'], weak: ['knie'], weakness: 'lauf' })).status, 200); await put({ gear: 'Kettlebell 10 kg', born: 1977, height: 186 });
  let k = await ask(); for (const x of ['schwachstellen', 'schwächste_disziplin', 'ergänzungen']) eq(x in k, false); eq(k.übungen.some(u => 'gut_für' in u), false); assert.doesNotMatch(JSON.stringify(ai.calls.at(-1).body.messages), /Kettlebell 10|1977|186/);
  await put({ ai: 'ja' }); eq('ergänzungen' in await ask(), false); // nur ein echtes Ja zählt
  await put({ ai: true }); k = await ask(); assert.deepEqual([k.schwachstellen, k.schwächste_disziplin, k.ergänzungen], [['Knie'], 'Laufen', 'Kettlebell 10 kg']); assert.ok(k.übungen.some(u => u.gut_für?.[0] === 'Knie')); assert.doesNotMatch(JSON.stringify(ai.calls.at(-1).body.messages), /1977|186/); eq((await s.get('/v1/export')).data.profile.body.ai, T);
  ai.full = true; await ask({ note: 'Knie zwickt', noteOk: true }); eq(JSON.parse(ai.calls.at(-1).body.messages[0].content).ergänzungen, 'Kettlebell 10 kg');
  await put({ gear: 'TRX' }); ai.full = false; eq((await ask()).ergänzungen, 'TRX'); await put({ ai: false }); eq('ergänzungen' in await ask(), false);
});
await test('Idee der Woche: kommt beim Übernehmen mit dem Warum zur Kraft in den Kalender, lässt sich entfernen', async () => {
  const s = setup(), ai = fakeAI(s); ai.full = true; const { go, plan, run } = await planOn(s), notes = async () => (await s.get('/v1/summary')).data.weekNotes; assert.deepEqual(await notes(), {});
  const made = (await plan()).weeks.filter(w => w.done), lift = w => w.units.some(u => u.sport === 'strength'); eq(made.length, 4); assert.ok(made.some(lift)); assert.ok(made.filter(lift).every(w => /Rumpf/.test(w.power)));
  for (const [k, w] of s.storage.map) if (k.startsWith('j:')) s.storage.map.set(k, { ...w, check: 'Knie geschont.' });
  await go({ action: 'apply' }); const want = Object.fromEntries(made.map(w => [w.monday, { text: w.summary, power: lift(w) ? `${w.power} Knie geschont.` : '' }])); assert.deepEqual(await notes(), want); assert.deepEqual((await s.get('/v1/export')).data.weekNotes, want);
  const [first, second] = Object.keys(want); eq((await s.post('/v1/week-note', { monday: first, text: 'x' })).status, 200); eq(first in await notes(), false); eq((await s.post('/v1/week-note', { monday: '__proto__' })).status, 200); eq(Object.keys(await notes()).length, 3);
  const calls = ai.calls.length; await go({ action: 'change', from: second, to: addDays(second, 6) }); await run(); await go({ action: 'apply' }); assert.deepEqual((await notes())[second], { text: 'In dieser Woche hast du frei.', power: '' });
  // Einzelne Woche: Text vom Server, nicht aus der Anfrage
  const d = (await s.post('/v1/ai-draft', { monday: first, hours: 5, focus: [] })).data; await s.post('/v1/ai-apply', { monday: first, units: d.units, summary: 'fremd' }); eq((await notes())[first].text, d.summary); assert.ok(d.summary);
  assert.ok(ai.calls.length > calls); assert.doesNotMatch(JSON.stringify(ai.calls.map(c => c.body.messages)), /Knie geschont|Rumpf <i>/); // Notizen gehen nie an die KI
  at(s, second); await s.post('/v1/ai-clear', {}); assert.deepEqual(Object.keys(await notes()), [first]); // Vergangenes bleibt
});
await test('KI-Plan bis zum Rennen: Freitext nur mit Zustimmung, nur in der Prüfung', async () => {
  const s = setup(), ai = fakeAI(s), go = b => s.post('/v1/ai-race', b), plan = async () => (await s.get('/v1/ai-race')).data.plan, note = 'zieht beim Treppensteigen', stored = k => JSON.stringify([...s.storage.map].filter(([x]) => x.startsWith(k)));
  ai.full = true; await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  const race = (await s.post('/v1/race', { name: 'Geheimlauf', date: addDays(T, 20), type: 'olympic', prio: 'A' })).data.summary.season.races[0].id;
  eq((await go({ action: 'start', race, note })).status, 400); eq(await plan(), null);
  eq((await go({ action: 'start', race, start: 'next', strength: ['sprung', 'knie'], note: note + 'x'.repeat(600), noteOk: true })).status, 200); eq((await s.get('/v1/export')).data.racePlan.note.length, 500);
  await s.alarm(); eq(ai.calls.length, 2); const [a, b] = ai.calls.map(c => c.body), sent = JSON.parse(b.messages[0].content);
  assert.doesNotMatch(JSON.stringify(a), /Treppensteigen/); assert.match(sent.angaben, /Treppensteigen/); assert.deepEqual(sent.schwerpunkte, ['Sprungkraft', 'Knie']); assert.doesNotMatch(JSON.stringify(b.messages), /Geheim|wettkampf|2026/i);
  eq('new_exercises' in b.output_config.format.schema.properties, false); assert.doesNotMatch(b.system, /new_exercises|neu_1/);
  let w = (await plan()).weeks[0], k = w.units.find(u => u.sport === 'strength'); assert.match(w.check, /Druck/); assert.deepEqual(k.exercises.map(e => e.id), ['cat_cow', 'glute_bridge', 'plank']); assert.doesNotMatch(stored('j:'), /Treppensteigen/);
  // Prüfung klappt nicht: Die Krafteinheiten fehlen, nie ungeprüft.
  ai.checkFails = true; for (let i = 0; i < 9 && (await plan()).state === 'run'; i++) await s.alarm();
  const p = await plan(); eq(p.state, 'ready'); w = p.weeks[1]; eq(w.units.some(u => u.sport === 'strength'), false); assert.match(w.hints.join(), /einzeln neu/); assert.doesNotMatch(stored(''), /Treppensteigen/); // fertig: Der Text ist weg
  await go({ action: 'discard' }); await go({ action: 'start', race, note, noteOk: true }); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.doesNotMatch(stored(''), /Treppensteigen/);
});
await test('KI-Plan bis zum Rennen: verwerfen, ändern, löschen, Triathlon', async () => {
  const s = setup(), ai = fakeAI(s), go = b => s.post('/v1/ai-race', b), plan = async () => (await s.get('/v1/ai-race')).data.plan, race = async (name, days, type = 'olympic', prio = 'A') => (await s.post('/v1/race', { name, date: addDays(T, days), type, prio })).data.summary.season.races.find(r => r.name === name);
  await s.call('PUT', '/v1/goal', { aim: 'finish', time: 'unter 3 h', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  const a = await race('Eins', 32), b = await race('Zwei', 33, 'sprint', 'B'), input = () => JSON.parse(ai.calls.at(-1).body.messages[0].content);
  const clash = await go({ action: 'start', race: b.id }); eq(clash.status, 400); assert.match(clash.data.message, /„Eins“/);
  await go({ action: 'start', race: a.id, type: 'olympic', focus: { run: 100 } }); await s.alarm(); assert.match(ai.calls[0].body.system, /Du bist Triathlontrainer/); assert.deepEqual(input().wettkampf, { art: 'olympic', datum: a.date }); eq(input().schwerpunkte_prozent.swim, 30); eq(input().zielzeit, 'unter 3 h'); assert.ok(ai.calls[0].body.output_config.format.schema.properties.units.items.properties.sport.enum.includes('multi'));
  // Verworfen, während die KI rechnet: Nichts bleibt zurück.
  let free; ai.wait = new Promise(r => { free = r; }); const busy = s.alarm(); await new Promise(r => setTimeout(r, 30)); await go({ action: 'discard' }); free(); ai.wait = null; await busy; eq(await plan(), null); eq([...s.storage.map.keys()].some(k => k.startsWith('j:')), false);
  // Angehalten, während die KI rechnet: Die Woche bleibt, danach geht es nicht weiter.
  await go({ action: 'start', race: a.id }); ai.wait = new Promise(r => { free = r; }); const busy2 = s.alarm(); await new Promise(r => setTimeout(r, 30)); await go({ action: 'stop' }); free(); ai.wait = null; await busy2; let p = await plan(); assert.deepEqual([p.state, p.done], ['stop', 1]); const n = ai.calls.length; await s.alarm(); eq(ai.calls.length, n);
  eq((await go({ action: 'apply' })).status, 200); // auch ein angefangener Plan lässt sich übernehmen
  await go({ action: 'start', race: a.id }); await s.post('/v1/race', { ...a, date: addDays(T, 40) }); await s.alarm(); p = await plan(); assert.match(p.message, /geändert/); eq(ai.calls.length, n);
  s.storage.alarm = null; await go({ action: 'discard' }); await go({ action: 'start', race: a.id }); s.storage.alarm = null; await s.get('/v1/summary'); assert.notEqual(await s.storage.getAlarm(), null); // ein fehlender Wecker kommt zurück
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); eq(await plan(), null); eq((await go({ action: 'go' })).status, 400);
});
await test('Wettkampf: Laufen, Rennrad, Gravel', async () => {
  const s = setup(), post = async b => (await s.post('/v1/race', { name: 'X', date: addDays(T, 60), ...b })), first = r => r.data.summary.season.races[0];
  let x = first(await post({ type: 'gravel_long', km: 160, goal: { total: 21600 } })); assert.deepEqual([x.peak, x.km, x.pace.ride.kmh, x.pace.run], [11, 160, 26.7, null]);
  x = first(await post({ id: x.id, type: 'gravel_long' })); eq(x.km, 160); x = first(await post({ id: x.id, type: 'run_half', goal: { total: 6330 } })); eq(x.km, undefined); eq(x.pace.run.perKm, 300); eq((await post({ type: 'run_other', km: 5000 })).status, 400);
});
await test('Formverlauf über Quartale und Jahre: gerechnet, nicht gespeichert', async () => {
  const s = setup(), day = (d, hr, o = {}) => s.storage.put('a:' + d, [{ id: d, date: d, time: '07:00', type: 'road_biking', name: 'X', dur: 3600, dist: 30000, avgHr: hr, watts: 180, zones: [0, 3600, 0, 0, 0], ...o }]); await s.get('/v1/summary');
  for (const [y, hr] of [[2024, 140], [2025, 130]]) for (const m of ['01', '05', '11']) await day(`${y}-${m}-05`, hr);
  await s.storage.put('hr', { max: 188, rest: 50, floors: [94, 113, 132, 150, 169] }); await s.storage.put('aelter', { state: 'done', goal: '2024-01-01', start: '2025-11-01', at: '2024-01-01', gaps: 0 });
  await s.storage.put('n:2024-03-03', [{ id: 'tp1', date: '2024-03-03', time: '', type: 'running', name: 'Übernommen', dur: 3600, dist: 9000, avgHr: 140, zones: [0, 3600, 0, 0, 0] }]);
  const keys = [...s.storage.map.keys()].length, r = await s.get('/v1/form?by=y'); eq(r.status, 200); const ride = r.data.sports.find(x => x.sport === 'ride'); assert.deepEqual([r.data.by, ride.compare.from, ride.compare.to, ride.compare.trend, ride.parts.map(x => x.n)], ['y', '2024-01-01', '2025-01-01', 'better', [3, 3]]); eq(r.data.older.state, 'done');
  const q = (await s.get('/v1/form?by=zz')).data; eq(q.by, 'q'); assert.ok(q.sports[0].parts.every(x => x.from >= '2024-01-01')); eq([...s.storage.map.keys()].length, keys);
  // Nur aus TrainingPeaks: ohne Watt fehlen die Fahrten, nach einer neuen Übernahme mit Watt zählen die Jahre voll.
  for (const k of [...s.storage.map.keys()]) if (/^[an]:/.test(k) || k === 'aelter') s.storage.map.delete(k);
  const send = watts => s.post('/v1/import', { acts: ['2024-01-05', '2024-05-05', '2024-11-05', '2025-01-05', '2025-05-05', '2025-11-05'].map(date => ({ date, list: [{ type: 'cycling', dur: 3600, avgHr: date < '2025' ? 140 : 130, watts }] })) });
  await send(); let f = (await s.get('/v1/form?by=y')).data; eq(f.sports.length, 0); assert.deepEqual(f.noWatts, { n: 6, imported: 6 });
  await send(180); f = (await s.get('/v1/form?by=y')).data; assert.deepEqual([f.noWatts.n, f.sports[0].compare.from, f.sports[0].compare.trend, f.sports[0].parts.map(x => x.n)], [0, '2024-01-01', 'better', [3, 3]]);
  eq((await s.call('GET', '/v1/form', undefined, { Authorization: 'Bearer falsch' })).status, 401);
});
await test('Ältere Wochen für den Endloskalender', async () => {
  const s = setup(), day = addDays(T, -200), get = async before => (await s.get('/v1/weeks?before=' + before)); await s.get('/v1/summary');
  for (const [d, id] of [[day, 501], [addDays(day, -100), 502]]) await s.storage.put('a:' + d, [activity(id, d, '07:00', 'running', 40)].map(a => ({ id: String(id), date: d, time: '07:00', type: 'running', name: 'Alter Lauf', dur: 2400, dist: 8000, avgHr: 130, zones: [0, 2400, 0, 0, 0] })));
  await s.storage.put('n:' + addDays(day, 1), [{ id: 'tp1', date: addDays(day, 1), time: '', type: 'road_biking', name: 'Übernommen', dur: 3600, dist: 0, avgHr: null, zones: [0, 0, 0, 0, 0] }]); await s.storage.put('p:alt', { id: 'alt', date: day, sport: 'run', name: 'Alter Plan', dur: 2400, dist: 0, created: 1 });
  for (const bad of ['', 'x', addDays('2026-03-09', 1), '2027-03-01']) eq((await get(bad)).status, 400);
  // Sprung zu einem Datum: mehr Wochen in einem Zug, aber höchstens 52
  eq((await get('2026-03-09&from=x')).status, 400); eq((await get('2026-03-09&from=2025-12-02')).status, 400); eq((await get('2026-03-09&from=2025-09-29')).data.weeks.length, 23); eq((await get('2026-03-09&from=2026-02-23')).data.weeks.length, 8);
  const far = (await get('2026-03-09&from=2020-01-06')).data; eq(far.more, false); eq(far.weeks.length <= 52, true); eq(far.weeks[0].days.some(d => d.date === addDays(day, -100)), true);
  let before = (await s.get('/v1/summary')).data.calendar[0].monday, all = [], n = 0, r;
  do { r = await get(before); eq(r.status, 200); all = [...r.data.weeks, ...all]; before = addDays(before, -56); } while (r.data.more && ++n < 20);
  eq(n < 20, true); const days = all.flatMap(w => w.days); days.forEach((d, i) => { if (i) eq(d.date, addDays(days[i - 1].date, 1)); }); // lückenlos
  const units = days.flatMap(d => d.units.map(u => u.name)); assert.deepEqual(units, ['Alter Lauf', 'Alter Lauf', 'Übernommen']); eq(all[0].days.some(d => d.date === addDays(day, -100)), true);
  eq(days.find(d => d.date === day).units[0].plan.name, 'Alter Plan'); eq((await s.get('/v1/summary')).data.status.planTo, addDays('2026-03-09', 370));
  eq((await s.post('/v1/plan', { date: addDays(T, 300), sport: 'run', name: 'Weit weg', dur: 1800 })).status, 200); eq((await setup().get('/v1/weeks?before=2026-03-09')).data.more, false);
});
await test('Mitteilungen: Verschlüsselung wie im Beispiel von RFC 8291, Absender', async () => {
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', raw = Push.unb64(pub), jwk = { kty: 'EC', crv: 'P-256', x: Push.b64(raw.slice(1, 33)), y: Push.b64(raw.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, EC = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = { publicKey: await crypto.subtle.importKey('raw', raw, EC, true, []), privateKey: await crypto.subtle.importKey('jwk', jwk, EC, false, ['deriveBits']) };
  const out = await Push.encrypt({ p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, 'When I grow up, I want to be a watermelon', { salt: Push.unb64('DGv6ra1nlYgDCS1FRnbzlw'), pair });
  eq(Push.b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const keys = await Push.newKeys(), h = await Push.sender(keys, 'https://web.push.apple.com/abc', 'https://app.test', 1e12), [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h), [a, b, sig] = t.split('.'); eq(k, keys.pub);
  assert.deepEqual(JSON.parse(Buffer.from(b, 'base64url')), { aud: 'https://web.push.apple.com', exp: 1e9 + 43200, sub: 'https://app.test' });
  const key = await crypto.subtle.importKey('raw', Push.unb64(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); eq(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Push.unb64(sig), new TextEncoder().encode(`${a}.${b}`)), true);
});
// ---------- Stufe 2: Einladung, Einwilligung, KI-Grenzen ----------
const tokenIn = m => /#einladung=([0-9a-f]{64})/.exec(m.text)[1], YES = { adult: true, data: true };
await test('Einladung: nur vom Besitzer, erst mit Betreiber und E-Mail-Versand', async () => {
  const s = setup(), own = browser(s); await own.login(); const inv = b => own.call('POST', '/v1/invites', b), add = { action: 'add', mail: 'Anna@example.test', plus: true };
  eq((await inv(add)).status, 400); s.mailOn(); eq((await inv(add)).status, 400); s.operatorOn(); s.env.BETREIBER_ANSCHRIFT = ''; eq((await inv(add)).status, 400); s.operatorOn(); eq(s.mails.length, 0);
  let r = await inv(add); eq(r.status, 200); eq(r.data.invites[0].mail, 'anna@example.test'); eq(s.mails[0].to, 'anna@example.test'); assert.match(s.mails[0].text, /https:\/\/server\.test\/#einladung=/); assert.match(s.mails[0].text, /Erika Beispiel/);
  const first = tokenIn(s.mails[0]); assert.ok(!JSON.stringify([...s.book.db.map]).includes(first)); assert.ok(!JSON.stringify(r.data).includes(first));
  const anna = browser(s), look = token => anna.call('POST', '/v1/invite-open', { token }), take = (token, b = {}) => anna.call('POST', '/v1/invite-accept', { token, ...YES, ...b });
  eq((await look(first)).data.mail, 'anna@example.test'); await inv(add); eq((await look(first)).status, 400); const token = tokenIn(s.mails[1]); // die neue ersetzt die alte
  for (const t of ['', 'x', '0'.repeat(64), { a: 1 }]) eq((await look(t)).status, 400);
  eq((await anna.call('POST', '/v1/invite-accept', { token, ...YES }, { Origin: 'https://boese.test' })).status, 403);
  eq((await take(token, { data: false })).status, 400); eq((await take(token, { adult: 'ja' })).status, 400); eq((await take(token, { password: 'kurz' })).status, 400);
  const both = await Promise.all([take(token, { password: GOOD }), take(token, { password: GOOD })]); assert.deepEqual(both.map(x => x.status).sort(), [200, 400]); // nur einmal
  const a = person(s, 'anna@example.test'); eq((await a.pass(GOOD)).status, 200); const acc = (await a.call('GET', '/v1/account')).data; assert.ok(acc.consent.data > 0); assert.deepEqual([acc.verified, acc.consent.plus, acc.consent.ai], [true, true, null]);
  for (const m of ['GET', 'POST']) eq((await a.call(m, '/v1/invites', m === 'POST' ? add : undefined)).status, 404); for (const p of ['/plus', '/invite', '/v1/plus', '/cost']) eq((await a.call('POST', p, { plus: true })).status, 404, p);
  r = await inv({}); assert.deepEqual(r.data.accounts.map(x => Object.keys(x)), [['mail', 'plus', 'created']]); eq(r.data.invites.length, 0); eq((await inv(add)).status, 400); eq((await inv({ action: 'weg' })).status, 400);
  // zurückziehen, ablaufen, aufräumen, Fehler beim Versand
  await inv({ ...add, mail: 'b@example.test' }); await inv({ action: 'drop', mail: 'b@example.test' }); eq((await look(tokenIn(s.mails.at(-1)))).status, 400);
  await inv({ ...add, mail: 'c@example.test' }); s.later(7 * 1440 + 1); eq((await look(tokenIn(s.mails.at(-1)))).status, 400); await s.pushCron(); assert.ok(![...s.book.db.map.keys()].some(k => k.startsWith('i:')));
  const o = browser(s); await o.login(); s.mailbox.fail = true; const lines = [], log = console.error; console.error = (...x) => lines.push(x.join(' ')); r = await o.call('POST', '/v1/invites', { ...add, mail: 'd@example.test' }); console.error = log; eq(r.status, 400); assert.ok(!lines.join().includes('@')); assert.ok(![...s.book.db.map.keys()].some(k => k.startsWith('i:')));
  s.mailbox.fail = false; for (let i = 0; i < 25; i++) r = await o.call('POST', '/v1/invites', { ...add, mail: `n${i}@example.test` }); eq(r.status, 400); assert.match(r.data.message, /zu viele/);
});
await test('Einladung: Anmeldung mit Code statt Passwort', async () => {
  const s = setup(); s.mailOn(); s.operatorOn(); await s.post('/v1/invites', { action: 'add', mail: 'anna@example.test' }); const a = person(s, 'anna@example.test');
  eq((await a.call('POST', '/v1/invite-accept', { token: tokenIn(s.mails[0]), ...YES, ai: true })).status, 200); eq((await a.call('GET', '/v1/summary')).data.status.member.plus, false); // Plus lässt sich nicht selbst setzen
  eq((await a.pass('')).status, 401); await a.ask(); await settled(); eq((await a.code(codeIn(s.mails[1]))).status, 200);
});
await test('Einwilligung: ohne sie nur Export, Löschen und Abmelden', async () => {
  const s = setup(); s.mailOn(); const store = await s.addAccount('anna@example.test', null), a = person(s, 'anna@example.test'); await a.ask(); await settled(); await a.code(codeIn(s.mails[0]));
  for (const [m, p] of [['GET', '/v1/summary'], ['POST', '/v1/weight'], ['POST', '/v1/ai-draft']]) { const r = await a.call(m, p, m === 'POST' ? { kg: 60 } : undefined); assert.deepEqual([r.status, r.data.error], [403, 'consent']); }
  eq((await a.call('GET', '/v1/export')).status, 200); eq((await a.call('POST', '/v1/consent', { data: true })).status, 400); eq((await a.call('POST', '/v1/consent', YES)).status, 200);
  eq((await a.call('POST', '/v1/weight', { kg: 60 })).status, 200); assert.ok((await a.call('GET', '/v1/export')).data.consent.data > 0); eq((await s.post('/v1/consent', YES)).status, 400);
  store.member = { ...store.member, data: { at: 1, v: 0 } }; eq((await a.call('GET', '/v1/summary')).status, 403); // neue Fassung des Hinweises
  eq((await a.call('POST', '/v1/delete-all', { confirm: 'ALLES LÖSCHEN' })).status, 200); eq(store.db.map.size, 0);
});
await test('KI mit Plus: Zustimmung, vier Wochen, Grenzen und Kosten', async () => {
  const s = setup(), ai = fakeAI(s); s.mailOn(); const store = await s.addAccount('anna@example.test'), a = person(s, 'anna@example.test'); store.http = s.store.http; await a.ask(); await settled(); await a.code(codeIn(s.mails[0]));
  await a.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }); const mon = '2026-03-16', draft = () => a.call('POST', '/v1/ai-draft', { monday: mon, hours: 5 }), err = async r => (await r).data.error;
  eq(await err(draft()), 'noplus'); eq((await a.call('POST', '/v1/consent', { ai: true })).data.consent.ai > 0, true); eq(await err(draft()), 'noplus'); await a.call('POST', '/v1/consent', { ai: false });
  await s.post('/v1/invites', { action: 'plus', mail: 'anna@example.test', plus: true }); eq(await err(draft()), 'noaiconsent'); eq((await a.call('GET', '/v1/summary')).data.status.aiKey, false); eq(ai.calls.length, 0);
  await a.call('POST', '/v1/consent', { ai: true }); for (let i = 0; i < 4; i++) eq((await draft()).status, 200); const sum = (await a.call('GET', '/v1/summary')).data.status; assert.deepEqual([sum.aiKey, sum.member.weeks], [true, 0]); const n = ai.calls.length; eq(await err(draft()), 'aiweeks'); eq(ai.calls.length, n);
  const cost = (await s.get('/v1/invites')).data.cost; assert.ok(cost.usd > 0); eq(cost.limit, 20); eq((await s.get('/v1/summary')).data.status.ai.usd, 0); assert.ok(Math.abs(cost.usd - sum.ai.usd) < 1e-4);
  await store.db.delete('kiwochen'); await s.post('/v1/invites', { action: 'limit', usd: '0.01' }); eq(await err(draft()), 'aiall'); eq((await s.post('/v1/invites', { action: 'limit', usd: 'x' })).status, 400); await s.post('/v1/invites', { action: 'limit', usd: 20 });
  await store.db.put('kikosten', { '2026-03': { n: 9, usd: 3 } }); eq(await err(draft()), 'aibudget'); await store.db.delete('kikosten');
  // Ein Fehler der KI verbraucht keine Woche
  store.http = async () => new Response('{}', { status: 400 }); eq((await draft()).status, 502); eq(await store.weeksLeft(), 4);
  // Widerruf und Ende von Plus halten den Rennplan an
  await store.db.put('rennplan', { id: 'x', state: 'on', auto: true, date: '2026-09-01', weeks: [] }); await a.call('POST', '/v1/consent', { ai: false }); eq(store.db.map.get('rennplan').auto, false);
  await a.call('POST', '/v1/consent', { ai: true }); await store.db.put('rennplan', { id: 'x', state: 'run', auto: true, next: 9e15, date: '2026-09-01', weeks: [] }); await s.post('/v1/invites', { action: 'plus', mail: 'anna@example.test', plus: false }); eq(store.db.map.get('rennplan').state, 'stop'); eq(store.aiKey, undefined);
});
await test('Mitteilungen: anmelden, Uhrzeit, einmal am Tag, Fehler, abschalten', async () => {
  const s = setup({ iso: '2026-03-10T05:00:00Z' }), p = await fakePhone(s), go = (action, more = {}) => s.post('/v1/push', { action, endpoint: p.endpoint, ...more }); // 6:00 Uhr
  const all = { topics: { today: true, check: true, coach: true }, times: { today: '07:00', check: '08:00' } }, on = (more = {}) => go('save', { keys: p.keys, ...all, ...more });
  let r = await go('state'); eq(r.data.device, null); eq(Push.unb64(r.data.key).length, 65); eq((await go('state')).data.key, r.data.key); eq((await go('test')).status, 400);
  for (const bad of [{ endpoint: 'https://boese.test/x' }, { endpoint: 'http://web.push.apple.com/x' }, { endpoint: 'https://fcm.googleapis.com.boese.test/x' }, { endpoint: 'https://fcm.googleapis.com:8443/x' }, { endpoint: 5 }, { keys: { p256dh: 'x', auth: 'y' } }, { keys: null }, { keys: { ...p.keys, p256dh: Push.b64(new Uint8Array(65).fill(4)) } }, { topics: {} }, { times: { today: '25:00', check: '08:00' } }, { times: null }]) eq((await on(bad)).status, 400, JSON.stringify(bad));
  eq((await s.get('/v1/summary')).data.status.push, 0); r = await on(); eq(r.status, 200); eq((await s.get('/v1/summary')).data.status.push, 1); assert.deepEqual((await go('state')).data.device, all);
  eq((await go('test')).status, 200); eq(p.got[0].title, 'Es klappt'); const c = p.calls[0]; assert.match(c.headers.Authorization, /^vapid t=/); eq(c.headers['Content-Encoding'], 'aes128gcm'); eq(c.redirect, 'manual'); p.got.length = 0;
  await s.post('/v1/plan', { date: T, sport: 'run', name: 'Dauerlauf', note: 'GEHEIM', dur: 2700 }); s.later(1); await s.post('/v1/plan', { date: T, sport: 'strength', name: '', dur: 0 }); await s.post('/v1/plan', { date: addDays(T, 1), sport: 'run', name: 'Morgen', dur: 2700 });
  await s.pushCron(); eq(p.got.length, 0); s.later(60); p.status = 500; await s.pushCron(); eq(p.got.length, 0); // Dienst gestört: beim nächsten Mal noch einmal
  p.status = 201; s.later(5); await s.pushCron(); await s.pushCron(); eq(p.got.length, 1); eq(p.got[0].body, 'Dauerlauf, 45 Minuten\nKrafttraining'); assert.doesNotMatch(JSON.stringify(p.got), /GEHEIM/);
  s.later(55); await s.pushCron(); eq(p.got.length, 2); assert.match(p.got[1].body, /Morgen-Check/); s.later(5); await s.pushCron(); eq(p.got.length, 2);
  // Am nächsten Tag: Check schon ausgefüllt, danach ein freier Tag und ein Wettkampf.
  s.later(24 * 60 - 65); await s.pushCron(); eq(p.got.length, 3); assert.match(p.got[2].body, /^Morgen/); await s.post('/v1/checkin', { feel: 2 }); s.later(60); await s.pushCron(); eq(p.got.length, 3);
  s.later(23 * 60); await s.pushCron(); eq(p.got.length, 3); await s.post('/v1/race', { name: 'Geheimlauf', date: addDays(T, 3), type: 'sprint', prio: 'C' }); s.later(24 * 60); await s.pushCron(); eq(p.got[3].title, 'Heute ist Wettkampftag'); assert.doesNotMatch(JSON.stringify(p.got), /Geheimlauf/);
  // Uhrzeit ändern: spätere gilt noch heute, frühere erst morgen. Nur gewählte Arten.
  await on({ topics: { check: true }, times: { today: '05:00', check: '09:00' } }); s.later(120); await s.pushCron(); eq(p.got.length, 5); await on({ times: { today: '06:55', check: '09:00' } }); await s.pushCron(); eq(p.got.length, 5);
  // Export ohne Zugänge
  const x = await s.get('/v1/export'); assert.deepEqual(Object.keys(x.data.pushDevices[0]).sort(), ['created', 'sent', 'service', 'times', 'topics']); assert.ok(!x.text.includes('geraet-1') && !x.text.includes(p.keys.auth) && !x.text.includes(s.storage.map.get('push').jwk.d));
  p.status = 410; eq((await go('test')).status, 410); eq((await go('state')).data.device, null); p.status = 201; // auf dem Gerät abgeschaltet
  await on(); eq((await go('off')).status, 200); eq((await s.get('/v1/summary')).data.status.push, 0);
  await on(); s.env.APP_PASSWORD = 'neu'; const n = p.calls.length; await s.store.notify(Push.coachText('x')); eq(p.calls.length, n); s.env.APP_PASSWORD = PASSWORD; eq((await go('state')).data.device, null); // neues Passwort: Gerät ist abgemeldet
  await on(); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
await test('Mitteilungen: enden mit der Anmeldung, höchstens zehn Geräte', async () => {
  const s = setup(), b = browser(s), p = await fakePhone(s), all = { topics: { coach: true }, times: { today: '07:00', check: '08:00' } }, n = () => [...s.storage.map.keys()].filter(k => k.startsWith('q:')).length, on = () => b.call('POST', '/v1/push', { action: 'save', endpoint: p.endpoint, keys: p.keys, ...all });
  await b.login(); eq((await on()).status, 200); await s.store.notify(Push.coachText('x')); eq(p.got.length, 1); await b.call('POST', '/v1/logout', {}); eq(n(), 0);
  await b.login(); await on(); s.later(61 * 1440); await s.store.notify(Push.coachText('x')); eq(p.got.length, 1); eq(n(), 0); await b.login(); await on(); await b.call('POST', '/v1/logout-all', {}); eq(n(), 0);
  for (let i = 0; i < 11; i++) eq((await s.post('/v1/push', { action: 'save', endpoint: 'https://fcm.googleapis.com/' + i, keys: p.keys, ...all })).status, i < 10 ? 200 : 400);
});
await test('Mitteilungen des KI-Coachs: fertig und angehalten, nicht beim Anhalten von Hand', async () => {
  const s = setup(), ai = fakeAI(s), p = await fakePhone(s), go = b => s.post('/v1/ai-race', b); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  await s.post('/v1/push', { action: 'save', endpoint: p.endpoint, keys: p.keys, topics: { coach: true }, times: { today: '07:00', check: '08:00' } });
  const race = (await s.post('/v1/race', { name: 'Geheimlauf', date: addDays(T, 13), type: 'sprint', prio: 'A' })).data.summary.season.races[0].id;
  await go({ action: 'start', race }); await go({ action: 'stop' }); eq(p.got.length, 0); await go({ action: 'go' }); await s.alarm(); eq(p.got.length, 0); await s.alarm(); await s.alarm(); assert.deepEqual(p.got.map(m => m.body), ['Dein Plan bis zum Rennen ist fertig.']);
  await go({ action: 'discard' }); await go({ action: 'start', race }); ai.status = 401; await s.alarm(); assert.deepEqual([p.got.length, p.got[1].body], [2, 'Der Plan bis zum Rennen ist angehalten.']); await go({ action: 'discard' }); ai.status = 200;
  p.status = 500; await go({ action: 'start', race }); for (let i = 0; i < 3; i++) await s.alarm(); eq((await s.get('/v1/ai-race')).data.plan.state, 'ready'); p.status = 201; await go({ action: 'discard' }); // gestörter Dienst stört den Plan nicht
  await s.post('/v1/ai-draft', { monday: '2026-03-09', hours: 6, async: true }); for (let i = 0; i < 50 && p.got.length < 3; i++) await new Promise(r => setTimeout(r, 10)); eq(p.got[2].body, 'Dein Wochenplan ist fertig.');
});
await test('KI-Kosten und Grenze', async () => {
  const s = setup(), ai = fakeAI(s), monday = '2026-03-09', cost = async () => (await s.get('/v1/summary')).data.status.ai, draft = () => s.post('/v1/ai-draft', { monday, hours: 6 });
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } });
  await draft(); assert.deepEqual(await cost(), { month: '2026-03', n: 1, usd: 0.172, avg: 0.172 }); // 3000 × 4 + 8000 × 20 je Million
  ai.stop = 'max_tokens'; eq((await draft()).status, 502); eq((await cost()).usd, 0.344); ai.stop = 'end_turn'; // auch Fehlversuche kosten
  ai.usage = { input_tokens: 1, output_tokens: 1, iterations: [{ model: 'claude-opus-5-6', input_tokens: 1000, output_tokens: 0 }, { model: 'ersatz', input_tokens: 1000, output_tokens: 1000 }] };
  await draft(); eq((await cost()).usd, 0.378);
  const put = b => s.call('PUT', '/v1/settings', b);
  eq((await put({ aiBudget: 'x' })).status, 400); eq((await put({ aiBudget: 0.3 })).data.settings.aiBudget, 0.3);
  const n = ai.calls.length, f = await draft(); eq(f.status, 429); assert.match(f.data.message, /Kostengrenze/); eq(ai.calls.length, n);
  eq((await put({ stepGoal: 8000 })).data.settings.aiBudget, 0.3); await put({ aiBudget: null }); eq((await draft()).status, 200);
  assert.deepEqual(Object.keys((await s.get('/v1/export')).data.aiCosts), ['2026-03']);
  s.later(30 * DAY); eq((await cost()).usd, 0);
});
await test('Koppeltraining: Rad und Laufen erfüllen es zusammen', async () => {
  const s = setup({ garmin: { acts: [activity(1, T, '06:00', 'road_biking', 60), activity(2, T, '07:05', 'running', 20)] } }), monday = '2026-03-09';
  await s.post('/v1/ai-apply', { monday, units: [{ date: T, sport: 'multi', name: 'Koppeln', dur: 4800, steps: [{ sport: 'ride', seconds: 3600 }, { sport: 'run', seconds: 1200 }] }] });
  const d = (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days).find(x => x.date === T);
  eq(d.planned.length, 0); assert.deepEqual(d.units.map(u => u.plan?.name), ['Koppeln', 'Koppeln']);
});
await test('Planen: anlegen, verschieben, löschen', async () => {
  const s = setup();
  const later = addDays(T, 3), body = { date: later, sport: 'run', name: ' Dauerlauf ', note: 'locker', dur: 2700, dist: 8000, fremd: 1 };
  let r = await s.post('/v1/plan', body); eq(r.status, 200);
  const found = () => r.data.summary.calendar.flatMap(w => w.days.flatMap(d => d.planned));
  const [p] = found(); assert.deepEqual([p.date, p.name, p.dur, p.dist, 'fremd' in p], [later, 'Dauerlauf', 2700, 8000, false]);
  r = await s.post('/v1/plan', { ...p, date: addDays(T, 5) }); assert.deepEqual(found().map(x => [x.id, x.date]), [[p.id, addDays(T, 5)]]);
  for (const bad of [{ ...body, sport: 'golf' }, { ...body, date: addDays(T, 380) }, { ...body, date: 'x' }, { ...body, id: 'gibtsnicht' }]) eq((await s.post('/v1/plan', bad)).status, 400);
  eq((await s.get('/v1/export')).data.plans.length, 1);
  r = await s.post('/v1/plan', { delete: p.id }); eq(found().length, 0); eq((await s.get('/v1/export')).data.plans.length, 0);
});
await test('Baukasten: Prozent der FTP, Summen und eigene Kennung', async () => {
  const s = setup(); await s.get('/v1/summary'); await s.call('PUT', '/v1/profile', { perf: { ftp: 200 } });
  const step = o => ({ part: 'main', repeat: 1, seconds: 600, meters: 0, zone: 0, rest: 0, text: '', ...o }), day = addDays(T, 2);
  const made = async (steps, o = {}) => { const r = await s.post('/v1/plan', { date: day, sport: 'ride', name: 'Eigen', build: true, steps, ...o }); eq(r.status, 200); return [...s.storage.map.values()].filter(p => p?.name === (o.name || 'Eigen')).at(-1); };
  let p = await made([step({ part: 'warmup', zone: 1 }), step({ repeat: 5, seconds: 240, rest: 120, pct: [94, 88], zone: 1, targets: [{ from: 1 }], fremd: 1 }), step({ pct: [60] }), step({ pct: [5, 999] })]);
  eq(p.dur, 600 + 5 * 240 + 4 * 120 + 600 + 600); eq(p.own, true); eq('fromAi' in p, false);
  assert.deepEqual(p.steps.map(x => [x.zone, x.pct]), [[1, undefined], [4, [88, 94]], [2, [60, 60]], [0, undefined]]); assert.ok(!/targets|fremd/.test(JSON.stringify(p)));
  const shown = (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days).flatMap(d => d.planned).find(x => x.id === p.id);
  assert.deepEqual(shown.steps.map(x => x.targets.map(t => [t.key, t.from, t.to])), [[['ftp', null, 111]], [['ftp', 176, 188]], [['ftp', 120, 120]], []]);
  // Ohne build bleibt der Ablauf: So schicken ältere Apps und das Verschieben die Einheit.
  await s.post('/v1/plan', { ...shown, date: addDays(T, 3), steps: [] }); let q = s.storage.map.get('p:' + p.id); eq(q.steps.length, 4); eq(q.own, true); assert.deepEqual(q.steps[1].pct, [88, 94]);
  // Laufen und Schwimmen: Prozent vom Tempo an der Schwelle, mehr ist schneller. Strecken ergeben die Distanz.
  p = await made([step({ pct: [90], zone: 2, seconds: 0, meters: 400, repeat: 10 })], { sport: 'run', name: 'Lauf', dur: 3000 }); assert.deepEqual([p.steps[0].pct, p.steps[0].zone], [[90, 90], 3]); assert.deepEqual([p.dist, p.dur], [4000, 3000]);
  await s.call('PUT', '/v1/profile', { perf: { runPace: 300, css: 100 } }); const aims = async id => (await s.get('/v1/summary')).data.calendar.flatMap(w => w.days).flatMap(d => d.planned).find(x => x.id === id).steps.map(x => x.targets.map(t => [t.key, t.from, t.to]));
  p = await made([step({ pct: [75] }), step({ pct: [100, 96] }), step({ pct: [105] }), step({ pct: [40, 200], zone: 2 })], { sport: 'run', name: 'Lauf 2' }); assert.deepEqual(p.steps.map(x => x.zone), [1, 4, 5, 2]); assert.deepEqual((await aims(p.id)).slice(0, 3), [[['runPace', 400, 400]], [['runPace', 313, 300]], [['runPace', 286, 286]]]);
  p = await made([step({ pct: [85] }), step({ pct: [92] }), step({ pct: [96] }), step({ pct: [100] }), step({ pct: [105] })], { sport: 'swim', name: 'Bahnen' }); assert.deepEqual(p.steps.map(x => x.zone), [1, 2, 3, 4, 5]); assert.deepEqual((await aims(p.id))[1], [['css', 109, 109]]);
  p = await made([step({ sport: 'strength', pct: [90], zone: 0 })], { sport: 'multi', name: 'Koppel' }); eq('pct' in p.steps[0], false); assert.ok(Array.isArray((await s.get('/v1/summary')).data.zones));
  // Kraft: nur bekannte Übungen, Namen aus der Datenbank
  p = await made(undefined, { sport: 'strength', name: 'Beine', dur: 2400, exercises: [{ id: 'squat_bw', name: '<b>', sets: 9, count: 12, rest: 60 }, { id: 'gibtsnicht', sets: 3 }] }); eq(p.exercises.length, 1); assert.deepEqual([p.exercises[0].name, p.exercises[0].sets, p.exercises[0].count], ['Kniebeuge', 5, 12]);
  // „KI-Plan entfernen“ lässt Eigenes stehen, auch mit Ablauf. Eine umgebaute KI-Einheit zählt weiter zur KI.
  await s.storage.put('p:ki', { id: 'ki', date: day, sport: 'run', name: 'KI', note: '', dur: 1800, dist: 0, steps: [step({ sport: 'run', zone: 2 })], ai: true, created: 1 });
  await s.post('/v1/plan', { id: 'ki', date: day, sport: 'run', name: 'KI neu', build: true, steps: [step({ zone: 3 })] }); eq(s.storage.map.get('p:ki').fromAi, true); eq(s.storage.map.get('p:ki').steps[0].zone, 3);
  eq((await s.post('/v1/ai-clear', {})).data.removed, 1); eq([...s.storage.map.keys()].filter(k => k.startsWith('p:')).length, 6);
  eq((await s.post('/v1/plan', { date: day, sport: 'golf', build: true, steps: [] })).status, 400);
});
await test('Trainingsbibliothek: speichern, ändern, einplanen, löschen', async () => {
  const s = setup(); await s.get('/v1/summary'); const lib = async b => s.post('/v1/library', b), steps = [{ part: 'main', repeat: 4, seconds: 480, rest: 120, pct: [100, 105] }];
  assert.deepEqual((await s.get('/v1/library')).data, { items: [] });
  for (const bad of [{ sport: 'golf', name: 'x' }, { sport: 'ride' }, { sport: 'ride', name: 'x', id: 'weg' }, { plan: 'weg' }]) eq((await lib(bad)).status, 400);
  let r = await lib({ sport: 'ride', name: 'Schwelle <b>', steps }); eq(r.data.items.length, 1); const [u] = r.data.items; assert.deepEqual([u.dur, u.ai, u.steps[0].targets], [4 * 480 + 3 * 120, false, []]);
  eq((await lib({ sport: 'ride', name: 'Schwelle <b>', steps })).status, 400); // genau dieselbe noch einmal
  await s.call('PUT', '/v1/profile', { perf: { ftp: 200 } }); assert.deepEqual((await s.get('/v1/library')).data.items[0].steps[0].targets, [{ key: 'ftp', unit: 'W', from: 200, to: 210 }]); assert.ok(!JSON.stringify(s.storage.map.get('u:' + u.id)).includes('targets'));
  r = await lib({ ...u, name: 'Neu' }); assert.deepEqual(r.data.items.map(x => [x.id, x.name]), [[u.id, 'Neu']]);
  // Aus dem Kalender: ohne Tag, Anpassung und Grund einer Übung
  await s.storage.put('p:k', { id: 'k', date: addDays(T, 1), sport: 'strength', name: '', note: '', dur: 2400, dist: 0, ai: true, adapt: { reasons: ['geheim'] }, created: 1, exercises: [{ id: 'squat_bw', name: 'Kniebeuge', part: 'main', sets: 3, count: 10, time: null, reps: '10', reserve: null, rest: 60, why: 'schont das Knie' }] });
  s.later(1); r = await lib({ plan: 'k' }); const k = r.data.items.find(x => x.sport === 'strength'); eq(k.ai, true); eq(k.name, 'Einheit ohne Titel'); assert.ok(!/Knie"|schont|geheim|adapt/.test(JSON.stringify(k)));
  // Einplanen: eigene Kopie, die „KI-Plan entfernen“ und das Löschen aus der Bibliothek überlebt
  eq((await s.post('/v1/plan', { library: u.id, date: 'x' })).status, 400); eq((await s.post('/v1/plan', { library: 'weg', date: T })).status, 400);
  await s.post('/v1/plan', { library: k.id, date: addDays(T, 2) }); await s.post('/v1/plan', { library: u.id, date: addDays(T, 2) });
  const plans = () => [...s.storage.map.entries()].filter(([id]) => id.startsWith('p:') && id !== 'p:k').map(([, p]) => p); assert.deepEqual(plans().map(p => [p.name, p.own, p.date]), [['Einheit ohne Titel', true, addDays(T, 2)], ['Neu', true, addDays(T, 2)]]); assert.deepEqual(plans()[1].steps[0].pct, [100, 105]);
  await s.post('/v1/ai-clear', {}); eq(plans().length, 2); eq(s.storage.map.has('p:k'), false);
  eq((await s.get('/v1/export')).data.library.length, 2); assert.ok(!(await s.get('/v1/summary')).text.includes('"library"'));
  eq((await lib({ delete: u.id })).data.items.length, 1); eq(plans().length, 2);
  await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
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
  const sw = readFileSync(new URL('app/sw.js', root), 'utf8'), list = new Function(sw.match(/const FILES[^]*?\];/)[0] + sw.match(/const HEAVY[^\n]*/)[0] + 'return [...FILES, ...LAZY]')();
  for (const f of a) assert.ok(statSync(new URL('app/' + f, root)).size <= 25 * 1024 * 1024, f + ' ist zu groß für Cloudflare');
  for (const f of a) if (!/^(sw\.js|index\.html|_headers|.*\.txt)$/.test(f)) assert.ok(list.includes(f), f + ' fehlt in sw.js');
  for (const f of list) assert.ok(f === './' || a.includes(f), f + ' gibt es nicht');
});
await test('Übernahme aus TrainingPeaks', async () => {
  const s = setup(), day = (date, x) => ({ date, ...x }), run = { type: 'running', name: 'Lauf', dur: 3600, dist: 10000, avgHr: 140 };
  eq((await s.call('GET', '/v1/import', undefined, { Authorization: '' })).status, 401);
  let r = await s.post('/v1/import', { days: [day('2024-01-01', { rhr: 48, kg: 75, hrv: 999, geheim: 'x' })], acts: [day('2024-01-01', { list: [{ ...run, notiz: 'privat' }, { ...run, type: 'quatsch' }] })] });
  eq(r.status, 200); assert.deepEqual(r.data, { days: 1, acts: 1, from: '2024-01-01', to: '2024-01-01' });
  await s.post('/v1/import', { days: [day('2024-01-01', { sleep: 27000 })], acts: [day('2024-01-01', { list: [run] })] }); // noch einmal: nichts doppelt, Körperwerte ergänzen sich
  const e = (await s.get('/v1/export')).data; assert.deepEqual(e.importedDays, [{ date: '2024-01-01', rhr: 48, kg: 75, sleep: 27000 }]); eq(e.importedActivities.length, 1); assert.doesNotMatch(JSON.stringify(e), /geheim|privat/);
  for (const b of [{ days: [day('2030-01-01', { kg: 70 })] }, { days: 'x' }, { acts: [null] }, { days: Array(401).fill(day('2024-01-01', {})) }]) eq((await s.post('/v1/import', b)).status, 400);
  const p = (await s.get('/v1/progress?range=m&day=2024-01-15')).data; eq(p.sports.run.n, 1); eq(p.rest.kg, 75); eq(p.first, '2024-01-01');
  s.storage.map.set('d:2025-01-01', { date: '2025-01-01', hrv: 60 }); r = await s.post('/v1/import', { remove: true }); eq(r.data.days + r.data.acts, 0); assert.ok(s.storage.map.has('d:2025-01-01')); assert.ok(![...s.storage.map.keys()].some(k => /^[mn]:/.test(k)));
});
await test('BikeFit: nur nach Zustimmung, nur Zahlen, im Export, löschbar', async () => {
  const s = setup(), post = b => s.post('/v1/bikefit', b), curve = Array(37).fill(100), stats = { knee: { min: 70, max: 145, mean: 110, range: 75, bottom: 143.26, bottomSd: 1, curve, fremd: 1 }, trunk: { min: 30, max: 34, mean: 32, range: 4, bottom: null, bottomSd: null, curve: [1] }, quatsch: { min: 1, max: 2 } };
  const id = (await s.post('/v1/bikes', { name: 'Testrad', kinds: [] })).data.summary.bikes[0].id, fit = { bike: id, type: 'tri', grip: 'aero', effort: 'easy', goal: 'race', side: 'left', level: 'good', turns: 12, cadence: 88.123, stats, sizes: { saddle: 700.4, setback: -20 }, note: 'x'.repeat(300), video: 'geheim', points: [[1, 2]] };
  assert.deepEqual((await s.get('/v1/bikefit')).data, { consent: null, bikes: {}, body: { leg: null, tests: {} }, fits: [] });
  for (const b of [{ action: 'save', fit }, { action: 'body', leg: 90 }, { action: 'bike', bike: id, sizes: {} }]) eq((await post(b)).status, 400); assert.ok(![...s.storage.map.keys()].some(k => /^f:|^bikefit$/.test(k)));
  let r = (await post({ consent: true, action: 'save', fit })).data; const f = r.fits[0]; eq(r.fits.length, 1); eq(r.saved, f.id); assert.ok(r.consent); eq(f.name, 'Testrad'); eq(f.stats.knee.bottom, 143.3); eq(f.stats.knee.curve.length, 37); eq(f.note.length, 200); assert.deepEqual(f.sizes, { saddle: 700, setback: -20 }); assert.deepEqual(Object.keys(f.stats), ['knee', 'trunk']); assert.doesNotMatch(JSON.stringify(r), /geheim|points|fremd/); assert.ok(!f.stats.trunk.curve);
  r = (await post({ action: 'save', id: f.id, fit: { ...fit, note: '', turns: 13 } })).data; eq(r.fits.length, 1); eq(r.fits[0].turns, 13); eq(r.fits[0].note.length, 200);
  for (const x of [{}, { ...fit, stats: {} }, { ...fit, turns: 1 }, { ...fit, sizes: { saddle: 5 } }]) eq((await post({ action: 'save', fit: x })).status, 400);
  eq((await post({ action: 'bike', bike: 'weg', sizes: {} })).status, 400); r = (await post({ action: 'bike', bike: id, sizes: { saddle: 710, crank: 170 } })).data; assert.deepEqual(r.bikes[id], { saddle: 710, crank: 170 });
  r = (await post({ action: 'body', leg: 92.5 })).data; r = (await post({ action: 'body', test: 'kea', value: 151 })).data; r = (await post({ action: 'body', test: 'floor', value: 3.5, date: '2026-03-01' })).data; eq(r.body.leg, 92.5); eq(Object.keys(r.body.tests).length, 2);
  for (const b of [{ leg: 5 }, { test: 'kea', value: 5 }, { test: 'x', value: 5 }, { test: 'kea', value: 150, date: '2099-01-01' }, { test: '__proto__', value: 5 }]) eq((await post({ action: 'body', ...b })).status, 400);
  r = (await post({ action: 'body', test: 'floor', value: null, date: '2026-03-01' })).data; eq(Object.keys(r.body.tests).length, 1); eq((await post({ action: 'quatsch' })).status, 400);
  const e = (await s.get('/v1/export')).data; eq(e.bikefits.length, 1); eq(e.bikefit.body.leg, 92.5); assert.ok(!/bikefit|"f:|Beinl/.test((await s.get('/v1/summary')).text));
  await s.post('/v1/bikes', { delete: id }); r = (await s.get('/v1/bikefit')).data; assert.deepEqual(r.bikes, {}); eq(r.fits[0].name, 'Testrad');
  // Von vorn und hinten (seit 1.43): nur bekannte Zahlen, ohne beide Knie abgelehnt.
  const front = { left: { out: 4.26, path: 9, curve, fremd: 1 }, right: { out: -3, path: 8 }, hipSway: 7, elbows: 110, area: 0.41234, points: [1], hipsMove: 999 }, von = { ...fit, view: 'front', front }; r = (await post({ action: 'save', fit: von })).data; const vf = r.fits.find(x => x.id === r.saved);
  eq(vf.view, 'front'); assert.deepEqual(vf.stats, {}); assert.deepEqual(vf.front, { left: { out: 4.3, path: 9, curve }, right: { out: -3, path: 8 }, hipSway: 7, elbows: 110, area: 0.412 }); assert.ok(!('view' in r.fits.find(x => x.id !== r.saved)));
  for (const x of [{ ...von, front: { ...front, right: null } }, { ...von, front: null }, { ...fit, view: 'oben', stats: {} }]) eq((await post({ action: 'save', fit: x })).status, 400); eq((await s.get('/v1/export')).data.bikefits.length, 2);
  r = (await post({ action: 'stop' })).data; eq(r.consent, null); eq(r.fits.length, 0); assert.ok(![...s.storage.map.keys()].some(k => /^f:|^bikefit$/.test(k)));
  await post({ consent: true, action: 'save', fit }); await s.post('/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); assert.deepEqual([...s.storage.map.keys()], ['meta']);
});
console.log(`Server: ${ok} Prüfungen bestanden${process.exitCode ? ', es gibt FEHLER' : ''}`);
