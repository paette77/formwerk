// Belastungssteuerung (seit 1.15): persönliche Obergrenze für heute und Abgleich mit dem Plan. Reine Funktionen.
// Alle Grenzen sind Annahmen, siehe CLAUDE.md, „Belastungssteuerung“. Sie machen nur Vorschläge und nie einen zu mehr Training. Nichts davon geht an die KI.
import { addDays, diffDays, loadScore, sportOf, trimp } from './model.js';
import { stepTotals } from './session.js';

export const LIMITS = {
  days: 28, // so viele Tage davor braucht es
  week: 1.3, // 7 Tage höchstens so viel wie im Wochenschnitt der 4 Wochen davor
  day: 1.1, // höchstens so viel wie der härteste Tag der letzten 30 Tage
  light: 0.5, // zwei Anzeichen: Anteil eines üblichen Trainingstags
  floor: 40, // TRIMP, etwa 20 Minuten locker und Alltag: darunter sinkt die Grenze nur bei Krankheit und starken Schmerzen
  slack: 1.1, // erst darüber gibt es einen Vorschlag, die Schätzung ist nicht genauer
  run: 1.1, // Lauf länger als der längste der letzten 30 Tage
};
const RATE = { swim: 2, ride: 2, run: 2.5, multi: 2.5, strength: 1.5, other: 1.5 }; // TRIMP je Minute ohne eigene Werte
const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const five = sec => Math.max(300, Math.round(sec / 300) * 300);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Höchste Belastung für heute aus den Tagen davor. Heute selbst zählt nicht mit, damit die Grenze beim Training nicht wandert.
export function dayLimit({ trimpOf, today, firstDate, level = 0 }) {
  if (level === 4) return { trimp: 0, why: 'stop' };
  const have = firstDate ? Math.max(0, diffDays(today, firstDate)) : 0;
  if (have < LIMITS.days) return { trimp: null, why: 'data', wait: LIMITS.days - have };
  const past = Array.from({ length: 30 }, (_, i) => trimpOf(addDays(today, -1 - i))), month = past.slice(0, 28), sum = a => a.reduce((n, x) => n + x, 0);
  const train = month.filter(x => x > LIMITS.floor);
  if (train.length < 4) return { trimp: null, why: 'little' };
  const rules = [['week', LIMITS.week * sum(month) / 4 - sum(past.slice(0, 6))], ['day', LIMITS.day * Math.max(...past)]];
  if (level === 2) rules.push(['light', LIMITS.light * sum(train) / train.length]);
  if (level === 3) rules.push(['rest', LIMITS.floor]);
  const [why, value] = rules.sort((a, b) => a[1] - b[1])[0];
  return { trimp: Math.max(LIMITS.floor, value), why };
}

// Schätzt die Belastung einer geplanten Einheit: Minuten mal Zone, wie bei einer trainierten.
// Je Sportart lernt die Schätzung aus den eigenen Einheiten: Tempo, Belastung je Minute und wie Geplantes im Schnitt ausfiel.
export function estimator({ acts, hr, cal, today }) {
  const from = addDays(today, -42), speed = {}, rate = {}, fix = {}, load = {};
  const push = (o, k, v) => { (o[k] ||= []).push(v); }, mid = (o, k, n) => (o[k]?.length >= n ? median(o[k]) : null);
  for (const [date, list] of Object.entries(acts)) for (const a of date < today ? list : []) {
    const sport = sportOf(a.type), t = trimp(a, hr); load['g' + a.id] = t;
    if (date < from || !(a.dur >= 600)) continue;
    push(rate, sport, t / (a.dur / 60)); if (a.dist > 0) push(speed, sport, a.dist / a.dur);
  }
  const perMin = sport => mid(rate, sport, 3) ?? RATE[sport] ?? RATE.other;
  const raw = p => {
    const v = mid(speed, p.sport, 3), dur = p.dur || (p.dist && v ? p.dist / v : 0) || (p.sport === 'strength' ? 2700 : 0), steps = p.steps || [];
    const zoned = steps.filter(s => s.zone && s.sport !== 'strength');
    if (!zoned.length) return dur ? dur / 60 * perMin(p.sport) : null;
    const time = s => s.repeat * s.seconds, pause = s => (s.repeat - 1) * s.rest;
    const meters = steps.reduce((n, s) => n + (s.seconds ? 0 : s.repeat * s.meters), 0), known = steps.reduce((n, s) => n + (s.seconds ? time(s) : 0) + pause(s), 0);
    // Schritte in Metern teilen sich den Rest der Einheit nach Strecke, ohne Dauer zählt das eigene Tempo.
    const left = Math.max(0, dur - known) || (meters && v ? meters / v : 0);
    if (meters && !left) return null;
    return steps.reduce((n, s) => n + (s.seconds ? time(s) : meters ? left * s.repeat * s.meters / meters : 0) / 60 * (s.sport === 'strength' ? RATE.strength : s.zone || perMin(s.sport)) + pause(s) / 60, 0);
  };
  for (const w of cal) for (const d of w.days) if (d.date < today) for (const u of d.units) {
    if (!u.plan?.steps?.length || !load[u.id] || !u.dur || !u.plan.dur || Math.abs(u.dur / u.plan.dur - 1) > 0.25) continue;
    const x = raw(u.plan); if (x) push(fix, u.sport, load[u.id] / x);
  }
  return p => { const x = raw(p), f = p.steps?.length ? mid(fix, p.sport, 5) : null; return x === null ? null : x * clamp(f ?? 1, 0.7, 1.3); };
}

