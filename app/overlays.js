// Durchsichtige Vorlagen zum Einfügen über ein eigenes Foto (seit 1.59, vom Nutzer nach dem Vorbild von Strava gewünscht).
// Jede Vorlage malt auf eine 1080 Punkte breite Fläche ohne Hintergrund. Danach wird auf den Inhalt zugeschnitten.
const W = 1080, TALL = 1700, BLUE = '#2e7bff', FONT = 'Inter, system-ui, sans-serif';
const font = (c, weight, size, slant = '') => { c.font = `${slant} ${weight} ${size}px ${FONT}`; };
const center = (c, text, y) => c.fillText(text, W / 2 - c.measureText(text).width / 2, y);
function brand(c, m, y, h, left = null) { // Logo mit „Coach“, mittig oder ab left
  const lw = h * 1019 / 140; font(c, 700, h * 0.8); const all = lw + h * 0.35 + c.measureText('Coach').width, x = left ?? (W - all) / 2;
  c.drawImage(m.logo, x, y, lw, h); c.fillStyle = '#6ea4ff'; c.fillText('Coach', x + lw + h * 0.35, y + h * 0.86); c.fillStyle = '#fff';
}
function trace(c, m, x, y, w, h, color = BLUE, line = 16) {
  c.lineJoin = c.lineCap = 'round'; c.strokeStyle = color; c.lineWidth = line; c.beginPath();
  for (const l of m.fit(m.route, x + line, y + line, w - 2 * line, h - 2 * line)) l.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b)));
  c.stroke();
}
function column(c, m, y, big, small, gap, list = m.values) {
  for (const v of list) { font(c, 600, small); center(c, v.name, y + small); font(c, 800, big); center(c, v.text, y + small + big * 1.08); y += small + big * 1.08 + gap; }
  return y;
}
function pill(c, x, y, w, h) { c.strokeStyle = '#fff'; c.lineWidth = 4; c.beginPath(); c.roundRect(x, y, w, h, h / 2); c.stroke(); }

const DRAW = {
  list(c, m) { brand(c, m, 40, 60); column(c, m, 150, 84, 40, 50); },
  route(c, m) { const h = 150 + m.values.length * 173; trace(c, m, 60, 130, W - 120, Math.max(600, h - 130)); brand(c, m, 40, 60); column(c, m, 150, 84, 40, 50); },
  grid(c, m) {
    c.drawImage(m.glyph, 50, 30, 100, 100); brand(c, m, 48, 62, 180);
    const cols = m.values.length === 4 ? 2 : 3, w = 980 / cols; let size = 68;
    for (const v of m.values) do font(c, 800, size); while (c.measureText(v.text).width > w - 30 && (size -= 2) > 30);
    m.values.forEach((v, i) => { const x = 50 + i % cols * w, y = 180 + Math.floor(i / cols) * 150; font(c, 600, 34); c.fillText(v.name, x, y + 34); font(c, 800, size); c.fillText(v.text, x, y + 34 + size * 1.1); });
  },
  big(c, m) { let y = column(c, m, 40, 120, 54, 60, m.values.slice(0, 3)); if (m.route.length) { trace(c, m, 240, y, 600, 420); y += 480; } brand(c, m, y, 76); },
  pills(c, m) {
    const H = 84, rows = [[]], items = [{ logo: true }, { text: m.date }, { glyph: true }, ...m.values.map(v => ({ text: `${v.name} ${v.text}` }))]; font(c, 600, 38);
    for (const t of items) { t.w = t.logo ? 400 : t.glyph ? 124 : c.measureText(t.text).width + 64; if (rows.at(-1).reduce((s, x) => s + x.w, t.w) > 980) rows.push([]); rows.at(-1).push(t); }
    rows.forEach((row, r) => { let x = (W - row.reduce((s, t) => s + t.w, 0)) / 2; const y = 40 + r * H; for (const t of row) { pill(c, x, y, t.w, H); if (t.logo) c.drawImage(m.logo, x + 40, y + 20, 320, 44); else if (t.glyph) c.drawImage(m.glyph, x + 32, y + 12, 60, 60); else { font(c, 600, 38); c.fillText(t.text, x + 32, y + 55); } x += t.w; } });
  },
  laps(c, m) {
    font(c, 800, 56); c.fillText(m.laps.title, 60, 90); const l = m.laps.list, lo = Math.min(...l.map(x => x.v)), hi = Math.max(...l.map(x => x.v)), step = l.length > 12 ? 60 : 72;
    l.forEach((x, i) => { const y = 130 + i * step; font(c, 600, 38); c.fillText(x.name, 60, y + 40); const w = 170 + 480 * (hi > lo ? (x.v - lo) / (hi - lo) : 1); c.fillStyle = BLUE; c.beginPath(); c.roundRect(170, y + 10, w, 34, 17); c.fill(); c.fillStyle = '#fff'; c.fillText(x.text, 1020 - c.measureText(x.text).width, y + 40); });
    brand(c, m, 130 + l.length * step + 20, 56);
  },
  start(c, m) {
    font(c, 600, 44); center(c, 'Startzeit', 80); font(c, 800, 130, 'italic'); const w = c.measureText(m.start).width, all = w + 340, x = (W - all) / 2;
    pill(c, x, 110, all, 210); c.drawImage(m.glyph, x + 70, 150, 130, 130); c.fillText(m.start, x + 240, 262); brand(c, m, 360, 56);
  },
  title(c, m) {
    font(c, 600, 40); c.fillText(m.sub, 60, 80); font(c, 800, 82); let y = 90; for (const t of m.wrap(c, m.name, W - 120, 2)) { y += 90; c.fillText(t, 60, y); }
    const cols = Math.min(3, m.values.length) || 1, w = 960 / cols; let size = 76; for (const v of m.values) do font(c, 800, size); while (c.measureText(v.text).width > w - 30 && (size -= 2) > 30);
    m.values.forEach((v, i) => { const a = 60 + i % cols * w, b = y + 60 + Math.floor(i / cols) * 160; font(c, 600, 36); c.fillText(v.name, a, b + 36); font(c, 800, size); c.fillText(v.text, a, b + 36 + size * 1.1); });
    brand(c, m, y + 80 + Math.ceil(m.values.length / cols) * 160, 58, 60);
  },
  trace(c, m) { trace(c, m, 90, 40, 900, 900, BLUE, 20); brand(c, m, 980, 70); },
};
const NAMES = { route: 'Werte und Strecke', list: 'Werte', grid: 'Raster', big: 'Groß', pills: 'Felder', title: 'Mit Titel', laps: 'Zwischenzeiten', start: 'Startzeit', trace: 'Strecke' };
// Nur Vorlagen, für die es Werte gibt.
export const overlays = m => Object.entries(NAMES).filter(([k]) => ({ route: m.route.length, trace: m.route.length, laps: m.laps, start: m.start }[k] ?? true));

