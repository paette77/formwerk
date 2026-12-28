// Start: node test/model.test.js  –  alle Daten sind erfunden.
import * as A from '../src/adapt.js';
import * as Y from '../src/analysis.js';
import { readPulse } from '../src/fit.js';
import { fitZip } from './helpers.js';
import { normActivities as readActs, normZones as readZones } from '../src/normalize.js';
import assert from 'node:assert/strict';
import * as M from '../src/model.js';
import * as P from '../src/profile.js';

let ok = 0;
const test = (name, fn) => { try { fn(); ok++; } catch (e) { console.error(`FEHLER: ${name}\n  ${e.message}`); process.exitCode = 1; } };
const testAsync = async (name, fn) => { try { await fn(); ok++; } catch (e) { console.error(`FEHLER: ${name}\n  ${e.message}`); process.exitCode = 1; } };
const eq = assert.equal, r = Math.round;
const TZ = 'Europe/Berlin', T = '2026-03-10';
const H = 3600, HMS = 3600000;
const night = (hrv, rhr, h = 8, score = 80, extra = {}) => ({ hrv, rhr, sleep: { total: h * H, score }, ...extra });
const history = (n = 20) => {
  const d = {};
  for (let i = 1; i <= n; i++) d[M.addDays(T, -i)] = i % 2 ? night(55, 50) : night(65, 54);
  return d;
};
const rec = (today, n, checks) => M.recovery({ ...history(n), ...(today ? { [T]: today } : {}) }, T, { checks, tz: TZ });

test('z in Punkte', () => assert.deepEqual([0, -1, -2, 1].map(z => r(M.zPoints(z))), [71, 43, 18, 89]));
test('TRIMP in Belastung', () => assert.deepEqual([0, 50, 110, 220, 440].map(t => r(M.loadScore(t))), [0, 20, 39, 63, 86]));
test('TRIMP Zonen', () => eq(M.trimp({ zones: [600, 1200, 1200, 600, 0] }), 150));
test('TRIMP Puls', () => eq(M.trimp({ dur: 3600, avgHr: 130 }, { rest: 50, max: 190 }).toFixed(1), '65.7'));
test('TRIMP ohne Puls', () => eq(M.trimp({ dur: 3600 }), 90));
test('Schritte', () => { eq(M.stepsTrimp(10000).toFixed(1), '8.4'); eq(M.stepsTrimp(2000), 0); });

test('Muskeln klingen ab', () => {
  const end = Date.UTC(2026, 2, 9, 10);
  const sessions = [{ date: '2026-03-09', start: end - HMS, end, exercises: [{ muscles: { primary: ['chest'], secondary: ['triceps'] }, sets: Array(5).fill({ rir: 1 }) }] }];
  const at = h => { const f = M.muscleFatigue({ sessions, tz: TZ, now: end + h * HMS }); return [r(f.chest), r(f.triceps)]; };
  assert.deepEqual(at(0), [95, 48]); assert.deepEqual(at(24), [45, 17]); assert.deepEqual(at(48), [21, 6]);
  const g = M.muscleGroups(M.muscleFatigue({ sessions, tz: TZ, now: end }), null);
  eq(g.find(x => x.id === 'brust').readyIn, Math.ceil(32 * Math.log(95 / 25)));
});
test('Reiz je Reserve', () => assert.deepEqual([0, 1, 2, 3, 4, 5, 9, null].map(M.setStim), [1.15, 0.95, 0.85, 0.7, 0.55, 0.4, 0.4, 0.8]));
test('Muskelkater und Schmerz heben an', () => {
  const f = M.muscleFatigue({ tz: TZ, now: 0 });
  assert.deepEqual([1, 2, 3, 4, 5].map(s => M.muscleGroups(f, { sore: { brust: s } })[0].fatigue), [25, 35, 50, 70, 85]);
  assert.deepEqual([1, 2, 3, 4, 5].map(s => M.muscleGroups(f, { pain: { knie: s } }).find(g => g.id === 'vorn').fatigue), [20, 35, 55, 70, 85]);
});
test('Uhr-Krafttraining nicht doppelt', () => {
  const end = M.localToUtc(T, '11:00', TZ);
  const acts = { [T]: [{ date: T, time: '10:00', type: 'strength_training', dur: 3600 }] };
  const s = { date: T, start: end - HMS, end, exercises: [] };
  eq(r(M.muscleFatigue({ acts, tz: TZ, now: end }).chest), 44);
  eq(M.muscleFatigue({ acts, sessions: [s], tz: TZ, now: end }).chest, 0);
  eq(r(M.muscleFatigue({ acts, sessions: [{ ...s, start: end + 4 * HMS, end: end + 5 * HMS }], tz: TZ, now: end }).chest), 44);
});

