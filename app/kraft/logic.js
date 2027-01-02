// Krafttraining: reine Rechenregeln der App. Läuft auf dem Gerät, damit im Studio alles auch ohne Netz geht.
// data.js, plan.js, anim.js, anims.js und musclemap.js stammen unverändert aus der Athletik-App (Bilder verkleinert).
import { byId, EQUIPMENT, EXERCISES, TESTS, WEAK_SPOTS } from './data.js';
import { alternatives, buildWeek, eqSet, estimateMinutes } from './plan.js';
import { MUSCLES } from './anims.js';

export const WEIGHTED = new Set(['kh', 'gym', 'stange']);
export const STEP_UP = { gym: 2.5, stange: 2.5, kh: 2 };
export const kg = v => `${Number(v).toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg`;
export const parseNum = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : 0; };
const plusDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const mondayOf = iso => plusDays(iso, -((new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7));

// ---------- Eigene Übungen ----------
// Von der KI vorgeschlagen und vom Nutzer aufgenommen. Sie stehen neben den festen Übungen, in A, B und C und Quick Sessions kommen sie nicht von selbst (libOnly).
export function useCustom(list = []) {
  for (let i = EXERCISES.length - 1; i >= 0; i--) if (EXERCISES[i].ai) { delete byId[EXERCISES[i].id]; delete MUSCLES[EXERCISES[i].id]; EXERCISES.splice(i, 1); }
  for (const e of list) { if (byId[e.id]) continue; EXERCISES.push(e); byId[e.id] = e; MUSCLES[e.id] = { work: e.work || [], ...(e.pattern === 'mob_stretch' ? { stretch: true } : {}) }; }
}

// ---------- Einstellungen ----------
const EMPTY = { level: null, equipment: [], days: [], weak: [], weakness: '', own: [], swaps: {}, weights: {}, tests: {} };
const MAPS = ['swaps', 'weights', 'tests'];
const patchMap = (old, p) => { if (p === null) return {}; const o = { ...old, ...p }; for (const k in o) if (o[k] === null) delete o[k]; return o; };
// Was noch nicht beim Server ist, gilt auf dem Gerät schon. Gleiche Regeln wie mergeSetup im Server.
export function mergeSetup(old, patch) {
  if (!old && !patch) return null;
  const out = { ...EMPTY, ...old, ...patch };
  for (const k of MAPS) out[k] = patch && k in patch ? patchMap(old?.[k], patch[k]) : { ...old?.[k] };
  return out;
}
// Zwei noch nicht gesendete Änderungen zu einer zusammenfassen, null (löschen) bleibt erhalten.
export function joinPatch(a, b) {
  const out = { ...a, ...b };
  for (const k of MAPS) if (a?.[k] && b?.[k]) out[k] = { ...a[k], ...b[k] };
  return out;
}

// ---------- Trainingstage ----------
// days (seit 1.56): je Wochentag ab Montag „gym“ (Studio), „home“ (zu Hause) oder „off“ (kein Krafttraining). Leer heißt: nie festgelegt, dann gelten equipment und own wie früher.
export const PLACES = { gym: 'Studio', home: 'Zuhause', off: 'Kein' };
export const placeOn = (setup, date) => (setup?.days?.length === 7 ? setup.days[(new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7] : null);
// Geräte an einem Tag. Trainiert jemand spontan an einem Tag ohne Krafttraining, gilt die Ausrüstung von zu Hause.
export const gearOn = (setup, date) => { const place = placeOn(setup, date), all = setup?.equipment || []; return place === null ? null : place === 'gym' ? [...new Set([...all, 'gym'])] : all.filter(k => k !== 'gym'); };

// ---------- Athletik-Tests ----------
// Gespeichert als „plank:2026-03-09“ → Wert. Liegt der letzte Wert unter dem Richtwert, zählt das wie eine Schwachstelle (weakSpots in plan.js).
export const testList = (tests = {}) => Object.entries(tests).map(([k, value]) => ({ testId: k.split(':')[0], date: k.split(':')[1], value })).sort((x, y) => x.date.localeCompare(y.date));

// Die Phase richtet sich nach dem nächsten Hauptwettkampf. Zwei Wochen danach ist Übergang, außer der nächste ist schon nah.
export function raceDate(season, today) {
  const main = (season?.races || []).filter(r => r.main || r.id === season.main).map(r => r.date).sort();
  const next = main.find(d => d >= today), past = main.filter(d => d < today).at(-1);
  if (past && past >= plusDays(today, -14) && !(next && next <= plusDays(today, 56))) return past;
  return next || '';
}
export function athlete({ setup, season, today, perWeek, experience }) {
  const s = { ...EMPTY, ...setup }, now = gearOn(s, today); // mit Trainingstagen gelten die Geräte von heute, assign nimmt die des geplanten Tages
  return {
    level: s.level || { neu: 1, etwas: 2, viel: 3 }[experience] || 1, sessionsPerWeek: Math.max(1, Math.min(3, perWeek || 2)),
    equipment: now || s.equipment, setup: { days: s.days, equipment: s.equipment }, weakSpots: s.weak, weakness: s.weakness, sessionSetup: now ? [] : s.own.map(e => ({ equipment: e })), swaps: s.swaps, tests: testList(s.tests), raceDate: raceDate(season, today),
  };
}
const noon = iso => new Date(iso + 'T12:00:00');
export const weekOf = (a, today) => buildWeek(a, noon(today));
export const dateOf = noon;
// Welche Einheiten der Woche sind schon trainiert? Quick Sessions zählen nicht.
export const doneKeys = (logs, today) => new Set(logs.filter(l => l.plan && !l.quick && l.date >= mondayOf(today) && l.date <= today).map(l => l.plan.key));
// Der Kalender legt Tag und Dauer fest, die Übungen kommen von hier: Die offenen Krafteinheiten einer Woche bekommen der Reihe nach A, B und C.
// Hat der KI-Coach die Übungen gewählt (mit Kennung, seit 1.16), gelten sie. Übungen aus KI-Plänen bis 1.13 haben keine Kennung und bleiben, wie sie sind.
// trained: Pläne, deren Training noch auf Netz wartet.
export const isCoached = p => p.sport === 'strength' && !!p.exercises?.length && p.exercises.every(e => e.id);
export const isOpen = p => p.sport === 'strength' && !p.off && !p.missed && (!p.exercises?.length || isCoached(p));
// Liegt eine KI-Einheit an einem Tag ohne das nötige Gerät, zum Beispiel nach dem Verschieben, zeigt die App eine passende Übung mit demselben Muster (from: Kennung im Plan). Selbst zusammengestellte bleiben, wie sie sind.
function coached(p, phaseKey, a) {
  const gear = gearOn(a.setup, p.date), has = eqSet(gear || []), used = p.exercises.map(e => e.id);
  const fitting = e => {
    if (!gear || p.own || has.has(byId[e.id].eq)) return {};
    const x = alternatives(e.id, a, gear, used).find(x => x.type === byId[e.id].type && !x.libOnly); if (!x) return {};
    used.push(x.id); return { exId: x.id, from: e.id, why: '' };
  };
  return { key: 'K', coach: true, planId: p.id, title: p.name || 'Krafteinheit', phaseKey, ...(gear ? { equipment: gear } : {}), items: p.exercises.filter(e => byId[e.id]).map((e, i) => ({ slot: `k${i}`, part: e.part, ...(e.part === 'act' ? { act: true } : {}), exId: e.id, sets: e.sets, reps: e.count, time: e.time, rest: e.rest, why: e.why || '', ...fitting(e) })) };
}
export function assign({ a, today, monday, plans, logs, trained = new Set() }) {
  const now = monday === mondayOf(today), ref = now ? today : monday, done = now ? doneKeys(logs, today) : new Set();
  const all = plans.filter(p => isOpen(p) && !trained.has(p.id)), own = all.filter(isCoached), open = all.filter(p => !isCoached(p)).sort((x, y) => x.date.localeCompare(y.date) || (x.created || 0) - (y.created || 0));
  const week = equipment => weekOf({ ...a, equipment, sessionsPerWeek: Math.min(3, Math.max(a.sessionsPerWeek, all.length + done.size)) }, ref), w = week(a.equipment);
  const on = (s, p) => { const gear = gearOn(a.setup, p.date); return gear ? week(gear).sessions[s.index] : s; };
  const free = w.sessions.filter(s => !done.has(s.key)), list = free.length ? free : w.sessions;
  return { phase: w.phase, of: Object.fromEntries([...open.map((p, i) => [p.id, fit(on(list[i % list.length], p), p)]), ...own.map(p => [p.id, coached(p, w.phase.key, a)])]) };
}
// Passt eine Einheit an die geplante Dauer an: erst weniger Sätze in den hinteren Übungen, dann weniger Dehnen und Aktivieren, zuletzt weniger Übungen.
// Nach „leichter“ aus der Erholung bleiben etwa zwei Drittel der Sätze. Länger als die Regeln macht sie nie.
export function fit(s, { dur = 0, adapt = null } = {}) {
  let items = s.items.map(x => ({ ...x }));
  if (adapt?.kind === 'light') items = items.map(x => (x.part === 'main' ? { ...x, sets: Math.max(1, Math.round(x.sets * 2 / 3)) } : x));
  const over = () => dur > 0 && estimateMinutes({ items }) > dur / 60 + 2, main = () => items.filter(x => x.part === 'main');
  const drop = x => { items = items.filter(y => y !== x); };
  for (const x of main().reverse()) while (over() && x.sets > 2) x.sets--;
  for (const part of ['cool', 'act', 'warm']) while (over() && items.filter(x => x.part === part).length > 1) drop(items.filter(x => x.part === part).at(-1));
  while (over() && main().length > 3) drop(main().at(-1));
  return { ...s, items };
}

// ---------- Gewicht ----------
// Doppelte Steigerung: erst alle Sätze mit der Ziel-Wiederholungszahl schaffen, dann bei Anstrengung bis 8 das Gewicht erhöhen.
// hold: Die Empfehlung für heute rät von einer Steigerung ab.
export function suggestion(it, last, hold = false) {
  const ex = byId[it.exId];
  if (it.time || it.act || ex.cat === 'mobility' || !last) return null;
  const reps = last.sets.map(x => x.reps || 0), all = last.sets.length >= it.sets && reps.every(r => r >= it.reps), missed = reps.some(r => r <= it.reps - 3);
  const easy = last.rpe !== null && last.rpe !== undefined && last.rpe <= 8, felt = last.rpe ? `, Anstrengung ${last.rpe} von 10` : '';
  const most = `${last.sets.length} × ${Math.min(...reps)}${reps.some(r => r !== reps[0]) ? ' oder mehr' : ''}`;
  if (!WEIGHTED.has(ex.eq)) return all && easy && !hold ? { text: `Letztes Mal alles geschafft${felt}. Führe die Übung heute langsamer aus oder tausche sie gegen eine schwerere.` } : null;
  const w = Math.max(0, ...last.sets.map(x => x.kg || 0)), most1 = Math.max(...reps), step = STEP_UP[ex.eq], before = `Letztes Mal ${most} mit ${kg(w)}${felt}.`;
  if (!w) return { weight: 0, text: `Letztes Mal ${most} ohne Gewicht${felt}. Beginne mit einem leichten Gewicht.` };
  // Alle Sätze weit unter dem Ziel, zum Beispiel nach einem Wechsel von schweren Fünfern auf zwölf Wiederholungen: Gewicht nach Epley schätzen, abgerundet, mindestens eine Stufe leichter.
  if (missed && most1 > 0 && most1 <= it.reps - 3 && w > step) {
    const less = Math.max(step, Math.min(w - step, Math.floor(w * (1 + most1 / 30) / (1 + it.reps / 30) / step) * step));
    return { weight: less, text: `${before} Für ${it.reps} Wiederholungen brauchst du weniger. Vorschlag heute, geschätzt: ${kg(less)}.` };
  }
  if (all && easy && hold) return { weight: w, text: `${before} Heute nicht steigern: Bleib bei diesem Gewicht.` };
  if (all && easy) return { weight: w + step, text: `${before} Vorschlag heute: ${kg(w + step)}.` };
  if (all) return { weight: w, text: `${before} Alles geschafft${last.rpe ? ', aber anstrengend' : ''}: Bleib bei diesem Gewicht.` };
  if (missed && w > step) return { weight: w - step, text: `${before} Das war deutlich unter ${it.reps} Wiederholungen. Vorschlag heute: ${kg(w - step)}.` };
  return { weight: w, text: `${before} Bleib bei diesem Gewicht, bis alle Sätze mit ${it.reps} Wiederholungen klappen.` };
}
// Von Hand eingetragen gilt bis zum nächsten Training mit dieser Übung, danach zählt wieder der Vorschlag.
export function planned(it, last, weights = {}, hold = false) {
  const ex = byId[it.exId], tip = suggestion(it, last, hold), own = weights[it.exId];
  if (!WEIGHTED.has(ex.eq) || it.time) return { weight: null, text: tip?.text || '' };
  if (own && !(last && last.at > own.at)) return { weight: own.kg, own: true, text: `Dein eingetragenes Gewicht: ${kg(own.kg)}.${tip && tip.weight !== own.kg ? ` ${tip.text}` : ''}` };
  const w = last ? Math.max(0, ...last.sets.map(x => x.kg || 0)) : null;
  return { weight: tip?.weight ?? w, text: tip?.text || '' };
}

// ---------- Fortschritt je Übung ----------
// Ein Punkt je Tag. Mit Gewicht zählt das schwerste Gewicht, bei Übungen auf Zeit die längste Zeit, sonst die meisten Wiederholungen in einem Satz.
export function progress(logs, exId) {
  const rows = logs.flatMap(l => l.exercises.filter(e => e.id === exId && e.sets?.length).map(e => ({ date: l.date, sets: e.sets })));
  const top = (r, k) => Math.max(0, ...r.sets.map(s => s[k] || 0)), key = ['kg', 'sec'].find(k => rows.some(r => top(r, k))) || 'reps', days = {};
  for (const r of rows) { const value = top(r, key); if (value && !(days[r.date]?.value >= value)) days[r.date] = { date: r.date, value, sets: r.sets }; }
  const points = Object.values(days).sort((x, y) => x.date.localeCompare(y.date)); if (!points.length) return null;
  const best = points.reduce((b, p) => (p.value > b.value ? p : b));
  return { key, unit: { kg: 'kg', sec: 's', reps: 'Wdh.' }[key], points, first: points[0], last: points.at(-1), best, change: points.at(-1).value - points[0].value };
}
// Runde Werte für die Achse, höchstens fünf Linien.
export function axis(values) {
  const lo = Math.min(...values), hi = Math.max(...values), span = Math.max(hi - lo, 4), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => span / s <= 3) || 2000;
  const from = Math.max(0, Math.floor(lo / step) * step), to = Math.max(from + step, Math.ceil(hi / step) * step);
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
}

// ---------- Muskeln für den Server ----------
// Der erste Muskel und große Muskeln zählen voll, Helfer halb. Annahme: Hüfte seitlich zählt zum Gesäß, Adduktoren zum Beinbeuger. Dehnen ermüdet nicht.
const MAP = { quad: ['quads'], ham: ['hams'], glute: ['glutes'], gmed: ['glutes'], add: ['hams'], calf: ['calves'], abs: ['abs'], lowback: ['lowback'], chest: ['chest'], back: ['lats', 'upperback'], bic: ['biceps'], tri: ['triceps'], fore: ['forearms'] };
const BIG = new Set(['quad', 'ham', 'glute', 'chest', 'back', 'calf']);
export function muscles(exId) {
  const m = MUSCLES[exId], pattern = byId[exId]?.pattern, primary = new Set(), secondary = new Set();
  if (!m || m.stretch || byId[exId]?.cat === 'mobility') return { primary: [], secondary: [] };
  [...new Set((m.work || []).map(k => k.replace(/[12]$/, '')))].forEach((k, i) => {
    const to = k === 'back' && pattern === 'shoulder' ? ['upperback'] : k === 'delt' ? [pattern === 'push' ? 'fdelt' : pattern === 'pull' || pattern === 'shoulder' ? 'rdelt' : 'sdelt'] : MAP[k] || [];
    to.forEach(x => (i === 0 || (BIG.has(k) && !pattern?.startsWith('core')) ? primary : secondary).add(x));
  });
  return { primary: [...primary], secondary: [...secondary].filter(x => !primary.has(x)) };
}
const exercise = (exId, sets) => ({ id: exId, name: byId[exId]?.name || exId, muscles: muscles(exId), sets });

// ---------- Einheit für den Server ----------
export const localDate = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
export function toSession(w, { now, tz, rpe, note }) {
  const min = Math.max(1, Math.min(240, Math.round((now - w.startedAt) / 60000)));
  // Über Mitternacht zählt der Tag, an dem du angefangen hast.
  return {
    id: w.id, date: localDate(now - min * 60000, tz), start: now - min * 60000, end: now, name: w.title, sig: '1', plan: { phase: w.phaseKey, key: w.key }, ...(w.quick ? { quick: true } : {}), ...(w.unit ? { unit: w.unit } : {}),
    ...(rpe ? { rpe } : {}), ...(note ? { note } : {}), exercises: w.results.filter(r => r.sets.length).map(r => exercise(r.exId, r.sets)),
  };
}

// ---------- Sicherungsdatei der Athletik-App ----------
export function readBackup(text, tz) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('Diese Datei ist nicht lesbar.'); }
  if (!Array.isArray(d?.athletes)) throw new Error('Das ist keine Sicherungsdatei der Athletik-App.');
  const people = d.athletes.filter(a => a && a.id).map(a => ({ name: String(a.name || 'Ohne Namen').slice(0, 60), setup: importSetup(a), sessions: importLogs(a, tz) }));
  if (!people.length) throw new Error('In dieser Datei steht niemand.');
  return people;
}
function importSetup(a) {
  const list = (v, all) => (Array.isArray(v) ? v.filter(x => x in all && x !== 'koerper') : []);
  const weights = {}; for (const [k, v] of Object.entries(a.weights || {})) if (byId[k] && v?.kg >= 0) weights[k] = { kg: v.kg, at: Date.parse(v.at) || 1 };
  const swaps = {}; for (const [k, v] of Object.entries(a.swaps || {})) if (byId[v]) swaps[k] = v;
  const tests = {}; for (const t of Array.isArray(a.tests) ? a.tests : []) { const date = String(t?.date).slice(0, 10), v = t?.value; if (TESTS.some(x => x.id === t?.testId) && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(v) && v >= 0) tests[`${t.testId}:${date}`] = Math.round(+v); }
  return {
    level: [1, 2, 3].includes(+a.level) ? +a.level : 1, equipment: list(a.equipment, EQUIPMENT), weak: list(a.weakSpots, WEAK_SPOTS), weakness: a.weakness || '',
    own: (Array.isArray(a.sessionSetup) ? a.sessionSetup : []).slice(0, 3).map(s => (Array.isArray(s?.equipment) ? list(s.equipment, EQUIPMENT) : null)), swaps, weights, tests,
  };
}
function importLogs(a, tz) {
  const pos = v => (Number.isFinite(+v) && +v > 0 ? +v : null);
  return (Array.isArray(a.logs) ? a.logs : []).map(l => {
    const end = Date.parse(l?.date); if (!Number.isFinite(end) || !Array.isArray(l.items)) return null;
    const min = Math.max(1, Math.min(240, +l.durationMin || 1)), start = end - min * 60000, rpe = Math.round(+l.rpe);
    // Feste Kennung: Wer dieselbe Datei noch einmal einliest, bekommt nichts doppelt.
    return {
      id: 'ath-' + String(l.id).replace(/[^\w.:-]/g, '').slice(0, 50), date: localDate(start, tz), start, end, sig: 'ath', name: l.title || `Einheit ${l.sessionKey || ''}`.trim(),
      plan: { phase: String(l.phase || ''), key: String(l.sessionKey || '') }, ...(l.quick ? { quick: true } : {}), ...(rpe >= 1 && rpe <= 10 ? { rpe } : {}), ...(l.note ? { note: String(l.note).slice(0, 300) } : {}),
      exercises: l.items.filter(i => i?.exId && Array.isArray(i.sets) && i.sets.length).map(i => exercise(String(i.exId), i.sets.map(x => ({ reps: pos(x.reps), kg: pos(x.weight), sec: pos(x.time) })))),
    };
  }).filter(s => s && s.exercises.length);
}
