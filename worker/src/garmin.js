// Garmin Connect Personal API, nur lesen. Vorlage: github.com/garmin/connect-personal-api-python
import { addDays, diffDays } from './model.js';
import * as N from './normalize.js';

const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const HOUR = 3600000;

export const PATHS = {
  hrv: (a, b) => `/hrv-service/hrv/daily/${a}/${b}`,
  hrvDay: d => `/hrv-service/hrv/${d}`,
  sleep: (a, b) => `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${a}&endDate=${b}`,
  sleepDay: d => `/sleep-service/sleep/dailySleep?date=${d}`,
  daily: (a, b) => `/usersummary-service/v2/dailysummaries?startDate=${a}&endDate=${b}`,
  battery: (a, b) => `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${a}&endDate=${b}`,
  stress: (a, b) => `/usersummary-service/stats/stress/daily/${a}/${b}`,
  steps: (a, b) => `/usersummary-service/stats/steps/daily/${a}/${b}`,
  activities: (a, b, start = 0) => `/activitylist-service/activities/search/activities?start=${start}&limit=100&startDate=${a}&endDate=${b}`,
  file: id => `/download-service/files/activity/${id}`, // Originaldatei als ZIP
  zones: () => '/biometric-service/heartRateZones/v2',
  weight: (a, b) => `/weight-service/weight/range/${a}/${b}?includeAll=true`,
};

export class GarminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.kind = status === 401 || status === 403 ? 'key' : status === 429 ? 'rate' : 'other';
  }
}

function tokenExpiry(jwt, now) {
  try {
    const body = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(body));
    if (exp > 0) return exp * 1000;
  } catch { /* kein lesbares Ablaufdatum */ }
  return now + 12 * HOUR; // ein früheres Ende fängt die Wiederholung bei 401 ab
}

