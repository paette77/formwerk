// Formwerk-Server: Anmeldung, Schnittstelle, Speicher und Abruf-Takt.
import { byTime, withPlanTargets, planEnd, BIKE_KINDS, addDays, diffDays, buildSummary, calendarSpan, calendar, madeByAi, mondayOf, openAi, RACE_TYPES, raceSport, PRIOS, startHours, SPORTS, DEFAULT_SETTINGS, GROUPS, localDate, localToUtc, PAIN, PAST_OLD, SCALES, sportOf, TAU, YESTERDAY } from './model.js';
import { mergeDay } from './normalize.js';
import { createClient, fetchOlder, fetchRange, fetchRaw, PATHS } from './garmin.js';
import { readFile } from './fit.js';
import { curves, DEFAULT_PRIVACY, drift, fromRoute, fromStream, intervals, mergePrivacy, peaks, planned, pulseSeconds, showLaps, showPrivacy, stats, STEP, toLaps, toRoute, toSplits, toStream, unitLoad, zoneTimes } from './detail.js';
import { paceSeconds, swimView, toPool } from './swim.js';
import { Accounts, operator } from './accounts.js';
import { newToken, readLogin, setCookie, sign } from './auth.js';
import { page } from './page.js';
import { BadRequest, isObj, list, numIn, optional, text } from './input.js';
import { cleanTimes, mergeProfile, zones } from './profile.js';
import { cleanBody, cleanFit, cleanSizes, MAX_FITS } from './bikefit.js';
import { cleanUnit, fromPlan, MAX_UNITS, sameUnit } from './library.js';
import { cleanExercises, cleanSteps, CONCEPTS, conceptFor, dayRules, draftHints, intensity, stepTotals, STYLES, styleHints, withTargets } from './session.js';
import { applyOption, restore } from './adapt.js';
import { addChecks, formPeriods, formStart, ownZones, withoutWatts } from './analysis.js';
import { cleanImport, overlay } from './imported.js';
import { MAX_DAYS, progress, RANGES, spans } from './longterm.js';
import { allLogs, mergeSetup, sessionExtras, strengthView } from './strength.js';
import { addCustom, cleanExercise, cleanFocus, cleanNew, coachedMinutes, fitCoached, PLACE_NAMES, spotNames, spots, strengthFrame, strengthInput } from './coach.js';
import { blockDates, blockEnd, cleanChange, cleanMix, laterChange, mixOf, planDates, planWeeks, raceInput, recap, unitSports, withChange } from './raceplan.js';
import { cleanTime, already, CHECK_TEXT, cleanDevice, cleanEndpoint, coachText, deviceId, isDue, localMinutes, MAX_DEVICES, newKeys, push, TEST_TEXT, todayText } from './push.js';
import { AI_SPORTS, AiError, AIMS, AiWait, physioCheck, UNIT_SPORTS, weekDraft } from './ai.js';

const VERSION = '1.59.0';
const NORM_VERSION = 3; // erhöhen, wenn sich das Auslesen ändert: dann wird alles einmal neu geladen
const MIN = 60000;
const FIRST_DAYS = 120;
const KEEP_SESSIONS = 400;
const OLD_WEEKS = 8, MOST_WEEKS = 52; // so viele ältere Wochen je Abruf, höchstens so viele beim Sprung zu einem Datum
const SHOW_DAYS = 125; // so weit zurück rechnet die Übersicht
const FILES = 5, FILES_GAP = 20000, FILE_TRIES = 3; // Originaldateien je Durchgang, Abstand der Durchgänge, Versuche je Datei
const OLDER_YEARS = 3, OLDER_STEP = 28, OLDER_GAP = 20000, OLDER_TRIES = 3; // ältere Daten: Kalenderjahre zurück, Tage je Schritt, Abstand der Schritte, Versuche je Schritt
const DETAIL = 5, READABLE = 2; // erhöhen, wenn aus den Originaldateien mehr gelesen wird: dann werden sie einmal neu geladen
const isRead = (file, type) => file?.v >= (sportOf(type) === 'swim' ? DETAIL : 4); // Stand 5 liest nur beim Schwimmen mehr
const holdsUp = e => ['key', 'rate'].includes(e.kind) || (e.kind === 'other' && (!e.status || e.status >= 500)); // liegt an Garmin, nicht an der Datei
const AI_PER_DAY = 10; // Kostenbremse
const PLUS_WEEKS = 4, PLUS_USD = 3; // Plus: einzelne KI-Wochen im Monat, dazu als Notbremse höchstens so viele US-Dollar je Konto
const CONSENT = 1; // erhöhen, wenn Eingeladene dem Datenschutzhinweis neu zustimmen müssen
const NO_CONSENT = ['GET /v1/ping', 'POST /v1/logout', 'POST /v1/logout-all', 'GET /v1/account', 'POST /v1/account', 'POST /v1/consent', 'GET /v1/export', 'POST /v1/delete-all']; // geht auch ohne Einwilligung
const PLAN_TRIES = 3, PLAN_WAIT = 2 * MIN, BATCH_WAIT = 5 * MIN; // KI-Plan bis zum Rennen: Versuche je Woche und Pause dazwischen
const DAY = 1440 * MIN;
const PUSH_CRON = '*/5 * * * *'; // genau wie in wrangler.jsonc
const LOGIN_DAYS = 60, LOGIN_MAX_DAYS = 365, LOGINS = 20; // Anmeldung endet 60 Tage nach der letzten Nutzung, spätestens nach einem Jahr
const WRONG_MAX = 10, WRONG_WINDOW = 60 * MIN, LOCK = 15 * MIN; // Sperre nach zehn verschiedenen falschen Passwörtern

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const fail = (status, error, message) => json({ error, message }, status);

// ---------- Worker ----------
// Der Speicher liegt fest in der EU. „eu“ nie ändern: sonst entsteht ein neuer, leerer Speicher.
// Dieser Name gehört dem Besitzer. Jedes weitere Konto hat einen eigenen Speicher mit zufälliger, unerratbarer Kennung.
const spaces = env => env.STORE.jurisdiction('eu');
const storeOf = env => { const ns = spaces(env); return ns.get(ns.idFromName('formwerk')); };
const storeById = (env, id) => { const ns = spaces(env); return ns.get(ns.idFromString(id)); }; // wirft bei erfundenen Kennungen
// Liste der Konten, ebenfalls fest in der EU und ohne Gesundheitswerte.
async function accounts(env, path, body = {}) {
  const ns = env.KONTEN.jurisdiction('eu');
  const res = await ns.get(ns.idFromName('konten')).fetch(new Request('https://intern' + path, { method: 'POST', body: JSON.stringify(body) }));
  return { ok: res.ok, status: res.status, data: await res.json() };
}

async function api(request, env, url) {
  if (!env.APP_PASSWORD) return fail(503, 'setup', 'Auf dem Server fehlt das Passwort (APP_PASSWORD).');
  const at = `${request.method} ${url.pathname}`;
  if (at === 'GET /v1/login-options') return json(env.KONTEN ? (await accounts(env, '/options')).data : { mail: false, operator: null });
  if (at === 'POST /v1/login' || at === 'POST /v1/login-code') return signIn(request, env, url, at === 'POST /v1/login-code');
  if (at === 'POST /v1/invite-open' || at === 'POST /v1/invite-accept') return join(request, env, url, at === 'POST /v1/invite-accept');
  // Das App-Passwort öffnet nur den Speicher des Besitzers.
  const login = request.headers.get('Authorization') ? null : readLogin(request);
  if (!login?.id) return storeOf(env).fetch(request);
  let store; try { store = storeById(env, login.id); } catch { await new Promise(r => setTimeout(r, 800)); return fail(401, 'auth', 'Bitte melde dich an.'); }
  return store.fetch(request);
}
// Einladung ansehen oder annehmen. Erst mit der Einwilligung entsteht das Konto mit eigenem Speicher.
async function join(request, env, url, accept) {
  if (request.headers.get('Origin') !== url.origin) return fail(403, 'origin', 'Das geht nur in der App selbst.');
  if (!env.KONTEN) return fail(404, 'notfound', 'Diese Adresse gibt es nicht.');
  let b = {}; try { b = JSON.parse((await request.text()).slice(0, 2000)); } catch { /* bleibt leer */ }
  if (!isObj(b)) b = {};
  const ask = { token: text(b.token, 64), ip: request.headers.get('CF-Connecting-IP') || '' };
  if (!accept) { const r = await accounts(env, '/invite-open', ask); return json(r.data, r.status); }
  if (b.data !== true || b.adult !== true) return fail(400, 'invalid', 'Ohne deine Einwilligung und die Angabe, dass du mindestens 18 bist, geht es nicht.');
  const id = spaces(env).newUniqueId().toString(), r = await accounts(env, '/invite-accept', { ...ask, id, password: b.password });
  return r.ok ? storeById(env, id).fetch(new Request('https://intern/session', { method: 'POST', body: JSON.stringify({ plus: r.data.plus, ai: b.ai === true }) })) : json(r.data, r.status);
}
async function signIn(request, env, url, code) {
  if (request.headers.get('Origin') !== url.origin) return fail(403, 'origin', 'Anmelden geht nur in der App selbst.');
  let b = {}; const raw = (await request.text()).slice(0, 2000);
  try { b = JSON.parse(raw); } catch { /* bleibt leer */ }
  if (!isObj(b)) b = {};
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (code) { if (!env.KONTEN) return fail(409, 'nomail', 'Der Versand von Codes ist noch nicht eingerichtet.'); const r = await accounts(env, '/code', { mail: b.mail, ip }); return json(r.data, r.status); }
  // Ohne E-Mail-Adresse: das App-Passwort des Besitzers.
  if (!b.mail || !env.KONTEN) return storeOf(env).fetch(new Request(request.url, { method: 'POST', headers: request.headers, body: raw }));
  const r = await accounts(env, '/login', { mail: b.mail, password: b.password, code: b.code, ip });
  return r.ok ? storeById(env, r.data.id).fetch(new Request('https://intern/session', { method: 'POST' })) : json(r.data, r.status);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/test') return page(); // „/“ und die übrigen App-Dateien liefert Cloudflare direkt aus (assets in wrangler.jsonc)
    if (!url.pathname.startsWith('/v1/')) return fail(404, 'notfound', 'Diese Adresse gibt es nicht.');
    const origin = request.headers.get('Origin');
    const cors = origin && origin === env.ALLOWED_ORIGIN ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
    } : {};
    let res;
    if (request.method === 'OPTIONS') res = new Response(null, { status: 204 });
    else {
      try { res = await api(request, env, url); } catch (e) { console.error(e?.stack); res = fail(500, 'server', 'Auf dem Server ist etwas schiefgegangen.'); }
    }
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', 'no-store');
    out.headers.set('Vary', 'Origin');
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
  // Garmin gibt es vorerst nur für den Besitzer, Mitteilungen für alle. Ein Fehler bei einem Konto hält die anderen nicht auf.
  async scheduled(event, env) {
    const isPush = event?.cron === PUSH_CRON, wake = async store => { await (await store.fetch(new Request(`https://intern/${isPush ? 'cron-push' : 'cron'}`, { method: 'POST' }))).text(); };
    const others = async () => { if (isPush && env.KONTEN) await Promise.allSettled((await accounts(env, '/ids')).data.ids.map(async id => wake(storeById(env, id)))); };
    const [own] = await Promise.allSettled([wake(storeOf(env)), others()]);
    if (own.status === 'rejected') throw own.reason;
  },
};

// ---------- Eingaben prüfen ----------
function goodDate(v, today) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const ms = Date.parse(v + 'T12:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v && v >= '2000-01-01' && v <= today;
}
function dateArg(v, today) {
  if (v === undefined || v === null || v === '') return today;
  if (!goodDate(v, today)) throw new BadRequest('Das Datum ist ungültig oder liegt in der Zukunft.');
  return v;
}
function levels(obj, allowed) {
  const out = {};
  for (const [k, v] of Object.entries(isObj(obj) ? obj : {})) {
    const n = numIn(v, 1, 5);
    if (Object.hasOwn(allowed, k) && n !== null) out[k] = Math.round(n);
  }
  return out;
}
function cleanCheck(b, date) {
  const h = isObj(b.sleepEst) ? numIn(b.sleepEst.h, 0, 16) : null;
  const q = b.sleepEst?.q;
  let scales = null;
  if (isObj(b.scales)) {
    scales = Object.fromEntries(SCALES.map(k => [k, numIn(b.scales[k], 1, 5)]));
    if (Object.values(scales).some(v => !Number.isInteger(v))) throw new BadRequest('Bitte beantworte alle fünf Fragen.');
  }
  const health = ['ok', 'weak', 'sick'].includes(b.health) ? b.health : b.sick === true ? 'sick' : 'ok';
  return {
    date, sore: levels(b.sore, GROUPS), pain: levels(b.pain, PAIN),
    // „feel“ und „stress“ gab es schon vor den fünf Fragen. Sie werden daraus abgeleitet, die Kraft-Empfehlung rechnet weiter damit.
    feel: scales ? (scales.energy <= 2 ? 1 : scales.energy === 5 ? 3 : 2) : Math.round(numIn(b.feel, 1, 3) ?? 2),
    alc: b.alc === true, stress: scales ? scales.calm <= 2 : b.stress === true, sick: health === 'sick',
    sleepEst: h === null ? null : { h, q: ['schlecht', 'okay', 'gut'].includes(q) ? q : 'okay' },
    health, note: text(b.note, 300), yesterday: (b.past === 2 ? YESTERDAY : PAST_OLD).filter(k => list(b.yesterday, 20).includes(k)), ...(b.past === 2 ? { past: 2 } : {}), ...(scales ? { scales } : {}),
  };
}
function cleanPlan(b, today, until) {
  const { from, to: last } = calendarSpan(today, until), end = planEnd(today), to = last > end ? last : end; // until: letzter Tag mit Plan
  if (!goodDate(b.date, to) || b.date < from) throw new BadRequest('An diesem Tag lässt sich nichts planen.');
  if (!SPORTS.includes(b.sport)) throw new BadRequest('Bitte eine Sportart wählen.');
  return {
    date: b.date, sport: b.sport, name: text(b.name, 80), note: text(b.note, 500),
    dur: Math.round(numIn(b.dur, 0, 86400) ?? 0), dist: Math.round(numIn(b.dist, 0, 1_000_000) ?? 0),
    ...(b.time ? { time: cleanTime(b.time) } : {}), // freiwillig, „17:30“ (seit 1.57)
  };
}
const noSwim = time => time && { ...time, days: time.days?.map(d => ({ ...d, swim: false })) };
function cleanRace(b, today, old) {
  if (b.prio !== undefined && !PRIOS.includes(b.prio)) throw new BadRequest('Bitte A, B oder C wählen.');
  if (!goodDate(b.date, addDays(today, 400)) || b.date < addDays(today, -KEEP_SESSIONS)) throw new BadRequest('Dieses Datum ist nicht möglich.');
  if (!Object.hasOwn(RACE_TYPES, b.type)) throw new BadRequest('Bitte eine Distanz wählen.');
  const name = text(b.name, 80);
  if (!name) throw new BadRequest('Bitte einen Namen angeben.');
  const peak = numIn(b.peak, 1, 40) ?? RACE_TYPES[b.type].peak;
  // Ältere Apps schicken nur „main“. Das Feld bleibt, weil auch ältere Einträge und das Krafttraining damit rechnen.
  const prio = PRIOS.includes(b.prio) ? b.prio : b.main !== false ? 'A' : ['B', 'C'].includes(old?.prio) ? old.prio : 'C';
  // Strecke, Schwerpunkte und Zielzeit für die KI (seit 1.35). Fehlen sie, bleibt der alte Stand, solange die Sportart gleich ist.
  const sport = raceSport(b.type), was = old && raceSport(old.type) === sport ? old : {};
  // Für Triathlon stehen Schwerpunkte und Zielzeit im Ziel.
  const own = sport !== 'tri', km = !own ? null : 'km' in b ? optional(b.km, 1, 2000, 'Strecke in km') : was.km ?? null, focus = !own ? null : b.focus ? cleanMix(b.focus) : was.focus || null;
  const time = !own ? null : 'time' in b ? text(b.time, 40) : was.time ?? null;
  return { date: b.date, type: b.type, name, peak, prio, main: prio === 'A', ...(km ? { km } : {}), ...(focus ? { focus } : {}), ...(time === null ? {} : { time }), ...('goal' in b ? { goal: cleanTimes(b.goal) } : {}) };
}
function cleanGoal(b, old) {
  if (!Object.hasOwn(AIMS, b.aim)) throw new BadRequest('Bitte ein Ziel wählen.');
  const focus = Object.fromEntries(AI_SPORTS.map(s => [s, Math.round(numIn(b.focus?.[s], 0, 100) ?? 0)]));
  if (Object.values(focus).reduce((a, x) => a + x, 0) !== 100) throw new BadRequest('Die Schwerpunkte müssen zusammen 100 % ergeben.');
  const sport = v => (AI_SPORTS.includes(v) ? v : '');
  return { aim: b.aim, time: text(b.time, 40), weak: sport(b.weak), strong: sport(b.strong), focus, wishes: text(b.wishes, 500), style: STYLES.includes(b.style) ? b.style : old?.style || '' };
}
function cleanSession(s, now, today, tz) {
  if (!isObj(s)) return null;
  const id = text(s.id, 65);
  if (!/^[\w.:-]{1,64}$/.test(id) || !goodDate(s.date, today) || s.date < addDays(today, -KEEP_SESSIONS)) return null;
  const limit = now + 10 * MIN;
  let start = numIn(s.start, 1, limit), end = numIn(s.end, 1, limit);
  if (start === null && end === null) { start = localToUtc(s.date, '12:00', tz); end = start; }
  start ??= end; end ??= start;
  if (end < start || end - start > 24 * 60 * MIN) return null;
  const muscles = v => [...new Set(list(v, 16).filter(m => typeof m === 'string' && Object.hasOwn(TAU, m)))];
  return {
    id, date: s.date, start, end, name: text(s.name, 80), sig: text(s.sig, 64), ...sessionExtras(s),
    exercises: list(s.exercises, 40).filter(isObj).map(e => {
      const primary = muscles(e.muscles?.primary);
      return {
        id: text(e.id, 64), name: text(e.name, 80),
        muscles: { primary, secondary: muscles(e.muscles?.secondary).filter(m => !primary.includes(m)) },
        sets: list(e.sets, 40).filter(isObj).map(x => ({
          reps: numIn(x.reps, 0, 1000), kg: numIn(x.kg, 0, 2000), sec: numIn(x.sec, 0, 36000), rir: numIn(x.rir, 0, 20),
        })),
      };
    }),
  };
}

