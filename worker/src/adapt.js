// Plan an die Erholung anpassen (seit 1.8). Reine Funktionen: Sie machen nur Vorschläge, übernommen wird erst nach Bestätigung.
// Alle Grenzen hier sind Annahmen, siehe CLAUDE.md, „Anpassung an die Erholung“.
import { dayRules, withTargets } from './session.js';
import { far, fitInto, LIMITS } from './load.js';

export const LEVEL = { ok: 0, hint: 1, light: 2, rest: 3, stop: 4 };
const LONG = { swim: 75, ride: 120, run: 75, multi: 120 }; // Minuten, ab denen eine Einheit als lang gilt
const SHORT_OK = 45; // lockere Einheiten bis zu dieser Dauer bleiben, wie sie sind
const PAIN_SPORTS = {
  nacken: ['swim', 'ride', 'multi'], schulter: ['swim', 'multi'], ellbogen: ['swim', 'multi'], ruecken: ['swim', 'ride', 'run', 'multi'],
  huefte: ['ride', 'run', 'multi'], knie: ['ride', 'run', 'multi'], wade: ['run', 'multi'], fuss: ['run', 'multi'], sonstiges: [],
};
const SPORT = { swim: 'Schwimmen', ride: 'Radfahren', run: 'Laufen', multi: 'Koppeltraining' };

// Krank und starke Schmerzen gehen vor. Sonst entscheidet die Zahl der Anzeichen, eines allein ändert nie etwas.
export function levelOf(signs, check) {
  if (check?.sick || Math.max(0, ...Object.values(check?.pain || {})) >= 4) return LEVEL.stop;
  if (signs.length >= 3) return LEVEL.rest;
  if (signs.length === 2 || check?.health === 'weak') return LEVEL.light;
  return signs.length ? LEVEL.hint : LEVEL.ok;
}

const five = sec => Math.max(300, Math.round(sec / 300) * 300);
const blank = { part: 'main', repeat: 1, seconds: 0, meters: 0, zone: 2, rest: 0, text: '' };
export const isHard = u => (u.steps || []).some(s => s.sport !== 'strength' && s.zone >= 3);
const isLong = u => u.dur >= (LONG[u.sport] || Infinity) * 60;
export function kindOf(u) {
  if (u.sport === 'strength') return 'strength';
  if (isHard(u)) return 'hard';
  if (isLong(u)) return 'long';
  return u.steps?.some(s => s.zone) ? 'easy' : 'unknown';
}

// Durchgehend locker: kurz einrollen, Hauptteil in Zone 2, Ausklang. zone 1 = sehr locker, ohne Aufteilung.
function easySteps(sport, sec, zone = 2) {
  if (zone === 1 || sec < 1800) return [{ ...blank, sport, seconds: sec, zone: 1 }];
  return [{ ...blank, part: 'warmup', sport, seconds: 600, zone: 1 }, { ...blank, sport, seconds: sec - 900 }, { ...blank, part: 'cooldown', sport, seconds: 300, zone: 1 }];
}
// Koppeltraining bleibt eines: Jede Sportart behält ihren Anteil an der Zeit.
function easyMulti(u, sec) {
  const parts = [];
  for (const s of u.steps || []) {
    const t = s.seconds * s.repeat;
    if (parts.at(-1)?.sport === s.sport) parts.at(-1).t += t; else parts.push({ sport: s.sport, t });
  }
  if (!parts.length) parts.push({ sport: 'ride', t: 2 }, { sport: 'run', t: 1 });
  const all = parts.every(p => p.t) ? parts.reduce((n, p) => n + p.t, 0) : 0;
  return parts.map(p => ({ ...blank, sport: p.sport, seconds: five(sec * (all ? p.t / all : 1 / parts.length)) }));
}
const total = steps => steps.reduce((n, s) => n + s.seconds, 0);
const CALM = { swim: 'Ruhige Bahnen, achte auf saubere Technik.', other: 'Ganz entspannt, ohne Druck.' };
const calm = sport => CALM[sport] || 'Ganz entspannt: Du solltest dich dabei gut unterhalten können.';

