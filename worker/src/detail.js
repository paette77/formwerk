// Eine Einheit im Detail: Verlauf, Intervalle, Ausdauer bei langen Einheiten und Strecke ohne private Orte.
// Nur reine Funktionen. Alle Grenzen sind Annahmen. Nichts davon geht an die KI.
import { BadRequest, isObj, list, numIn, text } from './input.js';

export const STEP = 5; // Sekunden je Wert im Verlauf
const PAUSE = 30, ROUTE_STEP = 10, ROUTE_MAX = 1500, SPAN_MAX = 24 * 3600;
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const round = (v, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; };

// Sekunden je Pulswert: { 128: 340, 129: 512, … }. Lücken über 30 Sekunden gelten als Pause.
export function pulseSeconds(samples) {
  const out = {};
  samples.forEach((s, i) => {
    if (!s.hr) return;
    const gap = i + 1 < samples.length ? samples[i + 1].t - s.t : 1;
    if (gap > 0) out[s.hr] = (out[s.hr] || 0) + (gap <= PAUSE ? gap : 1);
  });
  return out;
}

// ---------- Verlauf ----------
// Mittelwerte je 5 Sekunden ab dem Start: Puls, Meter je Sekunde, Watt. Als Text gespeichert, das spart Platz.
export function toStream(samples) {
  if (!samples.length) return null;
  const t0 = samples[0].t, n = Math.floor(Math.min(SPAN_MAX, samples.at(-1).t - t0) / STEP) + 1, keys = ['hr', 'v', 'w'];
  const sum = Object.fromEntries(keys.map(k => [k, Array.from({ length: n }, () => [0, 0])]));
  samples.forEach((s, i) => {
    const gap = i + 1 < samples.length ? samples[i + 1].t - s.t : 1;
    if (!(gap > 0)) return;
    // Uhren schreiben nicht immer jede Sekunde: Ein Wert gilt bis zum nächsten, außer nach einer Pause.
    for (let t = s.t, end = s.t + (gap <= PAUSE ? gap : 1); t < end; t++) {
      const bin = Math.floor((t - t0) / STEP);
      if (bin < 0 || bin >= n) break;
      for (const k of keys) { const v = k === 'hr' ? s.hr || null : s[k]; if (v !== null) { sum[k][bin][0] += v; sum[k][bin][1]++; } }
    }
  });
  const join = (k, d) => (sum[k].some(([, c]) => c) ? sum[k].map(([x, c]) => (c ? round(x / c, d) : '')).join(',') : '');
  return { hr: join('hr', 0), v: join('v', 2), w: join('w', 0) };
}
export function fromStream(s) {
  const read = v => (v ? v.split(',').map(x => (x === '' ? null : +x)) : null);
  return s ? { hr: read(s.hr), v: read(s.v), w: read(s.w) } : null;
}

// ---------- Ausdauer bei langen Einheiten ----------
// Vergleicht Watt oder Tempo je Pulsschlag in der ersten und zweiten Hälfte. Positiv: Der Puls ist gestiegen.
// Nur gleichmäßige Einheiten ab 60 (Laufen) oder 90 Minuten (Rad) ohne die ersten zehn Minuten.
export function drift(stream, sport) {
  const out = stream && (sport === 'ride' ? stream.w : sport === 'run' ? stream.v : null), hr = stream?.hr;
  if (!out || !hr) return null;
  const moving = [];
  for (let i = 0; i < out.length; i++) if (hr[i] && out[i] !== null && (stream.v?.[i] ?? 1) > (sport === 'run' ? 1.2 : 0.5)) moving.push([out[i], hr[i]]);
  if (moving.length * STEP < (sport === 'ride' ? 5400 : 3600)) return null;
  const rows = moving.slice(600 / STEP), size = 600 / STEP, blocks = [];
  for (let i = 0; i + size <= rows.length; i += size) blocks.push(mean(rows.slice(i, i + size).map(r => r[0])));
  const avg = mean(blocks), spread = Math.sqrt(mean(blocks.map(b => (b - avg) ** 2))) / avg;
  if (!(avg > 0) || spread > (sport === 'ride' ? 0.15 : 0.08)) return null;
  const half = rows.length >> 1, parts = [rows.slice(0, half), rows.slice(half)].map(p => ({ out: mean(p.map(r => r[0])), hr: mean(p.map(r => r[1])) }));
  if (Math.abs(parts[1].out / parts[0].out - 1) > 0.1) return null;
  return { pct: round((parts[0].out / parts[0].hr / (parts[1].out / parts[1].hr) - 1) * 100, 1), hr: parts.map(p => Math.round(p.hr)), out: parts.map(p => (sport === 'run' ? Math.round(1000 / p.out) : Math.round(p.out))) };
}

