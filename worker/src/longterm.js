// Langzeit: die letzten 13 Monate und das Jahr bis heute im Vergleich zum Vorjahr.
// Nur reine Funktionen aus vorhandenen Daten. Nichts davon wird gespeichert, nichts geht an die KI.
import { addDays, hasNight, isPartialNight, isShort, SPORTS, sportOf, strengthPairs } from './model.js';

export const MONTHS = 13; // bleibt unter den 400 Tagen, nach denen Krafteinheiten gelöscht werden
const NIGHTS = 10; // Annahme: erst ab so vielen Nächten sagt ein Monatsschnitt etwas aus
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const monthOf = d => d.slice(0, 7), shift = (m, n) => { const [y, k] = m.split('-').map(Number), i = y * 12 + k - 1 + n; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`; };
const lastDay = m => addDays(shift(m, 1) + '-01', -1);
const lastYear = d => (d.endsWith('-02-29') ? `${d.slice(0, 4) - 1}-02-28` : `${d.slice(0, 4) - 1}${d.slice(4)}`);

// So weit zurück braucht die Auswertung Daten.
export const longSpan = today => ({ months: shift(monthOf(today), 1 - MONTHS) + '-01', year: `${today.slice(0, 4) - 1}-01-01` });

const empty = () => Object.fromEntries(SPORTS.map(s => [s, { n: 0, dur: 0, dist: 0 }]));
function add(sums, sport, dur, dist = 0) { const s = sums[sport] || sums.other; s.n++; s.dur += dur || 0; s.dist += dist || 0; }
const total = sums => SPORTS.reduce((t, k) => ({ n: t.n + sums[k].n, dur: t.dur + sums[k].dur }), { n: 0, dur: 0 });

// Trainiert in einem Zeitraum. Kraft von Uhr und App zählt einmal, kurze Quick Sessions zählen als Zeit, aber nicht als Krafteinheit.
function trained({ acts, sessions, from, to, tz }) {
  const sums = empty(), inside = d => d >= from && d <= to; let strength = 0;
  const byDay = {}; for (const s of sessions) if (inside(s.date)) (byDay[s.date] ||= []).push(s);
  for (const date of new Set([...Object.keys(acts).filter(inside), ...Object.keys(byDay)])) {
    const list = acts[date] || [], mine = byDay[date] || [], { of, done } = strengthPairs(list, mine, tz);
    for (const a of list) { const sport = sportOf(a.type); add(sums, sport, a.dur, a.dist); if (sport === 'strength' && !isShort(of.get(a.id))) strength++; }
    for (const s of mine) if (!done.has(s.id)) { add(sums, 'strength', Math.round((s.end - s.start) / 1000)); if (!isShort(s)) strength++; }
  }
  return { sports: sums, total: total(sums), strength };
}
// Schnitt der Nächte. Nächte, die die Uhr nur zum Teil gemessen hat, zählen nicht.
function rest(days, from, to) {
  const all = []; for (let d = from; d <= to; d = addDays(d, 1)) if (hasNight(days[d])) all.push(days[d]);
  const slept = all.map(d => d.sleep?.total).filter(v => v > 0), usual = slept.length ? mean(slept) : 0, nights = all.filter(d => !isPartialNight(d, { usualSleep: usual }));
  const avg = (get, round) => { const v = nights.map(get).filter(x => isNum(x) && x > 0); return v.length >= NIGHTS ? round(mean(v)) : null; };
  return { sleep: avg(d => d.sleep?.total, v => Math.round(v / 60) * 60), hrv: avg(d => d.hrv, Math.round), rhr: avg(d => d.rhr, Math.round) };
}

// first: erster Tag mit Daten von Garmin, null = noch keine. acts reicht bis zum 1. Januar des Vorjahres.
export function longterm({ days = {}, acts = {}, sessions = [], first = null, today, tz }) {
  const start = [first, ...sessions.map(s => s.date)].filter(Boolean).sort()[0], months = [];
  for (let i = MONTHS - 1; start && i >= 0; i--) {
    const month = shift(monthOf(today), -i), from = month + '-01', end = lastDay(month); if (end < start) continue;
    const to = end < today ? end : today, garmin = first && first <= to ? (first > from ? first : from) : null;
    // whole: Der Monat ist vorbei und ganz von Garmin erfasst. Nur solche Monate lassen sich vergleichen.
    months.push({ month, running: end > today, since: garmin && garmin > from ? garmin : null, garmin: !!garmin, whole: end <= today && garmin === from, ...trained({ acts, sessions, from, to, tz }), ...rest(days, from, to) });
  }
  const from = today.slice(0, 4) + '-01-01', back = lastYear(from), sum = (a, b) => trained({ acts, sessions: [], from: a, to: b, tz }).sports;
  // Kraft fehlt im Jahresvergleich: Krafteinheiten werden nach 400 Tagen gelöscht, im Vorjahr wären es zu wenige.
  const year = first ? { year: +today.slice(0, 4), since: first > from ? first : null, now: sum(from, today), before: first <= back ? sum(back, lastYear(today)) : null } : null;
  return { today, first, months, year };
}