test('Erholung 77 grün', () => { const x = rec(night(60, 52)); eq(x.score, 77); eq(x.color, 'green'); eq(x.provisional, false); eq(x.parts.length, 3); });
test('Erholung 29 rot', () => { const x = rec(night(50, 56, 6, 60)); eq(x.score, 29); eq(x.color, 'red'); });
test('Einzelner HRV-Wert führt nie zu Rot', () => {
  const only = [{ hrv: 35, rhr: 52 }, { hrv: 35 }, { hrv: 35, sleep: { total: 8 * H, score: 80 } }];
  for (const day of only) { const x = rec(day); eq(x.score, 34); eq(x.color, 'yellow'); assert.match(x.text, /nur die HRV/); assert.ok(x.parts.every(p => !('low' in p))); }
  // Allein führt sie auch nicht zur Trainingsabsage.
  eq(M.recommend({ rec: rec({ hrv: 35 }), groups: M.muscleGroups(M.muscleFatigue({ tz: TZ, now: 0 }), null), sleepShare: 1, daysSinceStrength: 3, hoursSinceStrength: 72, week: {} }).title, 'Kraft leicht');
  // Mit einem zweiten auffälligen Wert bleibt es rot.
  for (const day of [{ hrv: 35, rhr: 60 }, { hrv: 35, sleep: { total: 5 * H, score: 80 } }]) { const x = rec(day); eq(x.color, 'red'); eq(x.text, ''); }
  eq(rec({ hrv: 35 }, 20, { [T]: { sleepEst: { h: 5, q: 'schlecht' } } }).color, 'red');
});
test('Erholung ohne HRV 82', () => eq(rec(night(null, 52)).score, 82));
test('Basis im Aufbau', () => { const x = rec(night(60, 52), 4); eq(x.title, 'Basis wird aufgebaut'); eq(x.score, null); });
test('vorläufig unter 14', () => { eq(rec(night(60, 52), 13).provisional, true); eq(rec(night(60, 52), 14).provisional, false); });
test('nur Schlaf ergibt keinen Wert', () => eq(rec(night(null, null)).score, null));
test('Ruhepuls ohne Nacht zählt nicht', () => {
  const d = history(); d[M.addDays(T, -3)] = { rhr: 90 };
  eq(M.baseline(d, T).nights, 19); assert.ok(M.baseline(d, T).rhr.mean < 55);
});
test('kranke Tage fehlen in der Basis', () => eq(M.baseline(history(), T, { [M.addDays(T, -2)]: { sick: true } }).nights, 19));
test('Warte auf die Nacht', () => { eq(rec(null).status, 'waiting'); eq(rec({ steps: 100, syncedUntil: M.localToUtc(T, '05:00', TZ) }).status, 'waiting'); });
test('nicht getragen / nicht erkannt, geschätzt', () => {
  const at = M.localToUtc(T, '07:00', TZ);
  const a = rec({ syncedUntil: at, noMeasureMin: 400 }), b = rec({ syncedUntil: at, noMeasureMin: 20 });
  eq(a.missing, 'notWorn'); eq(b.missing, 'notDetected'); eq(a.estimated, true);
  const c = rec({ syncedUntil: at, noMeasureMin: 400 }, 20, { [T]: { sleepEst: { h: 8, q: 'gut' } } });
  eq(c.score, r(0.6 * a.score + 0.4 * (65 + 31.5)));
});
test('Teilnacht: Schlaf zählt nicht', () => { const x = rec(night(60, 52, 4, 80, { noMeasureMin: 120 })); eq(x.partial, true); eq(x.parts.length, 2); eq(x.score, 72); });
test('Schlafbedarf begrenzt', () => {
  const d = {}; for (let i = 1; i <= 6; i++) d[M.addDays(T, -i)] = night(60, 50, 5);
  eq(M.baseline(d, T).need, 7 * H); delete d[M.addDays(T, -1)]; delete d[M.addDays(T, -2)]; eq(M.baseline(d, T).need, 8 * H);
});

