// Eine Einheit im Detail: Verlauf, Intervalle, Ausdauer bei langen Einheiten und Strecke ohne private Orte.
// Nur reine Funktionen. Alle Grenzen sind Annahmen. Nichts davon geht an die KI.
import { BadRequest, isObj, list, numIn, text } from './input.js';
import { countRows } from './profile.js';
import { paceZones, swimFactor } from './swim.js';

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
// Mittelwerte je 5 Sekunden ab dem Start: Puls, Meter je Sekunde, Watt, Trittfrequenz. Als Text gespeichert, das spart Platz.
export function toStream(samples) {
  if (!samples.length) return null;
  const t0 = samples[0].t, n = Math.floor(Math.min(SPAN_MAX, samples.at(-1).t - t0) / STEP) + 1, keys = ['hr', 'v', 'w', 'c'];
  const sum = Object.fromEntries(keys.map(k => [k, Array.from({ length: n }, () => [0, 0])]));
  samples.forEach((s, i) => {
    const gap = i + 1 < samples.length ? samples[i + 1].t - s.t : 1;
    if (!(gap > 0)) return;
    // Uhren schreiben nicht immer jede Sekunde: Ein Wert gilt bis zum nächsten, außer nach einer Pause.
    for (let t = s.t, end = s.t + (gap <= PAUSE ? gap : 1); t < end; t++) {
      const bin = Math.floor((t - t0) / STEP);
      if (bin < 0 || bin >= n) break;
      for (const k of keys) { const v = k === 'hr' ? s.hr || null : s[k] ?? null; if (v !== null) { sum[k][bin][0] += v; sum[k][bin][1]++; } }
    }
  });
  const join = (k, d) => (sum[k].some(([, c]) => c) ? sum[k].map(([x, c]) => (c ? round(x / c, d) : '')).join(',') : '');
  return { hr: join('hr', 0), v: join('v', 2), w: join('w', 0), c: join('c', 0) };
}
export function fromStream(s) {
  const read = v => (v ? v.split(',').map(x => (x === '' ? null : +x)) : null);
  return s ? { hr: read(s.hr), v: read(s.v), w: read(s.w), c: read(s.c) } : null;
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
  const room = t => (t.from !== t.to ? 0.02 : sport === 'ride' ? 0.05 : 0.03); // Spielraum, bei einem einzelnen eigenen Wert mehr
  return {
    list: found.map(({ r, a, e }) => {
      const v = avg(a, e), t = target(r.s), lo = speed(t.from), hi = speed(t.to);
      const hr = stream.hr ? stream.hr.slice(a, e).filter(Boolean) : [];
      const state = lo && v < lo * (1 - room(t)) ? 'low' : hi && v > hi * (1 + room(t)) ? 'high' : 'ok';
      return { set: r.nr, start: a * STEP, sec: (e - a) * STEP, value: Math.round(sport === 'run' ? 1000 / v : v), from: t.from, to: t.to, hr: hr.length ? Math.max(...hr) : null, state };
    }),
  };
}

// ---------- Runden ----------
// Als Reihe [Beginn, Sekunden, Meter, Puls, Watt]. own: Runden der Uhr. km: gleich lange Abschnitte.
const SPLIT = { run: 1000, ride: 5000 };
export function toLaps(samples, laps) {
  if (!samples.length) return [];
  const t0 = samples[0].t;
  const l = laps.filter(x => x.sec >= 1 && x.start !== null).slice(0, 300).map(x => [Math.max(0, x.start - t0), Math.round(x.sec), Math.round(x.m || 0), x.hr, x.w]);
  return l.length > 1 ? l : [];
}
export function toSplits(samples, sport) {
  const size = SPLIT[sport], out = []; if (!size) return out;
  let cur = null; const t0 = samples[0]?.t;
  const close = (t, m) => { if (cur && m > size / 50) out.push([Math.round(cur.t - t0), Math.round(cur.sec), Math.round(m), cur.hs ? Math.round(cur.hr / cur.hs) : null, cur.ws ? Math.round(cur.w / cur.ws) : null]); cur = null; };
  let last = null;
  for (const s of samples) {
    if (s.d === null) continue;
    if (last) {
      cur ||= { t: last.t, d: last.d, sec: 0, hr: 0, hs: 0, w: 0, ws: 0 };
      const gap = s.t - last.t, sec = gap <= PAUSE ? gap : 0;
      cur.sec += sec; if (last.hr) { cur.hr += last.hr * sec; cur.hs += sec; } if (last.w !== null) { cur.w += last.w * sec; cur.ws += sec; }
      if (s.d - cur.d >= size) close(s.t, s.d - cur.d);
    }
    last = s;
  }
  if (cur) close(last.t, last.d - cur.d);
  return out.slice(0, 300);
}
export function showLaps(saved) {
  const l = saved?.laps?.length ? saved.laps : saved?.splits || [];
  return { own: !!saved?.laps?.length, list: l.map(([start, sec, m, hr, w]) => ({ start, sec, m, hr, w, v: m && sec ? round(m / sec, 2) : null })) };
}

