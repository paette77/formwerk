// Schwimmen im Detail: Bahnen, Serien, Tempo ohne Pausen, Technik. Nur reine Funktionen. Alle Grenzen sind Annahmen. Nichts davon geht an die KI.
// Tempo ist hier immer m/s, je 100 m in Sekunden (wie die CSS).
const REST = 5, BLOCK = 60, MARGIN = 0.02; // Sekunden bis zur Pause, Sekunden je Abschnitt im Freiwasser, Spielraum beim Ziel
const CRAWL = 0;
const sum = a => a.reduce((s, x) => s + x, 0), mean = a => sum(a) / a.length;
const round = (v, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; };

// Bahnen aus der Originaldatei: { m: Beckenlänge, lengths: [[Beginn, Sekunden, Züge, Stil, Serie]] }.
// Eine neue Serie beginnt nach einer Pause oder wenn am Gerät die Rundentaste gedrückt wurde.
export function toPool({ lengths, laps, pool }, t0) {
  const all = (lengths || []).filter(l => l.start !== null && l.sec > 0).sort((a, b) => a.start - b.start).slice(0, 2000), out = [];
  if (!(pool >= 5 && pool <= 200) || !all.some(l => l.active)) return null;
  const starts = (laps || []).map(l => l.start).filter(s => s !== null), zero = t0 ?? all[0].start; let set = 0, prev = null, idle = false;
  for (const l of all) {
    if (!l.active) { idle = true; continue; }
    // Die Zeiten sind auf ganze Sekunden gerundet: Eine Runde zählt ab der Mitte der Bahn davor bis zur Mitte dieser.
    if (prev && (idle || l.start - prev.start - prev.sec > REST || starts.some(s => s > prev.start + prev.sec / 2 && s <= l.start + l.sec / 2))) set++;
    out.push([Math.max(0, l.start - zero), round(l.sec, 1), l.strokes || null, l.style, set]); prev = l; idle = false;
  }
  return { m: round(pool, 2), lengths: out };
}

const setsOf = pool => { const out = []; for (const l of pool.lengths) { if (out.at(-1)?.[0][4] !== l[4]) out.push([]); out.at(-1).push(l); } return out; };

// Sekunden je Tempo: { 105: 240, … }, Schlüssel sind Sekunden je 100 m. Ohne Pausen.
// Im Becken in Stücken von etwa 100 m, weil eine einzelne Bahn zu ungenau gemessen ist. Im Freiwasser je Minute.
export function paceSeconds(pool, stream) {
  const out = {}, add = (v, sec) => { const p = Math.min(600, Math.max(40, Math.round(100 / v))); out[p] = round((out[p] || 0) + sec, 1); };
  if (pool) {
    const n = Math.max(1, Math.round(100 / pool.m));
    for (const set of setsOf(pool)) {
      const parts = []; for (let i = 0; i < set.length; i += n) parts.push(set.slice(i, i + n));
      if (parts.length > 1 && parts.at(-1).length < n) parts.at(-2).push(...parts.pop());
      for (const p of parts) { const sec = sum(p.map(l => l[1])); add(p.length * pool.m / sec, sec); }
    }
  } else if (stream?.v) {
    const step = stream.step || 5, n = BLOCK / step;
    for (let i = 0; i < stream.v.length; i += n) { const v = stream.v.slice(i, i + n).filter(x => x > 0.2); if (v.length >= n / 2) add(mean(v), v.length * step); }
  }
  return Object.keys(out).length ? out : null;
}
const entries = pace => Object.entries(pace || {}).map(([p, s]) => [+p, s]);
export const swimSeconds = pace => sum(entries(pace).map(([, s]) => s));
// Sekunden in Zone 1 bis 5 nach der CSS. Kleiner ist schneller.
export function paceZones(pace, rows) {
  const out = rows.map(() => 0);
  for (const [p, s] of entries(pace)) out[Math.max(0, rows.findLastIndex(z => z.from === null || p <= z.from))] += s;
  return out;
}
// Wie beim Laufen: gewichteter Schnitt geteilt durch die CSS. Nur Zeit im Wasser, keine Pausen.
export function swimFactor(pace, css) {
  const l = entries(pace), all = sum(l.map(([, s]) => s));
  return all >= 300 ? { sec: all, factor: (sum(l.map(([p, s]) => s * (css / p) ** 4)) / all) ** 0.25 } : null;
}

