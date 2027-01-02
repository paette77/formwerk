// Kraft im KI-Plan: Übungsliste für die KI, Beschwerden, Prüfen der Antworten, neue Übungen. Reine Funktionen.
// Die Übungen stehen nur einmal im Projekt, in app/kraft/data.js. Alle Grenzen hier sind Annahmen.
import { EQUIPMENT, EXERCISES, LEVELS, PATTERNS, WEAK_SPOTS, byId } from '../../app/kraft/data.js';
import { eqSet, PHASES, phaseFor, weakSpots } from '../../app/kraft/plan.js';
import { athlete, dateOf, gearOn, placeOn } from '../../app/kraft/logic.js';
import { BadRequest, isObj, list, numIn, text } from './input.js';

// Körperstellen, zugleich Schwerpunkte: Bezeichnung, Bewegungsmuster und Schwachstellen, deren Übungen bei starken Beschwerden wegfallen.
export const SPOTS = {
  nacken: ['Nacken', ['shoulder'], ['nacken']], schulter: ['Schulter', ['push', 'pull', 'shoulder'], ['schulter']], ellbogen: ['Ellbogen', ['push', 'pull'], []], hand: ['Handgelenk', ['push', 'pull'], []],
  ruecken: ['Rücken', ['squat', 'hinge'], ['ruecken']], huefte: ['Hüfte', ['squat', 'hinge', 'single_leg', 'hip', 'plyo'], ['huefte']], leiste: ['Leiste', ['squat', 'single_leg', 'hip', 'plyo'], ['leiste']],
  oberschenkel: ['Oberschenkel', ['squat', 'hinge', 'single_leg', 'plyo'], ['beinbeuger']], knie: ['Knie', ['squat', 'single_leg', 'plyo'], ['knie']],
  wade: ['Wade/Achillessehne', ['calf', 'foot', 'plyo'], ['achilles']], fuss: ['Fuß/Sprunggelenk', ['calf', 'foot', 'single_leg', 'plyo'], ['balance', 'achilles']], rumpf: ['Rumpf', ['core_anti_ext', 'core_lat', 'core_rot'], ['rumpf']],
};
// Trainingsziele als Schwerpunkt (seit 1.36). Was sie bedeuten, steht in COACH in ai.js. Rumpf und Hüfte sind zugleich Körperstellen.
export const AIMS = { maxkraft: 'Maximalkraft', sprung: 'Sprungkraft', zug: 'Zugkraft', beweglich: 'Beweglichkeit' };
export const MUSCLE_KEYS = ['quad', 'ham', 'glute', 'gmed', 'add', 'calf', 'abs', 'lowback', 'chest', 'back', 'delt', 'bic', 'tri', 'fore'];
export const NEW_PATTERNS = Object.keys(PATTERNS);
export const EX_PARTS = ['warm', 'act', 'main', 'cool'];
const CAT = { calf: 'kraft', squat: 'kraft', hinge: 'kraft', single_leg: 'kraft', pull: 'kraft', push: 'kraft', foot: 'stabi', hip: 'stabi', shoulder: 'stabi', core_anti_ext: 'rumpf', core_lat: 'rumpf', core_rot: 'rumpf', plyo: 'plyo', mob_dyn: 'mobility', mob_stretch: 'mobility' };
const MAX_NEW = 3, MAX_EX = 14, MAX_CUSTOM = 60;

// Schwerpunkte aus der App. undefined heißt: ältere App, dann wählt sie die Übungen selbst.
export function cleanFocus(v) {
  if (v === undefined) return null;
  if (!Array.isArray(v)) throw new BadRequest('Die Schwerpunkte sind nicht lesbar.');
  return [...Object.keys(AIMS), ...Object.keys(SPOTS)].filter(k => list(v, 20).includes(k));
}
export const spots = v => Object.keys(SPOTS).filter(k => list(v, 20).includes(k));
export const spotNames = keys => keys.map(k => AIMS[k] || SPOTS[k][0]);
// Bei starken Beschwerden fällt alles weg, was die Stelle belastet oder gezielt an ihr arbeitet.
export const blocked = (ex, hurt) => hurt.some(k => { const [, patterns, weak] = SPOTS[k]; return patterns.includes(ex.pattern) || (ex.targets || []).some(t => weak.includes(t)); });