// store: { get(), set(token) } – merkt sich das Token zwischen den Abrufen.
export function createClient({ apiKey, store, fetch, now }) {
  let current = null, pending = null, renewed = false;

  async function request(path, options) {
    try {
      return await fetch(BASE + path, { ...options, signal: AbortSignal.timeout(20000) });
    } catch {
      throw new GarminError(0, 'Garmin ist nicht erreichbar.');
    }
  }
  async function renew() {
    const res = await request(TOKEN_PATH, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${apiKey}` } });
    const jwt = (await res.text()).trim().replace(/^"|"$/g, '');
    if (!res.ok) throw new GarminError(res.status, `Token-Abruf: Antwort ${res.status}`);
    if (!jwt) throw new GarminError(0, 'Token-Abruf: leere Antwort');
    current = { jwt, exp: tokenExpiry(jwt, now()) };
    await store.set(current);
    return current;
  }
  // Mehrere Abrufe gleichzeitig teilen sich ein neues Token (auch einen Fehlschlag).
  function token(bad) {
    if (bad && current && current.jwt !== bad) return Promise.resolve(current);
    if (bad && !pending && renewed) throw new GarminError(401, 'Garmin lehnt auch das neue Token ab.');
    if (!pending) {
      pending = (async () => {
        if (!bad) {
          current ||= await store.get();
          if (current && current.exp - HOUR > now()) return current;
        }
        renewed = true;
        return renew();
      })();
      pending.then(() => { pending = null; }, () => { /* Fehlschlag gilt für den ganzen Abruf */ });
    }
    return pending;
  }

  // raw: Datei statt JSON
  return async function get(path, { raw = false } = {}) {
    let t = await token();
    const call = () => request(path, { headers: { Accept: raw ? 'application/zip, application/x-zip-compressed, application/octet-stream' : 'application/json', Authorization: `Bearer ${t.jwt}` } });
    let res = await call();
    if (res.status === 401) {
      await res.text();
      t = await token(t.jwt);
      res = await call();
    }
    if (raw && res.ok) return res.arrayBuffer();
    const text = await res.text();
    if (!res.ok) throw new GarminError(res.status, `Antwort ${res.status}`);
    if (!text.trim()) return null;
    try { return JSON.parse(text); } catch { throw new GarminError(0, 'Antwort ist nicht lesbar.'); }
  };
}

export function chunks(from, to, size = 28) {
  const out = [];
  for (let a = from; a <= to; a = addDays(a, size)) {
    const end = addDays(a, size - 1);
    out.push([a, end < to ? end : to]);
  }
  return out;
}

// Holt einen Zeitraum. Jeder Abruf ist einzeln abgesichert.
export async function fetchRange(get, { from, to, tz, withZones }) {
  const days = {}, activities = [], errors = [];
  let success = 0, stop = false, hr = null;

  async function load(source, path, { optional = false } = {}) {
    if (stop) return undefined;
    try {
      const json = await get(path);
      success++;
      return json;
    } catch (e) {
      if (e.kind === 'rate') stop = true; // Garmin nicht weiter belasten
      if (!optional || e.kind === 'rate') errors.push({ source, kind: e.kind || 'other', message: e.message });
      return undefined;
    }
  }
  const put = map => { for (const [d, v] of Object.entries(map)) if (d >= from && d <= to) days[d] = N.mergeDay(days[d], v); };

  // Neueste Stücke zuerst: Bricht Garmin ab, ist das Wichtigste schon da.
  for (const [a, b] of chunks(from, to).reverse()) {
    const [hrv, sleep, daily, battery, acts, weight] = await Promise.all([
      load('HRV', PATHS.hrv(a, b)), load('Schlaf', PATHS.sleep(a, b)), load('Tageswerte', PATHS.daily(a, b)),
      load('Body Battery', PATHS.battery(a, b)), load('Aktivitäten', PATHS.activities(a, b)),
      load('Gewicht', PATHS.weight(a, b), { optional: true }),
    ]);
    const dailyDays = N.normDaily(daily, tz);
    const lacks = key => !Object.values(dailyDays).some(d => key in d);
    if (lacks('steps')) put(N.normSteps(await load('Schritte', PATHS.steps(a, b))));
    if (lacks('stress')) put(N.normStress(await load('Stress', PATHS.stress(a, b))));
    for (const map of [N.normHrv(hrv), N.normSleep(sleep), dailyDays, N.normBattery(battery), N.normWeight(weight)]) put(map);

    if (acts !== undefined) {
      const byDay = N.normActivities(acts);
      let page = acts, start = 100, complete = true;
      while (complete && N.listOf(page, x => x.activityId).length >= 100 && start < 300) {
        page = await load('Aktivitäten', PATHS.activities(a, b, start));
        if (page === undefined) complete = false;
        for (const [d, l] of Object.entries(N.normActivities(page))) byDay[d] = [...(byDay[d] || []), ...l];
        start += 100;
      }
      if (complete) activities.push({ from: a, to: b, byDay });
    }
  }

  // Sammelabruf ohne die letzten Nächte oder ohne Zeiten: Tag einzeln nachladen.
  const detail = diffDays(to, from) > 7 ? 1 : 3;
  for (let i = 0; i < detail; i++) {
    const d = addDays(to, -i);
    if (d < from) break;
    if (!days[d]?.sleep?.start) put(N.normSleep(await load('Schlaf (Tag)', PATHS.sleepDay(d), { optional: true })));
    if (!days[d]?.hrv) put(N.normHrv(await load('HRV (Tag)', PATHS.hrvDay(d), { optional: true })));
  }
  if (withZones) hr = N.normZones(await load('Pulszonen', PATHS.zones()));

  return { days, activities, hr, errors, success };
}

// Ältere Tage auf Knopfdruck: höchstens 28 Tage, nur was der Fortschritt zeigt, möglichst wenige Abrufe.
export async function fetchOlder(get, { from, to, tz }) {
  const errors = [], inside = ([d]) => d >= from && d <= to; let success = 0;
  const load = async path => { try { const r = await get(path); success++; return r; } catch (e) { errors.push(e.kind || 'other'); return undefined; } };
  const [hrv, sleep, daily, first] = await Promise.all([load(PATHS.hrv(from, to)), load(PATHS.sleep(from, to)), load(PATHS.daily(from, to)), load(PATHS.activities(from, to))]);
  const days = {}, acts = {};
  for (const map of [N.normHrv(hrv), N.normSleep(sleep), N.normDaily(daily, tz)]) for (const [d, v] of Object.entries(map).filter(inside)) days[d] = { ...days[d], ...v };
  for (const [d, { hrv: h, rhr, sleep: s, noMeasureMin }] of Object.entries(days)) {
    if (!h && !rhr && !s) delete days[d];
    else days[d] = { date: d, ...(h ? { hrv: h } : {}), ...(rhr ? { rhr } : {}), ...(s ? { sleep: s } : {}), ...(noMeasureMin ? { noMeasureMin } : {}) };
  }
  for (let page = first, start = 100; page !== undefined; start += 100) {
    for (const [d, l] of Object.entries(N.normActivities(page)).filter(inside)) acts[d] = [...(acts[d] || []), ...l];
    if (N.listOf(page, x => x.activityId).length < 100 || start >= 300) break;
    page = await load(PATHS.activities(from, to, start));
  }
  return { days, acts, errors, success };
}

// Für die Testseite: Rohdaten je Abruf.
export async function fetchRaw(get, { from, to, tz }) {
  const list = [
    ['HRV', PATHS.hrv(from, to), N.normHrv], ['HRV (heute)', PATHS.hrvDay(to), N.normHrv],
    ['Schlaf', PATHS.sleep(from, to), N.normSleep], ['Schlaf (heute)', PATHS.sleepDay(to), N.normSleep],
    ['Tageswerte', PATHS.daily(from, to), j => N.normDaily(j, tz)], ['Body Battery', PATHS.battery(from, to), N.normBattery],
    ['Stress', PATHS.stress(from, to), N.normStress], ['Schritte', PATHS.steps(from, to), N.normSteps],
    ['Gewicht', PATHS.weight(from, to), N.normWeight],
    ['Aktivitäten', PATHS.activities(from, to), null], ['Pulszonen', PATHS.zones(), null],
  ];
  const days = {}, calls = [];
  let activities = {}, hr = null;
  for (const [name, path, read] of list) {
    try {
      const data = await get(path);
      calls.push({ name, path, ok: true, data });
      if (read) for (const [d, v] of Object.entries(read(data))) { if (d >= from && d <= to) days[d] = N.mergeDay(v, days[d] || {}); }
      if (name === 'Aktivitäten') activities = N.normActivities(data);
      if (name === 'Pulszonen') hr = N.normZones(data);
    } catch (e) {
      calls.push({ name, path, ok: false, status: e.status ?? 0, error: e.message });
    }
  }
  return { from, to, read: { days, activities, hr }, calls };
}
