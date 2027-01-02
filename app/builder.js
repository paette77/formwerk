// Eigene Einheiten zusammenstellen und die Trainingsbibliothek (seit 1.18). Geprüft und gespeichert wird im Server.
import { byId, CATEGORIES, EQUIPMENT, EXERCISES } from './kraft/data.js';
import { estimateMinutes } from './kraft/plan.js';
import { useCustom } from './kraft/logic.js';

let F; // Hilfen aus app.js
let items = null, problem = '', filter = ''; // Bibliothek, nur im Arbeitsspeicher
let B = null; // was gerade zusammengestellt wird
const MAX_STEPS = 30, MAX_EX = 14, STEP_SPORTS = ['swim', 'ride', 'run'];
const esc = v => F.esc(v);

// ---------- Eingaben lesen ----------
// „4“ sind vier Minuten, „1:30“ eine Minute dreißig, „1:10:00“ eine Stunde zehn. Leer ist 0, Unlesbares NaN.
export function readTime(v) {
  const t = String(v ?? '').trim(); if (!t) return 0;
  if (/^\d+(:[0-5]\d){1,2}$/.test(t)) return t.split(':').reduce((n, x) => n * 60 + +x, 0);
  return Math.round(F.decimal(t) * 60);
}
const showTime = sec => (!sec ? '' : sec % 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : String(sec / 60));
const plain = v => String(v).replace('.', ',');
const readInt = v => { const t = String(v ?? '').trim(); return t ? (/^\d+$/.test(t) ? +t : NaN) : null; };
const allowed = sport => (sport === 'swim' ? ['min', 'm'] : ['min', 'm', 'km']);
const UNITS = { min: 'Minuten', m: 'Meter', km: 'Kilometer' };
const LIMIT = { min: 43200, m: 300000, km: 300000 };

// Eigene Bereiche (Mehr, Trainingsbereiche): Gruppen dieser Sportart mit eigenen Bereichen. Im Feld „Intensität“ steht dann „ftp:6“ statt der Stufe.
const SCALES = { ride: ['ftp', 'lthrRide'], run: ['runPace', 'lthrRun'], swim: ['css'] };
const groups = sport => (SCALES[sport] || []).map(k => (F.S.data.zones || []).find(z => z.key === k)).filter(Boolean);
const areaAt = v => { const [key, n] = v.split(':'), g = n && (F.S.data.zones || []).find(z => z.key === key), row = g?.own?.rows[n - 1]; return row ? { g, row, n: +n } : null; };
// Gespeicherter Bereich, solange er noch zur Stufe passt. Für neue Blöcke der erste Bereich mit dieser Stufe, sonst die Stufe.
const areaValue = s => (s.area && areaAt(s.area)?.row.level === s.zone ? s.area : String(s.zone));
const areaFor = (sport, level) => { const g = groups(sport)[0], i = g?.own ? g.own.rows.findIndex(r => !r.extra && r.level >= level) : -1; return i < 0 ? String(level) : `${g.key}:${i + 1}`; };
// Fertige Blöcke zum Antippen (seit 1.40, vom Nutzer nach dem Vorbild von TrainingPeaks gewünscht). Je Schritt: Abschnitt, Stufe, Minuten, Meter beim Schwimmen, Wiederholungen, Pause in Minuten.
const BLOCKS = {
  warm: ['Aufwärmen', [['warmup', 1, 10, 200]]], steady: ['Dauerblock', [['main', 2, 20, 400]]], calm: ['Erholung', [['main', 1, 5, 100]]], cool: ['Ausklang', [['cooldown', 1, 10, 200]]],
  long: ['Intervalle', [['main', 4, 8, 200, 4, 4]]], short: ['Kurze Intervalle', [['main', 5, 1, 50, 8, 1]]], up: ['Stufen hoch', [1, 2, 3, 4].map(z => ['main', z, 3, 100])], down: ['Stufen runter', [4, 3, 2, 1].map(z => ['main', z, 3, 100])],
};
const ORDER = ['warmup', 'main', 'cooldown'];
const fresh = (sport, [part, level, min, m, repeat = 1, rest = 0]) => ({ part, sport, repeat: String(repeat), value: String(sport === 'swim' ? m : min), unit: sport === 'swim' ? 'm' : 'min', zone: areaFor(sport, level), lo: '', hi: '', rest: rest ? (sport === 'swim' ? '0:20' : String(rest)) : '', rlo: '', rhi: '', text: '', open: false });
function fromStep(s) {
  const far = s.meters >= 1000 && s.sport !== 'swim';
  return {
    part: s.part, sport: s.sport, repeat: String(s.repeat), unit: s.meters ? (far ? 'km' : 'm') : 'min', value: s.meters ? plain(far ? s.meters / 1000 : s.meters) : showTime(s.seconds),
    zone: s.pct ? 'pct' : areaValue(s), lo: s.pct ? String(s.pct[0]) : '', hi: s.pct && s.pct[1] !== s.pct[0] ? String(s.pct[1]) : '', rest: showTime(s.rest), rlo: s.restPct ? String(s.restPct[0]) : '', rhi: s.restPct && s.restPct[1] !== s.restPct[0] ? String(s.restPct[1]) : '', text: s.text || '',
    also: s.meters && s.seconds ? s.seconds : 0, open: false, // Strecke mit Zeitvorgabe bleibt, bis die Länge geändert wird
  };
}
const RANGE = { ride: [20, 250], run: [50, 150], swim: [50, 150] };
const inRange = (sport, ...v) => v.every(p => p >= RANGE[sport][0] && p <= RANGE[sport][1]);
// Ein Block für den Server oder { error }.
function toStep(x) {
  const repeat = readInt(x.repeat) ?? 1, raw = x.unit === 'min' ? readTime(x.value) : x.value.trim() ? F.decimal(x.value) * (x.unit === 'km' ? 1000 : 1) : 0, rest = repeat > 1 ? readTime(x.rest) : 0;
  if (!(repeat >= 1 && repeat <= 100)) return { error: 'Wiederholungen bitte als Zahl von 1 bis 100.' };
  if (!(raw >= 0 && raw <= LIMIT[x.unit])) return { error: x.unit === 'min' ? 'Die Dauer bitte so angeben: 4 oder 1:30.' : 'Die Strecke bitte als Zahl angeben.' };
  if (!raw && !x.text.trim()) return { error: 'Hier fehlt noch die Länge.' };
  if (!(rest >= 0 && rest <= 3600)) return { error: 'Die Pause bitte so angeben: 2 oder 0:30, höchstens eine Stunde.' };
  const area = areaAt(x.zone), step = { part: x.part, sport: x.sport, repeat, seconds: x.unit === 'min' ? raw : x.also || 0, meters: x.unit === 'min' ? 0 : Math.round(raw), zone: x.zone === 'pct' ? 0 : area ? area.row.level : +x.zone, rest, text: x.text.trim(), ...(area ? { area: x.zone } : {}) };
  if (x.zone === 'pct') {
    const lo = readInt(x.lo), hi = readInt(x.hi) ?? lo;
    if (!inRange(x.sport, lo, hi)) return { error: `Den eigenen Wert bitte in ganzen Prozent angeben, von ${RANGE[x.sport].join(' bis ')}.` };
    step.pct = [Math.min(lo, hi), Math.max(lo, hi)];
  }
  if (rest && x.sport !== 'swim' && `${x.rlo}${x.rhi}`.trim()) {
    const lo = readInt(x.rlo) ?? readInt(x.rhi), hi = readInt(x.rhi) ?? lo;
    if (!inRange(x.sport, lo, hi)) return { error: `Die Pause bitte in ganzen Prozent angeben, von ${RANGE[x.sport].join(' bis ')}.` };
    step.restPct = [Math.min(lo, hi), Math.max(lo, hi)];
  }
  return { step };
}
const fromExercise = e => ({ id: e.id, part: e.part, sets: String(e.sets), amount: String(e.time || e.count || ''), rest: String(e.rest ?? '') });
function toExercise(x) {
  const ex = byId[x.id]; if (!ex) return { error: 'Bitte eine Übung wählen.' };
  const timed = ex.type === 'time', sets = readInt(x.sets), amount = readInt(x.amount), rest = readInt(x.rest) ?? 30;
  if (!(sets >= 1 && sets <= 5)) return { error: 'Sätze bitte von 1 bis 5.' };
  if (timed ? !(amount >= 5 && amount <= 180) : !(amount >= 1 && amount <= 30)) return { error: timed ? 'Sekunden bitte von 5 bis 180.' : 'Wiederholungen bitte von 1 bis 30.' };
  if (!(rest >= 5 && rest <= 240)) return { error: 'Die Pause bitte von 5 bis 240 Sekunden.' };
  return { exercise: { id: x.id, part: x.part, sets, rest, ...(timed ? { time: amount } : { count: amount }) } };
}

