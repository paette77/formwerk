// Krafttraining: Karten für Übersicht, Kalender, Analyse und „Mehr“, Übungen, Trainingsbegleiter, Einstellungen, Übernahme aus der Athletik-App.
import { byId, CATEGORIES, EQUIPMENT, EVIDENCE_LEVELS, EXERCISES, LEVELS, SOURCES, TESTS, WEAK_SPOTS } from './data.js';
import { actDose, blockLabel, buildQuick, estimateMinutes, PHASES, phaseFor, prescribe, QUICK_TYPES, QUICK_WHEN, quickDose, quickMinutes, slotAlternatives, weakMatches, weakSpots } from './plan.js';
import { mountAnim } from './anim.js';
import { muscleMapHtml } from './musclemap.js';
import { assign, athlete, axis, dateOf, doneKeys, isOpen, joinPatch, kg, mondayOf, mergeSetup, parseNum, PLACES, placeOn, planned, progress, readBackup, testList, toSession, useCustom, weekOf, WEIGHTED } from './logic.js';

let F; // Hilfen aus app.js
const OPEN = 'kraft_offen', PATCH = 'kraft_setup', RUN = 'kraft_lauf', QUICK = 'kraft_quick', KEEP = 48 * 3600e3;
const readKey = k => { try { return JSON.parse(F.mem.get(k)); } catch { return null; } };
// Meldet, ob das Speichern geklappt hat: Ein Training darf nie still verloren gehen.
const writeKey = (k, v) => { const t = JSON.stringify(v); F.mem.set(k, t); return F.mem.get(k) === t; };
const esc = v => F.esc(v), num = v => F.num(v), short = v => String(Math.round((Number(v) || 0) * 100) / 100).replace('.', ',');
const mmss = sec => { const s = Math.max(0, Math.ceil(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- Daten: Server und was noch nicht gesendet ist ----------
const queue = () => { const q = readKey(OPEN); return Array.isArray(q) ? q : []; };
let known = null; // Stand der eigenen Übungen, der gerade in der Übungsliste steht
const server = () => { const s = F.S.data?.strength || { setup: null, last: {}, logs: [] }; if (known !== s.custom) { known = s.custom; useCustom(known); } return s; };
const setup = () => mergeSetup(server().setup, readKey(PATCH));
function logs() { const q = queue(), ids = new Set(q.map(s => s.id)); return [...q, ...server().logs.filter(l => !ids.has(l.id))].sort((a, b) => b.end - a.end); }
function lastOf(exId) {
  let best = server().last[exId] || null;
  for (const s of queue()) { const e = s.exercises.find(x => x.id === exId); if (e && (!best || s.end > best.at)) best = { at: s.end, rpe: s.rpe ?? null, sets: e.sets }; }
  return best;
}
const perWeek = () => setup()?.perWeek ?? F.S.data.settings?.strengthGoal ?? 2; // perWeek steht nur in der noch nicht gesendeten Änderung
const me = () => athlete({ setup: setup(), season: F.S.data.season, today: F.isoToday(), perWeek: perWeek(), experience: F.S.data.profile?.body?.strength });
const weakKeys = () => weakSpots(me()).map(w => w.key); // aus den Angaben und den Athletik-Tests
// Heute nicht steigern: alles außer „Kraft voll“, dazu Alkohol gestern. Gilt nur für Training von heute, nicht für die Vorschau späterer Tage.
const steady = () => { const d = F.S.data, r = d?.recommendation; return !!r && d.today === F.isoToday() && (!!wo || !!ctx?.now) && (['light', 'return', 'pause'].includes(r.level) || !!d.checkin?.alc); };
const tipFor = it => planned(it, lastOf(it.exId), setup()?.weights, steady());

let sending = null;
// Schickt alles Offene. Was der Server nicht annimmt, bleibt auf dem Gerät und wird gezeigt.
export function flush() {
  sending ??= (async () => {
    let summary = null;
    const patch = readKey(PATCH);
    if (patch) {
      summary = (await F.api('PUT', '/v1/strength', patch)).summary;
      if (F.mem.get(PATCH) === JSON.stringify(patch)) F.mem.del(PATCH);
    }
    const q = queue().filter(s => !s.refused);
    if (q.length) {
      const r = await F.api('POST', '/v1/sessions', { sessions: q.map(({ refused, ...s }) => s), summary: true }), no = new Set(r.rejected || []), sent = new Set(q.map(s => s.id));
      writeKey(OPEN, queue().flatMap(s => (!sent.has(s.id) ? [s] : no.has(s.id) ? [{ ...s, refused: true }] : [])));
      if (!queue().length) F.mem.del(OPEN);
      summary = r.summary || summary;
    }
    if (summary) F.take(summary);
    return true;
  })().finally(() => { sending = null; });
  return sending;
}
async function sendNow(message) {
  F.render();
  try { await flush(); F.toast(message); } catch (e) { F.toast(e.offline ? `${message}. Wird gesendet, sobald du Netz hast.` : `Noch nicht gesendet. ${e.message}`); }
  F.render();
}
const change = (patch, message = 'Gespeichert') => { writeKey(PATCH, joinPatch(readKey(PATCH), patch)); return sendNow(message); };

// ---------- Einheiten ----------
// Die Einheit, die gerade in einem Fenster steht: { s: Einheit, plan: geplante Einheit oder null, open: Fenster neu zeichnen }
let ctx = null;
const amount = (it, ex = byId[it.exId]) => `${it.sets} × ${it.time ? `${it.time} s` : it.reps}`;
const perSide = ex => (ex.perSide ? ' je Seite' : '');
const title = s => (s.quick || s.coach ? s.title : `Ganzkörper ${s.key}`);
const weekday = date => F.dayText(date, { weekday: 'long' });
const waiting = () => new Set(queue().map(s => s.unit).filter(Boolean));
const weekPlans = date => F.S.data.calendar?.find(w => w.monday === mondayOf(date))?.days.flatMap(d => d.planned || []) || [];
const assigned = date => assign({ a: me(), today: F.isoToday(), monday: mondayOf(date), plans: weekPlans(date), logs: logs(), trained: waiting() });
// Geplant in dieser Woche, ab heute und noch offen.
const nextPlan = () => weekPlans(F.isoToday()).filter(p => isOpen(p) && p.date >= F.isoToday() && !waiting().has(p.id)).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
const facts = s => `${title(s)} · ${count(s.items.length, 'Übung', 'Übungen')}, etwa ${estimateMinutes(s)} Minuten`;
function advice() {
  const r = F.S.data.recommendation; if (!r) return '';
  return `<div class="banner info"><p><b>${esc(r.title)}</b></p><p class="small">${esc(r.text)}${r.tired.length ? ` Schonen: ${esc(r.tired.join(', '))}.` : ''}</p></div>`;
}
const row = (it, i, list) => { const w = list === 'plan' ? tipFor(it).weight : 0; return `<button type="button" class="exrow" data-k="ex" data-list="${list}" data-i="${i}"><span>${esc(byId[it.exId].name)}</span><span class="soft">${amount(it)}${w ? ` · ${kg(w)}` : ''}</span></button>`; };
function blocks(items) {
  let part = null;
  return items.map((it, i) => { const h = it.part !== part ? `<h3>${esc(blockLabel(it.part, items).split(' · ').at(-1))}</h3>` : ''; part = it.part; return h + row(it, i, 'plan'); }).join('');
}
const listBox = s => `<section class="box stack"><h3>${facts(s)}</h3><div class="exlist">${blocks(s.items)}</div><p class="soft small">Tippe auf eine Übung für Bild, Ausführung, Gewicht und Tauschen.</p></section>`;
const NOTE = '<p class="soft small">Allgemeine Trainingshinweise, keine Behandlung. Lass Beschwerden ärztlich abklären.</p>';

// ---------- Übersicht ----------
// Ganz oben: angefangenes Training und was noch nicht gesendet ist.
export function topCards() {
  const q = queue(), no = q.filter(s => s.refused).length, run = pending();
  return (no ? `<div class="banner bad" role="status"><p>${count(no, 'Krafteinheit', 'Krafteinheiten')} nimmt der Server nicht an. Prüfe Datum und Uhrzeit deines Geräts.</p><button class="link" data-k="retry">Noch einmal senden</button><button class="link" data-k="dropask">Verwerfen</button></div>`
    : q.length ? `<div class="banner" role="status"><p>${count(q.length, 'Krafteinheit wartet', 'Krafteinheiten warten')} auf Netz.</p><button class="link" data-k="retry">Jetzt senden</button></div>` : '')
    + (run ? F.card(`<div class="stack"><div><p class="soft small">Angefangenes Training</p><p class="big">${esc(run.title)}</p><p class="soft small">${run.done} von ${count(run.total, 'Satz', 'Sätzen')} geschafft</p></div><button class="btn main" data-k="resume">Weiter trainieren</button><button class="btn" data-k="dropask" data-run="1">Verwerfen</button></div>`) : '');
}
// Unter den heute geplanten Einheiten.
export function todayStart() {
  const date = F.isoToday(), plans = weekPlans(date).filter(p => p.date === date);
  if (plans.some(p => waiting().has(p.id))) return '<p class="soft small">Dein Krafttraining ist gespeichert und wartet auf Netz.</p>';
  const p = plans.find(isOpen), s = p && assigned(date).of[p.id];
  return s && !pending() ? `<p class="soft small">Kraft: ${facts(s)}</p><button class="btn main" data-k="startplan" data-id="${esc(p.id)}">Krafttraining starten</button>` : '';
}
export const setupHint = () => (setup()?.level ? '' : '<p class="soft small">Sag der App einmal, welche Ausrüstung du hast. Bis dahin siehst du Übungen ohne Geräte.</p><button class="btn" data-k="setup">Ausrüstung wählen</button><button class="btn" data-k="import">Aus der Athletik-App übernehmen</button>');

// Spontan: nächste Einheit der Woche. Steht schon eine im Kalender, fragt die App, ob diese sie ersetzt.
function spontaneous(key) {
  const today = F.isoToday(), plan = nextPlan();
  if (plan?.date === today) { const p = F.findPlan(plan.id); if (p) return F.unitSheet(p); }
  const w = weekOf(me(), today), done = doneKeys(logs(), today), next = w.sessions.find(s => !done.has(s.key));
  const s = w.sessions.find(x => x.key === key) || (plan && assigned(today).of[plan.id]) || next || w.sessions[0];
  ctx = { s, plan, now: true, open: () => spontaneous(s.key) };
  F.openSheet('Krafteinheit', `${w.sessions.length > 1 ? `<div class="seg" role="group" aria-label="Einheit">${w.sessions.map(x => `<button data-k="choose" data-key="${x.key}" aria-pressed="${x.key === s.key}">Einheit ${x.key}${done.has(x.key) ? ' ✓' : ''}</button>`).join('')}</div>` : ''}
    ${next ? '' : '<p>Alle Krafteinheiten dieser Woche sind geschafft.</p>'}${advice()}${listBox(s)}${NOTE}
    <div class="foot">${pending() ? '<p>Du hast noch ein angefangenes Training. Setze es in der Übersicht fort oder verwirf es zuerst.</p>' : plan
    ? `<p>Für ${weekday(plan.date)} ist schon Kraft geplant. Soll diese Einheit sie ersetzen?</p><button class="btn main" data-k="start" data-replace="1">Ja, heute statt ${weekday(plan.date)}</button><button class="btn" data-k="start">Nein, zusätzlich trainieren</button>`
    : '<button class="btn main" data-k="start">Training starten</button>'}</div>`);
}

// ---------- Kalender: geplante Krafteinheit ----------
function whereNote(p, s, today) {
  const at = placeOn(setup(), p.date), n = s.items.filter(x => x.from).length; if (!at) return '';
  const place = at === 'gym' ? 'fürs Studio' : 'für zu Hause', other = mondayOf(p.date) === mondayOf(today) && p.date !== today && at === 'gym' && placeOn(setup(), today) !== 'gym';
  return `<p class="soft small">Die Übungen sind ${place}.${n ? ` Dafür hat die App ${count(n, 'Übung', 'Übungen')} getauscht.` : ''}${other ? ' Für heute hast du kein Studio eingestellt.' : ''}</p>`;
}
export function planBox(el, p) {
  if (!el?.isConnected || !isOpen(p)) return;
  const today = F.isoToday(), s = assigned(p.date).of[p.id];
  if (!s) { el.innerHTML = '<p class="soft small">Dieses Training ist gespeichert und wartet auf Netz.</p>'; return; }
  const now = mondayOf(p.date) === mondayOf(today);
  ctx = { s, plan: p, now: p.date === today, open: () => { const q = F.findPlan(p.id); if (q) F.unitSheet(q); } };
  el.innerHTML = `<p class="soft small">${p.own && s.coach ? 'Diese Übungen hast du selbst zusammengestellt. Das Gewicht schlägt die App vor.' : s.coach ? 'Die Übungen hat der KI-Coach ausgewählt. Das Gewicht schlägt die App vor.' : 'Der Kalender legt Tag und Dauer fest. Die Übungen kommen aus den Regeln deiner Athletik-App.'}</p>${s.items.length ? '' : '<p>Die Übungen dieser Einheit gibt es nicht mehr. Starte stattdessen eine Krafteinheit in der Übersicht.</p>'}${whereNote(p, s, today)}${p.date === today ? advice() : ''}${listBox(s)}${now || s.coach ? '' : '<p class="soft small">Vorschau: Getauschte Übungen und Gewichte können sich bis dahin noch ändern.</p>'}${NOTE}
    ${!now || !s.items.length ? '' : pending() ? '<p>Du hast noch ein angefangenes Training. Setze es in der Übersicht fort oder verwirf es zuerst.</p>' : `<div class="foot"><button type="button" class="btn main" data-k="start" data-replace="1">${p.date === today ? 'Training starten' : 'Heute schon trainieren'}</button></div>`}`;
}

// ---------- Analyse ----------
export function statsView() {
  const all = logs(), from = new Date(Date.parse(F.isoToday() + 'T12:00:00Z') - 6 * 864e5).toISOString().slice(0, 10), map = muscleMapHtml(all.filter(l => l.date >= from).flatMap(mapItems));
  return F.card(`<div class="stack"><div><h2>Trainierte Muskeln</h2><p class="soft small">Letzte 7 Tage</p></div>${map || '<p class="soft">In den letzten 7 Tagen gab es kein Krafttraining mit bekannten Übungen.</p>'}</div>`)
    + progressCard() + testCard()
    + F.card(`<div class="stack"><h2>Letzte Einheiten</h2>${all.length ? `<div class="exlist">${all.slice(0, 5).map(logRow).join('')}</div><button class="btn" data-k="history">Alle Einheiten</button>` : '<p class="soft">Noch keine Krafteinheit. Starte eine in der Übersicht oder übernimm deine bisherigen unter „Mehr“ aus der Athletik-App.</p>'}</div>`);
}
const logRow = l => `<button class="exrow" data-k="log" data-id="${esc(l.id)}"><span>${esc(l.name || 'Kraft')}</span><span class="soft small">${F.dayText(l.date, { day: 'numeric', month: 'short', year: 'numeric' })}</span></button>`;

// ---------- Fortschritt und Athletik-Tests ----------
const longDay = d => F.dayText(d, { day: 'numeric', month: 'short', year: 'numeric' });
const amountOf = (v, unit) => `${short(v)} ${unit}`, signed = (v, unit) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${amountOf(Math.abs(v), unit)}`;
const PLOT = { w: 340, h: 150, l: 38, r: 12, t: 10, b: 128 };
let plot = null; // Punkte des gezeigten Diagramms: { points, unit, x }
// Eine Linie, waagerecht nach Datum. Ein Tipp zeigt den nächsten Punkt in der Zeile darüber, alle Werte stehen darunter als Liste.
function chart(points, unit, label, ref = null) {
  if (points.length < 2) return '';
  const at = p => Date.parse(p.date), a = at(points[0]), span = at(points.at(-1)) - a, ticks = axis([...points.map(p => p.value), ...(ref === null ? [] : [ref])]), lo = ticks[0], hi = ticks.at(-1);
  const x = i => PLOT.l + 8 + (at(points[i]) - a) / span * (PLOT.w - PLOT.l - PLOT.r - 16), y = v => PLOT.b - (v - lo) / (hi - lo) * (PLOT.b - PLOT.t), end = points.length - 1, line = (v, cls) => `<line class="${cls}" x1="${PLOT.l}" x2="${PLOT.w - PLOT.r}" y1="${y(v)}" y2="${y(v)}"/>`;
  plot = { points, unit, x };
  return `<div class="chart"><p class="soft small" data-kread>${readout(points[end], unit)}</p><svg class="longs s-strength" viewBox="0 0 ${PLOT.w} ${PLOT.h}" data-kchart role="img" aria-label="${esc(label)}, ${points.length} Werte, zuletzt ${amountOf(points[end].value, unit)}">
    ${ticks.map(t => `${line(t, 'grid')}<text x="${PLOT.l - 6}" y="${y(t) + 4}" text-anchor="end">${num(t)}</text>`).join('')}${ref === null ? '' : line(ref, 'ref')}
    <path class="line" d="${points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('')}"/>${points.map((p, i) => `<circle class="pt${i === end ? ' on' : ''}" cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="${i === end ? 6 : 4}"/>`).join('')}
    <text x="${PLOT.l}" y="${PLOT.h - 4}">${longDay(points[0].date)}</text><text x="${PLOT.w - PLOT.r}" y="${PLOT.h - 4}" text-anchor="end">${longDay(points[end].date)}</text></svg>${ref === null ? '' : `<p class="soft small">Gestrichelt: Richtwert ${amountOf(ref, unit)}</p>`}</div>`;
}
const readout = (p, unit) => `${longDay(p.date)}: <b>${amountOf(p.value, unit)}</b>`;
function probe(e) {
  const svg = e.target.closest('[data-kchart]'), box = svg.getBoundingClientRect(), want = (e.clientX - box.left) / box.width * PLOT.w;
  const best = plot.points.reduce((b, _, i) => (Math.abs(plot.x(i) - want) < Math.abs(plot.x(b) - want) ? i : b), 0);
  svg.querySelectorAll('.pt').forEach((c, i) => { c.classList.toggle('on', i === best); c.setAttribute('r', i === best ? 6 : 4); });
  F.$('#sheet [data-kread]').innerHTML = readout(plot.points[best], plot.unit);
}
// Dehnen und Mobility haben keinen Fortschritt in Zahlen.
const counts = id => byId[id]?.cat !== 'mobility';
function progressCard() {
  server();
  const ids = [...new Set([...queue().flatMap(s => s.exercises.map(e => e.id)), ...Object.keys(server().last)])].filter(id => byId[id] && counts(id)), heavy = l => (l.sets.some(s => s.kg) ? 1 : 0);
  const list = ids.map(id => [id, lastOf(id)]).sort(([, a], [, b]) => b.at - a.at || heavy(b) - heavy(a)).slice(0, 5);
  return F.card(`<div class="stack"><div><h2>Fortschritt je Übung</h2><p class="soft small">${list.length ? 'Zuletzt trainiert. Tippe auf eine Übung für den Verlauf.' : 'Hier siehst du nach der ersten Krafteinheit, wie du dich steigerst.'}</p></div>${list.length ? `<div class="exlist">${list.map(([id, l]) => `<button class="exrow" data-k="prog" data-id="${esc(id)}"><span>${esc(byId[id].name)}</span><span class="soft small">${sets(l.sets)}</span></button>`).join('')}</div><button class="btn" data-k="proglist">Alle trainierten Übungen</button>` : ''}</div>`);
}
// Alle Einheiten vom Server. Ohne Netz bleiben die zuletzt geladenen.
async function allLogs() {
  let off = false;
  try { history = (await F.api('GET', '/v1/strength')).logs; } catch { off = true; }
  const seen = new Set(), list = [...queue(), ...(off ? logs() : []), ...(history || [])].filter(l => !seen.has(l.id) && seen.add(l.id));
  return { list, hint: off ? '<p class="soft small">Ohne Verbindung siehst du nur die letzten Einheiten.</p>' : '' };
}
async function progressList() {
  F.openSheet('Fortschritt je Übung', '<div id="kprog" class="stack"><p class="soft">Wird geladen …</p></div>');
  const el = F.$('#kprog'), { list, hint } = await allLogs(); if (!el.isConnected) return;
  const names = new Map(list.flatMap(l => l.exercises.map(e => [e.id, byId[e.id]?.name || e.name])));
  const rows = [...names].filter(([id]) => counts(id)).map(([id, name]) => ({ id, name, p: progress(list, id) })).filter(r => r.p).sort((a, b) => b.p.points.length - a.p.points.length || String(a.name).localeCompare(String(b.name), 'de'));
  el.innerHTML = `${hint}${rows.length ? `<p class="soft small">Der letzte Wert, darunter die Veränderung seit dem ersten Mal.</p><div class="exlist">${rows.map(({ id, name, p }) => `<button class="exrow" data-k="prog" data-from="list" data-id="${esc(id)}"><span>${esc(name)}<br><span class="soft small">${count(p.points.length, 'Tag', 'Tage')} trainiert</span></span><span class="right">${amountOf(p.last.value, p.unit)}${p.points.length > 1 ? `<br><span class="soft small">${signed(p.change, p.unit)}</span>` : ''}</span></button>`).join('')}</div>` : '<p class="soft">Noch keine Übung mit Werten.</p>'}`;
}
const WHAT = { kg: 'Gezeigt wird dein schwerstes Gewicht je Tag.', sec: 'Gezeigt wird deine längste Zeit je Tag.', reps: 'Gezeigt werden deine meisten Wiederholungen in einem Satz je Tag.' };
async function progressSheet(id, from = '') {
  const back = from ? `<button class="link back" data-k="progback" data-from="${from}">‹ Zurück</button>` : '';
  F.openSheet(esc(byId[id]?.name || 'Fortschritt'), `${back}<div id="kprog" class="stack"><p class="soft">Wird geladen …</p></div>`);
  const el = F.$('#kprog'), { list, hint } = await allLogs(); if (!el.isConnected) return;
  const p = progress(list, id); if (!p) { el.innerHTML = `${hint}<p class="soft">Zu dieser Übung gibt es noch keine Werte.</p>`; return; }
  const name = byId[id]?.name || list.flatMap(l => l.exercises).find(e => e.id === id).name; F.$('#st').textContent = name;
  el.innerHTML = `${hint}<div class="row"><span>Bestwert</span><b>${amountOf(p.best.value, p.unit)}</b></div>${p.points.length > 1 ? `<div class="row"><span>Seit dem ersten Mal</span><b>${signed(p.change, p.unit)}</b></div>` : ''}
    ${chart(p.points, p.unit, name) || '<p class="soft small">Ab dem zweiten Training siehst du hier eine Kurve.</p>'}<p class="soft small">${WHAT[p.key]}</p>
    <div class="exlist"><h3>Alle Werte</h3>${[...p.points].reverse().map(x => `<div class="exrow"><span>${longDay(x.date)}</span><span class="soft">${sets(x.sets)}</span></div>`).join('')}</div>`;
}

const RETEST = 42; // Tage. Die Athletik-App empfiehlt, die Tests alle 4 bis 6 Wochen zu wiederholen.
const daysAgo = d => Math.round((Date.parse(F.isoToday()) - Date.parse(d)) / 864e5);
const testsOf = id => testList(setup()?.tests).filter(t => t.testId === id);
const lastTests = () => TESTS.map(t => ({ t, last: testsOf(t.id).at(-1) }));
function testState() {
  const have = lastTests().filter(x => x.last), low = have.filter(x => x.last.value < x.t.ref).length;
  return have.length ? `${have.length} von ${TESTS.length} gemacht${low ? `, ${low} unter dem Richtwert` : ''}` : 'Noch nicht gemacht';
}
function testCard() {
  const dates = lastTests().filter(x => x.last).map(x => x.last.date).sort(), old = dates.length && daysAgo(dates[0]) >= RETEST;
  return F.card(`<div class="stack"><div><h2>Athletik-Tests</h2><p class="soft small">${testState()}${old ? '. Dein ältester Wert ist über sechs Wochen alt, ein neuer Test lohnt sich' : ''}.</p></div>${dates.length ? '' : '<p>Sieben kurze Tests zeigen, wo du stark bist und wo du nachlegen kannst.</p>'}<button class="btn" data-k="tests">Tests öffnen</button></div>`);
}
const HINT = '<p class="soft small">Die Richtwerte sind grobe Orientierung für Ausdauersportler, keine Norm und keine Diagnose. Teste nur ausgeruht, aufgewärmt und ohne Schmerzen.</p>';
function testsSheet() {
  F.openSheet('Athletik-Tests', `<p class="soft">Wiederhole die Tests alle 4 bis 6 Wochen.</p><div class="exlist">${lastTests().map(({ t, last }) => `<button class="exrow" data-k="test" data-id="${t.id}"><span>${esc(t.short)}<br><span class="soft small">Richtwert ab ${amountOf(t.ref, t.unit)}${last ? ` · ${longDay(last.date)}` : ''}</span></span><span class="right">${last ? `${amountOf(last.value, t.unit)}<br><span class="small ${last.value >= t.ref ? 't-green' : 't-yellow'}">${last.value >= t.ref ? '✓ erreicht' : 'darunter'}</span>` : '<span class="soft small">Eintragen</span>'}</span></button>`).join('')}</div>${HINT}`);
}
const TEST_PIC = { plank: 'plank', side_plank: 'side_plank', calf: 'calf_sl', sl_squat: 'pistol_box', pushup: 'pushup' };
function testSheet(id) {
  const t = TESTS.find(x => x.id === id), list = testsOf(id), last = list.at(-1), spots = esc(t.weak.map(k => WEAK_SPOTS[k]).join(', '));
  F.openSheet(esc(t.name), `<button class="link back" data-k="tests">‹ Alle Tests</button>${TEST_PIC[id] ? `<div class="anim-box" data-ex="${TEST_PIC[id]}"></div>` : ''}<div class="text"><h3>So geht der Test</h3><p>${esc(t.how)}</p></div><div class="row"><span>Richtwert</span><b>ab ${amountOf(t.ref, t.unit)}</b></div>${last ? `<div class="row"><span>Zuletzt</span><b>${amountOf(last.value, t.unit)}</b></div>` : ''}
    ${!last ? '' : last.value < t.ref ? `<p class="banner info">Noch unter dem Richtwert. Die App nimmt dafür passende Übungen in die Krafteinheiten auf, die sie selbst zusammenstellt: ${spots}.</p>` : '<p class="banner info">Richtwert erreicht.</p>'}${chart(list, t.unit, t.name, t.ref)}
    <form id="ktest" novalidate class="box stack" data-id="${id}"><label class="field">${t.unit === 's' ? 'Dein Wert in Sekunden' : 'Deine Wiederholungen'}<input name="value" type="text" inputmode="numeric" autocomplete="off"></label><label class="field">Tag<input name="date" type="date" value="${F.isoToday()}" max="${F.isoToday()}"></label>${F.ERR}<button class="btn main">Eintragen</button></form>
    ${list.length ? `<div class="exlist"><h3>Deine Werte</h3>${[...list].reverse().map(x => `<div class="exrow"><span>${longDay(x.date)}<br><b>${amountOf(x.value, t.unit)}</b></span><button type="button" class="link t-red" data-k="testdel" data-key="${id}:${x.date}">Löschen</button></div>`).join('')}</div>` : ''}${HINT}`);
  mount(F.$('#sheet'));
}

// ---------- Mehr ----------
export function moreCard() {
  const set = setup(), weak = weakKeys(), b = F.S.data.profile?.body || {}, known = F.S.data.profile !== undefined, go = (k, label, sub, act = 'k') => `<button class="exrow" data-${act}="${k}"><span>${label}${sub ? `<br><span class="soft small">${sub}</span>` : ''}</span><span class="soft" aria-hidden="true">›</span></button>`;
  return F.card(`<div class="stack"><h2>Krafttraining</h2><div class="exlist">${go('setup', 'Trainingstage und Ausrüstung', !set?.level ? 'Noch nicht eingerichtet' : set.days?.length ? daysText(set) : 'Lege fest, wann du im Studio und wann zu Hause trainierst')}${go('weak', 'Schwachstellen', weak.length ? esc(weak.map(k => WEAK_SPOTS[k]).join(', ')) : 'Keine angegeben')}${known ? go('extra', 'Ergänzungen', b.gear ? esc(b.gear) : 'Zum Beispiel Gewichte oder Wünsche', 'profile') : ''}${go('tests', 'Athletik-Tests', testState())}${known ? go('body', 'Körperdaten', [b.born && `Jahrgang ${b.born}`, b.height && `${b.height} cm`].filter(Boolean).join(' · ') || 'Keine angegeben', 'profile') : ''}${known ? go('share', 'Angaben für den KI-Coach', b.ai ? 'Schwachstellen und Ergänzungen werden genutzt' : 'Schwachstellen und Ergänzungen werden nicht genutzt', 'profile') : ''}${go('library', 'Alle Übungen')}${go('import', 'Aus der Athletik-App übernehmen')}</div></div>`);
}
const minutes = l => count(Math.max(1, Math.round((l.end - l.start) / 60000)), 'Minute', 'Minuten');

// ---------- Übung ansehen ----------
let shown = null; // { it, list, i, back }
const equipmentOf = s => s.equipment || me().equipment;
const picture = ex => (ex.ai ? '<p class="banner info">Diese Übung hat die KI vorgeschlagen. Ein Bild und Studien gibt es dazu nicht. Fang leicht an und hör auf, wenn etwas wehtut.</p>' : `<div class="anim-box" data-ex="${ex.id}"></div>`);
const mount = root => root.querySelectorAll('.anim-box[data-ex]').forEach(b => { if (!b.firstChild) mountAnim(b, b.dataset.ex); });
function evidence(ex) {
  if (!ex.evidence) return '';
  return `<details><summary>Quellen</summary><div class="text"><p>Studienlage ${EVIDENCE_LEVELS[ex.evidence.g]}: ${esc(ex.evidence.note)}</p><ul>${ex.evidence.src.map(k => SOURCES[k]).filter(Boolean).map(s => `<li><a href="https://doi.org/${esc(s.doi)}" target="_blank" rel="noopener noreferrer">${esc(s.cite)}</a></li>`).join('')}</ul></div></details>`;
}
function exerciseSheet(it, from = {}) {
  const ex = byId[it.exId], inPlan = from.list === 'plan', tip = inPlan ? tipFor(it) : null, last = lastOf(ex.id), weak = weakMatches(ex, weakKeys()), heavy = inPlan && WEIGHTED.has(ex.eq) && !it.time;
  shown = { it, ...from };
  F.openSheet(esc(ex.name), `<button class="link back" data-k="exback">‹ Zurück</button>${picture(ex)}${it.why ? `<p class="banner info"><b>Aus der Prüfung:</b> ${esc(it.why)}</p>` : ''}
    ${from.list !== 'lib' ? `<div class="row"><span>Geplant</span><b>${amount(it)}${perSide(ex)}</b></div>` : ''}<div class="row"><span>Ausrüstung</span><b>${esc(EQUIPMENT[ex.eq])}</b></div>
    ${last ? `<div class="row"><span>Zuletzt</span><b>${sets(last.sets)}</b></div>${from.list === 'lib' || from.list === 'plan' ? `<button class="btn" data-k="prog" data-from="ex" data-id="${ex.id}">Fortschritt ansehen</button>` : ''}` : ''}
    <div class="text"><h3>Ausführung</h3><p>${esc(ex.cue)}</p><h3>Wozu</h3><p>${esc(ex.why)}</p>${weak.length ? `<p class="banner info">Arbeitet an deiner Schwachstelle: ${esc(weak.map(k => WEAK_SPOTS[k]).join(', '))}</p>` : ''}</div>
    ${heavy ? `<form id="kweight" class="box stack"><label class="field">Gewicht fürs nächste Mal in kg<input name="kg" type="text" inputmode="decimal" autocomplete="off" value="${tip.weight ? short(tip.weight) : ''}"></label>${tip.text ? `<p class="soft small">${esc(tip.text)}</p>` : ''}${F.ERR}<button class="btn main">Gewicht merken</button>${tip.own ? '<button type="button" class="btn" data-k="unweight">Wieder Vorschlag nutzen</button>' : ''}</form>` : ''}
    ${inPlan ? '<button class="btn" data-k="swap">Übung tauschen</button>' : ''}${from.list === 'lib' && ex.ai ? `${F.ERR}<button class="btn t-red" data-k="exdel" data-id="${ex.id}">Aus der Übungsdatenbank löschen</button>` : ''}${evidence(ex)}`);
  mount(F.$('#sheet'));
}
const sets = list => {
  const kgs = [...new Set(list.map(x => x.kg || 0))], v = list.map(x => (x.sec ? `${num(x.sec)} s` : num(x.reps))), same = new Set(v).size === 1;
  return `${same ? `${list.length} × ${v[0]}` : v.join(', ')}${kgs.length > 1 ? `, ${kg(Math.min(...kgs))} bis ${kg(Math.max(...kgs))}` : kgs[0] ? ` mit ${kg(kgs[0])}` : ''}`;
};
function swapSheet() {
  const live = shown.list === 'run', s = live ? wo : ctx.s, items = s.items, it = live ? items[wo.i] : shown.it;
  const alts = slotAlternatives(it, me(), equipmentOf(s), items.map(x => x.exId));
  F.openSheet('Übung tauschen', `<p class="soft">Statt ${esc(byId[it.exId].name)}. ${s.quick ? 'Gilt nur für dieses Training.' : s.coach ? 'Gilt nur für diese Einheit.' : 'Der Tausch gilt auch für die nächsten Wochen.'}</p>${it.why ? '<p class="banner">Diese Übung kommt aus der Prüfung mit deinen Angaben. Eine andere ist nicht geprüft.</p>' : ''}${F.ERR}<div class="stack">${alts.map(a => `<button class="btn line left" data-k="swapto" data-id="${a.id}"><span>${esc(a.name)}<br><span class="soft small">${esc(EQUIPMENT[a.eq])}, ${esc(LEVELS[a.level])}</span></span></button>`).join('') || '<p>Mit deiner Ausrüstung gibt es keine andere passende Übung.</p>'}</div>`);
}
async function swapTo(id, b) {
  const ex = byId[id], live = shown.list === 'run';
  if (live) {
    const it = wo.items[wo.i];
    wo.items[wo.i] = { ...it, exId: id, ...(it.act ? actDose(ex) : wo.quick ? { ...quickDose(ex, wo.quick.type, wo.phaseKey, me()), sets: it.sets } : prescribe(ex, wo.phaseKey, me())) };
    // Schon gemachte Sätze der alten Übung bleiben als eigener Eintrag erhalten.
    if (wo.results[wo.i].sets.length) wo.extra.push(wo.results[wo.i]);
    wo.results[wo.i] = { exId: id, sets: [] }; wo.set = 0; wo.input = null; stopTimer();
    F.closeSheet(); draw();
    if (it.swapKey) { writeKey(PATCH, joinPatch(readKey(PATCH), { swaps: { [it.swapKey]: id } })); flush().then(F.render, () => { /* geht später mit */ }); }
  } else if (ctx.s.coach) {
    // Der Tausch steht im Plan auf dem Server, nicht in den Einstellungen.
    const it = shown.it, open = ctx.open;
    if (await F.submit(b, F.$('#sheet .error'), async () => { F.take((await F.api('POST', '/v1/plan-swap', { id: ctx.s.planId, from: it.from || it.exId, to: id, ...(it.act ? actDose(ex) : prescribe(ex, ctx.s.phaseKey, me())), sets: it.sets })).summary); })) { F.render(); F.toast('Getauscht'); open(); }
  } else { change({ swaps: { [shown.it.swapKey]: id } }, 'Getauscht'); ctx.open(); }
}
async function deleteExercise(b) {
  if (pending()?.items.some(x => x.exId === b.dataset.id)) return F.toast('Diese Übung steckt in deinem angefangenen Training. Beende es zuerst.');
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen? Geplante Einheiten lassen sie dann aus.'; return; }
  const cat = byId[b.dataset.id].cat;
  if (await F.submit(b, F.$('#sheet .error'), async () => { F.take((await F.api('POST', '/v1/exercise', { delete: b.dataset.id })).summary); })) { server(); F.render(); F.toast('Gelöscht'); library(cat); }
}
function library(cat = 'kraft') {
  server();
  F.openSheet('Alle Übungen', `<label class="field">Bereich<select class="plainfield" data-klib>${Object.entries(CATEGORIES).map(([k, l]) => `<option value="${k}" ${k === cat ? 'selected' : ''}>${l}</option>`).join('')}</select></label><div class="exlist">${EXERCISES.filter(e => e.cat === cat).map(e => `<button class="exrow" data-k="lib" data-id="${e.id}"><span>${esc(e.name)}${e.ai ? '<br><span class="soft small">Von der KI vorgeschlagen</span>' : ''}</span><span class="soft small">${esc(EQUIPMENT[e.eq].split(/ [(/]/)[0])}</span></button>`).join('')}</div>`);
}

// ---------- Quick Session ----------
let quick = null;
const seg = (name, options, value) => `<div class="seg wrap" role="group">${options.map(([k, l]) => `<button data-k="q" data-name="${name}" data-v="${k}" aria-pressed="${String(k) === String(value)}">${l}</button>`).join('')}</div>`;
function quickSheet(seed = quick?.quick.seed ?? Math.floor(Date.now() / 864e5) % 1000) {
  const p = { type: 'dehnen', when: 'frei', minutes: 10, ...readKey(QUICK) };
  quick = buildQuick(me(), { ...p, seed }, dateOf(F.isoToday()));
  const o = quick.quick;
  F.openSheet('Quick Session', `<div class="stack"><h3>Was?</h3>${seg('type', Object.entries(QUICK_TYPES).map(([k, t]) => [k, t.label]), o.type)}<h3>Wann?</h3>${seg('when', Object.entries(QUICK_WHEN), o.when)}<h3>Minuten</h3>${seg('minutes', quickMinutes(o.type).map(m => [m, m]), o.minutes)}</div>
    <p class="soft small">${esc(QUICK_TYPES[o.type].tip)}</p><div class="exlist">${quick.items.map((it, i) => row(it, i, 'quick')).join('') || '<p>Mit deiner Ausrüstung passt hier gerade nichts.</p>'}</div>
    <button class="btn" data-k="reroll">Andere Übungen</button><div class="foot"><button class="btn main" data-k="startquick" ${quick.items.length ? '' : 'disabled'}>Starten, etwa ${estimateMinutes(quick)} Minuten</button></div>`);
}

// ---------- Einstellungen und Übernahme ----------
const chip = (type, name, value, label, on) => `<label class="chip"><input type="${type}" name="${name}" value="${value}" ${on ? 'checked' : ''}>${label}</label>`;
const now0 = () => setup() || { equipment: [], weak: [], weakness: '', own: [], swaps: {}, tests: {} };
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const most = () => PHASES[phaseFor(me(), dateOf(F.isoToday())).key].maxSessions;
// Kurz für die Zeile unter „Mehr“: „2 × pro Woche, Studio Mo und Do, zu Hause Sa“
const daysText = set => { const of = k => set.days.flatMap((d, i) => (d === k ? [DAYS[i].slice(0, 2)] : [])).join(', '); return [LEVELS[me().level], `${perWeek()} × pro Woche`, of('gym') && `Studio ${of('gym')}`, of('home') && `zu Hause ${of('home')}`].filter(Boolean).join(' · '); };
function setupSheet() {
  const s = now0(), a = me(), n = perWeek(), cap = most(), days = s.days?.length === 7 ? s.days : DAYS.map(() => (s.equipment.includes('gym') ? 'gym' : 'home'));
  F.openSheet('Trainingstage und Ausrüstung', `<form id="kraftsetup" class="stack" data-part="gear"><fieldset><legend>Erfahrung</legend><div class="chips">${Object.entries(LEVELS).map(([k, l]) => chip('radio', 'level', k, l, +k === a.level)).join('')}</div></fieldset>
    <fieldset><legend>Krafttrainings pro Woche</legend><div class="seg">${[1, 2, 3].map(k => `<label><input type="radio" name="perweek" value="${k}" ${k === n ? 'checked' : ''}>${k}</label>`).join('')}</div><p class="soft small">Gilt auch als dein Wochenziel. ${cap < 3 ? `In deiner jetzigen Trainingsphase plant die App höchstens ${cap}.` : 'Kurz vor einem Rennen plant die App weniger.'}</p></fieldset>
    <fieldset><legend>Wo trainierst du?</legend>${s.own?.some(Boolean) && !s.days?.length ? '<p class="banner info small">Bisher galt die Ausrüstung je Einheit, ab jetzt je Wochentag. Bitte wähle deine Studio-Tage.</p>' : ''}<div class="gymdays">${DAYS.map((d, i) => `<div role="radiogroup" aria-label="${d}"><span aria-hidden="true">${d.slice(0, 2)}</span><div class="seg">${Object.entries(PLACES).map(([k, l]) => `<label><input type="radio" name="day${i}" value="${k}" ${days[i] === k ? 'checked' : ''}>${l}</label>`).join('')}</div></div>`).join('')}</div><p class="soft small">„Kein“ heißt: An diesem Tag plant der KI-Coach kein Krafttraining.</p></fieldset>
    <fieldset><legend>Ausrüstung zu Hause</legend><div class="chips">${Object.entries(EQUIPMENT).filter(([k]) => k !== 'koerper' && k !== 'gym').map(([k, l]) => chip('checkbox', 'equipment', k, l, s.equipment.includes(k))).join('')}</div><p class="soft small">Ohne Auswahl bekommst du zu Hause Übungen mit dem Körpergewicht.</p></fieldset>
    ${Object.keys(s.swaps).length ? '<button type="button" class="btn" data-k="unswap">Getauschte Übungen zurücksetzen</button>' : ''}<div class="foot">${F.ERR}<button class="btn main">Speichern</button></div></form>`);
}
function weakSheet() {
  const s = now0(), fromTests = weakKeys().filter(k => !s.weak.includes(k)).map(k => WEAK_SPOTS[k]).join(', ');
  F.openSheet('Schwachstellen', `<form id="kraftsetup" class="stack" data-part="weak">
    <fieldset><legend>Schwachstellen</legend><p class="soft small">Dafür kommen passende Übungen dazu. Das ist eine freiwillige Gesundheitsangabe. An den KI-Coach geht sie nur, wenn du unter „Angaben für den KI-Coach“ zugestimmt hast. Aktuelle Beschwerden fragt der KI-Plan jedes Mal extra ab.</p><div class="chips">${Object.entries(WEAK_SPOTS).map(([k, l]) => chip('checkbox', 'weak', k, esc(l), s.weak.includes(k))).join('')}</div>${fromTests ? `<p class="soft small">Aus deinen Athletik-Tests zählen außerdem: ${esc(fromTests)}.</p>` : ''}</fieldset>
    <fieldset><legend>Schwächste Disziplin</legend><div class="chips">${[['', 'Keine'], ['schwimmen', 'Schwimmen'], ['rad', 'Rad'], ['lauf', 'Laufen']].map(([k, l]) => chip('radio', 'weakness', k, l, k === s.weakness)).join('')}</div></fieldset>
    <div class="foot">${F.ERR}<button class="btn main">Speichern</button></div></form>`);
}
let people = null;
function importSheet() {
  people = null;
  F.openSheet('Aus der Athletik-App', `<div class="text"><ol><li>Öffne deine Athletik-App und exportiere dort deine Daten als Datei.</li><li>Wähle die Datei hier aus.</li></ol><p>Übernommen werden Einheiten und Athletik-Tests der letzten 400 Tage, Ausrüstung, Schwachstellen, getauschte Übungen und eingetragene Gewichte. In der Athletik-App ändert sich nichts.</p></div><label class="field">Sicherungsdatei<input class="plainfield" type="file" accept=".json,application/json" data-kfile></label><div id="kimport" class="stack"></div>${F.ERR}`);
}
async function readFile(input) {
  const err = F.$('#sheet .error'); err.textContent = '';
  try {
    people = readBackup(await input.files[0].text(), F.tz());
    F.$('#kimport').innerHTML = `${people.length > 1 ? '<p>In der Datei stehen mehrere Personen. Welche bist du?</p>' : ''}${people.map((p, i) => `<button class="btn ${people.length === 1 ? 'main' : 'line'}" data-k="doimport" data-i="${i}">${esc(p.name)}: ${count(p.sessions.length, 'Einheit', 'Einheiten')} übernehmen</button>`).join('')}${setup() ? '<p class="soft small">Deine Ausrüstung und Schwachstellen in dieser App werden durch die aus der Datei ersetzt.</p>' : ''}`;
  } catch (e) { F.$('#kimport').innerHTML = ''; err.textContent = e.message; }
}
async function doImport(b) {
  const p = people[+b.dataset.i];
  let saved = 0;
  const ok = await F.submit(b, F.$('#sheet .error'), async () => {
    for (let i = 0; i < p.sessions.length; i += 50) saved += (await F.api('POST', '/v1/sessions', { sessions: p.sessions.slice(i, i + 50) })).saved;
    const r = await F.api('PUT', '/v1/strength', p.setup); F.mem.del(PATCH); F.take(r.summary);
  });
  if (!ok) return;
  F.render(); const left = p.sessions.length - saved;
  F.openSheet('Übernommen', `<p>${count(saved, 'Einheit ist', 'Einheiten sind')} jetzt in dieser App.${left ? ` ${count(left, 'Einheit war', 'Einheiten waren')} zu alt oder nicht lesbar.` : ''}</p><p class="soft">Einheiten, die auch deine Uhr aufgezeichnet hat, zählen nur einmal. Trag neue Einheiten ab jetzt nur noch in dieser App ein.</p><button class="btn main" data-act="close">Fertig</button>`);
}

// ---------- Trainierte Einheiten ----------
const mapItems = l => l.exercises.filter(e => byId[e.id]).map(e => ({ exId: e.id, sets: e.sets }));
function logHtml(l, own) {
  const map = muscleMapHtml(mapItems(l));
  return `${map ? `<section class="box stack"><h3>Trainierte Muskeln</h3>${map}</section>` : ''}<section class="box stack"><h3>Übungen</h3><div>${l.exercises.map(e => `<div class="exrow"><span>${esc(e.name)}</span><span class="soft">${sets(e.sets)}</span></div>`).join('') || '<p class="soft">Keine Übungen eingetragen.</p>'}</div>${l.note ? `<p class="names">${esc(l.note)}</p>` : ''}${own ? `<button type="button" class="btn t-red" data-k="logdel" data-id="${esc(l.id)}">Krafteinheit löschen</button>` : ''}</section>`;
}
let history = null;
async function find(id) { return logs().find(l => l.id === id) || history?.find(l => l.id === id) || (history = (await F.api('GET', '/v1/strength')).logs).find(l => l.id === id); }
// Wird im Fenster einer Einheit aus dem Kalender gezeigt.
export async function fill(el, id) {
  try { const l = await find(id); if (el.isConnected) el.innerHTML = l ? logHtml(l, true) : ''; } catch (e) { if (el.isConnected) el.innerHTML = `<p class="soft small">Die Übungen lassen sich gerade nicht anzeigen. ${esc(e.message)}</p>`; }
}
async function openLog(id) {
  if (!queue().some(s => s.id === id)) { const day = F.allDays().find(d => d.units.some(u => u.log === id)); if (day) return F.doneSheet({ u: day.units.find(u => u.log === id), date: day.date }); }
  const l = await find(id); if (!l) return F.toast('Diese Einheit gibt es nicht mehr.');
  F.openSheet(esc(l.name || 'Kraft'), `<p class="soft">${F.dayText(l.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${minutes(l)}${l.rpe ? `, Anstrengung ${l.rpe} von 10` : ''}</p>${logHtml(l, true)}${F.ERR}`);
}
async function historySheet() {
  F.openSheet('Alle Einheiten', '<div id="khist" class="exlist"><p class="soft">Wird geladen …</p></div>');
  const put = (list, hint = '') => { const el = F.$('#khist'); if (el) el.innerHTML = hint + list.map(logRow).join(''); };
  try { history = (await F.api('GET', '/v1/strength')).logs; const ids = new Set(history.map(l => l.id)); put([...queue().filter(s => !ids.has(s.id)), ...history]); }
  catch { put(logs(), '<p class="soft small">Ohne Verbindung siehst du nur die letzten Einheiten.</p>'); }
}
async function deleteLog(b) {
  const id = b.dataset.id;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen?'; return; }
  const err = F.$('#sheet .error');
  if (await F.submit(b, err, async () => {
    if (!queue().some(s => s.id === id && s.refused)) { const r = await F.api('POST', '/v1/sessions', { deleted: [id], summary: true }); if (r.summary) F.take(r.summary); }
    const rest = queue().filter(s => s.id !== id); if (rest.length) writeKey(OPEN, rest); else F.mem.del(OPEN);
    history = null;
  })) { F.closeSheet(); F.render(); F.toast('Gelöscht'); }
}

// ---------- Trainingsbegleiter ----------
let wo = null, tick = null, audio = null, wake = null;
const layer = () => { let el = F.$('#workout'); if (!el) { el = document.createElement('div'); el.id = 'workout'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Training'); F.$('#sheet').before(el); } return el; };
export const active = () => !!wo;
function pending() {
  server();
  const s = readKey(RUN);
  if (!s || !Array.isArray(s.items) || !Array.isArray(s.results)) return null;
  if (Date.now() - s.savedAt > KEEP || s.items.some(it => !byId[it.exId])) { F.mem.del(RUN); return null; }
  return { ...s, done: s.results.reduce((n, r) => n + r.sets.length, 0), total: s.items.reduce((n, it) => n + it.sets, 0) };
}
function persist() { if (wo) { const { timer, ...rest } = wo; writeKey(RUN, { ...rest, savedAt: Date.now() }); } }
async function keepAwake(on) { try { if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); else if (!on && wake) { await wake.release(); wake = null; } } catch { /* geht nicht auf jedem Gerät */ } }
function sound() { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch { /* kein Ton */ } }
function beep(times) {
  try {
    for (let k = 0; k < times; k++) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + k * 0.25;
      o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); o.start(t); o.stop(t + 0.2);
    }
  } catch { /* kein Ton */ }
  try { navigator.vibrate?.(times > 1 ? [150, 80, 150] : 150); } catch { /* egal */ }
}
function openLayer() { sound(); F.closeSheet(); layer().hidden = false; F.$('#root').inert = true; document.body.classList.add('training'); keepAwake(true); draw(); layer().scrollTop = 0; }
function closeLayer() { stopTimer(); wo = null; F.mem.del(RUN); keepAwake(false); const el = layer(); el.hidden = true; el.innerHTML = ''; F.$('#root').inert = false; document.body.classList.remove('training'); F.render(); scrollTo(0, 0); }
// unit: geplante Einheit im Kalender, die dieses Training erfüllt
function begin(s, unit = null) {
  if (!s.items.length) return;
  if (pending()) return F.toast('Setze zuerst dein angefangenes Training in der Übersicht fort oder verwirf es.');
  wo = { id: 'fw-' + crypto.randomUUID(), unit, phaseKey: s.phaseKey, key: s.key, quick: s.quick || null, title: title(s), equipment: equipmentOf(s), items: s.items.map(it => ({ ...it })), results: s.items.map(it => ({ exId: it.exId, sets: [] })), extra: [], i: 0, set: 0, input: null, mode: 'work', timer: null, startedAt: Date.now() };
  openLayer();
}
function resume() {
  const s = pending(); if (!s) return F.render();
  const { done, total, savedAt, ...rest } = s;
  wo = { ...rest, extra: rest.extra || [], timer: null, startedAt: Date.now() - (savedAt - s.startedAt) }; // Die Unterbrechung zählt nicht zur Dauer.
  openLayer();
}
export function reset() { if (wo) { stopTimer(); wo = null; keepAwake(false); const el = layer(); el.hidden = true; el.innerHTML = ''; F.$('#root').inert = false; document.body.classList.remove('training'); } history = null; plot = null; people = null; quick = null; ctx = null; }

const cur = () => wo.items[wo.i], total = () => wo.items.reduce((n, it) => n + it.sets, 0), doneSets = () => wo.results.reduce((n, r) => n + r.sets.length, 0);
function stopTimer() { clearInterval(tick); tick = null; if (wo) wo.timer = null; }
function startTimer(kind, parts, end) { stopTimer(); wo.timer = { kind, parts, n: 0, until: Date.now() + parts[0].sec * 1000, from: Date.now(), end }; tick = setInterval(clock, 250); }
const leftNow = t => (t.until - (t.paused || Date.now())) / 1000;
function clock() {
  const t = wo?.timer; if (!t) return;
  if (leftNow(t) <= 0) {
    if (t.n + 1 < t.parts.length) { t.n++; t.until = Date.now() + t.parts[t.n].sec * 1000; beep(1); } else { const end = t.end; stopTimer(); beep(2); end(); return; }
  }
  const c = F.$('#kclock'), l = F.$('#kpart'); if (c) c.textContent = mmss(leftNow(t)); if (l) l.textContent = t.parts[t.n].label;
}
function hold() {
  const it = cur(), side = byId[it.exId].perSide;
  startTimer('work', side ? [{ label: 'Erste Seite', sec: it.time }, { label: 'Seite wechseln', sec: 5 }, { label: 'Zweite Seite', sec: it.time }] : [{ label: 'Halten', sec: it.time }], () => record({ sec: it.time }));
  draw();
}
function record(set) {
  const rest = cur().rest; wo.results[wo.i].sets.push(set); wo.input = null;
  const done = n => wo.results[n].sets.length, open = wo.items.findIndex((x, n) => n > wo.i && done(n) < x.sets);
  const next = done(wo.i) < cur().sets ? [wo.i, done(wo.i)] : open > 0 ? [open, done(open)] : null;
  if (!next) { stopTimer(); wo.mode = 'finish'; draw(); layer().scrollTop = 0; return; }
  const moved = next[0] !== wo.i; [wo.i, wo.set] = next;
  startTimer('rest', [{ label: 'Pause', sec: rest }], afterRest); draw(); if (moved) layer().scrollTop = 0;
}
// Nach der Pause startet eine Übung auf Zeit von selbst, bei Wiederholungen drückst du „Satz fertig“.
const afterRest = () => { if (cur().time) hold(); else draw(); };
const step = (id, label, value, by) => `<div class="field"><label for="${id}">${label}</label><div class="stepper"><button type="button" data-k="step" data-for="${id}" data-by="${-by}" aria-label="${label} weniger">−</button><input id="${id}" type="text" inputmode="decimal" autocomplete="off" value="${short(value)}"><button type="button" data-k="step" data-for="${id}" data-by="${by}" aria-label="${label} mehr">+</button></div></div>`;
const setText = x => (x.sec ? `${x.sec} s` : `${num(x.reps)}${x.kg ? ` × ${short(x.kg)}` : ''}`);
function drawWork() {
  const it = cur(), ex = byId[it.exId], got = wo.results[wo.i].sets, tip = tipFor(it), prev = got.at(-1), t = wo.timer, heavy = WEIGHTED.has(ex.eq), weak = weakMatches(ex, weakKeys());
  const input = wo.input || { reps: prev?.reps ?? it.reps, kg: prev?.kg ?? tip.weight ?? 0 }, resting = t?.kind === 'rest', holding = t?.kind === 'work', part = new Set(wo.items.map(x => x.part)).size > 1 ? blockLabel(it.part, wo.items).split(' · ').at(-1) : '';
  return `<div class="row"><button class="link" data-k="overview">Übung ${wo.i + 1} von ${wo.items.length}${part ? ` · ${esc(part)}` : ''}</button><button class="link" data-k="quit">Beenden</button></div>${F.bar(doneSets() / total() * 100)}
    <h1>${esc(ex.name)}</h1>${ex.ai ? picture(ex) : `<section class="card pic">${picture(ex)}</section>`}
    <div class="setrow" style="grid-template-columns:repeat(${Math.max(it.sets, got.length)},minmax(0,1fr))">${Array.from({ length: Math.max(it.sets, got.length) }, (_, n) => (got[n] ? `<button class="ok" data-k="editset" data-n="${n}" aria-label="Satz ${n + 1} ändern">Satz ${n + 1}<b>${setText(got[n])}</b></button>` : `<div class="${n === wo.set ? 'now' : ''}">Satz ${n + 1}<b>${n === wo.set ? 'jetzt' : '–'}</b></div>`)).join('')}</div>
    <p><b>${it.time ? `${it.time} Sekunden` : count(it.reps, 'Wiederholung', 'Wiederholungen')}${perSide(ex)}</b>${tip.text && !prev ? `<br><span class="soft small">${esc(tip.text)}</span>` : ''}</p>
    ${it.time
    ? (holding ? `<div class="hold"><b id="kclock">${mmss(leftNow(t))}</b><span class="soft" id="kpart">${t.parts[t.n].label}</span></div><button class="btn main" data-k="pause">${t.paused ? 'Fortsetzen' : 'Anhalten'}</button><button class="btn" data-k="early">Früher beenden</button>` : `<button class="btn main" data-k="hold">Zeit starten</button><button class="btn" data-k="byhand">Ohne Uhr abhaken</button>`)
    : `<div class="${heavy ? 'pair' : ''}">${step('kreps', 'Wiederholungen', input.reps, 1)}${heavy ? step('kkg', ex.eq === 'stange' ? 'Zusatzgewicht in kg' : 'Gewicht in kg', input.kg, ex.eq === 'gym' ? 2.5 : 1) : ''}</div><button class="btn main" data-k="set">Satz fertig</button>`}
    ${resting ? `<div class="rest"><div><span class="small" id="kpart">Pause</span><b id="kclock">${mmss(leftNow(t))}</b></div><button data-k="plus">+15 s</button><button data-k="skiprest">Weiter</button></div>` : ''}
    <details><summary>Ausführung</summary><div class="text"><p>${esc(ex.cue)}</p>${weak.length ? `<p class="soft">Arbeitet an deiner Schwachstelle: ${esc(weak.map(k => WEAK_SPOTS[k]).join(', '))}</p>` : ''}</div></details>
    <div class="pair"><button class="btn line" data-k="swaprun">Tauschen</button><button class="btn line" data-k="skip">Überspringen</button></div>`;
}
const results = () => [...wo.results, ...wo.extra].filter(r => r.sets.length);
function drawFinish() {
  const list = results(), n = list.reduce((a, r) => a + r.sets.length, 0), min = Math.max(1, Math.round((Date.now() - wo.startedAt) / 60000)), map = muscleMapHtml(list);
  return `<h1>${n ? 'Geschafft!' : 'Training beenden?'}</h1><p class="soft">${esc(wo.title)}, ${count(min, 'Minute', 'Minuten')}, ${count(n, 'Satz', 'Sätze')}</p>${map ? F.card(`<div class="stack"><h2>Trainierte Muskeln</h2>${map}</div>`) : ''}
    ${n ? `<form id="kfinish" class="stack"><section class="card stack"><fieldset><legend>Wie anstrengend war es?</legend><div class="seg ten">${Array.from({ length: 10 }, (_, i) => i + 1).map(x => `<label><input type="radio" name="rpe" value="${x}" ${wo.rpe === x ? 'checked' : ''}>${x}</label>`).join('')}</div><div class="row ends soft small" aria-hidden="true"><span>1 = sehr leicht</span><span>10 = alles gegeben</span></div></fieldset><p class="soft small">Danach richtet sich dein Gewicht beim nächsten Mal.</p><label class="field">Notiz (freiwillig)<textarea name="note" rows="2" maxlength="300">${esc(wo.note || '')}</textarea></label></section>${F.ERR}<button class="btn main">Speichern</button></form>` : ''}
    ${doneSets() < total() ? '<button class="btn" data-k="back">Weiter trainieren</button>' : ''}<button class="btn t-red" data-k="discard">Verwerfen</button>`;
}
function draw() {
  const el = layer(), old = el.querySelector('.anim-box[data-ex]'), open = el.querySelector('details')?.open && old?.dataset.ex === cur().exId;
  el.innerHTML = `<div class="run">${wo.mode === 'finish' ? drawFinish() : drawWork()}</div>`;
  // Dasselbe Bild nicht neu laden, sonst flackert es nach jedem Satz.
  const box = el.querySelector('.anim-box[data-ex]');
  if (box && old?.dataset.ex === box.dataset.ex && old.firstChild) box.replaceWith(old); else mount(el);
  if (open) el.querySelector('details').open = true;
  persist();
}
const keepInput = () => { if (wo && F.$('#kreps')) wo.input = { reps: parseNum(F.$('#kreps').value), kg: parseNum(F.$('#kkg')?.value) }; };
const forms = {
  kfinish(f) {
    const s = toSession({ ...wo, results: results() }, { now: Date.now(), tz: F.tz(), rpe: +f.rpe.value || null, note: f.note.value.trim() });
    if (!writeKey(OPEN, [...queue().filter(x => x.id !== s.id), s])) { f.querySelector('.error').textContent = 'Auf diesem Gerät ist kein Platz mehr. Dein Training ist noch offen, gespeichert wurde nichts.'; return; }
    closeLayer(); sendNow('Training gespeichert');
  },
  async kraftsetup(f) {
    const d = new FormData(f), days = DAYS.map((_, i) => d.get('day' + i));
    if (f.dataset.part === 'gear' && days.every(x => x === 'off')) { f.querySelector('.error').textContent = 'Bitte wähle mindestens einen Tag für dein Krafttraining.'; return; }
    F.closeSheet(); await change(f.dataset.part === 'weak' ? { weak: d.getAll('weak'), weakness: d.get('weakness') || '' } : { level: +d.get('level') || 1, equipment: [...d.getAll('equipment'), ...(days.includes('gym') ? ['gym'] : [])], days, own: [], ...(d.has('perweek') ? { perWeek: +d.get('perweek') } : {}) });
  },
  kweight(f) {
    const v = f.kg.value.trim().replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(v) || +v > 500) { f.querySelector('.error').textContent = 'Bitte gib ein Gewicht zwischen 0 und 500 kg ein.'; return; }
    change({ weights: { [shown.it.exId]: { kg: +v, at: Date.now() } } }); ctx.open();
  },
  ktest(f) {
    const id = f.dataset.id, v = f.value.value.trim().replace(',', '.'), date = f.date.value, err = f.querySelector('.error'), day = new Date(Date.parse(F.isoToday() + 'T12:00:00Z') - 400 * 864e5).toISOString().slice(0, 10);
    if (!/^\d+(\.\d+)?$/.test(v) || +v > 3600) { err.textContent = 'Bitte gib eine Zahl zwischen 0 und 3600 ein.'; return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > F.isoToday() || date < day) { err.textContent = 'Bitte wähle einen Tag aus den letzten 400 Tagen.'; return; }
    change({ tests: { [`${id}:${date}`]: Math.round(+v) } }); testSheet(id);
  },
  keditset(f) { const x = wo.results[wo.i].sets[+f.dataset.n]; if (x.sec) x.sec = Math.round(parseNum(f.a.value)); else { x.reps = Math.round(parseNum(f.a.value)); if (f.b) x.kg = parseNum(f.b.value); } wo.input = null; F.closeSheet(); draw(); },
};

const act = {
  prog: b => progressSheet(b.dataset.id, b.dataset.from), proglist: progressList, tests: testsSheet, test: b => testSheet(b.dataset.id),
  progback: b => (b.dataset.from === 'ex' ? exerciseSheet(shown.it, shown) : progressList()),
  testdel: b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Wirklich löschen?'; return; } change({ tests: { [b.dataset.key]: null } }, 'Gelöscht'); testSheet(b.dataset.key.split(':')[0]); },
  setup: setupSheet, import: importSheet, library: () => library(), quick: () => quickSheet(), history: historySheet, resume,
  exdel: deleteExercise, weak: weakSheet, session: () => spontaneous(), choose: b => spontaneous(b.dataset.key),
  exback: () => (shown.list === 'lib' ? library(byId[shown.it.exId].cat) : shown.list === 'quick' ? quickSheet() : ctx.open()),
  retry: () => { writeKey(OPEN, queue().map(({ refused, ...s }) => s)); sendNow('Gesendet'); },
  dropask: b => F.openSheet('Wirklich verwerfen?', `<p>${b.dataset.run ? 'Die Sätze dieses angefangenen Trainings gehen verloren.' : 'Die nicht angenommenen Einheiten werden von diesem Gerät gelöscht.'}</p><button class="btn danger" data-k="${b.dataset.run ? 'droprun' : 'droprefused'}">Verwerfen</button><button class="btn" data-act="close">Abbrechen</button>`),
  droprun: () => { F.mem.del(RUN); F.closeSheet(); F.render(); },
  droprefused: () => { const q = queue().filter(s => !s.refused); if (q.length) writeKey(OPEN, q); else F.mem.del(OPEN); F.closeSheet(); F.render(); },
  start: b => begin(ctx.s, b.dataset.replace ? ctx.plan?.id : null), startquick: () => begin(quick),
  startplan: b => { const s = assigned(F.isoToday()).of[b.dataset.id]; if (s) begin(s, b.dataset.id); },
  ex: b => { const l = b.dataset.list, s = l === 'quick' ? quick : ctx.s; exerciseSheet(s.items[+b.dataset.i], { list: l }); },
  lib: b => exerciseSheet({ exId: b.dataset.id }, { list: 'lib' }),
  swap: swapSheet, swaprun: () => { keepInput(); shown = { list: 'run' }; swapSheet(); }, swapto: b => swapTo(b.dataset.id, b),
  unweight: () => { change({ weights: { [shown.it.exId]: null } }); ctx.open(); }, unswap: () => { F.closeSheet(); change({ swaps: null }, 'Zurückgesetzt'); },
  q: b => { const { name, v } = b.dataset, p = { type: 'dehnen', when: 'frei', minutes: 10, ...readKey(QUICK), [name]: name === 'minutes' ? +v : v }; if (!quickMinutes(p.type).includes(p.minutes)) p.minutes = p.type === 'studio' ? 60 : 10; writeKey(QUICK, p); quickSheet(); },
  reroll: () => quickSheet((quick.quick.seed + 1) % 1000),
  doimport: doImport, log: b => openLog(b.dataset.id).catch(e => F.toast(e.message)), logdel: deleteLog,
  step: b => { const i = document.getElementById(b.dataset.for); i.value = short(Math.max(0, parseNum(i.value) + +b.dataset.by)); keepInput(); persist(); },
  set: () => { const heavy = F.$('#kkg'); record({ reps: Math.round(parseNum(F.$('#kreps').value)), ...(heavy ? { kg: parseNum(heavy.value) } : {}) }); },
  hold, byhand: () => record({ sec: cur().time }),
  pause: () => { const t = wo.timer; if (t.paused) { const gap = Date.now() - t.paused; t.until += gap; t.from += gap; t.paused = null; } else t.paused = Date.now(); draw(); },
  early: () => { const t = wo.timer, time = cur().time, el = Math.round(((t.paused || Date.now()) - t.from) / 1000), sec = t.n === 0 ? el : t.n === 1 ? time : el - time - 5; stopTimer(); record({ sec: Math.max(1, Math.min(time, sec)) }); },
  plus: () => { if (wo.timer) { wo.timer.until += 15000; clock(); } }, skiprest: () => { keepInput(); stopTimer(); afterRest(); },
  // Übersicht: zu jeder Übung springen, auch um einen früheren Satz zu ändern.
  overview: () => { keepInput(); F.openSheet('Alle Übungen im Training', `<div class="exlist">${wo.items.map((it, i) => `<button class="exrow" data-k="jump" data-i="${i}" ${i === wo.i ? 'aria-current="true"' : ''}><span>${esc(byId[it.exId].name)}</span><span class="soft">${wo.results[i].sets.length} von ${it.sets}</span></button>`).join('')}</div>`); },
  jump: b => { F.closeSheet(); if (+b.dataset.i === wo.i) return; stopTimer(); wo.input = null; wo.i = +b.dataset.i; wo.set = wo.results[wo.i].sets.length; draw(); layer().scrollTop = 0; },
  skip: () => { stopTimer(); wo.input = null; if (wo.i + 1 < wo.items.length) { wo.i++; wo.set = wo.results[wo.i].sets.length; } else wo.mode = 'finish'; draw(); layer().scrollTop = 0; },
  quit: () => { stopTimer(); wo.mode = 'finish'; draw(); layer().scrollTop = 0; },
  back: () => { const f = F.$('#kfinish'); if (f) { wo.rpe = +f.rpe.value || null; wo.note = f.note.value; } wo.i = Math.max(0, wo.items.findIndex((x, n) => wo.results[n].sets.length < x.sets)); wo.set = wo.results[wo.i].sets.length; wo.mode = 'work'; draw(); },
  discard: b => { if (!results().length || b.dataset.sure) closeLayer(); else { b.dataset.sure = '1'; b.textContent = 'Wirklich alle Sätze verwerfen?'; } },
  editset: b => { keepInput(); const n = +b.dataset.n, x = wo.results[wo.i].sets[n], heavy = 'kg' in x; F.openSheet(`Satz ${n + 1} ändern`, `<form id="keditset" class="stack" data-n="${n}"><label class="field">${x.sec ? 'Sekunden' : 'Wiederholungen'}<input name="a" type="text" inputmode="numeric" value="${short(x.sec || x.reps)}"></label>${heavy ? `<label class="field">Gewicht in kg<input name="b" type="text" inputmode="decimal" value="${short(x.kg)}"></label>` : ''}<button class="btn main">Übernehmen</button></form>`); },
};
export const open = k => act[k]();

export function init(tools) {
  F = tools; Object.assign(F.forms, forms);
  document.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b || b.disabled) return; if (wo) sound(); act[b.dataset.k]?.(b); });
  document.addEventListener('change', e => {
    const t = e.target;
    if ('klib' in t.dataset) library(t.value);
    if ('kfile' in t.dataset && t.files[0]) readFile(t);
  });
  document.addEventListener('input', e => { if (e.target.closest('#workout .stepper')) { keepInput(); persist(); } });
  for (const type of ['pointerdown', 'pointermove']) document.addEventListener(type, e => { if (e.target.closest?.('[data-kchart]')) probe(e); });
  // Beim Wechsel in eine andere App gibt das Gerät den Bildschirm wieder frei.
  document.addEventListener('visibilitychange', () => { if (wo && !document.hidden) { keepAwake(true); clock(); } });
}
