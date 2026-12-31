// BikeFit Lab: Winkel mit bekannten Werten und ein gerechnetes Bein auf einem Kurbeltrieb. Alle Zahlen sind erfunden.
import assert from 'node:assert/strict';
import * as M from '../../app/bikefit/motion.js';
import * as A from '../../app/bikefit/advice.js';
import { rate, RANGES, SOURCES } from '../../app/bikefit/refs.js';

let n = 0;
const test = (name, f) => { try { f(); n++; } catch (e) { console.error(`FEHLER ${name}\n`, e); process.exitCode = 1; } };
const near = (a, b, d, what = '') => assert.ok(Math.abs(a - b) <= d, `${what}: ${a} statt ${b} (Spielraum ${d})`);

// Fahrer aus Stäben, Maße in Bildpunkten: Hüfte fest, Fuß auf dem Pedal, Knie über die Längen von Ober- und Unterschenkel.
const R = 60, BB = [600, 900], HIP = [470, 390], THIGH = 285, SHANK = 275;
function rider(deg, dir = 1, k = 1) {
  const a = deg * Math.PI / 180, toe = [BB[0] + R * Math.sin(a), BB[1] - R * Math.cos(a)], tilt = 15 * Math.PI / 180;
  const ankle = [toe[0] - 75 * Math.cos(tilt), toe[1] - 75 * Math.sin(tilt) - 30], heel = [ankle[0] - 28, ankle[1] + 26];
  const d = Math.hypot(ankle[0] - HIP[0], ankle[1] - HIP[1]), q = (THIGH ** 2 - SHANK ** 2 + d * d) / (2 * d), h = Math.sqrt(THIGH ** 2 - q * q), u = [(ankle[0] - HIP[0]) / d, (ankle[1] - HIP[1]) / d];
  const knee = [HIP[0] + u[0] * q + u[1] * h, HIP[1] + u[1] * q - u[0] * h];
  const p = { shoulder: [800, 160], elbow: [850, 330], wrist: [980, 420], hip: HIP, knee, ankle, heel, toe };
  return Object.fromEntries(Object.entries(p).map(([n, [x, y]]) => [n, [(dir === 1 ? x : 1200 - x) * k, y * k]]));
}
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, noise = s => s * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
function film({ rpm = 85, fps = 30, sec = 10, jitter = 0, dir = 1, start = 40 } = {}) {
  const side = dir === 1 ? 'right' : 'left', other = dir === 1 ? 'left' : 'right';
  const mark = p => Object.fromEntries(Object.entries(p).map(([n, [x, y]]) => [n, [x + noise(jitter), y + noise(jitter), 0.95]]));
  return Array.from({ length: Math.round(fps * sec) }, (_, i) => { const t = i / fps, d = start + t * rpm * 6; return { t, [side]: mark(rider(d, dir)), [other]: mark(rider(d + 180, dir)) }; });
}
const truth = k => { const l = Array.from({ length: 3600 }, (_, i) => M.anglesOf(rider(i / 10), 1)[k]); return { min: Math.min(...l), max: Math.max(...l), bottom: l[1800] }; };
const KNEE = truth('knee'), HIPS = truth('hip');

