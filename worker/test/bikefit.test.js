// BikeFit Lab: Winkel mit bekannten Werten und ein gerechnetes Bein auf einem Kurbeltrieb. Alle Zahlen sind erfunden.
import assert from 'node:assert/strict';
import * as M from '../../app/bikefit/motion.js';
import * as Fr from '../../app/bikefit/front.js';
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

// ---------- Von vorn und hinten ----------
// Räumlicher Fahrer vor einer echten Lochkamera: x nach links vom Fahrer aus, y nach vorn, z nach oben, alles in mm. out: so weit steht das Knie neben der Linie Hüfte–Knöchel.
const R3 = { thigh: 430, shank: 420, hip: 90, foot: 120, hipZ: 740, hipY: -200 };
function rider3(phase, { left = 20, right = 20, roll = 0, sway = 0 }) {
  const p = {}, w = phase * Math.PI / 180, s = sway * Math.sin(w), tip = roll * Math.sin(w) * Math.PI / 180;
  for (const [n, k, ph, out] of [['left', 1, w, left], ['right', -1, w + Math.PI, right]]) {
    const hip = [k * R3.hip + s, R3.hipY, R3.hipZ - k * R3.hip * Math.sin(tip)], ank = [k * R3.foot, 170 * Math.sin(ph) - 60, 170 * Math.cos(ph) + 90], d = ank.map((v, i) => v - hip[i]), L = Math.hypot(...d), a = (L * L + R3.thigh ** 2 - R3.shank ** 2) / (2 * L), h = Math.sqrt(R3.thigh ** 2 - a * a), u = d.map(v => v / L), fw = [0, -u[2], u[1]], f = Math.hypot(...fw), knee = hip.map((v, i) => v + u[i] * a + fw[i] / f * h + (i ? 0 : k * out));
    p[n] = { hip, knee, ankle: ank, shoulder: [k * 190 + s * 1.5, 250, 1180], elbow: [k * 230, 420, 950], wrist: [k * 210, 560, 900] };
  }
  return p;
}
function film3({ view = 'front', away = 4000, rpm = 85, sec = 10, jitter = 0, flip = () => false, ...body } = {}) {
  const way = view === 'front' ? 1 : -1, f = 1400, cam = q => { const depth = away - way * q[1]; return [540 + way * q[0] * f / depth, 960 - (q[2] - 700) * f / depth, 0.95]; }; let z = 7; const r = () => { z = (z * 16807) % 2147483647; return (z / 2147483647 - 0.5) * 2 * jitter; };
  return Array.from({ length: Math.round(sec * 30) }, (_, i) => { const t = i / 30, p = rider3(t * rpm * 6, body), o = { t }; for (const s of ['left', 'right']) o[flip(i) ? (s === 'left' ? 'right' : 'left') : s] = Object.fromEntries(Object.entries(p[s]).map(([n, q]) => { const c = cam(q); return [n, [c[0] + r(), c[1] + r(), c[2]]]; })); return o; });
}
const PCT = 100 / 830; // mm in Prozent der fast gestreckten Beinlänge
test('Von vorn und hinten: Kniebahn je Seite, richtige Seite, Trittfrequenz', () => {
  for (const view of ['front', 'back']) {
    const a = Fr.analyse(film3({ view, left: 60, right: -25, jitter: 2 }), { view }); assert.ok(a.enough); near(a.cadence, 85, 1.5, view); assert.equal(a.swapped, 0);
    near(a.knee.left.out, 60 * PCT, 2.5, `${view} links`); near(a.knee.right.out, -25 * PCT, 2.5, `${view} rechts`); assert.equal(a.knee.left.curve.length, 37); assert.ok(Fr.sides(a)[0].clear);
  }
});
test('Zwei Meter Abstand reichen: gleicher Unterschied zwischen links und rechts wie bei vier Metern', () => {
  for (const view of ['front', 'back']) { const [nah, fern] = [2000, 4000].map(away => Fr.analyse(film3({ view, away, left: 60, right: -25 }), { view }).knee); near(nah.left.out - nah.right.out, fern.left.out - fern.right.out, 1, view); near(nah.left.out, fern.left.out, 1.5, view); }
});
test('Von vorn: gleiche Beine ergeben keinen Unterschied', () => { const a = Fr.analyse(film3({ left: 30, right: 30, jitter: 3 }), { view: 'front' }); for (const r of Fr.sides(a)) assert.ok(!r.clear && r.diff <= 2, JSON.stringify(r)); });
test('Von hinten: einzelne vertauschte Seiten werden erkannt, falsche Ansicht gemeldet', () => {
  const f = film3({ view: 'back', left: 60, right: 0, flip: i => i % 11 < 2 }), a = Fr.analyse(f, { view: 'back' }); near(a.knee.left.out, 60 * PCT, 2.5); near(a.knee.right.out, 0, 2.5); assert.ok(a.swapped > 0.1 && a.swapped < 0.3);
  const wrong = Fr.analyse(film3({ view: 'back' }), { view: 'front' }); assert.equal(wrong.swapped, 1); assert.match(JSON.stringify(Fr.quality(wrong, f)), /wirklich von vorn/);
});
test('Hüfte: Kippen und seitliche Bewegung von hinten', () => {
  const a = Fr.analyse(film3({ view: 'back', roll: 3, sway: 15 }), { view: 'back' }); near(a.body.hipsMove.v, 6, 0.8); near(a.body.hipSway.v, 30 / 380 * 100, 1.5); near(a.body.hips.v, 0, 0.5); near(a.body.elbows, 460 / 380 * 100, 8);
  const ruhig = Fr.analyse(film3({ view: 'back' }), { view: 'back' }); near(ruhig.body.hipsMove.v, 0, 0.3); near(ruhig.body.hipSway.v, 0, 0.3);
});
test('Von vorn: Korrektur für alle Bilder, für ein Bild, Lücken und zu kurze Videos', () => {
  const f = film3({ left: 20, right: 20 }), base = Fr.analyse(f, { view: 'front' }), a = Fr.analyse(f, { view: 'front', all: { kneeL: [15, 0] } }); near(a.knee.left.out - base.knee.left.out, 15 / base.leg * 100, 0.05); near(a.knee.right.out, base.knee.right.out, 1e-9);
  const one = Fr.analyse(f, { view: 'front', all: { kneeL: [15, 0] }, one: { 9: { kneeL: [300, 400] } } }); near(one.points[9].kneeL[0], 300, 1e-6); near(one.points[9].kneeL[1], 400, 1e-6);
  const i = Fr.checkFrame(base, f), ph = ((base.phase[i] % 360) + 360) % 360; assert.ok(Math.abs(ph - 180) <= 25);
  for (const x of [film3({ sec: 1.5 }), film3({ rpm: 0, jitter: 2 }), [{ t: 0, left: null, right: null }]]) { const k = Fr.analyse(x, { view: 'front' }); assert.equal(k.enough, false); assert.equal(k.knee.left, null); assert.equal(k.body, null); assert.equal(Fr.quality(k, x).level, 'bad'); assert.equal(Fr.sides(k), null); }
  const loch = film3({ left: 40 }); for (let j = 100; j < 130; j++) loch[j].left.knee[2] = 0.1; const l = Fr.analyse(loch, { view: 'front' }); assert.equal(l.points[115].kneeL, null); near(l.knee.left.out, Fr.analyse(film3({ left: 40 }), { view: 'front' }).knee.left.out, 0.6);
});
test('Körperfläche: Quadratmeter über den Lenker, Schwankung, Umriss muss zum Körper passen', () => {
  near(Fr.squareMeters(0.1, 1000, 2000, { barL: [300, 900], barR: [700, 900] }, 400), 0.2, 1e-9); assert.equal(Fr.squareMeters(0.1, 1000, 2000, { barL: [300, 900], barR: [305, 900] }, 400), null);
  assert.equal(Fr.area([0.1, 0.1]), null); const a = Fr.area([0.1, 0.1, 0.1, 0.11, 0.09, 0.1]); near(a.share, 0.1, 1e-9); assert.ok(a.spread > 0 && a.spread < 11); assert.equal(Fr.fits(1, 6), false); assert.equal(Fr.fits(6, 6), true);
});
test('Vergleich von vorn: nur klare Unterschiede zählen', () => {
  const m = (o, area) => ({ view: 'front', type: 'tri', grip: 'aero', effort: 'mix', stats: {}, front: { ...Fr.shrink(Fr.analyse(film3({ left: o, right: 0 }), { view: 'front' })), area } }), c = Fr.compare(m(90, 0.4), m(0, 0.38)), r = n => c.rows.find(x => x.label.startsWith(n));
  assert.equal(r('Knie links').clear, true); assert.equal(r('Knie rechts').clear, false); assert.equal(r('Körperfläche').clear, false); assert.equal(r('Körperfläche').to, 0.38); assert.equal(c.fair, true); assert.equal(Fr.compare(m(0, 0.4), { ...m(0, 0.3), view: 'back' }).fair, false);
});
test('Kopfhöhe von der Seite', () => { const f = film(); f.forEach(x => { x.ears = [[0, 0, 0], [x.right.shoulder[0] + 40, x.right.shoulder[1] - 50, 0.9]]; }); const a = M.analyse(f, { near: 'right' }), p = a.points[50]; near(M.headOf(a, f), 50 / Math.hypot(p.shoulder[0] - p.hip[0], p.shoulder[1] - p.hip[1]) * 100, 0.5); assert.equal(M.headOf(a, film()), null); });
console.log(process.exitCode ? `BikeFit: ${n} Prüfungen bestanden, es gibt FEHLER` : `BikeFit: ${n} Prüfungen bestanden`);