// ---------- Durable Object ----------
export { Accounts };
const weekNote = (w, units) => { const t = w.summary || '', power = units.some(u => u.sport === 'strength') ? [w.power, w.check].filter(Boolean).join(' ') : ''; return t || power ? { text: t, power } : null; };

export class Store {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.db = ctx.storage;
    this.env = env;
    this.region = ctx.id?.jurisdiction || null; // „eu“, wenn der Speicher wirklich in der EU liegt
    this.tz = env.TZ || 'Europe/Berlin';
    this.now = () => Date.now();
    this.http = (...a) => fetch(...a);
    this.running = null;
    this.job = null; // laufender KI-Entwurf
    this.epoch = 0; // zählt beim Löschen hoch, damit ein laufender Abruf danach nichts mehr speichert
  }
  today() { return localDate(this.now(), this.tz); }
  // Besitzer ist nur, wessen Speicher „formwerk“ heißt. Das steht in der Kennung selbst und lässt sich nicht von außen setzen.
  get id() { return this.ctx.id.toString(); }
  get owner() { return this.isOwner ??= this.id === spaces(this.env).idFromName('formwerk').toString(); }
  // Die Schlüssel gehören dem Besitzer: Andere Konten bekommen nie seine Garmin-Daten und verbrauchen nie sein KI-Guthaben.
  get garminKey() { return this.owner ? this.env.GARMIN_API_KEY : undefined; }
  // KI bei anderen nur mit Plus und eigener Zustimmung. „zugang“: Plus und Einwilligungen mit Tag, wird vor jeder Anfrage und jedem Wecker geladen.
  get aiKey() { return this.owner || (this.agreed && this.member.plus && this.member.ai) ? this.env.ANTHROPIC_API_KEY : undefined; }
  get agreed() { return this.owner || this.member?.data?.v === CONSENT; }
  async ready() { if (!this.owner && !this.member) this.member = (await this.db.get('zugang')) || { plus: !!(await this.accountInfo())?.plus, data: null, ai: null }; }
  async setMember(more) { this.member = { ...this.member, ...more }; await this.db.put('zugang', this.member); if (!this.aiKey) await this.stopPlanning(); }
  async stopPlanning() {
    const r = await this.db.get('rennplan'); if (!r) return;
    await this.db.put('rennplan', { ...r, auto: false, ...(r.state === 'run' ? { state: 'stop', next: null, message: 'Die KI darf gerade nicht für dich planen.' } : {}) });
  }

  // Höchstens 100 Schlüssel je Aufruf.
  // to: erster Schlüssel, der nicht mehr dazugehört.
  async listAll(prefix, from = '', to = '') {
    const out = {};
    const end = to ? { end: prefix + to } : {}; let opts = { prefix, limit: 100, ...(from ? { start: prefix + from } : {}), ...end };
    for (;;) {
      const part = await this.db.list(opts);
      let last = null;
      for (const [k, v] of part) { out[k.slice(prefix.length)] = v; last = k; }
      if (part.size < 100) return out;
      opts = { prefix, limit: 100, startAfter: last, ...end };
    }
  }
  async putAll(entries) {
    const all = Object.entries(entries);
    for (let i = 0; i < all.length; i += 100) await this.db.put(Object.fromEntries(all.slice(i, i + 100)));
  }
  async deleteKeys(keys) {
    for (let i = 0; i < keys.length; i += 100) await this.db.delete(keys.slice(i, i + 100));
  }
  async meta() { return (await this.db.get('meta')) || {}; }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      await this.ready();
      if (url.pathname === '/plus') { await this.setMember({ plus: (await request.json()).plus === true }); return json({ ok: true }); } // nur vom Speicher des Besitzers
      if (url.pathname === '/cron') { await this.refresh('cron'); await this.filesSoon(); return json({ ok: true }); }
      if (url.pathname === '/cron-push') { await Promise.all([this.pushDue(), this.planDue().catch(e => console.error(e?.stack))]); return json({ ok: true }); }
      if (url.pathname === '/session') { const b = JSON.parse(await request.text() || 'null'), at = this.now(); if (b && !this.owner) await this.setMember({ plus: b.plus, data: { at, v: CONSENT }, ai: b.ai ? { at } : null }); return await this.session(); } // nur vom Worker, nachdem die Kontenliste zugestimmt hat
      if (url.pathname === '/v1/login' && request.method === 'POST') return await this.login(request);
      const access = await this.access(request, url);
      if (access.denied) return access.denied;
      const res = await this.handle(request, url, access.key);
      if (access.cookie && !res.headers.has('Set-Cookie')) res.headers.append('Set-Cookie', access.cookie);
      return res;
    } catch (e) {
      if (e instanceof BadRequest) return fail(400, 'invalid', e.message);
      console.error(e?.stack); // nur der Programmfehler, keine Werte
      return fail(500, 'server', 'Auf dem Server ist etwas schiefgegangen.');
    }
  }
  async handle(request, url, loginKey) {
    try {
      const handler = this.routes[`${request.method} ${url.pathname}`];
      if (!handler) return fail(404, 'notfound', 'Diese Adresse gibt es nicht.');
      if (!this.agreed && !NO_CONSENT.includes(`${request.method} ${url.pathname}`)) return fail(403, 'consent', 'Dafür braucht die App zuerst deine Einwilligung.');
      let body = {};
      if (request.method !== 'GET') {
        const raw = await request.text();
        if (raw.length > 2_000_000) return fail(413, 'toolarge', 'Das sind zu viele Daten auf einmal.');
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new BadRequest('Die Daten sind nicht lesbar.'); }
        if (!isObj(body)) throw new BadRequest('Die Daten sind nicht lesbar.');
      }
      return await handler.call(this, url.searchParams, body, loginKey, url.origin);
    } catch (e) {
      if (e instanceof BadRequest) return fail(400, 'invalid', e.message);
      console.error(e?.stack); // nur der Programmfehler, keine Werte
      return fail(500, 'server', 'Auf dem Server ist etwas schiefgegangen.');
    }
  }

  // ---------- Anmeldung ----------
  // null, wenn das Passwort stimmt, sonst die Fehlerantwort. Dasselbe falsche Passwort zählt nur einmal:
  // Ein altes Gerät mit altem Passwort löst so keine Sperre aus.
  async passwordError(given) {
    const secret = this.env.APP_PASSWORD;
    const [a, b] = await Promise.all([sign(secret, given), sign(secret, secret)]);
    const now = this.now(), state = (await this.db.get('sperre')) || {};
    if (state.until > now) return fail(429, 'locked', `Zu viele falsche Passwörter. Bitte in ${Math.ceil((state.until - now) / MIN)} Minuten noch einmal.`);
    if (a === b) return null;
    if (given) {
      const wrong = (state.wrong || []).filter(w => w.at > now - WRONG_WINDOW), id = a.slice(0, 16);
      if (!wrong.some(w => w.id === id)) wrong.push({ id, at: now });
      await this.db.put('sperre', wrong.length >= WRONG_MAX ? { until: now + LOCK } : { wrong });
    }
    return this.denied('Das Passwort stimmt nicht.');
  }
  async denied(message) { await new Promise(r => setTimeout(r, 800)); return fail(401, 'auth', message); }

  // Zugang mit Passwort (Trainings-App, Testseite, bisherige App) oder mit dem Anmeldeschlüssel im Cookie.
  async access(request, url) {
    const header = request.headers.get('Authorization');
    if (header) return { denied: this.owner ? await this.passwordError(header.replace(/^Bearer /, '')) : await this.denied('Bitte melde dich an.') };
    const token = readLogin(request)?.token;
    if (!token) return { denied: await this.denied('Bitte melde dich an.') };
    if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) return { denied: fail(403, 'origin', 'Diese Anfrage kommt von einer fremden Seite.') };
    const key = 'l:' + await sign(this.env.APP_PASSWORD, token), now = this.now(), login = await this.db.get(key);
    if (!login || login.until <= now) return { denied: await this.denied('Du bist abgemeldet. Bitte melde dich neu an.') };
    if (now - login.last < DAY) return { key };
    const until = Math.min(now + LOGIN_DAYS * DAY, login.created + LOGIN_MAX_DAYS * DAY);
    await this.db.put(key, { ...login, last: now, until });
    return { key, cookie: setCookie(this.cookieValue(token), Math.floor((until - now) / 1000)) };
  }
  async logins() { const now = this.now(); return Object.entries(await this.listAll('l:')).filter(([, l]) => l.until > now).sort((a, b) => b[1].last - a[1].last); }
  cookieValue(token) { return this.owner ? token : `${this.id}.${token}`; }
  async login(request) { // die Herkunft hat der Worker schon geprüft
    if (!this.owner) return this.denied('Bitte melde dich an.');
    let given = '';
    try { given = JSON.parse((await request.text()).slice(0, 2000)).password; } catch { /* bleibt leer */ }
    const error = await this.passwordError(typeof given === 'string' ? given : '');
    return error || this.session();
  }
  async session() {
    const token = newToken(), key = 'l:' + await sign(this.env.APP_PASSWORD, token), now = this.now();
    // Abgelaufene Anmeldungen und die ältesten über der Höchstzahl aufräumen.
    const keep = new Set((await this.logins()).slice(0, LOGINS - 1).map(([k]) => 'l:' + k));
    await this.deleteKeys(Object.keys(await this.listAll('l:')).map(k => 'l:' + k).filter(k => !keep.has(k)));
    await this.db.put(key, { created: now, last: now, until: now + LOGIN_DAYS * DAY });
    // device: Daran merkt die App, ob sich auf demselben Gerät jemand anderes anmeldet.
    const res = json({ ok: true, app: 'formwerk', version: VERSION, owner: this.owner, device: (await sign(this.env.APP_PASSWORD, 'geraet:' + this.id)).slice(0, 16) });
    res.headers.append('Set-Cookie', setCookie(this.cookieValue(token), LOGIN_DAYS * 86400));
    return res;
  }

  // ---------- Konto ----------
  async accountInfo() { return this.env.KONTEN ? (await accounts(this.env, '/info', { id: this.id })).data : null; }
  async account(b, login) {
    if (!this.env.KONTEN) return fail(409, 'noaccounts', 'Konten sind auf diesem Server nicht eingerichtet.');
    const action = text(b.action, 20), proof = typeof b.proof === 'string' ? b.proof : ''; let proved = false;
    // Der Besitzer darf sich auch mit dem App-Passwort ausweisen. Ohne eigenes Passwort zählt dafür dieselbe Sperre wie beim Anmelden.
    if (this.owner && proof) {
      if ((await this.accountInfo()).password) { const [x, y] = await Promise.all([proof, this.env.APP_PASSWORD].map(v => sign(this.env.APP_PASSWORD, v))); proved = x === y; }
      else {
        const error = await this.passwordError(proof);
        if (error) return error.status === 401 ? fail(400, 'invalid', 'Dein jetziges Passwort stimmt nicht.') : error; // 401 hieße für die App „abgemeldet“
        proved = true;
      }
    }
    const r = await accounts(this.env, '/act', { id: this.id, owner: this.owner, proved, action, proof, proofCode: text(b.proofCode, 20), mail: b.mail, password: b.password, code: text(b.code, 20) });
    // Neue Zugangsdaten beenden alle anderen Anmeldungen.
    if (r.ok && r.data.changed) {
      await this.deleteKeys(Object.keys(await this.listAll('l:')).map(k => 'l:' + k).filter(k => k !== login));
      await this.dropDevices(d => d.login && d.login !== login);
    }
    return json(r.data, r.status);
  }
  // Einwilligungen eines eingeladenen Kontos. Die zum Speichern endet nur mit dem Konto selbst.
  async consent(b) {
    if (this.owner) throw new BadRequest('Das gilt nur für eingeladene Konten.');
    const at = this.now(), more = {};
    if (b.data === true) { if (b.adult !== true) throw new BadRequest('Die App ist erst ab 18 Jahren.'); more.data = { at, v: CONSENT }; }
    if (typeof b.ai === 'boolean') more.ai = b.ai ? { at } : null;
    await this.setMember(more);
    return json({ ok: true, consent: this.memberView() });
  }
  memberView() { const { plus, data, ai } = this.member; return { plus, data: data?.at || null, ai: ai?.at || null }; }
  // Eingeladene verwalten, nur für den Besitzer. Er sieht Adressen und Plus, nie Trainings- oder Gesundheitsdaten.
  async invites(b, origin) {
    if (!this.owner || !this.env.KONTEN) return fail(404, 'notfound', 'Diese Adresse gibt es nicht.');
    const path = { add: '/invite', drop: '/invite-drop', plus: '/plus', limit: '/limit' }[b.action];
    if (b.action && !path) throw new BadRequest('Das geht nicht.');
    if (path) {
      const r = await accounts(this.env, path, { mail: b.mail, plus: b.plus, usd: b.usd, origin }); if (!r.ok) return json(r.data, r.status);
      if (b.action === 'plus') await storeById(this.env, r.data.id).fetch(new Request('https://intern/plus', { method: 'POST', body: JSON.stringify({ plus: r.data.plus }) }));
    }
    return json((await accounts(this.env, '/invites', { month: this.today().slice(0, 7) })).data);
  }
  loggedOut() { const res = json({ ok: true }); res.headers.append('Set-Cookie', setCookie('', 0)); return res; }

  routes = {
    'POST /v1/logout': async (q, b, key) => { if (key) { await this.db.delete(key); await this.dropDevices(d => d.login === key); } return this.loggedOut(); },
    'POST /v1/logout-all': async () => { await this.deleteKeys(Object.keys(await this.listAll('l:')).map(k => 'l:' + k)); await this.dropDevices(() => true); return this.loggedOut(); },
    'GET /v1/account': async () => json({ owner: this.owner, ...await this.accountInfo(), ...(this.owner ? {} : { consent: this.memberView() }) }),
    'POST /v1/consent': (q, b) => this.consent(b),
    'GET /v1/invites': (q, b, key, origin) => this.invites({}, origin),
    'POST /v1/invites': (q, b, key, origin) => this.invites(b, origin),
    'POST /v1/account': (q, b, key) => this.account(b, key),
    'GET /v1/ping': async () => {
      const m = await this.meta();
      return json({ ok: true, app: 'formwerk', version: VERSION, garminKey: !!this.garminKey, lastOk: m.lastOk || null, error: m.error || null, paused: !!m.paused, region: this.region });
    },
    'GET /v1/summary': async q => {
      await this.refresh(q.get('force') === '1' ? 'force' : 'open');
      return json(await this.summary());
    },
    'GET /v1/today': async () => {
      await this.refresh('open');
      const s = await this.summary();
      const { status, score, color, title, provisional, estimated } = s.recovery;
      return json({ date: s.today, recovery: { status, score, color, title, provisional, estimated }, recommendation: s.recommendation, muscles: s.muscles });
    },
    'POST /v1/sessions': (q, b) => this.saveSessions(b),
    'GET /v1/progress': q => this.progress(q),
    'GET /v1/form': q => this.formLong(q),
    'GET /v1/weeks': q => this.weeks(q),
    'GET /v1/older': async () => { await this.filesSoon(); return json(await this.olderState()); },
    'POST /v1/older': (q, b) => this.setOlder(b),
    'GET /v1/import': async () => json(await this.importState()),
    'POST /v1/import': (q, b) => this.saveImport(b),
    'GET /v1/strength': async () => json({ logs: allLogs(Object.values(await this.listAll('s:')), await this.listAll('e:')) }),
    'PUT /v1/strength': async (q, b) => {
      // Die Anzahl pro Woche ist dasselbe wie das Wochenziel und steht nur dort.
      if ('perWeek' in b) { if (![1, 2, 3].includes(b.perWeek)) throw new BadRequest('Diese Anzahl ist nicht möglich.'); await this.db.put('settings', { ...await this.settings(), strengthGoal: b.perWeek }); }
      await this.db.put('kraft', mergeSetup(await this.db.get('kraft'), b, this.now(), this.today()));
      return json({ ok: true, summary: await this.summary() });
    },
    'GET /v1/checkin': async q => {
      const date = dateArg(q.get('date'), this.today());
      return json({ date, checkin: (await this.db.get('c:' + date)) || null });
    },
    'POST /v1/checkin': async (q, b) => {
      const date = dateArg(b.date, this.today());
      const checkin = cleanCheck(b, date);
      await this.db.put('c:' + date, checkin);
      return json({ ok: true, checkin, summary: await this.summary() });
    },
    'GET /v1/weight': async () => json({ weights: Object.values(await this.listAll('w:')) }),
    'POST /v1/weight': async (q, b) => {
      const date = dateArg(b.date, this.today());
      if (b.kg === null) await this.db.delete('w:' + date);
      else {
        const kg = numIn(b.kg, 25, 300);
        if (kg === null) throw new BadRequest('Das Gewicht muss zwischen 25 und 300 kg liegen.');
        await this.db.put('w:' + date, { date, kg: Math.round(kg * 10) / 10 });
      }
      return json({ ok: true, summary: await this.summary() });
    },
    'POST /v1/plan': (q, b) => this.savePlan(b),
    'GET /v1/bikefit': () => this.bikefit(),
    'POST /v1/bikefit': (q, b) => this.saveBikefit(b),
    'GET /v1/library': () => this.library(),
    'POST /v1/library': (q, b) => this.saveLibrary(b),
    'POST /v1/adapt': (q, b) => this.adapt(b),
    'GET /v1/unit': q => this.unitDetail(q),
    'POST /v1/privacy': (q, b) => this.savePrivacy(b),
    'POST /v1/bikes': (q, b) => this.saveBikes(b),
    'POST /v1/unit-bike': (q, b) => this.saveUnitBike(b),
    'POST /v1/rating': (q, b) => this.saveRating(b),
    'POST /v1/pair': (q, b) => this.savePair(b),
    'POST /v1/race': (q, b) => this.saveRace(b),
    'PUT /v1/goal': async (q, b) => {
      await this.db.put('goal', cleanGoal(b, await this.db.get('goal')));
      return json({ ok: true, summary: await this.summary() });
    },
    'PUT /v1/profile': async (q, b) => {
      await this.db.put('profile', mergeProfile(await this.db.get('profile'), b, this.today()));
      return json({ ok: true, summary: await this.summary() });
    },
    'POST /v1/ai-draft': (q, b) => this.aiDraft(b),
    'GET /v1/ai-draft': async () => { const d = await this.draft(); return json({ draft: d && await this.draftView(d) }); },
    'POST /v1/ai-discard': async () => { if (!this.job) await this.db.delete('entwurf'); return json({ ok: true, summary: await this.summary() }); },
    'POST /v1/ai-apply': (q, b) => this.aiApply(b),
    'POST /v1/ai-clear': () => this.aiClear(),
    'POST /v1/week-note': async (q, b) => { await this.weekNotes({ [text(b.monday, 10)]: null }); return json({ ok: true, summary: await this.summary() }); }, // nur entfernen
    'GET /v1/ai-race': async () => json({ plan: await this.racePlanView() }),
    'POST /v1/ai-race': (q, b) => this.racePlanDo(b),
    'POST /v1/push': (q, b, key) => this.pushDo(b, key),
    'POST /v1/exercise': (q, b) => this.dropExercise(b),
    'POST /v1/plan-swap': (q, b) => this.swapExercise(b),
    'POST /v1/week': (q, b) => this.saveWeek(b),
    'GET /v1/settings': async () => json({ settings: await this.settings() }),
    'PUT /v1/settings': async (q, b) => {
      const settings = await this.settings();
      for (const [key, max] of [['strengthGoal', 14], ['rideGoal', 14], ['stepGoal', 50000]]) {
        if (!(key in b)) continue;
        const n = numIn(b[key], 0, max);
        if (n === null) throw new BadRequest('Dieses Ziel ist nicht möglich.');
        settings[key] = Math.round(n);
      }
      if ('aiBudget' in b) {
        const usd = optional(b.aiBudget, 0, 500, 'Kostengrenze');
        settings.aiBudget = usd === null ? null : Math.round(usd * 100) / 100;
      }
      await this.db.put('settings', settings);
      return json({ ok: true, settings, summary: await this.summary() });
    },
    'POST /v1/refetch': async () => {
      if (!this.garminKey) return fail(409, 'nokey', 'Auf dem Server fehlt der Garmin-Schlüssel.');
      const m = await this.meta();
      if (!m.paused && this.now() - (m.lastTry || 0) < 90000) return fail(429, 'wait', 'Gerade erst geladen. Bitte in zwei Minuten noch einmal.');
      if (this.running) await this.running;
      await this.db.put('meta', { ...await this.meta(), paused: false, normVersion: 0, fullTries: 0, lastTry: 0 });
      // Auch Dateien, die bisher nicht zu lesen waren, noch einmal versuchen.
      await this.db.delete('puls');
      await this.putAll(Object.fromEntries(Object.entries(await this.listAll('h:')).filter(([, h]) => h.n).map(([k, { n, ...h }]) => ['h:' + k, h])));
      await this.db.deleteAlarm();
      await this.refresh('force');
      return json({ ok: true, summary: await this.summary() }); // weckt auch das Laden älterer Daten wieder
    },
    'GET /v1/raw': async q => {
      if (!this.garminKey) return fail(409, 'nokey', 'Auf dem Server fehlt der Garmin-Schlüssel.');
      const days = Math.round(numIn(q.get('days') ?? 7, 1, 28) ?? 7);
      const to = this.today();
      return json(await fetchRaw(this.client(), { from: addDays(to, 1 - days), to, tz: this.tz }));
    },
    'GET /v1/export': () => this.exportAll(),
    'POST /v1/delete-all': (q, b) => this.deleteEverything(b),
  };

  // Obergrenze aus dem Profil: Weder Wochenziel noch KI-Plan dürfen darüber liegen.
  async checkMax(hours) {
    const max = (await this.db.get('profile'))?.time?.max;
    if (max && hours > max) throw new BadRequest(`Deine Obergrenze im Profil sind ${String(max).replace('.', ',')} Stunden pro Woche.`);
  }
  async settings() { return { ...DEFAULT_SETTINGS, ...await this.db.get('settings') }; }

  // ---------- Garmin ----------
  client() {
    const epoch = this.epoch;
    return createClient({
      apiKey: this.garminKey, fetch: this.http, now: this.now,
      store: {
        get: () => this.db.get('garmin:token'),
        set: async t => { if (epoch === this.epoch) await this.db.put('garmin:token', t); },
      },
    });
  }

  // why: 'open' beim Öffnen, 'force' beim Ziehen, 'cron' morgens. Nie zwei Abrufe gleichzeitig.
  refresh(why) {
    this.running ||= this.doRefresh(why).finally(() => { this.running = null; });
    return this.running;
  }
  async doRefresh(why) {
    if (!this.garminKey) return;
    const epoch = this.epoch, now = this.now(), today = this.today();
    const meta = await this.meta();
    if (meta.paused) return;
    let wait = 30 * MIN;
    if (why === 'force') wait = 1.5 * MIN;
    else if (why === 'cron') wait = 20 * MIN;
    else {
      const d = await this.db.get('d:' + today);
      if (!d?.sleep || !d?.hrv) wait = 3 * MIN;
    }
    if (now - (meta.lastTry || 0) < wait) return;

    const full = meta.normVersion !== NORM_VERSION;
    const span = full ? FIRST_DAYS : meta.wideDate !== today ? 7 : 3;
    const from = addDays(today, 1 - span);
    await this.db.put('meta', { ...meta, lastTry: now });
    const res = await fetchRange(this.client(), { from, to: today, tz: this.tz, withZones: full || meta.zonesDate !== today });
    if (epoch !== this.epoch) return; // inzwischen wurde alles gelöscht

    const old = await this.listAll('d:', from);
    const put = {};
    for (const [date, d] of Object.entries(res.days)) put['d:' + date] = { ...mergeDay(old[date], d), date };
    const oldActs = Object.keys(await this.listAll('a:', from));
    const gone = [];
    for (const { from: a, to: b, byDay } of res.activities) {
      for (const [date, acts] of Object.entries(byDay)) if (date >= a && date <= b) put['a:' + date] = acts;
      for (const date of oldActs) if (date >= a && date <= b && !byDay[date]) gone.push('a:' + date);
    }
    if (res.hr) put.hr = { ...await this.db.get('hr'), ...res.hr };

    const next = { ...meta, lastTry: now };
    if (res.success) {
      next.lastOk = this.now();
      if (span >= 7 && !res.errors.length) next.wideDate = today;
      if (res.hr) next.zonesDate = today;
    }
    // Ein voller Abruf gilt als erledigt, wenn alles klappt – spätestens beim dritten Versuch mit Teil-Ausfällen.
    if (full && res.success) {
      next.fullTries = (meta.fullTries || 0) + 1;
      if (!res.errors.length || next.fullTries >= 3) { next.normVersion = NORM_VERSION; next.fullTries = 0; next.wideDate = today; }
    }
    next.error = null;
    if (res.errors.length) {
      const rate = res.errors.some(e => e.kind === 'rate');
      const kind = rate ? 'rate' : res.success ? 'partial' : res.errors[0].kind;
      next.error = { kind, at: now, sources: res.errors.map(({ source, kind: k, message }) => ({ source, kind: k, message })).slice(0, 20) };
    }
    if (epoch !== this.epoch) return;
    put.meta = next;
    await this.putAll(put);
    if (gone.length) await this.deleteKeys(gone);
  }

  // ---------- Originaldateien ----------
  // Läuft als eigener Aufruf (Alarm) in kleinen Portionen, weil der kostenlose Plan 50 Anfragen nach außen je Aufruf erlaubt.
  // Je Einheit (Tag + „:“ + Garmin-Nummer): „h:“ Sekunden je Pulswert, Pulsanstieg und Selbsteinschätzung vom Gerät, „t:“ Verlauf ohne Ort, „g:“ Strecke ohne private Orte.
  // In „h:“ steht auch, was gelesen ist: v = DETAIL, rev = Stand der Einstellungen zu privaten Orten, n = Fehlversuche.
  async privacy() { return { ...DEFAULT_PRIVACY, ...await this.db.get('privat') }; }
  fileState(acts, files, privacy) {
    const wanted = Object.values(acts).flat().filter(a => a.dur >= 300 && ['swim', 'ride', 'run', 'multi'].includes(sportOf(a.type)));
    const keys = new Set(wanted.map(a => `${a.date}:${a.id}`)), of = a => files[`${a.date}:${a.id}`];
    const ready = a => isRead(of(a), a.type) && (!privacy.on || of(a).rev === privacy.rev);
    return {
      all: wanted.length, done: wanted.filter(ready).length,
      open: wanted.filter(a => !ready(a) && (of(a)?.n || 0) < FILE_TRIES).sort((a, b) => b.date.localeCompare(a.date)),
      gone: Object.keys(files).filter(k => !keys.has(k)), // bei Garmin gelöscht oder verschoben
    };
  }
  async filesSoon(state) {
    if (!this.garminKey || (await this.meta()).paused) return;
    const from = addDays(this.today(), -SHOW_DAYS);
    const { open, gone } = state || this.fileState(await this.listAll('a:', from), await this.listAll('h:', from), await this.privacy());
    if ((await this.db.getAlarm()) !== null) return;
    const older = await this.db.get('aelter');
    if (open.length || gone.length) await this.db.setAlarm(this.now() + 1000);
    else if (older?.state === 'run') await this.db.setAlarm(Math.max(this.now() + 1000, older.next));
  }
  async alarm() {
    await this.ready();
    const epoch = this.epoch; let older = null, files = null, plan = null;
    // Der KI-Plan bis zum Rennen hat Vorrang: je Wecker eine Woche und sonst nichts, damit die Grenze für Anfragen nach außen reicht.
    const r = await this.db.get('rennplan');
    if (r?.state === 'run' && r.next <= this.now()) {
      try { await this.racePlanStep(); } catch (e) { console.error(e?.stack); await this.racePlanSave(r.id, { state: 'stop', next: null, message: 'Auf dem Server ist etwas schiefgegangen.' }); }
      if (epoch === this.epoch) await this.db.setAlarm(this.now() + 1000);
      return;
    }
    if (r?.state === 'run') plan = r.next;
    try { older = await this.loadOlder(); } catch (e) { console.error(e?.stack); older = this.now() + 5 * MIN; } // nur der Programmfehler, keine Werte
    // Hat Garmin die Dateien gebremst, warten sie weiter, auch wenn der Wecker für ältere Daten früher klingelt.
    const { error, at } = (older && await this.db.get('puls')) || {}, until = error && holdsUp(error) && (error.kind === 'key' ? at + DAY : at + 60 * MIN);
    if (until > this.now()) files = until;
    else try { files = await this.loadFiles(); } catch (e) { console.error(e?.stack); }
    const next = [older, files, plan].filter(Boolean);
    if (epoch === this.epoch && next.length) await this.db.setAlarm(Math.min(...next));
  }
  // Verlauf und Strecke bleiben nur so lange, wie die App sie zeigen kann.
  async dropOld(from) {
    for (const prefix of ['t:', 'g:']) {
      const old = [];
      for (const k of (await this.db.list({ prefix, end: prefix + from, limit: 20 })).keys()) old.push(k);
      if (old.length) await this.deleteKeys(old);
    }
  }
  async deleteRoutes() {
    for (;;) {
      const keys = [...(await this.db.list({ prefix: 'g:', limit: 50 })).keys()];
      if (!keys.length) return;
      await this.deleteKeys(keys);
    }
  }
  async loadFiles() {
    if (this.running) await this.running;
    const epoch = this.epoch, from = addDays(this.today(), -SHOW_DAYS);
    if (!this.garminKey || (await this.meta()).paused) return;
    const files = await this.listAll('h:', from), acts = await this.listAll('a:', from), { open, gone } = this.fileState(acts, files, await this.privacy());
    if (epoch !== this.epoch) return;
    for (const k of gone) await this.deleteKeys(['h:' + k, 't:' + k, 'g:' + k]);
    await this.dropOld(from);
    const get = this.client();
    for (const { id, date, type } of open.slice(0, FILES)) {
      const at = `${date}:${id}`, key = 'h:' + at, old = { ...files[at], id, date }, n = old.n || 0;
      if (epoch !== this.epoch) return; // inzwischen wurde alles gelöscht
      await this.db.put(key, { ...old, n: n + 1 }); // vorher zählen, falls eine Datei den Server überfordert
      let file = null, error = null;
      try { file = await readFile(await get(PATHS.file(id), { raw: true })); } catch (e) { error = { kind: e.kind || 'other', status: e.status || 0 }; }
      let privacy, turn; // erst jetzt lesen: Neue private Orte gelten auch für laufende Abrufe
      do { turn = this.privacyTurn; privacy = await this.privacy(); } while (turn !== this.privacyTurn);
      if (epoch !== this.epoch) return;
      const save = (value, more = {}) => this.db.put({ [key]: value, puls: { error, at: this.now() }, ...more });
      // Sperre, Bremse oder Störung bei Garmin: Das liegt nicht an der Datei, also später weiter.
      if (error && holdsUp(error)) {
        await save({ ...old, n });
        return this.now() + (error.kind === 'key' ? DAY : 60 * MIN);
      }
      if (error) { await save({ ...old, n: n + 1 }); continue; }
      const { samples, laps, kcal, rpe, feel } = file, swim = sportOf(type) === 'swim', pool = swim ? toPool(file, samples[0]?.t) : null, stream = toStream(samples), pace = swim ? paceSeconds(pool, fromStream(stream)) : null, route = toRoute(samples, privacy), rise = drift(fromStream(stream), sportOf(type));
      const saving = save({ id, date, sec: pulseSeconds(samples), ...(rise ? { drift: rise } : {}), ...(pace ? { pace } : {}), ...(route ? { gps: true } : {}), ...(rpe ? { rpe } : {}), ...(feel ? { feel } : {}), v: DETAIL, rev: privacy.rev },
        { ...(stream || pool ? { ['t:' + at]: { id, date, step: STEP, ...stream, laps: toLaps(samples, laps), splits: toSplits(samples, sportOf(type)), ...(kcal ? { kcal } : {}), ...(pool ? { pool } : {}) } } : {}), ...(route ? { ['g:' + at]: { id, date, points: route } } : {}) });
      if (!route) await this.db.delete('g:' + at);
      await saving;
    }
    return open.length > FILES ? this.now() + FILES_GAP : null;
  }

  // ---------- Ältere Daten ----------
  // Nur auf Knopfdruck, von neu nach alt, vier Wochen je Wecker. „aelter“: goal = Ziel, at = bis zu diesem Tag ist alles da, state = run, stop oder done.
  async olderState() {
    const [r, meta, first] = await Promise.all([this.db.get('aelter'), this.meta(), this.db.list({ prefix: 'd:', limit: 1 })]), today = this.today(), start = addDays(today, 1 - FIRST_DAYS), day = [...first.keys()][0]?.slice(2);
    const at = r?.at || (day && meta.lastOk && meta.normVersion === NORM_VERSION ? (day < start ? day : start) : null), begin = r?.start || at;
    return {
      now: this.now(), state: r?.state || 'none', at, goal: r?.goal || null, next: r?.next || null, error: r?.error || null, gaps: r?.gaps || 0,
      pct: r ? Math.round(100 * diffDays(begin, r.at) / Math.max(1, diffDays(begin, r.goal))) : 0,
      options: at && this.garminKey && !meta.paused ? Array.from({ length: OLDER_YEARS }, (_, i) => `${today.slice(0, 4) - 1 - i}-01-01`).filter(g => g < at) : [],
    };
  }
  async setOlder(b) {
    if (!this.garminKey) return fail(409, 'nokey', 'Auf dem Server fehlt der Garmin-Schlüssel.');
    const { at, options } = await this.olderState(), old = await this.db.get('aelter');
    if (b.stop === true) { if (old?.state === 'run') await this.db.put('aelter', { ...old, state: 'stop', error: null, next: null }); return json(await this.olderState()); }
    if (!options.includes(b.goal)) throw new BadRequest('So weit zurück lässt sich gerade nicht laden.');
    if (old?.state !== 'run') await this.db.put('aelter', { state: 'run', goal: b.goal, start: at, at, next: this.now(), tries: 0, gaps: old?.gaps || 0, error: null });
    const alarm = await this.db.getAlarm(); if (alarm === null || alarm > this.now() + 1000) await this.db.setAlarm(this.now() + 1000);
    return json(await this.olderState());
  }
  // Ein Schritt. Gibt zurück, wann es weitergeht, oder null.
  async loadOlder() {
    if (this.running) await this.running;
    const epoch = this.epoch, r = await this.db.get('aelter');
    if (r?.state !== 'run' || !this.garminKey || (await this.meta()).paused) return null;
    if (r.next > this.now()) return r.next;
    const to = addDays(r.at, -1), low = addDays(r.at, -OLDER_STEP), from = low < r.goal ? r.goal : low, res = await fetchOlder(this.client(), { from, to, tz: this.tz });
    if (epoch !== this.epoch) return null; // inzwischen wurde alles gelöscht
    const now = await this.db.get('aelter'), wait = async more => { const v = { ...now, ...more }; await this.db.put('aelter', v); return v.state === 'run' ? v.next : null; };
    if (now?.state !== 'run') return null; // angehalten: Was gerade kam, wird verworfen
    if (res.errors.includes('rate')) return wait({ error: 'rate', next: this.now() + 60 * MIN });
    if (res.errors.includes('key')) return wait({ state: 'stop', error: 'key', next: null });
    const tries = now.tries + 1;
    if (res.errors.length && tries < OLDER_TRIES) return wait({ error: 'other', tries, next: this.now() + 5 * MIN });
    if (!res.success) return wait({ state: 'stop', error: 'other', tries: 0, next: null });
    // Vorhandene Tage bleiben, wie sie sind.
    const [days, acts] = await Promise.all([this.listAll('d:', from), this.listAll('a:', from)]), put = {}, done = from <= now.goal, next = done ? null : this.now() + OLDER_GAP;
    for (const [d, v] of Object.entries(res.days)) if (!days[d]) put['d:' + d] = v;
    for (const [d, v] of Object.entries(res.acts)) if (!acts[d]) put['a:' + d] = v;
    if (epoch !== this.epoch) return null;
    const last = await this.db.get('aelter'); // zwischendurch angehalten?
    put.aelter = { ...now, at: from, tries: 0, error: null, gaps: now.gaps + (res.errors.length ? 1 : 0), state: done ? 'done' : last?.state === 'stop' ? 'stop' : 'run', next };
    if (epoch !== this.epoch) return null;
    await this.putAll(put);
    return put.aelter.state === 'run' ? next : null;
  }
  // Neue Einstellungen: Alle Strecken sofort löschen und mit den neuen privaten Orten neu lesen.
  async savePrivacy(b) {
    const old = await this.privacy(), next = mergePrivacy(old, b, crypto.randomUUID().slice(0, 8));
    if (next.rev !== old.rev) {
      await this.db.put('privat', next);
      this.privacyTurn = (this.privacyTurn || 0) + 1; // laufende Abrufe lesen die Einstellungen neu
      await this.deleteRoutes();
      const reset = Object.entries(await this.listAll('h:')).filter(([, h]) => h.n || h.gps).map(([k, { n, gps, ...h }]) => ['h:' + k, h]);
      await this.putAll(Object.fromEntries(reset));
    }
    return json({ ok: true, summary: await this.summary() });
  }
  // Eine trainierte Einheit im Detail. plan ist die Kennung der geplanten Einheit.
  async unitDetail(q) {
    const id = /^g(\d{1,20})$/.exec(q.get('id') || '')?.[1], date = q.get('date') || '';
    if (!id || !goodDate(date, this.today())) throw new BadRequest('Diese Einheit gibt es nicht.');
    const at = `${date}:${id}`, act = ((await this.db.get('a:' + date)) || []).find(a => a.id === id);
    if (!act) return fail(404, 'notfound', 'Diese Einheit gibt es nicht.');
    const [file, saved, track, privacy, profile, plan] = await Promise.all([this.db.get('h:' + at), this.db.get('t:' + at), this.db.get('g:' + at), this.privacy(), this.db.get('profile'), text(q.get('plan'), 64) ? this.db.get('p:' + text(q.get('plan'), 64)) : null]);
    // Beim Neueinlesen nach einem Update gilt der alte Stand weiter, bis die Datei wieder an der Reihe war.
    const sport = sportOf(act.type), z = zones(profile?.perf, profile?.areas), ready = file?.v >= READABLE, read = ready ? fromStream(saved) : null;
    const goal = plan && withTargets(plan, z), swim = ready ? swimView(saved?.pool, goal) : null, stream = read && swim ? { ...read, v: null } : read; // im Becken zählen die Bahnen, nicht das Tempo der Uhr
    const pace = ready && file.pace || null;
    return json({
      ready, current: isRead(file, act.type), failed: (file?.n || 0) >= FILE_TRIES,
      intervals: ready && plan ? intervals(stream, goal, sport) : null,
      drift: sport === 'run' && act.up > act.dist * 0.015 ? null : file?.drift || null,
      route: privacy.on ? fromRoute(track?.points) : [], routeState: !privacy.on ? 'off' : ready && file.rev === privacy.rev ? 'ready' : 'wait',
      zones: z.find(x => x.key === (sport === 'run' ? 'lthrRun' : 'lthrRide'))?.rows.map(r => r.from) || null,
      curves: curves(stream, sport), stats: stats(stream, sport, act), laps: showLaps(saved), peaks: peaks(stream, sport), load: ready ? unitLoad(stream, sport, profile?.perf, pace) : null, swim,
      times: zoneTimes({ stream, sec: ready ? file.sec : null, pace, sport, zones: z, act }), planned: planned(plan, sport, profile?.perf), kcal: saved?.kcal || null, up: act.up || null,
    });
  }

  // ---------- Ausgabe ----------
  // draft: Entwurf der KI, dann rechnet der Server auch die Hinweise zur Belastung.
  // until: So weit muss der Kalender mindestens reichen.
  async summary(draft = null, until = '') {
    const now = this.now(), today = this.today(), from = addDays(today, -SHOW_DAYS);
    const [days, acts, checks, weights, sess, plans, races, targets, settings, hr, meta, profile, ratings, goal, pulse, puls, privat, bikes, rides, kraft] = await Promise.all([
      this.listAll('d:', from), this.listAll('a:', from), this.listAll('c:', from), this.listAll('w:', from),
      this.listAll('s:'), this.listAll('p:'), this.listAll('r:'), this.listAll('v:'), this.settings(), this.db.get('hr'), this.meta(), this.db.get('profile'), this.listAll('e:'), this.db.get('goal'), this.listAll('h:', from), this.db.get('puls'), this.db.get('privat'), this.db.get('raeder'), this.listAll('b:'), this.db.get('kraft'),
    ]);
    const files = this.fileState(acts, pulse, { ...DEFAULT_PRIVACY, ...privat });
    await this.filesSoon(files);
    const sessions = Object.values(sess).filter(s => s.date >= from);
    const synced = Math.max(0, ...Object.values(days).map(d => d.syncedUntil || 0)) || null;
    const built = buildSummary({ days, acts, sessions, plans: Object.values(plans), races: Object.values(races), targets: Object.fromEntries(Object.values(targets).map(t => [t.monday, t.hours])), checks, weights, settings, hr, profile, ratings, pulse, bikes: bikes || [], rides, style: goal?.style, draft, until, now, tz: this.tz });
    const mine = openAi(built.calendar, today);
    return {
      ...built,
      settings,
      goal: goal || null, bikes: bikes || [], weekNotes: (await this.db.get('wochentexte')) || {},
      strength: { ...strengthView({ setup: kraft, sessions: Object.values(sess), ratings, today }), custom: await this.custom() },
      status: {
        now, tz: this.tz, version: VERSION, region: this.region, garminKey: !!this.garminKey, aiKey: !!this.aiKey, paused: !!meta.paused,
        ownApp: true, owner: this.owner, accounts: !!this.env.KONTEN, logins: (await this.logins()).length, push: (await this.db.list({ prefix: 'q:', limit: MAX_DEVICES })).size, // die App gibt es auch unter der Server-Adresse
        ai: await this.aiCost(), operator: operator(this.env), ...(this.owner ? {} : { member: { ...this.memberView(), weeks: await this.weeksLeft(), of: PLUS_WEEKS } }), draft: await this.draft().then(d => d && { state: d.state, monday: d.monday }), racePlan: await this.racePlanState(), aiPlan: { n: mine.length, from: mine[0]?.date || null, to: mine.at(-1)?.date || null },
        files: { all: files.all, done: files.done, open: files.open.length, error: puls?.error || null }, // Originaldateien
        privacy: showPrivacy(privat), planTo: planEnd(today),
        lastOk: meta.lastOk || null, lastTry: meta.lastTry || null, error: meta.error || null,
        syncedUntil: synced, stale: !!synced && now - synced > 14 * 60 * MIN,
      },
    };
  }

  // Ältere Wochen für den Endloskalender, neueste zuletzt. before: Montag, vor dem sie enden. more: Davor gibt es noch etwas.
  async weeks(q) {
    const today = this.today(), before = q.get('before') || '';
    if (!goodDate(before, today) || mondayOf(before) !== before) throw new BadRequest('Diese Wochen gibt es nicht.');
    // from: Montag, bis zu dem die App beim Sprung zu einem Datum lädt
    const near = addDays(before, -7 * OLD_WEEKS), far = addDays(before, -7 * MOST_WEEKS), want = q.get('from') || near;
    if (!goodDate(want, today) || mondayOf(want) !== want) throw new BadRequest('Diese Wochen gibt es nicht.');
    const from = want > near ? near : want < far ? far : want, inside = x => x.date >= from && x.date < before;
    const [acts, impActs, pulse, sess, plans, ratings, bikes, rides, profile, a1, n1] = await Promise.all([this.listAll('a:', from, before), this.listAll('n:', from, before), this.listAll('h:', from, before), this.listAll('s:'), this.listAll('p:'), this.listAll('e:'), this.db.get('raeder'), this.listAll('b:'), this.db.get('profile'), this.edge('a:'), this.edge('n:')]);
    const z = zones(profile?.perf, profile?.areas), sessions = Object.values(sess), all = overlay({ days: {}, acts: ownZones(acts, pulse, z), sessions: sessions.filter(inside), weights: {}, impDays: {}, impActs }).acts;
    const list = calendar({ acts: all, sessions: sessions.filter(inside), plans: withPlanTargets(Object.values(plans).filter(inside), z), ratings, pulse, bikes: bikes || [], rides, today, tz: this.tz, span: { from, to: addDays(before, -1) } });
    addChecks(list);
    const first = [a1, n1, ...sessions.map(s => s.date), ...Object.values(plans).map(p => p.date)].filter(Boolean).sort()[0];
    const more = !!first && first < from;
    return json({ weeks: more ? list : list.filter(w => first && w.days[6].date >= first), more }); // leere Wochen vor dem ersten Training fallen weg
  }

  // Fortschritt über einen Zeitraum, nur beim Öffnen gerechnet.
  async progress(q) {
    const today = this.today(), range = RANGES.includes(q.get('range')) ? q.get('range') : 'q', day = dateArg(q.get('day'), today), from = dateArg(q.get('from'), today), to = dateArg(q.get('to'), today);
    if (range === 'c' && (from > to || addDays(from, MAX_DAYS) <= to)) throw new BadRequest('Dieser Zeitraum ist nicht möglich.');
    const span = spans({ range, day, from, to, today }), since = span.before.from;
    const [days, acts, pulse, sess, hr, profile, weights, impDays, impActs, imp, d1, a1] = await Promise.all([this.listAll('d:', since), this.listAll('a:', since), this.listAll('h:', since), this.listAll('s:'), this.db.get('hr'), this.db.get('profile'), this.listAll('w:', since), this.listAll('m:', since), this.listAll('n:', since), this.importSpan(), this.edge('d:'), this.edge('a:')]);
    const sessions = Object.values(sess), all = overlay({ days, acts: ownZones(acts, pulse, zones(profile?.perf, profile?.areas)), sessions, weights, impDays, impActs });
    return json({ older: await this.olderState(), ...progress({ ...all, sessions, hr, first: [d1, a1].filter(Boolean).sort()[0] || null, imp, today, tz: this.tz, range, span }) });
  }
  // Formverlauf über Quartale oder Jahre, nur beim Öffnen gerechnet und nirgends gespeichert.
  async formLong(q) {
    const today = this.today(), by = q.get('by') === 'y' ? 'y' : 'q', from = formStart(today, by);
    const [acts, impActs, sess, hr, days, older, a1, n1] = await Promise.all([this.listAll('a:', from), this.listAll('n:', from), this.listAll('s:'), this.db.get('hr'), this.listAll('d:', addDays(today, -30)), this.olderState(), this.edge('a:'), this.edge('n:')]);
    const pulse = Object.values(days).map(d => d.rhr).filter(v => v > 0), rest = hr?.rest || (pulse.length ? pulse.reduce((n, v) => n + v, 0) / pulse.length : null);
    const all = overlay({ days: {}, acts, sessions: Object.values(sess), weights: {}, impDays: {}, impActs }).acts, garmin = older.at || a1, first = [garmin, n1].filter(Boolean).sort()[0];
    const power = Object.values(impActs).flat().some(a => a.watts > 0);
    return json({ by, older: { state: older.state, options: older.options }, sports: formPeriods({ acts: all, rest, today, by, since: { ride: power ? first : garmin, run: first } }), noWatts: withoutWatts(all, rest, today) }); // Vor 1.51 übernommene Fahrten haben keine Watt
  }
  // Erster oder letzter Tag unter einem Schlüssel.
  async edge(prefix, reverse = false) { return [...(await this.db.list({ prefix, limit: 1, reverse })).keys()][0]?.slice(prefix.length); }

  // ---------- Übernahme aus TrainingPeaks ----------
  async importSpan() {
    const [a, b, c, d] = await Promise.all([this.edge('m:'), this.edge('n:'), this.edge('m:', true), this.edge('n:', true)]), from = [a, b].filter(Boolean).sort()[0];
    return from ? { from, to: [c, d].filter(Boolean).sort().at(-1), acts: b ? { from: b, to: d } : null } : null;
  }
  async importState() {
    const [days, acts, span] = await Promise.all([this.listAll('m:'), this.listAll('n:'), this.importSpan()]);
    return { days: Object.keys(days).length, acts: Object.values(acts).reduce((n, l) => n + l.length, 0), from: span?.from || null, to: span?.to || null };
  }
  async saveImport(b) {
    if (b.remove === true) {
      for (const p of ['m:', 'n:']) await this.deleteKeys(Object.keys(await this.listAll(p)).map(k => p + k));
      return json(await this.importState());
    }
    const today = this.today(), { days, acts } = cleanImport(b, d => goodDate(d, today)), dates = Object.keys(days).sort(), old = dates.length ? await this.listAll('m:', dates[0]) : {}, put = {};
    for (const d of dates) put['m:' + d] = { ...old[d], ...days[d] }; // Körperwerte können auf mehrere Dateien verteilt sein
    for (const [d, l] of Object.entries(acts)) put['n:' + d] = l;
    await this.putAll(put);
    return json(await this.importState());
  }

  async saveSessions(b) {
    const sent = b.sessions ?? [], del = b.deleted ?? [];
    if (!Array.isArray(sent) || !Array.isArray(del)) throw new BadRequest('„sessions“ und „deleted“ müssen Listen sein.');
    if (sent.length > 200 || del.length > 200) throw new BadRequest('Höchstens 200 Einheiten auf einmal.');
    const now = this.now(), today = this.today();
    const put = {}, rejected = [];
    for (const s of sent) {
      const c = cleanSession(s, now, today, this.tz);
      if (c && (await this.db.get('s:' + c.id))?.apart) c.apart = true; // eine Trennung bleibt, auch wenn die Einheit noch einmal kommt
      if (c) put['s:' + c.id] = c; else rejected.push(text(s?.id, 64) || null);
    }
    // Gehört die Einheit zu einer geplanten an einem anderen Tag, zieht der Plan einmalig mit um.
    for (const s of Object.values(put)) {
      const p = s.unit && await this.db.get('p:' + s.unit);
      if (p?.sport !== 'strength' || (p.date === s.date && !p.off) || await this.db.get('s:' + s.id)) continue;
      const { off, ...rest } = p; put['p:' + p.id] = { ...rest, date: s.date };
    }
    // Mit der Einheit verschwindet auch die Angabe dazu.
    await this.deleteKeys(del.filter(id => typeof id === 'string' && id.length <= 64).flatMap(id => ['s:' + id, 'e:s' + id]));
    // Die Anstrengung aus der App gilt wie eine eigene Angabe. Eine spätere Änderung bleibt, auch wenn die Einheit noch einmal kommt.
    const rated = Object.entries(put).filter(([k, s]) => k.startsWith('s:') && s.rpe).map(([, s]) => s);
    if (rated.length) {
      const known = await this.listAll('e:');
      for (const s of rated) if (!known['s' + s.id]) put['e:s' + s.id] = { id: 's' + s.id, date: s.date, rpe: s.rpe };
    }
    await this.putAll(put);
    const all = Object.values(await this.listAll('s:'));
    await this.deleteKeys(all.filter(s => s.date < addDays(today, -KEEP_SESSIONS)).map(s => 's:' + s.id));
    const have = Object.fromEntries(all.filter(s => s.date >= addDays(today, -60)).map(s => [s.id, s.sig]));
    return json({ ok: true, saved: Object.keys(put).filter(k => k.startsWith('s:')).length, rejected, have, ...(b.summary === true ? { summary: await this.summary() } : {}) });
  }

  // Anlegen, ändern, verschieben (mit id) oder löschen (mit delete).
  async savePlan(b) {
    const today = this.today();
    if (b.delete !== undefined) await this.db.delete('p:' + text(b.delete, 64));
    else {
      // library: eine Einheit aus der Bibliothek einplanen. build: Ablauf oder Übungen aus dem Baukasten. Ohne beides bleibt der Ablauf, wie er ist.
      const from = b.library !== undefined ? await this.db.get('u:' + text(b.library, 64)) : null;
      if (b.library !== undefined && !from) throw new BadRequest('Diese Einheit gibt es in der Bibliothek nicht mehr.');
      const built = from ? fromPlan(from) : b.build === true ? cleanUnit(b, this.finder(await this.custom()), await this.zones()) : null;
      const plan = { ...cleanPlan(from ? { ...from, date: b.date, time: b.time } : b, today, await this.lastPlan()), ...built };
      const id = from ? '' : text(b.id, 64);
      const old = id ? await this.db.get('p:' + id) : null;
      if (id && !old) throw new BadRequest('Diese Einheit gibt es nicht mehr.');
      const all = Object.values(await this.listAll('p:'));
      await this.deleteKeys(all.filter(p => p.date < addDays(today, -KEEP_SESSIONS)).map(p => 'p:' + p.id));
      if (!old && all.length >= 1000) throw new BadRequest('Es sind schon zu viele Einheiten geplant.');
      const key = old ? id : crypto.randomUUID();
      // Der genaue Ablauf bleibt beim Ändern und Verschieben stehen. steps: null oder eine andere Sportart entfernen ihn.
      const keep = old && !built && b.steps !== null && old.sport === plan.sport ? { ...(old.steps && { steps: old.steps }), ...(old.exercises && { exercises: old.exercises }) } : {};
      if (old && madeByAi(old)) keep.fromAi = true; // zählt als eigene Einheit, „KI-Plan entfernen“ findet sie trotzdem
      else if (built || old?.own) keep.own = true; // eigener Ablauf: „KI-Plan entfernen“ lässt sie stehen
      if (b.time === undefined && old?.time) keep.time = old.time; // ältere Apps kennen die Uhrzeit nicht, leer entfernt sie
      // Original und Grund einer Anpassung bleiben erhalten. Wer eine ausgesetzte Einheit ändert, plant sie damit wieder ein.
      for (const k of ['orig', 'adapt']) if (old?.[k]) keep[k] = old[k];
      await this.db.put('p:' + key, { ...plan, ...keep, id: key, created: old?.created ?? this.now() });
    }
    return json({ ok: true, summary: await this.summary() });
  }

  // Vorschlag annehmen (light, short, rest, move), ablehnen (keep) oder zum Original zurück (undo).
  // Der Server rechnet den Vorschlag dafür neu, die App schickt nur, welchen sie meint.
  async adapt(b) {
    const id = text(b.id, 64), plan = id ? await this.db.get('p:' + id) : null, today = this.today();
    if (!plan) throw new BadRequest('Diese Einheit gibt es nicht mehr.');
    let next;
    if (b.action === 'undo') {
      if (plan.date < today) throw new BadRequest('Vergangene Einheiten lassen sich nicht zurücksetzen.');
      next = restore(plan, today);
    } else {
      const u = (await this.summary()).adapt.units.find(x => x.id === id);
      const found = b.action === 'keep' && u?.options.length ? { action: 'keep' } : u?.options.find(o => o.action === b.action);
      if (!found) throw new BadRequest('Dieser Vorschlag gilt nicht mehr. Bitte lade neu.');
      const option = found.unit ? { ...found, unit: { ...found.unit, ...(found.unit.steps ? { steps: cleanSteps(found.unit.steps, found.unit.sport, await this.zones()) } : {}) } } : found;
      next = applyOption(plan, option, { today, level: u.level, reasons: u.reasons, at: this.now() });
    }
    await this.db.put('p:' + id, next);
    return json({ ok: true, summary: await this.summary() });
  }

  // Wie anstrengend eine trainierte Einheit war, 1 bis 10, und wie es dir ging, 1 bis 5. rpe: null allein löscht beides.
  // Krafteinheit von der Aufzeichnung der Uhr trennen (apart: true) oder wieder zusammenfügen lassen (false).
  async savePair(b) {
    const key = 's:' + text(b.log, 64), old = await this.db.get(key);
    if (!old) throw new BadRequest('Diese Krafteinheit gibt es nicht mehr.');
    if (typeof b.apart !== 'boolean') throw new BadRequest('Bitte wähle, ob getrennt oder zusammengefügt.');
    const { apart, ...rest } = old; await this.db.put(key, b.apart ? { ...rest, apart: true } : rest);
    return json({ ok: true, summary: await this.summary() });
  }

  async saveRating(b) {
    const id = text(b.id, 80), today = this.today();
    const day = (await this.summary()).calendar.flatMap(w => w.days).find(d => d.units.some(u => u.id === id));
    if (!id || !day) throw new BadRequest('Diese Einheit gibt es nicht mehr.');
    // Was fehlt, bleibt wie es war. null entfernt eine Angabe, ohne beide wird der Eintrag gelöscht.
    if (b.rpe === undefined && b.feel === undefined) throw new BadRequest('Bitte wähle etwas aus.');
    const value = (key, max, hint) => { if (b[key] === null) return null; const n = numIn(b[key], 1, max); if (!Number.isInteger(n)) throw new BadRequest(hint); return n; };
    const before = (await this.db.get('e:' + id)) || {};
    const rpe = b.rpe === undefined ? before.rpe : value('rpe', 10, 'Bitte eine Zahl von 1 bis 10 wählen.'), feel = b.feel === undefined ? (b.rpe === null ? null : before.feel) : value('feel', 5, 'Bitte wähle, wie es dir ging.');
    if (!rpe && !feel) await this.db.delete('e:' + id);
    else await this.db.put('e:' + id, { id, date: day.date, ...(rpe ? { rpe } : {}), ...(feel ? { feel } : {}) });
    const old = Object.values(await this.listAll('e:')).filter(e => e.date < addDays(today, -KEEP_SESSIONS));
    await this.deleteKeys(old.map(e => 'e:' + e.id));
    return json({ ok: true, summary: await this.summary() });
  }

  // Räder: höchstens 20. Eine Art von Fahrt gehört immer nur zu einem Rad, das zuletzt gespeicherte bekommt sie.
  async saveBikes(b) {
    const bikes = (await this.db.get('raeder')) || [];
    if (b.delete !== undefined) {
      const id = text(b.delete, 40), left = bikes.filter(x => x.id !== id);
      if (left.length === bikes.length) throw new BadRequest('Dieses Rad gibt es nicht mehr.');
      await this.deleteKeys(Object.values(await this.listAll('b:')).filter(x => x.bike === id).map(x => 'b:' + x.id));
      await this.db.put('raeder', left);
      const fit = await this.db.get('bikefit'); if (fit?.bikes?.[id]) { delete fit.bikes[id]; await this.db.put('bikefit', fit); } // Messungen behalten den Namen des Rads
    } else {
      const id = text(b.id, 40), name = text(b.name, 60).trim(), kinds = BIKE_KINDS.filter(k => Array.isArray(b.kinds) && b.kinds.includes(k));
      if (!name) throw new BadRequest('Bitte einen Namen eintragen.');
      if (id && !bikes.some(x => x.id === id)) throw new BadRequest('Dieses Rad gibt es nicht mehr.');
      if (bikes.some(x => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new BadRequest('Ein Rad mit diesem Namen gibt es schon.');
      if (!id && bikes.length >= 20) throw new BadRequest('Mehr als 20 Räder gehen nicht.');
      const bike = { id: id || crypto.randomUUID().slice(0, 8), name, kinds }, rest = bikes.map(x => (x.id === id ? bike : { ...x, kinds: x.kinds.filter(k => !kinds.includes(k)) }));
      await this.db.put('raeder', id ? rest : [...rest, bike]);
    }
    return json({ ok: true, summary: await this.summary() });
  }
  // Rad einer Fahrt von Hand wählen. bike: Kennung, '' = keins, null = wieder automatisch.
  async saveUnitBike(b) {
    const id = text(b.id, 80), day = (await this.summary()).calendar.flatMap(w => w.days).find(d => d.units.some(u => u.id === id && u.sport === 'ride'));
    if (!id || !day) throw new BadRequest('Diese Radfahrt gibt es nicht mehr.');
    if (b.bike === null) await this.db.delete('b:' + id);
    else {
      if (typeof b.bike !== 'string' || (b.bike && !((await this.db.get('raeder')) || []).some(x => x.id === b.bike))) throw new BadRequest('Dieses Rad gibt es nicht mehr.');
      await this.db.put('b:' + id, { id, date: day.date, bike: b.bike });
    }
    const old = Object.values(await this.listAll('b:')).filter(x => x.date < addDays(this.today(), -KEEP_SESSIONS));
    await this.deleteKeys(old.map(x => 'b:' + x.id));
    return json({ ok: true, summary: await this.summary() });
  }

  async saveRace(b) {
    const today = this.today();
    if (b.delete !== undefined) await this.db.delete('r:' + text(b.delete, 64));
    else {
      const id = text(b.id, 64);
      const old = id ? await this.db.get('r:' + id) : null;
      const race = cleanRace(b, today, old);
      if (id && !old) throw new BadRequest('Diesen Wettkampf gibt es nicht mehr.');
      if (!old && Object.keys(await this.listAll('r:')).length >= 50) throw new BadRequest('Es sind schon zu viele Wettkämpfe eingetragen.');
      // Beginn und Ausgangsumfang werden einmal festgehalten, damit sich vergangene Wochenziele nicht verschieben.
      let { start, base } = old || {};
      if (!old) {
        const from = addDays(today, -60);
        const [acts, sess] = await Promise.all([this.listAll('a:', from), this.listAll('s:')]);
        start = mondayOf(today);
        base = startHours(calendar({ acts, sessions: Object.values(sess), today, tz: this.tz }), today);
      }
      const key = old ? id : crypto.randomUUID();
      await this.db.put('r:' + key, { goal: old?.goal ?? null, ...race, id: key, start, base });
    }
    return json({ ok: true, summary: await this.summary() });
  }

  // Eigenes Wochenziel; hours: null nimmt wieder den Vorschlag.
  async saveWeek(b) {
    const today = this.today();
    if (!goodDate(b.monday, addDays(today, 400)) || mondayOf(b.monday) !== b.monday || b.monday < addDays(today, -KEEP_SESSIONS)) throw new BadRequest('Diese Woche ist nicht möglich.');
    if (b.hours === null) await this.db.delete('v:' + b.monday);
    else {
      const hours = numIn(b.hours, 0, 60);
      if (hours === null) throw new BadRequest('Bitte zwischen 0 und 60 Stunden angeben.');
      await this.checkMax(hours);
      await this.db.put('v:' + b.monday, { monday: b.monday, hours });
    }
    const old = Object.keys(await this.listAll('v:')).filter(d => d < addDays(today, -KEEP_SESSIONS));
    await this.deleteKeys(old.map(d => 'v:' + d));
    return json({ ok: true, summary: await this.summary() });
  }

  // ---------- KI-Trainingsplan ----------
  // Tage der Woche, die noch geplant werden können.
  async lastPlan() { return Object.values(await this.listAll('p:')).reduce((m, p) => (p.date > m ? p.date : m), ''); }
  async planDays(monday) {
    const today = this.today(), last = calendarSpan(today, await this.lastPlan()).to, end = planEnd(today), to = last > end ? last : end;
    if (!goodDate(monday, to) || mondayOf(monday) !== monday || addDays(monday, 6) < today) throw new BadRequest('Diese Woche lässt sich nicht planen.');
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(d => d >= today);
  }

  // Darf die KI jetzt rechnen? null oder die Antwort mit dem Grund. single: eine einzelne Woche.
  async aiBlock(single = false) {
    const { usd } = await this.aiCost();
    if (this.owner) {
      const { aiBudget } = await this.settings();
      if (!this.aiKey) return fail(409, 'noaikey', 'Auf dem Server fehlt der KI-Schlüssel (ANTHROPIC_API_KEY).');
      return aiBudget !== null && usd >= aiBudget ? fail(429, 'aibudget', 'Deine Kostengrenze für diesen Monat ist erreicht. Du kannst sie unter „Mehr“ ändern und dann weiterplanen.') : null;
    }
    if (!this.member.plus) return fail(409, 'noplus', 'Der KI-Coach gehört zu Plus. Dein Konto hat kein Plus.');
    if (!this.member.ai) return fail(409, 'noaiconsent', 'Dafür braucht die App zuerst deine Zustimmung zur KI.');
    if (!this.aiKey) return fail(409, 'noaikey', 'Der KI-Coach ist gerade nicht verfügbar.');
    if (single && await this.weeksLeft() < 1) return fail(429, 'aiweeks', `Deine ${PLUS_WEEKS} einzelnen Wochen für diesen Monat sind aufgebraucht. Ab dem 1. geht es weiter.`);
    if (usd >= PLUS_USD) return fail(429, 'aibudget', 'Dein KI-Umfang für diesen Monat ist aufgebraucht. Ab dem 1. geht es weiter.');
    return (await accounts(this.env, '/budget', { month: this.today().slice(0, 7) })).data.reached ? fail(429, 'aiall', 'Der KI-Coach macht für alle Pause bis zum nächsten Monat.') : null;
  }
  async weeksLeft() { const w = await this.db.get('kiwochen'); return Math.max(0, PLUS_WEEKS - (w?.month === this.today().slice(0, 7) ? w.n : 0)); }

  // Erzeugt nur einen Entwurf. In den Kalender kommt er erst beim Übernehmen.
  // Mit async: true antwortet der Server sofort und rechnet weiter; die App holt das Ergebnis mit GET /v1/ai-draft ab.
  // So geht nichts verloren, wenn das Handy inzwischen gesperrt wird.
  async aiDraft(b) {
    if (!this.aiKey) return this.aiBlock();
    const dates = await this.planDays(b.monday), today = this.today();
    const hours = numIn(b.hours, 0.5, 40);
    if (hours === null) throw new BadRequest('Bitte zwischen 0,5 und 40 Stunden angeben.');
    await this.checkMax(hours);
    const old = await this.db.get('goal'), goal = old && STYLES.includes(b.style) ? { ...old, style: b.style } : old, focus = cleanFocus(b.focus), note = focus ? text(b.note, 500) : ''; // focus null: ältere App, dann wählt die App die Übungen
    if (!goal) throw new BadRequest('Trag zuerst dein Ziel ein.');
    if (note && b.noteOk !== true) throw new BadRequest('Bitte stimme zu, dass dein Text an Anthropic geht.');
    const block = await this.aiBlock(true); if (block) return block;
    const used = await this.db.get('ki');
    const n = used?.date === today ? used.n : 0;
    if (n >= AI_PER_DAY) return fail(429, 'ailimit', `Für heute sind ${AI_PER_DAY} Entwürfe erreicht. Morgen geht es weiter.`);
    const rp = await this.db.get('rennplan');
    if (this.job || (rp?.state === 'run' && !rp.later)) return fail(409, 'aibusy', 'Es entsteht gerade schon ein Entwurf.');
    if (goal !== old) await this.db.put('goal', goal); // Das Konzept gilt auch für die Auswertung und den nächsten Plan.
    const job = this.runDraft({ monday: b.monday, hours, dates, goal, focus, note, used: { date: today, n: n + 1 } }).finally(() => { this.job = null; });
    this.job = job;
    if (b.async === true) { const told = job.then(d => this.notify(coachText(d.state === 'ready' ? 'Dein Wochenplan ist fertig.' : 'Der Wochenplan hat nicht geklappt.'))).catch(e => console.error(e?.stack)); this.ctx.waitUntil?.(told); return json({ ok: true, running: true }); }
    const d = await job;
    return d.state === 'ready' ? json({ ok: true, ...await this.draftView(d) }) : fail(502, 'ai', d.message);
  }

  async runDraft({ monday, hours, dates, goal, focus, note, used }) {
    const epoch = this.epoch, at = this.now();
    const put = async d => { if (epoch === this.epoch) await this.db.put('entwurf', d); return d; };
    await this.db.put({ ki: used, entwurf: { state: 'running', monday, hours, at } });
    try {
      const week = await this.draftWeek({ monday, hours, dates, goal, focus, note, epoch });
      if (!this.owner && epoch === this.epoch) await this.db.put('kiwochen', { month: this.today().slice(0, 7), n: PLUS_WEEKS - await this.weeksLeft() + 1 }); // nur was geklappt hat, zählt
      return await put({ state: 'ready', monday, hours, at, style: goal.style || '', ...week });
    } catch (e) {
      if (!(e instanceof AiError)) { await put({ state: 'error', monday, hours, at, message: 'Auf dem Server ist etwas schiefgegangen.' }); throw e; }
      console.error('KI-Fehler: ' + e.kind); // ohne Inhalte
      return await put({ state: 'error', monday, hours, at, message: e.message });
    }
  }

  // Eine Woche von der KI, geprüft. plan: Lage im Plan bis zum Rennen (seit 1.35), sonst null.
  async draftWeek({ monday, hours, dates, goal, focus, note, epoch, plan = null, later = null }) {
    const { input, own, phase, frame, first, sport, sports } = await this.aiInput({ monday, hours, dates, goal, focus, plan });
    const onCost = async usd => { if (!this.owner && usd > 0) await accounts(this.env, '/cost', { month: this.today().slice(0, 7), usd }).catch(e => console.error(e?.stack)); if (epoch === this.epoch) await this.addCost(usd); }, ask = { apiKey: this.aiKey, fetch: this.http, onCost, ...(later && { later }) };
    const draft = await weekDraft({ ...ask, input, dates, ids: frame && frame.all.map(e => e.id), sport, plan: !!plan, sports });
    let units = this.cleanUnits(list(draft.units, 20).map(u => (isObj(u) ? { ...u, exercises: undefined, ex: u.exercises } : u)), dates, null, true).filter(u => sports.includes(u.sport)), check = {};
    units = units.map(({ steps, ...u }) => (u.sport === 'strength' || !steps ? u : { ...u, steps }));
    if (frame) ({ units, check } = await this.coach({ units, frame, first, focus, note, ask, plan: !!plan }));
    else units = units.map(({ ex, ...u }) => u); // Kraftübungen wählt die App
    return { summary: text(draft.summary, 800), power: units.some(u => u.sport === 'strength') ? text(draft.strength_summary, 800) : '', units, own, phase, swims: sports.includes('swim'), ...check };
  }

  // Prüft die Übungen der Krafteinheiten. Mit Freitext (Beschwerden, Ergänzungen zum Krafttraining) sieht sie ein zweiter KI-Aufruf durch. Klappt er nicht, fallen die Krafteinheiten weg statt ungeprüft zu bleiben.
  async coach({ units, frame, first, focus, note, ask, plan = false }) {
    const minutes = (ex, extra = []) => coachedMinutes(ex, id => extra.find(e => e.id === id) || frame.find(id)) * 60, notes = [];
    const all = units.filter(u => u.sport === 'strength'), open = all.filter(u => frame.place(u.date) !== 'off'), power = open.slice(0, frame.count ? Math.max(0, frame.count - first) : undefined), at = (u, i) => (frame.places ? u.date : first + i), rest = units.filter(u => u.sport !== 'strength').map(({ ex, ...u }) => u);
    const back = (l, check = {}) => ({ units: [...rest, ...l.map(({ ex, ...u }) => u)].sort((a, b) => a.date.localeCompare(b.date)), check: { focus, note, notes, ...check } });
    let ready = power.map((u, i) => { const exercises = fitCoached(u.ex, frame, at(u, i)); return { ...u, exercises, dur: exercises.length ? minutes(exercises) : u.dur }; }).filter(u => u.exercises.length);
    if (open.length < all.length) notes.push('Eine Krafteinheit lag auf einem Tag ohne Krafttraining und fehlt deshalb im Entwurf.');
    if (ready.length < power.length) notes.push('Eine Krafteinheit hatte keine passenden Übungen und fehlt deshalb im Entwurf.');
    if (!note) return back(ready);
    if (rest.length && !plan) notes.push('Dein Text gilt nur fürs Krafttraining. Hast du Beschwerden, lass beim Schwimmen, Rad und Laufen weg, was wehtut.');
    if (!ready.length) { if (!plan) notes.push('Es ist keine Krafteinheit geplant. Dein Text ging deshalb nicht an die KI.'); return back(ready); }
    const input = { angaben: note, ...strengthInput(frame, first, focus), einheiten: ready.map((u, i) => ({ nr: i + 1, ...(frame.places ? { ort: PLACE_NAMES[frame.place(u.date)] } : {}), minuten: u.dur / 60, übungen: u.exercises.map(e => ({ id: e.id, name: e.name, part: e.part, sets: e.sets, reps: e.count || 0, seconds: e.time || 0, rest: e.rest })) })) };
    let r;
    try { r = await physioCheck({ ...ask, input, ids: input.übungen.map(e => e.id), nrs: ready.map((_, i) => i + 1), fresh: !plan }); } catch (e) {
      if (!(e instanceof AiError)) throw e;
      console.error('KI-Fehler: ' + e.kind);
      notes.push('Die Prüfung der Krafteinheiten hat nicht geklappt. Sie fehlen deshalb im Entwurf. ' + (plan ? 'Plane diese Woche später einzeln neu.' : 'Erstelle ihn später noch einmal.'));
      return back([]);
    }
    // Die KI nennt, welche Stellen stark wehtun. Was sie belastet, nimmt der Server selbst heraus.
    const hurt = spots(r.strong_spots);
    if (hurt.length) notes.push(`Starke Beschwerden (${spotNames(hurt).join(', ')}): Lass das bitte ärztlich abklären. Übungen, die diese Stelle belasten, sind nicht im Plan.`);
    const { ids, made } = cleanNew(plan ? [] : r.new_exercises, frame, hurt, this.now(), () => crypto.randomUUID()), seen = r.units.filter(isObj);
    ready = ready.map((u, i) => {
      const answer = seen.find(x => x.nr === i + 1), exercises = fitCoached(list(answer?.exercises, 20).map(e => (isObj(e) ? { ...e, id: ids[e.id] || e.id } : e)), frame, at(u, i), hurt, made);
      return { ...u, exercises, gone: u.exercises.filter(e => !exercises.some(x => x.id === e.id)).map(e => e.name), dur: minutes(exercises, made) };
    });
    const left = ready.filter(u => u.exercises.length);
    if (left.length < ready.length) notes.push('Eine Krafteinheit fällt weg, weil keine passenden Übungen übrig sind.');
    return back(left, { check: text(r.summary, 800), added: made.filter(e => left.some(u => u.exercises.some(x => x.id === e.id))) });
  }

  async aiInput({ monday, hours, dates, goal, focus, plan = null }) {
    const today = this.today(), summary = await this.summary(null, addDays(monday, 6)), { time } = summary.profile || {};
    const week = summary.calendar.find(w => w.monday === monday);
    const season = summary.season.weeks.find(w => w.monday === monday);
    const race = summary.season.races.find(r => r.id === (season?.race ?? summary.season.main));
    // Sportart, Schwerpunkte und Zielzeit richten sich nach dem Wettkampf, auf den die Woche zuläuft.
    const sport = raceSport(race?.type), mix = mixOf(race, goal), sports = plan || sport !== 'tri' ? unitSports(race, mix) : UNIT_SPORTS;
    const rules = d => { const { schwimmtag, ...r } = dayRules(time, d); return schwimmtag === undefined || !sports.includes('swim') ? r : { ...r, schwimmtag }; };
    const past = summary.calendar.filter(w => w.monday < mondayOf(today)).slice(-4);
    const perSport = w => Object.fromEntries([...AI_SPORTS, ...(w.sums.multi.n ? ['multi'] : [])].map(s => [s, { einheiten: w.sums[s].n, minuten: Math.round(w.sums[s].dur / 60), meter: Math.round(w.sums[s].dist) }]));
    const own = week.days.filter(d => dates.includes(d.date)).flatMap(d => d.planned.filter(p => !p.ai && !p.off).map(p => ({ date: d.date, sport: p.sport, dur: p.dur, dist: p.dist, ...(p.steps ? { steps: p.steps } : {}) })));
    const input = {
      ziel: AIMS[goal.aim], zielzeit: race?.time ?? (sport === 'tri' ? goal.time : ''), ...(sport === 'tri' ? { 'schwächste_sportart': goal.weak, 'stärkste_sportart': goal.strong } : {}),
      ...(goal.style ? { trainingskonzept: CONCEPTS[conceptFor(goal.style, season?.phase)].ai } : {}),
      schwerpunkte_prozent: mix, 'wünsche': goal.wishes,
      wettkampf: race ? raceInput(race) : null,
      phase: season ? (season.easy ? 'Entlastung' : season.phase) : null,
      stunden_diese_woche: hours,
      ...(time?.max ? { obergrenze_stunden_pro_woche: time.max } : {}),
      // Aus dem Profil gehen nur diese Angaben an die KI: Zeiten je Tag und Obergrenze.
      zu_planende_tage: dates.map(d => ({ datum: d, wochentag: new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' }), ...rules(d) })),
      diese_woche_schon_trainiert: perSport(week),
      // Selbst geplante Einheiten bleiben beim Übernehmen stehen. Titel und Notizen werden nicht gesendet.
      bereits_geplant: own.map(p => ({ datum: p.date, sportart: p.sport, minuten: Math.round(p.dur / 60), meter: p.dist })),
      letzte_vier_wochen: past.map(perSport),
      ...(plan ? { plan: { woche: plan.nr, wochen_gesamt: plan.total, 'wochen_bis_wettkampf': plan.left, ...(plan.back ? { wiedereinstieg: true } : {}) }, vorherige_planwochen: plan.before } : {}),
    };
    const base = { input, own, phase: input.phase, sport, sports };
    if (!focus || !sports.includes('strength')) return base;
    const frame = strengthFrame({ setup: await this.db.get('kraft'), goal: (await this.settings()).strengthGoal, season: summary.season, profile: summary.profile, custom: await this.custom(), today, monday });
    const first = week.sums.strength.n + own.filter(p => p.sport === 'strength').length; // so viele Krafteinheiten hat die Woche schon
    input.krafttraining = strengthInput(frame, first, focus);
    if (frame.places) for (const d of input.zu_planende_tage) d.krafttraining = PLACE_NAMES[frame.place(d.datum)];
    return { ...base, frame, first };
  }

  // Trainingsbibliothek (seit 1.18): Einheiten ohne Tag, selbst gebaut oder aus dem Kalender gespeichert. Zielwerte kommen erst beim Lesen dazu.
  async zones() { const p = await this.db.get('profile'); return zones(p?.perf, p?.areas); }
  async library() {
    const z = await this.zones(), items = Object.values(await this.listAll('u:')).sort((a, b) => b.created - a.created);
    return json({ items: items.map(u => withTargets(u, z)) });
  }
  async saveLibrary(b) {
    if (b.delete !== undefined) { await this.db.delete('u:' + text(b.delete, 64)); return this.library(); }
    const plan = b.plan !== undefined ? await this.db.get('p:' + text(b.plan, 64)) : null, id = text(b.id, 64), old = id ? await this.db.get('u:' + id) : null;
    if (b.plan !== undefined ? !plan : id && !old) throw new BadRequest('Diese Einheit gibt es nicht mehr.');
    const unit = plan ? fromPlan(plan) : cleanUnit(b, this.finder(await this.custom()), await this.zones());
    if (!unit) throw new BadRequest('Bitte eine Sportart wählen.');
    if (!unit.name) { if (!plan) throw new BadRequest('Bitte einen Titel angeben.'); unit.name = 'Einheit ohne Titel'; }
    const all = Object.values(await this.listAll('u:')).filter(u => u.id !== old?.id);
    if (all.some(u => sameUnit(u, unit))) throw new BadRequest('Genau diese Einheit liegt schon in der Bibliothek.');
    if (!old && all.length >= MAX_UNITS) throw new BadRequest('Die Bibliothek ist voll. Lösche zuerst eine Einheit.');
    const key = old?.id || crypto.randomUUID();
    await this.db.put('u:' + key, { ...unit, id: key, ai: plan ? madeByAi(plan) : !!old?.ai, created: old?.created ?? this.now() });
    return this.library();
  }

  // BikeFit Lab (seit 1.42): Messungen unter „f:“, Zustimmung, Maße je Rad und Beweglichkeit unter „bikefit“. Gespeichert wird erst nach Zustimmung.
  async bikefit(saved = '') {
    const b = (await this.db.get('bikefit')) || {};
    return json({ ...(saved ? { saved } : {}), consent: b.consent || null, bikes: b.bikes || {}, body: b.body || { leg: null, tests: {} }, fits: Object.values(await this.listAll('f:')).sort((x, y) => y.at - x.at) });
  }
  async saveBikefit(b) {
    const old = (await this.db.get('bikefit')) || {}, bikes = (await this.db.get('raeder')) || []; let saved = '';
    if (b.action === 'stop') { await this.deleteKeys(Object.keys(await this.listAll('f:')).map(id => 'f:' + id)); await this.db.delete('bikefit'); return this.bikefit(); }
    if (b.action === 'delete') { await this.db.delete('f:' + text(b.id, 64)); return this.bikefit(); }
    if (!old.consent && b.consent !== true) throw new BadRequest('Dafür fehlt deine Zustimmung.');
    const next = { ...old, consent: old.consent || new Date(this.now()).toISOString() };
    if (b.action === 'save') {
      const fit = cleanFit(b.fit, bikes);
      const all = await this.listAll('f:'), before = all[text(b.id, 64)], id = before?.id || crypto.randomUUID(); // mit id: dieselbe Messung nach einer Korrektur
      if (!before && Object.keys(all).length >= MAX_FITS) throw new BadRequest('Mehr als 200 Messungen gehen nicht. Lösche zuerst alte.');
      saved = id; await this.db.put('f:' + id, { id, at: before?.at ?? this.now(), date: before?.date ?? this.today(), ...fit, note: fit.note || before?.note || '' });
    } else if (b.action === 'bike') {
      const id = text(b.bike, 40); if (!bikes.some(x => x.id === id)) throw new BadRequest('Dieses Rad gibt es nicht mehr.');
      next.bikes = { ...old.bikes, [id]: cleanSizes(b.sizes) };
    } else if (b.action === 'body') next.body = cleanBody(b, old.body, this.today());
    else throw new BadRequest('Das geht nicht.');
    await this.db.put('bikefit', next);
    return this.bikefit(saved);
  }

  // Eigene Übungen, von der KI vorgeschlagen und vom Nutzer aufgenommen.
  async custom() { return (await this.db.get('uebungen')) || []; }
  finder(custom) { return strengthFrame({ today: this.today(), monday: this.today(), custom }).find; }
  async dropExercise(b) {
    await this.db.put('uebungen', (await this.custom()).filter(e => e.id !== text(b.delete, 40)));
    return json({ ok: true, summary: await this.summary() });
  }
  // Tauscht in einer Einheit des KI-Coachs eine Übung. Der Grund der alten gilt für die neue nicht.
  async swapExercise(b) {
    const p = await this.db.get('p:' + text(b.id, 64)), find = this.finder(await this.custom()), ex = find(b.to), i = (p?.exercises || []).findIndex(e => e.id && e.id === b.from);
    if (i < 0 || !ex || p.exercises.some(e => e.id === ex.id)) throw new BadRequest('Diese Übung lässt sich hier nicht tauschen.');
    p.exercises[i] = cleanExercise({ ...b, why: '', part: p.exercises[i].part }, ex);
    await this.db.put('p:' + p.id, p);
    return json({ ok: true, summary: await this.summary() });
  }

  // Der letzte Entwurf. Vergangene Wochen und unterbrochene Läufe räumt er selbst auf.
  async draft() {
    let d = await this.db.get('entwurf');
    if (!d) return null;
    if (addDays(d.monday, 6) < this.today()) { await this.db.delete('entwurf'); return null; }
    if (d.state === 'running' && !this.job) {
      d = { ...d, state: 'error', message: 'Der Entwurf wurde unterbrochen. Bitte noch einmal versuchen.' };
      await this.db.put('entwurf', d);
    }
    return d;
  }
  // ---------- KI-Plan bis zum Rennen (seit 1.35) ----------
  // Die KI plant Woche für Woche, je Wecker eine, seit 1.53 in Blöcken von vier Wochen. Stand unter „rennplan“, fertige Wochen unter „j:“ und dem Montag.
  // weeks: alle Wochen bis zum Rennen, done = geplant, in = im Kalender. to: Ende des Blocks. redo: Montage, die nach einer Angabe des Nutzers neu entstehen.
  // state: run, stop, ready (Entwurf) und on (übernommen, der nächste Block folgt). Beim Besitzer kommt jeder Block als Vorschlag, bei anderen Konten direkt in den Kalender.
  // Beschreibung der KI zu übernommenen Wochen, im Kalender über den Tagen: { text, power }. null entfernt sie. Liefert die alten Notizen.
  // power ist das Warum hinter dem Krafttraining. Es kann Beschwerden nennen und geht deshalb nie an die KI.
  async weekNotes(put) {
    const all = (await this.db.get('wochentexte')) || {}, old = Object.fromEntries(Object.keys(put).map(m => [m, Object.hasOwn(all, m) ? all[m] : null]));
    await this.db.put('wochentexte', Object.fromEntries(Object.entries({ ...all, ...put }).filter(([, t]) => t).sort().slice(-104)));
    return old;
  }
  async dropRacePlan() { await this.db.delete('rennplan'); await this.dropWeeks(); }
  async dropWeeks() { await this.deleteKeys(Object.keys(await this.listAll('j:')).map(k => 'j:' + k)); }
  async racePlan() {
    const r = await this.db.get('rennplan');
    if (!r) return null;
    if (r.date <= this.today() && r.state !== 'run') { await this.dropRacePlan(); return null; }
    if (r.state === 'run' && (await this.db.getAlarm()) === null) await this.db.setAlarm(this.now() + 1000); // der Wecker darf nie fehlen
    return r;
  }
  block(r) { return r.redo ? r.weeks.filter(w => r.redo.includes(w.monday)) : r.weeks.slice(0, r.to ?? r.weeks.length).filter(w => !w.in); }
  // Wann der nächste Block dran ist. Sind Wochen schon verstrichen, zählt die laufende.
  nextBlock(r) { const w = r.weeks.find(x => !x.in); return w ? { ...blockDates(w.monday), monday: w.monday } : null; }
  async racePlanState() {
    const r = await this.racePlan(); if (!r) return null;
    const list = this.block(r), last = r.weeks.findLast(w => w.in), next = this.nextBlock(r), today = this.today();
    return {
      state: r.state, race: r.race, name: r.name, date: r.date, total: list.length, done: list.filter(w => w.done).length, all: r.weeks.length, message: r.message || null,
      auto: !!r.auto, follow: !!last, redo: !!r.redo, direct: !this.owner, until: last ? addDays(last.monday, 6) : null, later: !!r.later,
      ...(r.state === 'on' ? { due: next?.due || null, open: !!next && today >= next.ask, undo: !!r.undo && today <= r.undo.until } : {}),
    };
  }
  // Speichert nur, solange es noch derselbe Plan ist. week: Montag der fertigen Woche.
  async racePlanSave(id, more, week = null) {
    const r = await this.db.get('rennplan');
    if (r?.id !== id) return null;
    const v = { ...r, ...more, weeks: r.weeks.map(w => (w.monday === week ? { ...w, done: true } : w)) };
    if (r.state === 'stop' && more.state === undefined) v.next = null; // inzwischen angehalten
    if (['run', 'stop'].includes(v.state) && this.block(v).every(w => w.done)) Object.assign(v, { state: 'ready', next: null, message: null });
    if (v.state === 'ready') { delete v.note; delete v.jobs; } // der Freitext wird nicht mehr gebraucht
    await this.db.put('rennplan', v);
    if (r.state === 'run' && v.state === 'ready' && !this.owner) { await this.racePlanApply(v, true); await this.notify(coachText(v.redo ? 'Dein Plan ist angepasst und steht im Kalender.' : 'Deine nächsten Wochen stehen im Kalender.')); }
    // Nur was von selbst passiert ist. Anhalten von Hand hat keine Meldung.
    else if (r.state === 'run' && v.state === 'ready') await this.notify(coachText(v.redo ? 'Dein Plan ist angepasst. Sieh dir den Vorschlag an.' : v.to < v.weeks.length || v.weeks.some(w => w.in) ? 'Deine nächsten Wochen sind geplant. Sieh dir den Vorschlag an.' : 'Dein Plan bis zum Rennen ist fertig.'));
    else if (r.state === 'run' && v.state === 'stop' && v.message) await this.notify(coachText('Der Plan bis zum Rennen ist angehalten.'));
    return v;
  }
  async racePlanStep() {
    const r = await this.db.get('rennplan'), epoch = this.epoch, today = this.today(), stop = message => this.racePlanSave(r.id, { state: 'stop', next: null, message });
    const races = Object.values(await this.listAll('r:')), race = races.find(x => x.id === r.race), goal = await this.db.get('goal');
    if (!race || !goal || race.date !== r.date || race.type !== r.type) return stop('Das Rennen wurde inzwischen geändert. Verwirf den Plan und erstelle ihn neu.');
    const first = this.block(r).find(w => !w.done); if (!first) return this.racePlanSave(r.id, {});
    const i = r.weeks.indexOf(first), { monday } = first, all = planDates(monday, { today, race, races });
    if (!all.length) return this.racePlanSave(r.id, { next: this.now() }, monday);
    // Niemand wartet darauf: nachts nicht weiter, damit auch keine Mitteilung kommt.
    const clock = localMinutes(this.now(), this.tz);
    if (r.later && (clock < 7 * 60 || clock >= 21 * 60)) return this.racePlanSave(r.id, { next: this.now() + 30 * MIN });
    const block = await this.aiBlock(); if (block) return stop((await block.json()).message);
    // Die Stunden folgen immer der Phase. Weniger werden sie nur durch eine Angabe des Nutzers.
    const target = (await this.summary(null, race.date)).season.weeks.find(w => w.monday === monday)?.target, plain = Math.max(0.5, Math.min(40, (target || 0) / 3600));
    const { hours, dates, back } = withChange(r.change, { monday, hours: plain, dates: all });
    const before = [...(r.before || []), ...Object.values(await this.listAll('j:'))].filter(w => w.monday < monday).sort((a, b) => a.monday.localeCompare(b.monday));
    const keep = async week => {
      if (epoch !== this.epoch || (await this.db.get('rennplan'))?.id !== r.id) return null; // inzwischen verworfen oder gelöscht
      await this.db.put('j:' + monday, { monday, hours, dates: all, style: goal.style || '', ...week });
      return this.racePlanSave(r.id, { tries: 0, next: this.now(), jobs: {}, straight: false }, monday);
    };
    if (!dates.length) return keep({ summary: 'In dieser Woche hast du frei.', units: [], own: [], notes: [], phase: null, swims: false });
    const later = r.later && !r.straight ? { jobs: r.jobs || {}, now: this.now(), save: async (n, job) => { const cur = await this.db.get('rennplan'); if (epoch === this.epoch && cur?.id === r.id) await this.db.put('rennplan', { ...cur, jobs: { ...cur.jobs, [n]: job } }); } } : null;
    try {
      const { notes, focus, note, ...week } = await this.draftWeek({ monday, hours, dates, goal, focus: r.focus, note: r.note || '', epoch, later, plan: { nr: i + 1, total: r.weeks.length, left: r.weeks.length - 1 - i, before: recap(before), back } });
      return await keep({ notes: notes || [], ...week });
    } catch (e) {
      if (epoch !== this.epoch) return null;
      if (e instanceof AiWait) return this.racePlanSave(r.id, e.direct ? { straight: true, jobs: {}, next: this.now() } : { next: this.now() + BATCH_WAIT });
      if (!(e instanceof AiError)) throw e;
      console.error('KI-Fehler: ' + e.kind); // ohne Inhalte
      const tries = r.tries + 1;
      return ['busy', 'network', 'answer'].includes(e.kind) && tries < PLAN_TRIES ? this.racePlanSave(r.id, { tries, next: this.now() + PLAN_WAIT }) : stop(e.message);
    }
  }
  // Alle fünf Minuten, ohne KI: fragt drei Tage vorher nach und beginnt eine Woche vor dem Ende den nächsten Block.
  async planDue() {
    const r = await this.db.get('rennplan');
    if (r?.state === 'run' && (await this.db.getAlarm()) === null) await this.db.setAlarm(this.now() + 1000);
    if (r?.state !== 'on') return;
    const today = this.today(), next = this.nextBlock(r), clock = localMinutes(this.now(), this.tz);
    if (r.date <= today) return this.dropRacePlan();
    if (!next || today < next.ask || clock < 9 * 60 || clock >= 21 * 60) return;
    if (!r.asked) {
      await this.db.put('rennplan', { ...r, asked: today });
      return this.notify(coachText(r.auto ? 'Bald kommen deine nächsten Wochen. Ist etwas anders, sag es vorher in der App.' : 'Dein Plan endet bald. Plane die nächsten Wochen in der App.'));
    }
    if (r.auto && today >= next.due && r.asked < today && !this.job) await this.racePlanNext(r, true);
  }
  async racePlanNext(r, later) {
    const race = Object.values(await this.listAll('r:')).find(x => x.id === r.race), today = this.today(), start = this.nextBlock(r)?.monday, from = start > mondayOf(today) ? start : mondayOf(today);
    if (!race || race.date <= today) { await this.dropRacePlan(); await this.notify(coachText('Der Plan ist beendet, weil das Rennen nicht mehr eingetragen ist.')); return; }
    const old = r.weeks.filter(w => w.in && w.monday < from), weeks = [...old, ...planWeeks(from, race.date)];
    if (weeks.length === old.length) return; // das Rennen liegt jetzt früher, es fehlt nichts
    const now = this.now(), { undo, redo, asked, jobs, straight, message, ...rest } = r;
    await this.db.put('rennplan', { ...rest, name: race.name, date: race.date, type: race.type, weeks, to: blockEnd(weeks.length, old.length), state: 'run', later, tries: 0, next: now });
    await this.db.setAlarm(now);
  }
  // Der Nutzer meldet: krank oder Pause, freie Tage, weniger Zeit, Beschwerden. Betroffene Wochen im Kalender entstehen neu, der nächste Block rechnet es mit ein.
  async racePlanChange(r, b) {
    if (r.state !== 'on') throw new BadRequest('Übernimm oder verwirf zuerst den offenen Vorschlag.');
    if (!this.aiKey) return this.aiBlock();
    if (this.job) return fail(409, 'aibusy', 'Es entsteht gerade schon ein Entwurf.');
    const today = this.today(), note = text(b.note, 500), change = cleanChange(b, today, r.change);
    if (note && b.noteOk !== true) throw new BadRequest('Bitte stimme zu, dass dein Text an Anthropic geht.');
    if (!note && !b.pause && !change.off && change.max === undefined) throw new BadRequest('Bitte gib an, was anders ist.');
    const races = Object.values(await this.listAll('r:')), race = races.find(x => x.id === r.race);
    if (!race || race.date !== r.date || race.type !== r.type) throw new BadRequest('Das Rennen wurde inzwischen geändert. Beende den Plan und erstelle ihn neu.');
    const season = (await this.summary(null, race.date)).season.weeks;
    const redo = r.weeks.filter(w => w.in && w.monday >= mondayOf(today)).filter(w => {
      const dates = planDates(w.monday, { today, race, races });
      return dates.length && (note || withChange(change, { monday: w.monday, hours: (season.find(x => x.monday === w.monday)?.target || 0) / 3600, dates }).changed);
    }).map(w => w.monday);
    const now = this.now(), { undo, jobs, straight, ...rest } = r, v = { ...rest, change };
    if (!redo.length) { await this.db.put('rennplan', note ? { ...v, note } : v); return null; } // betrifft erst den nächsten Block
    await this.db.put('rennplan', { ...v, ...(note ? { note } : {}), redo, weeks: r.weeks.map(w => (redo.includes(w.monday) ? { ...w, done: false } : w)), state: 'run', later: false, tries: 0, next: now });
    await this.db.setAlarm(now);
    return null;
  }
  // Zurück zu dem, was im Kalender steht. Die neue Kennung sorgt dafür, dass eine laufende Anfrage nichts mehr speichert.
  async racePlanBack(r) {
    const { redo, undo, note, jobs, straight, message, next, later, change, ...rest } = r, weeks = r.weeks.map(w => ({ ...w, done: !!w.in })), n = weeks.filter(w => w.in).length;
    if (!n) return this.dropRacePlan();
    await this.dropWeeks();
    await this.db.put('rennplan', { ...rest, id: crypto.randomUUID(), weeks, to: n, state: 'on', ...(redo ? {} : { auto: false, asked: this.today(), ...(change ? { change } : {}) }) });
  }
  // Nur bei Konten, in deren Kalender ein Block direkt kommt. Von Hand Geändertes und Vergangenes bleibt.
  async racePlanUndo(r) {
    const today = this.today(), u = r.undo;
    if (r.state !== 'on' || !u || today > u.until) throw new BadRequest('Das lässt sich nicht mehr zurücknehmen.');
    const all = await this.listAll('p:');
    await this.deleteKeys(u.ids.filter(id => all[id]?.ai && all[id].date >= today).map(id => 'p:' + id));
    await this.putAll(Object.fromEntries(u.old.filter(p => p.date >= today).map(p => ['p:' + p.id, p])));
    if (u.texts) await this.weekNotes(u.texts);
    await this.racePlanBack({ ...r, weeks: u.redo ? r.weeks : r.weeks.map(w => (u.weeks.includes(w.monday) ? { ...w, in: false } : w)), ...(u.redo ? { redo: u.weeks } : {}) });
  }
  async racePlanStart(b) {
    if (!this.aiKey) return this.aiBlock();
    const today = this.today(), races = Object.values(await this.listAll('r:')), old = races.find(r => r.id === text(b.race, 64));
    if (!old || old.date <= today) throw new BadRequest('Bitte wähle ein Rennen, das noch kommt.');
    const goal = await this.db.get('goal');
    if (!goal) throw new BadRequest('Trag zuerst dein Ziel ein.');
    const { km, focus, time, ...rest } = old, race = { ...rest, ...cleanRace({ name: old.name, date: old.date, type: old.type, peak: old.peak, ...Object.fromEntries(['type', 'km', 'peak', 'focus', 'time'].filter(k => k in b).map(k => [k, b[k]])), prio: 'A' }, today, old) };
    const other = races.find(r => r.id !== race.id && r.main && mondayOf(r.date) === mondayOf(race.date) && r.date <= race.date);
    if (other) throw new BadRequest(`„${other.name}“ ist in derselben Woche auch ein A-Wettkampf. Setze ihn erst auf B oder C.`);
    const note = text(b.note, 500);
    if (note && b.noteOk !== true) throw new BadRequest('Bitte stimme zu, dass dein Text an Anthropic geht.');
    // Das Konzept steht beim Ziel und gilt damit auch für einzelne Wochen und die Auswertung.
    const style = STYLES.includes(b.style) ? b.style : goal.style || '';
    const from = b.start === 'next' ? addDays(mondayOf(today), 7) : mondayOf(today), weeks = planWeeks(from, race.date);
    if (!weeks.length) throw new BadRequest('Bis zu diesem Rennen ist keine ganze Woche mehr. Beginne mit dieser Woche.');
    const block = await this.aiBlock(); if (block) return block;
    const rp = await this.db.get('rennplan');
    if (this.job || (rp?.state === 'run' && !rp.later)) return fail(409, 'aibusy', 'Es entsteht gerade schon ein Entwurf.');
    await this.dropRacePlan();
    const now = this.now();
    await this.db.put({ ['r:' + race.id]: race, goal: { ...goal, style }, rennplan: { id: crypto.randomUUID(), state: 'run', auto: b.auto === true, to: blockEnd(weeks.length, 0), race: race.id, name: race.name, date: race.date, type: race.type, focus: cleanFocus(b.strength) || [], ...(note ? { note } : {}), weeks, at: now, tries: 0, next: now } });
    await this.db.setAlarm(now);
    return json({ ok: true, summary: await this.summary() });
  }
  async racePlanDo(b) {
    if (b.action === 'start') return this.racePlanStart(b);
    const r = await this.db.get('rennplan');
    if (!r) throw new BadRequest('Es gibt keinen Plan mehr.');
    if (b.action === 'stop') { if (r.state === 'run') await this.racePlanSave(r.id, { state: 'stop', next: null, message: null }); }
    else if (b.action === 'go') {
      if (this.job) return fail(409, 'aibusy', 'Es entsteht gerade schon ein Entwurf.');
      if (r.state === 'stop') { await this.racePlanSave(r.id, { state: 'run', tries: 0, next: this.now(), message: null }); await this.db.setAlarm(this.now()); }
    }
    else if (b.action === 'discard') await this.racePlanBack(r);
    else if (b.action === 'end') await this.dropRacePlan(); // was im Kalender steht, bleibt
    else if (b.action === 'apply') await this.racePlanApply(r);
    else if (b.action === 'auto') await this.db.put('rennplan', { ...r, auto: b.on === true });
    else if (b.action === 'undo') await this.racePlanUndo(r);
    else if (b.action === 'change') { const bad = await this.racePlanChange(r, b); if (bad) return bad; }
    else if (b.action === 'next') {
      const next = this.nextBlock(r);
      if (r.state !== 'on' || !next || this.today() < next.ask) throw new BadRequest('Die nächsten Wochen sind noch nicht dran.');
      if (this.job) return fail(409, 'aibusy', 'Es entsteht gerade schon ein Entwurf.');
      await this.racePlanNext(r, false);
    }
    else throw new BadRequest('Diese Aktion gibt es nicht.');
    return json({ ok: true, summary: await this.summary() });
  }
  // Ersetzt frühere KI-Einheiten nur in den fertigen Wochen und nur ab heute. Eigene bleiben.
  async racePlanApply(r, direct = false) {
    if (r.state === 'on') throw new BadRequest('Es gibt gerade keinen offenen Vorschlag.');
    if (r.state === 'run') throw new BadRequest('Der Plan ist noch nicht fertig. Halte ihn erst an.');
    const today = this.today(), find = this.finder(await this.custom()), z = await this.zones(), weeks = Object.values(await this.listAll('j:'));
    const dates = weeks.flatMap(w => w.dates).filter(d => d >= today), units = weeks.flatMap(w => this.cleanUnits(w.units, w.dates.filter(d => d >= today), find, false, z));
    const all = Object.values(await this.listAll('p:')), gone = all.filter(p => p.ai && dates.includes(p.date));
    if (!units.length && !gone.length && !direct) throw new BadRequest('Der Plan ist leer.');
    if (all.length - gone.length + units.length > 1000) throw new BadRequest('Es sind schon zu viele Einheiten geplant.');
    const now = this.now(), made = units.map((u, i) => ({ ...u, id: crypto.randomUUID(), ai: true, created: now + i }));
    await this.deleteKeys(gone.map(p => 'p:' + p.id));
    await this.putAll(Object.fromEntries(made.map(p => ['p:' + p.id, p])));
    const texts = await this.weekNotes(Object.fromEntries(weeks.filter(w => w.dates.some(d => d >= today)).map(w => [w.monday, weekNote(w, w.units)])));
    await this.dropWeeks();
    // Danach wartet der Plan auf den nächsten Block. Für die KI bleiben Titel und Dauer der letzten Wochen.
    const { redo, undo, note, jobs, straight, message, later, change, asked, ...rest } = r, mine = this.block(r).filter(w => w.done).map(w => w.monday);
    const list = r.weeks.map(w => (w.in || mine.includes(w.monday) ? { monday: w.monday, done: true, in: true } : { monday: w.monday, done: false })), to = list.filter(w => w.in).length, end = addDays(list[to - 1]?.monday || today, 6);
    const before = [...(r.before || []).filter(w => !mine.includes(w.monday)), ...weeks.map(w => ({ monday: w.monday, phase: w.phase, units: w.units.map(u => ({ sport: u.sport, name: u.name, dur: u.dur })) }))].sort((a, b) => a.monday.localeCompare(b.monday)).slice(-6);
    const left = redo ? change : laterChange(change, end), first = dates[0] || today, soon = addDays(today, 2);
    if (to === list.length && !direct) return this.dropRacePlan(); // alles bis zum Rennen steht im Kalender
    await this.db.put('rennplan', { ...rest, id: crypto.randomUUID(), state: 'on', next: null, weeks: list, to, before, ...(left ? { change: left } : {}), ...(redo && asked ? { asked } : {}), ...(direct ? { undo: { ids: made.map(p => p.id), old: gone, texts, weeks: mine, redo: !!redo, until: first > soon ? first : soon } } : {}) });
  }
  async racePlanView() {
    const state = await this.racePlanState();
    if (!state) return null;
    const r = await this.db.get('rennplan'), done = await this.listAll('j:'), profile = await this.db.get('profile'), z = zones(profile?.perf, profile?.areas), season = (await this.summary(null, r.date)).season.weeks;
    return { ...state, change: r.change ? { off: r.change.off || null, max: r.change.max ?? null } : null, weeks: r.weeks.map(({ monday, done: ready, in: placed }, nr) => {
      const w = done[monday], s = season.find(x => x.monday === monday), share = w && intensity(w.units);
      if (!w) return { monday, done: ready, placed: !!placed && ready, open: !placed && nr >= (r.to ?? r.weeks.length), hours: (s?.target || 0) / 3600, phase: s ? (s.easy && s.phase !== 'recover' ? 'Entlastung' : s.phase) : null, units: [], hints: [] };
      return { monday, done: true, hours: w.hours, phase: w.phase, summary: w.summary, power: w.power || '', check: w.check || '', intensity: share, units: w.units.map(u => withTargets(u, z)), hints: [...w.notes, ...draftHints({ units: w.units, own: w.own, time: w.swims ? profile?.time : noSwim(profile?.time), dates: w.dates }), ...styleHints(w.style, share, w.phase)] };
    }) };
  }

  // Für die App: mit eigenen Werten zu jeder Zone und Hinweisen, wo der Entwurf vom Profil abweicht.
  async draftView({ own = [], units = [], phase = null, notes = [], focus = null, ...d }) {
    const share = intensity(units), load = d.state === 'ready' ? (await this.summary({ units, own, monday: d.monday })).draftLoad : [];
    const profile = await this.db.get('profile'), z = zones(profile?.perf, profile?.areas);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(d.monday, i)).filter(x => x >= localDate(d.at, this.tz));
    return { ...d, coach: !!focus, focus: spotNames(focus || []), units: units.map(u => withTargets(u, z)), intensity: share, hints: d.state !== 'ready' ? [] : [...notes, ...load, ...draftHints({ units, own, time: profile?.time, dates }), ...styleHints(d.style, share, phase)] };
  }

  // Geschätzte KI-Kosten je Monat in US-Dollar, höchstens 24 Monate.
  async aiCost() { const month = this.today().slice(0, 7), all = (await this.db.get('kikosten')) || {}, c = all[month], sum = Object.values(all).reduce((s, x) => ({ n: s.n + x.n, usd: s.usd + x.usd }), { n: 0, usd: 0 }); return { month, n: c?.n || 0, usd: c?.usd || 0, avg: sum.n ? sum.usd / sum.n : null }; }
  async addCost(usd) {
    if (!(usd > 0)) return;
    const month = this.today().slice(0, 7), all = (await this.db.get('kikosten')) || {}, c = all[month] || { n: 0, usd: 0 };
    all[month] = { n: c.n + 1, usd: Math.round((c.usd + usd) * 1e6) / 1e6 };
    await this.db.put('kikosten', Object.fromEntries(Object.entries(all).sort().slice(-24)));
  }

  // Nimmt die Antwort der KI (title, minutes, distance_m) und den Entwurf aus der App (name, dur, dist).
  // find: Übung zu einer Kennung. raw: Übungen der KI unverändert als „ex“ mitgeben.
  // Hat eine Krafteinheit Übungen, aber keine gültige, entfällt sie: Sonst würde die App stillschweigend andere wählen.
  cleanUnits(units, dates, find = null, raw = false, zones = null) {
    return list(units, 20).filter(u => isObj(u) && dates.includes(u.date) && UNIT_SPORTS.includes(u.sport)).map(u => {
      const steps = cleanSteps(u.steps, u.sport, zones), exercises = cleanExercises(u.exercises, u.sport, find || undefined);
      if (u.sport === 'strength' && list(u.exercises, 20).length && !exercises.length) return null;
      const sum = u.sport === 'strength' ? {} : stepTotals(steps);
      return {
        date: u.date, sport: u.sport, name: text(u.title ?? u.name, 80), note: text(u.note, 500),
        dur: sum.dur || Math.round(numIn(u.minutes, 1, 1440) * 60 || numIn(u.dur, 0, 86400) || 0),
        dist: (u.sport !== 'multi' && sum.dist) || Math.round(numIn(u.distance_m ?? u.dist, 0, 1_000_000) || 0),
        ...(steps.length ? { steps } : {}), ...(exercises.length ? { exercises } : {}), ...(raw ? { ex: u.ex } : {}),
      };
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  }

  // Übernimmt den Entwurf. Frühere KI-Einheiten der Woche (ab heute) werden ersetzt, eigene bleiben.
  async aiApply(b) {
    const dates = await this.planDays(b.monday);
    // Neue Übungen kommen nur aus dem Entwurf auf dem Server und nur mit Zustimmung (add) in die Übungsdatenbank.
    const added = ((await this.db.get('entwurf'))?.added || []).filter(e => list(b.add, 5).includes(e.id)), custom = addCustom(await this.custom(), added);
    const units = this.cleanUnits(b.units, dates, this.finder(custom), false, await this.zones());
    if (!units.length) throw new BadRequest('Der Entwurf ist leer.');
    const all = Object.values(await this.listAll('p:'));
    if (all.length + units.length > 1000) throw new BadRequest('Es sind schon zu viele Einheiten geplant.');
    await this.deleteKeys(all.filter(p => p.ai && dates.includes(p.date)).map(p => 'p:' + p.id));
    const now = this.now(), put = {};
    units.forEach((u, i) => { const id = crypto.randomUUID(); put['p:' + id] = { ...u, id, ai: true, created: now + i }; });
    if (added.length) put.uebungen = custom;
    await this.putAll(put);
    const d = await this.db.get('entwurf');
    await this.weekNotes({ [b.monday]: d?.monday === b.monday ? weekNote(d, units) : null }); // der Text kommt nur vom Server
    if (!this.job) await this.db.delete('entwurf');
    return json({ ok: true, summary: await this.summary() });
  }

  // Entfernt alle offenen Einheiten der KI ab heute. Trainiertes, Vergangenes und selbst Geplantes bleibt.
  async aiClear() {
    const units = openAi((await this.summary()).calendar, this.today());
    await this.deleteKeys(units.map(p => 'p:' + p.id));
    const now = mondayOf(this.today());
    await this.weekNotes(Object.fromEntries(Object.keys((await this.db.get('wochentexte')) || {}).filter(m => m >= now).map(m => [m, null])));
    if ((await this.db.get('rennplan'))?.weeks.some(w => w.in)) await this.dropRacePlan(); // sonst käme der nächste Block trotzdem
    return json({ ok: true, removed: units.length, summary: await this.summary() });
  }

  // ---------- Mitteilungen ----------
  // „q:“ und Prüfsumme der Adresse: ein Gerät mit Auswahl, Uhrzeiten und Tag der letzten Mitteilung. „push“: Schlüssel des Absenders, entsteht beim ersten Mal, wird nie ausgegeben.
  // Ein Gerät gilt nur, solange seine Anmeldung und das Passwort gelten.
  async pushKeys() {
    const old = await this.db.get('push'); if (old) return old;
    const made = await newKeys(); // inzwischen kann ein zweiter Aufruf fertig sein
    return await this.db.get('push') || (await this.db.put('push', made), made);
  }
  pushSeal() { return sign(this.env.APP_PASSWORD, 'push'); }
  async dropDevices(test) { await this.deleteKeys(Object.entries(await this.listAll('q:')).filter(([, d]) => test(d)).map(([k]) => 'q:' + k)); }
  async pushDo(b, login) {
    if (b.action === 'state') {
      const d = b.endpoint ? await this.db.get('q:' + await deviceId(cleanEndpoint(b.endpoint))) : null, on = d && d.login === (login || null) && d.seal === await this.pushSeal();
      return json({ key: (await this.pushKeys()).pub, device: on ? { topics: d.topics, times: d.times } : null });
    }
    if (b.action === 'save') {
      const device = await cleanDevice(b), id = await deviceId(device.endpoint), all = await this.listAll('q:'), now = this.now(), old = all[id], past = already(device.times, this.today(), localMinutes(now, this.tz));
      if (!old && Object.keys(all).length >= MAX_DEVICES) throw new BadRequest(`Mehr als ${MAX_DEVICES} Geräte sind nicht möglich.`);
      // Eine neue, spätere Uhrzeit gilt noch heute.
      const sent = { ...Object.fromEntries(Object.entries(old?.sent || {}).filter(([k]) => old.times[k] === device.times[k])), ...past };
      await this.db.put('q:' + id, { ...device, login: login || null, seal: await this.pushSeal(), created: old?.created || now, sent });
      return json({ ok: true, device: { topics: device.topics, times: device.times } });
    }
    const id = await deviceId(cleanEndpoint(b.endpoint));
    if (b.action === 'off') { await this.db.delete('q:' + id); return json({ ok: true }); }
    if (b.action !== 'test') throw new BadRequest('Das geht nicht.');
    const d = await this.db.get('q:' + id); if (!d) throw new BadRequest('Dieses Gerät ist nicht angemeldet.');
    const r = await this.sendPush(id, d, TEST_TEXT);
    return r === 'ok' ? json({ ok: true }) : r === 'gone' ? fail(410, 'gone', 'Dieses Gerät nimmt keine Mitteilungen mehr an. Schalte sie neu ein.') : fail(502, 'push', 'Die Mitteilung ließ sich gerade nicht senden. Bitte später noch einmal.');
  }
  async sendPush(id, device, message) {
    const login = device.login && await this.db.get(device.login);
    if (device.seal !== await this.pushSeal() || (device.login && !(login?.until > this.now()))) { await this.db.delete('q:' + id); return 'gone'; }
    const r = await push({ device, message, keys: await this.pushKeys(), contact: this.env.ALLOWED_ORIGIN, now: this.now(), fetch: this.http });
    if (r === 'gone') await this.db.delete('q:' + id);
    return r;
  }
  // Meldung des KI-Coachs an alle Geräte, die sie möchten. Ein Fehler dabei darf den Plan nie stören.
  async notify(message) {
    try { await Promise.all(Object.entries(await this.listAll('q:')).filter(([, d]) => d.topics.coach).map(([id, d]) => this.sendPush(id, d, message))); } catch (e) { console.error(e?.stack); }
  }
  // Alle fünf Minuten. Liest nur, was nötig ist, damit die Rechenzeit klein bleibt.
  async pushDue() {
    const all = Object.entries(await this.listAll('q:')), today = this.today(), now = localMinutes(this.now(), this.tz), due = k => all.filter(([, d]) => isDue(d, k, today, now));
    const tell = (list, topic, message) => Promise.all(list.map(async ([id, d]) => {
      if (message && await this.sendPush(id, d, message) === 'error') return; // in fünf Minuten noch einmal
      const cur = await this.db.get('q:' + id); if (cur) await this.db.put('q:' + id, { ...cur, sent: { ...cur.sent, [topic]: today } });
    }));
    const a = due('today'), b = due('check');
    if (a.length) {
      const done = new Set(((await this.db.get('a:' + today)) || []).map(x => sportOf(x.type)));
      const plans = Object.values(await this.listAll('p:')).filter(p => p.date === today && !p.off && !done.has(p.sport)).sort(byTime);
      await tell(a, 'today', todayText(plans, Object.values(await this.listAll('r:')).some(r => r.date === today)));
    }
    if (b.length) await tell(b, 'check', await this.db.get('c:' + today) ? null : CHECK_TEXT);
  }

  // ---------- Datenschutz ----------
  async exportAll() {
    const values = async prefix => Object.values(await this.listAll(prefix));
    const activities = (await values('a:')).flat();
    const { lastOk = null, paused = false } = await this.meta();
    // Das Garmin-Token ist ein Zugang, keine Gesundheitsangabe: Es wird bewusst nicht exportiert.
    return json({
      app: 'Formwerk', version: VERSION, exportedAt: new Date(this.now()).toISOString(), timezone: this.tz,
      days: await values('d:'), activities, sessions: await values('s:'), plans: await values('p:'), library: await values('u:'), races: await values('r:'), weekTargets: await values('v:'), checkins: await values('c:'), ratings: await values('e:'), bikes: (await this.db.get('raeder')) || [], bikeChoices: await values('b:'), bikefits: await values('f:'), bikefit: (await this.db.get('bikefit')) || null, files: await values('h:'), streams: await values('t:'), routes: await values('g:'), privacy: (await this.db.get('privat')) || null, weights: await values('w:'), importedDays: await values('m:'), importedActivities: (await values('n:')).flat(),
      strength: (await this.db.get('kraft')) || null, exercises: await this.custom(), settings: await this.settings(), goal: (await this.db.get('goal')) || null, profile: (await this.db.get('profile')) || null, aiRequests: (await this.db.get('ki')) || null, aiDraft: (await this.db.get('entwurf')) || null, racePlan: (await this.db.get('rennplan')) || null, racePlanWeeks: await values('j:'), weekNotes: (await this.db.get('wochentexte')) || {}, aiCosts: (await this.db.get('kikosten')) || null, heartRate: (await this.db.get('hr')) || null, olderLoad: (await this.db.get('aelter')) || null, status: { lastOk, paused },
      pushDevices: (await values('q:')).map(({ endpoint, topics, times, created, sent }) => ({ service: new URL(endpoint).hostname, topics, times, created, sent })), // Adresse und Schlüssel sind Zugänge, sie fehlen bewusst
      ...(this.owner ? {} : { consent: this.memberView(), aiWeeks: (await this.db.get('kiwochen')) || null }),
      account: await this.accountInfo(), // ob es ein Passwort gibt, nie das Passwort oder seine Prüfsumme
      logins: (await this.logins()).map(([, l]) => l), // ohne Prüfsummen: Das sind Zugänge
    });
  }
  async deleteEverything(b) {
    if (b.confirm !== 'ALLES LÖSCHEN') throw new BadRequest('Die Bestätigung fehlt.');
    // Zuerst E-Mail-Adresse und Passwort. Klappt das nicht, bleibt alles, wie es war, und die App meldet den Fehler.
    if (this.env.KONTEN && !(await accounts(this.env, '/remove', { id: this.id })).ok) return fail(500, 'server', 'Das Löschen hat nicht geklappt. Bitte noch einmal versuchen.');
    this.epoch++; this.member = null;
    await this.db.deleteAlarm();
    await this.db.deleteAll();
    if (!this.owner) return this.loggedOut(); // das Konto gibt es nicht mehr
    // Danach ruht der Abruf, sonst wären die Daten beim nächsten Öffnen wieder da.
    await this.db.put('meta', { paused: true });
    return this.loggedOut();
  }
}