// Runden für die Balken: höchstens 16 Zeilen, längere Strecken werden zusammengefasst.
export function lapRows(laps, sport, speed, num) {
  const l = (laps?.list || []).filter(x => x.m > 0 && x.sec > 0); if (!['run', 'ride'].includes(sport) || l.length < 2) return null;
  const size = l[0].m, even = size >= 900 && l.slice(0, -1).every(x => Math.abs(x.m - size) < size * 0.03), per = Math.ceil(l.length / 16), list = [];
  for (let i = 0; i < l.length; i += per) { const g = l.slice(i, i + per), m = g.reduce((s, x) => s + x.m, 0), sec = g.reduce((s, x) => s + x.sec, 0), v = m / sec; list.push({ v, text: speed(sport, v), name: even ? num(Math.round((list.at(-1)?.sum || 0) + m) / 1000, Math.abs(m / 1000 - Math.round(m / 1000)) > 0.05 && i + per >= l.length ? 1 : 0) : String(i + 1), sum: (list.at(-1)?.sum || 0) + m }); }
  const km = Math.round(size * per / 1000); return { list, title: even ? (km === 1 ? 'Zwischenzeiten pro km' : `Zwischenzeiten alle ${km} km`) : 'Runden' };
}

// Malt eine Vorlage und gibt die zugeschnittene Fläche zurück. scale 0,5 reicht für die Vorschau.
export function paint(key, m, scale = 1) {
  const full = document.createElement('canvas'); full.width = W * scale; full.height = TALL * scale;
  const c = full.getContext('2d'); c.scale(scale, scale); c.textBaseline = 'alphabetic'; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 16 * scale;
  DRAW[key](c, m);
  // Inhalt suchen: auf einem Achtel der Größe, das geht schnell.
  const sw = W / 8, sh = Math.ceil(TALL / 8), s = document.createElement('canvas'); s.width = sw; s.height = sh; const sc = s.getContext('2d', { willReadFrequently: true }); sc.drawImage(full, 0, 0, sw, sh);
  const px = sc.getImageData(0, 0, sw, sh).data; let x0 = sw, y0 = sh, x1 = 0, y1 = 0;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (px[(y * sw + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(sw, x1 + 2); y1 = Math.min(sh, y1 + 2);
  const out = document.createElement('canvas'), k = 8 * scale; out.width = (x1 - x0) * k; out.height = (y1 - y0) * k;
  out.getContext('2d').drawImage(full, x0 * k, y0 * k, out.width, out.height, 0, 0, out.width, out.height); full.width = s.width = 0; // Speicher gleich freigeben
  return out;
}