const groups = M.muscleGroups(M.muscleFatigue({ tz: TZ, now: 0 }), null);
const R = o => M.recommend({ rec: { color: 'green' }, groups, sleepShare: 1, daysSinceStrength: 3, hoursSinceStrength: 72, week: { done: 0, goal: 2 }, ...o });
const yellow = { color: 'yellow' }, red = { color: 'red' };
test('Empfehlung Reihenfolge', () => {
  eq(R({ check: { sick: true }, strengthToday: true }).title, 'Krank – Pause');
  eq(R({ check: { pain: { knie: 4 } } }).title, 'Pause');
  eq(R({ strengthToday: true, rec: red }).title, 'Kraft erledigt');
  eq(R({ rec: red, check: { feel: 3 } }).title, 'Pause');
  eq(R({}).title, 'Kraft voll'); eq(R({ rec: yellow }).title, 'Kraft leicht');
  eq(R({ rec: {}, sleepShare: 0.8 }).level, 'full'); eq(R({ rec: {}, sleepShare: 0.79 }).level, 'light');
  eq(R({ sleepShare: 0.59 }).level, 'light'); eq(R({ sleepShare: 0.7, prevShares: [1, 0.7] }).level, 'light');
  const one = R({ sleepShare: 0.7, prevShares: [1, 1] }); eq(one.level, 'full'); eq(one.notes.length, 1);
  eq(R({ ratioHigh: true }).level, 'light'); eq(R({ ratioHigh: true, rec: yellow }).level, 'pause');
  const tired = groups.map((g, i) => (i < 2 ? { ...g, state: 'tired' } : g));
  eq(R({ hoursSinceStrength: 40, groups: tired }).title, 'Kraft-Pause'); eq(R({ hoursSinceStrength: 50, groups: tired }).title, 'Kraft voll');
  eq(R({ daysSinceStrength: 10 }).title, 'Wiedereinstieg');
  eq(R({ rec: yellow, check: { feel: 3 } }).level, 'full'); eq(R({ check: { feel: 1 } }).level, 'light');
  assert.match(R({ recentPain: [3, 0, 2, 2, 0] }).notes[0], /abklären/); eq(R({ recentPain: [3, 0, 2, 1, 0] }).notes.length, 0);
});
test('Verhältnis', () => {
  const f = d => (M.diffDays(T, d) < 7 ? 100 : 20);
  eq(M.loadRatio(f, T, M.addDays(T, -60)).ratio, 2.5); eq(M.loadRatio(f, T, M.addDays(T, -60)).high, true);
  eq(M.loadRatio(() => 4, T, M.addDays(T, -60)).ratio, null); eq(M.loadRatio(f, T, M.addDays(T, -5)).ratio, null);
});
test('Gewicht', () => {
  const g = {}, w = {}; for (let i = 0; i < 14; i++) g[M.addDays(T, -i)] = { gKg: i < 7 ? 79.2 : 80 };
  eq(M.weightTrend(g, w, T).trendPct, -1); w[T] = { kg: 70 }; eq(M.weightTrend(g, w, T).latest.kg, 70);
});
test('Sommerzeit', () => {
  eq(M.addDays('2026-03-28', 1), '2026-03-29'); eq(M.addDays('2026-03-29', 1), '2026-03-30'); eq(M.addDays('2026-10-25', 1), '2026-10-26');
  eq(M.localToUtc('2026-03-28', '12:00', TZ), Date.UTC(2026, 2, 28, 11)); eq(M.localToUtc('2026-03-29', '12:00', TZ), Date.UTC(2026, 2, 29, 10));
  eq(M.localDate(Date.UTC(2026, 2, 29, 22, 30), TZ), '2026-03-30'); eq(M.localDate(Date.UTC(2026, 9, 25, 22, 30), TZ), '2026-10-25');
});
test('Woche beginnt montags', () => { eq(M.mondayOf('2026-03-15'), '2026-03-09'); eq(M.mondayOf('2026-03-09'), '2026-03-09'); });
test('Schlafenszeit', () => {
  const d = {}; for (let i = 1; i <= 14; i++) { const k = M.addDays(T, -i); d[k] = { sleep: { total: 8 * H, end: Date.parse(`${k}T${M.isWeekend(k) ? '08:30' : '06:30'}:00Z`), local: true } }; }
  assert.deepEqual(M.bedtime(d, T, 8 * H, TZ), { bed: '22:15', wake: '06:30', weekend: false });
  eq(M.bedtime(d, '2026-03-13', 8 * H, TZ).bed, '00:15');
});
test('Sportarten', () => assert.deepEqual(['lap_swimming', 'open_water_swimming', 'virtual_ride', 'treadmill_running', 'strength_training', 'yoga', 'multi_sport'].map(M.sportOf), ['swim', 'swim', 'ride', 'run', 'strength', 'other', 'multi']));
test('Kalender', () => {
  const acts = { '2026-03-09': [{ type: 'lap_swimming', time: '07:00', dur: 3000, dist: 2400 }], '2026-03-10': [{ type: 'running', time: '06:00', dur: 1800 }] };
  const end = Date.UTC(2026, 2, 9, 18), sessions = [{ date: '2026-03-09', start: end - HMS, end, name: 'Rumpf' }];
  const c = M.calendar({ acts, sessions, today: T, tz: TZ }), w = c[12];
  eq(c.length, 25); eq(c.at(-1).monday, M.addDays('2026-03-09', 84)); eq(w.monday, '2026-03-09'); eq(w.total, 8400);
  assert.deepEqual(w.days[0].units.map(u => u.sport), ['strength', 'swim']);
  assert.deepEqual([w.sums.swim, w.sums.run, w.sums.strength.n], [{ n: 1, dur: 3000, dist: 2400, plan: 0 }, { n: 1, dur: 1800, dist: 0, plan: 0 }, 1]);
});
test('Geplant gegen trainiert', () => {
  const acts = { '2026-03-09': [{ type: 'running', time: '07:00', dur: 1200 }, { type: 'running', time: '18:00', dur: 3600 }] };
  const plan = (id, date, sport, dur, created) => ({ id, date, sport, dur, dist: 0, name: '', note: '', created });
  const plans = [plan('a', '2026-03-09', 'run', 3000, 1), plan('b', '2026-03-09', 'swim', 1800, 2), plan('c', T, 'ride', 3600, 3), plan('d', '2026-03-12', 'run', 600, 4)];
  const w = M.calendar({ acts, plans, today: T, tz: TZ })[12];
  eq(w.days[0].units[1].plan.id, 'a'); eq(w.days[0].units[0].plan, undefined);
  assert.deepEqual(w.days[0].planned.map(p => [p.id, p.missed]), [['b', true]]);
  assert.deepEqual([w.days[1].planned[0].missed, w.days[3].planned[0].missed], [false, false]);
  eq(w.sums.run.plan, 3600); eq(w.planTotal, 9000); eq(w.total, 4800);
});
test('Zwei Pläne einer Sportart: Dauer oder Distanz entscheidet', () => {
  const D = '2026-03-09', run = (time, dur, dist = 0) => ({ type: 'running', time, dur, dist });
  const match = (acts, plans) => {
    const day = M.calendar({ acts: { [D]: acts }, plans: plans.map((p, i) => ({ id: 'abc'[i], date: D, sport: 'run', dur: 0, dist: 0, created: i, ...p })), today: T, tz: TZ })[12].days[0];
    return [day.units.map(u => u.plan?.id ?? null), day.planned.map(p => p.id)];
  };
  assert.deepEqual(match([run('07:00', 1800), run('17:00', 5400)], [{ dur: 1800 }, { dur: 5400 }]), [['a', 'b'], []]);
  assert.deepEqual(match([run('07:00', 1800), run('17:00', 5400)], [{ dur: 5400 }, { dur: 1800 }]), [['b', 'a'], []]);
  assert.deepEqual(match([run('07:00', 1800, 5000), run('17:00', 5400, 15000)], [{ dist: 5000 }, { dist: 15000 }]), [['a', 'b'], []]);
  assert.deepEqual(match([run('07:00', 1800), run('17:00', 5400)], [{ dur: 1500 }]), [['a', null], []]);
  assert.deepEqual(match([run('07:00', 1800), run('17:00', 5400)], [{}]), [[null, 'a'], []]);
  assert.deepEqual(match([run('17:00', 5000)], [{ dur: 1800 }, { dur: 5400 }]), [['b'], ['a']]);
});
test('Multisport: eigene Summe, Plan und Muskeln', () => {
  const acts = { '2026-03-09': [{ type: 'multi_sport', date: '2026-03-09', time: '07:00', dur: 7200, dist: 40000 }] };
  const w = M.calendar({ acts, plans: [{ id: 'a', date: '2026-03-09', sport: 'multi', dur: 7000, dist: 0 }], today: T, tz: TZ })[12];
  assert.deepEqual(w.sums.multi, { n: 1, dur: 7200, dist: 40000, plan: 7000 }); eq(w.sums.other.n, 0); eq(w.days[0].units[0].plan.id, 'a');
  assert.ok(M.muscleFatigue({ acts, tz: TZ, now: M.localToUtc('2026-03-09', '09:30', TZ) }).quads > 20);
});
test('Saisonplan', () => {
  const race = (date, over = {}) => ({ id: 'r', date, type: 'olympic', name: 'Test', peak: 10, base: 5, start: '2026-03-09', main: true, ...over });
  const cal = M.calendar({ today: T, tz: TZ });
  const s = M.season({ races: [race('2026-07-05')], targets: { '2026-03-16': 3 }, cal, today: T });
  eq(s.main, 'r'); eq(s.weeks.length, 17); eq(s.weeks.at(-1).phase, 'race'); eq(s.weeks.at(-2).phase, 'taper');
  eq(s.weeks.filter(w => w.phase === 'build').length, 8); eq(s.weeks[0].target, 5 * 3600);
  eq(s.weeks[1].target, 3 * 3600); eq(s.weeks[1].own, true);
  assert.ok(s.weeks.some(w => w.easy)); assert.ok(s.weeks.every(w => w.target <= 10 * 3600));
  eq(M.season({ races: [race('2026-01-01')], cal, today: T }).main, null);
  eq(M.season({ races: [race('2026-03-14')], cal, today: T }).weeks.length, 1);
  eq(M.startHours(cal, T), 0);
});
test('Zwei Hauptwettkämpfe', () => {
  const race = (id, date, over = {}) => ({ id, date, type: 'middle', name: id, peak: 18, base: 13, start: '2026-03-09', main: true, ...over });
  const go = (today, races, time, targets = {}) => M.season({ races, targets, time, cal: M.calendar({ today, tz: TZ }), today });
  const two = [race('b', '2026-09-27'), race('a', '2026-07-26')], s = go(T, two, { max: 16 });
  eq(s.main, 'a');
  const mondays = s.weeks.map(w => w.monday); mondays.forEach((m, i) => { if (i) eq(m, M.addDays(mondays[i - 1], 7)); }); // lückenlos
  assert.deepEqual(s.weeks.filter(w => w.race === 'b').map(w => w.phase), ['recover', 'recover', 'build', 'build', 'build', 'build', 'taper', 'taper', 'race']);
  assert.ok(s.weeks.every(w => w.target <= 16 * 3600)); eq(Math.max(...s.weeks.map(w => w.target)), 16 * 3600);
  const b = s.weeks.filter(w => w.race === 'b'); assert.ok(b[0].target < b[1].target && b[1].target < b[2].target);
  // Nach dem ersten Wettkampf bleiben die Wochen des zweiten gleich.
  assert.deepEqual(go('2026-08-05', two, { max: 16 }).weeks.map(w => [w.monday, w.phase, w.target]), b.map(w => [w.monday, w.phase, w.target]));
  // Dicht hintereinander, in derselben Woche, ohne Markierung.
  assert.deepEqual(go(T, [race('a', '2026-04-12'), race('b', '2026-04-19')]).weeks.filter(w => w.race === 'b').map(w => w.phase), ['race']);
  assert.ok(go(T, [race('a', '2026-04-11'), race('b', '2026-04-12')]).weeks.every(w => w.race === 'a'));
  assert.deepEqual([...new Set(go(T, two.map(r => ({ ...r, main: false }))).weeks.map(w => w.race))], ['a']);
  // Beginnt der zweite Plan erst lange nach dem ersten Wettkampf, gibt es keine Erholungswochen.
  eq(go('2026-08-05', [race('a', '2026-04-12'), race('b', '2026-09-27', { start: '2026-08-03' })]).weeks[0].phase, 'build');
  // Eigene Werte und Startwert aus dem Profil.
  eq(go(T, two, null, { '2026-03-16': 3 }).weeks[1].target, 3 * 3600);
  eq(go(T, [race('a', '2026-07-26', { base: 0 })], { normal: 12 }).weeks[0].target, 12 * 3600);
});
test('Zielzeit in Tempo', () => {
  const t = P.cleanTimes({ total: 18000, swim: 2280, run: 6330, change: 390 }), p = P.paces('middle', t);
  eq(p.derived, 'ride'); eq(p.ride.sec, 9000); eq(p.ride.kmh, 36); eq(p.run.perKm, 300); eq(p.swim.per100, 120); eq(p.rest, 0);
  const open = P.paces('middle', P.cleanTimes({ total: 18000, run: 6600 })); eq(open.rest, 11400); assert.deepEqual(open.missing, ['swim', 'ride', 'change']); eq(open.derived, null);
  eq(P.paces('other', P.cleanTimes({ run: 3000 })).run.perKm, null); eq(P.cleanTimes({}), null); eq(P.paces('middle', null), null);
  assert.throws(() => P.cleanTimes({ total: 3600, run: 4000 }), /länger/); assert.throws(() => P.cleanTimes({ swim: 99999 }), /Schwimmen/);
});
test('Trainingszonen', () => {
  const z = Object.fromEntries(P.zones({ ftp: 200, runPace: 300, css: 100, lthrRun: 160, lthrRide: 150, hrMax: 190 }).map(g => [g.key, g.rows.map(x => [x.from, x.to])]));
  assert.deepEqual(z.ftp, [[null, 111], [112, 151], [152, 181], [182, 211], [212, null]]);
  assert.deepEqual(z.runPace, [[null, 388], [387, 343], [342, 319], [318, 298], [297, null]]);
  assert.deepEqual(z.css, [[null, 113], [112, 107], [106, 103], [102, 98], [97, null]]);
  assert.deepEqual(z.lthrRun, [[null, 135], [136, 143], [144, 151], [152, 159], [160, null]]);
  eq(z.hrMax, undefined); eq(P.zones({ hrMax: 190 }).length, 1); assert.deepEqual(P.zones(null), []); assert.deepEqual(P.zones({ ftp: null }), []);
});
test('Formkurve', () => {
  const first = M.addDays(T, -199), c = M.formCurve(() => 100, T, first);
  eq(c.length, 90); eq(c.at(-1).date, T); eq(c.at(-1).fatigue, 100); eq(c.at(-1).fitness, 99); eq(c.at(-1).form, -1);
  const d = M.formCurve(x => (x === first ? 420 : 0), M.addDays(first, 1), first);
  assert.deepEqual(d.map(x => [x.fitness, x.fatigue, x.form, x.early]), [[10, 60, 0, true], [10, 51, -50, true]]);
  assert.deepEqual(M.formCurve(() => 1, T, undefined), []);
});

