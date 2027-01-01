// BikeFit Lab (seit 1.43): reine Rechenregeln für die Ansicht von vorn und hinten, ohne Anzeige (Tests: worker/test/bikefit.test.js).
// Kniebahn links und rechts, Hüfte und Oberkörper, Breite der Ellenbogen und die Körperfläche von vorn. Für nichts davon gibt es belegte Grenzwerte, deshalb nie eine Farbe.
import { LIMITS, dist, deg, mean, median, quantile, sd, smooth, valueAt } from './motion.js';

const PARTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
// Punkte heißen hier kneeL und kneeR. L ist immer die linke Körperseite des Fahrers.
export const NAMES = PARTS.flatMap(n => [n + 'L', n + 'R']);
export const BONES = [['shoulderL', 'shoulderR'], ['hipL', 'hipR'], ...['L', 'R'].flatMap(s => [['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle']].map(([a, b]) => [a + s, b + s]))];
// Ab diesem Unterschied zählt etwas nicht mehr als Messfehler (Annahme nach dem Vergleich mit 35 von Hand markierten Fotos, siehe BIKEFIT.md).
export const SURE = { side: 10, knee: 8, path: 5, sway: 5, elbows: 20, area: 10 };

export const NARROW = 0.22; // schmalere Schultern im Verhältnis zur Beinlänge heißen: nicht von vorn oder hinten gefilmt (Annahme)

// Von vorn liegt die linke Körperseite rechts im Bild, von hinten links. Verwechselt die KI die Seiten, tauscht die App sie zurück. swapped: Anteil solcher Bilder.
export function sort(frames, view) {
  const way = view === 'front' ? 1 : -1, ok = frames.filter(f => f.left); let n = 0;
  const points = ok.map(f => {
    const gap = f.left.shoulder[0] + f.left.hip[0] - f.right.shoulder[0] - f.right.hip[0], turn = gap * way < 0, [l, r] = turn ? [f.right, f.left] : [f.left, f.right]; if (turn) n++;
    return { t: f.t, ...Object.fromEntries(PARTS.flatMap(p => [[p + 'L', l[p]], [p + 'R', r[p]]])) };
  });
  return { points, swapped: ok.length ? n / ok.length : 0 };
}
// Glätten und von Hand richten. all: Versatz in Bildpunkten für alle Bilder, one: feste Stelle in einem Bild.
export function track(raw, { all = {}, one = {} } = {}) {
  const at = (p, n) => (p ? [p[0] + (all[n]?.[0] || 0), p[1] + (all[n]?.[1] || 0)] : p), edit = raw.map((p, i) => ({ ...p, ...Object.fromEntries(Object.entries(one[i] || {}).map(([n, q]) => [n, [q[0] - (all[n]?.[0] || 0), q[1] - (all[n]?.[1] || 0), 1, true]])) }));
  return smooth(edit, LIMITS.half, NAMES).map(p => ({ t: p.t, ...Object.fromEntries(NAMES.map(n => [n, at(p[n], n)])), base: p }));
}

// Kurbel aus dem Auf und Ab der Knöchel: Steht der linke auf gleicher Höhe wie der rechte und sinkt, ist links vorn, also 90°. Dazwischen dreht die Kurbel gleichmäßig (Annahme).
// Ergebnis je Bild: Kurbelwinkel des linken Beins, fortlaufend. Das rechte liegt 180° dahinter.
export function crank(points) {
  const d = points.map(p => (p.ankleL && p.ankleR ? p.ankleL[1] - p.ankleR[1] : null)), known = d.filter(x => x !== null), none = points.map(() => null);
  if (known.length < 10) return none;
  const lo = quantile(known, 0.05), hi = quantile(known, 0.95), mid = (lo + hi) / 2, need = (hi - lo) * 0.3, legs = median(points.map(p => (p.hipL && p.ankleL ? dist(p.hipL, p.ankleL) : 0)));
  if (!(hi - lo > legs * 0.15)) return none; // die Füße bewegen sich kaum
  const cuts = []; let low = false;
  for (let i = 1; i < d.length; i++) {
    const a = d[i - 1], b = d[i]; if (a === null || b === null) { low = false; continue; }
    if (b < mid - need) low = true;
    if (low && a < mid && b >= mid) { cuts.push(points[i - 1].t + (points[i].t - points[i - 1].t) * (mid - a) / (b - a)); low = false; }
  }
  const out = none; cuts.forEach((t, c) => { const n = cuts[c + 1], len = n - t; if (!n || len < 0.25 || len > 4) return; points.forEach((p, i) => { if (p.t >= t && p.t < n) out[i] = c * 360 + 90 + (p.t - t) / len * 360; }); });
  return out;
}

