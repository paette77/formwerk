// Athletenprofil: Eingaben prüfen, Trainingszonen und Zieltempo berechnen. Reine Funktionen.
import { BadRequest, isObj, list, optional, text } from './input.js';

const HOUR = 3600;
const whole = (v, lo, hi, label) => { const n = optional(v, lo, hi, label); return n === null ? null : Math.round(n); };

// ---------- Zeiten im Wettkampf ----------
// Meter je Teilstrecke. „other“ hat keine feste Distanz, dort gibt es nur Zeiten.
const DISTANCES = { sprint: [750, 20000, 5000], olympic: [1500, 40000, 10000], middle: [1900, 90000, 21097.5], long: [3800, 180000, 42195] };
const LEGS = { total: ['Gesamtzeit', 17], swim: ['Schwimmen', 3], ride: ['Rad', 10], run: ['Laufen', 8], change: ['Wechsel', 1] };
const PARTS = ['swim', 'ride', 'run', 'change'];
export function cleanTimes(b) {
  const t = Object.fromEntries(Object.entries(LEGS).map(([k, [label, max]]) => [k, whole(isObj(b) ? b[k] : null, 1, max * HOUR, label)]));
  if (t.total && PARTS.reduce((s, k) => s + (t[k] || 0), 0) > t.total) throw new BadRequest('Die Teilzeiten sind zusammen länger als die Gesamtzeit.');
  return Object.values(t).some(v => v !== null) ? t : null;
}
// Tempo je Teilstrecke. Fehlt nur eine Sportart, ergibt sie sich aus der Gesamtzeit.
export function paces(type, times) {
  if (!times) return null;
  const known = { ...times }, missing = PARTS.filter(k => !known[k]);
  let rest = known.total ? known.total - PARTS.reduce((s, k) => s + (known[k] || 0), 0) : null, derived = null;
  if (rest > 0 && missing.length === 1 && missing[0] !== 'change') { derived = missing.pop(); known[derived] = rest; rest = 0; }
  const [swim, ride, run] = DISTANCES[type] || [];
  return {
    derived, rest, missing,
    swim: known.swim ? { sec: known.swim, per100: swim ? Math.round(known.swim / swim * 100) : null } : null,
    ride: known.ride ? { sec: known.ride, kmh: ride ? Math.round(ride / known.ride * 36) / 10 : null } : null,
    run: known.run ? { sec: known.run, perKm: run ? Math.round(known.run / run * 1000) : null } : null,
    change: known.change ? { sec: known.change } : null,
  };
}

// ---------- Eingaben ----------
export const STRENGTH = ['', 'neu', 'etwas', 'viel'];
const PERF = { ftp: [50, 600, 'FTP'], runPace: [150, 720, 'Laufschwelle'], css: [50, 300, 'CSS'], lthrRun: [90, 220, 'Schwellenpuls Laufen'], lthrRide: [90, 220, 'Schwellenpuls Rad'], hrMax: [120, 230, 'Maximalpuls'] };
const cleaners = {
  time(b) {
    const normal = optional(b.normal, 1, 40, 'Normale Woche'), max = optional(b.max, 1, 40, 'Obergrenze');
    if (normal && max && normal > max) throw new BadRequest('Die normale Woche liegt über deiner Obergrenze.');
    return {
      normal, max,
      days: Array.from({ length: 7 }, (_, i) => {
        const d = isObj(b.days?.[i]) ? b.days[i] : {}, rest = d.rest === true;
        return { min: rest ? null : whole(d.min, 0, 960, 'Zeit am Tag'), rest, swim: !rest && d.swim === true, double: !rest && d.double === true };
      }),
    };
  },
  experience: (b, today) => ({ since: whole(b.since, 1970, +today.slice(0, 4), 'Triathlon seit'), good: text(b.good, 300), improve: text(b.improve, 300), likes: text(b.likes, 300) }),
  results: (b, today) => list(b, 30).filter(isObj).map(r => {
    const name = text(r.name, 80);
    if (!name) throw new BadRequest('Bitte einen Namen angeben.');
    return { name, year: whole(r.year, 1970, +today.slice(0, 4), 'Jahr'), type: Object.hasOwn(DISTANCES, r.type) ? r.type : 'other', times: cleanTimes(r.times) };
  }).sort((a, b2) => (b2.year || 0) - (a.year || 0)),
  perf: (b, today) => ({ ...Object.fromEntries(Object.entries(PERF).map(([k, [lo, hi, label]]) => [k, whole(b[k], lo, hi, label)])), date: today }),
  body: (b, today) => ({ born: whole(b.born, 1920, +today.slice(0, 4) - 10, 'Geburtsjahr'), height: whole(b.height, 120, 230, 'Größe'), strength: STRENGTH.includes(b.strength) ? b.strength : '', gear: text(b.gear, 300) }),
};
// Nur die mitgeschickten Abschnitte ändern sich.
export function mergeProfile(old, b, today) {
  const out = { ...old };
  let n = 0;
  for (const [key, clean] of Object.entries(cleaners)) {
    if (!(key in b)) continue;
    if (key === 'results' ? !Array.isArray(b[key]) : !isObj(b[key])) throw new BadRequest('Die Daten sind nicht lesbar.');
    out[key] = clean(b[key], today); n++;
  }
  if (!n) throw new BadRequest('Es gibt nichts zu speichern.');
  return out;
}

// ---------- Trainingszonen ----------
// Übliche Richtwerte in Prozent der Schwelle: Leistung nach Coggan, Puls und Laufpace nach Friel. Schwimmen: Abstand zur CSS in Sekunden (Annahme).
// Jede Zone hat from/to in der Einheit des Werts; null heißt nach dieser Seite offen.
const NAMES = ['Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Sehr hart'];
const rising = (limits, value) => { // Grenzen = Beginn von Zone 2 bis 5
  const start = limits.map(p => Math.round(value * p / 100));
  return NAMES.map((name, i) => ({ name, from: i ? start[i - 1] : null, to: i < start.length ? start[i] - 1 : null }));
};
const falling = start => NAMES.map((name, i) => ({ name, from: i ? start[i - 1] : null, to: i < start.length ? start[i] + 1 : null })); // Pace: kleiner ist schneller
export function zones(perf) {
  if (!perf) return [];
  const out = [], add = (key, label, unit, rows) => out.push({ key, label, unit, rows });
  if (perf.ftp) add('ftp', 'Rad nach Leistung', 'W', rising([56, 76, 91, 106], perf.ftp));
  if (perf.lthrRide) add('lthrRide', 'Rad nach Puls', 'bpm', rising([81, 90, 94, 100], perf.lthrRide));
  if (perf.runPace) add('runPace', 'Laufen nach Pace', 'min/km', falling([129, 114, 106, 99].map(p => Math.round(perf.runPace * p / 100))));
  if (perf.lthrRun) add('lthrRun', 'Laufen nach Puls', 'bpm', rising([85, 90, 95, 100], perf.lthrRun));
  if (perf.css) add('css', 'Schwimmen nach Pace', 'min/100 m', falling([12, 6, 2, -3].map(s => perf.css + s)));
  if (perf.hrMax && !perf.lthrRide && !perf.lthrRun) add('hrMax', 'Puls nach Maximalpuls', 'bpm', rising([60, 70, 80, 90], perf.hrMax));
  Object.defineProperty(out, 'base', { value: perf }); // Schwellen für eigene Prozentwerte, geht nicht mit in die Antwort an die App
  return out;
}
