// BikeFit Lab: reine Rechenregeln, ohne Anzeige und ohne KI-Bibliothek (Tests: worker/test/bikefit.test.js).
// Alle Punkte stehen in echten Bildpunkten, nie in den Anteilen 0 bis 1 der KI: Sonst wären alle Winkel bei Hoch- und Querformat falsch.

// Gelenke mit der Nummer bei MediaPipe Pose (links, rechts = +1).
export const POINTS = { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 };
const EAR = 7, NAMES = Object.keys(POINTS), LEG = ['knee', 'ankle', 'heel', 'toe'];

// Annahmen, soweit keine Quelle dabeisteht.
export const LIMITS = {
  see: 0.5,          // ab dieser Sicherheit der KI zählt ein Punkt
  half: 0.115,       // halbe Breite der Glättung in Sekunden
  bins: 36,          // Kurbelwinkel in Schritten von 10°
  turns: 3,          // so viele ganze Umdrehungen braucht eine Auswertung
  goodTurns: 8,      // darunter ein Hinweis
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const deg = r => r * 180 / Math.PI;
export const mean = l => l.reduce((s, x) => s + x, 0) / l.length;
export const sd = l => { const m = mean(l); return Math.sqrt(mean(l.map(x => (x - m) ** 2))); };
export const quantile = (l, q) => { const s = [...l].sort((a, b) => a - b), i = (s.length - 1) * q, k = Math.floor(i); return s[k] + ((s[k + 1] ?? s[k]) - s[k]) * (i - k); };
export const median = l => quantile(l, 0.5);

// Innenwinkel im Punkt b, 0 bis 180°. 180° heißt gestreckt.
export function inner(a, b, c) {
  const u = sub(a, b), v = sub(c, b);
  return deg(Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])));
}
// Steigung von a nach b gegen die Waagerechte in Fahrtrichtung (dir 1: nach rechts, -1: nach links). Oben ist positiv.
export const incline = (a, b, dir) => deg(Math.atan2(a[1] - b[1], (b[0] - a[0]) * dir));

// Die Definition jedes Winkels steht hier und wird in der App genau so angezeigt (text).
export const ANGLES = {
  knee: { label: 'Knie', of: p => inner(p.hip, p.knee, p.ankle), needs: ['hip', 'knee', 'ankle'], text: 'Innenwinkel zwischen Hüfte, Knie und Knöchel. 180° heißt ganz gestreckt. Die Beugung ist 180° minus dieser Wert.' },
  hip: { label: 'Hüfte', of: p => inner(p.shoulder, p.hip, p.knee), needs: ['shoulder', 'hip', 'knee'], text: 'Innenwinkel zwischen Schulter, Hüfte und Knie. Der kleinste Wert ist die Hüftöffnung, wenn das Pedal oben steht.' },
  trunk: { label: 'Oberkörper', of: (p, dir) => incline(p.hip, p.shoulder, dir), needs: ['hip', 'shoulder'], text: 'Neigung der Linie von der Hüfte zur Schulter gegen die Waagerechte. 0° heißt flach liegend, 90° aufrecht. Stimmt nur, wenn die Kamera gerade steht.' },
  shoulder: { label: 'Schulter', of: p => inner(p.hip, p.shoulder, p.elbow), needs: ['hip', 'shoulder', 'elbow'], text: 'Innenwinkel zwischen Hüfte, Schulter und Ellenbogen, also zwischen Oberkörper und Oberarm.' },
  elbow: { label: 'Ellenbogen', of: p => inner(p.shoulder, p.elbow, p.wrist), needs: ['shoulder', 'elbow', 'wrist'], text: 'Innenwinkel zwischen Schulter, Ellenbogen und Handgelenk. 180° heißt ganz gestreckt.' },
  ankle: { label: 'Sprunggelenk', of: p => inner(p.knee, p.ankle, p.toe), needs: ['knee', 'ankle', 'toe'], weak: true, text: 'Innenwinkel zwischen Knie, Knöchel und Fußspitze.' },
  foot: { label: 'Fuß', of: (p, dir) => -incline(p.heel, p.toe, dir), needs: ['heel', 'toe'], weak: true, text: 'Neigung der Linie von der Ferse zur Fußspitze gegen die Waagerechte. Positiv heißt: Die Fußspitze zeigt nach unten.' },
};