// Waagerechter Abstand des Knies von der Linie Hüfte–Knöchel in Bildpunkten, positiv = nach außen.
export const kneeOut = (p, s, way) => { const h = p['hip' + s], k = p['knee' + s], a = p['ankle' + s]; return h && k && a && a[1] - h[1] > 1 ? (k[0] - h[0] - (a[0] - h[0]) * (k[1] - h[1]) / (a[1] - h[1])) * way * (s === 'L' ? 1 : -1) : null; };
// Neigung der Linie von links nach rechts, positiv = die linke Körperseite liegt tiefer.
const tilt = (p, n) => { const l = p[n + 'L'], r = p[n + 'R']; return l && r && Math.abs(l[0] - r[0]) > 1 ? deg(Math.atan2(l[1] - r[1], Math.abs(l[0] - r[0]))) : null; };
const half = (p, n) => (p[n + 'L'] && p[n + 'R'] ? (p[n + 'L'][0] + p[n + 'R'][0]) / 2 : null);

// Alles zusammen. Ohne mindestens drei ganze Umdrehungen gibt es keine Werte.
export function analyse(frames, { view, all, one } = {}) {
  const way = view === 'front' ? 1 : -1, { points: raw, swapped } = sort(frames, view), points = track(raw, { all, one }), phase = crank(points), rounds = new Map();
  phase.forEach((v, i) => { if (v === null) return; const k = Math.floor((v - 90) / 360); if (!rounds.has(k)) rounds.set(k, []); rounds.get(k).push(i); });
  const turns = [...rounds].filter(([, idx]) => idx.length >= 8).map(([k, idx]) => ({ k, idx, time: 360 / ((phase[idx.at(-1)] - phase[idx[0]]) / (points[idx.at(-1)].t - points[idx[0]].t)) })), enough = turns.length >= LIMITS.turns, lens = points.flatMap(p => ['L', 'R'].map(s => (p['hip' + s] && p['ankle' + s] ? dist(p['hip' + s], p['ankle' + s]) : null))).filter(x => x !== null);
  const leg = lens.length ? quantile(lens, 0.9) : 0, gaps = points.filter(p => p.shoulderL && p.shoulderR).map(p => Math.abs(p.shoulderL[0] - p.shoulderR[0])), wide = gaps.length ? median(gaps) : 0, a = { view, points, angles: points.map(() => ({})), phase, turns, enough, swapped, leg, wide, knee: { left: null, right: null }, body: null, cadence: turns.length ? 60 / mean(turns.map(t => t.time)) : null };
  if (!enough || !leg) return a;
  const each = (vals, f, share = 0.8) => turns.map(t => t.idx.map(i => vals[i]).filter(x => x !== null)).filter((v, j) => v.length >= turns[j].idx.length * share).map(f), reach = v => Math.max(...v) - Math.min(...v), all3 = l => (l.length >= LIMITS.turns ? { v: mean(l), sd: sd(l), n: l.length } : null);
  for (const [s, side, shift] of [['L', 'left', 0], ['R', 'right', 180]]) {
    const vals = points.map(p => { const v = kneeOut(p, s, way); return v === null ? null : v / leg * 100; }), own = phase.map(v => (v === null ? null : v + shift));
    // Schnitt beim Treten nach unten, von 0 bis 180° der eigenen Kurbel.
    const down = turns.map(t => t.idx.filter(i => ((own[i] % 360) + 360) % 360 < 180).map(i => vals[i]).filter(x => x !== null)).filter(v => v.length >= 3).map(mean), path = all3(each(vals, reach)), press = all3(down); if (!path || !press) continue;
    // Verlauf über die eigene Kurbel: je Stufe alle Werte, die zwischen zwei Bildern dort liegen.
    const idx = turns.flatMap(t => t.idx).sort((x, y) => x - y), runs = []; idx.forEach(i => { const r = runs.at(-1); if (r && i === r.at(-1) + 1) r.push(i); else runs.push([i]); });
    const curve = Array.from({ length: LIMITS.bins + 1 }, (_, b) => { const l = []; for (const r of runs) for (let k = Math.floor(own[r[0]] / 360); k <= Math.ceil(own[r.at(-1)] / 360); k++) { const v = valueAt(vals, own, r, k * 360 + b * 360 / LIMITS.bins); if (v !== null) l.push(v); } return l.length >= 2 ? mean(l) : null; });
    a.knee[side] = { out: press.v, outSd: press.sd, path: path.v, pathSd: path.sd, n: path.n, curve: curve.includes(null) ? null : curve };
  }
  const val = (f, k = 1) => points.map(p => { const v = f(p); return v === null ? null : v / k; }), hips = val(p => tilt(p, 'hip')), sh = val(p => tilt(p, 'shoulder')), pc = wide / 100 || 1;
  const gap = val(p => (p.elbowL && p.elbowR ? Math.abs(p.elbowL[0] - p.elbowR[0]) : null), pc).filter(x => x !== null);
  a.body = { hips: all3(each(hips, mean)), hipsMove: all3(each(hips, reach)), hipSway: all3(each(val(p => half(p, 'hip'), pc), reach)), shoulders: all3(each(sh, mean)), shoulderSway: all3(each(val(p => half(p, 'shoulder'), pc), reach)), elbows: gap.length > points.length / 2 ? median(gap) : null };
  return a;
}
// Zum Prüfen das Bild, in dem das linke Bein unten steht und die KI sich am sichersten ist.
export function checkFrame(a, frames) {
  const ok = frames.filter(f => f.left); let best = -1, score = -1;
  a.phase.forEach((v, i) => { if (v === null) return; const off = Math.abs(((v % 360) + 360) % 360 - 180); if (off > 25) return; const s = Math.min(...['left', 'right'].flatMap(k => ['hip', 'knee', 'ankle'].map(n => ok[i][k][n][2]))) - off / 200; if (s > score) { score = s; best = i; } });
  return best;
}
// Links gegen rechts. clear: größer als der Messfehler. Nur mit geprüften Punkten aussagekräftig.
export function sides(a) {
  const l = a.knee?.left, r = a.knee?.right; if (!l || !r) return null;
  const row = (k, label, sure) => { const x = Math.round(l[k]), y = Math.round(r[k]); return { k, label, left: x, right: y, diff: Math.abs(x - y), clear: Math.abs(x - y) >= sure }; };
  return [row('out', 'Knie neben der Linie Hüfte–Knöchel', SURE.side), row('path', 'Seitlicher Weg des Knies', SURE.side)];
}

