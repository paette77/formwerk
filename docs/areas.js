// Eigene Trainingsbereiche (seit 1.27): Seite „Mehr“ → „Trainingsbereiche“ und das Fenster zum Anlegen.
// Die Vorschau rechnet hier, geprüft und verbindlich gerechnet wird im Server (worker/src/profile.js).
let F; // Hilfen aus app.js
let B = null; // was gerade bearbeitet wird: { key, name, basis, rows: [{ name, from, level }], dirty, sure }, from als Text aus dem Feld
const MAX = 10, esc = v => F.esc(v);

// thr: So heißt die Schwelle. abs: So heißen feste Werte. std: Beginn von Zone 2 bis 5 in Prozent, passend zu den Richtwerten des Servers (Pace als Tempo, CSS bei 1:40).
const SCALES = {
  ftp: { label: 'Rad nach Leistung', thr: 'FTP', abs: 'Watt', unit: ' W', std: [56, 76, 91, 106] },
  lthrRide: { label: 'Rad nach Puls', thr: 'Schwellenpuls', abs: 'Schläge', unit: '', hr: true, std: [81, 90, 94, 100] },
  runPace: { label: 'Laufen nach Pace', thr: 'Schwellentempo', abs: 'min/km', unit: ' min/km', pace: true, std: [77.5, 87.7, 94.3, 101] },
  lthrRun: { label: 'Laufen nach Puls', thr: 'Schwellenpuls', abs: 'Schläge', unit: '', hr: true, std: [85, 90, 95, 100] },
  css: { label: 'Schwimmen nach Pace', thr: 'CSS-Tempo', abs: 'min/100 m', unit: ' min/100 m', pace: true, std: [89.3, 94.3, 98, 103.1] },
};
const NAMES = ['Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Sehr hart'];
const make = (names, levels) => starts => names.map((name, i) => ({ name, from: i ? starts[i - 1] : null, level: levels[i] }));
const five = make(NAMES, [1, 2, 3, 4, 5]), german = make(['KB', 'GA1', 'GA2', 'EB', 'SB'], [1, 2, 3, 4, 5]), three = make(['Locker', 'Mittel', 'Hart'], [2, 3, 5]);
const coggan = make(['Regeneration', 'Grundlage', 'Tempo', 'Schwelle', 'VO2max', 'Anaerob', 'Sprint'], [1, 2, 3, 4, 5, 5, 5]), friel = make(['Erholung', 'Grundlage', 'Tempo', 'Unter der Schwelle', 'Schwelle (5a)', 'VO2max (5b)', 'Anaerob (5c)'], [1, 2, 3, 4, 5, 5, 5]);
const FRIEL = { lthrRide: [81, 90, 94, 100, 103, 107], lthrRun: [85, 90, 95, 100, 103, 107], runPace: [77.5, 87.7, 94.3, 100, 103.1, 111.1] };
// Vorlagen als Ausgangspunkt. Alle Grenzen sind Richtwerte und lassen sich ändern.
function templates(key) {
  const c = SCALES[key], t = (id, label, name, rows, basis = 'thr') => ({ id, label, name, basis, rows });
  return [
    t('five', '5 Bereiche', '5 Bereiche', five(c.std)), t('three', '3 Bereiche', '3 Bereiche', three([c.std[1], 100])), t('german', 'KB, GA1, GA2, EB, SB', 'GA-Bereiche', german(c.std)),
    ...(key === 'ftp' ? [t('coggan', '7 nach Coggan', 'Coggan', coggan([56, 76, 91, 106, 121, 151]))] : []), ...(FRIEL[key] ? [t('friel', '7 nach Friel', 'Friel', friel(FRIEL[key]))] : []),
    ...(c.hr ? [t('max', '5 nach Maximalpuls', 'Maximalpuls', five([60, 70, 80, 90]), 'max')] : []),
  ];
}

