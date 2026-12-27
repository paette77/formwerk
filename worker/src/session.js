// Ausführliche Einheiten: Ablauf prüfen, Zonen in eigene Werte übersetzen, Entwurf mit dem Profil vergleichen. Reine Funktionen.
import { isObj, list, numIn, text } from './input.js';

export const PARTS = ['warmup', 'main', 'cooldown'];
export const STEP_SPORTS = ['swim', 'ride', 'run', 'strength'];
const int = (v, lo, hi, or) => Math.round(numIn(v, lo, hi) ?? or);

// Ein Schritt: repeat × (seconds oder meters) in einer Zone (0 = ohne Angabe), dazwischen rest Sekunden Pause.
export function cleanSteps(steps, sport) {
  return list(steps, 30).filter(isObj).map(s => ({
    part: PARTS.includes(s.part) ? s.part : 'main',
    sport: sport === 'multi' ? (STEP_SPORTS.includes(s.sport) ? s.sport : 'run') : sport,
    repeat: int(s.repeat, 1, 100, 1), seconds: int(s.seconds, 0, 43200, 0), meters: int(s.meters, 0, 300000, 0),
    zone: int(s.zone, 0, 5, 0), rest: int(s.rest, 0, 3600, 0), text: text(s.text, 200),
  })).filter(s => s.seconds || s.meters || s.text);
}
// Kraftübung: reserve = so viele Wiederholungen wären noch möglich (null = ohne Angabe).
export function cleanExercises(ex, sport) {
  if (sport !== 'strength') return [];
  return list(ex, 20).filter(isObj).map(e => {
    const reserve = numIn(e.reserve, 0, 10);
    return { name: text(e.name, 80), sets: int(e.sets, 1, 20, 1), reps: text(e.reps, 30), reserve: reserve === null ? null : Math.round(reserve), rest: int(e.rest, 0, 900, 0) };
  }).filter(e => e.name);
}
// Dauer und Distanz aus dem Ablauf, wenn er vollständig ist. Sonst null: Dann gilt die Angabe der Einheit.
export function stepTotals(steps) {
  if (!steps.length) return { dur: null, dist: null };
  const sum = f => steps.reduce((n, s) => n + f(s), 0);
  return {
    dur: steps.every(s => s.seconds) ? sum(s => s.repeat * s.seconds + (s.repeat - 1) * s.rest) : null,
    dist: steps.every(s => s.meters) ? sum(s => s.repeat * s.meters) : null,
  };
}

// Die KI kennt nur Zonen. Eigene Werte (Watt, Pace, Puls) setzt erst dieser Server dazu, immer nach dem aktuellen Profil.
const SCALES = { ride: ['ftp', 'lthrRide'], run: ['runPace', 'lthrRun'], swim: ['css'] };
export function withTargets(unit, zones) {
  if (!unit.steps?.length) return unit;
  const find = key => zones.find(z => z.key === key);
  return {
    ...unit,
    steps: unit.steps.map(s => {
      let groups = (SCALES[s.sport] || []).map(find).filter(Boolean);
      if (!groups.length && ['ride', 'run'].includes(s.sport) && find('hrMax')) groups = [find('hrMax')];
      return { ...s, targets: s.zone ? groups.map(g => ({ key: g.key, unit: g.unit, from: g.rows[s.zone - 1].from, to: g.rows[s.zone - 1].to })) : [] };
    }),
  };
}

// ---------- Vergleich mit dem Profil ----------
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const dayIndex = date => (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
// Was die KI über einen Tag wissen darf. Nicht Eingetragenes fehlt einfach.
export function dayRules(time, date) {
  const d = time?.days?.[dayIndex(date)];
  if (!d) return {};
  if (d.rest) return { ruhetag: true };
  return {
    ...(d.min ? { 'höchstens_minuten': d.min } : {}),
    ...(time.days.some(x => x.swim) ? { schwimmtag: d.swim } : {}),
    ...(time.days.some(x => x.double) ? { 'zwei_einheiten_möglich': d.double } : {}),
  };
}
// Hinweise, wo der Entwurf vom Profil abweicht. own: selbst geplante Einheiten, sie zählen mit, werden aber nicht bemängelt.
export function draftHints({ units, own, time, dates }) {
  if (!time) return [];
  const out = [];
  for (const date of dates) {
    const r = dayRules(time, date), name = DAYS[dayIndex(date)], mine = units.filter(u => u.date === date), all = [...mine, ...own.filter(u => u.date === date)];
    const swims = l => l.some(u => u.sport === 'swim');
    if (r.schwimmtag && !swims(all)) out.push(`${name} ist dein Schwimmtag, der Entwurf hat dort kein Schwimmen.`);
    if (!mine.length) continue;
    if (r.ruhetag) { out.push(`${name} ist in deinem Profil ein Ruhetag.`); continue; }
    if (r.schwimmtag === false && swims(mine)) out.push(`${name} ist in deinem Profil kein Schwimmtag.`);
    const min = Math.round(all.reduce((n, u) => n + u.dur, 0) / 60);
    if (r.höchstens_minuten && min > r.höchstens_minuten + 5) out.push(`${name}: ${min} Minuten geplant, in deinem Profil stehen ${r.höchstens_minuten}.`);
    if (r.zwei_einheiten_möglich === false && all.length > 1) out.push(`${name}: mehr als eine Einheit geplant.`);
  }
  return out;
}