// Antwort der KI (33 Punkte mit x, y von 0 bis 1) in Bildpunkte umrechnen.
export function toFrame(marks, t, w, h) {
  if (!marks?.length) return { t, left: null, right: null };
  const side = k => Object.fromEntries(NAMES.map(n => { const m = marks[POINTS[n] + k]; return [n, [m.x * w, m.y * h, m.visibility ?? 1]]; }));
  return { t, left: side(0), right: side(1), ears: marks.slice(EAR, EAR + 2).map(m => [m.x * w, m.y * h, m.visibility ?? 1]) };
}

// Blickrichtung: 1 = fährt nach rechts, dann sieht die Kamera die rechte Seite. Sonst -1 und links.
export function direction(frames) {
  const d = frames.filter(f => f.left).map(f => f.left.shoulder[0] + f.right.shoulder[0] - f.left.hip[0] - f.right.hip[0]);
  return !d.length || median(d) >= 0 ? 1 : -1;
}

// Von der Seite verwechselt die KI manchmal linkes und rechtes Bein. Gesucht ist die Zuordnung mit den kürzesten Wegen
// von Bild zu Bild (Viterbi mit zwei Zuständen). Ein getauschtes Bein kostet viel: Gegen 480 von Hand markierte Bilder geprüft,
// machte ein kleinerer Wert mehr falsch als richtig.
export function untangle(frames, near) {
  const far = near === 'left' ? 'right' : 'left', ok = frames.filter(f => f[near]);
  if (ok.length < 2) return ok.map(f => ({ t: f.t, ...pick(f[near], f[near]) }));
  const size = median(ok.map(f => dist(f[near].hip, f[near].knee))) || 1, legs = f => [f[near], f[far]];
  const way = (a, b, dt) => (dist(a.knee, b.knee) + dist(a.ankle, b.ankle)) / size / Math.max(1, dt * 30);
  let cost = [0, 1]; const from = [];
  for (let i = 1; i < ok.length; i++) {
    const a = legs(ok[i - 1]), b = legs(ok[i]), dt = ok[i].t - ok[i - 1].t, next = [], back = [];
    for (const s of [0, 1]) {
      const c = [0, 1].map(r => cost[r] + way(a[r], b[s], dt)); back[s] = c[0] <= c[1] ? 0 : 1; next[s] = c[back[s]] + s;
    }
    cost = next; from.push(back);
  }
  let s = cost[0] <= cost[1] ? 0 : 1; const states = [s];
  for (let i = from.length - 1; i >= 0; i--) states.unshift(s = from[i][s]);
  return ok.map((f, i) => ({ t: f.t, ...pick(f[near], states[i] ? f[far] : f[near]), ...(states[i] ? { swapped: true } : {}) }));
}
const pick = (body, leg) => Object.fromEntries(NAMES.map(n => [n, (LEG.includes(n) ? leg : body)[n]]));