// Gleicher Ablauf, nur kürzer: Warm-up und Ausklang bleiben, der Hauptteil schrumpft.
export function shorter(u, f) {
  const { sport } = u, name = /\(kürzer\)$/.test(u.name || '') ? u.name : `${(u.name || 'Einheit').slice(0, 70)} (kürzer)`, base = { sport, name, note: u.note || '' };
  if (u.steps?.length) {
    const steps = u.steps.map(({ targets, ...s }) => (s.part !== 'main' ? s : s.repeat > 1 ? { ...s, repeat: Math.max(1, Math.round(s.repeat * f)) }
      : { ...s, seconds: s.seconds && Math.min(s.seconds, five(s.seconds * f)), meters: s.meters && Math.min(s.meters, Math.max(100, Math.round(s.meters * f / 100) * 100)) }));
    const t = stepTotals(steps);
    return { ...base, steps, dur: t.dur ?? (u.dur ? five(u.dur * f) : 0), dist: t.dist ?? (u.dist ? Math.round(u.dist * f / 100) * 100 : 0) };
  }
  return { ...base, dur: u.dur ? five(u.dur * f) : 0, dist: u.dist ? Math.round(u.dist * f / 100) * 100 : 0 };
}
// Kürzt, bis die Einheit in den Platz passt. Unter 20 Minuten lohnt sich das nicht mehr: null.
export function fitInto(u, room, estimate, whole = false) {
  if (whole && estimate(u) <= room) return u;
  for (const f of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1]) {
    const x = shorter(u, f);
    if (x.dur && x.dur < 1200) return null;
    if ((x.dur < u.dur || x.dist < u.dist) && estimate(x) <= room) return whole ? { ...x, name: u.name } : x;
  }
  return null;
}

// Lauf deutlich länger als der längste der letzten 30 Tage? Verglichen wird die Strecke, sonst die Dauer. Nur ein Hinweis.
export function longRun({ plans, acts, today }) {
  const from = addDays(today, -30), runs = Object.entries(acts).filter(([d]) => d >= from && d < today).flatMap(([, l]) => l).filter(a => sportOf(a.type) === 'run');
  const top = k => Math.max(0, ...runs.map(a => a[k] || 0));
  for (const p of plans) {
    const steps = p.sport === 'multi' ? (p.steps || []).filter(s => s.sport === 'run') : null, t = steps && stepTotals(steps);
    const x = p.sport === 'run' ? p : steps?.length ? { dur: t.dur || 0, dist: t.dist || 0 } : null; if (!x) continue;
    for (const [k, least] of [['dist', 5000], ['dur', 1800]]) {
      if (!x[k] || !top(k)) continue;
      if (x[k] >= least && x[k] > LIMITS.run * top(k)) return { id: p.id, by: k, plan: x[k], longest: top(k) };
      break;
    }
  }
  return null;
}

// Alles zur Belastung von heute. open: heute geplante, noch offene Einheiten.
export function guide({ trimpOf, today, firstDate, level, race, open, acts, estimate }) {
  const limit = race ? { trimp: null, why: 'race' } : dayLimit({ trimpOf, today, firstDate, level });
  const done = trimpOf(today), list = open.map(p => ({ id: p.id, trimp: estimate(p) })), plan = list.reduce((n, x) => n + (x.trimp || 0), 0), all = done + plan, cap = limit.trimp;
  const easy = t => Math.max(0, Math.round(t / 2 / 5) * 5); // Minuten in Zone 2
  return {
    // Für die Vorschläge im Server, geht nicht an die App.
    calc: { cap, done, units: Object.fromEntries(list.map(x => [x.id, x.trimp])), run: race ? null : longRun({ plans: open, acts, today }) },
    out: {
      limit: cap === null ? null : Math.round(loadScore(cap)), why: limit.why, ...(limit.wait ? { wait: limit.wait } : {}),
      plan: list.length ? Math.round(loadScore(all)) : null, unknown: list.filter(x => x.trimp === null).length,
      state: cap === null ? null : all <= cap ? 'ok' : all <= cap * LIMITS.slack ? 'close' : 'over',
      left: cap === null ? null : easy(cap - done), over: cap === null ? 0 : easy(all - cap), overDone: cap !== null && done > cap * LIMITS.slack,
    },
  };
}
