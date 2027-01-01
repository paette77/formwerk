// Trainingsanalyse: geplant gegen trainiert, locker und intensiv, Tempo und Watt bei gleichem Puls, Gewohnheiten.
// Nur reine Funktionen. Alle Grenzen sind Annahmen. Die Analyse ändert nie den Plan und geht nie an die KI.
import { addDays, diffDays, localToUtc, mondayOf, sportOf } from './model.js';
import { CONCEPTS, intensity } from './session.js';
import { paceZones, swimSeconds } from './swim.js';

const ENDURANCE = ['swim', 'ride', 'run', 'multi'];
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const pct = (part, all) => Math.round(part / all * 100);

// Sekunden mit Puls und davon in Zone 3 bis 5. Zeit unter Zone 1 zählt als locker.
// Fehlt der Puls für mehr als die Hälfte der Zeit, gibt es keine Aussage. Schwimmen zählt nach Tempo und CSS (hardSwim), Pausen sind locker.
export function split(act) {
  if (act.hardSwim !== undefined) return { sec: Math.round(act.dur), hard: act.hardSwim, own: true, pace: true };
  const zones = act.zones || [], sum = zones.reduce((n, z) => n + (z || 0), 0);
  if (!(act.dur > 0) || sum < act.dur / 2) return null;
  return { sec: Math.round(Math.max(act.dur, sum)), hard: Math.round((zones[2] || 0) + (zones[3] || 0) + (zones[4] || 0)), ...(act.own ? { own: true } : {}) };
}
// Pulszonen einer Sportart aus dem Profil. Schwimmen und Mehrkampf nehmen die vom Rad (Annahme).
function hrRows(zones, sport) {
  const keys = sport === 'run' ? ['lthrRun', 'lthrRide', 'hrMax'] : ['lthrRide', 'lthrRun', 'hrMax'];
  return keys.map(k => zones.find(z => z.key === k)?.rows).find(r => r?.[2]?.from) || null;
}
// Zeit je Zone nach den gemessenen Pulswerten und dem Profil (own). Fehlen Datei oder Profilwert, bleiben die Pulszonen der Uhr.
// Schwimmen: hardSwim sind die Sekunden ab Zone 3 nach der CSS. Die Pulszonen bleiben daneben stehen, weil die Belastung (TRIMP) mit ihnen rechnet.
export function ownZones(acts, pulse, zones) {
  const rows = Object.fromEntries(ENDURANCE.map(s => [s, hrRows(zones, s)]));
  const css = zones.find(z => z.key === 'css')?.rows;
  return Object.fromEntries(Object.entries(acts).map(([date, l]) => [date, l.map(x => {
    const pace = css && sportOf(x.type) === 'swim' && pulse[`${x.date}:${x.id}`]?.pace, swum = pace ? swimSeconds(pace) : 0;
    const a = swum >= 300 && swum <= x.dur * 1.1 ? { ...x, hardSwim: Math.round(Math.min(x.dur, paceZones(pace, css).slice(2).reduce((n, s) => n + s, 0))) } : x;
    const sec = pulse[`${a.date}:${a.id}`]?.sec, r = sec && rows[sportOf(a.type)];
    if (!r) return a;
    const time = [0, 0, 0, 0, 0];
    for (const [hr, s] of Object.entries(sec)) time[Math.max(0, r.findLastIndex(z => z.from === null || +hr >= z.from))] += s;
    return a.dur > 0 && time.reduce((n, s) => n + s, 0) >= a.dur / 2 ? { ...a, zones: time, own: true } : a;
  })]));
}
const merge = list => (list.length && list.every(Boolean) ? { sec: list.reduce((n, s) => n + s.sec, 0), hard: list.reduce((n, s) => n + s.hard, 0) } : null);
const plannedHard = plan => { const i = intensity([plan]); return i ? 100 - i.easy : null; };
// Kurze Wiederholungen: Der Puls steigt verzögert und zeigt sie zu locker an.
const shortReps = plan => (plan.steps || []).some(s => s.zone >= 4 && s.repeat > 1 && (s.seconds ? s.seconds <= 240 : s.meters > 0 && s.meters <= (s.sport === 'ride' ? 3000 : 1000)));