// Glättung ohne Verzögerung: um jedes Bild eine Parabel durch die Nachbarn, unsichere Punkte zählen weniger, Ausreißer gar nicht.
// Kleine Lücken werden überbrückt, größere bleiben leer (null). fixed: von Hand gesetzte Punkte, sie gelten immer.
export function smooth(track, half = LIMITS.half, names = NAMES) {
  const out = track.map(p => ({ t: p.t, ...(p.swapped ? { swapped: true } : {}) }));
  for (const n of names) {
    const pts = track.map(p => { const [x, y, v, fixed] = p[n]; return { t: p.t, x, y, w: fixed ? 4 : v >= LIMITS.see ? v : 0, fixed }; });
    const fit = (i, skip) => {
      const t0 = pts[i].t, use = []; let before = false, after = false;
      for (let j = i; j >= 0 && t0 - pts[j].t <= half; j--) if (pts[j].w && !(skip && j === i)) { use.push(pts[j]); before ||= j <= i; }
      for (let j = i + 1; j < pts.length && pts[j].t - t0 <= half; j++) if (pts[j].w) { use.push(pts[j]); after = true; }
      if (use.length < 4) return null;
      return parabola(use, t0, half, before && after);
    };
    if (pts.length === 1) { out[0][n] = pts[0].w ? [pts[0].x, pts[0].y] : null; continue; }
    // Erst Ausreißer suchen: Abstand zum Wert, den die Nachbarn erwarten lassen.
    const miss = pts.map((p, i) => { const f = p.w && !p.fixed ? fit(i, true) : null; return f ? Math.hypot(p.x - f[0], p.y - f[1]) : null; }), known = miss.filter(x => x !== null);
    if (known.length > 8) { const lim = Math.max(3, 5 * median(known)); miss.forEach((m, i) => { if (m !== null && m > lim) pts[i].w = 0; }); }
    pts.forEach((p, i) => { out[i][n] = p.fixed ? [p.x, p.y] : fit(i, false); });
  }
  return out;
}
function parabola(use, t0, half, inside) {
  // Kleinste Quadrate für x und y zugleich, am Rand nur eine Gerade: Sonst schwingt sie dort über.
  const k = inside && use.length >= 5 ? 3 : 2, A = Array.from({ length: k }, () => Array(k + 2).fill(0));
  for (const p of use) {
    const u = (p.t - t0) / half, w = p.w * (1 - Math.abs(u * 0.95) ** 3) ** 3, b = [1, u, u * u];
    for (let i = 0; i < k; i++) { for (let j = 0; j < k; j++) A[i][j] += w * b[i] * b[j]; A[i][k] += w * b[i] * p.x; A[i][k + 1] += w * b[i] * p.y; }
  }
  for (let i = 0; i < k; i++) {
    let m = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    if (Math.abs(A[m][i]) < 1e-9) return null;
    [A[i], A[m]] = [A[m], A[i]];
    for (let r = 0; r < k; r++) if (r !== i) { const q = A[r][i] / A[i][i]; for (let c = i; c < k + 2; c++) A[r][c] -= q * A[i][c]; }
  }
  return [A[0][k] / A[0][0], A[0][k + 1] / A[0][0]];
}

// Korrektur von Hand für alle Bilder: Der Versatz hängt am Körperteil und dreht sich mit ihm, zum Beispiel am Knie mit dem Oberschenkel.
export const BASE = { hip: ['shoulder', 'hip'], shoulder: ['hip', 'shoulder'], elbow: ['shoulder', 'elbow'], wrist: ['elbow', 'wrist'], knee: ['hip', 'knee'], ankle: ['knee', 'ankle'], heel: ['ankle', 'toe'], toe: ['ankle', 'toe'] };
export function toLocal(p, n, move) {
  const [a, b] = BASE[n], v = p[a] && p[b] && sub(p[b], p[a]), l = v ? v[0] ** 2 + v[1] ** 2 : 0;
  return l ? [(move[0] * v[0] + move[1] * v[1]) / l, (move[1] * v[0] - move[0] * v[1]) / l] : null;
}
export function fromLocal(p, n, o) {
  const [a, b] = BASE[n], v = p[a] && p[b] ? sub(p[b], p[a]) : null;
  return v ? [o[0] * v[0] - o[1] * v[1], o[0] * v[1] + o[1] * v[0]] : [0, 0];
}

// Alles zusammen. fixes.all: { knee: [längs, quer] }, fixes.one: { Bildnummer: { knee: [x, y] } }
export function track(frames, { near, all = {}, one = {} }) {
  const raw = untangle(frames, near), first = smooth(raw), hand = Object.entries(one);
  let base = first;
  if (hand.length) {
    const edit = raw.map(p => ({ ...p }));
    for (const [i, set] of hand) for (const [n, [x, y]] of Object.entries(set)) { const m = all[n] ? fromLocal(first[i], n, all[n]) : [0, 0]; edit[i][n] = [x - m[0], y - m[1], 1, true]; }
    base = smooth(edit);
  }
  return base.map((p, i) => ({ ...p, ...Object.fromEntries(NAMES.map(n => {
    if (one[i]?.[n]) return [n, one[i][n]];
    if (!p[n] || !all[n]) return [n, p[n]];
    const m = fromLocal(p, n, all[n]); return [n, [p[n][0] + m[0], p[n][1] + m[1]]];
  })), base: p }));
}