// Was für diese Person infrage kommt. custom: eigene Übungen aus der Datenbank. gear[i]: Geräte der i-ten Krafteinheit der Woche.
// Mit Trainingstagen (setup.days, seit 1.56) zählt stattdessen der Tag: fits bekommt dann das Datum. goal: gewünschte Krafteinheiten pro Woche.
export const PLACE_NAMES = { gym: 'Studio', home: 'Zuhause', off: 'nein' };
export function strengthFrame({ setup, goal = 0, season, profile, custom = [], today, monday }) {
  const a = athlete({ setup, season, today, perWeek: 3, experience: profile?.body?.strength }), key = phaseFor(a, dateOf(monday > today ? monday : today)).key;
  const places = setup?.days?.length === 7 ? ['gym', 'home'].filter(p => setup.days.includes(p)).map(p => [p, gearOn(setup, `2024-01-0${setup.days.indexOf(p) + 1}`)]) : null; // der 1.1.2024 war ein Montag
  const gear = places ? places.map(p => p[1]) : [0, 1, 2].map(i => (setup?.own || [])[i] || a.equipment), all = [...EXERCISES, ...custom];
  const fits = (ex, i) => eqSet(typeof i === 'string' ? gearOn(setup, i) : gear[Math.min(i, gear.length - 1)]).has(ex.eq) && ex.level <= a.level + 1;
  // Schwachstellen, schwächste Disziplin und Ergänzungen nur mit Zustimmung (profile.body.ai, seit 1.55). Testwerte selbst gehen nie mit.
  const weak = profile?.body?.ai ? weakSpots(a) : [], extra = profile?.body?.ai ? { weak: weak.map(w => w.key), weakness: { schwimmen: 'Schwimmen', rad: 'Rad', lauf: 'Laufen' }[a.weakness] || '', text: text(profile.body.gear, 500) } : null;
  return { extra, places, place: date => placeOn(setup, date), count: goal ? Math.min(goal, PHASES[key].maxSessions) : 0, level: a.level, phase: PHASES[key], gear, same: gear.every(g => String(g) === String(gear[0])), fits, all: all.filter(e => gear.some((_, i) => fits(e, i))), find: id => byId[id] || custom.find(e => e.id === id) || null };
}
const row = e => ({ id: e.id, name: e.name, muster: PATTERNS[e.pattern], gerät: EQUIPMENT[e.eq], angabe: e.type === 'time' ? 'Sekunden' : 'Wiederholungen', ...(e.perSide ? { je_seite: true } : {}), ...(e.act ? { aktivieren: true } : {}) });
const gearNames = g => (g.length ? g.map(k => EQUIPMENT[k]) : ['keine, nur Körpergewicht']);
export function strengthInput(f, first = 0, focus = []) {
  const p = f.phase;
  return {
    ...(focus.length ? { schwerpunkte: spotNames(focus) } : {}), erfahrung: LEVELS[f.level], ...(f.places ? { geräte: Object.fromEntries(f.places.map(([p, g]) => [PLACE_NAMES[p], gearNames(g)])) } : f.same ? { geräte: gearNames(f.gear[0]) } : { geräte_je_krafteinheit: f.gear.slice(Math.min(first, 2)).map(gearNames) }),
    kraftphase: { name: p.name, art: p.intensity, sätze: p.sets, wiederholungen: p.reps, halten_sekunden: p.hold, pause_sekunden: p.rest, 'höchstens_einheiten': p.maxSessions }, ...(f.count ? { einheiten_pro_woche: f.count } : {}),
    ...(f.extra?.weak.length ? { schwachstellen: f.extra.weak.map(k => WEAK_SPOTS[k]) } : {}), ...(f.extra?.weakness ? { 'schwächste_disziplin': f.extra.weakness } : {}), ...(f.extra?.text ? { 'ergänzungen': f.extra.text } : {}),
    übungen: f.all.map(e => { const good = (f.extra?.weak || []).filter(k => (e.targets || []).includes(k)); return { ...row(e), ...(good.length ? { 'gut_für': good.map(k => WEAK_SPOTS[k]) } : {}) }; }),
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
export function fitCoached(exercises, f, i, hurt = [], extra = []) {
  const find = id => extra.find(e => e.id === id) || f.find(id), ok = e => f.fits(e, i) && !blocked(e, hurt), taken = new Set(list(exercises, MAX_EX).map(e => e?.id));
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
export function cleanNew(exercises, f, hurt, now, uuid) {
  const ids = {}, made = [];
  for (const e of list(exercises, MAX_NEW).filter(isObj)) {
    const name = text(e.name, 60), cue = text(e.cue, 600);
    if (!/^neu_[1-3]$/.test(e.id) || ids[e.id] || !name || !cue || !CAT[e.pattern] || !EQUIPMENT[e.eq]) continue;
    const ex = {
      id: 'ki_' + uuid().replace(/-/g, '').slice(0, 12), name, pattern: e.pattern, cat: CAT[e.pattern], eq: e.eq, level: int(e.level, 1, 3, 1), type: e.type === 'time' ? 'time' : 'reps', ...(e.per_side === true ? { perSide: true } : {}),
      focus: [], targets: Object.keys(WEAK_SPOTS).filter(k => list(e.targets, 11).includes(k)), cue, why: text(e.why, 400), work: [...new Set(list(e.muscles, 14).filter(k => MUSCLE_KEYS.includes(k)))], ai: true, libOnly: true, created: now,
    };
    if (blocked(ex, hurt) || !f.gear.some((_, n) => f.fits(ex, n))) continue;
    ids[e.id] = ex.id; made.push(ex);
  }
  return { ids, made };
}
export const addCustom = (old, more) => [...(old || []).filter(e => !more.some(m => m.id === e.id)), ...more].slice(-MAX_CUSTOM);