// ---------- Rechnen für die Vorschau ----------
const perf = () => F.S.data.profile?.perf || {};
const baseOf = (key, basis) => (basis === 'abs' ? 1 : basis === 'max' ? perf().hrMax : perf()[key]) || null;
const isTime = (key, basis) => basis === 'abs' && !!SCALES[key].pace;
const show = (v, key, basis) => (v === null || v === undefined ? '' : isTime(key, basis) ? F.mss(v) : String(v).replace('.', ','));
function read(text, key, basis) {
  const t = String(text).trim();
  if (isTime(key, basis)) { const m = /^(\d{1,2}):([0-5]\d)$/.exec(t); return m ? m[1] * 60 + +m[2] : NaN; }
  return F.decimal(t);
}
const toValue = (v, key, basis) => { const b = baseOf(key, basis); return !b || Number.isNaN(v) ? NaN : basis === 'abs' ? v : Math.round(SCALES[key].pace ? b * 100 / v : b * v / 100); };
const toPercent = (v, key, basis) => { const b = baseOf(key, basis); return b ? Math.round((SCALES[key].pace ? b / v : v / b) * 1000) / 10 : NaN; };
function preview(i) {
  const at = k => (k > 0 && k < B.rows.length ? toValue(read(B.rows[k].from, B.key, B.basis), B.key, B.basis) : null), from = at(i), next = at(i + 1);
  if (Number.isNaN(from) || Number.isNaN(next) || (from === null && next === null)) return '';
  return `Bei dir ${F.span(B.key, { from, to: next === null ? null : next + (SCALES[B.key].pace ? 1 : -1) })}${SCALES[B.key].unit}`;
}

// ---------- Seite ----------
const line = (key, unit) => (r, i) => `<div class="row"><span class="names">${i + 1} ${esc(r.name)}</span><span class="soft small nowrap">${F.span(key, r)}${unit}</span></div>`;
export function view() {
  const zones = F.S.data.zones || [], own = F.S.data.profile?.areas || {}, max = zones.find(z => z.key === 'hrMax');
  const cards = Object.entries(SCALES).map(([key, c]) => {
    const g = zones.find(z => z.key === key), mine = own[key], rows = g?.own?.rows || g?.rows;
    const state = mine ? `Eigene Bereiche${mine.name ? `: ${esc(mine.name)}` : ''}` : g ? 'Richtwerte der App' : 'Noch keine Bereiche';
    return F.card(`<div class="stack"><div><h2>${c.label}</h2><p class="soft small names">${state}</p></div>${rows ? `<div class="stack tight">${rows.map(line(key, c.unit)).join('')}</div>` : `<p class="soft small">${mine ? `Für die Umrechnung fehlt ${mine.basis === 'max' ? 'dein Maximalpuls' : `der Wert „${c.thr}“`}.` : `Trag „${c.thr}“ bei den Leistungswerten ein oder leg die Bereiche mit festen Werten an.`}</p>`}
      <button class="btn" data-z="edit" data-key="${key}">${mine ? 'Bereiche ändern' : 'Eigene Bereiche anlegen'}</button></div>`);
  }).join('');
  return F.card(`<div class="stack"><p>Leg für jede Sportart deine eigenen Bereiche an: Anzahl, Namen und Grenzen. Ohne eigene Bereiche gelten die Richtwerte der App.</p><button class="btn" data-profile="perf">Leistungswerte ändern</button></div>`, 'wide')
    + cards + (max ? F.card(`<div class="stack"><div><h2>${esc(max.label)}</h2><p class="soft small">Gilt, solange kein Schwellenpuls und keine eigenen Pulsbereiche eingetragen sind.</p></div><div class="stack tight">${max.rows.map(line('hrMax', '')).join('')}</div></div>`) : '');
}