export const anglesOf = (p, dir) => Object.fromEntries(Object.entries(ANGLES).map(([k, a]) => [k, a.needs.every(n => p[n]) ? a.of(p, dir) : null]));

// Kurbelwinkel aus der Bahn des Fußes: 0° oben, 90° vorn, 180° unten. Der Fuß steht auf dem Pedal, seine Bahn ist fast ein Kreis.
// Zwei Drittel des Wegs vom Knöchel zur Fußspitze, etwa dort liegt die Pedalachse. Die Punkte am Fuß springen stark. Deshalb gilt der Schnitt über eine ganze Umdrehung: Eine Kurbel mit Schwungmasse dreht gleichmäßig (Annahme).
export function crank(points, dir) {
  const feet = points.map(p => (p.toe && p.ankle ? [(p.toe[0] * 2 + p.ankle[0]) / 3, (p.toe[1] * 2 + p.ankle[1]) / 3] : null)), seen = feet.filter(Boolean);
  if (seen.length < 10) return null;
  const range = (l, k) => { const v = l.map(f => f[k]); return [quantile(v, 0.02), quantile(v, 0.98)]; }, [x0, x1] = range(seen, 0), [y0, y1] = range(seen, 1), rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  if (!(rx > 0 && ry > 0)) return null;
  const raw = feet.map(f => (f ? (deg(Math.atan2((f[0] - (x0 + x1) / 2) * dir / rx, ((y0 + y1) / 2 - f[1]) / ry)) + 360) % 360 : null)), phase = raw.map(() => null), parts = [];
  // Nach einer längeren Lücke ist unklar, wie oft die Kurbel herum war: Dort beginnt ein neues Stück.
  raw.forEach((v, i) => { if (v === null) return; const last = parts.at(-1); if (!last || points[i].t - points[last.at(-1)].t > 0.2) parts.push([i]); else last.push(i); });
  parts.forEach((part, nr) => {
    let sum = raw[part[0]] + nr * 360000; const turned = part.map((i, j) => { if (j) { const d = raw[i] - raw[part[j - 1]]; sum += d - 360 * Math.round(d / 360); } return sum; }), t = part.map(i => points[i].t), n = part.length - 1;
    const speed = (turned[n] - turned[0]) / (t[n] - t[0]), round = 360 / speed; if (!(speed > 90) || t[n] - t[0] < round) return;
    part.forEach((i, j) => {
      const mid = Math.max(t[0] + round / 2, Math.min(t[n] - round / 2, t[j])), use = []; for (let k = 0; k <= n; k++) if (Math.abs(t[k] - mid) <= round / 2) use.push(k);
      phase[i] = mean(use.map(k => turned[k])) + speed * (t[j] - mean(use.map(k => t[k])));
    });
  });
  const toes = points.map(p => p.toe).filter(Boolean), [a, b] = range(toes, 0), [c, d] = range(toes, 1);
  return { phase, ratio: (b - a) / (d - c) };
}

// Ganze Umdrehungen von oben nach oben, nur ohne größere Lücken und nur vorwärts.
export function turns(points, phase) {
  const cuts = [];
  for (let i = 1; i < phase.length; i++) {
    const a = phase[i - 1], b = phase[i]; if (a === null || b === null || b <= a) continue;
    const k = Math.floor(b / 360); if (Math.floor(a / 360) < k) cuts.push({ k, i, t: points[i - 1].t + (points[i].t - points[i - 1].t) * (k * 360 - a) / (b - a) });
  }
  const out = [];
  for (let c = 1; c < cuts.length; c++) {
    const a = cuts[c - 1], b = cuts[c]; if (b.k !== a.k + 1) continue;
    const idx = []; for (let i = a.i; i < b.i; i++) if (phase[i] !== null) idx.push(i);
    const time = b.t - a.t, gap = Math.max(...idx.map((i, j) => (j ? phase[i] - phase[idx[j - 1]] : 0)));
    if (time > 0.25 && time < 4 && idx.length >= 8 && gap < 75) out.push({ from: a.t, to: b.t, k: a.k, idx, wide: [a.i - 1, ...idx, b.i], time }); // wide: dazu je ein Bild davor und danach, damit 0° und 360° nicht fehlen
  }
  return out;
}
// Wert eines Winkels an einer Kurbelstellung, zwischen zwei Bildern gerade verbunden.
export const valueAt = (vals, phase, idx, want) => {
  for (let j = 1; j < idx.length; j++) { const a = idx[j - 1], b = idx[j]; if (phase[a] <= want && phase[b] >= want && vals[a] !== null && vals[b] !== null) return vals[a] + (vals[b] - vals[a]) * (want - phase[a]) / ((phase[b] - phase[a]) || 1); }
  return null;
};

