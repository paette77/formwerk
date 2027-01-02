// Start: node test/model.test.js  –  alle Daten sind erfunden.
import * as A from '../src/adapt.js';
import * as L from '../src/load.js';
import * as Y from '../src/analysis.js';
import { review } from '../src/review.js';
import * as I from '../src/imported.js';
import { deflateRawSync } from 'node:zlib';
import * as TP from '../../app/tpimport.js';
import { readFile } from '../src/fit.js';
import * as D from '../src/detail.js';
import * as W from '../src/swim.js';
import { withTargets } from '../src/session.js';
import { zones as profileZones } from '../src/profile.js';
import { fitZip, poolSwim, loop } from './helpers.js';
import { normActivities as readActs, normZones as readZones } from '../src/normalize.js';
import { addDays } from '../src/model.js';
import { progress, spans } from '../src/longterm.js';
import * as K from '../../app/kraft/logic.js';
import { estimateMinutes, weakSpots } from '../../app/kraft/plan.js';
import { EXERCISES, byId } from '../../app/kraft/data.js';
import { mergeSetup } from '../src/strength.js';
import { TAU } from '../src/model.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('App und Server haben dieselbe Versionsnummer', () => {
  const of = p => /^const VERSION = '([\d.]+)'/m.exec(readFileSync(new URL(p, import.meta.url), 'utf8'))?.[1];
  assert.ok(of('../src/index.js')); eq(of('../src/index.js'), of('../../app/app.js'));
});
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
  const late = { ...s, id: 'b', start: end + 4 * HMS, end: end + 5 * HMS }; // je eine am Tag gehört zusammen, bei mehreren zählt der Abstand
  eq(M.muscleFatigue({ acts, sessions: [late], tz: TZ, now: end }).chest, 0);
  eq(r(M.muscleFatigue({ acts, sessions: [late, { ...late, id: 'c' }], tz: TZ, now: end }).chest), 44);
});
test('Uhr und Krafttraining zusammenfügen', () => {
  const at = t => M.localToUtc(T, t, TZ), act = (id, time, type = 'strength_training', min = 60) => ({ id, date: T, time, type, dur: min * 60, name: 'Uhr', avgHr: 120 }), ses = (id, from, to, more) => ({ id, date: T, start: at(from), end: at(to), name: 'App ' + id, exercises: [], ...more });
  const pairs = (list, sessions) => { const { of, done } = M.strengthPairs(list, sessions, TZ); return [[...of].map(([a, s]) => a + s.id).sort(), [...done].sort()]; };
  assert.deepEqual(pairs([act('1', '10:00')], [ses('a', '10:05', '11:02')]), [['1a'], ['a']]);
  assert.deepEqual(pairs([act('1', '10:00')], [ses('a', '18:00', '19:00')]), [['1a'], ['a']]); // je genau eine am Tag
  assert.deepEqual(pairs([act('1', '10:00')], [ses('a', '18:00', '18:10', { quick: true })]), [[], []]); // Quick Session am Abend ist ein eigenes Training
  assert.deepEqual(pairs([act('1', '10:00')], [ses('a', '10:00', '11:00', { apart: true })]), [[], []]); // vom Nutzer getrennt
  for (const t of ['running', 'cycling', 'walking', 'indoor_cardio']) assert.deepEqual(pairs([act('1', '10:00', t)], [ses('a', '10:00', '11:00')]), [[], []]);
  assert.deepEqual(pairs([act('1', '10:00'), act('2', '16:00')], [ses('a', '16:05', '17:00'), ses('b', '10:05', '11:00')]), [['1b', '2a'], ['a', 'b']]);
  assert.deepEqual(pairs([act('1', '10:00')], [ses('a', '10:00', '11:00'), ses('b', '11:30', '12:30')]), [['1a'], ['a']]); // die zweite bleibt sichtbar
  assert.deepEqual(pairs([act('1', '10:00', undefined, 20), act('2', '10:25', undefined, 35)], [ses('a', '10:00', '11:00')]), [['1a', '2a'], ['a']]);
  const acts = { [T]: [act('1', '10:00')] }, sessions = [ses('a', '10:05', '11:00')], day = M.calendar({ acts, sessions, today: T, tz: TZ }).flatMap(w => w.days).find(d => d.date === T);
  assert.deepEqual(day.units.map(u => [u.id, u.log, u.sport, u.name, u.time, u.dur, u.avgHr]), [['g1', 'a', 'strength', 'App a', '10:00', 3600, 120]]);
  eq(M.dayTrimp(T, { days: {}, acts, sessions, hr: {}, tz: TZ }), M.dayTrimp(T, { days: {}, acts, sessions: [], hr: {}, tz: TZ })); // zählt nicht doppelt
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
test('Teilnacht: Schlaf zählt nicht', () => { const x = rec(night(60, 52, 4, 80, { noMeasureMin: 120 })); eq(x.partial, true); eq(x.parts.length, 2); eq(x.score, 72); assert.match(x.text, /zählt heute nicht mit/);
  const own = rec(night(60, 52, 4, 80, { noMeasureMin: 120 }), 20, { [T]: { sleepEst: { h: 7.5, q: 'gut' } } }); eq(own.parts.length, 3); assert.match(own.text, /deine eigene Angabe/); assert.doesNotMatch(own.text, /nicht mit/); });
test('Schlafbedarf begrenzt', () => {
  const d = {}; for (let i = 1; i <= 6; i++) d[M.addDays(T, -i)] = night(60, 50, 5);
  eq(M.baseline(d, T).need, 7 * H); delete d[M.addDays(T, -1)]; delete d[M.addDays(T, -2)]; eq(M.baseline(d, T).need, 8 * H);
});

const groups = M.muscleGroups(M.muscleFatigue({ tz: TZ, now: 0 }), null);
const R = o => M.recommend({ rec: { color: 'green' }, groups, sleepShare: 1, daysSinceStrength: 3, hoursSinceStrength: 72, week: { done: 0, goal: 2 }, ...o });
const yellow = { color: 'yellow' }, red = { color: 'red' };
test('Kraft-Empfehlung folgt den Anzeichen und dem Wettkampf', () => {
  eq(R({ signLevel: 1 }).title, 'Kraft voll'); eq(R({ signLevel: 2 }).title, 'Kraft leicht'); assert.match(R({ signLevel: 2 }).text, /zwei Anzeichen/); eq(R({ signLevel: 3 }).level, 'pause');
  eq(R({ signLevel: 2, check: { feel: 3, sore: {}, pain: {} } }).level, 'light'); eq(R({ signLevel: 2, daysSinceStrength: 12 }).level, 'return');
  assert.doesNotMatch(R({ signLevel: 2, check: { health: 'weak', sore: {}, pain: {} } }).text, /zwei Anzeichen/);
  eq(R({ raceIn: 5 }).level, 'full'); eq(R({ raceIn: 4 }).level, 'pause'); assert.match(R({ raceIn: 1 }).text, /morgen/); assert.match(R({ raceIn: 0 }).text, /Heute ist dein Wettkampf/); eq(R({ raceIn: null }).level, 'full');
  const of = prio => M.buildSummary({ races: [{ id: 'r', name: 'x', date: M.addDays(T, 2), type: 'sprint', prio }], now: M.localToUtc(T, '09:00', TZ), tz: TZ }).recommendation.title;
  eq(of('A'), 'Pause vor dem Wettkampf'); eq(of('B'), 'Pause vor dem Wettkampf'); assert.notEqual(of('C'), 'Pause vor dem Wettkampf');
});
test('Ring Erholung: Morgenwert, nur Training senkt ihn', () => {
  const r = { status: 'ok', score: 80 }, f = (t, x = r) => M.recoveryNow(x, t), of = l => -220 * Math.log(1 - l / 100);
  assert.deepEqual(f(of(50)), { score: 64, color: 'yellow', load: 50, minus: 20 }); eq(f(0), null); eq(f(50, { score: null }), null); eq(f(1e5).score, 48); eq(f(of(50), { status: 'estimated', score: 60 }).score, 48);
  let last = 100; for (const l of [10, 30, 60, 90]) { const n = f(of(l)).score; assert.ok(n < last); last = n; }
  const d = history(); d[T] = night(60, 52, 7, 80, { steps: 25000, bbHigh: 80, bbNow: 10 }); const run = acts => M.buildSummary({ days: d, acts, now: M.localToUtc(T, '20:00', TZ), tz: TZ }).recovery;
  eq(run({}).now, null); const x = run({ [T]: [{ id: '1', date: T, time: '10:00', type: 'running', dur: 3600, zones: [600, 3000, 0, 0, 0] }] }); assert.ok(x.now.score < x.score); eq(x.score, run({}).score); // Schritte und Body Battery zählen nicht
});
test('Ring Schlaf', () => {
  const base = M.baseline(history(), T), f = (day, est) => { const x = M.sleepRing({ day, base, est }); return [x.pct, x.state, x.own]; };
  assert.deepEqual([8, 7.2, 7, 6, 5.9, 9].map(h => f(night(60, 52, h))), [[100, 'enough', false], [90, 'enough', false], [88, 'short', false], [75, 'short', false], [74, 'low', false], [113, 'enough', false]]);
  assert.deepEqual(f(undefined), [null, null, false]); assert.deepEqual(f(undefined, { h: 6, q: 'okay' }), [75, 'short', true]);
  const part = night(60, 52, 4, 80, { noMeasureMin: 200 }); assert.deepEqual(f(part), [null, null, false]); assert.deepEqual(f(part, { h: 8, q: 'gut' }), [100, 'enough', true]);
  assert.deepEqual(f(night(60, 52, 8), { h: 4, q: 'gut' }), [100, 'enough', false]); // gemessen geht vor
});
test('Kraft-Pause nur durch Kraft oder Morgen-Check', () => {
  const now = M.localToUtc(T, '07:00', TZ), y = M.addDays(T, -1), end = M.localToUtc(y, '08:00', TZ);
  const long = { id: 1, date: y, time: '12:00', type: 'cycling', dur: 5 * H, zones: [0, 0, 5 * H, 0, 0] };
  const lift = n => [{ id: 'a', date: y, start: end - HMS, end, exercises: [{ muscles: { primary: ['quads', 'glutes'], secondary: [] }, sets: Array(n).fill({ rir: 1 }) }] }];
  const go = (sessions, acts, check) => M.buildSummary({ days: { ...history(), [T]: night(65, 50) }, acts, sessions, checks: check ? { [T]: { sore: {}, pain: {}, ...check } } : {}, now, tz: TZ });
  const ride = go(lift(1), { [y]: [long] });
  assert.ok(ride.muscles.filter(m => m.state === 'tired').length >= 2); assert.notEqual(ride.recommendation.title, 'Kraft-Pause'); // Rad allein ermüdet, löst aber keine Pause aus
  eq(go(lift(8), {}).recommendation.title, 'Kraft-Pause');
  eq(go(lift(1), {}, { sore: { vorn: 4, hinten: 4 } }).recommendation.title, 'Kraft-Pause');
  eq(ride.recovery.score, go([], {}).recovery.score); eq('muscle' in ride, false);
});
test('Empfehlung Reihenfolge', () => {
  eq(R({ check: { sick: true }, strengthToday: true }).title, 'Krank – Pause');
  eq(R({ check: { pain: { knie: 4 } } }).title, 'Pause');
  eq(R({ strengthToday: true, rec: red }).title, 'Kraft erledigt');
  eq(R({ rec: red, check: { feel: 3 } }).title, 'Pause');
  eq(R({}).title, 'Kraft voll'); eq(R({ rec: yellow }).title, 'Kraft leicht');
  eq(R({ rec: {}, sleepShare: 0.8 }).level, 'full'); eq(R({ rec: {}, sleepShare: 0.79 }).level, 'light');
  eq(R({ sleepShare: 0.59 }).level, 'light'); eq(R({ sleepShare: 0.7, prevShares: [1, 0.7] }).level, 'light');
  const one = R({ sleepShare: 0.7, prevShares: [1, 1] }); eq(one.level, 'full'); eq(one.notes.length, 1);
  eq(R({ ratioHigh: true }).level, 'full'); // viel Belastung ist seit 1.21 kein Zeichen schlechter Erholung mehr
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
  assert.deepEqual(M.bedtime(d, T, 8 * H, TZ), { bed: '22:00', full: null, wake: '06:30', weekend: false });
  eq(M.bedtime(d, '2026-03-13', 8 * H, TZ).bed, '00:00');
  const at = h => { for (const k of Object.keys(d)) d[k].sleep.start = d[k].sleep.end - h * HMS; return M.bedtime(d, T, 8 * H, TZ); };
  let b = at(6); assert.deepEqual([b.bed, b.full], ['00:00', '22:00']); b = at(8); assert.deepEqual([b.bed, b.full], ['22:00', null]); b = at(7); assert.deepEqual([b.bed, b.full], ['23:00', '22:00']); b = at(8 - 5 / 60); assert.deepEqual([b.bed, b.full], ['22:00', null]); b = at(10); eq(b.bed, '22:00'); // höchstens 30 Minuten früher als üblich
  eq(M.sleepAverage(() => ({ sleep: 7 * H }), T).sec, 7 * H); eq(M.sleepAverage(k => (k > M.addDays(T, -3) ? { sleep: 7 * H } : null), T), null);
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
test('A-, B- und C-Wettkämpfe', () => {
  const race = (id, days, prio, over = {}) => ({ id, date: M.addDays(T, days), type: 'middle', name: id, peak: 12, base: 8, start: M.mondayOf(T), prio, main: prio === 'A', ...over }), cal = M.calendar({ today: T, tz: TZ });
  const go = (...races) => M.season({ races, cal, today: T }), h = s => s.weeks.map(w => w.target), a = race('a', 84, 'A'), z = race('z', 160, 'A'), plain = go(a, z);
  assert.deepEqual([plain.main, [...new Set(plain.weeks.map(w => w.race))].join()], ['a', 'a,z']);
  // C ändert nichts, B macht nur seine Woche leichter und ersetzt eine Entlastung direkt daneben
  assert.deepEqual(h(go(a, z, race('c', 20, 'C'))), h(plain));
  const b = go(a, z, race('b', 41, 'B')), i = plain.weeks.findIndex(w => w.monday === M.mondayOf(M.addDays(T, 41)));
  assert.ok(b.weeks[i].target < plain.weeks[i].target || plain.weeks[i].easy); eq(b.weeks[i].b, 'b'); eq(b.weeks.filter(w => w.b).length, 1);
  for (let d = 6; d < 180; d += 7) { const s = go(a, z, race('b', d, 'B')); s.weeks.forEach((w, n) => { const v = s.weeks[n + 1]; if (w.b || v?.b) assert.ok(!(w.easy && v?.easy && v.phase !== 'recover' && w.phase !== 'recover'), 'zwei leichte Wochen: ' + d); }); }
  for (const d of [75, 84, 90, 160]) { const s = go(a, z, race('b', d, 'B')); assert.deepEqual(h(s), h(plain)); eq(s.weeks.some(w => w.b), false); } // Tapering, Wettkampfwoche, Erholung
  assert.deepEqual(h(go(a, z, race('b', 27, 'B', { start: M.addDays(M.mondayOf(T), 70) }))), h(plain)); // Vergangenes verschiebt sich nicht
  // Ohne A läuft der Plan auf den nächsten zu. Ältere Einträge kennen nur „main“.
  eq(go(race('b', 60, 'B'), race('c', 90, 'C')).main, 'b');
  assert.deepEqual([{ main: true }, { main: false }, {}, { main: false, prio: 'B' }].map(M.prioOf), ['A', 'C', 'C', 'B']);
  assert.deepEqual(go(race('x', 84, undefined, { main: false }), z).weeks.at(-1).race, 'z');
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
test('Eigene Trainingsbereiche', () => {
  const areas = b => P.mergeProfile({}, { areas: b }, T).areas, row = (name, from, level) => ({ name, from, level }), g = (perf, a, key) => P.zones(perf, areas(a)).find(z => z.key === key);
  const seven = { name: 'Test', basis: 'thr', rows: [row('R', 5, 1), row('G', 56, 2), row('T', 76, 3), row('S', 91, 4), row('V', 106, 5), row('A', 121, 5), row('N', 151, 5)] };
  const f = g({ ftp: 200 }, { ftp: seven }, 'ftp'); eq(f.own.rows.length, 7); assert.deepEqual(f.own.rows[5], { name: 'A', level: 5, from: 242, to: 301 });
  assert.deepEqual(f.rows.map(r => r.from), [null, 112, 152, 182, 212]); // dieselben Stufen wie die Richtwerte
  assert.deepEqual(P.levelRange(f, 5), { from: 212, to: null, label: 'V bis N' }); eq(P.levelRange(f, 4).label, 'S');
  // Drei Bereiche: Stufe 1 und 4 fehlen und bekommen nie Zeit.
  const three = { basis: 'abs', rows: [row('I', null, 2), row('II', 145, 3), row('III', 165, 5)] }, h = g(null, { lthrRun: three }, 'lthrRun');
  assert.deepEqual(h.rows.map(r => r.from), [null, null, 145, 165, 165]); eq(P.levelRange(h, 1).label, 'I'); eq(P.levelRange(h, 4).label, 'II');
  const low = g(null, { lthrRun: { basis: 'abs', rows: [row('I', null, 1), row('II', 145, 3)] } }, 'lthrRun'); eq(low.rows[4].from, 9999);
  // Pace: Prozent vom Tempo, mehr ist schneller. Feste Werte fallen.
  assert.deepEqual(g({ runPace: 300 }, { runPace: { basis: 'thr', rows: [row('L', null, 2), row('M', 90, 3), row('H', 100, 5)] } }, 'runPace').own.rows.map(r => [r.from, r.to]), [[null, 334], [333, 301], [300, null]]);
  eq(P.areaOf(g({ runPace: 300 }, { runPace: { basis: 'thr', rows: [row('L', null, 2), row('H', 100, 5)] } }, 'runPace'), 299), 1);
  eq(g({ hrMax: 190 }, { lthrRide: { basis: 'max', rows: [row('L', null, 2), row('H', 80, 4)] } }, 'lthrRide').own.rows[1].from, 152); eq(P.zones({}, areas({ ftp: seven })).length, 0);
  const bad = (rows, re, basis = 'thr', key = 'ftp') => assert.throws(() => areas({ [key]: { basis, rows } }), re);
  bad([row('A', null, 1)], /2 bis 10/); bad([row('A', null, 1), row('', 80, 4)], /Namen/); bad([row('A', null, 1), row('B', 80, 3), row('C', 80, 4)], /höher beginnen/); bad([row('A', null, 2), row('B', 80, 1)], /leichter/); bad([row('A', null, 1), row('B', 80, 2)], /Der erste Bereich/); bad([row('A', null, 3), row('B', 80, 4)], /Der erste Bereich/); bad([row('A', null, 1), row('B', 'x', 4)], /Beginn von Bereich 2/); bad([row('A', null, 1), row('B', 80, 4)], /worauf/, 'max'); bad([row('A', null, 1), row('B', 300, 3), row('C', 320, 4)], /schneller/, 'abs', 'runPace');
  const both = P.mergeProfile({ areas: areas({ ftp: seven }) }, { areas: { lthrRun: three } }, T); assert.deepEqual(Object.keys(both.areas), ['ftp', 'lthrRun']); assert.deepEqual(Object.keys(P.mergeProfile(both, { areas: { ftp: null } }, T).areas), ['lthrRun']);
});
test('Bereiche mit Anfang, Ende und Überschneidung', () => {
  const areas = (b, perf) => P.mergeProfile({}, { areas: b, ...(perf ? { perf } : {}) }, T), row = (name, from, to, level, extra) => ({ name, from, to, level, extra });
  const rows = [row('RE', 80, 100, 1), row('GA1', 100, 150, 2), row('FM', 110, 120, 1, true), row('GA2', 151, 180, 3), row('K3', 170, 195, 1, true), row('EB', 181, 210, 4), row('SB', 210, 300, 5)], a = areas({ ftp: { basis: 'abs', rows } }).areas, g = P.zones(null, a)[0];
  assert.deepEqual(a.ftp.rows.map(r => r.level), [1, 2, 2, 3, 4, 4, 5]); // Zusatzbereiche: Stufe aus der Mitte
  assert.deepEqual(g.rows.map(r => r.from), [null, 100, 151, 181, 210]); assert.deepEqual([g.own.rows[4].from, g.own.rows[4].to], [170, 195]);
  eq(P.areaOf(g, 115), 1); eq(P.areaOf(g, 60), 0); eq(P.areaOf(g, 185), 5); assert.deepEqual(P.levelRange(g, 4), { from: 181, to: 210, label: 'EB' });
  assert.deepEqual(P.countRows(g.own.rows).map(r => [r.from, r.to]), [[null, 100], [100, 150], [151, 180], [181, 210], [210, null]]);
  const h = P.zones({ hrMax: 190, hrRest: 50 }, areas({ lthrRun: { basis: 'hrr', method: 'three', rows: [row('L', null, null, 2), row('M', 75, null, 3), row('H', 82, null, 5)] } }).areas).find(z => z.key === 'lthrRun'); assert.deepEqual(h.own.rows.map(r => r.from), [null, 155, 165]);
  eq(P.zones({ hrMax: 190 }, areas({ lthrRun: { basis: 'hrr', rows: [row('L', null, null, 2), row('H', 82, null, 5)] } }).areas).some(z => z.key === 'lthrRun'), false);
  const bad = (rows, re, basis = 'abs') => assert.throws(() => areas({ ftp: { basis, rows } }), re);
  bad([row('A', 100, 90, 1), row('B', 120, null, 3)], /höher enden/); bad([row('A', null, 90, 1), row('B', 120, null, 3), row('C', 100, null, 1, true)], /braucht deshalb ein Ende/); bad([row('A', null, 90, 1), row('B', 120, 130, 3, true)], /Mindestens 2/); bad([row('A', null, null, 2), row('B', 80, null, 3)], /worauf/, 'hrr');
});
test('Formkurve', () => {
  const first = M.addDays(T, -199), c = M.formCurve(() => 100, T, first);
  eq(c.length, 90); eq(c.at(-1).date, T); eq(c.at(-1).fatigue, 100); eq(c.at(-1).fitness, 100); eq(c.at(-1).form, 0);
  const d = M.formCurve(x => (x === first ? 420 : 0), M.addDays(first, 1), first);
  assert.deepEqual(d.map(x => [x.fitness, x.fatigue, x.form, x.early]), [[215, 240, 0, true], [210, 206, -25, true]]); // Start beim Schnitt 210
  const same = M.formCurve(() => 100, T, M.addDays(T, -124)); assert.ok(same.every(x => x.fitness === 100 && x.fatigue === 100 && x.form === 0)); // gleiches Training, gleiche Fitness
  eq(M.formCurve(() => 60, T, T)[0].fitness, 60);
  assert.deepEqual(M.formCurve(() => 1, T, undefined), []);
});

// ---------- Anpassung an die Erholung ----------
const scales = (energy, sleep = 4, muscles = 4, calm = 4, drive = 4) => ({ energy, sleep, muscles, calm, drive });
const signs = o => M.badSigns({ days: {}, checks: {}, today: T, share: () => 1, ...o }).map(s => s.key);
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
  assert.deepEqual(signs({ ratioHigh: true }), []);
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
test('Wochenrückblick: Zeiten, Schnitt der Nächte, Sätze', () => {
  const today = '2026-03-11', W = i => M.addDays('2026-03-09', -7 * i), P = (id, o = {}) => ({ id, sport: 'run', dur: 3600, ...o }); // Mittwoch, erfundene Werte
  const U = (o, plan, check = {}) => ({ sport: 'run', dur: 3600, dist: 0, split: { sec: o.dur || 3600, hard: 0, own: true }, ...o, ...(plan ? { plan, check: { time: 'ok', effort: 'ok', easyPlan: true, ...check } } : {}) });
  const make = (last, planned = [], o = {}) => {
    const cal = [...(o.before || [1, 1, 1]).map((h, i) => week(W(4 - i), h ? [U({ dur: h * 3600 })] : [])), week(W(1), last, planned), week(W(0), o.now || [], o.left || [])];
    return review({ cal, weeks: Y.balance(cal, today), style: '8020', goals: { strengthGoal: 2, rideGoal: 3, stepGoal: 8000 }, today, days: o.days || {}, strengthDates: new Set(o.strength || []), nights: o.nights || (() => null), races: o.races, season: o.season, gaps: o.gaps });
  };
  // Zeiten, Schritte ohne heute, noch Geplantes ohne Ausgesetztes
  const r = make([U({}, P('a')), U({ sport: 'ride', dur: 7200 }, P('b', { sport: 'ride', dur: 9000 })), U({ sport: 'yoga', dur: 600, split: null })], [P('c', { sport: 'swim', missed: true }), P('x', { off: true })],
    { now: [U({ dur: 1800 })], left: [P('l', { missed: false }), P('m', { dur: 0 }), P('n', { off: true })], strength: ['2026-03-03', '2026-03-10'], days: { '2026-03-09': { steps: 6000 }, '2026-03-10': { steps: 9000 }, '2026-03-11': { steps: 1 } } });
  assert.deepEqual(r.last.total, { dur: 11400, plan: 16200 }); assert.deepEqual(r.last.sports.map(s => [s.sport, s.dur, s.plan]), [['swim', 0, 3600], ['ride', 7200, 9000], ['run', 3600, 3600], ['other', 600, 0]]);
  assert.deepEqual([r.last.strength.done, r.now.strength.done, r.last.ride.done, r.now.steps.avg, r.last.steps.avg], [1, 1, 1, 7500, null]); assert.deepEqual(r.now.left, { n: 2, dur: 0 }); eq(r.now.total.plan, 0);
  assert.deepEqual([r.last.good, r.last.care, r.last.rest], [[], [], { sleep: null, hrv: null, rhr: null }]);
  // Koppeltraining aus zwei Einheiten zählt beim Koppeltraining
  const b = P('b', { sport: 'multi', dur: 7200 }); assert.deepEqual(make([U({ sport: 'ride', dur: 5400 }, b), U({ dur: 1800 }, b)]).last.sports, [{ sport: 'multi', n: 2, dur: 7200, plan: 7200 }]);
  // Nächte: ab vier Werten, Unterschied zur Woche davor
  const nights = n => d => (d >= W(1) && d < M.addDays(W(1), n) ? { sleep: 27000, hrv: 60, rhr: null } : d >= W(2) && d < W(1) ? { sleep: 25200, hrv: 60, rhr: 50 } : null);
  const n4 = make([], [], { nights: nights(4) }).last; assert.deepEqual(n4.rest, { sleep: { value: 27000, diff: 1800 }, hrv: { value: 60, diff: 0 }, rhr: null }); assert.match(n4.good[0], /0:30 h länger geschlafen/);
  eq(make([], [], { nights: nights(3) }).last, null); // zu wenig Nächte und kein Training: keine letzte Woche
  assert.match(make([], [], { nights: d => (d >= W(1) ? { sleep: 23000 } : { sleep: 25200 }) }).last.care[0], /kürzer geschlafen/);
  // Sätze
  const says = (last, planned, o) => { const x = make(last, planned, o).last; return [...x.good, '|', ...x.care].join(' '); };
  const four = [1, 2, 3, 4].map(i => U({}, P('p' + i))), big = { before: [4, 4, 4] };
  assert.match(says(four, [], big), /^Alle 4 geplanten .*100? \|$|^Alle 4 geplanten Einheiten trainiert\. \|$/); assert.match(says(four, [P('q')], big), /^4 von 5 geplanten/); assert.match(says([four[0]], [P('q'), P('s')], big), /\| 1 von 3 geplanten .*nicht nach/); assert.doesNotMatch(says([four[0]], [P('q', { off: true }), P('s', { off: true })], big), /geplanten/);
  assert.match(says(four.map(u => ({ ...u, split: { sec: 3600, hard: 700, own: true } })), [], big), /81 % deiner Ausdauerzeit waren locker\. Das passt/); assert.match(says(four.map(u => ({ ...u, split: { sec: 3600, hard: 1800, own: true } })), [], big), /\| Nur 50 %/);
  const hot = four.map((u, i) => ({ ...u, check: { ...u.check, effort: i < 2 ? 'harder' : 'ok' } })); assert.match(says(hot, [], big), /\| 2 von 4 lockeren Einheiten waren intensiver/);
  assert.doesNotMatch(says(hot.map(u => ({ ...u, split: { ...u.split, own: false } })), [], { ...big, gaps: [{ sport: 'all' }] }), /lockeren|80:20/); // Zonen der Uhr weichen ab: keine Aussage
  assert.match(says(four, [], { before: [2, 2, 2] }), /deutlich mehr trainiert .* 4:00 statt 2:00 h/); assert.doesNotMatch(says(four, [], { before: [2, 0, 2] }), /deutlich mehr/);
  const cut = [U({ dur: 1800 }, P('r', { sport: 'ride', dur: 5400 }), { time: 'muchless' })]; assert.match(says(cut, [], big), /Rad am Dienstag war deutlich kürzer/);
  assert.doesNotMatch(says(cut, [], { ...big, season: { weeks: [{ monday: W(1), phase: 'taper' }] } }), /kürzer/); assert.doesNotMatch(says(cut, [], { ...big, races: [{ date: '2026-03-08' }] }), /kürzer/);
  assert.match(says(four, [], { ...big, strength: ['2026-03-03', '2026-03-05'] }), /Krafttraining ist erreicht: 2 von 2/);
  const most = make(hot.map(u => ({ ...u, check: { ...u.check, time: 'muchless' } })), [], { before: [2, 2, 2], nights: d => (d >= W(1) ? { sleep: 20000 } : { sleep: 25200 }) }).last; eq(most.care.length, 2);
});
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
test('Formverlauf: alle Einheiten, ein Mittelwert je Monat, drei Monate', () => {
  const act = (date, avgHr, speed, o = {}) => ({ date, type: 'running', dur: 3600, dist: Math.round(speed * 3600), avgHr, zones: Zs(0, 60), up: 500, ...o });
  const run = (l, today = '2026-03-20') => Y.progress({ acts: { x: l }, rest: 50, today }), three = (m, hr, v, o) => ['02', '05', '12'].map(d => act(`2026-${m}-${d}`, hr, v, o));
  const l = [...three('01', 150, 2.5), ...three('02', 145, 2.5), ...three('03', 140, 2.5)], p = run(l)[0];
  // Auch harte, hügelige Läufe zählen. Gleiches Tempo, also bleibt der gemessene Puls stehen.
  assert.deepEqual([p.sport, p.ref, p.same, p.since, p.trend, p.months.map(m => [m.month, m.n, m.out, m.hr, m.pulse])], ['run', 145, 400, '2026-01', 'better', [['2026-01', 3, 400, 150, 150], ['2026-02', 3, 400, 145, 145], ['2026-03', 3, 400, 140, 140]]]);
  // Schneller bei gleichem Puls heißt: weniger Puls bei gleichem Tempo. Umgekehrt genauso.
  const fast = run([...three('01', 140, 2.5), ...three('02', 140, 2.5), ...three('03', 140, 2.75)])[0]; assert.deepEqual([fast.trend, fast.change, fast.months.map(m => m.pulse)], ['better', 10, [143, 143, 135]]);
  eq(run([...three('01', 135, 2.5), ...three('03', 145, 2.5)])[0].trend, 'worse'); eq(run([...three('01', 140, 2.5), ...three('03', 140, 2.52)])[0].trend, 'same');
  for (const o of [{ type: 'treadmill_running' }, { type: 'trail_running' }, { dur: 1200, dist: 3000 }, { zones: [] }]) eq(run(l.map(a => ({ ...a, ...o })))[0].months[2].n, 3, JSON.stringify(o));
  for (const o of [{ avgHr: null }, { dist: 0 }, { dur: 500 }, { type: 'walking' }]) eq(run(l.map(a => ({ ...a, ...o }))).length, 0, JSON.stringify(o));
  // Lange Einheiten zählen mehr
  eq(run([...three('03', 140, 2.5), act('2026-03-15', 150, 2.5, { dur: 10800, dist: 27000 })])[0].months[2].hr, 145);
  // Der laufende Monat kommt erst ab drei Einheiten dazu, auch über den Jahreswechsel
  const turn = run(['10', '11', '12'].flatMap(m => ['03', '09', '20'].map(d => act(`2025-${m}-${d}`, 140, 2.5))).concat(act('2026-01-01', 140, 2.5)), '2026-01-01')[0]; assert.deepEqual(turn.months.map(m => m.month), ['2025-10', '2025-11', '2025-12']);
  // Zu wenig für einen Vergleich
  eq(run(three('03', 140, 2.5))[0].trend, null); eq(run([...three('01', 140, 2.5), act('2026-03-02', 140, 2.5), ...three('02', 140, 2.5).slice(1)])[0].trend, null); eq(run(l.slice(0, 2)).length, 0); eq(Y.progress({ acts: { x: l }, rest: null, today: T }).length, 0);
  const ride = run(l.map((a, i) => ({ ...a, type: 'virtual_ride', avgHr: 140, watts: i < 6 ? 180 : 170 })))[0]; assert.deepEqual([ride.sport, ride.same, ride.trend, ride.months.map(m => m.out)], ['ride', 177, 'worse', [180, 180, 170]]); eq(run(l.map(a => ({ ...a, type: 'gravel_cycling' }))).length, 0);
});
test('Formverlauf über Quartale und Jahre', () => {
  const act = (date, avgHr, o = {}) => ({ date, type: 'running', dur: 3600, dist: 9000, avgHr, ...o }), month = (m, hr) => ['03', '10', '20'].map(d => act(`${m}-${d}`, hr));
  const get = (l, by, today = '2026-03-10', since = { run: '2023-01-01', ride: '2023-01-01' }) => Y.formPeriods({ acts: { x: l }, rest: 50, today, by, since });
  const l = [...month('2024-02', 150), ...month('2024-11', 148), ...month('2025-02', 146), ...month('2025-06', 144), ...month('2025-11', 140), act('2026-01-05', 130), act('2026-02-05', 130), act('2026-03-05', 130)];
  const q = get(l, 'q')[0]; assert.deepEqual(q.parts.map(x => [x.from, x.n, x.pulse ?? null, !!x.open]), [['2024-04-01', 0, null, false], ['2024-07-01', 0, null, false], ['2024-10-01', 3, 148, false], ['2025-01-01', 3, 146, false], ['2025-04-01', 3, 144, false], ['2025-07-01', 0, null, false], ['2025-10-01', 3, 140, false], ['2026-01-01', 3, 130, true]].slice(2));
  // Dasselbe Quartal im Vorjahr, nicht das davor. Der laufende Zeitraum zählt nicht mit.
  assert.deepEqual(q.compare, { from: '2024-10-01', to: '2025-10-01', diff: -8, change: 8.9, trend: 'better' });
  const few = get(l.slice(6, 15), 'q')[0]; assert.deepEqual([few.compare.from, few.compare.to], ['2025-04-01', '2025-10-01']); // kein Vorjahr: das volle davor
  const y = get(l, 'y')[0]; assert.deepEqual([y.parts.map(x => [x.from, x.n, x.pulse]), y.compare.from, y.compare.to, y.compare.trend], [[['2024-01-01', 6, 149], ['2025-01-01', 9, 143], ['2026-01-01', 3, 130]], '2024-01-01', '2025-01-01', 'better']);
  // Am Jahresanfang fehlt das neue Jahr, bis drei Einheiten da sind. Nur zum Teil geladen: kein Vergleich.
  assert.deepEqual(get(l, 'y', '2026-02-10')[0].parts.map(x => x.from), ['2024-01-01', '2025-01-01']);
  const part = get(l, 'y', '2026-03-10', { run: '2024-09-01' })[0]; assert.deepEqual([part.parts.map(x => !!x.part), part.compare], [[true, false, false], null]); eq(get(l, 'y', '2026-03-10', { run: '2024-01-10' })[0].parts[0].part, undefined); eq(get(l, 'y', '2026-03-10', {})[0].compare, null);
  eq(get(l.slice(0, 2), 'y').length, 0); eq(Y.formPeriods({ acts: { x: l }, rest: null, today: T, by: 'y' }).length, 0);
  assert.deepEqual([Y.formStart('2027-01-01', 'q'), Y.formStart('2026-12-31', 'q'), Y.formStart('2027-01-01', 'y')], ['2025-01-01', '2024-10-01', '2022-01-01']);
  const full = Array.from({ length: 30 }, (_, i) => month(new Date(Date.UTC(2024, 9 + i, 1)).toISOString().slice(0, 7), 140)).flat(); eq(get(full, 'q', '2026-12-31')[0].parts.length, 8);
});
test('Gewohnheiten erst ab je zehn Nächten', () => {
  const run = (yes, no, old = 0) => {
    const checks = {}; let i = 0; const add = c => { checks[M.addDays(T, -i++)] = c; };
    for (let k = 0; k < yes; k++) add({ alc: true, past: 2, yesterday: ['meal'] }); for (let k = 0; k < no; k++) add({ alc: false, past: 2, yesterday: [] }); for (let k = 0; k < old; k++) add({ alc: false, yesterday: ['late'] });
    return Y.habits({ checks, keys: ['meal', 'nap'], night: d => (checks[d].alc ? { sleep: 24000, hrv: 45 } : { sleep: 27000, hrv: 50 }) });
  };
  assert.deepEqual(run(10, 10), [{ key: 'alc', n: 10, without: 10, sleep: -50, hrv: -10 }, { key: 'meal', n: 10, without: 10, sleep: -50, hrv: -10 }]);
  eq(run(9, 19)[0].sleep, null); assert.deepEqual(run(10, 0, 10).map(h => [h.key, h.without, h.sleep]), [['alc', 10, -50], ['meal', 0, null]]); assert.deepEqual(run(0, 19), []); // alte Liste zählt nicht als „ohne“
  assert.deepEqual(Y.habits({ checks: { [T]: { alc: true } }, keys: [], night: () => null }), []);
});
test('Spätes hartes Training aus den Garmin-Daten', () => {
  const days = {}, acts = {}, at = (d, h) => Date.parse(`${d}T${h}:00Z`), late = () => Y.lateHard({ days, acts, tz: TZ, night: d => ({ sleep: days[d].hard ? 24000 : 27000, hrv: 50 }) });
  for (let i = 0; i < 20; i++) { const d = M.addDays(T, -i), y = M.addDays(d, -1), hard = i < 10; days[d] = { hard, sleep: { start: at(y, '23:00'), local: true } }; acts[y] = [{ date: y, time: hard ? '19:00' : '07:00', dur: 3600, type: 'running', zones: [1800, 900, 900, 0, 0] }]; }
  assert.deepEqual(late(), { key: 'lateHard', n: 10, without: 10, sleep: -50, hrv: 0 });
  const y = M.addDays(T, -1); acts[y][0].zones = [3600, 0, 0, 0, 0]; eq(late().n, 9); eq(late().without, 11); acts[y][0].zones = []; eq(late().n, 9); eq(late().without, 10); acts[y][0].time = ''; eq(late().without, 11); // locker, ohne Puls unbekannt, ohne Uhrzeit
  days[T].sleep = { start: at(y, '22:00'), local: false }; acts[y] = [{ date: y, time: '18:30', dur: 1800, type: 'running', zones: [0, 0, 1800, 0, 0] }]; eq(late().n, 10); // Berlin: 23:00 Uhr, vier Stunden Abstand
  eq(Y.lateHard({ days: {}, acts: {}, tz: TZ, night: () => null }), null);
});
const readPulse = async f => D.pulseSeconds((await readFile(f)).samples);
await testAsync('Originaldatei: Sekunden je Puls', async () => {
  const run = [[0, 120], [1, 120], [2, 121], [10, 121], [200, 140], [201, null], [211, 141]], want = { 120: 2, 121: 9, 140: 1, 141: 1 };
  for (const o of [{}, { stored: true }, { big: true }]) assert.deepEqual(await readPulse(fitZip(run, o)), want, JSON.stringify(o));
  const dense = Array.from({ length: 100 }, (_, i) => [i, i < 50 ? 120 : 150]); assert.deepEqual(await readPulse(fitZip(dense, { short: true })), { 120: 50, 150: 50 }); // kurze Zeitangaben
  assert.deepEqual(await readPulse(fitZip([[0, null], [1, 5]])), {});
  for (const f of [new ArrayBuffer(0), new ArrayBuffer(50), fitZip(run, { name: 'x.gpx' }), fitZip(run, { cut: 20 })]) await assert.rejects(readPulse(f), e => e.kind === 'file');
});
test('Belastung und Verteilung nach dem Profil', () => {
  const today = '2026-03-10';
  const zones = [{ key: 'lthrRun', rows: [null, 121, 141, 150, 160].map(from => ({ from })) }, { key: 'lthrRide', rows: [null, 110, 130, 145, 155].map(from => ({ from })) }], a = (type, o = {}) => ({ id: '1', date: today, type, dur: 1000, zones: [0, 0, 1000, 0, 0], ...o });
  const sec = { 129: 200, 135: 500, 141: 300 }, own = (x, z = zones) => Y.ownZones({ [today]: [x] }, { [`${today}:1`]: { sec } }, z)[today][0], f = x => Y.split(own(x));
  assert.deepEqual(own(a('running')).zones, [0, 700, 300, 0, 0]); eq(M.trimp(own(a('running'))) < M.trimp(a('running')), true); // zählt auch für die Belastung
  assert.deepEqual(f(a('running')), { sec: 1000, hard: 300, own: true }); assert.deepEqual(f(a('road_biking')).hard, 800); assert.deepEqual(f(a('lap_swimming')).hard, 800);
  assert.deepEqual(f(a('strength_training')), { sec: 1000, hard: 1000 }); assert.deepEqual(f(a('running', { id: '2' })), { sec: 1000, hard: 1000 }); assert.deepEqual(f(a('running', { dur: 5000, zones: [] })), null); eq(own(a('running'), []).own, undefined);
});
test('Pulszonen der Uhr gegen Profil', () => {
  const zones = [{ key: 'lthrRun', rows: [{}, {}, { from: 150 }] }, { key: 'lthrRide', rows: [{}, {}, { from: 143 }] }], z = f => Y.zoneGap({ floors: [95, 114, f, 152, 171] }, zones);
  assert.deepEqual(z(145), [{ sport: 'run', watch: 145, own: 150 }]); eq(z(147).length, 0); assert.deepEqual(Y.zoneGap(null, zones), []); assert.deepEqual(Y.zoneGap({ max: 180 }, zones), []);
  const read = o => readZones([{ sport: 'DEFAULT', maxHeartRateUsed: 188, ...o }]); assert.deepEqual(read({ zone1Floor: 94, zone2Floor: 113, zone3Floor: 132, zone4Floor: 150, zone5Floor: 169 }).floors, [94, 113, 132, 150, 169]);
  eq(read({ zone1Floor: 94, zone2Floor: 90, zone3Floor: 132, zone4Floor: 150, zone5Floor: 169 }).floors, undefined); eq(read({}).floors, undefined);
  eq(readActs([{ activityId: 1, startTimeLocal: '2026-03-01 10:00:00', elevationGain: 120.4 }])['2026-03-01'][0].up, 120);
});
await testAsync('Originaldatei: alle Messwerte', async () => {
  const rows = [{ t: 0, hr: 120, v: 3, w: 200, alt: 12.4, lat: -10.5, lon: 20.25, d: 0 }, { t: 1, hr: null, v: null, w: 0, alt: -3, lat: null, lon: null, d: 4 }];
  for (const big of [false, true]) {
    const { samples: [a, b], laps, kcal } = await readFile(fitZip(rows.map((r, i) => ({ ...r, c: i ? null : 85 })), { big, kcal: 640, laps: [{ start: 0, sec: 1, m: 4, hr: 120 }] })); assert.deepEqual([a.c, b.c, kcal], [85, null, 640]); eq(laps.length, 1); assert.deepEqual([laps[0].start - a.t, laps[0].sec, laps[0].m, laps[0].hr, laps[0].w], [0, 1, 4, 120, null]);
    assert.ok(Math.abs(a.lat + 10.5) < 1e-6 && Math.abs(a.lon - 20.25) < 1e-6); assert.deepEqual([a.hr, a.v, a.w, a.alt, a.d], [120, 3, 200, 12.4, 0]);
    assert.deepEqual([b.hr, b.v, b.w, b.alt, b.lat, b.lon, b.d], [0, 4, 0, -3, null, null, 4]); // Tempo aus der Strecke
  }
  const s = D.fromStream(D.toStream(loop({ sec: 100, speed: () => 3 }))); eq(s.v.length, 20); eq(s.v[7], 3); eq(s.w, null);
  const gap = D.fromStream(D.toStream([{ t: 0, hr: 120, v: 3, w: null }, { t: 10, hr: 130, v: 3, w: null }, { t: 100, hr: 140, v: 3, w: null }])); assert.deepEqual([gap.hr[0], gap.hr[1], gap.hr[2], gap.hr[3], gap.hr[20]], [120, 120, 130, null, 140]);
  eq(D.toStream([]), null);
});
const streamOf = o => D.fromStream(D.toStream(loop(o)));
test('Entkopplung', () => {
  const run = (o = {}) => D.drift(streamOf({ sec: 5400, speed: () => 3, hr: t => (t < 3000 ? 140 : 147), ...o }), 'run');
  assert.deepEqual(run(), { pct: 5, hr: [140, 147], out: [333, 333] });
  eq(run({ hr: () => 140 }).pct, 0); eq(run({ sec: 3500 }), null); // zu kurz
  eq(run({ speed: t => (t % 1200 < 600 ? 2.4 : 3.6) }), null); // nicht gleichmäßig
  eq(D.drift(streamOf({ sec: 7200, speed: () => 8 }), 'ride'), null); // ohne Watt
  const ride = sec => D.drift(streamOf({ sec, speed: () => 8, watts: t => (t % 30 ? 180 : 0), hr: t => (t < (sec + 600) / 2 ? 130 : 136) }), 'ride'); eq(ride(7200).pct, 4.6); eq(ride(5000), null); eq(D.drift(null, 'run'), null);
});
// Erfundene Wochen ab einem Montag, f(Woche, Tag) als Faktor. T ist ein Dienstag, Woche 0 ist die laufende.
const WEEK = [70, 130, 110, 150, 60, 280, 190], LOADSUM = 990, MON = M.mondayOf(T);
const loads = f => d => { const n = M.diffDays(d, MON), w = Math.floor(n / 7), i = n - 7 * w; return d > T ? 0 : WEEK[i] * f(w, i); };
const from = { today: T, firstDate: M.addDays(MON, -84) };
test('Übliche Woche und Rahmen', () => {
  eq(L.weekFrame({ trimpOf: loads(() => 1), ...from }).trimp, 1.2 * LOADSUM);
  eq(r(L.weekFrame({ trimpOf: loads(w => (w === -2 ? 0.6 : 1)), ...from }).ref), LOADSUM); // Entlastungswoche drückt nicht
  eq(r(L.weekFrame({ trimpOf: loads(w => (w === 0 ? 3 : 1)), ...from }).ref), LOADSUM); // die laufende Woche zählt nicht mit
  eq(L.lastBreak({ trimpOf: loads(() => 1), ...from }), null);
});
test('Wiedereinstieg nach einer Pause', () => {
  const pct = (trimpOf, date) => { const x = L.weekFrame({ trimpOf, ...from, date }); return [x.why, Math.round(x.trimp / LOADSUM * 100), x.week]; };
  const one = loads((w, i) => (w === -1 ? 0 : 1)); assert.deepEqual(L.lastBreak({ trimpOf: one, ...from }), { days: 7, back: MON, before: M.addDays(MON, -8) });
  assert.deepEqual([0, 7, 14].map(n => pct(one, M.addDays(MON, n))), [['return', 60, 1], ['return', 80, 2], ['return', 100, 3]].map((x, i) => x)); eq(L.weekFrame({ trimpOf: one, ...from, date: M.addDays(MON, 21) }).why, 'week');
  assert.deepEqual(pct(loads(w => (w === -1 || w === -2 ? 0 : 1)), MON), ['return', 50, 1]); assert.deepEqual(pct(loads(w => (w < 0 && w > -5 ? 0 : 1)), MON), ['return', 40, 1]);
  const still = loads(w => (w >= -1 ? 0 : 1)); eq(L.lastBreak({ trimpOf: still, ...from }).back, T); assert.deepEqual(pct(still, T), ['return', 60, 1]); // Pause läuft noch
  // Nur Schritte sind kein Training, sechs Tage keine Pause
  const steps = d => 30; eq(L.lastBreak({ trimpOf: d => one(d) + 30, everyday: steps, ...from }).days, 7); eq(L.lastBreak({ trimpOf: loads((w, i) => (w === -1 && i < 6 ? 0 : 1)), ...from }), null);
  // Kein Fehlalarm danach: vier normale Wochen nach dem Wiedereinstieg gilt wieder der übliche Rahmen
  eq(r(L.weekFrame({ trimpOf: loads(w => (w === -5 ? 0 : 1)), ...from }).trimp), 1.2 * LOADSUM);
});
test('Tagesgrenze: nur der Körper bestimmt', () => {
  const lim = (f, more = {}) => L.dayLimit({ trimpOf: loads(f), ...from, ...more }), one = lim(() => 1);
  assert.deepEqual([r(one.trimp), one.why], [308, 'day']); // 1,1 × härtester Tag
  for (const f of [w => (w === -1 ? 0.9 : 0.4), w => (w === -1 ? 0 : 1)]) eq(lim(f, { color: 'green' }).why, 'day'); // volle Woche oder Pause senken nichts
  const full = lim(w => (w === -1 ? 2.2 : 1), { color: 'green' }); assert.ok(full.trimp > one.trimp); assert.ok(full.range.lo >= 110);
  const light = lim(() => 1, { level: 2 }); eq(light.why, 'light'); assert.ok(Math.abs(light.trimp - LOADSUM / 14) < 3); assert.deepEqual([lim(() => 1, { level: 3 }).trimp, lim(() => 1, { level: 4 }).trimp, lim(() => 1, { level: 4 }).why], [40, 0, 'stop']); eq(lim(() => 1, { level: 1 }).trimp, one.trimp);
  { const x = lim(() => 1, { sick: true }); assert.deepEqual([x.trimp, x.why], [90, 'sick']); }
  assert.deepEqual(lim(() => 1, { firstDate: M.addDays(T, -20) }), { trimp: null, why: 'data', wait: 8 }); eq(L.dayLimit({ trimpOf: () => 5, ...from }).why, 'little'); eq(L.dayLimit({ trimpOf: () => 5, ...from, level: 3 }).trimp, 40); eq(L.dayLimit({ trimpOf: () => 0, today: T }).why, 'data');
  eq(L.dayLimit({ trimpOf: d => (d === T ? 900 : loads(() => 1)(d)), ...from }).trimp, one.trimp); // heute verschiebt die Grenze nicht
});
test('Bereich für heute nach der Erholung', () => {
  const f = (color, more = {}) => { const x = L.dayLimit({ trimpOf: loads(() => 1), ...from, color, ...more }); return [r(x.trimp), x.why, x.range && r(x.range.lo), x.range && r(x.range.hi)]; };
  assert.deepEqual(f('green'), [308, 'day', 130, 308]); assert.deepEqual(f('yellow'), [308, 'day', 70, 190]); assert.deepEqual(f('red'), [70, 'red', 0, 70]); assert.deepEqual(f(null), [308, 'day', null, null]); assert.deepEqual(f('green', { level: 3 }), [40, 'rest', 0, 40]);
  const g = (n, color) => L.guide({ trimpOf: loads(() => 1), ...from, level: 0, race: false, color, acts: {}, open: [{ id: 'a', date: T, sport: 'ride', dur: n * 60 }], estimate: p => p.dur / 30 }).out; assert.deepEqual([g(30, 'yellow').above, g(80, 'yellow').above, g(80, 'yellow').state, g(80, 'green').above], [false, true, 'ok', false]);
});
const rideStep = (part, seconds, zone, repeat = 1, rest = 0, meters = 0) => ({ part, sport: 'ride', repeat, seconds, meters, zone, rest, text: '' });
test('Geplante Belastung schätzen', () => {
  const est = L.estimator({ acts: {}, hr: {}, cal: [], today: T });
  eq(est({ sport: 'ride', dur: 3600, steps: [rideStep('main', 3600, 2)] }), 120); eq(est({ sport: 'ride', dur: 3000, steps: [rideStep('main', 600, 4, 3, 300)] }), 130); eq(est({ sport: 'strength', dur: 3600 }), 90); eq(est({ sport: 'strength' }), 67.5); eq(est({ sport: 'ride', dur: 0 }), null); eq(est({ sport: 'run', dur: 0, dist: 10000 }), null);
  // Schritte in Metern teilen sich die übrige Zeit
  eq(est({ sport: 'swim', dur: 3000, steps: [{ ...rideStep('main', 0, 2, 10, 60, 100), sport: 'swim' }, { ...rideStep('main', 0, 3, 1, 0, 1000), sport: 'swim' }] }), (3000 - 540) / 2 / 60 * 5 + 9);
  // Lernt aus eigenen Einheiten: Tempo und wie Geplantes ausfällt
  const acts = {}, days = []; for (let i = 1; i <= 6; i++) { const date = M.addDays(T, -i), a = { id: String(i), date, type: 'running', dur: 3600, dist: 12000, zones: [2400, 1200, 0, 0, 0] }; acts[date] = [a]; days.push({ date, units: [{ id: 'g' + i, sport: 'run', dur: 3600, plan: { sport: 'run', dur: 3600, steps: [{ ...rideStep('main', 3600, 2), sport: 'run' }] } }] }); }
  const own = L.estimator({ acts, hr: {}, cal: [{ days }], today: T }); eq(own({ sport: 'run', dist: 12000 }), 80); eq(r(own({ sport: 'run', dur: 3600, steps: [{ ...rideStep('main', 3600, 2), sport: 'run' }] })), 84); // höchstens 30 % Abzug
});
test('Zu viel für heute: kürzer, lockerer, verschieben', () => {
  const est = L.estimator({ acts: {}, hr: {}, cal: [], today: T }), hard = { id: 'a', date: T, sport: 'ride', name: 'Intervalle', dur: 7200, steps: [rideStep('warmup', 900, 1), rideStep('main', 600, 4, 6, 180), rideStep('cooldown', 1800, 1)] };
  const days = Array.from({ length: 7 }, (_, i) => ({ date: M.addDays(T, i - 1), units: [], planned: [] })), run = (plans, cap, done = 0, more = {}) => { days[1].planned = plans; return A.adaptPlan({ signs: [], check: null, plans, week: { days }, today: T, estimate: est, load: { cap, done, why: 'light', units: Object.fromEntries(plans.map(p => [p.id, est(p)])) }, ...more }); };
  const total = est(hard); let u = run([hard], total / 1.05).units[0]; assert.deepEqual([u.level, u.options.length], [0, 0]); // knapp darüber: nichts
  u = run([hard], 200).units[0]; assert.deepEqual([u.level, u.cause, u.options.map(o => o.action).join()], [2, 'load', 'cut,light,move']); assert.match(u.reasons.join(), /Minuten lockeres Training.*schlechte Erholung/);
  for (const o of u.options.filter(o => o.unit)) assert.ok(est(o.unit) <= 200, o.action); const cut = u.options[0].unit; assert.deepEqual([cut.steps[0].seconds, cut.steps[1].zone, cut.name], [900, 4, 'Intervalle (kürzer)']); assert.ok(cut.steps[1].repeat < 6); eq(hard.steps[1].repeat, 6);
  // Kein Platz mehr: kurz und locker oder Pause
  assert.deepEqual(run([hard], 200, 178).units[0].options.map(o => o.action), ['move', 'rest']); eq(run([hard], 200, 199).units[0].options.at(-1).action, 'rest');
  // Zwei Einheiten: nur die größere, nach „Wie geplant“ gar nichts, am Wettkampftag nichts, ohne Grenze nichts
  const easy = { id: 'b', date: T, sport: 'ride', name: 'Locker', dur: 2700, steps: [rideStep('main', 2700, 2)] }; assert.deepEqual(run([easy, hard], 250).units.map(x => x.options.length > 0), [false, true]);
  eq(run([{ ...hard, adapt: { kind: 'keep', date: T, level: 2 } }, easy], 100).units.some(x => x.options.length), false); eq(run([hard], 100, 0, { races: [{ date: T }] }).units[0].options.length, 0); eq(run([hard], null).units[0].options.length, 0);
  // Bei schlechter Erholung passt die leichtere Fassung in den Rest bis zur Grenze
  const two = [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }]; u = run([hard], 100, 0, { signs: two }).units[0]; eq(u.options[0].action, 'light'); assert.ok(est(u.options[0].unit) <= 100); eq(u.cause, undefined);
  // Übernehmen und zurück
  const p = A.applyOption(hard, { ...run([hard], 200).units[0].options[0] }, { today: T, level: 2, reasons: ['x'], at: 1 }); assert.deepEqual([p.adapt.kind, p.orig.dur], ['cut', 7200]); assert.deepEqual(A.restore(p, T), hard);
});
test('Woche nur zum Vergleich, Hinweise zum KI-Entwurf', () => {
  const est = L.estimator({ acts: {}, hr: {}, cal: [], today: T }), day = n => M.addDays(T, n), z2 = (id, n, min) => ({ id, date: day(n), sport: 'ride', name: id, dur: min * 60, steps: [rideStep('main', min * 60, 2)] });
  const go = (plans, { f = () => 1, acts = {} } = {}) => L.guide({ trimpOf: loads(f), ...from, level: 0, race: false, open: plans.filter(p => p.date === T), plans, acts, estimate: est, color: 'green' }).out;
  const usual = [z2('mi', 1, 55), z2('do', 2, 75), z2('fr', 3, 30), z2('sa', 4, 140), z2('so', 5, 95)], more = usual.map(p => (p.id === 'sa' ? z2('sa', 4, 330) : p)); let x = go(usual);
  assert.deepEqual([x.week.state, x.week.back, x.week.frame, x.week.done], ['ok', null, 120, 20]); assert.ok(Math.abs(x.week.plan - 100) < 3);
  const y = go(more); eq(y.week.state, 'over'); eq(y.limit, x.limit); // die Woche ändert die Grenze nicht
  x = go(usual, { f: w => (w === -1 ? 0 : 1) }); assert.deepEqual([x.week.back, x.week.frame], [{ days: 7, week: 1, weeks: 3 }, 60]);
  const hard = { ...z2('hart', 1, 60), steps: [rideStep('main', 600, 4, 4, 180)] };
  assert.deepEqual(go([hard, { ...hard, id: 'h2', date: day(2) }]).week.pairs, [day(2)]); assert.deepEqual(go([hard], { acts: { [T]: [{ type: 'cycling', zones: [0, 0, 0, 900, 0] }] } }).week.pairs, [day(1)]);
  const d = o => L.draftLoad({ units: more, own: [], monday: MON, trimpOf: loads(() => 1), ...from, acts: {}, estimate: est, ...o }); assert.match(d({})[0], /käme die Woche auf etwa 1\d\d % deiner üblichen Woche, dein Rahmen liegt bei 120 %/); assert.deepEqual(d({ units: usual }), []);
  assert.match(d({ units: [hard, { ...hard, date: day(2) }] })[0], /Mittwoch und Donnerstag: zwei intensive Tage hintereinander/); assert.match(d({ units: usual, trimpOf: loads(w => (w === -1 ? 0 : 1)) })[0], /Nach deiner Pause von 7 Tagen/);
  assert.deepEqual(d({ units: usual.map(p => ({ ...p, date: M.addDays(p.date, 7) })), monday: M.addDays(MON, 7) }), []);
});
test('Langer Lauf gegen die letzten 30 Tage', () => {
  const acts = { [M.addDays(T, -5)]: [{ type: 'running', dist: 10000, dur: 3600 }], [M.addDays(T, -40)]: [{ type: 'running', dist: 20000, dur: 7200 }] }, f = (p, a = acts) => L.longRun({ plans: [{ id: 'x', sport: 'run', ...p }], acts: a, today: T });
  eq(f({ dist: 11000 }), null); assert.deepEqual(f({ dist: 12000 }), { id: 'x', by: 'dist', plan: 12000, longest: 10000 }); eq(f({ dur: 4500 }).by, 'dur'); eq(f({ dist: 12000 }, {}), null); eq(f({ sport: 'ride', dist: 90000 }), null);
  eq(f({ sport: 'multi', steps: [rideStep('main', 3600, 2), { ...rideStep('main', 4200, 2), sport: 'run' }] }).plan, 4200);
  const out = A.adaptPlan({ signs: [], check: null, plans: [], week: null, today: T, load: { cap: null, units: {}, run: f({ dist: 12000 }) } }); assert.match(out.notes[0], /12,0 km mehr als 10 % länger.*10,0 km/);
});
test('Intervalle finden', () => {
  const z = profileZones({ ftp: 250, runPace: 300 }), step = (o = {}) => ({ part: 'main', sport: 'ride', repeat: 5, seconds: 240, meters: 0, zone: 4, rest: 120, text: '', ...o });
  // 15 Minuten einfahren, 5 × 4 Minuten, die letzte zu schwach
  const on = t => (t >= 900 && t < 900 + 5 * 360 && (t - 900) % 360 < 240 ? Math.floor((t - 900) / 360) + 1 : 0);
  const watts = t => { const k = on(t); return (k ? (k === 5 ? 210 : 250) : 140) + (t % 7) - 3; }, st = streamOf({ sec: 3600, speed: () => 8, watts, hr: t => (on(t) ? 160 : 125) });
  const find = (steps, s = st, sport = 'ride', zz = z) => D.intervals(s, withTargets({ sport, steps }, zz), sport), r = find([step()]);
  eq(r.list.length, 5); r.list.forEach((x, i) => assert.ok(Math.abs(x.start - (900 + i * 360)) <= 5, `Beginn ${i}`)); assert.deepEqual(r.list.map(x => x.state), ['ok', 'ok', 'ok', 'ok', 'low']); assert.ok(Math.abs(r.list[4].value - 210) <= 3); eq(r.list[0].hr, 160); eq(r.list[0].sec, 240);
  eq(find([step({ seconds: 30 })]).reason, 'short'); eq(find([step()], st, 'ride', []).reason, 'target'); eq(find([step()], streamOf({ sec: 3600, speed: () => 8 })).reason, 'signal');
  eq(find([step()], streamOf({ sec: 3600, speed: () => 8, watts: () => 240 })).reason, 'unclear'); eq(find([step()], streamOf({ sec: 3600, speed: () => 8, watts: () => 120 })).reason, 'unclear'); eq(find([step()], streamOf({ sec: 600, speed: () => 8, watts: () => 250 })).reason, 'unclear');
  eq(find([step({ zone: 2 })]), null); eq(D.intervals(st, null, 'ride'), null); eq(find([step({ sport: 'swim' })], st, 'swim'), null);
  // Laufen nach Strecke: 4 × 1000 m, die zweite zu langsam, die dritte zu schnell
  const pace = [298, 330, 260, 298]; const laps = []; for (let i = 0; i < 900; i++) laps.push(2.6); for (const p of pace) { for (let i = 0; i < p; i++) laps.push(1000 / p); for (let i = 0; i < 120; i++) laps.push(2); } for (let i = 0; i < 600; i++) laps.push(2.6);
  const w = find([step({ sport: 'run', repeat: 4, seconds: 0, meters: 1000, zone: 4 })], streamOf({ sec: laps.length, speed: t => laps[t] }), 'run'); assert.deepEqual(w.list.map(x => x.state), ['ok', 'low', 'high', 'ok']); w.list.forEach((x, i) => assert.ok(Math.abs(x.value - pace[i]) <= 4, `${x.value} statt ${pace[i]}`));
});
test('Strecke ohne Start, Ziel und private Orte', () => {
  const track = loop({ sec: 3600, speed: () => 3 }), r = (p, t = track) => D.fromRoute(D.toRoute(t, p)), far = (a, b) => Math.hypot((a.lat - b.lat) * 111195, (a.lon - b.lon) * 111195 * Math.cos(a.lat * Math.PI / 180));
  const all = r({ ends: 0 }); eq(all.length, 1); assert.ok(all[0].length > 350 && all[0].length <= 361); eq(all[0][1].t, 10); eq(all[0][1].hr, 140);
  for (const ends of D.RADII) for (const q of r({ ends }).flat()) assert.ok(far(q, track[0]) > ends - 2 && far(q, track.at(-1)) > ends - 2, `${ends}`);
  eq(D.toRoute(track, null), D.toRoute(track, { ends: 400 })); // ohne Einstellung gilt die Voreinstellung
  const spot = track[1800], hidden = r({ ends: 0, places: [{ lat: spot.lat, lon: spot.lon, r: 800 }] }); eq(hidden.length, 2); assert.ok(hidden.flat().every(q => far(q, spot) > 798));
  eq(D.toRoute(track, { on: false }), ''); eq(D.toRoute(loop({ sec: 200, speed: () => 1 }), { ends: 400 }), ''); eq(D.toRoute([], {}), ''); assert.deepEqual(D.fromRoute(''), []);
  assert.ok(r({ ends: 0 }, loop({ sec: 30000, speed: () => 3 })).flat().length <= 1502); // lange Einheiten: gröber
  // Einstellungen prüfen
  const p = D.mergePrivacy(null, { add: { name: ' Test ', lat: '10.123456', lon: 20, r: 800 } }, 'a'); assert.deepEqual(p.places, [{ id: 'a', name: 'Test', lat: 10.12346, lon: 20, r: 800 }]); eq(p.rev, 2); eq(D.mergePrivacy(p, { on: true, ends: 400 }, 'b').rev, 2);
  assert.deepEqual(D.showPrivacy(p), { on: true, ends: 400, places: [{ id: 'a', name: 'Test', r: 800 }] }); eq(D.mergePrivacy(p, { remove: 'a' }).places.length, 0);
  for (const b of [{ ends: 300 }, { on: 'ja' }, { add: {} }, { add: { name: 'x', lat: 95, lon: 1, r: 400 } }, { add: { name: 'x', lat: null, lon: 1, r: 400 } }, { add: { name: 'x', lat: 1, lon: 1, r: 1 } }]) assert.throws(() => D.mergePrivacy(p, b, 'c'), e => /\S/.test(e.message), JSON.stringify(b));
});
test('Art einer Radfahrt', () => { for (const [t, k] of [['road_biking', 'road'], ['cycling', 'road'], ['gravel_cycling', 'gravel'], ['cyclocross', 'gravel'], ['mountain_biking', 'mtb'], ['e_bike_mountain', 'mtb'], ['indoor_cycling', 'indoor'], ['virtual_ride', 'indoor'], [null, 'road']]) eq(M.bikeKind(t), k, t); });
test('Selbsteinschätzung vom Garmin-Gerät', async () => {
  const read = async o => { const { rpe, feel } = await readFile(fitZip([130, 131], o)); return [rpe, feel]; };
  assert.deepEqual(await read({ rpe: 70, feel: 75 }), [7, 4]); assert.deepEqual(await read({ rpe: 10, feel: 0 }), [1, 1]); assert.deepEqual(await read({ rpe: 100, feel: 100, big: true }), [10, 5]);
  assert.deepEqual(await read({}), [null, null]); assert.deepEqual(await read({ kcal: 500 }), [null, null]); assert.deepEqual(await read({ rpe: 0, feel: 0 }), [null, null]); assert.deepEqual(await read({ feel: 50 }), [null, 3]); assert.deepEqual(await read({ rpe: 200, feel: 200 }), [null, null]);
});
test('Runden, Kurven, Zonen und Bestwerte', () => {
  const track = loop({ sec: 3600, speed: t => (t < 1800 ? 2.5 : 3), hr: t => (t < 1800 ? 130 : 150) }), st = D.fromStream(D.toStream(track)), act = { dist: 9900, dur: 3600, zones: [0, 3600, 0, 0, 0] };
  const s = D.toSplits(track, 'run'); eq(s.length, 10); assert.deepEqual(s[0], [0, 400, 1000, 130, null]); assert.ok(s[9][2] > 850 && s[9][2] < 950); eq(D.toSplits(track, 'swim').length, 0); eq(D.toSplits([], 'run').length, 0);
  assert.deepEqual(D.toLaps(track, [{ start: 0, sec: 100, m: 300, hr: 130, w: null }]), []); const two = D.toLaps(track, [{ start: 0, sec: 100, m: 300, hr: 130, w: null }, { start: 100, sec: 50, m: 200, hr: 140, w: 210 }, { start: 150, sec: 0, m: 0, hr: null, w: null }]); assert.deepEqual(two[1], [100, 50, 200, 140, 210]);
  assert.deepEqual(D.showLaps({ laps: two, splits: s }).list[1], { start: 100, sec: 50, m: 200, hr: 140, w: 210, v: 4 }); eq(D.showLaps({ laps: two }).own, true); eq(D.showLaps({ laps: [], splits: s }).own, false); eq(D.showLaps(undefined).list.length, 0);
  const c = D.curves(st, 'run'); eq(c.step, 10); eq(c.hr.length, 360); eq(c.c[5], 168); eq(c.w, undefined); eq(D.curves(null, 'run'), null); eq(D.curves(st, 'swim').c, undefined);
  assert.deepEqual(D.stats(st, 'run', act), { hr: { min: 130, avg: 140, max: 150 }, v: { min: 2.5, avg: 2.75, max: 3 }, w: null, c: { min: 168, avg: 168, max: 168 } });
  const z = profileZones({ runPace: 330, lthrRun: 160, ftp: 200, lthrRide: 160 }), t = D.zoneTimes({ stream: st, sec: { 130: 1800, 150: 1800 }, sport: 'run', zones: z, act }); assert.deepEqual(t.hr.rows.map(x => x.sec), [1800, 0, 1800, 0, 0]); eq(t.hr.own, true); eq(t.w, undefined); eq(t.v.rows.reduce((n, x) => n + x.sec, 0), 3600); assert.ok(t.v.rows[1].sec > 1700 && t.v.rows[3].sec > 1700, JSON.stringify(t.v.rows)); // 6:40 und 5:33 je km
  eq(D.zoneTimes({ stream: null, sec: null, sport: 'run', zones: [], act }).hr.own, false); assert.deepEqual(D.zoneTimes({ stream: null, sec: null, sport: 'run', zones: [], act: {} }), {});
  const p = D.peaks(st, 'run'); assert.deepEqual(p.map(x => [x.sec, x.v, x.hr]), [[60, 3, 150], [300, 3, 150], [1200, 3, 150], [3600, 2.75, 140]]); eq(D.peaks(st, 'swim').length, 0); eq(D.peaks(D.fromStream(D.toStream(track.slice(0, 200))), 'run').length, 1);
});
test('Schwimmen: Bahnen und Serien aus der Datei', async () => {
  const def = [{ n: 16, sec: 30.4, strokes: 17, rest: 30 }, { n: 4, sec: 24.6, strokes: 18, rest: 15 }, { n: 4, sec: 25, strokes: 18 }, { n: 4, sec: 40, strokes: 9, style: 2 }];
  for (const big of [false, true]) for (const idle of [true, false]) { // ohne gespeicherte Pausen zählen Runden und Lücken
    const f = await readFile(fitZip([[0, 120], [900, 130]], { ...poolSwim(def, { idle }), big })), p = W.toPool(f, f.samples[0].t); eq(f.pool, 25); eq(f.lengths.length, idle ? 30 : 28); eq(p.m, 25); eq(p.lengths.length, 28);
    assert.deepEqual([0, 16, 20, 24].map(i => p.lengths[i][4]), [0, 1, 2, 3]); assert.deepEqual(p.lengths[0], [0, 30.4, 17, 0, 0]);
    const v = W.swimView(p, null); assert.deepEqual(v.sets.map(x => [x.n, x.m, x.style]), [[16, 400, 0], [4, 100, 0], [4, 100, 0], [4, 100, 2]]); assert.ok(Math.abs(v.sets[0].rest - 30) <= 1); eq(v.sets.at(-1).rest, null); eq(v.other, true); eq(v.goals, null); eq(v.sec, 845);
  }
  const f = await readFile(fitZip([[0, 120], [60, 130]])); assert.deepEqual([f.lengths, f.pool], [[], null]); eq(W.toPool(f, 0), null); eq(W.swimView(null, null), null);
  eq(W.toPool({ lengths: [{ start: 0, sec: 30, active: false }], laps: [], pool: 25 }, 0), null); eq(W.toPool({ lengths: [{ start: 0, sec: 30, active: true }], laps: [], pool: null }, 0), null);
});
const pool = def => { const x = poolSwim(def); return W.toPool({ ...x, lengths: x.lengths.map(l => ({ ...l, active: !l.idle })) }, 0); };
test('Schwimmen: Tempo, Zonen und Belastung', () => {
  const css = profileZones({ css: 100 }).find(z => z.key === 'css').rows, p = pool([{ n: 40, sec: 25, strokes: 18, rest: 60 }, { n: 6, sec: 30, strokes: 17 }]), pace = W.paceSeconds(p);
  assert.deepEqual(pace, { 100: 1000, 120: 180 }); assert.deepEqual(W.paceZones(pace, css), [180, 0, 0, 1000, 0]); assert.deepEqual([90, 97, 98, 102, 103, 106, 107, 112, 113].map(x => W.paceZones({ [x]: 1 }, css).indexOf(1)), [4, 4, 3, 3, 2, 2, 1, 1, 0]);
  assert.deepEqual(D.unitLoad(null, 'swim', { css: 100 }, { 100: 3600 }), { factor: 1, points: 100, norm: null }); eq(D.unitLoad(null, 'swim', {}, pace).reason, 'target'); eq(D.unitLoad(null, 'swim', { css: 100 }, { 100: 200 }).reason, 'signal'); eq(D.unitLoad(null, 'swim', { css: 100 }), null);
  assert.deepEqual(W.paceSeconds(null, { v: Array(24).fill(1).concat(Array(12).fill(0), Array(12).fill(null)) }), { 100: 120 }); eq(W.paceSeconds(null, { v: null }), null); eq(W.paceSeconds(null, null), null);
  const act = { id: '1', date: '2026-03-10', type: 'lap_swimming', dur: 1240, zones: [0, 1240, 0, 0, 0] }, own = Y.ownZones({ '2026-03-10': [act] }, { '2026-03-10:1': { pace } }, profileZones({ css: 100 }))['2026-03-10'][0];
  assert.deepEqual(own.zones, act.zones); assert.deepEqual(Y.split(own), { sec: 1240, hard: 1000, own: true, pace: true }); eq(Y.split(Y.ownZones({ x: [act] }, { '2026-03-10:1': { pace } }, [])['x'][0]).pace, undefined);
  const plan = { sport: 'swim', dur: 1240, steps: [{ sport: 'swim', part: 'main', repeat: 10, seconds: 0, meters: 100, zone: 4, rest: 20 }] }; eq(Y.compare(plan, [{ sport: 'swim', dur: 1240, split: { sec: 1240, hard: 100, pace: true } }]).effort, 'easier'); eq(Y.compare(plan, [{ sport: 'swim', dur: 1240, split: { sec: 1240, hard: 100 } }]).effort, 'lag');
  const q = D.planned({ ...plan, dur: 1200, dist: 0 }, 'swim', { css: 100 }); eq(q.factor, 1); eq(q.v, 1); eq(q.dist, 1000); eq(q.points, 28);
});
test('Schwimmen: geplante Serien', () => {
  const step = (repeat, meters, zone, part = 'main') => ({ part, sport: 'swim', repeat, meters, seconds: 0, zone, rest: 20 }), z = profileZones({ css: 100 }), aim = (...steps) => withTargets({ sport: 'swim', steps }, z);
  const reps = (n, sec) => Array.from({ length: n }, () => ({ n: 4, sec, strokes: 18, rest: 20 })), p = pool([...reps(4, 31), ...reps(5, 25), ...reps(1, 28), { n: 8, sec: 25, strokes: 18 }]);
  let v = W.swimView(p, aim(step(4, 100, 1, 'warmup'), step(6, 100, 4))); assert.deepEqual(v.goals, { ok: 5, n: 6 }); assert.deepEqual(v.sets.map(s => s.goal?.state), [undefined, undefined, undefined, undefined, 'ok', 'ok', 'ok', 'ok', 'ok', 'low', undefined]);
  v = W.swimView(p, aim(step(2, 100, 1), step(1, 200, 4))); assert.deepEqual(v.goals.n, 3); eq(v.sets[10].goal.state, 'ok'); eq(v.sets.filter(s => s.goal?.state === 'high').length, 0);
  assert.deepEqual(W.swimView(p, aim(step(3, 50, 4))).goals, { reason: 'unclear' }); assert.deepEqual(W.swimView(p, aim(step(1, 200, 4), step(4, 100, 4))).goals, { reason: 'unclear' }); assert.deepEqual(W.swimView(p, { steps: [step(6, 100, 4)] }).goals, { reason: 'target' }); eq(W.swimView(p, aim({ ...step(1, 0, 4), seconds: 600 })).goals, null);
});
test('Schwimmen: Technik', () => {
  const t = (...def) => W.technique(pool(def)); eq(t({ n: 40, sec: 28, strokes: i => (i < 20 ? 17 : 19) }).trend, 'more'); eq(t({ n: 40, sec: 28, strokes: 17 }).trend, 'same'); eq(t({ n: 40, sec: 28, strokes: i => (i < 20 ? 19 : 17) }).trend, 'less');
  eq(t({ n: 8, sec: 28, strokes: 17 }), null); eq(t({ n: 40, sec: 28, strokes: 17, style: 2 }), null); eq(t({ n: 40, sec: i => (i < 20 ? 27.4 : 28.6), strokes: 17 }), null); // zu kurz, kein Kraul, anderes Tempo
  assert.deepEqual(t({ n: 20, sec: 28, strokes: 17, rest: 20 }, { n: 10, sec: 22, strokes: 30, rest: 20 }, { n: 20, sec: 28, strokes: 19 }), { n: 40, strokes: [17, 19], pace: [112, 112], trend: 'more' }); // schnelle Bahnen zählen nicht
});
test('Belastung und Intensität einer Einheit', () => {
  const st = o => D.fromStream(D.toStream(loop({ sec: 3600, speed: () => 8, ...o }))), ftp = { ftp: 200 };
  assert.deepEqual(D.unitLoad(st({ watts: () => 200 }), 'ride', ftp), { factor: 1, points: 100, norm: 200 }); // eine Stunde an der Schwelle
  assert.deepEqual(D.unitLoad(st({ watts: () => 100 }), 'ride', ftp), { factor: 0.5, points: 25, norm: 100 });
  const uneven = D.unitLoad(st({ watts: t => (t % 600 < 300 ? 100 : 300) }), 'ride', ftp); assert.ok(uneven.factor > 1.1, `${uneven.factor}`); // harte Abschnitte zählen stärker
  eq(D.unitLoad(st(), 'ride', ftp).reason, 'signal'); eq(D.unitLoad(st({ watts: () => 200 }), 'ride', {}).reason, 'target'); eq(D.unitLoad(null, 'run', { runPace: 300 }).reason, 'signal'); eq(D.unitLoad(st(), 'swim', ftp), null);
  assert.deepEqual(D.unitLoad(st({ speed: () => 1000 / 300 }), 'run', { runPace: 300 }), { factor: 1, points: 100, norm: null });
  const step = (o = {}) => ({ part: 'main', sport: 'run', repeat: 1, seconds: 3600, meters: 0, zone: 2, rest: 0, ...o }), plan = { sport: 'run', dur: 3600, dist: 0, steps: [step()] };
  assert.deepEqual(D.planned(plan, 'run', { runPace: 300 }), { dist: 9840, dur: 3600, about: true, factor: 0.82, points: 67 }); eq(D.planned({ ...plan, dist: 9000 }, 'run', { runPace: 300 }).dist, 9000); eq(D.planned({ ...plan, dist: 9000 }, 'run', { runPace: 300 }).about, false);
  eq(D.planned({ ...plan, steps: [] }, 'run', { runPace: 300 }).points, null); eq(D.planned({ ...plan, sport: 'multi' }, 'run', {}), null); eq(D.planned(null, 'run', {}), null); eq(D.planned({ sport: 'swim', dur: 1800, dist: 1500, steps: [] }, 'swim', {}).factor, null);
  eq(Y.compare({ id: 'a', sport: 'run', dur: 3600, steps: [] }, [done({ dur: 3744 })]).pct, 104); eq(Y.compare({ id: 'a', sport: 'run', steps: [] }, [done()]).pct, null);
});
// ---------- Kraft (läuft in der App) ----------
test('Kraft: Muskeln passen zum Server', () => {
  for (const e of EXERCISES) { const m = K.muscles(e.id); for (const k of [...m.primary, ...m.secondary]) assert.ok(k in TAU, `${e.id}: ${k}`); eq(m.primary.length > 0, e.cat !== 'mobility', e.id); assert.ok(!m.primary.some(k => m.secondary.includes(k)), e.id); }
  assert.deepEqual(K.muscles('pushup'), { primary: ['chest'], secondary: ['triceps', 'fdelt', 'abs'] }); assert.deepEqual(K.muscles('unbekannt'), { primary: [], secondary: [] });
});
test('Kraft: Wettkampf, Phase und Woche', () => {
  const season = (...r) => ({ races: r.map(([date, main]) => ({ id: date, date, main })) }), rd = (...r) => K.raceDate(season(...r), T);
  eq(rd(), ''); eq(K.raceDate(null, T), ''); eq(rd(['2026-04-01', false], ['2026-06-20', true]), '2026-06-20'); eq(rd(['2026-06-20', true], ['2026-09-06', true]), '2026-06-20');
  eq(rd(['2026-03-01', true], ['2026-08-01', true]), '2026-03-01'); eq(rd(['2026-03-01', true], ['2026-04-10', true]), '2026-04-10'); eq(rd(['2026-02-01', true]), '');
  const at = (setup, s, perWeek = 2) => K.weekOf(K.athlete({ setup, season: s, today: T, perWeek }), T);
  eq(at(null, null).phase.key, 'grundlage'); eq(at(null, season(['2026-03-01', true])).phase.key, 'uebergang'); eq(at(null, season(['2026-03-18', true])).phase.key, 'taper');
  const w = at(null, null, 3); eq(w.sessions.length, 3); assert.ok(w.sessions.every(x => x.items.length > 5 && x.items.every(i => byId[i.exId].eq === 'koerper')));
  assert.ok(at({ equipment: ['gym'] }, null).sessions[0].items.some(i => byId[i.exId].eq === 'gym')); eq(K.athlete({ setup: null, today: T, experience: 'viel' }).level, 3); eq(K.athlete({ setup: { level: 1 }, today: T, experience: 'viel' }).level, 1);
  const log = (date, key, quick) => ({ date, plan: { key }, quick }); assert.deepEqual([...K.doneKeys([log(T, 'A'), log(T, 'B', true), log('2026-03-08', 'C')], T)], ['A']);
});
test('Kraft: Kalender bekommt Übungen', () => {
  const a = (perWeek = 2) => K.athlete({ setup: { level: 2, equipment: ['kh'] }, season: null, today: T, perWeek }), plan = (id, date, x = {}) => ({ id, date, sport: 'strength', dur: 0, ...x });
  const go = (plans, x = {}) => K.assign({ a: a(x.perWeek), today: T, monday: x.monday || '2026-03-09', plans, logs: x.logs || [], trained: new Set(x.trained) }).of, keys = o => Object.fromEntries(Object.entries(o).map(([k, s]) => [k, s.key]));
  assert.deepEqual(keys(go([plan('b', '2026-03-13'), plan('a', '2026-03-11'), plan('l', '2026-03-12', { sport: 'run' })])), { a: 'A', b: 'B' });
  assert.deepEqual(keys(go([plan('b', '2026-03-13')], { logs: [{ date: '2026-03-09', plan: { key: 'A' } }] })), { b: 'B' });
  assert.deepEqual(keys(go([plan('n', '2026-03-17')], { monday: '2026-03-16', logs: [{ date: '2026-03-09', plan: { key: 'A' } }] })), { n: 'A' });
  assert.deepEqual(keys(go([plan('o', T, { off: true }), plan('m', '2026-03-09', { missed: true }), plan('k', T, { exercises: [{ name: 'x' }] }), plan('w', T), plan('z', '2026-03-12')], { trained: ['w'] })), { z: 'A' });
  assert.deepEqual(keys(go([1, 2, 3].map(i => plan('p' + i, '2026-03-1' + i)), { perWeek: 1 })), { p1: 'A', p2: 'B', p3: 'C' }); eq(Object.keys(go([1, 2, 3, 4].map(i => plan('p' + i, '2026-03-1' + i)))).length, 4);
});
test('Kraft: Studio und zu Hause je Wochentag', () => {
  const days = ['gym', 'home', 'home', 'gym', 'home', 'off', 'home'], setup = { level: 2, equipment: ['band', 'gym'], days }, a = (x = {}) => K.athlete({ setup: { ...setup, ...x }, season: null, today: T, perWeek: 2 });
  const has = (s, eq) => s.items.some(i => byId[i.exId].eq === eq), plan = (id, date, x = {}) => ({ id, date, sport: 'strength', dur: 0, ...x }), go = (plans, x) => K.assign({ a: a(x), today: '2026-03-09', monday: '2026-03-09', plans, logs: [] }).of;
  assert.deepEqual(['2026-03-09', '2026-03-10', '2026-03-14'].map(d => [K.placeOn(setup, d), K.gearOn(setup, d)]), [['gym', ['band', 'gym']], ['home', ['band']], ['off', ['band']]]); eq(K.gearOn({ equipment: ['gym'], days: [] }, T), null);
  for (const [m, d] of [['2026-03-09', '2026-03-10'], ['2026-03-12', '2026-03-13']]) { const o = go([plan('a', m), plan('b', d)]); assert.ok(has(o.a, 'gym')); assert.ok(o.b.items.every(i => ['koerper', 'band'].includes(byId[i.exId].eq))); assert.notEqual(o.a.key, o.b.key); }
  const ex = [{ id: 'leg_press', part: 'main', sets: 3, count: 8, time: 0, rest: 90, why: 'x' }], at = (date, x) => go([plan('k', date, { exercises: ex, ...x })]).k.items[0];
  eq(at('2026-03-09').exId, 'leg_press'); const h = at('2026-03-10'); assert.deepEqual([h.from, h.sets, byId[h.exId].pattern, h.why], ['leg_press', 3, byId.leg_press.pattern, '']); assert.notEqual(byId[h.exId].eq, 'gym'); eq(at('2026-03-10', { own: true }).exId, 'leg_press'); eq(go([plan('k', '2026-03-10', { exercises: ex })], { days: [] }).k.items[0].exId, 'leg_press');
});
test('Kraft: Dauer aus dem Kalender', () => {
  const s = K.weekOf(K.athlete({ setup: { level: 3, equipment: ['kh', 'gym'] }, season: null, today: T, perWeek: 2 }), T).sessions[0], full = estimateMinutes(s), n = x => x.items.filter(i => i.part === 'main').reduce((a, i) => a + i.sets, 0), before = JSON.stringify(s);
  for (const min of [60, 45, 40, 30]) { const f = K.fit(s, { dur: min * 60 }); assert.ok(estimateMinutes(f) <= Math.max(min + 2, 25), `${min}: ${estimateMinutes(f)}`); assert.ok(f.items.filter(i => i.part === 'main').length >= 3); assert.ok(['warm', 'main', 'cool'].every(p => f.items.some(i => i.part === p))); }
  eq(estimateMinutes(K.fit(s, { dur: 7200 })), full); eq(estimateMinutes(K.fit(s)), full); eq(JSON.stringify(s), before); assert.ok(n(K.fit(s, { adapt: { kind: 'light' } })) <= n(s) * 0.7); eq(n(K.fit(s, { adapt: { kind: 'keep' } })), n(s));
});
test('Kraft: Gewicht', () => {
  const it = { exId: 'goblet', sets: 3, reps: 8 }, last = (reps, kg, rpe, at = 100) => ({ at, rpe, sets: reps.map(r => ({ reps: r, kg })) }), w = (...a) => K.suggestion(it, last(...a)).weight;
  eq(w([8, 8, 8], 20, 7), 22); eq(w([8, 8, 8], 20, 9), 20); eq(w([8, 8, 8], 20, null), 20); eq(w([8, 7, 6], 20, 7), 20); eq(w([8, 6, 5], 20, 9), 18); eq(w([8, 8], 20, 6), 20); eq(w([8, 8, 8], 0, 6), 0); eq(K.suggestion(it, null), null);
  eq(K.suggestion(it, last([8, 8, 8], 20, 7), true).weight, 20); eq(K.suggestion(it, last([8, 6, 5], 20, 9), true).weight, 18); eq(K.planned(it, last([8, 8, 8], 20, 7), {}, true).weight, 20); // heute nicht steigern
  const many = { exId: 'leg_press', sets: 3, reps: 12 }; eq(K.suggestion(many, last([5, 5, 5], 60, 7)).weight, 50); eq(K.suggestion(many, last([9, 9, 9], 60, 9)).weight, 55); eq(K.suggestion(many, last([12, 9, 9], 60, 9)).weight, 57.5); eq(K.suggestion(many, last([5, 5, 5], 5, 9)).weight, 2.5);
  eq(K.suggestion({ exId: 'leg_press', sets: 1, reps: 8 }, last([8], 50, 8)).weight, 52.5); eq(K.suggestion({ exId: 'plank', sets: 3, time: 30 }, last([0], 0, 5)), null);
  eq(K.planned(it, last([8, 8, 8], 20, 7), { goblet: { kg: 30, at: 200 } }).weight, 30); eq(K.planned(it, last([8, 8, 8], 20, 7), { goblet: { kg: 30, at: 50 } }).weight, 22); eq(K.planned(it, null).weight, null); eq(K.planned({ exId: 'pushup', sets: 3, reps: 8 }, last([8, 8, 8], 0, 6)).weight, null);
  eq(K.parseNum('22,5'), 22.5); eq(K.parseNum('-3'), 0); eq(K.parseNum('x'), 0);
});
test('Kraft: Einstellungen auf Gerät und Server gleich', () => {
  const old = { level: 2, equipment: ['kh'], days: [], weak: [], weakness: '', own: [], swaps: { 'kraft:A:0': 'goblet' }, weights: { goblet: { kg: 10, at: 5 } }, tests: {} };
  for (const p of [{ swaps: { 'kraft:A:1': 'rdl' } }, { swaps: null }, { weights: { goblet: null } }, { level: 3, equipment: ['band'] }, { days: ['gym', 'home', 'off', 'home', 'home', 'home', 'home'] }, { tests: { 'plank:1969-12-31': 60 } }]) { assert.deepEqual(K.mergeSetup(old, p), mergeSetup(old, p, 100)); assert.deepEqual(K.mergeSetup(null, p), mergeSetup(null, p, 100)); }
  eq(K.mergeSetup(null, null), null); const j = K.joinPatch({ swaps: { a: 'x' }, level: 1 }, { swaps: { b: null } }); assert.deepEqual(j, { swaps: { a: 'x', b: null }, level: 1 }); eq(K.joinPatch({ swaps: { a: 'x' } }, { swaps: null }).swaps, null);
});
test('Kraft: Fortschritt je Übung', () => {
  const log = (date, id, ...sets) => ({ id: date + id, date, exercises: [{ id, name: id, sets }] });
  const logs = [log('2026-03-05', 'goblet', { reps: 8, kg: 20 }, { reps: 6, kg: 22 }), log('2026-03-01', 'goblet', { reps: 8, kg: 16 }), log('2026-03-05', 'goblet', { reps: 8, kg: 18 }), log('2026-03-08', 'goblet', { reps: 8, kg: 20 }), log('2026-03-03', 'goblet', { reps: 12, kg: null })];
  const p = K.progress(logs, 'goblet'); eq(p.unit, 'kg'); assert.deepEqual(p.points.map(x => [x.date, x.value]), [['2026-03-01', 16], ['2026-03-05', 22], ['2026-03-08', 20]]); eq(p.best.date, '2026-03-05'); eq(p.change, 4); eq(p.last.value, 20);
  eq(K.progress([log('2026-03-01', 'plank', { sec: 30 }, { sec: 45 })], 'plank').best.value, 45); eq(K.progress([log('2026-03-01', 'plank', { sec: 30 })], 'plank').unit, 's'); eq(K.progress([log('2026-03-01', 'pushup', { reps: 12, kg: 0 })], 'pushup').unit, 'Wdh.'); eq(K.progress(logs, 'fehlt'), null);
  for (const v of [[16, 22], [20, 20], [0, 3], [30, 120, 125], [1, 3000]]) { const a = K.axis(v); assert.ok(a[0] <= Math.min(...v) && a.at(-1) >= Math.max(...v) && a.length >= 2 && a.length <= 6, v + ' → ' + a); }
});
test('Kraft: Athletik-Tests wirken wie Schwachstellen', () => {
  const keys = tests => weakSpots(K.athlete({ setup: { weak: ['knie'], tests }, today: '2026-03-10' })).map(w => w.key);
  assert.deepEqual(keys({}), ['knie']); assert.deepEqual(keys({ 'plank:2026-03-01': 60 }), ['knie', 'rumpf']); assert.deepEqual(keys({ 'plank:2026-03-09': 130, 'plank:2026-03-01': 60 }), ['knie']); assert.deepEqual(keys({ 'plank:2026-03-01': 120 }), ['knie']);
  assert.deepEqual(K.joinPatch({ tests: { a: 1 } }, { tests: { a: null, b: 2 } }).tests, { a: null, b: 2 });
});
test('Kraft: Einheit über Mitternacht', () => {
  const now = Date.parse('2026-03-09T23:20:00Z'), s = K.toSession({ id: 'fw-x', startedAt: now - 40 * 60000, title: 'Ganzkörper A', phaseKey: 'kraft', key: 'A', results: [{ exId: 'goblet', sets: [{ reps: 6, kg: 20 }] }, { exId: 'plank', sets: [] }] }, { now, tz: TZ, rpe: 7, note: '' });
  eq(s.date, '2026-03-09'); eq(s.end - s.start, 40 * 60000); eq(s.exercises.length, 1); eq(s.rpe, 7); eq('note' in s, false); eq('quick' in s, false);
});
test('Kraft: Sicherungsdatei der Athletik-App', () => {
  const file = JSON.stringify({ athletes: [{ id: 'a', name: 'Testperson', level: 2, equipment: ['koerper', 'kh', 'xx'], weakSpots: ['knie', 'zz'], sessionSetup: [{ equipment: ['band'] }, {}], swaps: { 'kraft:A:0': 'goblet', q: 'weg' }, weights: { goblet: { kg: 12, at: '2026-03-01T10:00:00Z' }, weg: { kg: 1 } }, tests: [{ id: 1, testId: 'plank', value: 90, date: '2026-03-01' }, { id: 2, testId: 'plank', value: null, date: '2026-03-02' }, { id: 3, testId: 'weg', value: 9, date: '2026-03-02' }, { id: 4, testId: 'calf', value: 9, date: 'x' }],
    logs: [{ id: 'l 1', date: '2026-03-05T18:00:00Z', sessionKey: 'A', phase: 'kraft', durationMin: 50, rpe: 8, note: 'x', items: [{ exId: 'goblet', sets: [{ reps: 8, weight: 12 }] }, { exId: 'plank', sets: [{ time: 30 }] }, { exId: 'rdl', sets: [] }] }, { id: 2, date: 'kaputt', items: [] }, { id: 3, date: '2026-03-06T18:00:00Z', items: [] }] }] });
  const [p] = K.readBackup(file, TZ); eq(p.name, 'Testperson'); eq(p.sessions.length, 1); const l = p.sessions[0];
  eq(l.id, 'ath-l1'); eq(l.date, '2026-03-05'); eq(l.rpe, 8); eq(l.exercises.length, 2); assert.deepEqual(l.exercises[0].sets, [{ reps: 8, kg: 12, sec: null }]); eq(l.exercises[1].sets[0].sec, 30); eq(K.readBackup(file, TZ)[0].sessions[0].id, l.id);
  assert.deepEqual(p.setup, { level: 2, equipment: ['kh'], weak: ['knie'], weakness: '', own: [['band'], null], swaps: { 'kraft:A:0': 'goblet' }, weights: { goblet: { kg: 12, at: Date.parse('2026-03-01T10:00:00Z') } }, tests: { 'plank:2026-03-01': 90 } });
  assert.throws(() => K.readBackup('x', TZ), /nicht lesbar/); assert.throws(() => K.readBackup('{}', TZ), /keine Sicherungsdatei/); assert.throws(() => K.readBackup('{"athletes":[]}', TZ), /niemand/);
});
test('Fortschritt: Zeiträume', () => {
  const today = '2026-03-10', sp = (range, day = today, x = {}) => { const s = spans({ range, day, today, ...x }); return [s.from, s.to, s.before.from, s.before.to, s.prev, s.next]; };
  assert.deepEqual(sp('w'), ['2026-03-09', '2026-03-15', '2026-03-02', '2026-03-03', '2026-03-08', null]);
  assert.deepEqual(sp('m'), ['2026-03-01', '2026-03-31', '2026-02-01', '2026-02-10', '2026-02-28', null]);
  assert.deepEqual(sp('m', '2026-02-15'), ['2026-02-01', '2026-02-28', '2026-01-01', '2026-01-31', '2026-01-31', '2026-03-01']);
  assert.deepEqual(sp('q'), ['2026-01-01', '2026-03-31', '2025-10-01', '2025-12-08', '2025-12-31', null]);
  assert.deepEqual(sp('q', '2025-12-31'), ['2025-10-01', '2025-12-31', '2025-07-01', '2025-09-30', '2025-09-30', today]);
  assert.deepEqual(sp('y'), ['2026-01-01', '2026-12-31', '2025-01-01', '2025-03-10', '2025-12-31', null]);
  assert.deepEqual(sp('c', today, { from: '2026-02-01', to: '2026-02-10' }), ['2026-02-01', '2026-02-10', '2026-01-22', '2026-01-31', null, null]);
  eq(spans({ range: 'y', day: '2024-02-29', today: '2024-02-29' }).before.to, '2023-02-28');
});
test('Fortschritt: Training und Erholung', () => {
  const today = '2026-03-10', act = (id, date, type = 'running', dur = 3600, dist = 10000, x = {}) => ({ id, date, type, dur, dist, time: '18:05', ...x }), st = (id, date, min, x = {}) => ({ id, date, start: Date.parse(date + 'T17:00:00Z'), end: Date.parse(date + 'T17:00:00Z') + min * 60000, exercises: [], ...x });
  const nights = (from, n, o = {}) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(from, i), { hrv: 60, rhr: 50, sleep: { total: 27000 }, ...o }]));
  const run = (range, x = {}, day = today) => progress({ today, tz: TZ, range, first: '2025-01-01', span: spans({ range, day, today, from: x.from, to: x.to }), ...x });
  const acts = { '2026-02-05': [act(1, '2026-02-05', 'strength_training', 3000, 0)], '2026-02-10': [act(2, '2026-02-10', 'running', 3600, 10000, { zones: [600, 1200, 0, 0, 0] }), act(3, '2026-02-10', 'hiking', 1800, 3000)], '2026-01-05': [act(4, '2026-01-05')], '2026-03-10': [act(5, today)] };
  const sessions = [st('a', '2026-02-05', 50), st('b', '2026-02-07', 40, { name: 'Beine' }), st('c', '2026-02-08', 10, { quick: true })];
  const days = { ...nights('2026-01-01', 31), ...nights('2026-02-01', 28, { hrv: 64 }), '2026-02-28': { hrv: 20, rhr: 90, sleep: { total: 9000 }, noMeasureMin: 200 } };
  let r = run('m', { acts, sessions, days }, '2026-02-01');
  eq(r.unit, 'day'); eq(r.parts.length, 28); eq(r.running, false); assert.deepEqual(r.sports.strength, { n: 2, dur: 6000, dist: 0, load: 150 }); // Uhr und App zusammen einmal, Quick Session nur als Zeit
  assert.deepEqual(r.sports.run, { n: 1, dur: 3600, dist: 10000, load: 50 }); eq(r.sports.other.n, 1); eq(r.total.n, 4); eq(r.total.dur, 6000 + 3600 + 1800); eq(r.before.sports.run.n, 1); eq(r.before.total.n, 1);
  assert.deepEqual(r.rest, { sleep: 27000, hrv: 64, rhr: 50, kg: null }); eq(r.before.rest.hrv, 60); eq(r.parts[27].rest.hrv, null); eq(r.parts[0].rest.hrv, 64); assert.deepEqual(r.units.map(u => u.id), ['g2', 'g3', 'sc', 'sb', 'g1']); eq(r.units[3].name, 'Beine');
  r = run('q', { acts, sessions, days }); eq(r.unit, 'week'); eq(r.parts[0].from, '2026-01-01'); eq(r.parts[0].to, '2026-01-04'); eq(r.parts.at(-1).to, '2026-03-31'); eq(r.running, true); eq(r.to, today); eq(r.parts.reduce((s, p) => s + (p.sports.run?.n || 0), 0), 3); eq(r.next, null); eq(r.prev, '2025-12-31');
  r = run('y', { acts, sessions, days }); eq(r.unit, 'month'); eq(r.parts.length, 12); eq(r.parts[2].rest.hrv, null); eq(r.before.total, null); eq(r.before.strength, false); assert.deepEqual(r.before.sports, {}); eq(r.strength, true); eq(run('y', {}, '2025-06-01').strength, false);
  // Kein Vergleich, wenn der Zeitraum davor nicht ganz erfasst ist
  r = run('m', { acts, days, first: '2026-01-02' }, '2026-02-01'); eq(r.before, null); eq(r.since, null); eq(run('m', { first: '2026-02-05' }, '2026-02-01').since, '2026-02-05'); eq(run('m', { first: '2026-02-01' }, '2026-02-01').prev, null);
  eq(run('c', { from: '2026-01-01', to: '2026-01-31' }).unit, 'day'); eq(run('c', { from: '2025-12-01', to: '2026-01-31' }).unit, 'week'); eq(run('c', { from: '2025-01-01', to: today }).unit, 'month');
  r = run('m', { first: '2026-02-01', acts, days, imp: { from: '2024-01-01', to: '2026-01-31', acts: null } }, '2026-02-01'); eq(r.before.train, false); eq(r.before.rest.hrv, 60); // nur Körperwerte übernommen
  eq(run('m', { first: '2026-02-01', acts, imp: { from: '2024-01-01', to: '2026-01-31', acts: { from: '2024-01-01', to: '2026-01-31' } } }, '2026-02-01').before.train, true);
  r = run('w', { first: null }); eq(r.empty, true); eq(r.before, null); eq(r.total.n, 0);
});
test('TrainingPeaks: Dateien lesen', () => {
  const T = '2026-03-10', H = 'Title,WorkoutType,WorkoutDescription,WorkoutDay,DistanceInMeters,TimeTotalInHours,HeartRateAverage,HRZone1Minutes,HRZone2Minutes,HRZone6Minutes';
  let r = TP.readCsv(`\uFEFF${H}\r\n"Lang, ""ruhig""",Run,"a\nb",2024-05-31,15000,1.5,140,60,20,10\r\nPlan,Bike,,2024-06-01,,,,,,\r\nFrei,Day Off,,2024-06-02,,,,,,\r\nZukunft,Run,,2026-03-11,1,1,,,,\r\nKaputt,Run,,2024-02-31,1,1,,,,\r\nBerg,Mtn Bike,,2024-06-03,20000,1,,1,,\r\n`, T);
  assert.deepEqual(r.acts, { '2024-05-31': [{ type: 'running', name: 'Lang, "ruhig"', dur: 5400, dist: 15000, avgHr: 140, zones: [3600, 1200, 0, 0, 600] }], '2024-06-03': [{ type: 'mountain_biking', name: 'Berg', dur: 3600, dist: 20000, avgHr: null }] }); eq(r.planned, 1); eq(r.bad, 2);
  r = TP.readCsv('Timestamp;Type;Value\n31.05.2024 06:00;Weight Kilograms;75,46\n31.05.2024 06:00;Sleep Hours;7,5\n31.05.2024 06:00;Pulse;480\n31.05.2024 06:00;Weight (lbs);165\n31.05.2024 06:00;Body Fat;12\n', T);
  assert.deepEqual(r.days, { '2024-05-31': { kg: 74.8, sleep: 27000 } }); eq(r.bad, 1); assert.deepEqual(r.other, { 'Body Fat': 1 });
  eq(Object.keys(TP.readCsv('Timestamp,Type,Value\n5/31/2024 6:00:00 AM,HRV,60\n6/1/2024 6:00:00 AM,HRV,61\n', T).days).join(), '2024-05-31,2024-06-01');
  assert.throws(() => TP.readCsv('Timestamp,Type,Value\n5/6/2024,HRV,60\n', T), /nicht eindeutig/); eq(TP.readCsv('a,b\n1,2', T), null);
  assert.deepEqual(['1.5', '1,5', '1,234.5', '1.234,5', '', 'x'].map(TP.number), [1.5, 1.5, 1234.5, 1234.5, null, null]);
  const a = { acts: { d: [1, 2] }, days: { d: { kg: 1 } }, planned: 1, bad: 0, other: {} }; assert.deepEqual(TP.merge([a, { ...a, acts: { d: [1] }, days: { d: { rhr: 2 } } }]), { acts: { d: [1, 2] }, days: { d: { kg: 1, rhr: 2 } }, planned: 2, bad: 0, other: {} });
});
test('TrainingPeaks: Watt beim Rad', () => {
  const r = TP.readCsv('WorkoutType,WorkoutDay,DistanceInMeters,TimeTotalInHours,HeartRateAverage,PowerAverage\nBike,2024-05-01,30000,1,130,181.6\nRun,2024-05-02,10000,1,140,250\nBike,2024-05-03,30000,1,130,\n', '2026-03-10'), w = Object.values(r.acts).map(l => l[0].watts); assert.deepEqual(w, [182, undefined, undefined]);
  const clean = (type, watts) => I.cleanImport({ acts: [{ date: '2024-05-01', list: [{ type, dur: 3600, watts }] }] }, () => true).acts['2024-05-01'][0].watts; assert.deepEqual([clean('cycling', 182), clean('cycling', 'x'), clean('cycling', 9999), clean('running', 250)], [182, undefined, undefined, undefined]);
  const a = (id, o) => ({ id, date: '2024-05-01', type: 'cycling', dur: 3600, avgHr: 130, ...o }); assert.deepEqual(Y.withoutWatts({ x: [a('tp1'), a('2'), a('tp3', { watts: 180 }), a('tp4', { avgHr: null }), a('tp5', { type: 'running' })] }, 50, '2026-03-10'), { n: 2, imported: 1 });
});
test('TrainingPeaks: Garmin gewinnt', () => {
  const o = I.overlay({ days: { a: { date: 'a', hrv: 60, gKg: 70 } }, acts: { a: [{ id: 1, type: 'running' }], c: [{ id: 2, type: 'triathlon' }] }, sessions: [{ date: 'b' }], weights: { b: { kg: 71 } }, impDays: { a: { hrv: 50, rhr: 48, kg: 80 }, b: { kg: 81 }, c: { kg: 82 } }, impActs: { a: [{ id: 'x', type: 'running' }, { id: 'y', type: 'cycling' }], b: [{ id: 'z', type: 'strength_training' }] } });
  eq(o.days.a.hrv, 60); eq(o.days.a.rhr, 48); assert.deepEqual(o.acts.a.map(x => x.id), [1, 'y']); eq(o.acts.b, undefined); assert.deepEqual(o.kg, { a: 70, b: 71, c: 82 });
  const c = I.covers('2025-06-01', { from: '2023-01-01', to: '2025-05-25' }); eq(c('2024-01-01', '2024-12-31'), true); eq(c('2025-01-01', '2025-12-31'), true); eq(c('2022-01-01', '2022-12-31'), false);
  eq(I.covers('2025-06-01', { from: '2023-01-01', to: '2024-01-01' })('2024-01-01', '2024-12-31'), false); eq(I.covers(null, null)('2024-01-01', '2024-12-31'), false);
});
// ZIP mit einer gepackten CSV, wie es der Export liefert
await (async () => {
  const csv = Buffer.from('Timestamp,Type,Value\n2024-01-01 06:00:00,Pulse,48\n'), data = deflateRawSync(csv), name = Buffer.from('metrics.csv'), local = Buffer.alloc(30), dir = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
  dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(csv.length, 24); dir.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + data.length, 16);
  const [t] = await TP.texts(new Blob([local, name, data, dir, name, end])), bad = await TP.texts(new Blob(['PK kaputt, viel zu kurz und ohne Verzeichnis'])).catch(e => e.message);
  test('TrainingPeaks: ZIP', () => { assert.deepEqual(TP.readCsv(t, '2026-01-01').days, { '2024-01-01': { rhr: 48 } }); assert.match(bad, /beschädigt/); });
})();
console.log(`Rechenmodell: ${ok} Prüfungen bestanden${process.exitCode ? ', es gibt FEHLER' : ''}`);
