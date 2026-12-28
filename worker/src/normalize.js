// Liest Garmin-Antworten tolerant: Feldnamen sind nicht dokumentiert und unterscheiden sich je Uhr.
import { localMsToUtc } from './model.js';

const at = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const empty = v => v === null || v === undefined || v === '';
export function pick(obj, paths) {
  for (const p of paths) { const v = at(obj, p); if (!empty(v)) return v; }
  return null;
}
const num = (obj, paths) => {
  for (const p of paths) {
    const v = at(obj, p);
    if (empty(v) || typeof v === 'object' || typeof v === 'boolean') continue;
    if (Number.isFinite(Number(v))) return Number(v);
  }
  return null;
};
const pos = v => (v > 0 ? v : null);

const DATE = ['calendarDate', 'date', 'summaryDate', 'dailySleepDTO.calendarDate', 'hrvSummary.calendarDate'];
export function dateOf(obj) {
  for (const p of DATE) {
    const v = at(obj, p);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  }
  return null;
}

// Liste direkt, sonst das erste Array-Feld, dessen Einträge passen (bis zwei Ebenen tief), sonst das Objekt selbst.
export function listOf(json, fits = dateOf) {
  const search = (o, depth) => {
    if (Array.isArray(o)) return o.some(e => e && typeof e === 'object' && fits(e)) ? o : null;
    if (!o || typeof o !== 'object' || depth > 2) return null;
    for (const v of Object.values(o)) if (Array.isArray(v)) { const hit = search(v, depth); if (hit) return hit; }
    for (const v of Object.values(o)) if (v && !Array.isArray(v)) { const hit = search(v, depth + 1); if (hit) return hit; }
    return null;
  };
  if (json && !Array.isArray(json) && typeof json === 'object' && fits(json)) return [json];
  return (search(json, 0) || []).filter(e => e && typeof e === 'object');
}

function clean(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => !empty(v)));
}
function perDay(json, read) {
  const out = {};
  for (const entry of listOf(json)) {
    const date = dateOf(entry);
    if (!date) continue;
    const fields = clean(read(entry));
    if (Object.keys(fields).length) out[date] = { ...out[date], ...fields };
  }
  return out;
}
const both = (prefix, names) => [...names, ...names.map(n => `${prefix}.${n}`)];

export const normHrv = json => perDay(json, e => ({
  hrv: pos(num(e, both('hrvSummary', ['lastNightAvg', 'lastNightAverage', 'avgOvernightHrv']))),
}));

function timeMs(v) {
  if (empty(v)) return null;
  if (Number.isFinite(Number(v))) return pos(Number(v));
  const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(v) ? v : String(v).replace(' ', 'T') + 'Z');
  return Number.isFinite(ms) ? ms : null;
}

export const normSleep = json => perDay(json, e => {
  const s = names => num(e, both('dailySleepDTO', names));
  const total = pos(s(['sleepTimeSeconds', 'sleepTimeInSeconds', 'totalSleepSeconds']));
  if (!total) return {};
  const t = name => timeMs(pick(e, both('dailySleepDTO', [name])));
  let start = t('sleepStartTimestampLocal'), end = t('sleepEndTimestampLocal'), local = true;
  if (!start || !end) { start = t('sleepStartTimestampGMT'); end = t('sleepEndTimestampGMT'); local = false; }
  return {
    sleep: clean({
      total, deep: s(['deepSleepSeconds']), light: s(['lightSleepSeconds']), rem: s(['remSleepSeconds']), awake: s(['awakeSleepSeconds']),
      score: pos(s(['sleepScores.overall.value', 'sleepScore.value', 'sleepScore', 'overallSleepScore'])),
      ...(start && end ? { start, end, local } : {}),
    }),
  };
});