// Auswertung: je Winkel kleinster und größter Wert je Umdrehung (gemittelt, mit Streuung), Schnitt, Bewegungsumfang und Verlauf über die Kurbel.
export function analyse(frames, { near, all, one } = {}) {
  const dir = near === 'right' ? 1 : -1, points = track(frames, { near, all, one }), angles = points.map(p => anglesOf(p, dir)), wheel = crank(points, dir);
  const rounds = wheel ? turns(points, wheel.phase) : [], enough = rounds.length >= LIMITS.turns, stats = {};
  for (const k of Object.keys(ANGLES)) {
    const vals = angles.map(a => a[k]), each = rounds.map(r => ({ r, v: r.idx.map(i => vals[i]).filter(x => x !== null) })).filter(e => e.v.length >= e.r.idx.length * 0.8);
    if (!enough || each.length < LIMITS.turns) { stats[k] = null; continue; }
    const lo = each.map(e => Math.min(...e.v)), hi = each.map(e => Math.max(...e.v)), av = each.map(e => mean(e.v)), low = each.map(e => valueAt(vals, wheel.phase, e.r.wide, e.r.k * 360 + 180)).filter(x => x !== null);
    const curve = Array.from({ length: LIMITS.bins + 1 }, (_, b) => { const l = each.map(e => valueAt(vals, wheel.phase, e.r.wide, e.r.k * 360 + b * 360 / LIMITS.bins)).filter(x => x !== null); return l.length >= 2 ? { at: b * 360 / LIMITS.bins, m: mean(l), sd: sd(l) } : null; }).filter(Boolean);
    stats[k] = { n: each.length, min: mean(lo), max: mean(hi), minSd: sd(lo), maxSd: sd(hi), mean: mean(av), range: mean(hi.map((h, i) => h - lo[i])), bottom: low.length >= LIMITS.turns ? mean(low) : null, bottomSd: low.length ? sd(low) : null, curve };
  }
  return { near, dir, points, angles, phase: wheel?.phase || points.map(() => null), ratio: wheel?.ratio ?? null, turns: rounds, cadence: rounds.length ? 60 / mean(rounds.map(r => r.time)) : null, stats, enough };
}

// Kopfhöhe für die Aero-Ansicht: wie weit das Ohr über der Schulter liegt, in Prozent der Strecke Hüfte–Schulter. Ein Helm über den Ohren macht das ungenau.
export function headOf(a, frames) {
  const k = a.near === 'left' ? 0 : 1, l = []; frames.filter(f => f[a.near]).forEach((f, i) => { const p = a.points[i], e = f.ears?.[k]; if (e && e[2] >= LIMITS.see && p?.shoulder && p.hip) l.push((p.shoulder[1] - e[1]) / dist(p.shoulder, p.hip) * 100); });
  return l.length >= 20 ? mean(l) : null;
}

// Bild am unteren Totpunkt zum Prüfen der Punkte: das deutlichste unter den passenden.
export function bottomFrame(a, frames) {
  let best = -1, score = -1;
  const ok = frames.filter(f => f.left);
  a.turns.forEach(r => r.idx.forEach(i => { const off = Math.abs(((a.phase[i] % 360) + 360) % 360 - 180); if (off > 20) return; const f = ok[i][a.near], s = Math.min(f.hip[2], f.knee[2], f.ankle[2]) - off / 200; if (s > score) { score = s; best = i; } }));
  return best;
}

