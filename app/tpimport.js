// Übernahme aus TrainingPeaks (Mehr, Daten). Liest die CSV-Dateien nur auf diesem Gerät, an den Server gehen nur die Werte, die die App zeigt.
// Aufbau der Dateien: workouts.csv mit einer Zeile je Einheit, metrics.csv mit Timestamp, Type, Value. Höchstens zwölf Monate je Export, deshalb mehrere Dateien.
let F, found = null, state = null;
const MAX = 60e6, STEP = 300;

// ---------- Lesen (reine Funktionen, werden getestet) ----------
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const line = text.slice(0, text.search(/[\r\n]|$/)), sep = [',', ';', '\t'].sort((a, b) => line.split(b).length - line.split(a).length)[0], rows = [];
  let row = [], cell = '', quoted = false;
  const endCell = () => { row.push(cell); cell = ''; }, endRow = () => { endCell(); if (row.length > 1 || row[0] !== '') rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  const names = (rows.shift() || []).map(n => n.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  return { names, rows: rows.map(r => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? '').trim()]))) };
}
// 1.5, 1,5, 1,234.5 und 1.234,5
export function number(v) {
  let s = String(v ?? '').trim(); if (!s) return null;
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replaceAll(',', '') : s.replaceAll('.', '').replace(',', '.'); else s = s.replace(',', '.');
  return /^-?\d*\.?\d+(e-?\d+)?$/i.test(s) ? Number(s) : null;
}
// 2024-05-31, 31.05.2024 oder mit Schrägstrichen. Bei 05/06/2024 entscheidet der Rest der Datei, sonst wird nicht geraten.
export function dateReader(values) {
  const slash = values.map(v => /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v)).filter(Boolean), dayFirst = slash.some(m => +m[1] > 12), monthFirst = slash.some(m => +m[2] > 12);
  if (slash.length && dayFirst === monthFirst) throw new Error('Das Datum in der Datei ist nicht eindeutig (Tag oder Monat zuerst).');
  const make = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)), s = Number.isFinite(+t) ? t.toISOString().slice(0, 10) : ''; return s === `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` ? s : null; };
  return v => {
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return make(m[1], +m[2], +m[3]);
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(v); if (m) return make(m[3], +m[2], +m[1]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v); return m ? (dayFirst ? make(m[3], +m[2], +m[1]) : make(m[3], +m[1], +m[2])) : null;
  };
}
const TYPES = { swim: 'lap_swimming', bike: 'cycling', mtnbike: 'mountain_biking', mountainbike: 'mountain_biking', mtb: 'mountain_biking', run: 'running', brick: 'multi_sport', strength: 'strength_training', walk: 'walking', hike: 'walking' };
const METRICS = {
  pulse: ['rhr', 25, 130], restingheartrate: ['rhr', 25, 130], restinghr: ['rhr', 25, 130], hrv: ['hrv', 5, 250],
  sleephours: ['sleep', 1, 16, 3600], timeasleep: ['sleep', 1, 16, 3600],
  weightkilograms: ['kg', 25, 300], weightkg: ['kg', 25, 300], weightpounds: ['kg', 25, 300, .45359237], weightlbs: ['kg', 25, 300, .45359237],
};
const inside = (v, lo, hi) => (v !== null && v >= lo && v <= hi ? v : null);
// Ergebnis: acts und days je Datum, dazu was nicht übernommen wird.
export function readCsv(text, today) {
  const { names, rows } = parseCsv(text), has = n => names.includes(n), out = { acts: {}, days: {}, planned: 0, bad: 0, other: {} };
  if (has('workoutday') && (has('timetotalinhours') || has('distanceinmeters'))) {
    const dateOf = dateReader(rows.map(r => r.workoutday));
    for (const r of rows) {
      const kind = (r.workouttype || '').toLowerCase().replace(/[^a-z]/g, ''); if (kind === 'dayoff') continue;
      const hours = number(r.timetotalinhours), dist = Math.round(inside(number(r.distanceinmeters), 0, 1e6) || 0), dur = Math.round((inside(hours, 0, 48) || 0) * 3600), date = dateOf(r.workoutday);
      if (!hours && !dist) { out.planned++; continue; } // nur geplant
      if (!date || date > today || date < '2000-01-01' || (!dur && !dist)) { out.bad++; continue; }
      const zones = [0, 0, 0, 0, 0]; for (let i = 1; i <= 10; i++) zones[Math.min(i, 5) - 1] += Math.round((inside(number(r[`hrzone${i}minutes`]), 0, 2880) || 0) * 60);
      const sum = zones.reduce((a, b) => a + b, 0), watts = Math.round(inside(number(r.poweraverage), 20, 1000) || 0); // Watt nur beim Rad, für den Formverlauf
      (out.acts[date] ||= []).push({ type: TYPES[kind] || 'other', name: (r.title || '').slice(0, 80), dur, dist, avgHr: Math.round(inside(number(r.heartrateaverage), 30, 230) || 0) || null, ...(/cycling|biking/.test(TYPES[kind]) && watts ? { watts } : {}), ...(sum >= dur / 2 && sum <= dur * 1.2 ? { zones } : {}) });
    }
    return out;
  }
  if (has('timestamp') && has('type') && has('value')) {
    const dateOf = dateReader(rows.map(r => r.timestamp));
    // Mehrere Werte am Tag: Der späteste zählt.
    for (const r of [...rows].sort((a, b) => (/^\d{4}-/.test(a.timestamp) ? a.timestamp.localeCompare(b.timestamp) : 0))) {
      const m = METRICS[r.type.toLowerCase().replace(/[^a-z]/g, '')]; if (!m) { if (r.type) out.other[r.type] = (out.other[r.type] || 0) + 1; continue; }
      const [key, lo, hi, by = 1] = m, date = dateOf(r.timestamp), raw = number(r.value), v = inside(raw === null ? null : key === 'kg' ? raw * by : raw, lo, hi);
      if (!date || date > today || date < '2000-01-01' || v === null) { out.bad++; continue; }
      (out.days[date] ||= {})[key] = key === 'kg' ? Math.round(v * 10) / 10 : Math.round(v * by);
    }
    return out;
  }
  return null;
}
// Mehrere Dateien zusammen. Überschneiden sie sich, zählt je Tag die Datei mit mehr Einheiten, nichts doppelt.
export function merge(parts) {
  const out = { acts: {}, days: {}, planned: 0, bad: 0, other: {} };
  for (const p of parts) {
    for (const [d, l] of Object.entries(p.acts)) if (l.length >= (out.acts[d]?.length || 0)) out.acts[d] = l;
    for (const [d, v] of Object.entries(p.days)) out.days[d] = { ...out.days[d], ...v };
    for (const [k, n] of Object.entries(p.other)) out.other[k] = (out.other[k] || 0) + n;
    out.planned += p.planned; out.bad += p.bad;
  }
  return out;
}
// TrainingPeaks packt den Export in ein ZIP. Gibt alle CSV-Texte darin zurück.
export async function texts(file) {
  if (file.size > MAX) throw new Error('Die Datei ist zu groß. Exportiere nur „Workout Summary“ und „Metrics“, keine Aufzeichnungen.');
  const buffer = await file.arrayBuffer(), b = new Uint8Array(buffer);
  if (!(b[0] === 0x50 && b[1] === 0x4b)) return [new TextDecoder().decode(b)];
  const v = new DataView(buffer), u16 = i => v.getUint16(i, true), u32 = i => v.getUint32(i, true), out = []; let end = b.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Das ZIP ist beschädigt.');
  for (let n = u16(end + 10), at = u32(end + 16); n > 0 && u32(at) === 0x02014b50; n--) {
    const method = u16(at + 10), size = u32(at + 20), full = u32(at + 24), len = u16(at + 28), local = u32(at + 42), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + len));
    if (/\.csv$/i.test(name) && !/__MACOSX/.test(name)) {
      if (full > MAX) throw new Error('Die Datei im ZIP ist zu groß.');
      const from = local + 30 + u16(local + 26) + u16(local + 28), data = b.subarray(from, from + size);
      if (method !== 0 && (method !== 8 || typeof DecompressionStream === 'undefined')) throw new Error('Dieses Gerät kann das ZIP nicht öffnen. Entpacke es zuerst, am iPhone durch Antippen in „Dateien“.');
      out.push(method === 0 ? new TextDecoder().decode(data) : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
    }
    at += 46 + len + u16(at + 30) + u16(at + 32);
  }
  if (!out.length) throw new Error('Im ZIP ist keine CSV-Datei. Wähle bei TrainingPeaks „Workout Summary“ oder „Metrics“.');
  return out;
}

