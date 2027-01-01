// Trainingsbereiche (seit 1.27, Fenster seit 1.40 nach dem Vorbild von TrainingPeaks): Seite „Mehr“ → „Trainingsbereiche“ und das Fenster dazu.
// Oben die Schwellenwerte, darunter eine Methode zum Berechnen (nur 3 oder 5 Zonen), darunter die Bereiche mit Anfang und Ende.
// Die Vorschau rechnet hier, geprüft und verbindlich gerechnet wird im Server (worker/src/profile.js).
let F; // Hilfen aus app.js
// Was gerade bearbeitet wird. rows: [{ name, from, to, level, extra }], from und to als Text aus dem Feld.
// pct: Prozentwerte der Methode, solange niemand eine Grenze ändert. Dann folgen die Bereiche der Schwelle, sonst sind es feste Werte.
// used, by: Grundlage und Methode, mit der pct gerechnet ist. type und method sind nur die Auswahl, sie wirkt erst mit „Berechnen“.
// auto: Die Einstufung folgt aus der Reihenfolge.
let B = null;
const MAX = 10, esc = v => F.esc(v);

const SCALES = {
  ftp: { label: 'Rad nach Leistung', thr: 'Schwellenleistung (FTP)', unit: 'W', range: [20, 2500] },
  lthrRide: { label: 'Rad nach Puls', thr: 'Schwellenpuls', unit: 'bpm', hr: true, range: [40, 230] },
  runPace: { label: 'Laufen nach Pace', thr: 'Schwellentempo', unit: 'min/km', pace: true, range: [100, 1200] },
  lthrRun: { label: 'Laufen nach Puls', thr: 'Schwellenpuls', unit: 'bpm', hr: true, range: [40, 230] },
  css: { label: 'Schwimmen nach Pace', thr: 'CSS', unit: 'min/100 m', pace: true, range: [30, 600] },
};
const NAMES = ['Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Sehr hart'];
const GERMAN = ['Kompensationsbereich (KB)', 'Grundlagenausdauer 1 (GA1)', 'Grundlagenausdauer 2 (GA2)', 'Entwicklungsbereich (EB)', 'Spitzenbereich (SB)'], THREE = ['LIT', 'MIT', 'HIT'];
// Bereiche des Nutzers aus TrainingPeaks („TRIAHOLIC Zones“, Fotos vom 01.01.2027): Beginn von Bereich 2 bis 5 in Prozent der Schwelle, bei Pace als Tempo. Sie ersetzen dort alle anderen Methoden mit 5 Zonen.
const OWN = ['Regeneration (RE)', ...GERMAN.slice(1)], TRIAHOLIC = { ftp: [56, 76, 91, 106], runPace: [69, 80, 94, 106], css: [91, 94, 98, 103] };
// Beginn von Zone 2 bis 5 in Prozent, passend zu den Richtwerten des Servers (Pace als Tempo, CSS bei 1:40). Alles Richtwerte, keine Messung.
const FIVE = { ftp: [56, 76, 91, 106], lthrRide: [81, 90, 94, 100], runPace: [77.5, 87.7, 94.3, 101], lthrRun: [85, 90, 95, 100], css: [89.3, 94.3, 98, 103.1] };
const TYPES = key => [['thr', SCALES[key].thr], ...(SCALES[key].hr ? [['max', 'Maximalpuls'], ['hrr', 'Maximal- und Ruhepuls']] : [])];
// Methoden je Typ. Der Nutzer möchte nur Modelle mit 3 und 5 Zonen (31.12.2026).
function methods(key, type) {
  const m = (id, label, names, starts) => ({ id, label, names, starts });
  if (type === 'thr') {
    // Nichts nach Coggan und beim Laufen nichts nach Friel (seit 1.51.1, Wunsch des Nutzers).
    const s = FIVE[key], three = m('three', '3 Zonen (LIT, MIT, HIT)', THREE, key === 'css' ? [80, 100] : [s[1], 100]);
    if (TRIAHOLIC[key]) return [m('triaholic', '5 Zonen TRIAHOLIC', OWN, TRIAHOLIC[key]), three];
    return [...(key === 'lthrRide' ? [m('five', '5 Zonen nach Friel', NAMES, s)] : []), m('german', '5 Zonen (KB, GA1, GA2, EB, SB)', GERMAN, s), three];
  }
  const s = [60, 70, 80, 90];
  return [m('five', '5 Zonen (60, 70, 80, 90 %)', NAMES, s), m('german', '5 Zonen (KB, GA1, GA2, EB, SB)', GERMAN, s), m('three', '3 Zonen (LIT, MIT, HIT)', THREE, type === 'max' ? [82, 87] : [75, 82])];
}
// Stufen für so viele Bereiche, wie aufeinander folgen.
const SPREAD = { 1: [2], 2: [2, 4], 3: [2, 3, 5], 4: [1, 2, 3, 5] }, spread = n => SPREAD[n] || Array.from({ length: n }, (_, i) => Math.min(i + 1, 5));