// ---------- Anpassung an die Erholung ----------
const scales = (energy, sleep = 4, muscles = 4, calm = 4, drive = 4) => ({ energy, sleep, muscles, calm, drive });
const signs = o => M.badSigns({ days: {}, checks: {}, today: T, share: () => 1, ratioHigh: false, ...o }).map(s => s.key);
test('Anzeichen: Nachtwerte nur im Wochenschnitt', () => {
  const d = {}; for (let i = 0; i < 40; i++) d[M.addDays(T, -i)] = night(60 + (i % 3) * 2, 50 + (i % 2), 8);
  assert.deepEqual(signs({ days: d }), []);
  d[T] = night(25, 51, 8); assert.deepEqual(signs({ days: d }), []); // eine einzelne schlechte HRV reicht nicht einmal für ein Anzeichen
  for (let i = 0; i < 7; i++) d[M.addDays(T, -i)] = night(50, 55, 8);
  assert.deepEqual(signs({ days: d }), ['night']); // HRV und Ruhepuls zusammen nur eines
  eq(M.nightTrend({ [T]: night(50, 55, 8) }, T), null);
});
test('Anzeichen: Schlaf, Gefühl, Belastung', () => {
  const Y = M.addDays(T, -1);
  assert.deepEqual(signs({ share: d => (d === T ? 0.5 : 1) }), []); assert.deepEqual(signs({ share: () => 0.7 }), ['sleep']);
  assert.deepEqual(signs({ checks: { [T]: { scales: scales(4, 2) }, [Y]: { scales: scales(4, 1) } } }), ['sleep']);
  assert.deepEqual(signs({ checks: { [T]: { scales: scales(2) } } }), ['feel']); assert.deepEqual(signs({ checks: { [T]: { feel: 1 } } }), ['feel']);
  const c = { [T]: { scales: scales(3, 3, 3, 3, 3) } };
  for (let i = 1; i <= 13; i++) c[M.addDays(T, -i)] = { scales: scales(4) };
  assert.deepEqual(signs({ checks: c }), []); c[M.addDays(T, -14)] = { scales: scales(4) }; assert.deepEqual(signs({ checks: c }), ['feel']);
  c[T] = { scales: scales(4, 4, 3, 4, 3) }; assert.deepEqual(signs({ checks: c }), []);
  assert.deepEqual(signs({ ratioHigh: true }), ['load']);
});
test('Stufen', () => {
  const l = (n, c) => A.levelOf(Array(n).fill({}), c);
  assert.deepEqual([l(0), l(1), l(2), l(3), l(4)], [0, 1, 2, 3, 3]);
  eq(l(0, { health: 'weak' }), 2); eq(l(3, { health: 'weak' }), 3); eq(l(0, { sick: true }), 4); eq(l(0, { pain: { knie: 4 } }), 4); eq(l(0, { pain: { knie: 3 } }), 0);
});
const S1 = o => ({ part: 'main', sport: 'run', repeat: 1, seconds: 0, meters: 0, zone: 2, rest: 0, text: '', ...o });
const hard = { id: 'h', sport: 'run', name: 'Intervalle', dur: 3600, dist: 0, steps: [S1({ seconds: 1200, zone: 1 }), S1({ repeat: 5, seconds: 240, zone: 5, rest: 180 })] };
test('Leichtere Fassung', () => {
  const e = A.easier(hard); eq(e.dur, 3000); eq(e.steps.reduce((n, s) => n + s.seconds, 0), e.dur); assert.ok(e.steps.every(s => s.zone <= 2 && s.zone >= 1)); eq(e.sport, 'run');
  const long = { sport: 'ride', name: 'Lange Ausfahrt', dur: 10800, dist: 80000, steps: [S1({ sport: 'ride', seconds: 10800 })] };
  eq(A.easier(long).dur, 7200); eq(A.easier(long).dist, 0);
  eq(A.easier({ sport: 'run', dur: 2400, steps: [S1({ seconds: 2400 })] }), null); // kurz und locker passt schon
  const gym = A.easier({ sport: 'strength', name: 'Beine', dur: 3600, exercises: [{ name: 'Kniebeuge', sets: 3, reps: '8', reserve: 1, rest: 120 }, { name: 'Wade', sets: 1, reps: '8', reserve: null, rest: 0 }] });
  assert.deepEqual(gym.exercises.map(x => [x.sets, x.reserve]), [[2, 3], [1, 3]]); eq(gym.dur, 2400);
  const brick = A.easier({ sport: 'multi', dur: 5400, steps: [S1({ sport: 'ride', seconds: 3600, zone: 3 }), S1({ seconds: 1800, zone: 3 })] });
  assert.deepEqual(brick.steps.map(s => [s.sport, s.seconds]), [['ride', 2700], ['run', 1500]]); eq(brick.dur, 4200);
  eq(A.easier({ sport: 'run', dur: 0, dist: 10000 }).dist, 7000); eq(A.easier({ sport: 'run', dur: 0, dist: 0 }), null);
  eq(A.veryShort(hard).dur, 1800); eq(A.veryShort({ sport: 'strength' }), null);
  for (const sport of ['swim', 'ride', 'run', 'multi', 'other']) for (const min of [10, 25, 31, 47, 90, 200]) { const x = A.easier({ sport, dur: min * 60 }); assert.ok(x.dur > 0 && x.dur <= Math.max(min * 60, 600), `${sport} ${min}: ${x.dur}`); }
});
test('Verschieben nur auf passende Tage', () => {
  const days = Array.from({ length: 7 }, (_, i) => ({ date: M.addDays('2026-03-09', i), units: [], planned: [] })), today = '2026-03-10', to = (u, o = {}) => A.moveTo(u, { days, today, time: null, races: [], ...o });
  days[1].planned = [hard]; eq(to(hard), '2026-03-11');
  days[3].planned = [{ ...hard, id: 'x' }]; eq(to(hard), '2026-03-14'); // Mi und Fr liegen neben einer harten Einheit
  eq(to(hard, { races: [{ date: '2026-03-15' }] }), null);
  days[3].planned = [];
  const time = { days: Array.from({ length: 7 }, (_, i) => ({ min: i === 3 ? 30 : 0, rest: i === 2, swim: i === 4, double: false })) };
  eq(to(hard, { time }), '2026-03-13'); eq(to({ ...hard, sport: 'swim' }, { time }), '2026-03-13');
  days[4].planned = [{ id: 'e', sport: 'run', dur: 1800 }]; eq(to({ ...hard, sport: 'swim' }, { time }), null);
  eq(A.moveTo(hard, { days, today: '2026-03-15', time: null, races: [] }), null);
});
test('Original bleibt über mehrere Änderungen erhalten', () => {
  const p = { ...hard, date: T, note: 'n', id: 'h', ai: true, created: 5 }, how = { today: T, level: 2, reasons: ['Grund'], at: 1 };
  const a = A.applyOption(p, { action: 'light', unit: A.easier(p) }, how), b = A.applyOption(a, { action: 'rest' }, { ...how, level: 3 });
  eq(a.orig.name, 'Intervalle'); eq(a.id, 'h'); eq(a.ai, true); eq(a.date, T); eq(b.off, true); assert.deepEqual(b.orig, a.orig);
  assert.deepEqual(A.restore(b, T), p); assert.deepEqual(A.restore(A.applyOption(p, { action: 'keep' }, how), T), p);
  const m = A.applyOption(p, { action: 'move', date: M.addDays(T, 2) }, how); eq(m.date, M.addDays(T, 2)); eq(A.restore(m, M.addDays(T, 1)).date, M.addDays(T, 2)); eq(A.restore(m, T).date, T);
});