// Alles für die Anzeige: Summen, Bahnen, Serien mit Ziel, Technik. plan mit Zielwerten (withTargets).
export function swimView(pool, plan) {
  if (!pool) return null;
  const all = pool.lengths, end = l => l[0] + l[1], strokes = l => { const x = l.map(b => b[2]).filter(Boolean); return x.length ? round(mean(x), 1) : null; };
  const groups = setsOf(pool), sets = groups.map((l, i) => {
    const sec = sum(l.map(b => b[1])), m = Math.round(l.length * pool.m), styles = [...new Set(l.map(b => b[3]))], next = groups[i + 1];
    return { n: l.length, m, sec: Math.round(sec), v: round(l.length * pool.m / sec, 3), strokes: strokes(l), style: styles.length === 1 ? styles[0] : 5, rest: next ? Math.max(0, Math.round(next[0][0] - end(l.at(-1)))) : null };
  });
  const sec = sum(all.map(b => b[1]));
  return {
    pool: pool.m, count: all.length, sec: Math.round(sec), rest: sum(sets.map(s => s.rest || 0)), v: round(all.length * pool.m / sec, 3), strokes: strokes(all), other: all.some(b => b[3] !== CRAWL),
    lengths: all.map(([start, s, n, style]) => [start, s, n, style]), sets, goals: goals(sets, plan), technique: technique(pool),
  };
}

// Ordnet die geplanten Serien (Hauptteil mit Strecke) den geschwommenen zu: gleiche Strecke, gleiche Anzahl, gleiche Reihenfolge.
// Passen mehrere Stellen, gilt die, die dem Zieltempo am nächsten kommt. Schreibt goal { from, to, state } an jede Serie.
function goals(sets, plan) {
  const steps = (plan?.steps || []).filter(s => s.sport === 'swim' && s.part === 'main' && s.zone && s.meters);
  if (!steps.length) return null;
  const aim = s => s.targets?.find(t => t.key === 'css');
  if (steps.some(s => !aim(s))) return { reason: 'target' };
  const range = s => { const t = aim(s); return { from: t.from, to: t.to, lo: t.from ? 100 / t.from : 0, hi: t.to ? 100 / t.to : Infinity }; }; // from ist die langsamere Grenze
  const ranges = steps.map(range), off = (v, r) => (v < r.lo ? r.lo - v : v > r.hi ? v - r.hi : 0);
  const memo = new Map(), best = (i, j) => {
    if (i === steps.length) return { score: 0, at: [] };
    if (j >= sets.length) return null;
    const key = i * 1e4 + j; if (memo.has(key)) return memo.get(key);
    const s = steps[i], part = sets.slice(j, j + s.repeat); let out = best(i, j + 1);
    if (part.length === s.repeat && part.every(x => x.m === s.meters)) { const rest = best(i + 1, j + s.repeat); if (rest) { const score = rest.score + sum(part.map(x => off(x.v, ranges[i]))); if (!out || score <= out.score) out = { score, at: [j, ...rest.at] }; } }
    memo.set(key, out); return out;
  };
  const found = best(0, 0); if (!found) return { reason: 'unclear' };
  let ok = 0, n = 0;
  found.at.forEach((j, i) => {
    const { from, to, lo, hi } = ranges[i];
    for (const s of sets.slice(j, j + steps[i].repeat)) { const state = s.v < lo * (1 - MARGIN) ? 'low' : s.v > hi * (1 + MARGIN) ? 'high' : 'ok'; s.goal = { from, to, state }; n++; if (state === 'ok') ok++; }
  });
  return { ok, n };
}

// Züge je Bahn in der ersten und zweiten Hälfte. Nur Kraulbahnen, deren Tempo höchstens 5 % vom mittleren abweicht.
export function technique(pool) {
  const crawl = pool.lengths.filter(l => l[3] === CRAWL && l[2]); if (crawl.length < 12) return null;
  const mid = [...crawl].sort((a, b) => a[1] - b[1])[crawl.length >> 1][1], like = crawl.filter(l => Math.abs(l[1] / mid - 1) <= 0.05);
  if (like.length < 12) return null;
  const h = like.length >> 1, parts = [like.slice(0, h), like.slice(-h)].map(p => ({ strokes: mean(p.map(l => l[2])), sec: mean(p.map(l => l[1])) }));
  if (Math.abs(parts[1].sec / parts[0].sec - 1) > 0.03) return null;
  const diff = parts[1].strokes - parts[0].strokes, clear = Math.abs(diff) >= 1 && Math.abs(diff) >= parts[0].strokes * 0.05;
  return { n: h * 2, strokes: parts.map(p => round(p.strokes, 1)), pace: parts.map(p => Math.round(p.sec / pool.m * 100)), trend: !clear ? 'same' : diff > 0 ? 'more' : 'less' };
}