// ---------- Rechnen für die Vorschau ----------
const perf = () => F.S.data.profile?.perf || {};
const show = (v, key) => (v === null || v === undefined || Number.isNaN(v) ? '' : SCALES[key].pace ? F.mss(v) : String(v));
// Leer ist null, Unlesbares NaN.
function read(text, pace) {
  const t = String(text ?? '').trim(); if (!t) return null;
  if (pace) { const m = /^(\d{1,2}):([0-5]\d)$/.exec(t); return m ? m[1] * 60 + +m[2] : NaN; }
  return Math.round(F.decimal(t));
}
const value = t => read(t, SCALES[B.key].pace);
// Ab der Methode: Grenzen aus den Werten oben im Fenster. null, wenn dafür etwas fehlt.
function limits(starts, type) {
  const c = SCALES[B.key], thr = value(B.perf.thr), max = read(B.perf.hrMax), rest = read(B.perf.hrRest), base = type === 'thr' ? thr : max;
  if (!(base > 0) || (type === 'hrr' && !(rest > 0 && rest < max))) return null;
  const s = starts.map(p => Math.round(c.pace ? base * 100 / p : type === 'hrr' ? rest + (max - rest) * p / 100 : base * p / 100));
  return [null, ...s].map((from, i) => ({ from, to: i < s.length ? s[i] + (c.pace ? 1 : -1) : null }));
}
const missing = type => (type === 'thr' ? SCALES[B.key].thr : type === 'max' ? 'Maximalpuls' : 'Maximalpuls und Ruhepuls');
// Welche Bereiche aufeinander folgen und welche sich überschneiden: Wer nicht höher beginnt und höher endet als der letzte, ist ein Zusatzbereich.
function sort() {
  if (!B.auto) return;
  const sign = SCALES[B.key].pace ? -1 : 1, num = t => { const v = value(t); return v === null || Number.isNaN(v) ? null : v * sign; };
  let last = null;
  for (const r of B.rows) {
    const from = num(r.from), to = num(r.to);
    r.extra = !!last && from !== null && ((last.from !== null && from <= last.from) || (to !== null && last.to !== null && to <= last.to));
    if (!r.extra) last = { from, to };
  }
  const main = B.rows.filter(r => !r.extra), levels = spread(main.length); main.forEach((r, i) => { r.level = levels[i]; });
}

// ---------- Seite ----------
const line = (key, unit) => (r, i) => `<div class="row"><span class="names">${i + 1} ${esc(r.name)}</span><span class="soft small nowrap">${F.span(key, r)}${unit}</span></div>`;
const unitOf = key => (SCALES[key].hr ? '' : ` ${SCALES[key].unit}`);
export function view() {
  const zones = F.S.data.zones || [], own = F.S.data.profile?.areas || {}, max = zones.find(z => z.key === 'hrMax');
  const cards = Object.entries(SCALES).map(([key, c]) => {
    const g = zones.find(z => z.key === key), mine = own[key], rows = g?.own?.rows || g?.rows, how = mine && mine.basis !== 'abs' && methods(key, mine.basis).find(m => m.id === mine.method);
    const state = how ? `${how.label}, ${TYPES(key).find(([k]) => k === mine.basis)[1]}` : mine ? `Eigene Bereiche${mine.name ? `: ${esc(mine.name)}` : ''}` : g ? 'Richtwerte der App' : 'Noch keine Bereiche';
    return F.card(`<div class="stack"><div><h2>${c.label}</h2><p class="soft small names">${state}</p></div>${rows ? `<div class="stack tight">${rows.map(line(key, unitOf(key))).join('')}</div>` : `<p class="soft small">${mine ? 'Für die Umrechnung fehlt ein Schwellenwert.' : 'Trag deinen Schwellenwert ein und wähle eine Methode oder gib die Bereiche selbst ein.'}</p>`}
      <button class="btn" data-z="edit" data-key="${key}">${rows ? 'Bereiche ändern' : 'Bereiche anlegen'}</button></div>`);
  }).join('');
  return F.card('<p>Wähle für jede Sportart eine Methode mit 3 oder 5 Zonen oder leg deine Bereiche selbst fest.</p>', 'wide')
    + cards + (max ? F.card(`<div class="stack"><div><h2>${esc(max.label)}</h2><p class="soft small">Gilt, solange kein Schwellenpuls und keine eigenen Pulsbereiche eingetragen sind.</p></div><div class="stack tight">${max.rows.map(line('hrMax', '')).join('')}</div></div>`) : '');
}