test('Innenwinkel: bekannte Werte', () => {
  near(M.inner([0, 0], [0, 10], [0, 20]), 180, 1e-9); near(M.inner([0, 0], [0, 10], [10, 10]), 90, 1e-9);
  near(M.inner([0, 0], [0, 10], [0, 0]), 0, 1e-9); near(M.inner([10, 0], [0, 0], [10, 10]), 45, 1e-9);
  near(M.inner([1, 0], [0, 0], [Math.cos(2.5), Math.sin(2.5)]), 2.5 * 180 / Math.PI, 1e-9);
});
test('Neigung: Vorzeichen und Fahrtrichtung', () => {
  near(M.incline([0, 100], [100, 0], 1), 45, 1e-9); near(M.incline([100, 100], [0, 0], -1), 45, 1e-9);
  near(M.incline([0, 100], [100, 100], 1), 0, 1e-9); near(M.incline([0, 100], [0, 0], 1), 90, 1e-9);
});
test('Fuß: Spitze nach unten ist positiv', () => { near(M.ANGLES.foot.of({ heel: [0, 0], toe: [10, 10] }, 1), 45, 1e-9); near(M.ANGLES.foot.of({ heel: [10, 0], toe: [0, 10] }, -1), 45, 1e-9); });
test('Seitenverhältnis: Punkte der KI in echte Bildpunkte', () => {
  const marks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 1 }));
  marks[24] = { x: 0.5, y: 0.25 }; marks[26] = { x: 0.5, y: 0.5 }; marks[28] = { x: 0.5 + 0.25 * 1920 / 1080, y: 0.5 };
  const quer = M.toFrame(marks, 0, 1080, 1920).right; near(M.inner(quer.hip, quer.knee, quer.ankle), 90, 1e-9);
  marks[28] = { x: 0.7, y: 0.6 }; const p = M.toFrame(marks, 0, 1080, 1920).right, naive = M.inner([0.5, 0.25], [0.5, 0.5], [0.7, 0.6]);
  near(M.inner(p.hip, p.knee, p.ankle), 90 + Math.atan(0.1 * 1920 / (0.2 * 1080)) * 180 / Math.PI, 1e-6); assert.ok(Math.abs(naive - M.inner(p.hip, p.knee, p.ankle)) > 10);
});
test('Blickrichtung', () => { assert.equal(M.direction(film({ sec: 1 })), 1); assert.equal(M.direction(film({ sec: 1, dir: -1 })), -1); });
for (const [rpm, fps, tol] of [[60, 30, 1], [85, 30, 1.5], [110, 30, 2.5], [90, 60, 1.5], [75, 25, 1.5]]) test(`Bein auf der Kurbel, ${rpm} U/min, ${fps} Bilder/s`, () => {
  const a = M.analyse(film({ rpm, fps }), { near: 'right' });
  near(a.cadence, rpm, rpm * 0.02, 'Trittfrequenz'); near(a.turns.length, rpm / 6 - 1, 1.2, 'Umdrehungen');
  near(a.stats.knee.max, KNEE.max, tol, 'Knie gestreckt'); near(a.stats.knee.min, KNEE.min, tol, 'Knie gebeugt'); near(a.stats.knee.bottom, KNEE.bottom, tol, 'Knie unten');
  near(a.stats.hip.min, HIPS.min, tol, 'Hüfte'); near(a.stats.trunk.mean, M.incline(HIP, [800, 160], 1), 0.2, 'Oberkörper'); near(a.ratio, 1, 0.05);
  assert.equal(a.stats.knee.curve.length, 37);
});
test('Links und rechts gespiegelt gleich', () => { const l = M.analyse(film({ dir: -1 }), { near: 'left' }), r = M.analyse(film(), { near: 'right' }); for (const k of Object.keys(M.ANGLES)) near(l.stats[k].max, r.stats[k].max, 0.01, k); near(l.cadence, r.cadence, 0.01); });
test('Rauschen, Ausreißer, Lücken und vertauschte Beine', () => {
  const f = film({ jitter: 5 });
  [30, 77, 140, 201].forEach(i => { f[i].right.knee = [f[i].right.knee[0] + 160, f[i].right.knee[1] - 90, 0.9]; });
  [50, 51, 120].forEach(i => { const l = f[i].left; f[i].left = f[i].right; f[i].right = l; });
  [90, 91, 180].forEach(i => { f[i].left = f[i].right = null; }); f[220].right.ankle[2] = 0.1;
  const a = M.analyse(f, { near: 'right' });
  near(a.stats.knee.max, KNEE.max, 3, 'Knie gestreckt'); near(a.stats.knee.min, KNEE.min, 3, 'Knie gebeugt'); near(a.cadence, 85, 2);
});
test('Lange Lücke: keine erfundenen Werte', () => {
  const f = film(); for (let i = 100; i < 140; i++) f[i].right.knee[2] = 0.1;
  const a = M.analyse(f, { near: 'right' }); assert.equal(a.angles[120].knee, null); assert.equal(a.angles[120].hip, null); assert.notEqual(a.angles[120].trunk, null); near(a.stats.knee.max, KNEE.max, 1.5);
});
test('Zu wenige Umdrehungen, kein Mensch, stilles Bild', () => {
  const kurz = M.analyse(film({ sec: 1.5 }), { near: 'right' }); assert.equal(kurz.enough, false); assert.equal(kurz.stats.knee, null);
  const leer = M.analyse(Array.from({ length: 20 }, (_, i) => ({ t: i / 30, left: null, right: null })), { near: 'left' }); assert.equal(leer.points.length, 0); assert.equal(leer.enough, false);
  const still = M.analyse(film({ rpm: 0, jitter: 2 }), { near: 'right' }); assert.equal(still.enough, false);
  const bild = M.analyse([film()[0]], { near: 'right' }); near(bild.angles[0].knee, M.anglesOf(rider(40), 1).knee, 1e-9);
});
test('Schräge Kamera macht die Fußbahn schmal', () => { const f = film(); f.forEach(x => ['left', 'right'].forEach(s => Object.values(x[s]).forEach(p => { p[0] *= 0.8; }))); near(M.analyse(f, { near: 'right' }).ratio, 0.8, 0.04); });
test('Korrektur für alle Bilder dreht sich mit', () => {
  // Die KI setzt das Knie immer gleich falsch, bezogen auf den Oberschenkel. Ein Bild zu berichtigen muss für alle reichen.
  const f = film(), want = f.map(x => x.right.knee.slice(0, 2)), hip = f.map(x => x.right.hip);
  f.forEach((x, i) => { const v = [want[i][0] - hip[i][0], want[i][1] - hip[i][1]]; x.right.knee = [hip[i][0] + v[0] * 1.02 + v[1] * 0.06, hip[i][1] + v[1] * 1.02 - v[0] * 0.06, 0.9]; });
  const raw = M.analyse(f, { near: 'right' }); assert.ok(Math.abs(raw.stats.knee.max - KNEE.max) > 5);
  const i = M.bottomFrame(raw, f), p = raw.points[i].base, all = { knee: M.toLocal(p, 'knee', [want[i][0] - p.knee[0], want[i][1] - p.knee[1]]) }, a = M.analyse(f, { near: 'right', all });
  near(a.stats.knee.max, KNEE.max, 1.5, 'nach Korrektur'); near(a.stats.knee.min, KNEE.min, 1.5, 'nach Korrektur');
  const one = M.analyse(f, { near: 'right', all, one: { 10: { knee: [500, 500] } } }); assert.deepEqual(one.points[10].knee, [500, 500]);
});
test('Bild zum Prüfen liegt am unteren Punkt', () => { const f = film(), a = M.analyse(f, { near: 'right' }), i = M.bottomFrame(a, f), ph = ((a.phase[i] % 360) + 360) % 360; assert.ok(Math.abs(ph - 180) <= 20); });
test('Bewertung: nur Knie unten, nur geprüft', () => {
  const r = (v, x = {}) => rate(v, { checked: true, effort: 'mix', ok: true, ...x }).color;
  assert.equal(r(180 - 35), 'green'); assert.equal(r(180 - 30), 'green'); assert.equal(r(180 - 43), 'green'); assert.equal(r(180 - 25), 'yellow'); assert.equal(r(180 - 48), 'yellow'); assert.equal(r(180 - 15), 'red'); assert.equal(r(180 - 60), 'red');
  assert.equal(r(145, { checked: false }), 'gray'); assert.equal(r(145, { ok: false }), 'gray'); assert.equal(r(null), 'gray');
  assert.equal(r(180 - 31, { effort: 'easy' }), 'yellow'); assert.equal(r(180 - 31, { effort: 'hard' }), 'green');
  for (const e of Object.values(RANGES)) assert.ok(e.from < e.to);
  for (const s of Object.values(SOURCES)) assert.match(s.doi, /^10\.\d{4,}\//);
});
// Vorschläge
const fit = (bend, x = {}, stats = {}) => ({ bike: 'a', type: 'road', grip: 'hoods', effort: 'mix', goal: 'mid', side: 'right', level: 'good', checked: true, sizes: {}, stats: { knee: { min: 70, max: 185 - bend, mean: 110, range: 70, bottom: 180 - bend }, trunk: { min: 34, max: 38, mean: 36, range: 4 }, ...stats }, ...x }), kinds = (...a) => A.advise(...a).map(t => t.kind);
test('Vorschläge: nur mit geprüfter Messung, Richtung stimmt', () => {
  assert.deepEqual(kinds(fit(60, { checked: false })), ['first']); assert.deepEqual(kinds(fit(60, { level: 'bad' })), ['first']); assert.deepEqual(kinds(fit(36)), ['keep']);
  const hoch = A.advise(fit(55))[0], tief = A.advise(fit(18))[0]; assert.equal(hoch.dir, 1); assert.match(hoch.title, /höher/); assert.equal(tief.dir, -1); assert.match(tief.title, /tiefer/); assert.doesNotMatch(hoch.text, /gerechnet/); // ohne Radstand keine Millimeter
});
test('Vorschläge: kleine Abweichung erst nach zweiter Messung mit gleichem Sattel', () => {
  const now = fit(47, { sizes: { saddle: 700 } }); assert.deepEqual(kinds(now), ['repeat']); assert.deepEqual(kinds(now, { before: [fit(46, { sizes: { saddle: 700 } })] }), ['saddle']);
  for (const old of [fit(46, { sizes: { saddle: 690 } }), fit(36, { sizes: { saddle: 700 } }), fit(25, { sizes: { saddle: 700 } }), fit(46, { bike: 'b', sizes: { saddle: 700 } }), fit(46, { grip: 'drops', sizes: { saddle: 700 } })]) assert.deepEqual(kinds(now, { before: [old] }), ['repeat']);
});
test('Fahrziel ändert Vorschläge, nie die Knie-Bewertung', () => {
  assert.deepEqual(kinds(fit(36, { goal: 'comfort' })), ['bar']); assert.deepEqual(kinds(fit(55, { goal: 'comfort' })), ['saddle', 'bar']); assert.deepEqual(kinds(fit(36, { goal: 'race' })), ['keep', 'aero']);
  assert.deepEqual(kinds(fit(36, { goal: 'comfort' }, { trunk: { mean: 48 } })), ['keep']); assert.deepEqual(kinds(fit(36, { goal: 'comfort', type: 'tri', grip: 'aero' }, { trunk: { mean: 18 } })), ['keep', 'bar']); assert.deepEqual(kinds(fit(36, { goal: 'comfort' }, { trunk: null })), ['keep']);
  for (const goal of ['comfort', 'mid', 'race']) for (const b of [10, 36, 60]) for (const t of A.advise(fit(b, { goal }))) { assert.ok(t.source in SOURCES); assert.doesNotMatch(t.text, /Verletzung|undefined|NaN/); }
});
test('Sattelhöhe: Millimeter passen zum gerechneten Bein', () => {
  // Hüfte auf der Linie zum Knöchel verschieben und den neuen Kniewinkel rechnen.
  const mm = A.saddleShift(420, 410, 48, 43), len = A.reachOf(420, 410, 48) + mm, inner = Math.acos((420 ** 2 + 410 ** 2 - len ** 2) / (2 * 420 * 410)) * 180 / Math.PI; near(180 - inner, 43, 1e-6); assert.ok(mm > 10 && mm < 20, String(mm)); assert.ok(A.saddleShift(420, 410, 25, 30) < 0);
  assert.match(A.advise(fit(55), { legs: { thigh: 420, shank: 410 } })[0].text, /etwa \d+ mm/);
});
test('Radmaße aus dem Bild: bekannte Längen, beide Richtungen, schiefe Kamera', () => {
  const mm = { rear: [-410, -5], front: [590, -5], bb: [0, -75], saddle: [-200, 600], nose: [-55, 595], bar: [430, 540] }, want = { saddle: Math.round(Math.hypot(200, 675)), setback: 55, drop: 60, reach: 485, base: 1000 };
  for (const dir of [1, -1]) for (const roll of [0, 4, -4]) { const w = roll * Math.PI / 180, p = Object.fromEntries(Object.entries(mm).map(([k, [x, y]]) => { const a = x * dir * 0.6, b = -y * 0.6; return [k, [900 + a * Math.cos(w) - b * Math.sin(w), 700 + a * Math.sin(w) + b * Math.cos(w)]]; })), m = A.measure(p, 1000); assert.deepEqual(m.sizes, want); near(m.mmPerPixel, 1 / 0.6, 1e-9); }
  assert.equal(A.measure({ ...mm, front: mm.rear }, 1000), null);
  const l = A.legsOf(film().map(f => f.right), 2); near(l.thigh, 2 * THIGH, 1e-6); near(l.shank, 2 * SHANK, 1e-6);
});
test('Vergleich: kleine Unterschiede gelten als Messfehler', () => {
  const c = A.compare(fit(45), fit(38, {}, { trunk: { mean: 38 } })); const knee = c.rows[0]; assert.deepEqual([knee.from, knee.to, knee.diff, knee.clear], [45, 38, -7, true]); assert.equal(c.rows.find(r => r.label === 'Oberkörper').clear, false); assert.equal(c.fair, true); assert.equal(A.compare(fit(45), fit(38, { grip: 'drops' })).fair, false);
});
console.log(process.exitCode ? `BikeFit: ${n} Prüfungen bestanden, es gibt FEHLER` : `BikeFit: ${n} Prüfungen bestanden`);