// ---------- Kurven, Werte, Zonen und Bestwerte ----------
// Schritte je Minute: Die Uhr zählt beim Laufen nur einen Fuß.
const cadence = (stream, sport) => stream.c && (sport === 'run' ? stream.c.map(x => (x === null ? null : x * 2)) : sport === 'ride' ? stream.c : null);
const CURVE = 360;
export function curves(stream, sport) {
  if (!stream) return null;
  const all = { hr: stream.hr, v: stream.v, w: stream.w, c: cadence(stream, sport) }, n = Math.max(...Object.values(all).map(x => x?.length || 0)), k = Math.max(1, Math.ceil(n / CURVE)), out = { step: k * STEP };
  for (const [key, x] of Object.entries(all)) {
    if (!x?.some(v => v)) continue;
    out[key] = Array.from({ length: Math.ceil(n / k) }, (_, i) => { const part = x.slice(i * k, (i + 1) * k).filter(v => v !== null); return part.length ? round(mean(part), key === 'v' ? 2 : 0) : null; });
  }
  return Object.keys(out).length > 1 ? out : null;
}
// Kleinster, mittlerer und größter Wert. Beim Tempo gilt im Schnitt Strecke durch Zeit wie auf der Uhr.
export function stats(stream, sport, act) {
  if (!stream) return null;
  const row = (x, zero = true, avg = null) => { const v = (x || []).filter(y => y !== null && (zero || y > 0)); return v.some(y => y) ? { min: v.reduce((a, b) => Math.min(a, b)), avg: avg ?? mean(v), max: v.reduce((a, b) => Math.max(a, b)) } : null; };
  const whole = r => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]));
  const v = row(stream.v, true, act.dist && act.dur ? act.dist / act.dur : null);
  return { hr: whole(row(stream.hr, false)), v: v && Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x, 2)])), w: whole(row(stream.w)), c: whole(row(cadence(stream, sport), false)) };
}
// Gleitender Mittelwert über 30 Sekunden, Pausen fallen weg.
function smooth(x, keep = () => true) {
  const v = x.filter(y => y !== null && keep(y)), n = 30 / STEP; let sum = 0;
  return v.map((y, i) => { sum += y; if (i >= n) sum -= v[i - n]; return sum / Math.min(i + 1, n); });
}
const share = (values, rows, level) => { const sec = rows.map(() => 0); for (const [v, s] of values) sec[level(v)] += s; return rows.map((r, i) => ({ name: r.name, from: r.from ?? null, to: r.to ?? null, sec: sec[i], ...(r.level ? { level: r.level } : {}) })); };
const NAMES = ['Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Sehr hart'];
// Zeit je Zone. Puls nach dem Profil (own), sonst nach der Uhr. Tempo nur beim Laufen und Schwimmen (pace: Sekunden je Tempo), Watt nur beim Rad.
export function zoneTimes({ stream, sec, pace: swum, sport, zones, act }) {
  const rows = key => { const g = zones.find(z => z.key === key); return g?.own ? countRows(g.own.rows) : g?.rows; }, out = {}; // eigene Bereiche zuerst (level: ihre Stufe)
  const pulse = (sport === 'run' ? ['lthrRun', 'lthrRide', 'hrMax'] : ['lthrRide', 'lthrRun', 'hrMax']).map(rows).find(Boolean), hr = Object.entries(sec || {});
  const up = r => v => Math.max(0, r.findLastIndex(z => z.from === null || v >= z.from));
  if (pulse && hr.length) out.hr = { own: true, rows: share(hr.map(([v, s]) => [+v, s]), pulse, up(pulse)) };
  else if (act.zones?.some(z => z > 0)) out.hr = { own: false, rows: NAMES.map((name, i) => ({ name, from: null, to: null, sec: Math.round(act.zones[i] || 0) })) };
  const pace = sport === 'run' && rows('runPace'), power = sport === 'ride' && rows('ftp');
  if (pace && stream?.v) out.v = { rows: share(smooth(stream.v, v => v > 0.5).map(v => [Math.round(1000 / v), STEP]), pace, v => Math.max(0, pace.findLastIndex(z => z.from === null || v <= z.from))) };
  if (sport === 'swim' && swum && rows('css')) { const t = paceZones(swum, rows('css')); out.v = { rows: rows('css').map((r, i) => ({ name: r.name, from: r.from, to: r.to, sec: Math.round(t[i]), ...(r.level ? { level: r.level } : {}) })) }; }
  if (power && stream?.w) out.w = { rows: share(smooth(stream.w).map(v => [Math.round(v), STEP]), power, up(power)) };
  return out;
}
// Höchster Schnitt über 1, 5, 20 und 60 Minuten am Stück. Pausen zählen als null, beim Puls muss fast alles gemessen sein.
export function peaks(stream, sport) {
  if (!stream || !['ride', 'run'].includes(sport)) return [];
  const best = (x, n, need) => {
    if (!x || x.length < n) return null;
    let sum = 0, have = 0, top = null;
    x.forEach((v, i) => { sum += v || 0; have += v ? 1 : 0; if (i >= n) { sum -= x[i - n] || 0; have -= x[i - n] ? 1 : 0; } if (i >= n - 1 && have >= n * need) top = Math.max(top ?? 0, sum / (need ? have : n)); });
    return top || null;
  };
  return [60, 300, 1200, 3600].map(sec => { const n = sec / STEP, v = best(stream.v, n, 0), w = best(stream.w, n, 0), hr = best(stream.hr, n, 0.9); return { sec, v: v && round(v, 2), w: w && Math.round(w), hr: hr && Math.round(hr) }; }).filter(p => p.v || p.w || p.hr);
}

