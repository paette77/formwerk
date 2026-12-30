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
const areaFor = (sport, level) => { const g = groups(sport)[0], i = g?.own ? g.own.rows.findIndex(r => r.level >= level) : -1; return i < 0 ? String(level) : `${g.key}:${i + 1}`; };
const fresh = (part, sport) => ({ part, sport, repeat: '1', value: '', unit: sport === 'swim' ? 'm' : 'min', zone: areaFor(sport, part === 'main' ? 2 : 1), lo: '', hi: '', rest: '', text: '', open: true });
function fromStep(s) {
  const far = s.meters >= 1000 && s.sport !== 'swim';
  return {
    part: s.part, sport: s.sport, repeat: String(s.repeat), unit: s.meters ? (far ? 'km' : 'm') : 'min', value: s.meters ? plain(far ? s.meters / 1000 : s.meters) : showTime(s.seconds),
    zone: s.pct ? 'pct' : areaValue(s), lo: s.pct ? String(s.pct[0]) : '', hi: s.pct && s.pct[1] !== s.pct[0] ? String(s.pct[1]) : '', rest: showTime(s.rest), text: s.text || '',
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
  return `${B.sport === 'multi' ? `${F.SPORTS[x.sport]}: ` : ''}${step.repeat > 1 ? `${step.repeat} × ` : ''}${size}${step.pct ? ` · ${F.percent(step)}` : step.zone ? ` · ${step.area ? `Bereich ${areaAt(step.area).n}` : `Zone ${step.zone}`}` : ''}${step.rest ? ` · ${F.amount(step.rest)} Pause` : ''}`;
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
const select = (f, list, value) => `<select data-f="${f}">${list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const input = (f, value, mode = 'text', hint = '') => `<input data-f="${f}" type="text" inputmode="${mode}" autocomplete="off" value="${esc(value)}" ${hint ? `placeholder="${hint}"` : ''}>`;
const label = (text, html, cls = '') => `<label class="field ${cls}">${text}${html}</label>`;
const tools = (i, list) => `<div class="btools"><button type="button" class="btn" data-b="up" data-i="${i}" aria-label="Nach oben" ${neighbour(list, i, -1) < 0 ? 'disabled' : ''}>↑</button><button type="button" class="btn" data-b="down" data-i="${i}" aria-label="Nach unten" ${neighbour(list, i, 1) < 0 ? 'disabled' : ''}>↓</button>${list === B.steps ? `<button type="button" class="btn" data-b="copystep" data-i="${i}">Kopieren</button>` : ''}<button type="button" class="btn t-red" data-b="drop" data-i="${i}">Löschen</button></div>`;
// Nächster Block im selben Abschnitt, -1 wenn es keinen gibt.
function neighbour(list, i, d) { for (let k = i + d; k >= 0 && k < list.length; k += d) if (list === B.ex || list[k].part === list[i].part) return k; return -1; }
// Mit eigenen Bereichen stehen nur sie zur Wahl. Eine schon gewählte Stufe (z. B. aus dem KI-Plan) bleibt stehen.
function zoneOptions(sport, now) {
  const all = groups(sport), own = all.filter(g => g.own), levels = F.ZONES.slice(1).map((n, i) => [String(i + 1), `${own.length ? 'Stufe' : 'Zone'} ${i + 1}, ${n}`]);
  return [['0', 'Ohne Angabe'], ...levels.filter(([v]) => !all[0]?.own || v === now), ...own.flatMap(g => g.own.rows.map((r, i) => [`${g.key}:${i + 1}`, `Bereich ${i + 1}, ${r.name}${/^lthr/.test(g.key) ? ' (Puls)' : ''}`])), ['pct', { ride: 'Eigener Wert in % der FTP', run: 'Eigener Wert, % Schwelle', swim: 'Eigener Wert in % der CSS' }[sport]]];
}
function stepBox(x, i) {
  return `<details class="bstep s-${x.sport}" data-i="${i}" ${x.open ? 'open' : ''}><summary><b data-sum>${esc(stepLine(x))}</b></summary><div class="stack">
    ${B.sport === 'multi' ? label('Sportart', select('sport', STEP_SPORTS.map(s => [s, F.SPORTS[s]]), x.sport)) : ''}
    <div class="pair">${label('Länge', input('value', x.value, x.unit === 'min' ? 'text' : 'decimal', x.unit === 'min' ? '4 oder 1:30' : ''))}${label('Einheit', select('unit', allowed(x.sport).map(u => [u, UNITS[u]]), x.unit))}</div>
    ${label('Intensität', select('zone', zoneOptions(x.sport, x.zone), x.zone))}
    ${x.zone === 'pct' ? `<div class="pair">${label('Von %', input('lo', x.lo, 'numeric', x.sport === 'ride' ? 'z. B. 88' : 'z. B. 96'))}${label('Bis % (freiwillig)', input('hi', x.hi, 'numeric', x.sport === 'ride' ? 'z. B. 94' : 'z. B. 100'))}</div>` : ''}<p class="soft small" data-watt>${watts(x)}</p>
    <div class="pair">${label('Wieder&shy;holungen', input('repeat', x.repeat, 'numeric'))}<div data-rest ${readInt(x.repeat) > 1 ? '' : 'hidden'}>${label('Pause dazwischen (Min.)', input('rest', x.rest, 'text', '2 oder 0:30'))}</div></div>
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
function draw() {
  const el = F.$('#bsteps'); if (!el) return;
  const add = (part, text) => `<button type="button" class="btn line" data-b="add" data-part="${part}">${text}</button>`;
  el.innerHTML = B.sport === 'other' ? '' : B.sport === 'strength'
    ? `<section class="stack"><h3>Übungen</h3>${B.ex.map(exBox).join('')}${B.ex.length < MAX_EX ? add('ex', 'Übung hinzufügen') : ''}<p class="soft small">${B.ex.length ? 'Mobilisieren kommt beim Speichern an den Anfang, Dehnen ans Ende.' : 'Ohne eigene Übungen wählt die App sie wie bisher nach den Regeln aus.'}</p></section>`
    : Object.entries(F.PART).map(([k, l]) => `<section class="stack"><h3>${l}</h3>${B.steps.map((x, i) => (x.part === k ? stepBox(x, i) : '')).join('')}${B.steps.length < MAX_STEPS ? add(k, k === 'main' ? 'Block hinzufügen' : `${l} hinzufügen`) : ''}</section>`).join('');
  sums();
}
// Dauer und Distanz: aus dem Ablauf, wenn er vollständig ist. Sonst fragt die App danach.
function sums() {
  const t = totals(), el = F.$('#bsum'); if (!el) return;
  const ask = (box, on) => { F.$(box).hidden = !on; };
  ask('#bdur', t.dur === null || t.about); ask('#bdist', t.dist === null && t.dur === null && B.sport !== 'strength');
  F.$('#bdur input').placeholder = t.about && t.dur ? `etwa ${Math.round(t.dur / 60)}` : '';
  const parts = [t.dur ? `${t.about ? 'etwa ' : ''}${F.dur(t.dur)} h` : '', t.dist ? F.km(B.sport, t.dist) : ''].filter(Boolean);
  el.textContent = parts.length ? `Zusammen ${parts.join(' · ')}` : '';
}
function sheet() {
  useCustom(F.S.data.strength?.custom || []);
  const span = F.allDays(), kinds = Object.entries(F.SPORTS).map(([k, l]) => [k, k === 'multi' ? 'Koppeltraining' : l]);
  F.openSheet(B.mode === 'lib' ? (B.id ? 'Einheit ändern' : 'Neue Einheit') : !B.id ? 'Einheit planen' : B.sport === 'strength' ? 'Übungen zusammenstellen' : 'Ablauf zusammenstellen', `<form id="build" class="stack">
    <fieldset><legend>Sportart</legend><div class="chips">${kinds.map(([k, l]) => `<label class="chip"><input type="radio" name="bsport" value="${k}" ${k === B.sport ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    ${B.mode === 'plan' ? `<label class="field">Tag<input name="date" type="date" value="${esc(B.date)}" min="${span[0]?.date}" max="${span.at(-1)?.date}" required></label>` : ''}
    <label class="field">Titel${B.mode === 'plan' ? ' (freiwillig)' : ''}<input name="name" type="text" maxlength="80" autocomplete="off" placeholder="z. B. Schwelle 5 × 4" value="${esc(B.name)}"></label>
    <div id="bsteps" class="stack"></div>
    <label class="field" id="bdur" hidden>Dauer in Minuten (freiwillig)<input name="min" type="text" inputmode="numeric" autocomplete="off" value="${B.dur ? Math.round(B.dur / 60) : ''}"></label>
    <label class="field" id="bdist" hidden><span data-bdist>${F.distLabel(B.sport)}</span><input name="dist" type="text" inputmode="decimal" autocomplete="off" value="${B.dist ? plain(B.sport === 'swim' ? B.dist : B.dist / 1000) : ''}"></label>
    <label class="field">Notiz (freiwillig)<textarea name="note" rows="2" maxlength="500">${esc(B.note)}</textarea></label>
    <div class="foot"><p id="bsum" class="small" aria-live="polite"></p>${F.ERR}<button class="btn main">Speichern</button></div></form>`);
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
  if (x.zone === 'pct' || x.zone.includes(':')) { x.zone = areaFor(x.sport, areaAt(x.zone)?.row.level || 2); x.lo = x.hi = ''; } // 90 % heißen in jeder Sportart etwas anderes
  if (!allowed(x.sport).includes(x.unit)) { const m = F.decimal(x.value) * 1000; x.value = m > 0 ? String(Math.round(m)) : ''; x.unit = 'm'; }
}
function edit(t) {
  const box = t.closest('.bstep'), i = +box.dataset.i, strength = B.sport === 'strength', x = (strength ? B.ex : B.steps)[i], f = t.dataset.f;
  if (x[f] === t.value) return;
  touched(); x[f] = t.value;
  if (strength && f === 'id') { const ex = byId[x.id]; if (ex) { x.part = undefined; x.amount = ex.type === 'time' ? '30' : '10'; } }
  if (f === 'value' || f === 'unit') x.also = 0;
  if (f === 'sport') fixStep(x);
  if (['zone', 'unit', 'sport', 'id'].includes(f)) { draw(); F.$(`#bsteps [data-i="${i}"] [data-f="${f}"]`)?.focus({ preventScroll: true }); return; }
  box.querySelector('[data-sum]').textContent = strength ? exLine(x) : stepLine(x);
  const w = box.querySelector('[data-watt]'); if (w) w.textContent = watts(x);
  const r = box.querySelector('[data-rest]'); if (r) r.hidden = !(readInt(x.repeat) > 1);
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
  const work = B.mode === 'lib' ? async () => { await write(body); F.toast('Gespeichert'); } : () => F.savePlan({ ...body, date: f.date.value, build: true });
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
  const span = F.allDays(), today = F.isoToday();
  F.openSheet(esc(u.name), `<div class="stack"><p class="soft">${F.sportName(u)}${F.info(u.sport, u) ? ` · ${F.info(u.sport, u)}` : ''}${u.ai ? ' · Von der KI' : ''}</p>${u.note ? `<p>${esc(u.note)}</p>` : ''}${F.hasDetail(u) ? F.detail(u) : ''}
    <form id="libplan" class="box stack" data-id="${esc(u.id)}"><label class="field">Tag<input name="date" type="date" value="${today}" min="${today}" max="${span.at(-1)?.date}" required></label>${F.ERR}<button class="btn main">In den Kalender</button></form>
    <div class="pair"><button class="btn" data-b="change" data-id="${esc(u.id)}">Ändern</button><button class="btn" data-b="copy" data-id="${esc(u.id)}">Kopieren</button></div>
    <button class="btn t-red" data-b="remove" data-id="${esc(u.id)}">Aus der Bibliothek löschen</button></div>`);
}

const act = {
  add: b => { touched(); if (b.dataset.part === 'ex') B.ex.push({ id: '', sets: '3', amount: '10', rest: '60', open: true }); else B.steps.push(fresh(b.dataset.part, B.sport === 'multi' ? B.steps.at(-1)?.sport || 'ride' : B.sport)); draw(); const boxes = F.$('#bsteps').querySelectorAll('.bstep'); const n = (B.sport === 'strength' ? B.ex : B.steps).length - 1; [...boxes].find(x => +x.dataset.i === n)?.scrollIntoView({ block: 'nearest' }); },
  up: b => shift(+b.dataset.i, -1), down: b => shift(+b.dataset.i, 1),
  copystep: b => { if (B.steps.length >= MAX_STEPS) return; touched(); const i = +b.dataset.i; B.steps.splice(i + 1, 0, { ...B.steps[i], open: true }); B.steps[i].open = false; draw(); },
  drop: b => { touched(); (B.sport === 'strength' ? B.ex : B.steps).splice(+b.dataset.i, 1); draw(); },
  // Aus dem Fenster „Einheit planen“: Was dort schon steht, kommt mit.
  fromplan: () => {
    const f = F.$('#plan'), old = f.dataset.id ? F.findPlan(f.dataset.id) : null, sport = f.sport.value, min = F.decimal(f.min.value), dist = F.decimal(f.dist.value) * (sport === 'swim' ? 1 : 1000);
    build({ id: f.dataset.id, date: f.date.value, sport, name: f.elements.name.value, note: f.note.value, dur: min > 0 ? min * 60 : 0, dist: dist > 0 ? dist : 0, ...(old?.sport === sport ? { steps: old.steps, exercises: old.exercises } : {}) }, 'plan');
  },
  keep: b => F.submit(b, null, async () => { await write({ plan: b.dataset.id }); F.toast('In der Bibliothek gespeichert'); }),
  new: () => build({ sport: filter || 'ride' }, 'lib'), again: () => { problem = ''; F.render(); refresh(); },
  filter: b => { filter = b.dataset.sport; F.render(); }, open: b => { const u = find(b.dataset.id); if (u) openUnit(u); },
  change: b => { const u = find(b.dataset.id); if (u) build(u, 'lib'); },
  copy: b => { const u = find(b.dataset.id); if (u) { build({ ...u, id: '', name: `${u.name.slice(0, 72)} (Kopie)` }, 'lib'); touched(); } },
  remove: async b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen?'; return; } if (await F.submit(b, F.$('#sheet .error'), async () => { await write({ delete: b.dataset.id }); F.toast('Gelöscht'); })) F.closeSheet(); },
};
function shift(i, d) {
  const list = B.sport === 'strength' ? B.ex : B.steps, k = neighbour(list, i, d); if (k < 0) return;
  touched(); [list[i], list[k]] = [list[k], list[i]]; draw(); F.$(`#bsteps [data-i="${k}"] [data-b="${d < 0 ? 'up' : 'down'}"]`)?.focus({ preventScroll: true });
}

export function init(tools) {
  F = tools;
  F.forms.build = saveBuild;
  F.forms.libplan = async (f, btn) => { const date = f.date.value; if (await F.submit(btn, F.$('#sheet .error'), () => F.savePlan({ library: f.dataset.id, date }, 'Eingeplant'))) F.closeSheet(); };
  document.addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b && !b.disabled) act[b.dataset.b]?.(b); });
  document.addEventListener('input', e => { const t = e.target; if (!t.closest('#build')) return; if (t.dataset.f) edit(t); else if (t.name === 'bsport') { touched(); setSport(t.value); } else touched(); });
  // Merkt sich, welche Blöcke offen sind. „toggle“ steigt nicht auf, deshalb schon beim Absteigen abfangen.
  document.addEventListener('toggle', e => { const d = e.target; if (!d.classList?.contains('bstep') || !B) return; const x = (B.sport === 'strength' ? B.ex : B.steps)[+d.dataset.i]; if (x) x.open = d.open; }, true);
}