export function quality(a, frames, info = {}) {
  const out = [], add = (level, text) => out.push({ level, text }), t = a.turns.length, share = frames.length ? a.points.filter(p => ['hip', 'knee', 'ankle'].every(n => p[n + 'L'] && p[n + 'R'])).length / frames.length : 0;
  if (t < LIMITS.turns) add('bad', `Nur ${t} ganze ${t === 1 ? 'Umdrehung' : 'Umdrehungen'} erkannt. Nötig sind mindestens ${LIMITS.turns}.`);
  else add(t < LIMITS.goodTurns ? 'warn' : 'good', `${t} ganze Umdrehungen ausgewertet${t < LIMITS.goodTurns ? `, besser sind ab ${LIMITS.goodTurns}` : ''}.`);
  add(share < 0.7 ? 'bad' : share < 0.9 ? 'warn' : 'good', `Beide Beine sind in ${Math.round(share * 100)} % der Bilder erkannt.`);
  if (a.swapped > 0.5) add('warn', `Die KI hält die Seiten für vertauscht. Hast du wirklich von ${a.view === 'front' ? 'vorn' : 'hinten'} gefilmt und ist das Video nicht gespiegelt? Sonst sind links und rechts falsch.`);
  if (a.leg && a.leg < 220) add(a.leg < 110 ? 'bad' : 'warn', 'Du bist im Bild recht klein. Filme im Hochformat oder geh etwas näher heran.');
  if (a.leg && a.wide < a.leg * NARROW) add('warn', 'Die Schultern wirken sehr schmal. Wahrscheinlich steht die Kamera nicht genau auf der Linie des Rads, dann stimmen die Werte weniger.');
  if (info.light !== undefined && info.light < 55) add('warn', 'Das Bild ist dunkel. Mehr Licht macht die Erkennung sicherer.');
  if (info.fps && info.fps < 20) add('warn', 'Das Video hat wenige Bilder je Sekunde, der Weg des Knies kann dadurch zu klein wirken.');
  return { list: out, level: out.some(x => x.level === 'bad') ? 'bad' : out.some(x => x.level === 'warn') ? 'warn' : 'good' };
}

