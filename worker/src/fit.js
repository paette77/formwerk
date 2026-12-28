// Liest die Messpunkte, Runden und Kalorien aus der Originaldatei einer Einheit (ZIP mit FIT-Datei). Gespeichert wird hier nichts.
// Was davon bleiben darf, entscheidet detail.js: Die Strecke nie ohne private Orte zu entfernen.
const MAX_ZIP = 20e6, MAX_FIT = 40e6;
const SESSION = 18, LAP = 19, RECORD = 20, LENGTH = 101, TIME = 253;
// Feldnummer: [Name, Bytes, Lesen]. Die erweiterten Felder für Höhe und Tempo haben Vorrang.
const u8 = (v, i) => v.getUint8(i), u16 = (v, i, l) => v.getUint16(i, l), u32 = (v, i, l) => v.getUint32(i, l), i32 = (v, i, l) => v.getInt32(i, l);
const DEGREE = 180 / 2 ** 31;
const MESSAGES = {
  [LAP]: { 2: ['start', 4, u32, 0xffffffff, x => x], 8: ['sec', 4, u32, 0xffffffff, x => x / 1000], 9: ['m', 4, u32, 0xffffffff, x => x / 100], 15: ['hr', 1, u8, 0xff, x => x || null], 19: ['w', 2, u16, 0xffff, x => x || null] },
  [LENGTH]: { 2: ['start', 4, u32, 0xffffffff, x => x], 3: ['whole', 4, u32, 0xffffffff, x => x / 1000], 4: ['sec', 4, u32, 0xffffffff, x => x / 1000], 5: ['strokes', 2, u16, 0xffff, x => x], 7: ['style', 1, u8, 0xff, x => x], 12: ['type', 1, u8, 0xff, x => x] },
  [SESSION]: { 44: ['pool', 2, u16, 0xffff, x => x / 100], 11: ['kcal', 2, u16, 0xffff, x => x], 192: ['feel', 1, u8, 0xff, x => x], 193: ['rpe', 1, u8, 0xff, x => x] },
  [RECORD]: {
  0: ['lat', 4, i32, 0x7fffffff, x => x * DEGREE], 1: ['lon', 4, i32, 0x7fffffff, x => x * DEGREE], 3: ['hr', 1, u8, 0xff, x => (x >= 30 && x <= 230 ? x : 0)],
  5: ['d', 4, u32, 0xffffffff, x => x / 100], 7: ['w', 2, u16, 0xffff, x => (x <= 2500 ? x : null)],
  4: ['c', 1, u8, 0xff, x => x],
  2: ['alt', 2, u16, 0xffff, x => (x - 2500) / 5], 6: ['v', 2, u16, 0xffff, x => x / 1000], 78: ['alt', 4, u32, 0xffffffff, x => (x - 2500) / 5], 73: ['v', 4, u32, 0xffffffff, x => x / 1000],
  },
};

export class FileError extends Error { constructor(message) { super(message); this.kind = 'file'; } }

// Entpackt die erste FIT-Datei.
export async function unzipFit(buffer) {
  if (buffer.byteLength > MAX_ZIP) throw new FileError('Die Datei ist zu groß.');
  const b = new Uint8Array(buffer), v = new DataView(buffer), u16 = i => v.getUint16(i, true), u32 = i => v.getUint32(i, true);
  let end = b.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0) throw new FileError('Die Datei ist kein ZIP.');
  for (let n = u16(end + 10), at = u32(end + 16); n > 0; n--) {
    if (u32(at) !== 0x02014b50) break;
    const method = u16(at + 10), size = u32(at + 20), full = u32(at + 24), len = u16(at + 28), local = u32(at + 42);
    if (/\.fit$/i.test(new TextDecoder().decode(b.subarray(at + 46, at + 46 + len)))) {
      if (full > MAX_FIT) throw new FileError('Die Datei ist zu groß.');
      const from = local + 30 + u16(local + 26) + u16(local + 28), data = b.subarray(from, from + size);
      if (method === 0) return data;
      if (method !== 8) break;
      return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    }
    at += 46 + len + u16(at + 30) + u16(at + 32);
  }
  throw new FileError('Im ZIP ist keine FIT-Datei.');
}