// Vergleicht eine geplante Einheit mit dem, was trainiert wurde. Koppeltraining kann aus zwei Einheiten bestehen.
export function compare(plan, units) {
  const total = k => units.reduce((n, u) => n + (u[k] || 0), 0), by = ['dur', 'dist'].find(k => plan[k] > 0 && total(k) > 0) || null;
  const ratio = by ? total(by) / plan[by] : null;
  const time = ratio === null ? null : ratio < 0.6 ? 'muchless' : ratio < 0.8 ? 'less' : ratio > 1.25 ? 'more' : 'ok';
  const done = plan.sport === 'strength' ? null : merge(units.map(u => u.split)), hard = plannedHard(plan);
  let effort = null;
  if (done && hard !== null) {
    const diff = pct(done.hard, done.sec) - hard;
    effort = diff > 20 ? 'harder' : diff < -20 ? (shortReps(plan) && !units.every(u => u.split.pace) ? 'lag' : 'easier') : 'ok';
  }
  const rpe = units.map(u => u.rpe).filter(Boolean);
  return {
    by, time, pct: ratio === null ? null : Math.round(ratio * 100), effort, dur: total('dur'), dist: total('dist'),
    planHard: hard, doneHard: done ? pct(done.hard, done.sec) : null, easyPlan: hard !== null && hard <= 10,
    felt: hard !== null && hard <= 10 && rpe.length > 0 && Math.max(...rpe) >= 7,
  };
}

// Hängt den Vergleich an jede trainierte Einheit, die geplant war.
export function addChecks(cal) {
  for (const day of cal.flatMap(w => w.days)) {
    for (const u of day.units) if (u.plan) u.check = compare(u.plan, day.units.filter(x => x.plan?.id === u.plan.id));
  }
}

// Locker und intensiv je Woche, die laufende zuletzt.
export function balance(cal, today, n = 8) {
  return cal.filter(w => w.monday <= today).slice(-n).map(w => {
    const units = w.days.flatMap(d => d.units).filter(u => ENDURANCE.includes(u.sport)), known = units.filter(u => u.split);
    const share = l => { const s = merge(l.map(u => u.split)); return s ? 100 - pct(s.hard, s.sec) : null; };
    const plans = new Map(w.days.flatMap(d => [...d.units.map(u => u.plan).filter(Boolean), ...d.planned.filter(p => !p.off)]).map(p => [p.id, p]));
    return {
      monday: w.monday, sec: known.reduce((s, u) => s + u.split.sec, 0), easy: share(known), watch: known.filter(u => !u.split.own).length, noPulse: units.filter(u => !u.split).reduce((s, u) => s + u.dur, 0),
      sports: Object.fromEntries(ENDURANCE.map(k => [k, share(known.filter(u => u.sport === k))]).filter(([, v]) => v !== null)),
      plan: intensity([...plans.values()])?.easy ?? null,
    };
  });
}

// Höchstens zwei Hinweise zu den letzten vier Wochen.
export function analysisHints({ cal, weeks, season, races = [], gaps = [], style, today }) {
  // Liegen die Pulszonen der Uhr anders als im Profil, zählen für Hinweise nur Einheiten, die nach dem Profil ausgewertet sind.
  const off = sport => gaps.some(g => g.sport === sport || g.sport === 'all');
  const out = [], from = addDays(today, -27), raceDays = new Set(races.map(r => r.date));
  for (const [sport, name] of [['run', 'Läufe'], ['ride', 'Radeinheiten'], ['swim', 'Schwimmeinheiten']]) {
    const easy = cal.flatMap(w => w.days).filter(d => d.date >= from && d.date <= today && !raceDays.has(d.date)).flatMap(d => d.units)
      .filter(u => u.sport === sport && u.check?.easyPlan && u.check.effort && (u.split?.own || !off(sport)));
    const hot = easy.filter(u => u.check.effort === 'harder').length;
    if (hot >= 3 && hot * 2 >= easy.length) out.push(`Deine lockeren ${name} waren oft intensiver als geplant: ${hot} von ${easy.length} in den letzten vier Wochen. Hier darfst du bewusst langsamer machen.`);
  }
  if (CONCEPTS[style]) {
    const skip = new Set((season?.weeks || []).filter(w => ['taper', 'race', 'recover'].includes(w.phase)).map(w => w.monday));
    const raceWeeks = new Set(races.map(r => mondayOf(r.date)));
    const full = weeks.filter(w => w.monday < mondayOf(today) && w.monday >= addDays(mondayOf(today), -28) && w.sec >= 4 * 3600 && (!gaps.length || !w.watch) && !skip.has(w.monday) && !raceWeeks.has(w.monday));
    if (full.length >= 2) {
      const sec = full.reduce((n, w) => n + w.sec, 0), easy = Math.round(full.reduce((n, w) => n + w.easy * w.sec, 0) / sec);
      if (easy < CONCEPTS[style].low) out.push(`Laut deinen Aufzeichnungen waren zuletzt nur ${easy} % deiner Ausdauerzeit locker (${full.length} Wochen). Für dein Konzept (${CONCEPTS[style].name}) ist das wenig.`);
    }
  }
  return out.slice(0, 2);
}

