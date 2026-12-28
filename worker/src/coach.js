// Kraft im KI-Plan: Übungsliste für die KI, Beschwerden, Prüfen der Antworten, neue Übungen. Reine Funktionen.
// Die Übungen stehen nur einmal im Projekt, in app/kraft/data.js. Alle Grenzen hier sind Annahmen.
import { EQUIPMENT, EXERCISES, LEVELS, PATTERNS, WEAK_SPOTS, byId } from '../../app/kraft/data.js';
import { eqSet, PHASES, phaseFor } from '../../app/kraft/plan.js';
import { athlete, dateOf } from '../../app/kraft/logic.js';
import { BadRequest, isObj, list, numIn, text } from './input.js';

// Körperstellen: Bezeichnung, Bewegungsmuster und Schwachstellen, deren Übungen bei starken Beschwerden wegfallen.
export const SPOTS = {
  nacken: ['Nacken', ['shoulder'], ['nacken']], schulter: ['Schulter', ['push', 'pull', 'shoulder'], ['schulter']], ellbogen: ['Ellbogen', ['push', 'pull'], []], hand: ['Handgelenk', ['push', 'pull'], []],
  ruecken: ['Rücken', ['squat', 'hinge'], ['ruecken']], huefte: ['Hüfte', ['squat', 'hinge', 'single_leg', 'hip', 'plyo'], ['huefte']], leiste: ['Leiste', ['squat', 'single_leg', 'hip', 'plyo'], ['leiste']],
  oberschenkel: ['Oberschenkel', ['squat', 'hinge', 'single_leg', 'plyo'], ['beinbeuger']], knie: ['Knie', ['squat', 'single_leg', 'plyo'], ['knie']],
  wade: ['Wade/Achillessehne', ['calf', 'foot', 'plyo'], ['achilles']], fuss: ['Fuß/Sprunggelenk', ['calf', 'foot', 'single_leg', 'plyo'], ['balance', 'achilles']],
};
export const STRENGTHS = { 1: 'leicht', 2: 'mittel', 3: 'stark' };
export const TRIGGERS = { lauf: 'beim Laufen', rad: 'beim Radfahren', schwimmen: 'beim Schwimmen', kraft: 'beim Krafttraining', alltag: 'im Alltag', ruhe: 'auch in Ruhe' };
export const MUSCLE_KEYS = ['quad', 'ham', 'glute', 'gmed', 'add', 'calf', 'abs', 'lowback', 'chest', 'back', 'delt', 'bic', 'tri', 'fore'];
export const NEW_PATTERNS = Object.keys(PATTERNS);
export const EX_PARTS = ['warm', 'act', 'main', 'cool'];
const CAT = { calf: 'kraft', squat: 'kraft', hinge: 'kraft', single_leg: 'kraft', pull: 'kraft', push: 'kraft', foot: 'stabi', hip: 'stabi', shoulder: 'stabi', core_anti_ext: 'rumpf', core_lat: 'rumpf', core_rot: 'rumpf', plyo: 'plyo', mob_dyn: 'mobility', mob_stretch: 'mobility' };
const MAX_NEW = 3, MAX_EX = 14, MAX_CUSTOM = 60;

// Beschwerden aus der App. undefined heißt: ältere App, die nicht fragt. Freitext nimmt der Server nicht an.
export function cleanPain(v) {
  if (v === undefined) return null;
  if (!Array.isArray(v) || v.length > 11) throw new BadRequest('Die Beschwerden sind nicht lesbar.');
  return v.map(p => {
    if (!isObj(p) || !Object.hasOwn(SPOTS, p.spot) || !STRENGTHS[p.level]) throw new BadRequest('Bitte gib zu jeder Körperstelle an, wie stark es ist.');
    return { spot: p.spot, level: Number(p.level), when: Object.keys(TRIGGERS).filter(k => list(p.when, 10).includes(k)) };
  }).filter((p, i, all) => all.findIndex(q => q.spot === p.spot) === i);
}
export const painText = p => `${SPOTS[p.spot][0]}: ${STRENGTHS[p.level]}${p.when.length ? `, ${p.when.map(k => TRIGGERS[k]).join(', ')}` : ''}`;
export const painInput = pain => pain.map(p => ({ stelle: SPOTS[p.spot][0], 'stärke': STRENGTHS[p.level], ...(p.when.length ? { wann: p.when.map(k => TRIGGERS[k]) } : {}) }));
const strong = pain => pain.filter(p => p.level === 3);
// Bei starken Beschwerden fällt alles weg, was die Stelle belastet oder gezielt an ihr arbeitet.
export function blocked(ex, pain) {
  return strong(pain).some(p => { const [, patterns, weak] = SPOTS[p.spot]; return patterns.includes(ex.pattern) || (ex.targets || []).some(t => weak.includes(t)); });
}