// samples der Reihe nach: { t: Sekunden, hr, v: m/s, w: Watt, c: Trittfrequenz, alt, lat, lon, d: Meter }. Fehlendes ist null, Puls 0.
// laps: { start, sec, m, hr, w }, wie die Uhr sie gespeichert hat. kcal: Summe aller Teile.
// lengths: Bahnen im Becken { start, sec, strokes, style, active }, pool: Beckenlänge in Metern.
// rpe und feel: Selbsteinschätzung am Gerät. Garmin speichert Anstrengung mal 10 und Befinden in 25er-Schritten, hier 1 bis 10 und 1 bis 5.
// Ohne Anstrengung zählt ein Befinden von 0 nicht: Das kann auch „nicht angegeben“ heißen (Annahme).
export function readFit(fit) {
  const v = new DataView(fit.buffer, fit.byteOffset, fit.byteLength), out = [], laps = [], lengths = []; let pool = null, kcal = null, rpe = null, feel = null;
  for (let start = 0; start + 12 <= fit.length;) {
    if (v.getUint32(start + 8, false) !== 0x2e464954) { if (!start) throw new FileError('Das ist keine FIT-Datei.'); break; } // „.FIT“
    let at = start + fit[start], clock = null;
    const end = at + v.getUint32(start + 4, true), kinds = {};
    if (end > fit.length) throw new FileError('Die FIT-Datei ist unvollständig.');
    while (at < end) {
      const head = fit[at++];
      if (!(head & 0x80) && head & 0x40) { // Beschreibung einer Nachrichtenart
        const little = fit[at + 1] !== 1, kind = { little, num: v.getUint16(at + 2, little), size: 0, time: -1, fields: [] }, n = fit[at + 4];
        at += 5;
        for (let i = 0; i < n; i++, at += 3) {
          const f = MESSAGES[kind.num]?.[fit[at]];
          if (fit[at] === TIME && fit[at + 1] === 4) kind.time = kind.size;
          if (f && fit[at + 1] === f[1]) kind.fields.push([fit[at] > 7 ? 1 : 0, kind.size, f]);
          kind.size += fit[at + 1];
        }
        kind.fields.sort((a, b) => a[0] - b[0]); // erweiterte Felder zuletzt
        if (head & 0x20) { const m = fit[at++]; for (let i = 0; i < m; i++, at += 3) kind.size += fit[at + 1]; }
        kinds[head & 15] = kind;
        continue;
      }
      const kind = kinds[head & 0x80 ? (head >> 5) & 3 : head & 15];
      if (!kind || at + kind.size > end) throw new FileError('Die FIT-Datei ist beschädigt.');
      if (kind.time >= 0) clock = v.getUint32(at + kind.time, kind.little);
      else if (head & 0x80 && clock !== null) clock += ((head & 31) - (clock & 31) + 32) % 32; // kurze Zeitangabe
      const fill = o => { for (const [, pos, [name, , read, invalid, value]] of kind.fields) { const raw = read(v, at + pos, kind.little); if (raw !== invalid) o[name] = value(raw); } return o; };
      if (kind.num === LAP) laps.push(fill({ start: null, sec: null, m: null, hr: null, w: null }));
      if (kind.num === LENGTH) { const l = fill({ start: null, whole: null, sec: null, strokes: null, style: null, type: 1 }); lengths.push({ start: l.start, sec: l.sec || l.whole, strokes: l.strokes, style: l.style, active: l.type === 1 }); }
      if (kind.num === SESSION) {
        const s = fill({ pool: null, kcal: null, rpe: null, feel: null }), told = s.rpe >= 10 && s.rpe <= 100;
        if (s.pool) pool = s.pool;
        if (s.kcal) kcal = (kcal || 0) + s.kcal;
        if (told) rpe = Math.round(s.rpe / 10);
        if (s.feel !== null && s.feel <= 100 && (told || s.feel > 0)) feel = Math.round(s.feel / 25) + 1;
      }
      if (kind.num === RECORD && clock !== null) {
        const s = fill({ t: clock, hr: 0, v: null, w: null, c: null, alt: null, lat: null, lon: null, d: null });
        if (s.lat === null || s.lon === null || (!s.lat && !s.lon)) s.lat = s.lon = null;
        if (!out.length || s.t >= out.at(-1).t) out.push(s);
      }
      at += kind.size;
    }
    start = end + 2;
  }
  // Tempo notfalls aus der Strecke
  out.forEach((s, i) => { const p = out[i - 1]; if (s.v === null && p && s.d !== null && p.d !== null && s.t > p.t && s.d >= p.d) s.v = (s.d - p.d) / (s.t - p.t); });
  return { samples: out, laps, lengths, pool, kcal, rpe, feel };
}

export async function readFile(buffer) {
  try { return readFit(await unzipFit(buffer)); } catch (e) { throw e instanceof FileError ? e : new FileError('Die Datei ist nicht lesbar.'); }
}