// ---------- Zusammenfassung ----------
function stepLine(x) {
  const { step, error } = toStep(x); if (error) return x.value ? 'Bitte prüfen' : 'Neuer Block';
  const size = step.meters ? F.km(step.sport === 'swim' || step.meters < 1000 ? 'swim' : step.sport, step.meters) : step.seconds ? F.amount(step.seconds) : step.text;
  return `${B.sport === 'multi' ? `${F.SPORTS[x.sport]}: ` : ''}${step.repeat > 1 ? `${step.repeat} × ` : ''}${size}${step.pct ? ` · ${F.percent(step)}` : step.zone ? ` · ${step.area ? areaAt(step.area).row.name : `Zone ${step.zone}`}` : ''}${step.rest ? ` · ${F.amount(step.rest)} Pause` : ''}`;
}
const exLine = x => { const ex = byId[x.id], { exercise: e } = toExercise(x); return ex ? `${ex.name}${e ? ` · ${e.sets} × ${e.time ? `${e.time} s` : e.count}${ex.perSide ? ' je Seite' : ''}` : ''}` : 'Neue Übung'; };
// Summen nur zur Anzeige beim Bauen. Verbindlich rechnet der Server.
function totals() {
  if (B.sport === 'strength') {
    const list = B.ex.map(x => toExercise(x).exercise).filter(Boolean);
    return { dur: list.length ? estimateMinutes({ items: list.map((e, i) => ({ slot: `b${i}`, exId: e.id, part: byId[e.id].cat === 'mobility' ? 'warm' : 'main', sets: e.sets, reps: e.count, time: e.time, rest: e.rest })) }) * 60 : null, dist: null, about: true };
  }
  const list = B.sport === 'other' ? [] : B.steps.map(x => toStep(x).step), sum = f => list.reduce((n, s) => n + f(s), 0);
  if (!list.length || list.some(s => !s)) return { dur: null, dist: null };
  return { dur: list.every(s => s.seconds) ? sum(s => s.repeat * s.seconds + (s.repeat - 1) * s.rest) : null, dist: list.every(s => s.meters) ? sum(s => s.repeat * s.meters) : null };
}
// ---------- Grafik der Einheit ----------
// Übliche Bereiche je Stufe in Prozent, nur zum Zeichnen, wo eigene Werte fehlen oder offen sind (Annahme).
const USUAL = { ride: [[45, 55], [56, 75], [76, 90], [91, 105], [106, 120]], run: [[68, 77], [78, 87], [88, 94], [95, 100], [101, 110]], swim: [[80, 89], [90, 94], [95, 97], [98, 102], [103, 110]] };
const MID = { ride: [0.5, 0.66, 0.83, 0.98, 1.13], run: [0.74, 0.82, 0.91, 0.98, 1.05], swim: [0.85, 0.92, 0.96, 1, 1.05] }; // wie im Server (detail.js)
const SPEED = { swim: 0.8, ride: 8, run: 3 }, KEY = { ride: 'ftp', run: 'runPace', swim: 'css' };
const baseOf = sport => F.S.data.profile?.perf?.[KEY[sport]] || null;
// Prozent [von, bis] der gewählten Zone, offene Enden als null. null, wenn sie sich nicht in Prozent angeben lässt (Puls, fehlende Schwelle).
function zonePct(x) {
  if (x.zone === 'pct') return [readInt(x.lo), readInt(x.hi) ?? readInt(x.lo)];
  const base = baseOf(x.sport), area = areaAt(x.zone), g = area?.g || (F.S.data.zones || []).find(z => z.key === KEY[x.sport]), row = area?.row || g?.rows[+x.zone - 1];
  if (!base || !row || g.key !== KEY[x.sport]) return null;
  return [row.from, row.to].map(v => (v ? Math.round(x.sport === 'ride' ? v / base * 100 : base / v * 100) : null));
}
const levelOf = step => { if (!step.pct) return step.zone; const mid = (step.pct[0] + step.pct[1]) / 2; return Math.max(1, 1 + USUAL[step.sport].slice(1).filter(([lo]) => mid >= lo).length); };
// Höhe eines Balkens [von, bis]. Ohne Angabe ein flacher grauer Balken.
function height(x, step) {
  if (!step.pct && !step.zone) return [40, 40];
  const usual = USUAL[x.sport][levelOf(step) - 1], [lo, hi] = step.pct || zonePct(x) || usual;
  return lo === null || lo === undefined ? [Math.max(0, Math.min(usual[0], hi - 10)), hi] : [lo, hi ?? Math.max(usual[1], lo + 10)];
}
function seconds(step, f) { const base = baseOf(step.sport); return step.seconds || step.meters / (step.sport !== 'ride' && base ? (step.sport === 'swim' ? 100 : 1000) / base * f : SPEED[step.sport]); }
const clock = sec => `${Math.floor(sec / 3600)}:${String(Math.round(sec % 3600 / 60)).padStart(2, '0')}`;
function chart() {
  const l = B.steps.map((x, i) => { const { step } = toStep(x); if (!step || !(step.seconds || step.meters)) return null; const h = height(x, step); return { i, x, step, h, sec: seconds(step, (h[0] + h[1]) / 200), z: levelOf(step) }; }).filter(Boolean);
  if (!l.length) return '<p class="soft small bempty">Tippe oben auf einen Block. Hier siehst du dann deine Einheit.</p>';
  const one = B.sport !== 'multi', floor = one && B.sport !== 'ride' ? 50 : 0, top = Math.max(120, ...l.map(s => s.h[1] + 5)), at = p => Math.max(2, (p - floor) / (top - floor) * 100), pauses = s => (s.step.repeat - 1) * s.step.rest, all = l.reduce((n, s) => n + s.step.repeat * s.sec + pauses(s), 0);
  const bar = (sec, [lo, hi], z) => `<i class="z${z}" style="flex:${sec.toFixed(1)} 1 0;height:${at(hi).toFixed(1)}%"><b style="height:${(at(lo) / at(hi) * 100).toFixed(1)}%"></b></i>`;
  const groups = l.map(s => {
    const n = s.step.repeat, dense = n > 30, time = n * s.sec + pauses(s), rest = s.step.restPct || [USUAL[s.x.sport][0][0], USUAL[s.x.sport][0][0]], still = s.x.sport === 'swim';
    const bars = dense ? bar(1, s.h, s.z) : Array.from({ length: n }, (_, k) => bar(s.sec, s.h, s.z) + (k < n - 1 && s.step.rest ? bar(s.step.rest, still ? [floor, floor] : rest, s.step.restPct ? levelOf({ sport: s.x.sport, pct: s.step.restPct }) : 0) : '')).join('');
    return `<span class="bgroup ${s.x.open ? 'on' : ''}" data-b="pick" data-i="${s.i}" style="flex:${time.toFixed(1)} 1 0">${time / all > 0.12 ? `<small style="bottom:calc(${at(s.h[1]).toFixed(1)}% + 3px)">${esc(stepLine(s.x))}</small>` : ''}${bars}</span>`;
  }).join('');
  const lines = [0, 50, 100, 150, 200].filter(p => p >= floor && p < top), gap = [300, 600, 900, 1800, 3600, 7200].find(g => all / g <= 5) || 14400, ticks = Array.from({ length: Math.floor(all / gap) + 1 }, (_, k) => k * gap).filter(t => t < all * 0.95);
  return `<div class="bchart" aria-hidden="true"><div class="bplot">${one ? lines.map(p => `<span class="bline" style="bottom:${((p - floor) / (top - floor) * 100).toFixed(1)}%"><small>${p}%</small></span>`).join('') : ''}<div class="bbars">${groups}</div></div><div class="baxis">${ticks.map(t => `<small style="left:${(t / all * 100).toFixed(1)}%">${clock(t)}</small>`).join('')}</div></div>`;
}
// Geschätzte Belastung wie im Server (planned in detail.js), nur zur Vorschau. null, wenn etwas fehlt.
function load() {
  if (!MID[B.sport] || !B.steps.length) return null;
  const mid = MID[B.sport], base = baseOf(B.sport), steps = B.steps.map(x => toStep(x).step); if (steps.some(s => !s || (!s.seconds && !(s.meters && base && B.sport !== 'ride')))) return null;
  let sum = 0;
  for (const s of steps) { const f = s.pct ? (s.pct[0] + s.pct[1]) / 200 : mid[Math.max(1, s.zone) - 1], r = B.sport === 'swim' ? 0 : s.restPct ? (s.restPct[0] + s.restPct[1]) / 200 : mid[0]; sum += s.repeat * seconds(s, f) * f * f + (s.repeat - 1) * s.rest * r * r; }
  return Math.round(sum / 36);
}
// Eigene Werte zur gewählten Intensität: aus den Zonen des Servers, bei Prozent aus FTP, Schwellenpace oder CSS.
const watts = x => {
  if (x.zone === '0') return '';
  const area = areaAt(x.zone); if (area) return `Bei dir ${/^lthr/.test(area.g.key) ? 'Puls ' : ''}${F.span(area.g.key, area.row)}${F.UNIT[area.g.key] || ''}`;
  if (x.zone !== 'pct') {
    const z = F.S.data.zones || [], g = SCALES[x.sport]?.map(k => z.find(y => y.key === k)).find(Boolean);
    return g?.own ? 'Eine Stufe der App. Wähle einen deiner Bereiche, wenn du es genauer willst.' : g ? `Bei dir ${/^lthr/.test(g.key) ? 'Puls ' : ''}${F.span(g.key, g.rows[+x.zone - 1])}${F.UNIT[g.key] || ''}` : '';
  }
  const ride = x.sport === 'ride', key = { ride: 'ftp', run: 'runPace', swim: 'css' }[x.sport], base = F.S.data.profile?.perf?.[key], lo = readInt(x.lo), hi = readInt(x.hi) ?? lo;
  if (!base) return `${ride ? 'Watt' : 'Das Tempo'} dazu ${ride ? 'erscheinen, sobald deine FTP' : `erscheint, sobald deine ${x.sport === 'run' ? 'Schwellenpace' : 'CSS'}`} im Profil steht.`;
  const why = ride ? '' : ` 100 % ist ${x.sport === 'run' ? 'deine Schwellenpace' : 'deine CSS'}, mehr ist schneller.`; if (!inRange(x.sport, lo, hi)) return why.trim();
  const [from, to] = [lo, hi].sort((a, b) => a - b).map(p => Math.round(ride ? p * base / 100 : base * 100 / p)); return `Bei dir ${F.span(key, { from, to })}${F.UNIT[key]}${ride ? '' : `.${why}`}`;
};

