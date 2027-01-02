// KI-Plan bis zum Rennen (seit 1.35): Sportart und Distanz eines Wettkampfs, Wochen und Tage des Plans. Reine Funktionen.
// Den Ablauf (eine Woche je Wecker, Entwurf, Übernehmen) steuert index.js.
import { addDays, diffDays, mondayOf, RACE_TYPES, raceSport } from './model.js';
import { AI_SPORTS } from './ai.js';
import { BadRequest, isObj, numIn } from './input.js';

// Schwerpunkte in Prozent, wenn beim Rennen nichts eingetragen ist (Annahme). Für Triathlon gelten die aus dem Ziel.
export const MIX = { run: { swim: 0, ride: 15, run: 70, strength: 15 }, road: { swim: 0, ride: 85, run: 0, strength: 15 }, gravel: { swim: 0, ride: 85, run: 0, strength: 15 } };
export const mixOf = (race, goal) => { const own = MIX[raceSport(race?.type)]; return own ? race.focus || own : goal.focus; };
export function cleanMix(v) {
  const mix = Object.fromEntries(AI_SPORTS.map(s => [s, Math.round(numIn(isObj(v) ? v[s] : null, 0, 100) ?? 0)]));
  if (Object.values(mix).reduce((a, x) => a + x, 0) !== 100) throw new BadRequest('Die Schwerpunkte müssen zusammen 100 % ergeben.');
  return mix;
}
// Was die KI planen darf. Eine Sportart mit 0 % kommt nicht vor, Koppeltraining nur beim Triathlon.
export function unitSports(race, mix) {
  const list = AI_SPORTS.filter(s => mix[s] > 0);
  return raceSport(race?.type) === 'tri' && mix.ride && mix.run ? [...list, 'multi'] : list;
}
// Für die KI: Sportart, Distanz und Datum. Nie der Name oder die Zielzeiten des Wettkampfs.
export function raceInput(race) {
  const sport = raceSport(race.type);
  return sport === 'tri' ? { art: race.type, datum: race.date } : { sportart: { run: 'Laufen', road: 'Rennrad', gravel: 'Gravel' }[sport], art: RACE_TYPES[race.type].label, ...(race.km ? { strecke_km: race.km } : {}), datum: race.date };
}
export function planWeeks(from, raceDate) {
  const n = diffDays(mondayOf(raceDate), from) / 7 + 1;
  return Array.from({ length: Math.max(0, n) }, (_, i) => ({ monday: addDays(from, 7 * i), done: false }));
}
// Tage einer Woche, die der Plan füllt: ab heute, vor dem Rennen und nie an einem Wettkampftag.
export const planDates = (monday, { today, race, races }) => Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(d => d >= today && d < race.date && !races.some(r => r.date === d));

// ---------- Blöcke (seit 1.53) ----------
// Geplant wird in Blöcken von vier Wochen. Bleibt danach nur noch eine Woche bis zum Rennen, gehört sie dazu.
export const blockEnd = (total, from) => (total - from <= 5 ? total : from + 4);
// Eine Woche vor dem Ende kommt der nächste Block, drei Tage davor die Frage, ob etwas anders ist.
export const blockDates = monday => ({ due: addDays(monday, -7), ask: addDays(monday, -10) });
// Nach einer Pause: Anteil der geplanten Stunden in den ersten Wochen (Annahmen). Ohne Angabe des Nutzers wird nie gesenkt.
const BACK = { short: [0.7], mid: [0.5, 0.75], long: [0.4, 0.6, 0.8] };
export function cleanChange(b, today, old = null) {
  const c = {}, day = v => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v + 'T12:00:00Z')) || new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) !== v) throw new BadRequest('Bitte gib für die freien Tage Anfang und Ende an.'); return v; };
  if (b.pause) { if (!(typeof b.pause === 'string' && Object.hasOwn(BACK, b.pause))) throw new BadRequest('Bitte wähle, wie lange die Pause war.'); Object.assign(c, { pause: b.pause, since: today }); }
  else if (old?.pause) Object.assign(c, { pause: old.pause, since: old.since });
  if (b.from || b.to) {
    const from = day(b.from), to = day(b.to);
    if (to < from || to < today || diffDays(to, from) > 60) throw new BadRequest('Die freien Tage müssen ab heute liegen, höchstens 60 Tage lang, das Ende nach dem Anfang.');
    c.off = { from, to };
  }
  if (b.max !== undefined && b.max !== null) { const n = numIn(b.max, 0.5, 40); if (n === null) throw new BadRequest('Bitte zwischen 0,5 und 40 Stunden angeben.'); c.max = n; }
  return c;
}
// Was die Angaben für eine Woche bedeuten. back: Wiedereinstieg, für die KI ohne Grund.
export function withChange(c, { monday, hours, dates }) {
  const i = c?.pause ? diffDays(monday, mondayOf(c.since)) / 7 : -1, share = (i >= 0 && BACK[c.pause][i]) || 1, free = c?.off ? dates.filter(d => d < c.off.from || d > c.off.to) : dates;
  const h = Math.min(c?.max ?? Infinity, hours * share * (dates.length ? free.length / dates.length : 1));
  return { hours: Math.max(0.5, h), dates: free, back: share < 1, changed: share < 1 || free.length < dates.length || h < hours };
}
// Nach einem Block bleibt nur, was noch kommt: freie Tage nach seinem Ende.
export const laterChange = (c, end) => (c?.off?.to > end ? { off: c.off } : null);
// Was die KI in den letzten Wochen des Plans selbst geplant hat, damit die nächste darauf aufbaut.
export const recap = weeks => weeks.slice(-3).map(w => ({ phase: w.phase, einheiten: w.units.map(u => ({ sportart: u.sport, titel: u.name, minuten: Math.round(u.dur / 60) })) }));