// Weicht die Grenze zwischen locker und intensiv (Beginn von Zone 3) in der Uhr vom Profil ab?
export function zoneGap(hr, zones) {
  const watch = hr?.floors?.[2];
  if (!(watch > 0)) return [];
  return [['lthrRun', 'run'], ['lthrRide', 'ride'], ['hrMax', 'all']].flatMap(([key, sport]) => {
    const own = zones.find(z => z.key === key)?.rows[2]?.from;
    return own && Math.abs(own - watch) >= 5 ? [{ sport, watch, own }] : [];
  });
}

// Tempo (Laufen) oder Watt (Rad) umgerechnet auf denselben Puls, seit 1.46 auch andersherum: der Puls bei gleichem Tempo oder gleichen Watt (level). Nur lockere, längere Einheiten mit ähnlichem Puls.
// Verglichen werden die letzten vier Wochen mit den vier davor. Einzelne Werte schwanken durch Hitze, Wind und Müdigkeit.
const PROGRESS = [
  { sport: 'run', fits: (a, type) => a.dur >= 1800 && a.dist > 0 && /run/.test(type) && !/trail|treadmill|indoor|virtual/.test(type) && !(a.up > a.dist * 0.015), value: a => a.dist / a.dur },
  { sport: 'ride', fits: (a, type) => a.dur >= 2700 && a.watts > 0 && /cycl|bik|rid/.test(type), value: a => a.watts },
];
export function progress({ acts, rest, races = [], today, weeks = 12 }) {
  if (!(rest > 0)) return [];
  const first = addDays(mondayOf(today), -7 * (weeks - 1)), raceDays = new Set(races.map(r => r.date));
  return PROGRESS.flatMap(({ sport, fits, value }) => {
    const all = Object.values(acts).flat().filter(a => a.date >= first && a.date <= today && !raceDays.has(a.date) && a.avgHr > rest + 20 && fits(a, String(a.type || '').toLowerCase()))
      .filter(a => { const s = split(a); return s && s.hard <= s.sec * 0.2; });
    if (all.length < 3) return [];
    const ref = Math.round(median(all.map(a => a.avgHr)));
    const points = all.filter(a => Math.abs(a.avgHr - ref) <= 10).map(a => ({ date: a.date, v: value(a) * (ref - rest) / (a.avgHr - rest), out: value(a), hr: a.avgHr }));
    if (points.length < 3) return [];
    const show = v => (sport === 'run' ? Math.round(1000 / v) : Math.round(v)); // Laufen in Sekunden je Kilometer
    const level = median(points.map(p => p.v)), pulse = v => Math.round(rest + (ref - rest) * level / v); // level liegt genau bei Puls ref
    const part = (a, b) => points.filter(p => { const d = diffDays(today, p.date); return d >= a && d < b; }).map(p => p.v);
    const now = part(0, 28), before = part(28, 56), enough = now.length >= 3 && before.length >= 3;
    const change = enough ? Math.round((median(now) / median(before) - 1) * 1000) / 10 : null;
    return [{
      sport, ref, n: points.length, now: now.length >= 3 ? show(median(now)) : null, before: before.length >= 3 ? show(median(before)) : null, change,
      level: show(level), pulseNow: now.length >= 3 ? pulse(median(now)) : null, pulseBefore: before.length >= 3 ? pulse(median(before)) : null,
      trend: change === null ? null : change >= 2 ? 'better' : change <= -2 ? 'worse' : 'same',
      weeks: Array.from({ length: weeks }, (_, i) => { const m = addDays(first, 7 * i), l = points.filter(p => mondayOf(p.date) === m), mid = k => median(l.map(p => p[k])); return l.length ? { monday: m, value: show(mid('v')), pulse: pulse(mid('v')), out: show(mid('out')), hr: Math.round(mid('hr')), n: l.length } : { monday: m, value: null }; }),
    }];
  });
}