// ---------- Intervalle ----------
const KEY = { ride: ['ftp', 'w'], run: ['runPace', 'v'] };
// Sucht die geplanten Wiederholungen ab Zone 3 der Reihe nach in der Aufzeichnung: die Abschnitte mit dem höchsten Schnitt.
// plan mit Zielwerten (withTargets). null: nichts zu prüfen. reason: warum es keine Aussage gibt.
export function intervals(stream, plan, sport) {
  if (!KEY[sport]) return null;
  const [key, signal] = KEY[sport], steps = (plan?.steps || []).filter(s => s.sport === sport && s.part === 'main' && s.zone >= 3 && (s.seconds || s.meters));
  if (!steps.length) return null;
  const target = s => s.targets?.find(t => t.key === key);
  if (steps.some(s => !target(s))) return { reason: 'target' };
  if (!stream?.[signal]) return { reason: 'signal' };
  // Pace als Tempo in m/s: Bei Watt und Tempo ist mehr dann immer schneller.
  const speed = v => (v === null ? null : sport === 'run' ? 1000 / v : v), expected = s => { const t = target(s), a = speed(t.from), b = speed(t.to); return a && b ? (a + b) / 2 : a || b; };
  const reps = steps.flatMap((s, nr) => Array.from({ length: s.repeat }, (_, i) => ({ s, nr, gap: i ? Math.max(1, Math.floor(s.rest * 0.5 / STEP)) : 0, len: s.seconds || s.meters / (sport === 'ride' ? 9 : expected(s)) })));
  if (reps.some(r => r.len < 55)) return { reason: 'short' };
  if (reps.length > 60) return { reason: 'unclear' };
  const x = stream[signal].map(v => v || 0), n = x.length, pre = [0], dist = [0];
  for (let i = 0; i < n; i++) { pre.push(pre[i] + x[i]); dist.push(dist[i] + (stream.v?.[i] || 0) * STEP); }
  // Anfang jedes möglichen Abschnitts, der bei „end“ aufhört. Bei Strecken bestimmt die gelaufene Distanz die Länge.
  const startsOf = s => {
    if (s.seconds) { const l = Math.max(1, Math.round(s.seconds / STEP)); return Array.from({ length: n + 1 }, (_, e) => (e >= l ? e - l : -1)); }
    let a = 0;
    return Array.from({ length: n + 1 }, (_, e) => { while (a + 1 < e && dist[e] - dist[a + 1] >= s.meters) a++; return dist[e] - dist[a] >= s.meters ? a : -1; });
  };
  const starts = steps.map(startsOf), avg = (a, b) => (pre[b] - pre[a]) / (b - a);
  let best = new Float64Array(n + 1); const from = [];
  for (const r of reps) {
    const next = new Float64Array(n + 1).fill(-Infinity), pick = new Int32Array(n + 1).fill(-1);
    for (let e = 1; e <= n; e++) {
      next[e] = next[e - 1]; pick[e] = pick[e - 1];
      const a = starts[r.nr][e], prev = a - r.gap;
      if (a < 0 || prev < 0 || best[prev] === -Infinity) continue;
      const score = best[prev] + avg(a, e) / expected(r.s);
      if (score > next[e]) { next[e] = score; pick[e] = e; }
    }
    best = next; from.push(pick);
  }
  if (best[n] === -Infinity) return { reason: 'unclear' };
  const found = [];
  for (let k = reps.length - 1, end = n; k >= 0; k--) { const e = from[k][end], a = starts[reps[k].nr][e]; found.unshift({ r: reps[k], a, e }); end = a - reps[k].gap; }
  // Sicher nur, wenn die Abschnitte klar über dem liegen, was davor, dazwischen und danach war.
  const inside = new Uint8Array(n); for (const f of found) inside.fill(1, f.a, f.e);
  const rest = x.filter((v, i) => !inside[i] && stream[signal][i] !== null), hard = mean(found.map(f => avg(f.a, f.e)));
  if (rest.length * STEP < 60 || hard < mean(rest) * 1.08 || found.some(f => avg(f.a, f.e) < expected(f.r.s) * 0.7)) return { reason: 'unclear' };
  return {
    list: found.map(({ r, a, e }) => {
      const v = avg(a, e), t = target(r.s), lo = speed(t.from), hi = speed(t.to);
      const hr = stream.hr ? stream.hr.slice(a, e).filter(Boolean) : [];
      const state = lo && v < lo * 0.98 ? 'low' : hi && v > hi * 1.02 ? 'high' : 'ok'; // 2 % Spielraum
      return { set: r.nr, start: a * STEP, sec: (e - a) * STEP, value: Math.round(sport === 'run' ? 1000 / v : v), from: t.from, to: t.to, hr: hr.length ? Math.max(...hr) : null, state };
    }),
  };
}

