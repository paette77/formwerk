// Ausführliche Einheiten: Ablauf prüfen, Zonen in eigene Werte übersetzen, Entwurf mit dem Profil vergleichen. Reine Funktionen.
import { isObj, list, numIn, text } from './input.js';
import { cleanCoached } from './coach.js';
import { areaLabel, areaOf, levelRange } from './profile.js';

export const PARTS = ['warmup', 'main', 'cooldown'];
export const STEP_SPORTS = ['swim', 'ride', 'run', 'strength'];
const int = (v, lo, hi, or) => Math.round(numIn(v, lo, hi) ?? or);

// Eigener Bereich in Prozent der Schwelle (Rad seit 1.18, Laufen und Schwimmen seit 1.18.1): [von, bis], ein einzelner Wert steht doppelt.
// Rad: Anteil der FTP. Laufen und Schwimmen: Anteil des Tempos an Schwelle oder CSS, mehr ist also immer schneller.
// Die Zone dazu folgt aus der Mitte. start = Beginn von Zone 2 bis 5, passend zum Profil. So rechnen alle anderen Stellen weiter mit Zonen.
// Beim Schwimmen sind die Zonen Sekunden Abstand zur CSS, hier umgerechnet für eine CSS von 1:40 (Annahme).
const OWN = {
  ride: { min: 20, max: 250, start: [56, 76, 91, 106] },
  run: { min: 50, max: 150, start: [129, 114, 106, 99].map(p => 1e4 / p) },
  swim: { min: 50, max: 150, start: [112, 106, 102, 97].map(p => 1e4 / p) },
};
function cleanPct(v, sport) {
  if (!OWN[sport]) return null;
  const p = list(v, 2).map(x => numIn(x, OWN[sport].min, OWN[sport].max)).filter(x => x !== null).map(Math.round);
  return p.length ? [Math.min(...p), Math.max(...p)] : null;
}
// Mit eigenen Bereichen (zones) gilt deren Einstufung.
const middle = (p, sport, zones) => { const [key, , at] = BASE[sport], g = zones?.find(z => z.key === key && z.own), v = zones?.base?.[key]; return g && v ? { g, i: areaOf(g, Math.round(at(v, (p[0] + p[1]) / 2))) } : null; };
const pctZone = (p, sport, zones) => { const m = middle(p, sport, zones); return m ? m.g.own.rows[m.i].level : 1 + OWN[sport].start.filter(x => (p[0] + p[1]) / 2 >= x).length; };
// Ein Schritt kann auf einen eigenen Bereich zeigen (area, seit 1.27): „ftp:6“ ist der sechste Bereich beim Rad nach Leistung. zone bleibt die Stufe dazu.
// Gibt es den Bereich nicht mehr oder ist er anders eingestuft, gilt nur noch die Stufe.
const AREA = /^(ftp|lthrRide|runPace|lthrRun|css):([1-9]|10)$/;
const cleanArea = (s, zone) => (zone && AREA.test(s.area) && SCALES[s.sport]?.includes(s.area.split(':')[0]) ? { area: s.area } : {});
// Vorgabe für die Pausen einer Serie in Prozent wie pct (seit 1.39), nur Rad und Laufen. Ohne sie zählt die Pause als locker.
const cleanRest = s => { const p = ['ride', 'run'].includes(s.sport) && s.rest > 0 && s.repeat > 1 && cleanPct(s.restPct, s.sport); return p ? { restPct: p } : {}; };
function findArea(s, zones) {
  const [key, n] = (s.area || '').split(':'), g = zones.find(z => z.key === key && z.own), i = n - 1;
  return g?.own.rows[i]?.level === s.zone ? { g, i } : null;
}

