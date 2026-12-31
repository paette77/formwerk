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
// Was die KI in den letzten Wochen des Plans selbst geplant hat, damit die nächste darauf aufbaut.
export const recap = weeks => weeks.slice(-3).map(w => ({ phase: w.phase, einheiten: w.units.map(u => ({ sportart: u.sport, titel: u.name, minuten: Math.round(u.dur / 60) })) }));
