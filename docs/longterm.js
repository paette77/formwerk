// Langzeit (Analyse, Bereich Woche): Monate und Jahr im Vergleich. Rechnet der Server bei jedem Öffnen neu, die App speichert nichts davon.
let F, data = null, key = 'total', at = 0;
const LONG = ['swim', 'ride', 'run'], KEYS = [['Training', [['total', 'Gesamt'], ['swim', 'Schwimmen'], ['ride', 'Rad'], ['run', 'Laufen'], ['strength', 'Kraft']]], ['Erholung im Schnitt', [['sleep', 'Schlaf'], ['hrv', 'HRV'], ['rhr', 'Ruhepuls']]]];
const km = m => `${F.num(m / 1000, m < 10000 ? 1 : 0)} km`;
const isRest = k => ['sleep', 'hrv', 'rhr'].includes(k);
const valueOf = (m, k) => (isRest(k) ? m[k] : k === 'strength' ? m.strength : k === 'total' ? m.total.dur : m.sports[k].dur);
const show = (v, k) => (v === null ? '–' : k === 'strength' ? `${F.num(v)} ${v === 1 ? 'Einheit' : 'Einheiten'}` : k === 'hrv' ? `${F.num(v)} ms` : k === 'rhr' ? F.num(v) : `${F.dur(v)} h`);
const diff = (v, k) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${show(Math.abs(v), k)}`;
const name = (m, opt = { month: 'long', year: 'numeric' }) => F.dayText(m.month + '-01', opt);
const label = k => KEYS.flatMap(([, l]) => l).find(([x]) => x === k)[1];
const count = n => `${F.num(n)} ${n === 1 ? 'Einheit' : 'Einheiten'}`;

const H = 3600, W = { w: 340, h: 164, l: 38, r: 4, t: 8, b: 138 };
// Runde Schritte: Stunden, halbe und viertel Stunden beim Schlaf, sonst ganze Zahlen. Balken beginnen immer bei 0.
function ticks(values, k) {
  const steps = k === 'sleep' ? [900, 1800, H, 2 * H] : k === 'strength' || isRest(k) ? [1, 2, 5, 10, 20, 50, 100] : [H, 2 * H, 5 * H, 10 * H, 20 * H, 50 * H, 100 * H];
  const lo = isRest(k) ? Math.min(...values) : 0, hi = Math.max(...values), step = steps.find(s => (hi - lo) / s <= 3) || Math.ceil((hi - lo) / 3);
  const from = Math.floor(lo / step) * step, to = Math.max(from + step, Math.ceil(hi / step) * step);
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
}
const slot = () => (W.w - W.l - W.r) / data.months.length;
function chart() {
  const list = data.months, v = list.map(m => valueOf(m, key)), real = v.filter(x => x !== null);
  if (!real.length) return '<p class="soft">Dafür gibt es noch zu wenige Nächte. Ein Schnitt entsteht ab 10 Nächten im Monat.</p>';
  const g = ticks(real, key), lo = g[0], hi = g.at(-1), s = slot(), x = i => W.l + s * (i + .5), y = n => W.b - (n - lo) / (hi - lo) * (W.b - W.t), wide = Math.min(22, s * .66);
  const axis = n => (key === 'sleep' ? F.dur(n) : F.num(isRest(key) || key === 'strength' ? n : n / H));
  const bar = (n, i) => { const h = W.b - y(n), r = Math.min(4, h), a = x(i) - wide / 2; return n ? `<path class="mbar${list[i].whole ? '' : ' part'}${i === at ? ' on' : ''}" d="M${a} ${W.b}v${-(h - r)}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : ''; };
  const line = () => { let open = false; return `<path class="line" d="${v.map((n, i) => { if (n === null) { open = false; return ''; } const c = `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`; open = true; return c; }).join('')}"/>${v.map((n, i) => (n === null ? '' : `<circle class="pt${i === at ? ' on' : ''}" cx="${x(i).toFixed(1)}" cy="${y(n).toFixed(1)}" r="${i === at ? 6 : 4}"/>`)).join('')}`; };
  return `<svg class="longs s-${SPORT[key] || 'ride'}" viewBox="0 0 ${W.w} ${W.h}" data-lchart role="img" aria-label="${label(key)} je Monat, ${list.length} Monate, ${name(list[at])}: ${show(v[at], key)}. Alle Werte stehen unten in der Tabelle.">
    ${g.map(n => `<line class="grid" x1="${W.l}" x2="${W.w - W.r}" y1="${y(n)}" y2="${y(n)}"/><text x="${W.l - 6}" y="${y(n) + 4}" text-anchor="end">${axis(n)}</text>`).join('')}${isRest(key) ? line() : v.map(bar).join('')}
    ${list.map((m, i) => `<text class="${i === at ? 'on' : ''}" x="${x(i)}" y="${W.h - 10}" text-anchor="middle">${name(m, { month: 'narrow' })}</text>`).join('')}</svg>`;
}
const SPORT = { swim: 'swim', ride: 'ride', run: 'run', strength: 'strength' };