// ---------- Belastung und Intensität einer Einheit ----------
// Intensität: gewichteter Schnitt (Mittel der vierten Potenz über 30 Sekunden) geteilt durch die Schwelle. Eine Stunde an der Schwelle = 100.
// Rad nach Watt und FTP, Laufen nach Tempo und Schwellenpace ohne Ausgleich für Steigungen, Schwimmen nach Tempo und CSS ohne Pausen. Nur Anzeige: Formkurve und Belastungsverhältnis rechnen mit TRIMP.
const points = (sec, x) => Math.round(sec / 3600 * x * x * 100);
export function unitLoad(stream, sport, perf, pace = null) {
  if (sport === 'swim') {
    if (!pace) return null;
    if (!perf?.css) return { reason: 'target' };
    const x = swimFactor(pace, perf.css); return x ? { factor: round(x.factor, 2), points: points(x.sec, x.factor), norm: null } : { reason: 'signal' };
  }
  if (!['ride', 'run'].includes(sport)) return null;
  const limit = sport === 'ride' ? perf?.ftp : perf?.runPace && 1000 / perf.runPace;
  if (!limit) return { reason: 'target' };
  const x = sport === 'ride' ? stream?.w : stream?.v, moving = (stream?.hr || stream?.v || []).filter((h, i) => h || stream.v?.[i]).length;
  if (!x || x.filter(v => v !== null).length < moving * 0.8) return { reason: 'signal' };
  const v = smooth(x, y => sport === 'ride' || y > 0.5); if (v.length * STEP < 300) return { reason: 'signal' };
  const factor = mean(v.map(y => y ** 4)) ** 0.25 / limit;
  return { factor: round(factor, 2), points: points(v.length * STEP, factor), norm: sport === 'ride' ? Math.round(factor * limit) : null };
}
// Was der geplante Ablauf ungefähr ergibt: Mitte jeder Zone als Anteil der Schwelle (Annahme). Pausen und Schritte ohne Zone zählen als Zone 1, beim Schwimmen zählen Pausen gar nicht. v: geplantes Schwimmtempo ohne Pausen.
const MID = { ride: [0.5, 0.66, 0.83, 0.98, 1.13], run: [0.74, 0.82, 0.91, 0.98, 1.05], swim: [0.85, 0.92, 0.96, 1, 1.05] };
export function planned(plan, sport, perf) {
  if (!plan || plan.sport !== sport) return null;
  const out = { dist: plan.dist || null, dur: plan.dur || null, about: false, factor: null, points: null }, mid = MID[sport], steps = plan.steps || [], pace = sport === 'run' && perf?.runPace ? 1000 / perf.runPace : sport === 'swim' && perf?.css ? 100 / perf.css : null;
  if (!mid || !steps.length || steps.some(s => !s.seconds && !(s.meters && pace))) return out;
  const parts = steps.flatMap(s => { const f = s.pct ? (s.pct[0] + s.pct[1]) / 200 : mid[Math.max(1, s.zone) - 1]; return [[s.repeat * (s.seconds || s.meters / (pace * f)), f], [(s.repeat - 1) * s.rest, sport === 'swim' ? 0 : s.restPct ? (s.restPct[0] + s.restPct[1]) / 200 : mid[0]]]; }), sec = parts.reduce((n, [t]) => n + t, 0);
  const sum = parts.reduce((n, [t, f]) => n + t * f * f, 0), work = parts.reduce((n, [t, f]) => n + (f ? t : 0), 0);
  if (!out.dist && pace) { out.dist = Math.round(parts.reduce((n, [t, f]) => n + t * f * pace, 0)); out.about = true; if (Math.abs(sec - (out.dur || sec)) > 60) out.dur = Math.round(sec); }
  return { ...out, factor: round(Math.sqrt(sum / work), 2), points: points(work, Math.sqrt(sum / work)), ...(sport === 'swim' && pace ? { v: round(parts.reduce((n, [t, f]) => n + t * f * pace, 0) / work, 3) } : {}) };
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