// ---------- Trainingsanalyse ----------
const Zs = (easy, hard) => [easy * 60, 0, hard * 60, 0, 0];
const done = (o = {}) => ({ sport: 'run', dur: 3600, dist: 10000, split: { sec: 3600, hard: 0 }, rpe: null, ...o });
const easyRun = { id: 'e', sport: 'run', dur: 3600, dist: 0, steps: [S1({ seconds: 3600 })] };
test('Locker und intensiv nach Puls', () => {
  assert.deepEqual(Y.split({ dur: 3600, zones: Zs(40, 10) }), { sec: 3600, hard: 600 }); // Rest unter Zone 1 ist locker
  eq(Y.split({ dur: 3600, zones: Zs(20, 5) }), null); eq(Y.split({ dur: 3600 }), null); eq(Y.split({ dur: 0, zones: Zs(1, 1) }), null);
  eq(Y.split({ dur: 3000, zones: Zs(50, 5) }).sec, 3300);
});
test('Geplant gegen trainiert', () => {
  const c = (p, ...u) => Y.compare({ ...easyRun, ...p }, u.length ? u : [done()]), t = min => c({}, done({ dur: min * 60 })).time;
  assert.deepEqual([t(35), t(36), t(47), t(48), t(60), t(75), t(76)], ['muchless', 'less', 'less', 'ok', 'ok', 'ok', 'more']);
  const e = hardSec => c({}, done({ split: { sec: 3600, hard: hardSec } })).effort; assert.deepEqual([e(0), e(720), e(756)], ['ok', 'ok', 'harder']);
  const none = c({ dur: 0, dist: 0, steps: undefined }); assert.deepEqual([none.time, none.effort, none.by], [null, null, null]);
  eq(c({ dur: 0, dist: 10000 }).by, 'dist'); eq(c({}, done({ split: null })).effort, null);
  const iv = seconds => c({ steps: [S1({ seconds: 1200 }), S1({ repeat: 1200 / seconds, seconds, zone: 5 })] }); eq(iv(60).effort, 'lag'); eq(iv(600).effort, 'easier');
  eq(c({}, done({ rpe: 7 })).felt, true); eq(c({}, done({ rpe: 6 })).felt, false); eq(c({ steps: undefined }, done({ rpe: 9 })).felt, false);
  const brick = Y.compare({ id: 'b', sport: 'multi', dur: 7200, steps: [S1({ sport: 'ride', seconds: 5400 }), S1({ seconds: 1800 })] }, [done({ sport: 'ride', dur: 5400, split: { sec: 5400, hard: 0 } }), done({ dur: 1800, split: { sec: 1800, hard: 0 } })]);
  assert.deepEqual([brick.time, brick.effort, brick.dur], ['ok', 'ok', 7200]);
  eq(Y.compare({ id: 'g', sport: 'strength', dur: 3600 }, [done({ sport: 'strength' })]).effort, null);
});
const week = (monday, units, planned = []) => ({ monday, days: Array.from({ length: 7 }, (_, i) => ({ date: M.addDays(monday, i), units: i === 1 ? units : [], planned: i === 1 ? planned : [] })) });
test('Wochenbilanz und Hinweise', () => {
  const run = (sec, hard) => done({ dur: sec, split: { sec, hard } }), today = '2026-03-10', W = i => M.addDays('2026-03-09', -7 * i);
  const cal = [week(W(1), [run(9000, 3000), done({ sport: 'swim', dur: 1800, split: null }), done({ sport: 'strength', split: null })]), week(W(0), [], [{ ...easyRun }, { ...easyRun, id: 'x', off: true, steps: [S1({ seconds: 999, zone: 5 })] }]), week(M.addDays(W(0), 7), [run(1, 1)])];
  const b = Y.balance(cal, today); eq(b.length, 2); assert.deepEqual([b[0].easy, b[0].sec, b[0].noPulse, b[0].sports], [67, 9000, 1800, { run: 67 }]); assert.deepEqual([b[1].easy, b[1].plan], [null, 100]);
  const full = i => week(W(i), [run(18000, 6000)]), hints = (cal, o = {}) => Y.analysisHints({ cal, weeks: Y.balance(cal, today), style: '8020', today, ...o });
  eq(hints([full(2), full(1), full(0)]).length, 1); eq(hints([full(2), full(1)], { style: '' }).length, 0); eq(hints([full(1), full(0)]).length, 0); // eine ganze Woche reicht nicht
  eq(hints([full(2), full(1)], { season: { weeks: [{ monday: W(1), phase: 'taper' }] } }).length, 0); eq(hints([full(2), full(1)], { races: [{ date: M.addDays(W(1), 6) }] }).length, 0);
  eq(hints([full(2), full(1)], { gaps: [{ sport: 'ride' }] }).length, 0);
  const hot = (n, ok, gaps = []) => { const u = [...Array(n).fill('harder'), ...Array(ok).fill('ok')].map(effort => done({ check: { easyPlan: true, effort } })); return hints([week(W(1), u)], { style: '', gaps }); };
  assert.match(hot(3, 3)[0], /3 von 6/); eq(hot(3, 4).length, 0); eq(hot(2, 0).length, 0); eq(hot(5, 0, [{ sport: 'run' }]).length, 0); eq(hot(5, 0, [{ sport: 'all' }]).length, 0); eq(hot(5, 0, [{ sport: 'ride' }]).length, 1);
});
test('Formverlauf bei gleichem Puls', () => {
  const act = (ago, avgHr, speed, o = {}) => ({ date: M.addDays(T, -ago), type: 'running', dur: 3600, dist: Math.round(speed * 3600), avgHr, zones: Zs(60, 0), up: null, ...o });
  const run = l => Y.progress({ acts: { x: l }, rest: 50, today: T });
  const l = [35, 40, 45].map(d => act(d, 140, 2.7)).concat([1, 5, 10].map(d => act(d, 140, 2.835)));
  const p = run(l)[0]; assert.deepEqual([p.ref, p.now, p.before, p.change, p.trend, p.weeks.length], [140, 353, 370, 5, 'better', 12]);
  // Höherer Puls bei gleichem Tempo ist kein Fortschritt, sondern das Gegenteil
  eq(run([35, 40, 45].map(d => act(d, 135, 2.7)).concat([1, 5, 10].map(d => act(d, 145, 2.7))))[0].trend, 'worse');
  eq(run(l.slice(0, 4))[0].trend, null); eq(run(l.slice(0, 2)).length, 0); eq(Y.progress({ acts: { x: l }, rest: null, today: T }).length, 0);
  for (const o of [{ type: 'treadmill_running' }, { type: 'trail_running' }, { dur: 1500 }, { up: 300 }, { zones: Zs(40, 20) }, { zones: [] }, { avgHr: null }]) eq(run(l.map(a => ({ ...a, ...o }))).length, 0, JSON.stringify(o));
  eq(Y.progress({ acts: { x: l }, rest: 50, today: T, races: l.map(a => ({ date: a.date })) }).length, 0);
  const ride = run(l.map((a, i) => ({ ...a, type: 'road_biking', watts: i < 3 ? 180 : 170 })))[0]; assert.deepEqual([ride.sport, ride.now, ride.before, ride.trend], ['ride', 170, 180, 'worse']);
});
test('Gewohnheiten erst ab je fünf Nächten', () => {
  const run = (yes, no, old = 0) => {
    const checks = {}; let i = 0; const add = c => { checks[M.addDays(T, -i++)] = c; };
    for (let k = 0; k < yes; k++) add({ alc: true, yesterday: ['late'] }); for (let k = 0; k < no; k++) add({ alc: false, yesterday: [] }); for (let k = 0; k < old; k++) add({ alc: false });
    return Y.habits({ checks, keys: ['late', 'nap'], night: d => (checks[d].alc ? { sleep: 24000, hrv: 45 } : { sleep: 27000, hrv: 50 }) });
  };
  assert.deepEqual(run(5, 5), [{ key: 'alc', n: 5, without: 5, sleep: -50, hrv: -10 }, { key: 'late', n: 5, without: 5, sleep: -50, hrv: -10 }]);
  eq(run(4, 9)[0].sleep, null); assert.deepEqual(run(5, 0, 5).map(h => [h.key, h.without, h.sleep]), [['alc', 5, -50], ['late', 0, null]]); assert.deepEqual(run(0, 9), []);
  assert.deepEqual(Y.habits({ checks: { [T]: { alc: true } }, keys: [], night: () => null }), []);
});
await testAsync('Originaldatei: Sekunden je Puls', async () => {
  const run = [[0, 120], [1, 120], [2, 121], [10, 121], [200, 140], [201, null], [211, 141]], want = { 120: 2, 121: 9, 140: 1, 141: 1 };
  for (const o of [{}, { stored: true }, { big: true }]) assert.deepEqual(await readPulse(fitZip(run, o)), want, JSON.stringify(o));
  const dense = Array.from({ length: 100 }, (_, i) => [i, i < 50 ? 120 : 150]); assert.deepEqual(await readPulse(fitZip(dense, { short: true })), { 120: 50, 150: 50 }); // kurze Zeitangaben
  assert.deepEqual(await readPulse(fitZip([[0, null], [1, 5]])), {});
  for (const f of [new ArrayBuffer(0), new ArrayBuffer(50), fitZip(run, { name: 'x.gpx' }), fitZip(run, { cut: 20 })]) await assert.rejects(readPulse(f), e => e.kind === 'file');
});
test('Pulswerte nach dem Profil teilen', () => {
  const today = '2026-03-10';
  const zones = [{ key: 'lthrRun', rows: [{}, {}, { from: 141 }] }, { key: 'lthrRide', rows: [{}, {}, { from: 130 }] }], a = (type, o = {}) => ({ id: '1', date: today, type, dur: 1000, zones: [0, 0, 1000, 0, 0], ...o });
  const sec = { 129: 200, 135: 500, 141: 300 }, f = Y.splitter({ [`${today}:1`]: { sec } }, zones);
  assert.deepEqual(f(a('running')), { sec: 1000, hard: 300, own: true }); assert.deepEqual(f(a('road_biking')).hard, 800); assert.deepEqual(f(a('lap_swimming')).hard, 800);
  assert.deepEqual(f(a('strength_training')), { sec: 1000, hard: 1000 }); assert.deepEqual(f(a('running', { id: '2' })), { sec: 1000, hard: 1000 }); assert.deepEqual(f(a('running', { dur: 5000, zones: [] })), null); assert.deepEqual(Y.splitter({ [`${today}:1`]: { sec } }, [])(a('running')).own, undefined);
});
test('Pulszonen der Uhr gegen Profil', () => {
  const zones = [{ key: 'lthrRun', rows: [{}, {}, { from: 150 }] }, { key: 'lthrRide', rows: [{}, {}, { from: 143 }] }], z = f => Y.zoneGap({ floors: [95, 114, f, 152, 171] }, zones);
  assert.deepEqual(z(145), [{ sport: 'run', watch: 145, own: 150 }]); eq(z(147).length, 0); assert.deepEqual(Y.zoneGap(null, zones), []); assert.deepEqual(Y.zoneGap({ max: 180 }, zones), []);
  const read = o => readZones([{ sport: 'DEFAULT', maxHeartRateUsed: 188, ...o }]); assert.deepEqual(read({ zone1Floor: 94, zone2Floor: 113, zone3Floor: 132, zone4Floor: 150, zone5Floor: 169 }).floors, [94, 113, 132, 150, 169]);
  eq(read({ zone1Floor: 94, zone2Floor: 90, zone3Floor: 132, zone4Floor: 150, zone5Floor: 169 }).floors, undefined); eq(read({}).floors, undefined);
  eq(readActs([{ activityId: 1, startTimeLocal: '2026-03-01 10:00:00', elevationGain: 120.4 }])['2026-03-01'][0].up, 120);
});
console.log(`Rechenmodell: ${ok} Prüfungen bestanden${process.exitCode ? ', es gibt FEHLER' : ''}`);