// ---------- Fenster ----------
const LEVELS = NAMES.map((n, i) => [i + 1, `${i + 1} ${n}`]);
function fill(t) { Object.assign(B, { name: t.name, basis: t.basis, rows: t.rows.map(r => ({ ...r, from: show(r.from, B.key, t.basis) })) }); }
function edit(key) {
  const mine = F.S.data.profile?.areas?.[key], hrOnly = SCALES[key].hr && !perf()[key] && perf().hrMax;
  B = { key, dirty: false, sure: false, had: !!mine };
  fill(mine || { ...templates(key).find(t => t.id === (hrOnly ? 'max' : 'five')), name: '' });
  F.openSheet(SCALES[key].label, `<form id="areas" class="stack"><fieldset><legend>Vorlage</legend><div class="chips">${templates(key).map(t => `<button type="button" class="chip" data-z="template" data-id="${t.id}">${t.label}</button>`).join('')}</div><p class="soft small">Eine Vorlage füllt alles aus, danach kannst du jeden Wert ändern. Die Grenzen sind Richtwerte, keine Messung.</p></fieldset>
    <div id="arows" class="stack"></div>
    <details><summary>Wozu die Stufe?</summary><p class="soft small">Die App rechnet mit fünf Stufen von „Locker“ bis „Sehr hart“, egal wie viele Bereiche du hast. Danach zählen Belastung und 80:20: Stufe 1 und 2 sind locker, 3 bis 5 intensiv. Auch der KI-Plan arbeitet mit diesen Stufen, die App übersetzt sie in deine Bereiche. Änderst du Stufen oder Grenzen, rechnet die App auch vergangene Einheiten neu.</p></details>
    <div class="foot">${F.ERR}<button class="btn main">Speichern</button>${mine ? '<button type="button" class="btn t-red" data-z="reset">Zurück zu den Richtwerten</button>' : ''}</div></form>`);
  draw();
}
function draw() {
  const c = SCALES[B.key], abs = B.basis === 'abs', bases = [['thr', `% ${c.thr}`], ...(c.hr ? [['max', '% Maximalpuls']] : []), ['abs', c.abs]], ref = baseOf(B.key, B.basis);
  const hint = abs ? (c.pace ? 'Zum Beispiel 5:30. Kleiner ist schneller.' : '') : !ref ? `${B.basis === 'max' ? 'Dein Maximalpuls' : `Der Wert „${c.thr}“`} fehlt noch bei den Leistungswerten. Ohne ihn kann die App die Bereiche nicht umrechnen. Nimm sonst feste Werte.` : `100 % ist ${F.span(B.basis === 'max' ? 'hrMax' : B.key, { from: ref, to: ref })}${c.unit}.${c.pace ? ' Mehr Prozent ist schneller.' : ''}`;
  F.$('#arows').innerHTML = `<label class="field">Name (freiwillig)<input data-zf="title" type="text" maxlength="40" autocomplete="off" placeholder="z. B. Leistungstest Frühjahr" value="${esc(B.name)}"></label>
    <fieldset><legend>Grenzen in</legend><div class="chips" role="group">${bases.map(([k, l]) => `<button type="button" class="chip" data-z="basis" data-id="${k}" aria-pressed="${B.basis === k}">${l}</button>`).join('')}</div>${hint ? `<p class="soft small">${hint}</p>` : ''}</fieldset>
    ${B.rows.map((r, i) => `<section class="box stack area l${r.level}" data-i="${i}" aria-label="Bereich ${i + 1}"><div class="row"><h3>Bereich ${i + 1}</h3><span class="soft small" data-zrange>${preview(i)}</span></div>
      <label class="field">Name<input data-zf="name" type="text" maxlength="30" autocomplete="off" value="${esc(r.name)}"></label>
      <div class="pair">${i ? `<label class="field">Beginnt bei${abs ? '' : ' %'}<input data-zf="from" type="text" inputmode="${isTime(B.key, B.basis) ? 'text' : 'decimal'}" autocomplete="off" value="${esc(r.from)}"></label>` : '<div class="field">Beginn<p class="soft small">Offen, alles unter Bereich 2</p></div>'}
      <label class="field">Stufe<select data-zf="level">${LEVELS.map(([v, l]) => `<option value="${v}" ${v === +r.level ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="pair">${B.rows.length < MAX ? `<button type="button" class="btn small" data-z="insert" data-i="${i}">Danach einfügen</button>` : ''}${B.rows.length > 2 ? `<button type="button" class="btn small t-red" data-z="drop" data-i="${i}">Löschen</button>` : ''}</div></section>`).join('')}`;
}
const touched = () => { B.dirty = true; B.sure = false; F.$('#areas .error').textContent = ''; };
// Verhindert, dass ein Tipp daneben die Arbeit verwirft. Beim zweiten Mal schließt das Fenster.
export function guard() {
  if (!F.$('#areas') || !B?.dirty || B.sure) return false;
  B.sure = true; F.$('#areas .error').textContent = 'Noch nicht gespeichert. Schließe das Fenster noch einmal, um alles zu verwerfen.';
  return true;
}
const send = async (value, message) => F.putProfile({ areas: { [B.key]: value } }, message);
async function saveAreas(f, btn) {
  const err = F.$('#areas .error'), values = B.rows.map((r, i) => (i ? read(r.from, B.key, B.basis) : null)), bad = values.findIndex(Number.isNaN);
  if (bad > 0) { err.textContent = `Bereich ${bad + 1}: Bitte den Beginn ${isTime(B.key, B.basis) ? 'so angeben: 5:30.' : 'als Zahl angeben.'}`; F.$(`#areas [data-i="${bad}"] [data-zf=from]`)?.focus(); return; }
  if (await F.submit(btn, err, () => send({ name: B.name, basis: B.basis, rows: B.rows.map((r, i) => ({ name: r.name, from: values[i], level: +r.level })) }, 'Gespeichert'))) F.closeSheet();
}
const act = {
  edit: b => edit(b.dataset.key),
  template: b => { fill(templates(B.key).find(t => t.id === b.dataset.id)); touched(); draw(); },
  // Umschalten rechnet die Grenzen um, soweit der Wert dafür da ist.
  basis: b => {
    const to = b.dataset.id; if (to === B.basis) return;
    for (const r of B.rows.slice(1)) { const v = toValue(read(r.from, B.key, B.basis), B.key, B.basis), n = to === 'abs' ? v : toPercent(v, B.key, to); r.from = Number.isFinite(n) ? show(n, B.key, to) : ''; }
    B.basis = to; touched(); draw(); F.$(`#areas [data-z=basis][data-id=${to}]`).focus({ preventScroll: true });
  },
  insert: b => { const i = +b.dataset.i; B.rows.splice(i + 1, 0, { name: '', from: '', level: B.rows[i].level }); touched(); draw(); F.$(`#areas [data-i="${i + 1}"] [data-zf=name]`).focus(); },
  drop: b => { B.rows.splice(+b.dataset.i, 1); B.rows[0].from = ''; touched(); draw(); },
  reset: async b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Eigene Bereiche wirklich löschen?'; return; } if (await F.submit(b, F.$('#areas .error'), () => send(null, 'Es gelten wieder die Richtwerte'))) F.closeSheet(); },
};
export function init(tools) {
  F = tools; F.forms.areas = saveAreas;
  document.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (b && !b.disabled) act[b.dataset.z]?.(b); });
  document.addEventListener('input', e => {
    const f = e.target.dataset.zf; if (!f || !e.target.closest('#areas')) return;
    touched(); if (f === 'title') { B.name = e.target.value; return; }
    const box = e.target.closest('[data-i]'), i = +box.dataset.i; B.rows[i][f] = e.target.value;
    if (f === 'level') box.className = `box stack area l${e.target.value}`;
    if (f === 'from') document.querySelectorAll('#areas [data-zrange]').forEach((x, k) => { x.textContent = preview(k); });
  });
}