// ---------- Fenster ----------
const NAMES = { lap_swimming: 'Schwimmen', cycling: 'Rad', mountain_biking: 'Rad', running: 'Laufen', multi_sport: 'Multisport', strength_training: 'Kraft', walking: 'Gehen und Wandern', other: 'Sonstiges' };
const VALUES = [['rhr', 'Ruhepuls'], ['hrv', 'HRV'], ['sleep', 'Schlaf'], ['kg', 'Gewicht']];
const day = d => F.dayText(d, { day: 'numeric', month: 'short', year: 'numeric' }), line = (a, b) => `<div class="row"><span>${a}</span><span class="soft">${b}</span></div>`;
function preview() {
  const acts = Object.entries(found.acts).sort(([a], [b]) => a.localeCompare(b)), flat = acts.flatMap(([d, l]) => l.map(a => ({ ...a, date: d }))), days = Object.entries(found.days), dates = [...acts, ...days].map(([d]) => d).sort(), count = {};
  for (const a of flat) count[NAMES[a.type]] = (count[NAMES[a.type]] || 0) + 1;
  const others = Object.keys(found.other), left = [found.planned ? `${F.num(found.planned)} nur geplante Einheiten` : '', found.bad ? `${F.num(found.bad)} Zeilen mit unlesbaren oder unmöglichen Werten` : '', others.length ? `Werte, die die App nicht zeigt: ${F.esc(others.slice(0, 12).join(', '))}${others.length > 12 ? ' …' : ''}` : ''].filter(Boolean);
  if (!dates.length) return '<p class="error">In den Dateien sind keine Werte, die die App übernehmen kann.</p>';
  return `<section class="box stack"><h3>Das ist in den Dateien</h3><p class="soft small">${day(dates[0])} bis ${day(dates.at(-1))}</p>${Object.entries(count).map(([k, n]) => line(k, `${F.num(n)} ${n === 1 ? 'Einheit' : 'Einheiten'}`)).join('')}${count.Rad ? line('Davon Rad mit Watt und Puls', F.num(flat.filter(a => a.watts && a.avgHr).length)) : ''}${VALUES.map(([k, t]) => { const n = days.filter(([, v]) => v[k]).length; return n ? line(t, `${F.num(n)} ${n === 1 ? 'Tag' : 'Tage'}`) : ''; }).join('')}</section>
    ${flat.length ? `<section class="box stack"><h3>Zur Kontrolle: die letzten Einheiten</h3>${flat.slice(-3).reverse().map(a => `<p><b>${F.esc(a.name || NAMES[a.type])}</b><br><span class="soft small">${[day(a.date), NAMES[a.type], a.dur ? `${F.dur(a.dur)} h` : '', a.dist ? `${F.num(a.dist / 1000, 1)} km` : '', a.watts ? `${F.num(a.watts)} W` : ''].filter(Boolean).join(' · ')}</span></p>`).join('')}</section>` : ''}
    ${left.length ? `<p class="soft small">Nicht übernommen: ${left.join('; ')}.</p>` : ''}<p class="soft small">Beschreibungen und Kommentare bleiben auf diesem Gerät.</p>
    <button class="btn main" data-tp="save">Übernehmen</button>`;
}
function draw() {
  const el = F.$('#tpimport'); if (!el) return;
  const have = state && (state.acts || state.days) ? `<section class="box stack"><h3>Schon übernommen</h3><p>${[state.acts ? `${F.num(state.acts)} ${state.acts === 1 ? 'Einheit' : 'Einheiten'}` : '', state.days ? `Körperwerte an ${F.num(state.days)} ${state.days === 1 ? 'Tag' : 'Tagen'}` : ''].filter(Boolean).join(' und ')}, ${day(state.from)} bis ${day(state.to)}.</p><button class="btn t-red" data-tp="ask">TrainingPeaks-Daten löschen</button></section>` : '';
  el.innerHTML = `${found ? '' : `<div class="text"><p>So bekommst du die Dateien, am besten am Computer oder im Browser:</p><ol><li>Öffne bei TrainingPeaks die Einstellungen und dort <b>Export Data</b>.</li><li>Exportiere <b>Workout Summary</b> (Trainings) und <b>Metrics</b> (Körperwerte). Es gehen höchstens zwölf Monate auf einmal, also je Jahr ein Export.</li><li>Wähle hier alle Dateien zusammen aus, als ZIP oder CSV.</li></ol></div>`}
    <label class="field">${found ? 'Andere Dateien wählen' : 'Dateien auswählen'}<input class="plainfield" type="file" multiple accept=".csv,.zip,text/csv,application/zip"></label>${found ? preview() : ''}${F.ERR}<p class="soft small" role="status" data-tpsay></p>${have}
    <p class="soft small">Das sind Gesundheitsdaten. Sie werden dauerhaft auf deinem Server gespeichert, gehen nicht an die KI und erscheinen nur in der Analyse („Fortschritt“ und „Formverlauf“) und in früheren Kalenderwochen. Gibt es für einen Tag schon Werte von Garmin, gelten die von Garmin.</p>`;
}
async function choose(files) {
  const err = t => { F.$('#tpimport .error').textContent = t; };
  F.$('#tpimport [data-tpsay]').textContent = 'Dateien werden gelesen …';
  const parts = [], bad = [];
  for (const f of files) {
    try { for (const t of await texts(f)) { const r = readCsv(t, F.today()); if (r) parts.push(r); else bad.push(`${f.name}: Das ist kein Export „Workout Summary“ oder „Metrics“.`); } }
    catch (e) { bad.push(`${f.name}: ${e.message}`); }
  }
  if (!F.$('#tpimport')) return;
  found = parts.length ? merge(parts) : null; draw(); if (bad.length) err(bad.join(' '));
}
async function save(b) {
  const all = [...Object.entries(found.days).map(([date, v]) => ['days', { date, ...v }]), ...Object.entries(found.acts).map(([date, list]) => ['acts', { date, list }])], say = F.$('[data-tpsay]');
  let r = null;
  const ok = await F.submit(b, F.$('#tpimport .error'), async () => {
    for (let i = 0; i < all.length; i += STEP) {
      say.textContent = `${Math.round(100 * i / all.length)} % übertragen`;
      const body = { days: [], acts: [] }; for (const [k, v] of all.slice(i, i + STEP)) body[k].push(v);
      try { r = await F.api('POST', '/v1/import', body); } catch (e) { throw new Error(`${e.message}${i ? ' Ein Teil ist schon da. Tippe noch einmal, doppelt wird nichts.' : ''}`); }
    }
  });
  if (!ok) { say.textContent = ''; return; }
  state = r; found = null; F.changed(); draw(); F.toast('Übernommen');
}
export async function open() {
  found = null; state = null; F.openSheet('Aus TrainingPeaks übernehmen', '<div id="tpimport" class="stack"></div>'); draw();
  try { const r = await F.api('GET', '/v1/import'); if (!state) { state = r; if (!found) draw(); } } catch (e) { const x = F.$('#tpimport .error'); if (x) x.textContent = e.message; }
}
export function init(tools) {
  F = tools;
  document.addEventListener('change', e => { if (e.target.closest('#tpimport') && e.target.files?.length) choose([...e.target.files]); });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-tp]'); if (!b || b.disabled) return;
    if (b.dataset.tp === 'save') save(b);
    if (b.dataset.tp === 'ask') F.openSheet('TrainingPeaks-Daten löschen?', `<p>Gelöscht werden alle Einheiten und Körperwerte, die du aus TrainingPeaks übernommen hast. Garmin-Daten und deine Daten bei TrainingPeaks bleiben.</p>${F.ERR}<button class="btn danger" data-tp="remove">Löschen</button><button class="btn" data-tp="back">Abbrechen</button>`);
    if (b.dataset.tp === 'back') open();
    if (b.dataset.tp === 'remove' && await F.submit(b, F.$('#sheet .error'), () => F.api('POST', '/v1/import', { remove: true }))) { F.changed(); F.toast('Gelöscht'); open(); }
  });
}