function detail() {
  const m = data.months[at], before = data.months[at - 1], pair = m.whole && before?.whole;
  const than = k => { const a = valueOf(m, k), b = pair ? valueOf(before, k) : null; return a === null || b === null ? '' : `<br><span class="soft small">${a === b ? 'unverändert' : diff(a - b, k)}</span>`; };
  const row = (text, value, k) => `<div class="exrow"><span>${text}</span><span class="right"><b>${value}</b>${k ? than(k) : ''}</span></div>`;
  const sport = k => (m.sports[k].n ? row(`${label(k)}<br><span class="soft small">${count(m.sports[k].n)}${m.sports[k].dist ? `, ${km(m.sports[k].dist)}` : ''}</span>`, show(m.sports[k].dur, k), k) : '');
  const more = ['multi', 'other'].reduce((s, k) => ({ n: s.n + m.sports[k].n, dur: s.dur + m.sports[k].dur }), { n: 0, dur: 0 });
  const note = !m.garmin ? 'Hier gibt es nur Krafteinheiten, noch keine Daten von Garmin.' : [m.since ? `Daten von Garmin erst ab ${F.dayText(m.since)}` : '', m.running ? 'Der Monat läuft noch' : ''].filter(Boolean).join('. ') + (m.whole ? pair ? 'Klein darunter: Veränderung zum Vormonat.' : '' : '.');
  return `<h3>${name(m)}</h3>${note ? `<p class="soft small">${note}</p>` : ''}<div>${row('Training gesamt', show(m.total.dur, 'total'), 'total')}${LONG.map(sport).join('')}${m.strength ? row('Kraft', show(m.strength, 'strength'), 'strength') : ''}${more.n ? row(`Sonstiges<br><span class="soft small">${count(more.n)}</span>`, `${F.dur(more.dur)} h`) : ''}
    ${['sleep', 'hrv', 'rhr'].filter(k => m[k] !== null).map(k => row(`${label(k)} im Schnitt`, show(m[k], k), k)).join('')}</div>`;
}
function year() {
  const y = data.year; if (!y) return '';
  const cell = s => (s.n ? `<b>${F.dur(s.dur)} h</b><br><span class="soft small">${km(s.dist)}</span>` : '–'), used = LONG.filter(k => y.now[k].n || y.before?.[k].n); if (!used.length) return '';
  return `<section class="box stack"><div><h3>Dein Jahr ${y.year}</h3><p class="soft small">${y.before ? `1. Januar bis ${F.dayText(data.today, { day: 'numeric', month: 'long' })}, beide Jahre im selben Zeitraum.` : `${y.since ? `Ab ${F.dayText(y.since, { day: 'numeric', month: 'long' })}, seit es Daten von Garmin gibt. ` : ''}Den Vergleich mit dem Vorjahr gibt es, sobald das ganze Vorjahr in der App ist.`}</p></div>
    <table class="versus"><tr><th>Sportart</th><th>${y.year}</th>${y.before ? `<th>${y.year - 1}</th>` : ''}</tr>${used.map(k => `<tr><th>${label(k)}</th><td>${cell(y.now[k])}</td>${y.before ? `<td>${cell(y.before[k])}</td>` : ''}</tr>`).join('')}</table>
    <p class="soft small">Kraft fehlt hier, weil Krafteinheiten nach 400 Tagen gelöscht werden.</p></section>`;
}
function table() {
  const keys = KEYS.flatMap(([, l]) => l);
  return `<details><summary>Alle Monate als Tabelle</summary><div class="scroll" tabindex="0"><table><tr><th>Monat</th>${keys.map(([, l]) => `<th>${l}</th>`).join('')}</tr>${[...data.months].reverse().map(m => `<tr><td>${name(m, { month: 'short', year: 'numeric' })}${m.whole ? '' : ' *'}</td>${keys.map(([k]) => `<td>${k === 'strength' ? F.num(m.strength) : show(valueOf(m, k), k)}</td>`).join('')}</tr>`).join('')}</table></div><p class="soft small">* nicht vollständig</p></details>`;
}
function draw() {
  const el = F.$('#longterm'); if (!el) return;
  const open = el.querySelector('details')?.open;
  if (!data.months.length) { el.innerHTML = '<p class="soft">Noch keine Daten. Nach dem ersten Abruf von Garmin siehst du hier deine Monate.</p>'; return; }
  el.innerHTML = `${KEYS.map(([title, l]) => `<div class="stack tight"><h3>${title}</h3><div class="seg wrap" role="group" aria-label="${title}">${l.map(([k, t]) => `<button data-l="${k}" aria-pressed="${k === key}">${t}</button>`).join('')}</div></div>`).join('')}
    <div class="chart"><p class="soft small">${key === 'strength' ? 'Krafteinheiten je Monat' : isRest(key) ? { sleep: 'Stunden Schlaf je Nacht', hrv: 'HRV in ms', rhr: 'Schläge pro Minute' }[key] : 'Stunden je Monat'}. Tippe auf einen Monat.</p>${chart()}${!isRest(key) && data.months.some(m => !m.whole) ? '<p class="soft small">Blasse Balken: Monat nicht vollständig</p>' : ''}</div>
    <section class="box stack">${detail()}</section>${year()}${table()}`;
  if (open) el.querySelector('details').open = true;
}
function pick(e) {
  const svg = e.target.closest?.('[data-lchart]'); if (!svg) return;
  const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) / box.width * W.w, i = Math.max(0, Math.min(data.months.length - 1, Math.floor((x - W.l) / slot())));
  if (i !== at) { at = i; draw(); }
}
export async function open() {
  data = null; key = 'total';
  F.openSheet('Langzeit', '<div id="longterm" class="stack"><p class="soft">Wird geladen …</p></div>');
  const el = F.$('#longterm');
  try { const r = await F.api('GET', '/v1/longterm'); if (!el.isConnected) return; data = r; at = Math.max(0, r.months.length - 1); draw(); }
  catch (e) { if (el.isConnected) el.innerHTML = `<p class="soft">Die Auswertung lässt sich gerade nicht laden. ${F.esc(e.message)}</p><button class="btn" data-l="again">Noch einmal versuchen</button>`; }
}
export function init(tools) {
  F = tools;
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-l]'); if (!b) return pick(e);
    if (b.dataset.l === 'again') return open();
    key = b.dataset.l; draw(); F.$(`[data-l=${key}]`)?.focus({ preventScroll: true });
  });
}