// Erst ab zehn Nächten je Seite, weil die HRV stark schwankt (Annahme).
const LEAST = 10;
function sides(key, yes, no) {
  const out = { key, n: yes.length, without: no.length, sleep: null, hrv: null };
  const pair = f => { const a = yes.map(n => n[f]).filter(v => v > 0), b = no.map(n => n[f]).filter(v => v > 0); return a.length >= LEAST && b.length >= LEAST ? [mean(a), mean(b)] : null; };
  const s = pair('sleep'), h = pair('hrv');
  if (s) out.sleep = Math.round((s[0] - s[1]) / 60);
  if (h) out.hrv = Math.round((h[0] / h[1] - 1) * 100);
  return out;
}
// Schlaf und HRV nach Tagen mit und ohne eine Angabe zu gestern. Zeigt Zusammenhänge, keine Ursachen.
// night(date) liefert { sleep: Sekunden, hrv } oder null.
export function habits({ checks, keys, night }) {
  const list = Object.entries(checks).map(([date, c]) => ({ c, n: night(date) })).filter(x => x.n);
  return ['alc', ...keys].map(key => {
    // Wer nicht gefragt wurde, zählt nicht als „ohne“: erst nur Alkohol, dann die alte Liste mit Mittagsschlaf, seit 1.32 die neue (past: 2).
    const known = list.filter(x => key === 'alc' || (key === 'nap' ? Array.isArray(x.c.yesterday) : x.c.past === 2)), has = x => (key === 'alc' ? !!x.c.alc : x.c.yesterday.includes(key));
    return sides(key, known.filter(has).map(x => x.n), known.filter(x => !has(x)).map(x => x.n));
  }).filter(x => x.n > 0);
}

// Dasselbe für hartes Training spät am Tag, nur aus Daten der Uhr: mindestens 10 Minuten über „locker“, Ende höchstens 4 Stunden vor dem Einschlafen (Annahmen).
export function lateHard({ days, acts, night, tz }) {
  const yes = [], no = [];
  for (const [date, d] of Object.entries(days)) {
    const n = night(date), { start, local } = d.sleep || {}; if (!n || !start) continue;
    const late = [...(acts[addDays(date, -1)] || []), ...(acts[date] || [])].filter(a => {
      if (!/^\d\d:\d\d/.test(a.time || '')) return false;
      const from = local ? Date.parse(`${a.date}T${a.time.slice(0, 5)}:00Z`) : localToUtc(a.date, a.time.slice(0, 5), tz), gap = start - from - a.dur * 1000;
      return from < start && gap <= 4 * 3600000;
    }).map(a => split(a));
    if (late.some(x => x && x.hard >= 600)) yes.push(n); else if (!late.some(x => !x)) no.push(n); // ohne Puls unbekannt
  }
  return yes.length ? sides('lateHard', yes, no) : null;
}

// Lange, gleichmäßige Einheiten der letzten Wochen mit dem Pulsanstieg in der zweiten Hälfte, neueste zuerst, höchstens n je Sportart. Hügelige Läufe bleiben weg.
export function longOnes({ acts, pulse, today, n = 12 }) {
  const seen = {};
  return Object.values(acts).flat().filter(a => a.date <= today && !(sportOf(a.type) === 'run' && a.up > a.dist * 0.015))
    .flatMap(a => { const d = pulse[`${a.date}:${a.id}`]?.drift; return d ? [{ id: 'g' + a.id, date: a.date, sport: sportOf(a.type), dur: a.dur, pct: d.pct }] : []; })
    .sort((a, b) => b.date.localeCompare(a.date)).filter(x => (seen[x.sport] = (seen[x.sport] || 0) + 1) <= n);
}