// ---------- Strecke und private Orte ----------
export const RADII = [200, 400, 800, 1200, 1600];
export const DEFAULT_PRIVACY = { on: true, ends: 400, places: [], rev: 1 };
const PLACES = 10;
const meters = (a, b) => {
  const rad = Math.PI / 180, x = (b.lon - a.lon) * rad * Math.cos((a.lat + b.lat) / 2 * rad), y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
};
// Änderungen an den Einstellungen. rev steigt, damit alle Strecken neu gelesen werden.
export function mergePrivacy(old, b, newId) {
  const out = { ...DEFAULT_PRIVACY, ...old };
  let changed = false;
  if ('on' in b) { if (typeof b.on !== 'boolean') throw new BadRequest('Die Daten sind nicht lesbar.'); changed ||= out.on !== b.on; out.on = b.on; }
  if ('ends' in b) { if (b.ends !== 0 && !RADII.includes(b.ends)) throw new BadRequest('Dieser Umkreis ist nicht möglich.'); changed ||= out.ends !== b.ends; out.ends = b.ends; }
  if ('add' in b) {
    const p = isObj(b.add) ? b.add : {}, lat = numIn(p.lat, -85, 85), lon = numIn(p.lon, -180, 180), name = text(p.name, 40);
    if (!name) throw new BadRequest('Bitte einen Namen eintragen, zum Beispiel Zuhause.');
    if (lat === null || lon === null) throw new BadRequest('Dieser Ort ist nicht lesbar.');
    if (!RADII.includes(p.r)) throw new BadRequest('Dieser Umkreis ist nicht möglich.');
    if (list(out.places, PLACES).length >= PLACES) throw new BadRequest(`Mehr als ${PLACES} private Orte sind nicht möglich.`);
    out.places = [...out.places, { id: newId, name, lat: round(lat, 5), lon: round(lon, 5), r: p.r }]; changed = true;
  }
  if ('remove' in b) { const left = out.places.filter(p => p.id !== b.remove); changed ||= left.length !== out.places.length; out.places = left; }
  return changed ? { ...out, rev: out.rev + 1 } : out;
}
// Koordinaten gehen nie zurück an die App, nur Name und Umkreis.
export const showPrivacy = p => { const { on, ends, places } = { ...DEFAULT_PRIVACY, ...p }; return { on, ends, places: places.map(({ id, name, r }) => ({ id, name, r })) }; };

// Etwa alle zehn Sekunden ein Punkt. Was um Start, Ziel oder einen privaten Ort liegt, wird gar nicht erst gespeichert.
// Text: „Breite,Länge,Sekunde,Puls,Tempo,Watt,Höhe,Meter“, Punkte durch „;“, Lücken durch „|“ getrennt.
export function toRoute(samples, privacy) {
  const p = { ...DEFAULT_PRIVACY, ...privacy }, gps = samples.filter(s => s.lat !== null);
  if (!p.on || gps.length < 2) return '';
  const zones = [...(p.ends ? [{ ...gps[0], r: p.ends }, { ...gps.at(-1), r: p.ends }] : []), ...p.places];
  const t0 = samples[0].t, every = Math.max(ROUTE_STEP, Math.ceil((gps.at(-1).t - t0) / ROUTE_MAX)), parts = [[]];
  let last = -Infinity, before = null;
  for (const s of gps) {
    const gap = before !== null && s.t - before > PAUSE * 4; before = s.t;
    if (zones.some(z => meters(z, s) <= z.r)) { if (parts.at(-1).length) parts.push([]); last = -Infinity; continue; }
    if (gap && parts.at(-1).length) { parts.push([]); last = -Infinity; }
    if (s.t - last < every) continue;
    last = s.t;
    parts.at(-1).push([round(s.lat, 5), round(s.lon, 5), s.t - t0, s.hr || '', s.v === null ? '' : round(s.v, 2), s.w ?? '', s.alt === null ? '' : Math.round(s.alt), s.d === null ? '' : Math.round(s.d)].join(','));
  }
  return parts.filter(x => x.length > 1).map(x => x.join(';')).join('|');
}
export const fromRoute = v => (v ? v.split('|').map(part => part.split(';').map(q => { const [lat, lon, t, hr, speed, w, alt, d] = q.split(',').map(x => (x === '' ? null : +x)); return { lat, lon, t, hr, v: speed, w, alt, d }; })) : []);
