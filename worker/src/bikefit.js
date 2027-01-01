// BikeFit Lab: gespeicherte Messungen prüfen. Nur Zahlen und eine kurze Notiz, nie Bilder, Videos oder Gelenkpunkte. Geht nie an die KI.
import { BadRequest, isObj, list, numIn, optional, text } from './input.js';

export const MAX_FITS = 200;
// Ansicht von vorn und hinten (seit 1.43): [von, bis]. Prozent der Beinlänge oder der Schulterbreite, Hüfte in Grad, Fläche in m².
const KNEE = { out: [-100, 100], path: [0, 200] }, BODY = { hipsMove: [0, 90], hipSway: [0, 300], shoulderSway: [0, 300], elbows: [0, 500] };
export const ANGLES = ['knee', 'hip', 'trunk', 'shoulder', 'elbow', 'ankle', 'foot'];
const TYPES = { road: ['hoods', 'tops', 'drops'], tri: ['aero', 'base'], gravel: ['hoods', 'tops', 'drops'] };
// Maße am Rad in Millimetern: [von, bis, Name]
export const SIZES = { saddle: [400, 1000, 'Sattelhöhe'], setback: [-200, 300, 'Sattelversatz'], drop: [-200, 300, 'Überhöhung'], reach: [200, 1000, 'Abstand zum Lenker'], crank: [120, 200, 'Kurbellänge'], base: [800, 1400, 'Radstand'] };
export const TESTS = { kea: [60, 190, 'Beinstreckung im Liegen'], floor: [0, 60, 'Finger zum Boden'] };
const one = (v, options, fallback) => (options.includes(v) ? v : fallback), round = v => (v === null ? null : Math.round(v * 10) / 10), isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export function cleanSizes(b) {
  const out = {};
  for (const [k, [lo, hi, label]] of Object.entries(SIZES)) { const v = optional(b?.[k], lo, hi, label); if (v !== null) out[k] = Math.round(v); }
  return out;
}
function cleanFront(b) {
  const out = {}, knee = k => { const v = isObj(b?.[k]) ? Object.fromEntries(Object.entries(KNEE).map(([n, [lo, hi]]) => [n, round(numIn(b[k][n], lo, hi))])) : {}; if (v.out == null || v.path == null) throw new BadRequest('Diese Messung ist nicht vollständig.'); const curve = list(b[k].curve, 37).map(x => round(numIn(x, -200, 200))); return { ...v, ...(curve.length === 37 && !curve.includes(null) ? { curve } : {}) }; };
  out.left = knee('left'); out.right = knee('right');
  for (const [k, [lo, hi]] of Object.entries(BODY)) { const v = round(numIn(b[k], lo, hi)); if (v !== null) out[k] = v; }
  const area = numIn(b.area, 0.05, 1.2); if (area !== null) out.area = Math.round(area * 1000) / 1000;
  return out;
}
export function cleanFit(b, bikes) {
  if (!isObj(b) || !isObj(b.stats)) throw new BadRequest('Diese Messung ist nicht vollständig.');
  const type = one(b.type, Object.keys(TYPES), 'road'), bike = bikes.find(x => x.id === b.bike), view = one(b.view, ['front', 'back'], ''), stats = {};
  for (const k of ANGLES) {
    const s = b.stats[k]; if (!isObj(s)) continue;
    const v = Object.fromEntries(['min', 'max', 'mean', 'range', 'bottom', 'bottomSd'].map(n => [n, round(numIn(s[n], -180, 360))]));
    if (v.min === null || v.max === null) continue;
    const curve = list(s.curve, 37).map(x => round(numIn(x, -180, 360)));
    stats[k] = { ...v, ...(curve.length === 37 && !curve.includes(null) ? { curve } : {}) };
  }
  const turns = numIn(b.turns, 3, 200);
  if (!view && !stats.knee || turns === null) throw new BadRequest('Diese Messung ist nicht vollständig.');
  return { ...(view ? { view, front: cleanFront(b.front) } : {}), bike: bike?.id || '', name: bike?.name || '', type, grip: one(b.grip, TYPES[type], TYPES[type][0]), effort: one(b.effort, ['easy', 'hard', 'mix'], 'mix'), goal: one(b.goal, ['comfort', 'mid', 'race'], 'mid'), side: one(b.side, ['left', 'right'], 'right'), level: one(b.level, ['good', 'warn'], 'warn'), turns: Math.round(turns), cadence: round(numIn(b.cadence, 10, 250)), stats: view ? {} : stats, sizes: cleanSizes(b.sizes), note: text(b.note, 200) };
}
// Körper: Beinlänge und Beweglichkeit. tests: Schlüssel „kea:2026-03-09“, je Test und Tag ein Wert.
export function cleanBody(b, old, today) {
  const out = { leg: old?.leg ?? null, tests: { ...old?.tests } };
  if (b.leg !== undefined) out.leg = optional(b.leg, 60, 130, 'Beinlänge');
  if (b.test !== undefined) {
    const t = TESTS[b.test], date = text(b.date, 10) || today; if (!t || !isDay(date) || date > today) throw new BadRequest('Diesen Test gibt es nicht.');
    const v = optional(b.value, t[0], t[1], t[2]);
    if (v === null) delete out.tests[`${b.test}:${date}`]; else out.tests[`${b.test}:${date}`] = round(v);
    if (Object.keys(out.tests).length > 200) throw new BadRequest('Mehr als 200 Tests gehen nicht. Lösche zuerst alte.');
  }
  return out;
}