// Leichtere Fassung einer Einheit oder null, wenn sie schon passt.
export function easier(u) {
  const kind = kindOf(u), base = { sport: u.sport, dist: 0 };
  if (kind === 'strength') {
    return {
      ...base, name: `${u.name || 'Kraft'} (leichter)`.slice(0, 80), dur: u.dur ? five(u.dur * 2 / 3) : 0, note: 'Etwa zwei Drittel der Sätze, nicht steigern und nie bis zur Erschöpfung.',
      ...(u.exercises?.length ? { exercises: u.exercises.map(e => ({ ...e, sets: Math.max(1, Math.round(e.sets * 2 / 3)), reserve: Math.max(3, e.reserve ?? 3) })) } : {}),
    };
  }
  if (!u.dur) return u.dist ? { ...base, dist: Math.round(u.dist * 0.7 / 100) * 100, name: 'Locker und kürzer', note: calm(u.sport) } : null;
  if (kind === 'easy' && u.dur <= SHORT_OK * 60) return null;
  const sec = five(u.dur * (isLong(u) ? 2 / 3 : 0.8));
  if (u.sport === 'other') return { ...base, name: 'Locker und kürzer', note: calm('other'), dur: sec };
  const steps = u.sport === 'multi' ? easyMulti(u, sec) : easySteps(u.sport, sec);
  return { ...base, name: kind === 'long' ? `${u.name || 'Lange Einheit'} (kürzer)`.slice(0, 80) : `Lockeres ${SPORT[u.sport]}`, note: calm(u.sport), dur: total(steps), steps };
}
export function veryShort(u) {
  if (u.sport === 'strength' || u.sport === 'other') return null;
  const sport = u.sport === 'multi' ? 'ride' : u.sport, sec = Math.min(1800, u.dur || 1800);
  return { sport, dist: 0, name: 'Kurz und sehr locker', note: calm(sport), dur: sec, steps: easySteps(sport, sec, 1) };
}

// Nächster passender Tag derselben Woche: Profil beachten und nie zwei harte Einheiten an benachbarten Tagen.
export function moveTo(u, { days, today, time, races }) {
  const i = days.findIndex(d => d.date === today);
  if (i < 0) return null;
  const hardOn = d => !!d && [...d.units.map(x => x.plan).filter(Boolean), ...d.planned.filter(p => !p.off)].some(p => p.id !== u.id && isHard(p));
  const raceOn = d => !!d && races.some(r => r.date === d.date);
  for (let k = i + 1; k < days.length; k++) {
    const d = days[k], rule = dayRules(time, d.date), here = d.planned.filter(p => !p.off);
    if (rule.ruhetag || (u.sport === 'swim' && rule.schwimmtag === false)) continue;
    if (raceOn(d) || raceOn(days[k + 1])) continue;
    if (here.length && rule.zwei_einheiten_möglich !== true) continue;
    if (rule.höchstens_minuten && (here.reduce((n, p) => n + p.dur, 0) + u.dur) / 60 > rule.höchstens_minuten + 5) continue;
    if (isHard(u) && [days[k - 1], d, days[k + 1]].some(hardOn)) continue;
    return d.date;
  }
  return null;
}

// Vorschläge für die heutigen, noch offenen Einheiten. plans: gespeicherte Einheiten ohne Zusätze.
export function adaptPlan({ signs, check, recommendation, plans, week, today, time = null, races = [], zones = [], painLabels = {}, load = null, estimate = null }) {
  const level = levelOf(signs, check), days = week?.days || [];
  const open = new Set((days.find(d => d.date === today)?.planned || []).filter(p => !p.off).map(p => p.id));
  const mine = plans.filter(p => open.has(p.id));
  const reasons = level === LEVEL.stop ? [check.sick ? 'Du hast dich krank gemeldet' : 'Du hast starke Schmerzen angegeben']
    : [...(check?.health === 'weak' ? ['Du fühlst dich leicht angeschlagen'] : []), ...signs.map(s => s.text)];
  // Platz bis zur Grenze für heute, nach geschätzter Belastung auf die offenen Einheiten verteilt.
  const cap = load?.cap ?? null, size = id => load?.units[id] || 0, planned = mine.reduce((n, u) => n + size(u.id), 0);
  const share = id => (cap === null || !size(id) ? null : (cap - load.done) * size(id) / planned);
  const units = mine.map(u => {
    // Kraft folgt zusätzlich der bisherigen Empfehlung (müde Muskeln, wenig erholt).
    const strengthPause = u.sport === 'strength' && recommendation?.level === 'pause' && level < LEVEL.rest;
    const own = strengthPause ? LEVEL.rest : level, why = strengthPause ? [recommendation.text.replace(/\.$/, '')] : reasons;
    const seen = u.adapt?.date === today && u.adapt.level >= own;
    const out = { id: u.id, level: own, reasons: why, kept: seen && u.adapt.kind === 'keep', options: [] };
    if (own < LEVEL.light || seen || (own < LEVEL.stop && races.some(x => x.date === today))) return out; // am Wettkampftag kein Vorschlag
    const kind = kindOf(u), add = (action, unit) => { if (unit) out.options.push({ action, unit: withTargets(unit, zones) }); };
    if (own === LEVEL.light) add('light', roomy(easier(u), share(u.id), estimate));
    else { out.options.push({ action: 'rest' }); if (own === LEVEL.rest) add('short', veryShort(u)); }
    const date = own < LEVEL.stop && ['hard', 'long'].includes(kind) ? moveTo(u, { days, today, time, races }) : null;
    if (date) out.options.push({ action: 'move', date });
    return out;
  });
  if (cap !== null && level < LEVEL.stop && !races.some(x => x.date === today)) overload({ mine, units, load, planned, estimate, add: unit => withTargets(unit, zones), move: u => moveTo(u, { days, today, time, races }) });
  const sports = new Set(mine.map(u => u.sport)), notes = [];
  if (level < LEVEL.stop) for (const spot of Object.keys(check?.pain || {})) {
    const hit = (PAIN_SPORTS[spot] || []).filter(s => sports.has(s)).map(s => SPORT[s]);
    if (hit.length) notes.push(`Schmerzen (${painLabels[spot]}): ${hit.join(' und ')} belastet diese Stelle. Hör auf, wenn es stärker wird.`);
  }
  const r = load?.run;
  if (r && level < LEVEL.rest) notes.push(`${runText(r)}. Lange Läufe steigerst du besser in kleinen Schritten.`);
  return { level, signs: signs.map(s => s.key), reasons, units, notes };
}