// ---------- Baukasten zeichnen ----------
// Eintrag [Wert, Text] oder eine Gruppe { title, list } mit Überschrift.
const select = (f, list, value) => { const draw = l => l.map(x => (x.title ? `<optgroup label="${esc(x.title)}">${draw(x.list)}</optgroup>` : `<option value="${esc(x[0])}" ${String(x[0]) === String(value) ? 'selected' : ''}>${esc(x[1])}</option>`)).join(''); return `<select data-f="${f}">${draw(list)}</select>`; };
const input = (f, value, mode = 'text', hint = '') => `<input data-f="${f}" type="text" inputmode="${mode}" autocomplete="off" value="${esc(value)}" ${hint ? `placeholder="${hint}"` : ''}>`;
const label = (text, html, cls = '') => `<label class="field ${cls}">${text}${html}</label>`;
const tools = (i, list) => `<div class="btools"><button type="button" class="btn" data-b="up" data-i="${i}" aria-label="Nach oben" ${neighbour(list, i, -1) < 0 ? 'disabled' : ''}>↑</button><button type="button" class="btn" data-b="down" data-i="${i}" aria-label="Nach unten" ${neighbour(list, i, 1) < 0 ? 'disabled' : ''}>↓</button>${list === B.steps ? `<button type="button" class="btn" data-b="copystep" data-i="${i}">Kopieren</button>` : ''}<button type="button" class="btn t-red" data-b="drop" data-i="${i}">Löschen</button></div>`;
// Nächster Block im selben Abschnitt, -1 wenn es keinen gibt.
function neighbour(list, i, d) { for (let k = i + d; k >= 0 && k < list.length; k += d) if (list === B.ex || list[k].part === list[i].part) return k; return -1; }
// Pace oder Leistung und Herzfrequenz stehen unter eigenen Überschriften (seit 1.51.2, Wunsch des Nutzers).
const BY = { ftp: 'Nach Leistung', lthrRide: 'Nach Herzfrequenz', runPace: 'Nach Pace', lthrRun: 'Nach Herzfrequenz', css: 'Nach Pace' };
// Mit eigenen Bereichen stehen nur sie zur Wahl. Im Baukasten steht nur ihr Name, ohne „Bereich 2“ davor (seit 1.51.1, Wunsch des Nutzers). Eine schon gewählte Stufe (z. B. aus dem KI-Plan) bleibt stehen.
function zoneOptions(sport, now) {
  const all = groups(sport), own = all.filter(g => g.own), what = (g, r) => ` | ${F.span(g.key, r)}${F.UNIT[g.key] || ' bpm'}`, levels = F.ZONES.slice(1).map((n, i) => [String(i + 1), `${own.length ? 'Stufe' : 'Zone'} ${i + 1}, ${n}${all[0] && !all[0].own ? what(all[0], all[0].rows[i]) : ''}`]);
  const plain = levels.filter(([v]) => !all[0]?.own || v === now), areas = own.map(g => ({ title: BY[g.key], list: g.own.rows.map((r, i) => [`${g.key}:${i + 1}`, `${r.name}${what(g, r)}`]) }));
  return [['0', 'Ohne Angabe'], ...(own.length && all[0] && !all[0].own ? [{ title: BY[all[0].key], list: plain }] : plain), ...areas, ['pct', { ride: 'Eigener Wert in % der FTP', run: 'Eigener Wert, % Schwelle', swim: 'Eigener Wert in % der CSS' }[sport]]];
}
const OF = { ride: '% FTP', run: '% Schwelle', swim: '% CSS' };
const restHint = x => { const { step } = toStep(x), base = baseOf(x.sport); return step?.restPct && base ? `Pause bei dir ${F.span(KEY[x.sport], { from: Math.round(x.sport === 'ride' ? step.restPct[0] * base / 100 : base * 100 / step.restPct[0]), to: Math.round(x.sport === 'ride' ? step.restPct[1] * base / 100 : base * 100 / step.restPct[1]) })}${F.UNIT[KEY[x.sport]]}` : ''; };
// Die Prozentfelder zeigen auch die Grenzen der gewählten Zone. Wer dort tippt, legt einen eigenen Wert fest.
function stepBox(x, i) {
  const p = x.zone === 'pct' ? [x.lo, x.hi] : (zonePct(x) || ['', '']).map(v => v ?? ''), series = readInt(x.repeat) > 1;
  return `<details class="bstep s-${x.sport}" data-i="${i}" ${x.open ? 'open' : ''}><summary><b data-sum>${esc(stepLine(x))}</b><span class="soft small nowrap">${F.PART[x.part]}</span></summary><div class="stack">
    <div class="bfields">${label('Abschnitt', select('part', Object.entries(F.PART), x.part))}${B.sport === 'multi' ? label('Sportart', select('sport', STEP_SPORTS.map(s => [s, F.SPORTS[s]]), x.sport)) : ''}${label('Länge', input('value', x.value, x.unit === 'min' ? 'text' : 'decimal', x.unit === 'min' ? '4 oder 1:30' : ''))}${label('Einheit', select('unit', allowed(x.sport).map(u => [u, UNITS[u]]), x.unit))}</div>
    <div class="bfields bzone">${label('Zone', select('zone', zoneOptions(x.sport, x.zone), x.zone))}<div class="field">${OF[x.sport]}<span class="blim">${input('lo', p[0], 'numeric', 'von').replace('<input', '<input aria-label="Von Prozent"')}<span>bis</span>${input('hi', p[1], 'numeric', 'bis').replace('<input', '<input aria-label="Bis Prozent"')}</span></div></div><p class="soft small" data-watt>${watts(x)}</p>
    <div class="bfields">${label('Wieder&shy;holungen', input('repeat', x.repeat, 'numeric'))}<div data-rest ${series ? '' : 'hidden'}>${label('Pause (Min.)', input('rest', x.rest, 'text', '2 oder 0:30'))}</div>${x.sport === 'swim' ? '' : `<div data-rest ${series ? '' : 'hidden'}><div class="field">Pause in ${OF[x.sport]}<span class="blim">${input('rlo', x.rlo, 'numeric', 'von').replace('<input', '<input aria-label="Pause von Prozent"')}<span>bis</span>${input('rhi', x.rhi, 'numeric', 'bis').replace('<input', '<input aria-label="Pause bis Prozent"')}</span></div></div>`}</div><p class="soft small" data-restwatt>${restHint(x)}</p>
    ${label('Hinweis (freiwillig)', input('text', x.text, 'text', 'z. B. hohe Trittfrequenz'))}
    ${tools(i, B.steps)}</div></details>`;
}
function exBox(x, i) {
  const ex = byId[x.id];
  return `<details class="bstep s-strength" data-i="${i}" ${x.open ? 'open' : ''}><summary><b data-sum>${esc(exLine(x))}</b></summary><div class="stack">
    <label class="field">Übung<select data-f="id"><option value="">Bitte wählen</option>${Object.entries(CATEGORIES).map(([k, l]) => `<optgroup label="${l}">${EXERCISES.filter(e => e.cat === k).sort((a, b) => a.name.localeCompare(b.name, 'de')).map(e => `<option value="${esc(e.id)}" ${e.id === x.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
    ${ex ? `<p class="soft small">Ausrüstung: ${esc(EQUIPMENT[ex.eq] || '')}</p>` : ''}
    <div class="pair">${label('Sätze', input('sets', x.sets, 'numeric'))}${label(ex?.type === 'time' ? `Sekunden${ex.perSide ? ' je Seite' : ''}` : `Wieder&shy;holungen${ex?.perSide ? ' je Seite' : ''}`, input('amount', x.amount, 'numeric'))}</div>
    ${label('Pause in Sekunden', input('rest', x.rest, 'numeric'))}${tools(i, B.ex)}</div></details>`;
}
// Kleines Bild eines fertigen Blocks
function symbol(steps) {
  const l = steps.flatMap(([, z, min, , n = 1, rest = 0]) => Array.from({ length: Math.min(n, 4) }, (_, k) => [[min, z], ...(rest && k < Math.min(n, 4) - 1 ? [[rest, 0]] : [])]).flat()), all = l.reduce((n, [t]) => n + t, 0); let x = 0;
  return `<svg viewBox="0 0 60 24" preserveAspectRatio="none" aria-hidden="true">${l.map(([t, z]) => { const w = t / all * 60, h = 5 + z * 3.8, r = `<rect class="z${z}" x="${x.toFixed(1)}" y="${(24 - h).toFixed(1)}" width="${(w - 1).toFixed(1)}" height="${h.toFixed(1)}"/>`; x += w; return r; }).join('')}</svg>`;
}
function draw() {
  const el = F.$('#bsteps'); if (!el) return;
  const add = (part, text) => `<button type="button" class="btn line" data-b="add" data-part="${part}">${text}</button>`;
  const endur = !['other', 'strength'].includes(B.sport); F.$('#build').classList.toggle('endur', endur); F.$('#bwork').hidden = !endur;
  F.$('#bpal').innerHTML = Object.entries(BLOCKS).map(([k, [text, steps]]) => `<button type="button" class="bblock" data-b="add" data-k="${k}" ${B.steps.length + steps.length > MAX_STEPS ? 'disabled' : ''}>${symbol(steps)}<span>${text}</span></button>`).join('');
  el.innerHTML = B.sport === 'other' ? '' : B.sport === 'strength'
    ? `<section class="stack"><h3>Übungen</h3>${B.ex.map(exBox).join('')}${B.ex.length < MAX_EX ? add('ex', 'Übung hinzufügen') : ''}<p class="soft small">${B.ex.length ? 'Mobilisieren kommt beim Speichern an den Anfang, Dehnen ans Ende.' : 'Ohne eigene Übungen wählt die App sie wie bisher nach den Regeln aus.'}</p></section>`
    : B.steps.length ? `<div class="row"><h3>Schritte</h3><button type="button" class="link t-red" data-b="clear">Alle löschen</button></div>${B.steps.map(stepBox).join('')}` : '';
  sums();
}
// Dauer und Distanz: aus dem Ablauf, wenn er vollständig ist. Sonst fragt die App danach.
function sums() {
  const t = totals(), el = F.$('#bsum'); if (!el) return;
  const ask = (box, on) => { F.$(box).hidden = !on; };
  ask('#bdur', t.dur === null || t.about); ask('#bdist', t.dist === null && t.dur === null && B.sport !== 'strength');
  F.$('#bdur input').placeholder = t.about && t.dur ? `etwa ${Math.round(t.dur / 60)}` : '';
  const parts = [t.dur ? `${t.about ? 'etwa ' : ''}${F.dur(t.dur)} h` : '', t.dist ? F.km(B.sport, t.dist) : ''].filter(Boolean);
  const points = load(); if (points && parts.length) parts.push(`Belastung ca. ${points}`);
  el.textContent = parts.length ? `Zusammen ${parts.join(' · ')}` : ''; F.$('#bchart').innerHTML = F.$('#bwork').hidden ? '' : chart();
}
function sheet() {
  useCustom(F.S.data.strength?.custom || []);
  const span = F.allDays(), kinds = Object.entries(F.SPORTS).map(([k, l]) => [k, k === 'multi' ? 'Koppeltraining' : l]);
  F.openSheet(B.mode === 'lib' ? (B.id ? 'Einheit ändern' : 'Neue Einheit') : !B.id ? 'Einheit planen' : B.sport === 'strength' ? 'Übungen zusammenstellen' : 'Ablauf zusammenstellen', `<form id="build" class="stack"><div class="bhead stack">
    <fieldset><legend>Sportart</legend><div class="chips">${kinds.map(([k, l]) => `<label class="chip"><input type="radio" name="bsport" value="${k}" ${k === B.sport ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    ${B.mode === 'plan' ? `<div class="pair"><label class="field">Tag<input name="date" type="date" value="${esc(B.date)}" min="${span[0]?.date}" max="${F.lastDay()}" required></label><label class="field">Uhrzeit (freiwillig)<input name="time" type="time" value="${esc(B.time || '')}"></label></div>` : ''}
    <label class="field">Titel${B.mode === 'plan' ? ' (freiwillig)' : ''}<input name="name" type="text" maxlength="80" autocomplete="off" placeholder="z. B. Schwelle 5 × 4" value="${esc(B.name)}"></label>
    </div><section id="bwork" class="stack" hidden><div id="bpal" class="bpal" role="group" aria-label="Block hinzufügen"></div><div id="bchart"></div></section>
    <p id="bsum" class="bsum" aria-live="polite"></p><div id="bsteps" class="stack"></div><div class="bside stack">
    <label class="field" id="bdur" hidden>Dauer in Minuten (freiwillig)<input name="min" type="text" inputmode="numeric" autocomplete="off" value="${B.dur ? Math.round(B.dur / 60) : ''}"></label>
    <label class="field" id="bdist" hidden><span data-bdist>${F.distLabel(B.sport)}</span><input name="dist" type="text" inputmode="decimal" autocomplete="off" value="${B.dist ? plain(B.sport === 'swim' ? B.dist : B.dist / 1000) : ''}"></label>
    <label class="field">Notiz (freiwillig)<textarea name="note" rows="2" maxlength="500">${esc(B.note)}</textarea></label></div>
    <div class="foot">${F.ERR}<button class="btn main">Speichern</button></div></form>`);
  draw();
}
// u: Einheit aus Kalender oder Bibliothek. mode: plan (mit Tag) oder lib.
export function build(u, mode) {
  const sport = F.SPORTS[u.sport] ? u.sport : 'run';
  B = { mode, id: u.id || '', date: u.date || '', sport, name: u.name || '', note: u.note || '', dur: u.dur || 0, dist: u.dist || 0, steps: (u.steps || []).map(fromStep), ex: (u.exercises || []).filter(e => e.id).map(fromExercise), dirty: false, sure: false };
  sheet();
}
const touched = () => { B.dirty = true; B.sure = false; const e = F.$('#build .error'); if (e) e.textContent = ''; };
// Verhindert, dass ein Tipp daneben die Arbeit verwirft. Beim zweiten Mal schließt das Fenster.
export function guard() {
  if (!F.$('#build') || !B?.dirty || B.sure) return false;
  B.sure = true; F.$('#sheet .error').textContent = 'Noch nicht gespeichert. Schließe das Fenster noch einmal, um alles zu verwerfen.';
  return true;
}
export function reset() { items = null; problem = ''; filter = ''; B = null; }

function setSport(sport) {
  B.sport = sport;
  for (const x of B.steps) {
    if (sport === 'multi') continue;
    if (STEP_SPORTS.includes(sport) && x.sport !== sport) { x.sport = sport; fixStep(x); }
  }
  F.$('[data-bdist]').textContent = F.distLabel(sport); draw();
}
function fixStep(x) {
  if (x.zone === 'pct' || x.zone.includes(':')) { x.zone = areaFor(x.sport, areaAt(x.zone)?.row.level || 2); x.lo = x.hi = ''; }
  x.rlo = x.rhi = ''; // 90 % heißen in jeder Sportart etwas anderes
  if (!allowed(x.sport).includes(x.unit)) { const m = F.decimal(x.value) * 1000; x.value = m > 0 ? String(Math.round(m)) : ''; x.unit = 'm'; }
}
function edit(t) {
  const box = t.closest('.bstep'), i = +box.dataset.i, strength = B.sport === 'strength', x = (strength ? B.ex : B.steps)[i], f = t.dataset.f;
  if (x[f] === t.value) return;
  if ((f === 'lo' || f === 'hi') && x.zone !== 'pct') { for (const k of ['lo', 'hi']) x[k] = box.querySelector(`[data-f=${k}]`).value; x.zone = 'pct'; box.querySelector('[data-f=zone]').value = 'pct'; } // eigener Wert statt Zone
  if (f === 'zone' && t.value === 'pct') { const p = zonePct(x); x.lo = String(p?.[0] ?? ''); x.hi = String(p?.[1] ?? ''); }
  touched(); x[f] = t.value;
  if (!strength && f === 'part') { B.steps.sort((a, b) => ORDER.indexOf(a.part) - ORDER.indexOf(b.part)); draw(); F.$(`#bsteps [data-i="${B.steps.indexOf(x)}"] [data-f=part]`)?.focus(); return; }
  if (strength && f === 'id') { const ex = byId[x.id]; if (ex) { x.part = undefined; x.amount = ex.type === 'time' ? '30' : '10'; } }
  if (f === 'value' || f === 'unit') x.also = 0;
  if (f === 'sport') fixStep(x);
  if (['zone', 'unit', 'sport', 'id'].includes(f)) { draw(); F.$(`#bsteps [data-i="${i}"] [data-f="${f}"]`)?.focus({ preventScroll: true }); return; }
  box.querySelector('[data-sum]').textContent = strength ? exLine(x) : stepLine(x);
  const w = box.querySelector('[data-watt]'); if (w) w.textContent = watts(x);
  box.querySelectorAll('[data-rest]').forEach(r => { r.hidden = !(readInt(x.repeat) > 1); });
  const h = box.querySelector('[data-restwatt]'); if (h) h.textContent = restHint(x);
  sums();
}
async function saveBuild(f, btn) {
  const err = F.$('#sheet .error'), strength = B.sport === 'strength', list = strength ? B.ex : B.sport === 'other' ? [] : B.steps, done = list.map(strength ? toExercise : toStep), bad = done.findIndex(x => x.error);
  const stop = (text, i) => { err.textContent = text; if (i !== undefined) { list[i].open = true; draw(); F.$(`#bsteps [data-i="${i}"]`)?.scrollIntoView({ block: 'center' }); } };
  if (bad >= 0) return stop(done[bad].error, bad);
  if (strength) { const twice = list.findIndex((x, i) => list.findIndex(y => y.id === x.id) !== i); if (twice >= 0) return stop('Diese Übung ist doppelt. Erhöhe stattdessen die Sätze.', twice); }
  const name = f.elements.name.value.trim(), t = totals(), min = f.min.value.trim() ? F.decimal(f.min.value) : 0, dist = f.dist.value.trim() ? F.decimal(f.dist.value) * (B.sport === 'swim' ? 1 : 1000) : 0;
  if (B.mode === 'lib' && !name) return stop('Bitte gib der Einheit einen Titel.');
  if (!F.$('#bdur').hidden && !(min >= 0 && min <= 1440)) return stop('Bitte die Dauer in Minuten angeben, zum Beispiel 45.');
  if (!F.$('#bdist').hidden && !(dist >= 0 && dist <= 1_000_000)) return stop('Bitte die Distanz als Zahl angeben, zum Beispiel 10,5.');
  const body = {
    ...(B.id ? { id: B.id } : {}), sport: B.sport, name, note: f.note.value, dur: t.dur !== null && !(t.about && min) ? t.dur : min * 60, dist: t.dist ?? (F.$('#bdist').hidden ? 0 : dist),
    ...(strength ? { exercises: done.map(x => x.exercise) } : { steps: done.map(x => x.step) }),
  };
  const work = B.mode === 'lib' ? async () => { await write(body); F.toast('Gespeichert'); } : () => F.savePlan({ ...body, date: f.date.value, time: f.time.value, build: true });
  if (await F.submit(btn, err, work)) F.closeSheet();
}

// ---------- Bibliothek ----------
async function write(body) { items = (await F.api('POST', '/v1/library', body)).items; problem = ''; F.render(); }
let loading = false;
export async function refresh() {
  if (loading) return; loading = true;
  try { items = (await F.api('GET', '/v1/library')).items; problem = ''; } catch (e) { problem = e.message; } finally { loading = false; }
  if (F.S.tab === 'cal' && F.S.calMode === 'library') F.render();
}
export function view() {
  const kinds = Object.keys(F.SPORTS).filter(k => items?.some(u => u.sport === k)); if (!kinds.includes(filter)) filter = '';
  const list = (items || []).filter(u => !filter || u.sport === filter);
  return F.card(`<div class="stack"><div><h2>Trainingsbibliothek</h2><p class="soft small">Deine eigenen Einheiten und gespeicherte aus dem KI-Plan. Tippe auf eine Einheit, um sie einzuplanen.</p></div>
    ${problem ? `<p class="error">${esc(problem)}</p>${items ? '' : '<button class="btn" data-b="again">Noch einmal versuchen</button>'}` : ''}
    ${!items ? (problem ? '' : '<p class="soft">Einheiten laden …</p>') : !items.length ? '<p>Noch ist nichts gespeichert. Baue eine Einheit oder öffne eine im Kalender und tippe auf „In Bibliothek speichern“.</p>' : `
    ${kinds.length > 1 ? `<div class="chips" role="group" aria-label="Sportart">${[['', 'Alle'], ...kinds.map(k => [k, k === 'multi' ? 'Koppeltraining' : F.SPORTS[k]])].map(([k, l]) => `<button class="chip" data-b="filter" data-sport="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div>` : ''}
    <ul class="units">${list.map(u => `<li><button class="unit s-${u.sport}" data-b="open" data-id="${esc(u.id)}">${F.lines(u.sport, u.name, [F.info(u.sport, u), u.ai ? 'Von der KI' : ''].filter(Boolean).join(' · '))}</button></li>`).join('')}</ul>`}
    ${items ? '<button class="btn main" data-b="new">Neue Einheit bauen</button>' : ''}</div>`, 'wide');
}
const find = id => items?.find(u => u.id === id);
function openUnit(u) {
  const today = F.isoToday();
  F.openSheet(esc(u.name), `<div class="stack"><p class="soft">${F.sportName(u)}${F.info(u.sport, u) ? ` · ${F.info(u.sport, u)}` : ''}${u.ai ? ' · Von der KI' : ''}</p>${u.note ? `<p>${esc(u.note)}</p>` : ''}${F.hasDetail(u) ? F.detail(u) : ''}
    <form id="libplan" class="box stack" data-id="${esc(u.id)}"><div class="pair"><label class="field">Tag<input name="date" type="date" value="${today}" min="${today}" max="${F.lastDay()}" required></label><label class="field">Uhrzeit (freiwillig)<input name="time" type="time" value=""></label></div>${F.ERR}<button class="btn main">In den Kalender</button></form>
    <div class="pair"><button class="btn" data-b="change" data-id="${esc(u.id)}">Ändern</button><button class="btn" data-b="copy" data-id="${esc(u.id)}">Kopieren</button></div>
    <button class="btn t-red" data-b="remove" data-id="${esc(u.id)}">Aus der Bibliothek löschen</button></div>`);
}

const act = {
  add: b => {
    touched();
    if (b.dataset.part === 'ex') { B.ex.push({ id: '', sets: '3', amount: '10', rest: '60', open: true }); draw(); show(B.ex.length - 1); return; }
    const sport = B.sport === 'multi' ? B.steps.at(-1)?.sport || 'ride' : B.sport, list = BLOCKS[b.dataset.k][1].map(x => fresh(sport, x)), at = B.steps.filter(x => ORDER.indexOf(x.part) <= ORDER.indexOf(list[0].part)).length;
    B.steps.forEach(x => { x.open = false; }); list[0].open = list.length === 1; B.steps.splice(at, 0, ...list); draw(); F.$(`#bpal [data-k="${b.dataset.k}"]`)?.focus({ preventScroll: true });
  },
  pick: b => { const i = +b.dataset.i; B.steps.forEach((x, k) => { x.open = k === i; }); draw(); show(i); },
  clear: b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich alle löschen?'; return; } touched(); B.steps = []; draw(); },
  up: b => shift(+b.dataset.i, -1), down: b => shift(+b.dataset.i, 1),
  copystep: b => { if (B.steps.length >= MAX_STEPS) return; touched(); const i = +b.dataset.i; B.steps.splice(i + 1, 0, { ...B.steps[i], open: true }); B.steps[i].open = false; draw(); },
  drop: b => { touched(); (B.sport === 'strength' ? B.ex : B.steps).splice(+b.dataset.i, 1); draw(); },
  // Aus dem Fenster „Einheit planen“: Was dort schon steht, kommt mit.
  fromplan: () => {
    const f = F.$('#plan'), old = f.dataset.id ? F.findPlan(f.dataset.id) : null, sport = f.sport.value, min = F.decimal(f.min.value), dist = F.decimal(f.dist.value) * (sport === 'swim' ? 1 : 1000);
    build({ id: f.dataset.id, date: f.date.value, time: f.time.value, sport, name: f.elements.name.value, note: f.note.value, dur: min > 0 ? min * 60 : 0, dist: dist > 0 ? dist : 0, ...(old?.sport === sport ? { steps: old.steps, exercises: old.exercises } : {}) }, 'plan');
  },
  keep: b => F.submit(b, null, async () => { await write({ plan: b.dataset.id }); F.toast('In der Bibliothek gespeichert'); }),
  new: () => build({ sport: filter || 'ride' }, 'lib'), again: () => { problem = ''; F.render(); refresh(); },
  filter: b => { filter = b.dataset.sport; F.render(); }, open: b => { const u = find(b.dataset.id); if (u) openUnit(u); },
  change: b => { const u = find(b.dataset.id); if (u) build(u, 'lib'); },
  copy: b => { const u = find(b.dataset.id); if (u) { build({ ...u, id: '', name: `${u.name.slice(0, 72)} (Kopie)` }, 'lib'); touched(); } },
  remove: async b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen?'; return; } if (await F.submit(b, F.$('#sheet .error'), async () => { await write({ delete: b.dataset.id }); F.toast('Gelöscht'); })) F.closeSheet(); },
};
const show = i => F.$(`#bsteps .bstep[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
function shift(i, d) {
  const list = B.sport === 'strength' ? B.ex : B.steps, k = neighbour(list, i, d); if (k < 0) return;
  touched(); [list[i], list[k]] = [list[k], list[i]]; draw(); F.$(`#bsteps [data-i="${k}"] [data-b="${d < 0 ? 'up' : 'down'}"]`)?.focus({ preventScroll: true });
}

export function init(tools) {
  F = tools;
  F.forms.build = saveBuild;
  F.forms.libplan = async (f, btn) => { const date = f.date.value, time = f.time.value; if (await F.submit(btn, F.$('#sheet .error'), () => F.savePlan({ library: f.dataset.id, date, time }, 'Eingeplant'))) F.closeSheet(); };
  document.addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b && !b.disabled) act[b.dataset.b]?.(b); });
  document.addEventListener('input', e => { const t = e.target; if (!t.closest('#build')) return; if (t.dataset.f) edit(t); else if (t.name === 'bsport') { touched(); setSport(t.value); } else touched(); });
  // Merkt sich, welche Blöcke offen sind. „toggle“ steigt nicht auf, deshalb schon beim Absteigen abfangen.
  document.addEventListener('toggle', e => { const d = e.target; if (!d.classList?.contains('bstep') || !B) return; const x = (B.sport === 'strength' ? B.ex : B.steps)[+d.dataset.i]; if (x) { x.open = d.open; F.$(`#bchart [data-i="${d.dataset.i}"]`)?.classList.toggle('on', d.open); } }, true);
}
