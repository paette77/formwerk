// Liest aus der Originaldatei einer Einheit (ZIP mit FIT-Datei) nur, wie viele Sekunden bei welchem Puls trainiert wurde.
// Alles andere in der Datei, auch die GPS-Strecke, wird übersprungen und nie gespeichert.
const MAX_ZIP = 20e6, MAX_FIT = 40e6;
const RECORD = 20, TIME = 253, HEART_RATE = 3;
const PAUSE = 30; // Lücken über 30 Sekunden gelten als Pause (Annahme)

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

// Sekunden je Pulswert: { 128: 340, 129: 512, … }. Ohne Puls leer.
export function pulseSeconds(fit) {
  const v = new DataView(fit.buffer, fit.byteOffset, fit.byteLength), out = {};
  let last = null; // vorheriger Messpunkt
  const add = (t, hr) => {
    if (last && last.hr) { const gap = t === null ? 1 : t - last.t; if (gap > 0) out[last.hr] = (out[last.hr] || 0) + (gap <= PAUSE ? gap : 1); }
    last = { t, hr };
  };
  for (let start = 0; start + 12 <= fit.length;) {
    if (v.getUint32(start + 8, false) !== 0x2e464954) { if (!start) throw new FileError('Das ist keine FIT-Datei.'); break; } // „.FIT“
    let at = start + fit[start], clock = null;
    const end = at + v.getUint32(start + 4, true), kinds = {};
    if (end > fit.length) throw new FileError('Die FIT-Datei ist unvollständig.');
    while (at < end) {
      const head = fit[at++];
      if (!(head & 0x80) && head & 0x40) { // Beschreibung einer Nachrichtenart
        const little = fit[at + 1] !== 1, kind = { little, num: v.getUint16(at + 2, little), size: 0, time: -1, hr: -1 }, n = fit[at + 4];
        at += 5;
        for (let i = 0; i < n; i++, at += 3) {
          if (fit[at] === TIME && fit[at + 1] === 4) kind.time = kind.size;
          if (fit[at] === HEART_RATE && fit[at + 1] === 1) kind.hr = kind.size;
          kind.size += fit[at + 1];
        }
        if (head & 0x20) { const m = fit[at++]; for (let i = 0; i < m; i++, at += 3) kind.size += fit[at + 1]; }
        kinds[head & 15] = kind;
        continue;
      }
      const kind = kinds[head & 0x80 ? (head >> 5) & 3 : head & 15];
      if (!kind || at + kind.size > end) throw new FileError('Die FIT-Datei ist beschädigt.');
      if (kind.time >= 0) clock = v.getUint32(at + kind.time, kind.little);
      else if (head & 0x80 && clock !== null) clock += ((head & 31) - (clock & 31) + 32) % 32; // kurze Zeitangabe
      if (kind.num === RECORD && clock !== null) {
        const hr = kind.hr < 0 ? 0 : fit[at + kind.hr];
        add(clock, hr >= 30 && hr <= 230 ? hr : 0);
      }
      at += kind.size;
    }
    start = end + 2;
  }
  add(null, 0);
  return out;
}

export async function readPulse(buffer) {
  try { return pulseSeconds(await unzipFit(buffer)); } catch (e) { throw e instanceof FileError ? e : new FileError('Die Datei ist nicht lesbar.'); }
}