// Was für diese Person infrage kommt. custom: eigene Übungen aus der Datenbank. gear[i]: Geräte der i-ten Krafteinheit der Woche.
export function strengthFrame({ setup, season, profile, custom = [], today, monday }) {
  const a = athlete({ setup, season, today, perWeek: 3, experience: profile?.body?.strength }), key = phaseFor(a, dateOf(monday > today ? monday : today)).key;
  const gear = [0, 1, 2].map(i => (setup?.own || [])[i] || a.equipment), all = [...EXERCISES, ...custom];
  const fits = (ex, i) => eqSet(gear[Math.min(i, 2)]).has(ex.eq) && ex.level <= a.level + 1;
  return { level: a.level, phase: PHASES[key], gear, same: gear.every(g => String(g) === String(gear[0])), fits, all: all.filter(e => gear.some((_, i) => fits(e, i))), find: id => byId[id] || custom.find(e => e.id === id) || null };
}
const row = e => ({ id: e.id, name: e.name, muster: PATTERNS[e.pattern], gerät: EQUIPMENT[e.eq], angabe: e.type === 'time' ? 'Sekunden' : 'Wiederholungen', ...(e.perSide ? { je_seite: true } : {}), ...(e.act ? { aktivieren: true } : {}) });
const gearNames = g => (g.length ? g.map(k => EQUIPMENT[k]) : ['keine, nur Körpergewicht']);
export function strengthInput(f, first = 0, pain = []) {
  const p = f.phase;
  return {
    erfahrung: LEVELS[f.level], ...(f.same ? { geräte: gearNames(f.gear[0]) } : { geräte_je_krafteinheit: f.gear.slice(Math.min(first, 2)).map(gearNames) }),
    kraftphase: { name: p.name, art: p.intensity, sätze: p.sets, wiederholungen: p.reps, halten_sekunden: p.hold, pause_sekunden: p.rest, 'höchstens_einheiten': p.maxSessions },
    übungen: f.all.filter(e => !blocked(e, pain)).map(row),
  };
}

// ---------- Antworten prüfen ----------
const int = (v, lo, hi, or) => { const n = numIn(v, -1e6, 1e6); return n === null ? or : Math.max(lo, Math.min(hi, Math.round(n))) || or; };
// Eine Übung mit bekannter Kennung. Name, Bereich und Art der Angabe kommen immer aus der Datenbank, nie aus der Antwort.
export function cleanExercise(e, ex) {
  const timed = ex.type === 'time', time = timed ? int(e.time ?? e.seconds, 5, 180, 30) : null, count = timed ? null : int(e.count ?? e.reps, 1, 30, 10), why = text(e.why, 300);
  return {
    id: ex.id, name: ex.name, part: ex.cat === 'mobility' ? (ex.pattern === 'mob_stretch' ? 'cool' : 'warm') : e.part === 'act' && ex.act ? 'act' : 'main',
    sets: int(e.sets, 1, 5, 1), count, time, reps: `${timed ? `${time} Sekunden` : count}${ex.perSide ? ' je Seite' : ''}`, reserve: null, rest: int(e.rest, 5, 240, 30), ...(why ? { why } : {}),
  };
}
export function cleanCoached(exercises, find) {
  const used = new Set();
  return list(exercises, MAX_EX).filter(isObj).flatMap(e => { const ex = find(e.id); if (!ex || used.has(ex.id)) return []; used.add(ex.id); return [cleanExercise(e, ex)]; })
    .sort((a, b) => EX_PARTS.indexOf(a.part) - EX_PARTS.indexOf(b.part));
}
// Passt ein Gerät nicht oder ist die Übung gesperrt, nimmt der Server eine passende mit demselben Muster oder lässt sie weg.
export function fitCoached(exercises, f, i, pain = [], extra = []) {
  const find = id => extra.find(e => e.id === id) || f.find(id), ok = e => f.fits(e, i) && !blocked(e, pain), taken = new Set(list(exercises, MAX_EX).map(e => e?.id));
  return cleanCoached(list(exercises, MAX_EX).filter(isObj).flatMap(e => {
    const ex = find(e.id); if (!ex) return [];
    if (ok(ex)) return [e];
    const other = f.all.find(x => x.pattern === ex.pattern && x.type === ex.type && !x.libOnly && !taken.has(x.id) && ok(x)); if (!other) return [];
    taken.add(other.id); return [{ ...e, id: other.id, why: '' }];
  }), find);
}
// Dauer wie in der App: Sätze, Pausen, Wechsel und drei Minuten Einlaufen.
export function coachedMinutes(exercises, find) {
  const sec = exercises.reduce((n, e) => n + e.sets * ((e.time || e.count * 3.5) * (find(e.id)?.perSide ? 2 : 1) + e.rest) + 30, 180);
  return Math.max(5, Math.round(sec / 300) * 5);
}
// Neue Übungen der Prüfung. „neu_1“ aus der Antwort wird zu einer festen Kennung.
export function cleanNew(exercises, f, pain, now, uuid) {
  const ids = {}, made = [];
  for (const e of list(exercises, MAX_NEW).filter(isObj)) {
    const name = text(e.name, 60), cue = text(e.cue, 600);
    if (!/^neu_[1-3]$/.test(e.id) || ids[e.id] || !name || !cue || !CAT[e.pattern] || !EQUIPMENT[e.eq]) continue;
    const ex = {
      id: 'ki_' + uuid().replace(/-/g, '').slice(0, 12), name, pattern: e.pattern, cat: CAT[e.pattern], eq: e.eq, level: int(e.level, 1, 3, 1), type: e.type === 'time' ? 'time' : 'reps', ...(e.per_side === true ? { perSide: true } : {}),
      focus: [], targets: Object.keys(WEAK_SPOTS).filter(k => list(e.targets, 11).includes(k)), cue, why: text(e.why, 400), work: [...new Set(list(e.muscles, 14).filter(k => MUSCLE_KEYS.includes(k)))], ai: true, libOnly: true, created: now,
    };
    if (blocked(ex, pain) || !f.gear.some((_, n) => f.fits(ex, n))) continue;
    ids[e.id] = ex.id; made.push(ex);
  }
  return { ids, made };
}
export const addCustom = (old, more) => [...(old || []).filter(e => !more.some(m => m.id === e.id)), ...more].slice(-MAX_CUSTOM);
