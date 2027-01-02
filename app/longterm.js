// Fortschritt (Analyse, Bereich Woche): Zeiträume im Vergleich, vom Nutzer nach dem Vorbild einer anderen App gewünscht. Rechnet der Server bei jedem Öffnen neu, die App speichert nichts davon.
let F, data = null, seen = new Map(), turn = 0;
let view = { range: 'q', end: '', from: '', to: '' }, metric = 'dur', vital = 'sleep', sport = '', pick = null, custom = false, all = false, stamp = 0;
const opened = new Set(); // aufgeklappte Tabellen, nach ihrer Überschrift

// Reihenfolge im Balken von unten nach oben. Schwimmen und Multisport stehen auseinander, weil ihre Farben ähnlich sind.
const ORDER = ['ride', 'multi', 'run', 'swim', 'strength', 'other'], LIST = ['ride', 'run', 'swim', 'strength', 'multi', 'other'];
const NAMES = { swim: 'Schwimmen', ride: 'Rad', run: 'Laufen', multi: 'Multisport', strength: 'Kraft', other: 'Sonstiges' }, SYMBOL = { swim: 'swim', ride: 'bike', run: 'run', strength: 'lift', multi: 'cup', other: 'pulse' };
const RANGES = [['w', 'W', 'Woche'], ['m', 'M', 'Monat'], ['q', '3M', 'Drei Monate'], ['y', 'J', 'Jahr']], METRICS = [['dur', 'Zeit'], ['load', 'Belastung'], ['dist', 'Distanz']], VITALS = [['sleep', 'Schlaf'], ['hrv', 'HRV'], ['rhr', 'Ruhepuls'], ['kg', 'Gewicht']];
const PER = { day: 'je Tag', week: 'je Woche', month: 'je Monat' }, THAN = { w: 'zur Vorwoche', m: 'zum Vormonat', q: 'zu den drei Monaten davor', y: 'zum Vorjahr', c: 'zum gleich langen Zeitraum davor' };
const H = 3600, kmNum = m => F.num(m / 1000, m > 0 && m < 10000 ? 1 : 0), ZERO = { n: 0, dur: 0, dist: 0, load: 0 };
const show = (v, k) => (v === null || v === undefined ? '–' : k === 'dist' ? `${kmNum(v)} km` : k === 'load' ? `${F.num(v)} Punkte` : k === 'kg' ? `${F.num(v, 1)} kg` : k === 'hrv' ? `${F.num(v)} ms` : k === 'n' || k === 'rhr' ? F.num(v) : `${F.dur(v)} h`);
const diff = (v, k) => (v === 0 ? 'gleich' : `${v > 0 ? '+' : '−'}${show(Math.abs(v), k)}`);
const day = (d, year = false) => F.dayText(d, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const period = (a, b, year = false) => (a === b ? day(a, year) : `${day(a, year && a.slice(0, 4) !== b.slice(0, 4))} bis ${day(b, year)}`);
const partName = p => (data.unit === 'month' ? F.dayText(p.from, { month: 'long', year: 'numeric' }) : data.unit === 'day' ? F.dayText(p.from, { weekday: 'short', day: 'numeric', month: 'short' }) : period(p.from, p.to));
const seg = (name, list, cur, label, two) => `<div class="seg ${two ? 'two' : ''}" role="group" aria-label="${label}">${list.map(([k, t, long]) => `<button data-l="${name}" data-v="${k}" aria-pressed="${k === cur}"${long ? ` aria-label="${long}"` : ''}>${t}</button>`).join('')}</div>`;

// ---------- Diagramme ----------
const W = { w: 340, h: 176, l: 2, r: 40, t: 10, b: 148 };
function ticks(values, k) {
  const steps = k === 'sleep' ? [900, 1800, H, 2 * H] : k === 'dur' ? [H / 2, H, 2 * H, 5 * H, 10 * H, 20 * H, 50 * H] : k === 'dist' ? [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].map(x => x * 1000) : [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
  const zero = ['dur', 'load', 'dist'].includes(k), least = { sleep: H, hrv: 10, rhr: 6, kg: 3 }[k] || 0, spread = zero ? 0 : Math.max(0, least - (Math.max(...values) - Math.min(...values))) / 2, lo = zero ? 0 : Math.min(...values) - spread, hi = Math.max(...values) + spread, step = steps.find(s => (hi - lo) / s <= 3) || Math.ceil((hi - lo) / 3 / steps.at(-1)) * steps.at(-1);
  const from = Math.floor(lo / step) * step, to = Math.max(from + step, Math.ceil(hi / step) * step);
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
}
const slot = () => (W.w - W.l - W.r) / data.parts.length, mid = i => W.l + slot() * (i + .5);
// Beschriftung unten: Wochentage, Tage oder Monate, nie so dicht, dass sie sich berühren.
function labels() {
  const n = data.parts.length, text = (i, t, on) => `<text x="${mid(i).toFixed(1)}" y="${W.h - 8}" text-anchor="middle"${on ? ' class="on"' : ''}>${t}</text>`;
  if (data.unit === 'day' && n <= 7) return data.parts.map((p, i) => text(i, F.dayText(p.from, { weekday: 'short' }), i === pick)).join('');
  if (data.unit === 'day') return data.parts.map((p, i) => (i % 7 === 0 ? text(i, data.range === 'm' ? i + 1 : F.dayText(p.from, { day: 'numeric', month: 'numeric' })) : '')).join('');
  if (data.unit === 'month') { const every = Math.ceil(n / 13); return data.parts.map((p, i) => (i % every === 0 ? text(i, F.dayText(p.from, { month: 'narrow' }), i === pick) : '')).join(''); }
  let last = -9; const gap = Math.ceil(34 / slot()), starts = data.parts.map((p, i) => [i, p]).filter(([i, p]) => i === 0 || p.from.slice(0, 7) !== data.parts[i - 1].from.slice(0, 7));
  return starts.map(([i, p], k) => { if (i - last < gap || (k === 0 && starts[1] && starts[1][0] < gap)) return ''; last = i; return `<text x="${(W.l + slot() * i + 3).toFixed(1)}" y="${W.h - 8}">${F.dayText(p.from, { month: 'short' })}</text>`; }).join('');
}
function frame(kind, g, y, inner, aria, axis) {
  return `<svg class="longs" viewBox="0 0 ${W.w} ${W.h}" data-lchart="${kind}" role="img" aria-label="${aria}. Alle Werte stehen unten in der Tabelle.">${g.map(n => `<line class="grid" x1="${W.l}" x2="${W.w - W.r}" y1="${y(n)}" y2="${y(n)}"/><text x="${W.w}" y="${y(n) + 4}" text-anchor="end">${axis(n)}</text>`).join('')}${pick === null ? '' : `<rect class="slot" x="${W.l + slot() * pick}" y="${W.t}" width="${slot()}" height="${W.b - W.t}"/>`}${inner}${labels()}</svg>`;
}
const scale = g => n => W.b - (n - g[0]) / (g.at(-1) - g[0]) * (W.b - W.t);
function bars() {
  const keys = sport ? [sport] : ORDER, sum = p => keys.reduce((s, k) => s + (p.sports[k]?.[metric] || 0), 0), g = ticks(data.parts.map(sum), metric), y = scale(g), wide = Math.min(24, slot() * .7);
  const inner = data.parts.map((p, i) => {
    const used = keys.filter(k => p.sports[k]?.[metric] > 0), x = mid(i) - wide / 2; let base = 0;
    return used.map((k, n) => {
      const low = y(base) - (n ? 1.5 : 0); base += p.sports[k][metric]; const h = Math.max(1, low - y(base)), r = n === used.length - 1 ? Math.min(4, h, wide / 2) : 0;
      return `<path class="mbar s-${k}" d="M${x.toFixed(1)} ${low.toFixed(1)}v${-(h - r).toFixed(1)}q0 ${-r} ${r} ${-r}h${(wide - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}v${(h - r).toFixed(1)}z"/>`;
    }).join('');
  }).join('');
  return frame('bars', g, y, inner, `${METRICS.find(([k]) => k === metric)[1]} ${PER[data.unit]}, zusammen ${show((sport ? data.sports[sport] : data.total)?.[metric] || 0, metric)}`, n => (metric === 'dur' ? F.num(n / H, n % H ? 1 : 0) : metric === 'dist' ? F.num(n / 1000) : F.num(n)));
}
function curve() {
  const v = data.parts.map(p => p.rest[vital]), real = v.filter(n => n !== null); if (!real.length) return `<p class="soft">Für diesen Zeitraum gibt es ${vital === 'kg' ? 'kein Gewicht' : 'zu wenige gemessene Nächte'}.</p>`;
  const g = ticks(real, vital), y = scale(g), r = v.length > 20 ? 2.5 : 4; let open = false;
  const line = v.map((n, i) => { if (n === null) { open = false; return ''; } const c = `${open ? 'L' : 'M'}${mid(i).toFixed(1)} ${y(n).toFixed(1)}`; open = true; return c; }).join('');
  return frame('line', g, y, `<path class="line s-ride" d="${line}"/>${v.map((n, i) => (n === null ? '' : `<circle class="pt s-ride${i === pick ? ' on' : ''}" cx="${mid(i).toFixed(1)}" cy="${y(n).toFixed(1)}" r="${i === pick ? 6 : r}"/>`)).join('')}`, `${VITALS.find(([k]) => k === vital)[1]} ${PER[data.unit]}`, n => (vital === 'sleep' ? F.dur(n) : F.num(n)));
}

// ---------- Ältere Daten von Garmin ----------
let old = null, year = '', timer = 0;
const clock = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const WHY = { key: 'Garmin lehnt den Zugang gerade ab.', other: 'Garmin antwortet gerade nicht.' };
function drawOlder() {
  const el = F.$('#lolder'); if (!el) return;
  const o = old || data.older, title = '<h2>Ältere Daten von Garmin</h2>', from = o.at ? day(o.at, true) : '', gaps = o.gaps ? '<p class="soft small">Einzelne Werte hat Garmin nicht geliefert. Sie fehlen in der Auswertung.</p>' : '';
  if (o.state === 'run') {
    el.innerHTML = `${title}<div class="bar" role="progressbar" aria-label="Ältere Daten laden" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${o.pct}"><i style="width:${o.pct}%"></i></div><p role="status">${o.error ? `${o.error === 'rate' ? 'Garmin bremst die Abfragen.' : WHY.other} Weiter geht es von selbst gegen ${clock(o.next)} Uhr.` : `Geladen bis zurück zum ${from}.`}</p><p class="soft small">Ziel ist der ${day(o.goal, true)}. Du kannst die App schließen, dein Server lädt weiter.</p>${gaps}<button class="btn" data-l="older" data-v="stop">Anhalten</button>`;
    return;
  }
  if (!o.options.length) { el.innerHTML = `${title}<p class="soft">${o.at ? `Alles geladen, was die App nachladen kann, bis zurück zum ${from}.` : 'Das geht, sobald der erste Abruf von Garmin fertig ist.'}</p>${gaps}`; return; }
  if (!o.options.includes(year)) year = o.state === 'stop' && o.options.includes(o.goal) ? o.goal : o.options[0];
  el.innerHTML = `${title}${o.state === 'stop' ? `<p>${o.error ? WHY[o.error] || WHY.other : 'Angehalten.'} Geladen bis zurück zum ${from}.</p>` : o.state === 'done' ? `<p>Fertig. Geladen bis zurück zum ${from}.</p>` : '<p class="soft">Beim Einrichten hat die App nur die letzten 120 Tage geladen. Hier holst du frühere Trainings, Schlaf, HRV und Ruhepuls nach. Sie werden dauerhaft auf deinem Server gespeichert.</p>'}${gaps}
    ${o.options.length > 1 ? `<p class="small"><b>Laden ab Januar</b></p>${seg('year', o.options.map(g => [g, g.slice(0, 4)]), year, 'Laden ab Januar')}` : ''}<p class="soft small">Dauert etwa fünf Minuten je Jahr, in kleinen Schritten, damit Garmin die Abfragen nicht sperrt.</p>${F.ERR}<button class="btn main" data-l="older" data-v="start">Ab Januar ${year.slice(0, 4)} laden</button>`;
}
// Solange der Server lädt, alle zehn Sekunden nachsehen.
function poll() {
  clearTimeout(timer); if ((old || data?.older)?.state !== 'run') return;
  timer = setTimeout(async () => {
    if (!F.$('#lolder')) return;
    if (!document.hidden) try { setOlder(await F.api('GET', '/v1/older')); return; } catch { /* später noch einmal */ }
    poll();
  }, 10000);
}
function setOlder(o) {
  if (!data) return;
  const was = old || data.older, moved = o.at !== was.at; old = o; if (moved) seen.clear();
  if (was.state === 'run' && o.state !== 'run' && !custom) { load(); return; }
  drawOlder(); poll();
}
async function older(v) {
  const el = F.$('#lolder'); el.querySelectorAll('button').forEach(b => { b.disabled = true; });
  try { setOlder(await F.api('POST', '/v1/older', v === 'stop' ? { stop: true } : { goal: year })); }
  catch (e) { drawOlder(); const err = F.$('#lolder .error'); if (err) err.textContent = e.message; }
  F.$('#lolder [data-l=older]')?.focus({ preventScroll: true });
}

// ---------- Seite ----------
const kpi = (label, v, k, old) => { const t = show(v, k).replace(' Punkte', ''), [, n, u = ''] = /^(\S+)(?: (.+))?$/.exec(t); return `<div><span>${label}</span><b>${n}${u ? `<small> ${u}</small>` : ''}</b>${old === undefined || old === null || v === null ? '' : `<span>${diff(v - old, k).replace(' Punkte', '')}</span>`}</div>`; };
function readout() {
  if (pick === null) return `<p class="soft small" data-lread>${{ dur: 'Stunden', load: 'Belastung', dist: 'Kilometer' }[metric]} ${PER[data.unit]}. Tippe auf einen Balken.</p>`;
  const p = data.parts[pick], keys = (sport ? [sport] : LIST).filter(k => p.sports[k]?.[metric] > 0), sum = keys.reduce((s, k) => s + p.sports[k][metric], 0);
  return `<p class="small" data-lread><b>${partName(p)}: ${show(sum, metric)}</b>${!sport && keys.length > 1 ? `<br><span class="soft">${keys.map(k => `${NAMES[k]} ${show(p.sports[k][metric], metric)}`).join(', ')}</span>` : ''}</p>`;
}
const badge = k => `<i class="sbadge s-${k}">${F.icon(SYMBOL[k])}</i>`;
const facts = (s, k) => [s.dist ? show(s.dist, 'dist') : '', show(s.dur, 'dur'), metric === 'load' ? show(s.load, 'load') : ''].filter(Boolean).join(' · ');
function training() {
  const now = sport ? data.sports[sport] || ZERO : data.total, b = data.before, old = !b?.train ? null : sport ? (sport === 'strength' && !b.strength ? null : b.sports[sport] || ZERO) : b.total;
  const rows = LIST.filter(k => data.sports[k]), units = sport ? data.units.filter(u => u.sport === sport) : [], shown = all ? units : units.slice(0, 10);
  const third = metric === 'load' ? ['Belastung', 'load'] : ['Distanz', 'dist'];
  return `<section class="card stack">${sport ? '<button class="link back" data-l="sport" data-v="">‹ Alle Sportarten</button>' : ''}<h2 class="${sport ? 'withbadge' : ''}">${sport ? badge(sport) + NAMES[sport] : 'Training'}</h2>${seg('metric', METRICS, metric, 'Was zeigen')}
    <div class="lkpis">${kpi('Zeit', now.dur, 'dur', old?.dur)}${kpi('Einheiten', now.n, 'n', old?.n)}${kpi(third[0], now[third[1]], third[1], old?.[third[1]])}</div>
    ${old ? `<p class="soft small">Klein darunter: Veränderung ${THAN[data.range]}${data.running ? ', beide bis zum selben Tag' : ''}.</p>` : ''}
    ${now.dur ? `<div class="chart">${readout()}${bars()}</div>` : '<p class="soft">In diesem Zeitraum gibt es keine Einheiten.</p>'}
    ${metric === 'load' ? '<p class="soft small">Belastung: Minuten mal Pulszone. Ohne Puls ist sie geschätzt.</p>' : ''}
    ${sport ? `<div>${shown.map(u => { const inner = `<span class="names">${F.esc(u.name || NAMES[u.sport])}<br><span class="soft small">${day(u.date, true)}</span></span><span class="right">${show(u.dur, 'dur')}${u.dist ? `<br><span class="soft small">${show(u.dist, 'dist')}</span>` : ''}</span>`; return F.findUnit(u.id) ? `<button class="exrow" data-unit="${F.esc(u.id)}">${inner}</button>` : `<div class="exrow">${inner}</div>`; }).join('')}</div>${units.length > shown.length ? `<button class="btn" data-l="all">Alle ${units.length} Einheiten zeigen</button>` : ''}`
    : `<div>${rows.map(k => { const s = data.sports[k]; return `<button class="exrow lrow" data-l="sport" data-v="${k}">${badge(k)}<span class="names">${NAMES[k]}${s.n ? ` <span class="soft">${F.num(s.n)}×</span>` : ''}<br><span class="soft small">${facts(s, k)}</span></span><i class="chev" aria-hidden="true"></i></button>`; }).join('')}</div>`}
    ${data.strength ? '' : '<p class="soft small">Krafteinheiten aus der App werden nach 400 Tagen gelöscht und fehlen hier zum Teil.</p>'}</section>`;
}
function recovery() {
  const withKg = data.parts.some(x => x.rest.kg), list = VITALS.filter(([k]) => k !== 'kg' || withKg), r = data.rest, b = data.before?.rest, p = pick === null ? null : data.parts[pick];
  if (vital === 'kg' && !withKg) vital = 'sleep';
  return `<section class="card stack"><h2>${withKg ? 'Erholung und Gewicht' : 'Erholung'} im Schnitt</h2>${seg('vital', list, vital, 'Welcher Wert', withKg)}<div class="lkpis ${withKg ? 'four' : ''}">${list.map(([k, t]) => kpi(t, r[k], k, b?.[k])).join('')}</div><div class="chart"><p class="small ${p ? '' : 'soft'}">${p ? `<b>${partName(p)}: ${show(p.rest[vital], vital)}</b>` : `${{ sleep: 'Stunden Schlaf', hrv: 'HRV in ms', rhr: 'Schläge pro Minute', kg: 'Gewicht in kg' }[vital]}${data.unit === 'day' ? (vital === 'kg' ? ' je Tag' : ' je Nacht') : `, Schnitt ${PER[data.unit]}`}`}</p>${curve()}</div></section>`;
}
function table() {
  const used = LIST.filter(k => data.sports[k]), rows = data.parts.filter(p => p.from <= data.today);
  return `<details><summary>Werte als Tabelle</summary><div class="scroll" tabindex="0"><table><tr><th>Zeitraum</th><th>Gesamt</th>${used.map(k => `<th>${NAMES[k]}</th>`).join('')}<th>Distanz</th><th>Belastung</th>${VITALS.map(([, t]) => `<th>${t}</th>`).join('')}</tr>${rows.map(p => { const sum = k => Object.values(p.sports).reduce((s, x) => s + x[k], 0); return `<tr><td>${partName(p)}</td><td>${show(sum('dur'), 'dur')}</td>${used.map(k => `<td>${p.sports[k] ? show(p.sports[k].dur, 'dur') : '–'}</td>`).join('')}<td>${show(sum('dist'), 'dist')}</td><td>${F.num(sum('load'))}</td>${VITALS.map(([k]) => `<td>${show(p.rest[k], k)}</td>`).join('')}</tr>`; }).join('')}</table></div></details>`;
}
function head() {
  const own = view.range === 'c', arrow = (to, label, cls) => `<button class="icon larrow ${cls}" data-l="go" data-v="${to || ''}" aria-label="${label}" ${to ? '' : 'disabled'}>${F.icon('back')}</button>`;
  return `<div class="lhead">${arrow(data?.prev, 'Zeitraum davor', '')}<div class="seg" role="group" aria-label="Zeitraum">${RANGES.map(([k, t, long]) => `<button data-l="range" data-v="${k}" aria-pressed="${k === view.range}" aria-label="${long}">${t}</button>`).join('')}<button data-l="custom" aria-pressed="${own}" aria-expanded="${custom}" aria-label="Eigener Zeitraum">${F.icon('cal')}</button></div>${arrow(data?.next, 'Zeitraum danach', 'fwd')}</div>
    ${custom ? `<form id="lrange" class="card stack" novalidate><div class="pair"><label class="field">Von<input name="from" type="date" value="${view.from || data?.from || ''}" max="${F.today()}"></label><label class="field">Bis<input name="to" type="date" value="${view.to || data?.to || ''}" max="${F.today()}"></label></div>${F.ERR}<button class="btn main">Anzeigen</button></form>` : ''}`;
}
// Kopf, dann Training, Erholung, Tabelle und ältere Daten.
function draw(focus = '') {
  const el = F.$('#longterm'); if (!el) return;
  const top = F.$('#ltop'), body = F.$('#lbody'); el.removeAttribute('aria-busy'); if (pick >= data.parts.length) pick = null;
  if (data.empty) { body.innerHTML = F.balance(); top.innerHTML = `<p class="soft">Noch keine Daten. ${F.member?.() ? 'Mit den ersten Trainings' : 'Nach dem ersten Abruf von Garmin'} siehst du hier deinen Fortschritt.</p>`; return; }
  top.innerHTML = `<p class="soft">${period(data.from, data.to, true)}</p>${head()}${data.since ? `<p class="banner info">Daten gibt es erst ab ${day(data.since, true)}.</p>` : !data.first || data.first > data.to ? '<p class="banner info">Für diesen Zeitraum gibt es noch keine Daten von der Uhr.</p>' : ''}`;
  body.innerHTML = `${training()}${recovery()}${F.balance()}<section class="card">${table()}</section><section class="card stack" id="lolder"></section>`;
  drawOlder(); poll();
  body.querySelectorAll('details').forEach(d => { d.open = opened.has(d.firstChild.textContent); });
  if (focus) el.querySelector(focus)?.focus({ preventScroll: true });
}
const path = () => `/v1/progress?range=${view.range}${view.range === 'c' ? `&from=${view.from}&to=${view.to}` : view.end ? `&day=${view.end}` : ''}`;
// quiet: im Hintergrund auffrischen, Auswahl und alte Anzeige bleiben.
async function load(focus = '', quiet = false) {
  const el = F.$('#longterm'), key = path(), my = ++turn; if (!el) return; if (!quiet) { pick = null; all = false; el.setAttribute('aria-busy', 'true'); }
  try { const known = seen.get(key), r = known || await F.api('GET', key); if (my !== turn) return; seen.set(key, r); data = r; if (!known && r.older.now >= (old?.now || 0)) old = r.older; draw(focus); }
  catch (e) {
    if (my !== turn || !F.$('#longterm') || (quiet && data)) return;
    F.$('#longterm').removeAttribute('aria-busy'); data = null; F.$('#lbody').innerHTML = F.balance();
    F.$('#ltop').innerHTML = `<p class="soft">Der Fortschritt lässt sich gerade nicht laden. ${F.esc(e.message)}</p><button class="btn" data-l="again">Noch einmal versuchen</button>`;
  }
}
// Nach jedem Neuzeichnen der App. Neu geladen wird nur, wenn die App neue Werte hat.
export function mount() {
  if (!F.$('#longterm')) return;
  if (F.stamp() !== stamp) { stamp = F.stamp(); seen.clear(); if (data) draw(); load('', !!data); } else if (data) draw(); else load();
}
export function reset() { data = null; old = null; year = ''; stamp = 0; seen.clear(); sport = ''; custom = false; pick = null; turn++; view = { range: 'q', end: '', from: '', to: '' }; if (F.$('#longterm')) mount(); }
const act = {
  older: v => older(v), year: v => { year = v; drawOlder(); F.$(`#lolder [data-v="${v}"]`)?.focus({ preventScroll: true }); },
  again: () => load(), all: () => { all = true; draw(); }, custom: () => { custom = !custom; draw('[data-l=custom]'); },
  range: v => { view = { ...view, range: v, end: '' }; custom = false; load(`[data-l=range][data-v=${v}]`); },
  go: (v, b) => { view = { ...view, end: v }; load(`.larrow${b.classList.contains('fwd') ? '.fwd' : ':not(.fwd)'}`); },
  metric: v => { metric = v; draw(`[data-l=metric][data-v=${v}]`); }, vital: v => { vital = v; draw(`[data-l=vital][data-v=${v}]`); },
  sport: v => { const old = sport; sport = v; all = false; draw(v ? '.back' : `.lrow[data-v=${old}]`); },
};
export function init(tools) {
  F = tools;
  F.forms.lrange = f => {
    const from = f.from.value, to = f.to.value, err = f.querySelector('.error'), ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= F.today();
    if (!ok(from) || !ok(to) || from > to) { err.textContent = 'Bitte wähle zwei Tage bis heute, den früheren zuerst.'; return; }
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 730) { err.textContent = 'Bitte wähle höchstens zwei Jahre.'; return; }
    view = { range: 'c', end: '', from, to }; custom = false; load('[data-l=custom]');
  };
  document.addEventListener('toggle', e => { if (e.target.closest?.('#lbody')) opened[e.target.open ? 'add' : 'delete'](e.target.firstChild.textContent); }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-l]'); if (b) { if (!b.disabled) act[b.dataset.l](b.dataset.v, b); return; }
    const svg = e.target.closest('[data-lchart]'); if (!svg) return;
    const box = svg.getBoundingClientRect(), i = Math.floor(((e.clientX - box.left) / box.width * W.w - W.l) / slot()), n = Math.max(0, Math.min(data.parts.length - 1, i));
    pick = n === pick ? null : n; draw();
  });
}
