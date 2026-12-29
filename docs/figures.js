// Sportler als Silhouette für das geteilte Bild, selbst gezeichnet. Ein Mensch ist rund 400 Einheiten groß.
// Jeder Körperteil ist ein geschlossener Umriss. Eine Gruppe wird als eine Fläche gefüllt, ein schmaler Spalt trennt sie von der dahinter.
const FAR = 0.55, GAP = 5;
const area = p => p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * y; }, 0);
// Weicher Umriss durch alle Punkte (Catmull-Rom)
function smooth(p, n = 8, open = false) {
  const out = open ? [p[p.length - 1]] : [], at = i => p[open ? Math.max(0, Math.min(p.length - 1, i)) : (i + p.length) % p.length];
  for (let i = 0; i < p.length - (open ? 1 : 0); i++) for (let k = 0; k < n; k++) {
    const t = k / n, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
  }
  if (open) out.push(out.shift());
  return out;
}
const oval = (x, y, a, b = a) => Array.from({ length: a > 40 ? 120 : 32 }, (_, i, n = a > 40 ? 60 : 16) => [x + a * Math.cos(i * Math.PI / n), y + b * Math.sin(i * Math.PI / n)]);
// Eigene Form an einen Punkt setzen: Richtung dx, dy ist ihre x-Achse
const place = (pts, [x, y], [dx, dy], k = 1) => { const n = Math.hypot(dx, dy) * 1 || 1, c = dx / n * k, s = dy / n * k; return pts.map(([a, b]) => [x + a * c - b * s, y + a * s + b * c]); };
// Glied von a nach b mit Muskelform: [Anteil, Breite vorn, Breite hinten]. mid biegt die Mitte.
function limb(a, b, form, k = 1, mid = null) {
  const m = mid || [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], front = [], back = [];
  for (const [t, f, r] of form) {
    const q = [0, 1].map(j => (1 - t) ** 2 * a[j] + 2 * t * (1 - t) * m[j] + t * t * b[j]), d = [0, 1].map(j => 2 * (1 - t) * (m[j] - a[j]) + 2 * t * (b[j] - m[j])), n = Math.hypot(...d) || 1;
    front.push([q[0] + d[1] / n * f * k, q[1] - d[0] / n * f * k]); back.unshift([q[0] - d[1] / n * r * k, q[1] + d[0] / n * r * k]);
  }
  return [...smooth(front, 8, true), ...smooth(back, 8, true)];
}
const THIGH = [[0, 19, 24], [0.15, 22, 23], [0.4, 21, 18], [0.7, 16, 14], [0.9, 12.5, 11], [1, 12, 10]];
const SHIN = [[0, 12, 10], [0.12, 10.5, 12], [0.3, 9, 16], [0.45, 8.5, 14.5], [0.7, 7, 8.5], [0.9, 6, 6.5], [1, 6.5, 7]];
const UPPER = [[0, 13, 13], [0.2, 13.5, 13], [0.5, 11, 11.5], [0.8, 8.5, 9], [1, 8, 8.5]];
const FORE = [[0, 8, 8.5], [0.25, 10, 9], [0.6, 7.5, 7], [0.9, 5, 5], [1, 5, 5.5]];
const TORSO = [[0, 9, 12], [0.12, 15, 20], [0.3, 24, 23], [0.45, 24, 21], [0.68, 18, 17], [0.85, 17, 19], [1, 17, 24]];
const SHOE = smooth([[-7, -12], [-11, 0], [-15, 9], [-13, 17], [0, 18], [16, 16], [34, 18], [47, 16], [48, 10], [36, 4], [20, -3], [8, -11]]);
const HEAD = smooth([[-2, -28], [10, -25], [18, -17], [20, -8], [19.5, -4], [23, 2], [27, 7], [21.5, 9.5], [23.5, 13], [21.5, 15.5], [22, 19], [19, 24], [12, 25], [2, 19], [-8, 17], [-17, 11], [-22, 0], [-21, -14], [-13, -24]]);
const FIST = smooth([[-3, -6], [5, -9], [14, -8], [18, -2], [16, 6], [8, 9], [-2, 6]]);
const PALM = smooth([[-3, -5.5], [8, -8], [20, -7], [32, -4], [37, 0], [30, 3.5], [18, 6], [6, 7], [-3, 5.5]]);
const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const leg = (hip, knee, ankle, toe, k = 1) => [oval(...hip, 21 * k), limb(hip, knee, THIGH, k), oval(...knee, 11 * k), limb(knee, ankle, SHIN, k), oval(...ankle, 6.7 * k), place(SHOE, ankle, toe, k)];
const arm = (s, e, w, hand, dir, k = 1) => [oval(...s, 13.5 * k), limb(s, e, UPPER, k), oval(...e, 8.2 * k), limb(e, w, FORE, k), oval(...w, 5.2 * k), place(hand, w, dir, k)];
// Gelenk zwischen a und b bei festen Längen
function bend(a, b, l1, l2, side) { const d = Math.min(l1 + l2 - 0.5, Math.hypot(b[0] - a[0], b[1] - a[1])), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d], x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)) * side; return [a[0] + u[0] * x + u[1] * h, a[1] + u[1] * x - u[0] * h]; }
const bar = (a, b, r, q = r) => limb(a, b, [[0, r, r], [0.33, r, r], [0.66, q, q], [1, q, q]]);
// Saum: feine Linie quer übers Glied
const hem = (a, b, t, w) => { const p = at(a, b, t), n = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[1] - a[1]) / n * w, -(b[0] - a[0]) / n * w]; return [[p[0] - u[0], p[1] - u[1]], [p[0] + u[0], p[1] + u[1]]]; };