// Was gespeichert und verglichen wird: nur Zahlen.
export const shrink = a => ({ left: pack(a.knee.left), right: pack(a.knee.right), hipsMove: a.body.hipsMove?.v ?? null, hipSway: a.body.hipSway?.v ?? null, shoulderSway: a.body.shoulderSway?.v ?? null, elbows: a.body.elbows });
const pack = k => k && { out: k.out, path: k.path, ...(k.curve ? { curve: k.curve } : {}) };
// Vergleich zweier gespeicherter Messungen von vorn oder hinten.
export function compare(a, b) {
  const rows = [], add = (label, x, y, unit, sure, digits = 0) => { if (!Number.isFinite(x) || !Number.isFinite(y)) return; const r = v => Math.round(v * 10 ** digits) / 10 ** digits; rows.push({ label, from: r(x), to: r(y), diff: r(r(y) - r(x)), unit, digits, clear: Math.abs(y - x) >= sure }); };
  for (const [k, n] of [['left', 'links'], ['right', 'rechts']]) { add(`Knie ${n}, außen +`, a.front?.[k]?.out, b.front?.[k]?.out, ' %', SURE.knee); add(`Weg des Knies ${n}`, a.front?.[k]?.path, b.front?.[k]?.path, ' %', SURE.path); }
  add('Hüfte seitlich', a.front?.hipSway, b.front?.hipSway, ' %', SURE.sway); add('Schultern seitlich', a.front?.shoulderSway, b.front?.shoulderSway, ' %', SURE.sway); add('Breite der Ellenbogen', a.front?.elbows, b.front?.elbows, ' %', SURE.elbows);
  add('Körperfläche in m²', a.front?.area, b.front?.area, '', (a.front?.area || 0) * SURE.area / 100, 2);
  return { rows, fair: a.view === b.view && a.grip === b.grip && a.type === b.type && a.effort === b.effort };
}

// ---------- Körperfläche von vorn ----------
// shares: Anteil des Körpers am Bild je Messbild. Ergebnis: Median und Schwankung in Prozent davon.
export function area(shares) { if (shares.length < 5) return null; const m = median(shares); return m > 0 ? { share: m, spread: (quantile(shares, 0.9) - quantile(shares, 0.1)) / m * 50, n: shares.length } : null; }
// Quadratmeter über die Breite des Lenkers. Der Lenker steht näher an der Kamera als der Körper, deshalb fällt der Wert eher zu klein aus.
export const squareMeters = (share, w, h, p, mm) => { const px = dist(p.barL, p.barR); return px > 20 && mm > 0 ? share * w * h * (mm / 1000 / px) ** 2 : null; };
// Passt der Umriss zu den erkannten Gelenken? Sonst liefert das Gerät keinen brauchbaren Umriss.
export const fits = (inside, all) => all >= 4 && inside / all >= 0.75;
