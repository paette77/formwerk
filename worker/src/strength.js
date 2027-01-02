// Krafttraining in der App: Einstellungen prüfen, letzte Werte je Übung. Die Übungen selbst wählt die App aus (app/kraft), damit das auch ohne Netz geht.
import { addDays } from './model.js';
import { TESTS } from '../../app/kraft/data.js';
import { BadRequest, isObj, list, numIn, text } from './input.js';

export const EQUIPMENT = ['band', 'kh', 'stange', 'gym'];
export const WEAK_SPOTS = ['achilles', 'knie', 'huefte', 'ruecken', 'schulter', 'nacken', 'rumpf', 'beinbeuger', 'leiste', 'beweglichkeit', 'balance'];
export const WEAKNESS = ['', 'schwimmen', 'rad', 'lauf'];
const ID = /^[a-z][a-z0-9_]{0,39}$/, SLOT = /^[a-z]{1,12}:[A-Z]:[a-z0-9]{1,4}$/, RECENT = 8, KEEP = 400;
const DEFAULT = { level: null, equipment: [], days: [], weak: [], weakness: '', own: [], swaps: {}, weights: {}, tests: {} };
const only = (v, allowed) => allowed.filter(x => list(v, 20).includes(x));

// Ändert nur, was mitkommt. „swaps“, „weights“ und „tests“ werden ergänzt, null entfernt einen Eintrag oder alle.
export function mergeSetup(old, b, now, today = new Date(now).toISOString().slice(0, 10)) {
  const out = { ...DEFAULT, ...old };
  if ('level' in b) { if (![1, 2, 3].includes(b.level)) throw new BadRequest('Bitte wähle deine Erfahrung.'); out.level = b.level; }
  if ('equipment' in b) out.equipment = only(b.equipment, EQUIPMENT);
  if ('days' in b) { const d = list(b.days, 7); out.days = d.length === 7 && d.every(x => ['gym', 'home', 'off'].includes(x)) ? d : []; } // Studio, zu Hause oder kein Krafttraining, ab Montag
  if ('weak' in b) out.weak = only(b.weak, WEAK_SPOTS);
  if ('weakness' in b) out.weakness = WEAKNESS.includes(b.weakness) ? b.weakness : '';
  if ('own' in b) out.own = list(b.own, 3).map(v => (Array.isArray(v) ? only(v, EQUIPMENT) : null)); // Ausrüstung je Einheit, null = wie oben
  if ('swaps' in b) out.swaps = patch(old?.swaps, b.swaps, SLOT, v => (typeof v === 'string' && ID.test(v) ? v : undefined));
  if ('weights' in b) out.weights = patch(old?.weights, b.weights, ID, v => { const kg = numIn(v?.kg, 0, 500); return kg === null ? undefined : { kg, at: numIn(v.at, 1, now) ?? now }; });
  if ('tests' in b) out.tests = cleanTests(old?.tests, b.tests, today);
  return out;
}
// Athletik-Tests: „plank:2026-03-09“ → Wert, je Test und Tag einer. Wie Krafteinheiten bleiben sie 400 Tage.
function cleanTests(old, b, today) {
  const day = k => k.split(':')[1], real = d => { const t = Date.parse(d + 'T12:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
  const ok = k => { const m = /^([a-z_]{1,20}):(\d{4}-\d{2}-\d{2})$/.exec(k); return !!m && TESTS.some(t => t.id === m[1]) && real(m[2]) && m[2] <= today; };
  const all = Object.entries(patch(old, b, { test: ok }, v => { const n = numIn(v, 0, 3600); return n === null ? undefined : Math.round(n); }));
  return Object.fromEntries(all.filter(([k]) => day(k) >= addDays(today, -KEEP)).sort((x, y) => (day(x[0]) < day(y[0]) ? -1 : 1)));
}
function patch(old, b, key, clean) {
  if (b === null) return {};
  const out = { ...old };
  for (const [k, v] of Object.entries(isObj(b) ? b : {}).slice(0, 200)) {
    if (!key.test(k)) continue;
    if (v === null) delete out[k]; else { const c = clean(v); if (c !== undefined) out[k] = c; }
  }
  return Object.fromEntries(Object.entries(out).slice(-200));
}

// Zusätzliche Angaben zu einer Einheit, die in der App selbst trainiert wurde. Fremde Trainings-Apps schicken sie nicht.
export function sessionExtras(s) {
  const rpe = numIn(s.rpe, 1, 10), note = text(s.note, 300), plan = isObj(s.plan) ? { phase: text(s.plan.phase, 12), key: text(s.plan.key, 2) } : null;
  return { ...(Number.isInteger(rpe) ? { rpe } : {}), ...(note ? { note } : {}), ...(plan ? { plan } : {}), ...(s.quick === true ? { quick: true } : {}), ...(/^[\w-]{1,64}$/.test(s.unit) ? { unit: s.unit } : {}) }; // unit: Kennung der geplanten Einheit
}

// Die eigene Angabe zur Anstrengung kann später geändert worden sein, dann gilt sie (`e:`).
const withRating = (s, ratings) => ({ ...s, rpe: ratings['s' + s.id] ? ratings['s' + s.id].rpe ?? null : s.rpe ?? null });
export const allLogs = (sessions, ratings) => [...sessions].sort((a, b) => b.end - a.end).map(s => withRating(s, ratings));

export function strengthView({ setup, sessions, ratings, today }) {
  const logs = allLogs(sessions, ratings), last = {}, week = addDays(today, -6);
  for (const s of logs) for (const e of s.exercises || []) {
    if (last[e.id] || !e.sets?.length || s.date < addDays(today, -KEEP)) continue;
    last[e.id] = { at: s.end, rpe: s.rpe, sets: e.sets.map(x => ({ reps: x.reps, kg: x.kg, sec: x.sec })) };
  }
  return { setup: setup ? { ...DEFAULT, ...setup } : null, last, logs: logs.filter((s, i) => i < RECENT || s.date >= week) };
}
