// Fortschritt: Training und Erholung für Woche, Monat, drei Monate, Jahr oder einen eigenen Zeitraum, verglichen mit dem Zeitraum davor.
// Nur reine Funktionen aus vorhandenen Daten. Nichts davon wird gespeichert, nichts geht an die KI.
import { covers } from './imported.js';
import { addDays, diffDays, hasNight, isPartialNight, isShort, mondayOf, SPORTS, sportOf, strengthPairs, trimp } from './model.js';

export const RANGES = ['w', 'm', 'q', 'y', 'c'];
export const STRENGTH_DAYS = 400; // danach werden Krafteinheiten gelöscht
export const MAX_DAYS = 731;
const NIGHTS = { day: 1, week: 4, month: 10 }; // Annahme: erst ab so vielen Nächten sagt ein Schnitt etwas aus
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const min = (a, b) => (a < b ? a : b), max = (a, b) => (a > b ? a : b);
const monthOf = d => d.slice(0, 7), shift = (m, n) => { const [y, k] = m.split('-').map(Number), i = y * 12 + k - 1 + n; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`; };
const firstDay = m => m + '-01', lastDay = m => addDays(firstDay(shift(m, 1)), -1);
const lastYear = d => (d.endsWith('-02-29') ? `${d.slice(0, 4) - 1}-02-28` : `${d.slice(0, 4) - 1}${d.slice(4)}`);

function around(range, day) {
  const m = monthOf(day), y = day.slice(0, 4);
  if (range === 'w') return { from: mondayOf(day), to: addDays(mondayOf(day), 6) };
  if (range === 'm') return { from: firstDay(m), to: lastDay(m) };
  if (range === 'y') return { from: `${y}-01-01`, to: `${y}-12-31` };
  return { from: firstDay(shift(m, -2)), to: lastDay(m) };
}
// Zeitraum und der davor. Läuft er noch, reicht der davor nur bis zum selben Tag, sonst wäre der Vergleich ungerecht.
export function spans({ range, day, from, to, today }) {
  if (range === 'c') { const n = diffDays(to, from); return { from, to, before: { from: addDays(from, -n - 1), to: addDays(from, -1) }, prev: null, next: null }; }
  const now = around(range, day), old = around(range, addDays(now.from, -1)), running = now.to > today;
  const upTo = !running ? old.to : range === 'y' ? lastYear(today) : min(old.to, addDays(old.from, diffDays(today, now.from)));
  const next = running || now.to === today ? null : min(today, range === 'q' ? lastDay(shift(monthOf(now.to), 3)) : addDays(now.to, 1));
  return { ...now, before: { from: old.from, to: upTo }, prev: addDays(now.from, -1), next };
}
function parts(range, from, to) {
  const n = diffDays(to, from) + 1, unit = range === 'w' || range === 'm' ? 'day' : range === 'q' ? 'week' : range === 'y' ? 'month' : n <= 31 ? 'day' : n <= 190 ? 'week' : 'month', list = [];
  for (let a = from; a <= to;) { const b = min(to, unit === 'day' ? a : unit === 'week' ? addDays(mondayOf(a), 6) : lastDay(monthOf(a))); list.push({ from: a, to: b }); a = addDays(b, 1); }
  return { unit, list };
}

// Alle Einheiten eines Zeitraums. Kraft von Uhr und App zählt einmal, kurze Quick Sessions zählen als Zeit, aber nicht als Einheit.
function unitsOf({ acts, sessions, hr, from, to, tz }) {
  const inside = d => d >= from && d <= to, byDay = {}, out = [], known = s => (SPORTS.includes(s) ? s : 'other');
  for (const s of sessions) if (inside(s.date)) (byDay[s.date] ||= []).push(s);
  for (const date of [...new Set([...Object.keys(acts).filter(inside), ...Object.keys(byDay)])].sort()) {
    const list = acts[date] || [], mine = byDay[date] || [], { of, done } = strengthPairs(list, mine, tz);
    for (const a of list) { const twin = of.get(a.id); out.push({ id: 'g' + a.id, date, time: a.time || '', sport: known(sportOf(a.type)), name: twin?.name || a.name || '', dur: a.dur || 0, dist: a.dist || 0, load: trimp(a, hr), short: isShort(twin) }); }
    for (const s of mine) if (!done.has(s.id)) { const dur = Math.round((s.end - s.start) / 1000); out.push({ id: 's' + s.id, date, time: '', sport: 'strength', name: s.name || 'Kraft', dur, dist: 0, load: trimp({ dur }), short: isShort(s) }); }
  }
  return out;
}
function sums(units) {
  const sports = {}, total = { n: 0, dur: 0, dist: 0, load: 0 };
  for (const u of units) for (const s of [sports[u.sport] ||= { n: 0, dur: 0, dist: 0, load: 0 }, total]) { s.n += u.short ? 0 : 1; s.dur += u.dur; s.dist += u.dist; s.load += u.load; }
  for (const s of [...Object.values(sports), total]) s.load = Math.round(s.load);
  return { sports, total };
}
// Nächte eines Zeitraums. Was die Uhr nur zum Teil gemessen hat, zählt nicht.
function nightsOf(days, from, to) {
  const all = []; for (let d = from; d <= to; d = addDays(d, 1)) if (hasNight(days[d]) || days[d]?.imp) all.push([d, days[d]]);
  const slept = all.map(([, d]) => d.sleep?.total).filter(v => v > 0), usualSleep = slept.length ? mean(slept) : 0;
  return all.filter(([, d]) => !isPartialNight(d, { usualSleep }));
}
function rest(nights, kg, from, to, least) {
  const list = nights.filter(([d]) => d >= from && d <= to).map(([, d]) => d), avg = (get, round) => { const v = list.map(get).filter(x => isNum(x) && x > 0); return v.length >= least ? round(mean(v)) : null; }, weighed = Object.entries(kg).filter(([d]) => d >= from && d <= to).map(([, v]) => v);
  return { sleep: avg(d => d.sleep?.total, v => Math.round(v / 60) * 60), hrv: avg(d => d.hrv, Math.round), rhr: avg(d => d.rhr, Math.round), kg: weighed.length ? Math.round(mean(weighed) * 10) / 10 : null };
}

// first: erster Tag von Garmin, null = noch keiner. imp: Zeitraum der übernommenen Daten { from, to, acts: { from, to } der Einheiten } oder null. kg: Gewicht je Tag.
export function progress({ days = {}, acts = {}, sessions = [], hr = {}, first: garmin = null, imp = null, kg = {}, today, tz, range, span }) {
  const { from, to, before: old } = span, end = min(to, today), first = [garmin, imp?.from].filter(Boolean).sort()[0] || null, has = covers(garmin, imp), trained = covers(garmin, imp?.acts), start = [first, ...sessions.map(s => s.date)].filter(Boolean).sort()[0] || null;
  const units = unitsOf({ acts, sessions, hr: hr || {}, from, to: end, tz }), nights = nightsOf(days, from, end), { unit, list } = parts(range, from, to), least = NIGHTS[unit === 'day' ? 'week' : 'month'];
  const kept = addDays(today, -STRENGTH_DAYS), few = range === 'w' ? 4 : least; // so viele Nächte braucht der Schnitt des ganzen Zeitraums
  // Kraft ist vollständig, solange noch keine Einheit gelöscht ist oder der Import den Zeitraum abdeckt.
  const lifts = (a, b) => a >= kept || !!(imp?.acts && imp.acts.from <= a && imp.acts.to >= b);
  let before = null;
  if (has(old.from, old.to)) {
    const b = sums(unitsOf({ acts, sessions, hr: hr || {}, from: old.from, to: old.to, tz }));
    // Von früher fehlen gelöschte Krafteinheiten. Ein Vergleich mit Kraft wäre falsch.
    if (!lifts(old.from, old.to)) { delete b.sports.strength; b.total = null; }
    before = { ...old, ...b, train: trained(old.from, old.to), strength: lifts(old.from, old.to), rest: rest(nightsOf(days, old.from, old.to), kg, old.from, old.to, few) };
  }
  return {
    today, range, from, to: end, running: to > today, unit, first, since: first && first > from && first <= end ? first : null, strength: lifts(from, end),
    prev: start && start < from ? span.prev : null, next: span.next,
    ...sums(units), rest: rest(nights, kg, from, end, few), before,
    parts: list.map(p => ({ ...p, sports: sums(units.filter(u => u.date >= p.from && u.date <= p.to)).sports, rest: rest(nights, kg, p.from, p.to, NIGHTS[unit]) })),
    units: units.map(({ load, short, ...u }) => ({ ...u, load: Math.round(load) })).sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time)),
    empty: !start,
  };
}