const notNegative = v => (v >= 0 && v !== null ? v : null);
export const normDaily = (json, tz) => perDay(json, e => {
  const synced = timeMs(pick(e, ['wellnessChronology.endTimestampLocal']));
  const idle = num(e, ['stress.uncategorizedDurationInMillis']);
  return {
    rhr: pos(num(e, ['heartRate.restingValue', 'heartRate.restingHeartRate', 'restingHeartRate'])),
    steps: notNegative(num(e, ['movement.steps.value', 'totalSteps'])),
    stress: notNegative(num(e, ['stress.avgLevel', 'averageStressLevel'])),
    bbHigh: pos(num(e, ['bodyBattery.maxValue', 'bodyBatteryHighestValue'])),
    bbLow: pos(num(e, ['bodyBattery.minValue', 'bodyBatteryLowestValue'])),
    bbNow: pos(num(e, ['bodyBattery.latestValue', 'bodyBatteryMostRecentValue'])),
    syncedUntil: synced ? localMsToUtc(synced, tz) : null,
    noMeasureMin: idle === null ? null : Math.round(idle / 60000),
  };
});
export const normSteps = json => perDay(json, e => ({ steps: notNegative(num(e, ['totalSteps', 'values.totalSteps', 'steps.value', 'steps', 'value'])) }));
export const normStress = json => perDay(json, e => ({
  stress: notNegative(num(e, ['avgLevel', 'averageStressLevel', 'overallStressLevel', 'values.overallStressLevel', 'values.averageStressLevel', 'value'])),
}));

export const normBattery = json => perDay(json, e => {
  const raw = Array.isArray(e.bodyBatteryValuesArray) ? e.bodyBatteryValuesArray : [];
  const points = raw.filter(Array.isArray)
    .map(p => [Number(p[0]), p.slice(1).find(v => typeof v === 'number' && v >= 0 && v <= 100)])
    .filter(([t, v]) => t > 0 && v !== undefined);
  if (!points.length) return {};
  const n = Math.min(48, points.length);
  const curve = Array.from({ length: n }, (_, i) => points[n === 1 ? 0 : Math.round(i * (points.length - 1) / (n - 1))]);
  return { bbCurve: curve };
});

export function normActivities(json) {
  const out = {};
  for (const e of listOf(json, x => !empty(x.activityId))) {
    const start = String(pick(e, ['startTimeLocal']) || '');
    const m = start.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    if (!m || empty(e.activityId)) continue;
    const zones = [1, 2, 3, 4, 5].map(i => pos(num(e, [`hrTimeInZone_${i}`])) || 0);
    (out[m[1]] ||= []).push({
      id: String(e.activityId), date: m[1], time: m[2], name: String(pick(e, ['activityName']) || '').slice(0, 80),
      type: String(pick(e, ['activityType.typeKey', 'activityType']) || 'other').slice(0, 40),
      dur: Math.round(pos(num(e, ['duration'])) || 0), avgHr: pos(num(e, ['averageHR'])), maxHr: pos(num(e, ['maxHR'])), zones,
      dist: Math.round(pos(num(e, ['distance'])) || 0), watts: Math.round(pos(num(e, ['avgPower', 'averagePower'])) || 0) || null,
      up: Math.round(pos(num(e, ['elevationGain'])) || 0) || null,
    });
  }
  return out;
}

export function normZones(json) {
  const list = listOf(json, e => 'maxHeartRateUsed' in e || 'sport' in e);
  const e = list.find(x => x.sport === 'DEFAULT');
  if (!e) return null;
  const hr = clean({ max: pos(num(e, ['maxHeartRateUsed'])), rest: pos(num(e, ['restingHeartRateUsed'])) });
  // Beginn jeder Pulszone, falls Garmin ihn mitschickt. Nur vollständig und aufsteigend ist er brauchbar.
  const floors = [1, 2, 3, 4, 5].map(i => pos(num(e, [`zone${i}Floor`])));
  if (floors.every((f, i) => f && (!i || f > floors[i - 1]))) hr.floors = floors;
  return Object.keys(hr).length ? hr : null;
}

export const normWeight = json => perDay(json, e => {
  const g = pos(num(e, ['weight', 'latestWeight.weight', 'allWeightMetrics.0.weight']));
  const kg = g === null ? null : Math.round(g / 100) / 10; // Gramm
  return { gKg: kg >= 25 && kg <= 300 ? kg : null };
});

// Neue Werte gewinnen, leere überschreiben nie etwas Vorhandenes.
export function mergeDay(old, add) {
  const out = { ...old, ...clean(add) };
  if (old?.sleep && add.sleep) out.sleep = { ...old.sleep, ...clean(add.sleep) };
  return out;
}

// Ausrüstung einer Einheit, nur die Namen. Feldnamen nach anderen Garmin-Programmen, nicht von Garmin dokumentiert.
export function normGear(json) {
  const word = v => (typeof v === 'string' ? v.trim() : ''), list = Array.isArray(json) ? json : [];
  return [...new Set(list.map(g => (word(g?.displayName) || word(g?.customMakeModel) || [g?.gearMakeName, g?.gearModelName].map(word).filter(Boolean).join(' ')).slice(0, 80)).filter(Boolean))].slice(0, 8);
}