// Güte der Messung. level: good, warn oder bad. Mit „bad“ gibt es keine Bewertung. info: { fps, light } aus dem Video.
export function quality(a, frames, info = {}) {
  const out = [], add = (level, text) => out.push({ level, text }), n = a.points.length, share = frames.length ? a.angles.filter(x => x.knee !== null).length / frames.length : 0;
  const seen = frames.filter(f => f[a.near]).map(f => Math.min(...['hip', 'knee', 'ankle'].map(k => f[a.near][k][2]))), size = n ? median(a.points.map(p => (p.hip && p.ankle ? dist(p.hip, p.ankle) : 0))) : 0;
  const t = a.turns.length;
  if (t < LIMITS.turns) add('bad', `Nur ${t} ganze ${t === 1 ? 'Umdrehung' : 'Umdrehungen'} erkannt. Nötig sind mindestens ${LIMITS.turns}.`);
  else add(t < LIMITS.goodTurns ? 'warn' : 'good', `${t} ganze Umdrehungen ausgewertet${t < LIMITS.goodTurns ? `, besser sind ab ${LIMITS.goodTurns}` : ''}.`);
  add(share < 0.7 ? 'bad' : share < 0.9 ? 'warn' : 'good', `Das Bein ist in ${Math.round(share * 100)} % der Bilder erkannt.`);
  if (seen.length && mean(seen) < 0.75) add('warn', 'Die KI ist sich bei Hüfte, Knie oder Knöchel oft unsicher. Enge Kleidung und freie Sicht aufs Bein helfen.');
  if (size && size < 220) add(size < 110 ? 'bad' : 'warn', 'Du bist im Bild recht klein. Geh näher heran oder nimm eine höhere Auflösung.');
  if (a.ratio && t && (a.ratio < 0.92 || a.ratio > 1.12)) add('warn', 'Die Fußbahn ist kein Kreis. Wahrscheinlich steht die Kamera schräg, dann stimmen alle Winkel weniger.');
  if (info.light !== undefined && info.light < 55) add('warn', 'Das Bild ist dunkel. Mehr Licht macht die Erkennung sicherer.');
  if (info.fps && info.fps < 20) add('warn', 'Das Video hat wenige Bilder je Sekunde. Die größte Streckung kann dazwischen liegen.');
  if (a.stats.knee?.maxSd > 4) add('warn', 'Das Knie streckt sich von Umdrehung zu Umdrehung verschieden weit. Tritt gleichmäßig oder prüfe die Gelenkpunkte.');
  return { list: out, level: out.some(x => x.level === 'bad') ? 'bad' : out.some(x => x.level === 'warn') ? 'warn' : 'good' };
}

// Live-Kamera: Ist der Fahrer ganz im Bild? Gibt einen kurzen Hinweis zurück, '' heißt gut.
export function framed(f, w, h, view) {
  if (!f?.left) return 'Niemand zu erkennen. Stell dich oder setz dich ins Bild.';
  const sides = view === 'side' ? [direction([f]) === 1 ? f.right : f.left] : [f.left, f.right], p = sides.flatMap(s => ['shoulder', 'hip', 'knee', 'ankle'].map(n => s[n])), m = 0.02;
  if (p.some(([x, y]) => x < w * m || x > w * (1 - m) || y < h * m || y > h * (1 - m))) return `Du bist nicht ganz im Bild. ${w > h ? 'Stell das Handy hochkant oder etwas weiter weg.' : 'Stell das Handy etwas weiter weg.'}`;
  if (p.some(q => q[2] < LIMITS.see)) return 'Nicht alle Gelenke sind zu sehen. Gibt es genug Licht und ist das Bein frei?';
  const wide = Math.abs(f.left.shoulder[0] - f.right.shoulder[0]), long = Math.hypot((f.left.shoulder[0] + f.right.shoulder[0] - f.left.hip[0] - f.right.hip[0]) / 2, (f.left.shoulder[1] + f.right.shoulder[1] - f.left.hip[1] - f.right.hip[1]) / 2);
  if (view === 'side' && wide > long * 0.6) return 'Das sieht nicht nach einer Aufnahme von der Seite aus.';
  if (Math.hypot(p[0][0] - p[3][0], p[0][1] - p[3][1]) < 220) return 'Du bist recht klein im Bild. Geh mit dem Handy etwas näher heran.';
  return '';
}