const RUN = (() => {
  const hip = [148, 212], neck = [170, 100], head = [186, 58], k1 = [236, 254], a1 = [222, 350], k2 = [112, 306], a2 = [52, 382], s = [165, 122], e = [106, 160], w = [140, 212], e2 = [206, 184], w2 = [262, 156];
  return { size: [320, 440], down: -0.015, parts: [
    { far: 1, p: [...arm([172, 122], e2, w2, FIST, [0.8, -0.6]), ...leg([146, 214], k2, a2, [0.5, 0.87])], cut: [hem([146, 214], k2, 0.55, 26)] },
    { p: [limb(neck, hip, TORSO, 1, [170, 158]), limb([184, 74], [168, 104], [[0, 11, 10], [0.5, 10, 10], [1, 11, 13]]), place(HEAD, head, [1, 0.06]), ...leg(hip, k1, a1, [0.98, -0.18])], cut: [hem(hip, k1, 0.56, 26), [[166, 47], [186, 42], [207, 46]]] },
    { p: arm(s, e, w, FIST, [0.6, 0.75]), cut: [hem(s, e, 0.42, 15)] },
    { p: [smooth([[164, 42], [170, 30], [185, 26], [200, 32], [207, 42], [226, 47], [229, 51], [206, 50], [185, 45]])] },
  ] };
})();
const RIDE = (() => {
  const bb = [166, 328], hip = [120, 152], neck = [232, 116], s = [228, 134], e = [264, 194], w = [322, 178], rear = [78, 313], front = [302, 313], a1 = [150, 338], a2 = [138, 276], k1 = bend(hip, a1, 100, 98, 1), k2 = bend(hip, a2, 100, 98, 1);
  const helmet = smooth([[172, 88], [200, 80], [232, 70], [262, 68], [284, 78], [294, 96], [291, 108], [270, 108], [250, 112], [226, 106], [196, 96]]);
  return { size: [382, 392], down: -0.015, parts: [
    { far: 1, p: [...arm([232, 134], [272, 190], [326, 172], FIST, [1, -0.3]), ...leg([124, 152], k2, a2, [0.96, 0.22])] },
    { far: 1, p: [oval(...rear, 75)] }, { far: 1, p: [oval(...front, 75), oval(...front, 60)], hole: 1 }, { far: 1, p: [oval(...front, 6), ...[0, 60, 120].map(g => { const q = (g + 12) * Math.PI / 180, x = 61 * Math.cos(q), y = 61 * Math.sin(q); return bar([front[0] - x, front[1] - y], [front[0] + x, front[1] + y], 1.4); })] },
    { p: [bar([132, 184], bb, 7, 9), bar([136, 204], [250, 212], 6), bar(bb, [252, 224], 11, 8), bar(bb, rear, 5, 3.5), bar([140, 222], rear, 4, 3), bar([247, 200], [256, 232], 9), bar([255, 228], front, 7, 3.5), bar([250, 206], [286, 216], 4), bar([256, 200], [336, 186], 4), smooth([[92, 172], [104, 168], [140, 170], [160, 174], [150, 180], [120, 182], [96, 182]]), oval(...bb, 17), bar(bb, [172, 362], 4), bar([160, 362], [188, 362], 3)] },
    { p: [limb(neck, hip, TORSO, 1, [186, 96].map((v, i) => i ? 104 : v)), limb([262, 108], [226, 124], [[0, 11, 11], [1, 15, 15]]), place(HEAD, [268, 112], [0.94, 0.34], 0.96), ...leg(hip, k1, a1, [0.97, 0.24])], cut: [hem(hip, k1, 0.68, 24)] },
    { p: arm(s, e, w, FIST, [1, -0.3]), cut: [hem(s, e, 0.62, 14)] },
    { p: [helmet], cut: [[[262, 104], [270, 90], [292, 92]]] },
  ] };
})();
const SWIM = (() => {
  const s = [330, 142], hip = [206, 160], k1 = [110, 178], a1 = [16, 166], k2 = [112, 162], a2 = [20, 190], e = [366, 78], w = [424, 102], e2 = [388, 206], w2 = [366, 266];
  const wave = (y, o) => { const t = [], b = []; for (let x = -30; x <= 500; x += 10) { const v = y + 7 * Math.sin((x + o) / 26); t.push([x, v - 3.5]); b.unshift([x, v + 3.5]); } return [...t, ...b]; };
  const foot = smooth([[-5, -7], [10, -8], [30, -5], [46, 0], [44, 5], [24, 7], [6, 8], [-6, 7]]);
  return { size: [466, 300], parts: [
    { far: 1, p: [wave(226, 0)] }, { far: 1, p: [wave(258, 40)] },
    { far: 1, p: [...arm([334, 156], e2, w2, PALM, [-0.45, 0.9]), limb([206, 164], k2, THIGH, 0.95), oval(...k2, 11), limb(k2, a2, SHIN, 0.95), place(foot, a2, [-0.95, 0.35])] },
    { p: [limb([346, 142], hip, TORSO, 1.05, [280, 146]), limb([376, 144], [340, 146], [[0, 11, 11], [1, 16, 16]]), place(HEAD, [384, 146], [0.62, 0.78]), oval(...hip, 21), limb(hip, k1, THIGH), oval(...k1, 11.5), limb(k1, a1, SHIN), oval(...a1, 6.7), place(foot, a1, [-1, 0.02])], cut: [[[212, 134], [198, 160], [206, 188]], [[371, 166], [389, 146], [402, 122]]] },
    { p: arm(s, e, w, PALM, [0.7, 0.72], 1.05) },
  ] };
})();
const LIFT = (() => {
  const X = 215, both = f => [f(1), f(-1)].flat(), m = (s, p) => p.map(([x, y]) => [X + s * x, y]), pair = (s, a, b, form, k = 1) => limb([X + s * a[0], a[1]], [X + s * b[0], b[1]], s > 0 ? form : form.map(([t, f, r]) => [t, r, f]), k);
  const thigh = [[0, 21, 17], [0.2, 23, 20], [0.5, 20, 17], [0.8, 14, 14], [1, 12, 12]], shin = [[0, 12, 12], [0.15, 13, 12], [0.32, 15, 15], [0.6, 10, 11], [0.88, 7, 7], [1, 7.5, 7.5]];
  const half = [[10, 126], [13, 140], [30, 148], [48, 154], [50, 172], [44, 194], [36, 220], [33, 234], [38, 254], [40, 272], [24, 288]];
  const body = smooth([...m(1, half), ...m(-1, half).reverse()]);
  const face = smooth([...m(1, [[0, 74], [13, 77], [20, 88], [20, 104], [17, 118], [9, 128]]), ...m(-1, [[9, 128], [17, 118], [20, 104], [20, 88], [13, 77]])]);
  const foot = s => smooth(m(s, [[24, 454], [38, 452], [48, 464], [56, 474], [52, 481], [32, 481], [22, 476]]));
  return { size: [430, 486], k: 0.8, down: 0.045, parts: [
    { p: [bar([4, 22], [426, 22], 4), ...both(s => [bar([X + s * 168, -20], [X + s * 168, 64], 6), bar([X + s * 184, -30], [X + s * 184, 74], 8), bar([X + s * 156, 13], [X + s * 156, 31], 4)])] },
    { p: [body, ...both(s => [pair(s, [21, 268], [30, 362], thigh), oval(X + s * 30, 362, 12), pair(s, [30, 362], [34, 456], shin), foot(s)])], cut: [...both(s => [m(s, [[6, 334], [28, 338], [52, 332]]), m(s, [[0, 178], [16, 182], [36, 174]])]), [[X, 292], [X, 330]], [[X - 38, 250], [X, 255], [X + 38, 250]]] },
    { p: both(s => [oval(X + s * 45, 160, 15), pair(s, [45, 160], [76, 98], [[0, 14, 14], [0.25, 15, 14], [0.55, 12, 13], [0.85, 9, 9], [1, 8.5, 8.5]]), oval(X + s * 76, 98, 8.6), pair(s, [76, 98], [70, 34], FORE), smooth(m(s, [[60, 30], [60, 16], [68, 11], [78, 13], [81, 24], [77, 34], [68, 37]]))]) },
    { p: [face, ...both(s => [oval(X + s * 20.5, 101, 3.5, 6.5)])], cut: [m(1, [[-19, 92], [-10, 87], [4, 89], [18, 91]])] },
  ] };
})();
export const FIGURE = { run: [RUN], ride: [RIDE], swim: [SWIM], strength: [LIFT], multi: [RIDE, RUN] };

// Zeichnet weiß auf eine eigene Fläche
export function figure(c, f) {
  c.lineJoin = c.lineCap = 'round'; c.fillStyle = c.strokeStyle = '#fff';
  for (const { p, far, cut, hole } of f.parts) {
    const path = new Path2D();
    for (const q of p) { (area(q) < 0 ? [...q].reverse() : q).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); }
    const rule = hole ? 'evenodd' : 'nonzero';
    c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1; c.lineWidth = GAP; c.stroke(path); c.fill(path, rule);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = far ? FAR : 1; c.fill(path, rule);
    c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1; c.lineWidth = 2.6;
    for (const l of cut || []) { c.beginPath(); l.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  }
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
}