// Ein Schritt: repeat × (seconds oder meters) in einer Zone (0 = ohne Angabe), dazwischen rest Sekunden Pause.
export function cleanSteps(steps, sport, zones = null) {
  return list(steps, 30).filter(isObj).map(s => ({ ...s, sport: sport === 'multi' ? (STEP_SPORTS.includes(s.sport) ? s.sport : 'run') : sport })).map(s => ({ s, pct: cleanPct(s.pct, s.sport) })).map(({ s, pct }) => ({
    part: PARTS.includes(s.part) ? s.part : 'main', sport: s.sport,
    repeat: int(s.repeat, 1, 100, 1), seconds: int(s.seconds, 0, 43200, 0), meters: int(s.meters, 0, 300000, 0),
    zone: pct ? pctZone(pct, s.sport, zones) : int(s.zone, 0, 5, 0), rest: int(s.rest, 0, 3600, 0), text: text(s.text, 200), ...(pct ? { pct } : cleanArea(s, int(s.zone, 0, 5, 0))),
    ...cleanRest(s),
  })).filter(s => s.seconds || s.meters || s.text);
}
// Kraftübung: reserve = so viele Wiederholungen wären noch möglich (null = ohne Angabe).
// Mit id: vom KI-Coach geplant (seit 1.16), geprüft gegen die Übungsdatenbank. Ohne id: Übungen aus KI-Plänen bis 1.13.
export function cleanExercises(ex, sport, find = () => null) {
  if (sport !== 'strength') return [];
  if (list(ex, 20).some(e => e?.id !== undefined)) return cleanCoached(ex, find);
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
// Mit eigenem Prozentwert (pct) gelten Watt oder Tempo daraus. Die Schwellen dafür hängen an der Liste der Zonen (zones.base).
const BASE = { ride: ['ftp', 'W', (v, p) => v * p / 100], run: ['runPace', 'min/km', (v, p) => v * 100 / p], swim: ['css', 'min/100 m', (v, p) => v * 100 / p] };
function ownTarget(s, base, pct = s.pct) {
  const [key, unit, at] = BASE[s.sport], v = base?.[key];
  return v ? [{ key, unit, from: Math.round(at(v, pct[0])), to: Math.round(at(v, pct[1])) }] : [];
}
export function withTargets(unit, zones) {
  if (!unit.steps?.length) return unit;
  const find = key => zones.find(z => z.key === key);
  return {
    ...unit,
    steps: unit.steps.map(s => (s.restPct ? { ...s, restTargets: ownTarget(s, zones.base, s.restPct) } : s)).map(s => {
      if (s.pct) { const m = middle(s.pct, s.sport, zones); return { ...s, ...(m ? { label: areaLabel(m.g, m.i) } : {}), targets: ownTarget(s, zones.base) }; }
      let groups = (SCALES[s.sport] || []).map(find).filter(Boolean);
      if (!groups.length && ['ride', 'run'].includes(s.sport) && find('hrMax')) groups = [find('hrMax')];
      if (!s.zone) return { ...s, targets: [] };
      // label: Name in den eigenen Bereichen, sonst zeigt die App „Zone 4, Schwelle“.
      const hit = findArea(s, zones), range = g => { if (hit?.g !== g) return levelRange(g, s.zone); const r = g.own.rows[hit.i]; return { from: r.from, to: r.to, label: areaLabel(g, hit.i) }; };
      const label = hit ? areaLabel(hit.g, hit.i) : groups[0]?.own && range(groups[0]).label;
      return { ...s, ...(label ? { label } : {}), targets: groups.map(g => { const { from, to } = range(g); return { key: g.key, unit: g.unit, from, to }; }) };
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

// ---------- Intensitätsverteilung (80:20) ----------
// Locker = Zone 1 und 2 (näherungsweise unter der ersten Schwelle), intensiv = Zone 3 bis 5. Gezählt wird Zeit, nicht Einheiten.
// Satzpausen zählen als locker, Kraft und Schritte ohne Zone zählen nicht mit. Grenzen und Quellen: CLAUDE.md, „Trainingskonzepte“.
// Trainingskonzepte (seit 1.36). low: darunter ein Hinweis, high: darüber im Entwurf ein Hinweis, good: passt im Wochenrückblick. Alles Annahmen.
export const CONCEPTS = {
  8020: { name: '80:20', ai: 'polarisiert 80:20', low: 75, high: 90 },
  pyr: { name: 'Pyramidal', ai: 'pyramidal', low: 70, high: 90 },
  mix: { name: 'Pyramidal, dann polarisiert', low: 70, high: 90 },
  thr: { name: 'Schwelle', ai: 'schwelle', low: 50, high: 80 },
};
export const STYLES = ['', ...Object.keys(CONCEPTS)];
// „mix“ heißt: in der Grundlage pyramidal, ab dem Aufbau polarisiert. Ohne Saisonplan pyramidal.
export const conceptFor = (style, phase) => (style === 'mix' ? (['build', 'taper', 'race'].includes(phase) ? '8020' : 'pyr') : style || '');
const ENDURANCE = ['swim', 'ride', 'run'], MIN_SECONDS = 4 * 3600;
export function intensity(units) {
  const by = Object.fromEntries(ENDURANCE.map(s => [s, { easy: 0, hard: 0, tempo: 0, top: 0 }]));
  for (const u of units) {
    const steps = (u.steps || []).filter(s => ENDURANCE.includes(s.sport)), pause = s => (s.repeat - 1) * s.rest;
    // Schritte in Metern haben keine eigene Zeit: Sie teilen sich den Rest der Einheit nach Strecke.
    const meters = steps.reduce((n, s) => n + (s.seconds ? 0 : s.repeat * s.meters), 0);
    const rest = Math.max(0, u.dur - steps.reduce((n, s) => n + s.repeat * s.seconds + pause(s), 0));
    for (const s of steps) {
      if (!s.zone) continue;
      const sec = s.seconds ? s.repeat * s.seconds : meters ? rest * s.repeat * s.meters / meters : 0;
      by[s.sport][s.zone <= 2 ? 'easy' : 'hard'] += sec;
      if (s.zone === 3) by[s.sport].tempo += sec;
      if (s.zone === 5) by[s.sport].top += sec;
      by[s.sport].easy += pause(s);
    }
  }
  const share = l => { const easy = l.reduce((n, x) => n + x.easy, 0), all = easy + l.reduce((n, x) => n + x.hard, 0); return { sec: Math.round(all), easy: all ? Math.round(easy / all * 100) : null }; };
  const total = share(Object.values(by));
  const part = k => Math.round(Object.values(by).reduce((n, x) => n + x[k], 0) / total.sec * 100);
  // tempo: Anteil Zone 3, top: Anteil Zone 5, beide an der ganzen Ausdauerzeit.
  return total.sec ? { ...total, tempo: part('tempo'), top: part('top'), sports: Object.fromEntries(ENDURANCE.map(s => [s, share([by[s]]).easy]).filter(([, v]) => v !== null)) } : null;
}
// Hinweise zum Konzept. Unter vier Stunden und vor dem Wettkampf gibt es keine: Dort passt der Richtwert nicht.
export function styleHints(style, share, phase) {
  const c = CONCEPTS[style];
  if (!c || !share || share.sec < MIN_SECONDS || ['taper', 'race'].includes(phase)) return [];
  const { easy } = share, normal = ['base', 'build'].includes(phase), now = conceptFor(style, phase), hard = 100 - easy;
  if (easy < c.low - 5) return [`Nur ${easy} % der Ausdauerzeit sind locker. Das ist deutlich intensiver als bei deinem Konzept (${c.name}).`];
  if (easy < c.low) return [`${easy} % der Ausdauerzeit sind locker, etwas weniger als bei deinem Konzept (${c.name}).`];
  if (easy > c.high && normal) return [`${easy} % der Ausdauerzeit sind locker, es ist weniger Intensives geplant als bei deinem Konzept (${c.name}).`];
  // Verteilung im intensiven Teil, erst ab 5 % der Zeit
  if (normal && now === '8020' && share.tempo >= 5 && share.tempo * 2 > hard) return ['Der intensive Teil liegt überwiegend in Zone 3. Polarisiert heißt: lieber Zone 4 und 5 und dafür mehr Lockeres.'];
  if (normal && ['pyr', 'thr'].includes(now) && share.top >= 5 && share.top * 2 > hard) return ['Der intensive Teil liegt überwiegend in Zone 5. Bei deinem Konzept wären es mehr Zone 3 und 4.'];
  return [];
}