// ---------- Fenster ----------
const input = (name, label, v, unit, pace) => `<label class="aval">${label}<span><input data-zp="${name}" type="text" inputmode="${pace ? 'text' : 'numeric'}" autocomplete="off" value="${esc(v)}"> <span class="soft small">${unit}</span></span></label>`;
function edit(key) {
  const c = SCALES[key], p = perf(), mine = F.S.data.profile?.areas?.[key], g = (F.S.data.zones || []).find(z => z.key === key);
  B = { key, name: mine?.name || '', method: mine?.method || '', type: mine && mine.basis !== 'abs' ? mine.basis : c.hr && !p[key] && p.hrMax ? 'max' : 'thr', pct: null, auto: true, dirty: false, sure: false, perf: { thr: show(p[key], key), hrMax: p.hrMax || '', hrRest: p.hrRest || '' }, rows: [] };
  if (mine) {
    const at = g?.own?.rows || mine.rows.map(r => ({ from: null, to: null }));
    B.rows = mine.rows.map((r, i) => ({ name: r.name, from: show(at[i].from, key), to: show(at[i].to, key), level: r.level, extra: !!r.extra }));
    if (mine.basis !== 'abs') { B.pct = mine.rows.map(r => r.from); B.used = mine.basis; B.by = mine.method; }
    // Selbst geänderte Einstufung erkennen: Weicht sie von der automatischen ab, bleibt sie.
    const before = JSON.stringify(B.rows); sort(); if (JSON.stringify(B.rows) !== before) { B.rows = JSON.parse(before); B.auto = false; }
  } else {
    const m = methods(key, B.type)[0]; B.method = m.id; fill(m);
  }
  const wide = c.hr ? input('hrMax', 'Maximalpuls', B.perf.hrMax, 'bpm') + input('hrRest', 'Ruhepuls', B.perf.hrRest, 'bpm') : '';
  F.openSheet(c.label, `<form id="areas" class="stack">
    <fieldset class="abox"><legend>Schwellenwerte</legend><div class="avals">${input('thr', c.thr, B.perf.thr, c.unit, c.pace)}${wide}</div>${c.hr ? '<p class="soft small">Maximal- und Ruhepuls gelten für Rad und Laufen gemeinsam.</p>' : ''}</fieldset>
    <fieldset class="abox"><legend>Automatische Berechnung</legend><div class="acalc" id="acalc"></div><p class="soft small" id="anote" aria-live="polite"></p></fieldset>
    <div id="arows" class="stack"></div>
    <div class="foot">${F.ERR}<button class="btn main">Speichern</button>${mine ? '<button type="button" class="btn t-red" data-z="reset">Eigene Einstellung löschen</button>' : ''}</div></form>`);
  drawCalc(); draw();
}
// Bereiche einer Methode. Fehlt der Schwellenwert, bleiben die Grenzen leer.
function fill(m) {
  const l = limits(m.starts, B.type);
  B.pct = l ? [null, ...m.starts] : null; B.used = B.type; B.by = m.id; B.auto = true; B.name = '';
  B.rows = m.names.map((name, i) => ({ name, from: show(l?.[i].from, B.key), to: show(l?.[i].to, B.key), level: 0, extra: false })); sort();
}
const options = (list, now) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(now) ? 'selected' : ''}>${l}</option>`).join('');
function drawCalc() {
  const types = TYPES(B.key), list = methods(B.key, B.type); if (!list.some(m => m.id === B.method)) B.method = '';
  F.$('#acalc').innerHTML = `${types.length > 1 ? `<label class="field">Grundlage<select data-zc="type">${options(types, B.type)}</select></label>` : ''}<label class="field">Methode<select data-zc="method"><option value="">Methode auswählen</option>${options(list.map(m => [m.id, m.label]), B.method)}</select></label><button type="button" class="btn" data-z="calc" ${B.method ? '' : 'disabled'}>Berechnen</button>`;
}
function note() {
  F.$('#anote').textContent = B.pct ? 'Berechnet. Ändert sich dein Schwellenwert, rechnet die App die Bereiche neu aus.' : B.rows.some(r => r.from || r.to) ? 'Selbst festgelegte Grenzen. Sie bleiben, bis du neu berechnest.' : 'Trag oben deinen Schwellenwert ein und tippe auf „Berechnen“ oder gib die Grenzen selbst ein.';
}
function draw() {
  const c = SCALES[B.key], num = (i, f, text) => `<input data-zf="${f}" type="text" inputmode="${c.pace ? 'text' : 'numeric'}" autocomplete="off" aria-label="Bereich ${i + 1}: ${text}" placeholder="offen" value="${esc(B.rows[i][f])}">`;
  const open = F.$('#alevels')?.open;
  F.$('#arows').innerHTML = `<div class="stack tight">${B.rows.map((r, i) => `<div class="arow ${r.extra ? 'extra' : `l${r.level}`}" data-i="${i}" role="group" aria-label="Bereich ${i + 1}"><input data-zf="name" type="text" maxlength="30" autocomplete="off" aria-label="Bereich ${i + 1}: Name" placeholder="Name" value="${esc(r.name)}">
      <span class="alim">${num(i, 'from', 'von')}<span>bis</span>${num(i, 'to', 'bis')}</span><span class="abtn"><button type="button" class="link" data-z="up" data-i="${i}" aria-label="Bereich ${i + 1} nach oben" ${i ? '' : 'disabled'}>↑</button>
      <button type="button" class="link" data-z="drop" data-i="${i}" ${B.rows.length > 2 ? '' : 'disabled'} aria-label="Bereich ${i + 1} entfernen">Entfernen</button></span></div>`).join('')}</div>
    ${B.rows.length < MAX ? '<button type="button" class="link addarea" data-z="add">Zone hinzufügen</button>' : ''}
    <p class="soft small">${c.pace ? 'Angaben in ' + c.unit + ', zum Beispiel 5:30. Links die langsamere, rechts die schnellere Zeit.' : `Angaben in ${c.unit === 'bpm' ? 'Schlägen pro Minute' : 'Watt'}.`} Leer heißt offen. Bereiche dürfen sich überschneiden, zum Beispiel Kraftausdauer.</p>
    <details id="alevels" ${open ? 'open' : ''}><summary>Einstufung für Belastung und Training locker/hart</summary><div class="stack"><p class="soft small">Die App rechnet mit fünf Stufen, 1 und 2 sind locker, 3 bis 5 intensiv. Das stellt sie von selbst ein. Bereiche, die sich mit anderen überschneiden, sind Zusatzbereiche: Du kannst sie in Einheiten wählen, die Auswertung zählt aber nur die übrigen. Änderungen gelten auch für vergangene Einheiten.</p><div id="alist" class="stack tight"></div></div></details>`;
  levels(); note();
}
function levels() {
  F.$('#alist').innerHTML = `${B.rows.map((r, i) => `<label class="row alevel"><span class="names">${i + 1} ${esc(r.name)}</span><select data-zl="${i}">${options([...NAMES.map((n, k) => [k + 1, `${k + 1} ${n}`]), ['x', 'Zusatzbereich']], r.extra ? 'x' : r.level)}</select></label>`).join('')}${B.auto ? '' : '<button type="button" class="btn" data-z="auto">Wieder automatisch einstufen</button>'}`;
  document.querySelectorAll('#arows .arow').forEach((el, i) => { const r = B.rows[i]; el.className = `arow ${r.extra ? 'extra' : `l${r.level}`}`; });
}
const touched = () => { B.dirty = true; B.sure = false; F.$('#areas .error').textContent = ''; };
// Verhindert, dass ein Tipp daneben die Arbeit verwirft. Beim zweiten Mal schließt das Fenster.
export function guard() {
  if (!F.$('#areas') || !B?.dirty || B.sure) return false;
  B.sure = true; F.$('#areas .error').textContent = 'Noch nicht gespeichert. Schließe das Fenster noch einmal, um alles zu verwerfen.';
  return true;
}
async function saveAreas(f, btn) {
  const err = F.$('#areas .error'), c = SCALES[B.key], stop = (text, el) => { err.textContent = text; F.$(el)?.focus(); }, like = c.pace ? 'so angeben: 5:30.' : 'als Zahl angeben.';
  const values = { [B.key]: value(B.perf.thr), ...(c.hr ? { hrMax: read(B.perf.hrMax), hrRest: read(B.perf.hrRest) } : {}) };
  for (const [k, v] of Object.entries(values)) if (Number.isNaN(v)) return stop(`${k === 'hrMax' ? 'Maximalpuls' : k === 'hrRest' ? 'Ruhepuls' : c.thr}: Bitte ${k === B.key ? like : 'als Zahl angeben.'}`, `#areas [data-zp=${k === B.key ? 'thr' : k}]`);
  if (values.hrRest && values.hrMax && values.hrRest >= values.hrMax) return stop('Der Ruhepuls muss unter dem Maximalpuls liegen.', '#areas [data-zp=hrRest]');
  let area;
  if (B.pct) {
    if (!limits(B.pct.slice(1), B.used)) return stop(`Für die Berechnung fehlt: ${missing(B.used)}.`, '#areas [data-zp]');
    area = { name: B.name, basis: B.used, method: B.by, rows: B.rows.map((r, i) => ({ name: r.name, from: B.pct[i], level: r.level })) };
  } else {
    const rows = []; let first = true;
    for (const [i, r] of B.rows.entries()) {
      const from = value(r.from), to = value(r.to);
      if (Number.isNaN(from) || Number.isNaN(to)) return stop(`Bereich ${i + 1}: Bitte die Grenzen ${like}`, `#areas [data-i="${i}"] [data-zf=${Number.isNaN(from) ? 'from' : 'to'}]`);
      if (from === null && (r.extra || !first)) return stop(`Bereich ${i + 1}: Bitte den Anfang angeben.`, `#areas [data-i="${i}"] [data-zf=from]`);
      if (!r.extra) first = false;
      rows.push({ name: r.name, from, to, level: r.level || 1, extra: r.extra });
    }
    area = { name: B.name, basis: 'abs', rows };
  }
  const old = perf(), changed = Object.entries(values).some(([k, v]) => (old[k] || null) !== v);
  if (await F.submit(btn, err, () => F.putProfile({ ...(changed ? { perf: { ...old, ...values } } : {}), areas: { [B.key]: area } }, 'Gespeichert'))) F.closeSheet();
}
const fixed = () => { B.pct = null; note(); }; // ab jetzt feste Werte
const act = {
  edit: b => edit(b.dataset.key),
  calc: () => {
    const m = methods(B.key, B.type).find(x => x.id === B.method); if (!m) return;
    if (!limits(m.starts, B.type)) { F.$('#areas .error').textContent = `Für die Berechnung fehlt: ${missing(B.type)}.`; return; }
    touched(); fill(m); draw();
  },
  add: () => { touched(); B.rows.push({ name: '', from: '', to: '', level: B.rows.findLast(r => !r.extra)?.level || 5, extra: false }); fixed(); sort(); draw(); F.$(`#areas [data-i="${B.rows.length - 1}"] [data-zf=name]`).focus(); },
  drop: b => { touched(); B.rows.splice(+b.dataset.i, 1); fixed(); sort(); draw(); },
  up: b => { const i = +b.dataset.i; touched(); [B.rows[i - 1], B.rows[i]] = [B.rows[i], B.rows[i - 1]]; fixed(); sort(); draw(); (F.$(`#areas [data-z=up][data-i="${i - 1}"]:not(:disabled)`) || F.$(`#areas [data-i="${i - 1}"] [data-zf=name]`)).focus({ preventScroll: true }); },
  auto: () => { touched(); B.auto = true; sort(); levels(); },
  reset: async b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen? Es gelten dann die Richtwerte'; return; } if (await F.submit(b, F.$('#areas .error'), () => F.putProfile({ areas: { [B.key]: null } }, 'Es gelten wieder die Richtwerte'))) F.closeSheet(); },
};
export function init(tools) {
  F = tools; F.forms.areas = saveAreas;
  document.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (b && !b.disabled) act[b.dataset.z]?.(b); });
  document.addEventListener('input', e => {
    const t = e.target, d = t.dataset; if (!t.closest('#areas')) return;
    if (d.zc) { B[d.zc] = t.value; drawCalc(); F.$(`#acalc [data-zc=${d.zc}]`).focus({ preventScroll: true }); return; } // wirkt erst mit „Berechnen“
    touched();
    if (d.zp) { // Schwellenwert geändert: berechnete Bereiche laufen gleich mit
      B.perf[d.zp] = t.value; const l = B.pct && limits(B.pct.slice(1), B.used);
      if (l) { B.rows.forEach((r, i) => { r.from = show(l[i].from, B.key); r.to = show(l[i].to, B.key); }); draw(); }
      return;
    }
    if (d.zl) { const r = B.rows[+d.zl]; B.auto = false; r.extra = t.value === 'x'; if (r.extra) fixed(); else r.level = +t.value; levels(); F.$(`#alist [data-zl="${d.zl}"]`).focus({ preventScroll: true }); return; }
    if (!d.zf) return;
    B.rows[+t.closest('[data-i]').dataset.i][d.zf] = t.value;
    if (d.zf !== 'name') { fixed(); sort(); }
    levels();
  });
}