const runText = r => `Der geplante Lauf ist mit ${far(r, r.plan)} mehr als 10 % länger als dein längster der letzten 30 Tage (${far(r, r.longest)})`;
// Die leichtere Fassung passt möglichst auch in den Platz bis zur Grenze.
const roomy = (unit, room, estimate) => (unit && room !== null && unit.dur ? fitInto(unit, room, estimate, true) || unit : unit);

// Zu viel für heute (seit 1.15): ein Vorschlag für die Einheit mit der größten Belastung, nie mehrere auf einmal.
// Gibt es schon einen Vorschlag wegen der Erholung oder hat sich der Nutzer heute entschieden, kommt keiner dazu.
function overload({ mine, units, load, planned, estimate, add, move }) {
  if (load.done + planned <= load.cap * LIMITS.slack || units.some(x => x.options.length || x.kept)) return;
  const u = mine.filter(p => load.units[p.id] && p.adapt?.kind !== 'keep').sort((a, b) => load.units[b.id] - load.units[a.id])[0], out = units.find(x => x.id === u?.id);
  if (!out) return;
  const size = load.units[u.id], room = load.cap - load.done - (planned - size), kind = kindOf(u), options = [];
  const put = (action, unit) => { if (unit) options.push({ action, unit: add(unit) }); };
  if (kind === 'strength') { const x = easier(u); put('light', estimate(x) <= room ? x : null); } else {
    put('cut', fitInto(u, room, estimate));
    if (kind === 'hard') { const x = easier(u); put('light', x?.dur ? fitInto(x, room, estimate, true) : null); }
  }
  const date = ['hard', 'long'].includes(kind) ? move(u) : null;
  if (date) options.push({ action: 'move', date });
  if (!options.some(o => o.unit)) {
    const x = veryShort(u); put('short', x && estimate(x) <= room ? x : null);
    options.push({ action: 'rest' });
  }
  const over = Math.max(5, Math.round((load.done + planned - load.cap) / 2 / 5) * 5);
  Object.assign(out, { level: LEVEL.light, cause: 'load', options, reasons: [`Der Plan für heute liegt etwa so viel über deiner Grenze wie ${over < 90 ? `${over} Minuten` : `${Math.floor(over / 60)}:${String(over % 60).padStart(2, '0')} h`} lockeres Training`, ...(LOAD_WHY[load.why] ? [LOAD_WHY[load.why]] : [])] });
}
const LOAD_WHY = {
  sick: 'Du warst gerade noch krank gemeldet, deshalb gilt die Grenze für lockere 45 Minuten', day: 'Es wäre deutlich mehr als an deinem härtesten Tag der letzten 30 Tage',
  light: 'Wegen der Anzeichen für schlechte Erholung ist die Grenze heute niedriger', red: 'Deine Erholung ist heute rot, deshalb gilt die Grenze für einen leichteren Trainingstag', rest: 'Wegen der Anzeichen für schlechte Erholung ist die Grenze heute sehr niedrig',
};

// Ändert eine gespeicherte Einheit. Das Original bleibt unter „orig“, bis der Nutzer zurückgeht.
const CONTENT = ['date', 'sport', 'name', 'note', 'dur', 'dist', 'steps', 'exercises'];
const content = p => Object.fromEntries(CONTENT.filter(k => p[k] !== undefined).map(k => [k, p[k]]));
const without = (p, ...keys) => Object.fromEntries(Object.entries(p).filter(([k]) => !keys.includes(k)));
export function applyOption(p, option, { today, level, reasons, at }) {
  const adapt = { kind: option.action, date: today, at, level, reasons };
  if (option.action === 'keep') return { ...p, adapt };
  const base = { ...p, orig: p.orig || content(p), adapt };
  if (option.action === 'rest') return { ...base, off: true };
  if (option.action === 'move') return { ...base, date: option.date };
  return { ...without(base, 'steps', 'exercises'), ...option.unit, date: p.date };
}
export function restore(p, today) {
  const rest = without(p, 'orig', 'adapt', 'off');
  if (!p.orig) return rest;
  return { ...without(rest, ...CONTENT), ...p.orig, date: p.orig.date >= today ? p.orig.date : p.date };
}
