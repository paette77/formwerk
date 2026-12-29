// Belastungssteuerung (seit 1.15, überarbeitet in 1.21): persönliche Grenze für heute, Rahmen für die Woche, Wiedereinstieg nach Pausen. Reine Funktionen.
// Alle Grenzen sind Annahmen, siehe CLAUDE.md, „Belastungssteuerung“. Sie machen nur Vorschläge und nie einen zu mehr Training. Nichts davon geht an die KI.
import { addDays, diffDays, loadScore, mondayOf, sportOf, trimp } from './model.js';
import { stepTotals } from './session.js';

export const LIMITS = {
  days: 28, // so viele Tage davor braucht es
  week: 1.2, // 7 Tage höchstens so viel im Vergleich zur üblichen Woche
  pause: 7, // so viele Tage ohne Training sind eine Pause
  active: 15, // TRIMP ohne Schritte: erst ab dann ist es ein Trainingstag
  sick: 90, // die ersten zwei Tage nach einer Krankmeldung, etwa 45 Minuten locker
  day: 1.1, // höchstens so viel wie der härteste Tag der letzten 30 Tage
  light: 0.5, // zwei Anzeichen: Anteil eines üblichen Trainingstags
  floor: 40, // je Tag, siebenmal so viel auch als kleinster Rahmen einer Woche. TRIMP, etwa 20 Minuten locker und Alltag: darunter sinkt die Grenze nur bei Krankheit und starken Schmerzen
  slack: 1.1, // erst darüber gibt es einen Vorschlag, die Schätzung ist nicht genauer
  run: 1.1, // Lauf länger als der längste der letzten 30 Tage
};
const part = (a, q) => { const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); }; // Anteil q der Werte liegt darunter
const RATE = { swim: 2, ride: 2, run: 2.5, multi: 2.5, strength: 1.5, other: 1.5 }; // TRIMP je Minute ohne eigene Werte
const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const five = sec => Math.max(300, Math.round(sec / 300) * 300);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const sum = a => a.reduce((n, x) => n + x, 0);
const span = (trimpOf, end, n = 7) => Array.from({ length: n }, (_, i) => trimpOf(addDays(end, -i))); // n Tage bis einschließlich end

// Übliche Woche: Schnitt der drei stärksten der vier Wochen, die mit end aufhören. So drückt eine Entlastungswoche den Wert nicht.
export function usualWeek({ trimpOf, end, firstDate, least = 3 }) {
  const weeks = [0, 1, 2, 3].map(w => addDays(end, -7 * w)).filter(e => firstDate && diffDays(e, firstDate) >= 6).map(e => sum(span(trimpOf, e)));
  return weeks.length < least ? null : sum(weeks.sort((x, y) => y - x).slice(0, 3)) / Math.min(3, weeks.length);
}

// Letzte Pause: mindestens 7 Tage ohne Training. back ist der erste Tag danach, bei einer laufenden Pause heute.
export function lastBreak({ trimpOf, everyday = () => 0, today, firstDate }) {
  const active = d => trimpOf(d) - everyday(d) >= LIMITS.active;
  for (let i = 1, n = 0; i <= 150; i++) {
    const d = addDays(today, -i);
    if (!firstDate || d < firstDate) return null; // davor gibt es keine Daten, also auch keine belegte Pause
    if (!active(d)) { n++; continue; }
    if (n >= LIMITS.pause) return { days: n, back: addDays(today, n - i + 1), before: d };
    if (i > 30) return null;
    n = 0;
  }
  return null;
}
const stepsAfter = days => (days >= 28 ? [0.4, 0.55, 0.7, 0.85] : days >= 14 ? [0.5, 0.65, 0.8, 1] : [0.6, 0.8, 1]);

// Rahmen für die 7 Tage bis date (heute oder später). Nach einer Pause wächst er Woche für Woche aus der üblichen Woche davor.
export function weekFrame({ trimpOf, everyday, today, firstDate, date = today }) {
  const rest = lastBreak({ trimpOf, everyday, today, firstDate });
  if (rest) {
    const ref = usualWeek({ trimpOf, end: rest.before, firstDate, least: 2 }), plan = stepsAfter(rest.days), k = Math.floor(diffDays(date, rest.back) / 7);
    if (ref > 0 && k < plan.length) return { trimp: Math.max(7 * LIMITS.floor, ref * plan[k]), ref, why: 'return', week: k + 1, weeks: plan.length, days: rest.days };
  }
  const ref = usualWeek({ trimpOf, end: addDays(mondayOf(today), -1), firstDate });
  return ref > 4 * LIMITS.floor ? { trimp: Math.max(7 * LIMITS.floor, LIMITS.week * ref), ref, why: 'week' } : null;
}

// Höchste Belastung für heute aus den Tagen davor. Heute selbst zählt nicht mit, damit die Grenze beim Training nicht wandert.
export function dayLimit({ trimpOf, everyday, today, firstDate, level = 0, sick = false, color = null }) {
  if (level === 4) return { trimp: 0, why: 'stop' };
  const have = firstDate ? Math.max(0, diffDays(today, firstDate)) : 0;
  if (have < LIMITS.days) return { trimp: null, why: 'data', wait: LIMITS.days - have };
  const frame = weekFrame({ trimpOf, everyday, today, firstDate });
  if (!frame) return { trimp: null, why: 'little' };
  const past = span(trimpOf, addDays(today, -1), 30), train = past.slice(0, 28).filter(x => x > LIMITS.floor);
  const rules = [['week', frame.trimp - sum(past.slice(0, 6))]];
  if (frame.why === 'return') rules[0][0] = 'return', rules.push(['return', frame.trimp / 3]); // nach einer Pause höchstens ein Drittel an einem Tag
  else rules.push(['day', LIMITS.day * Math.max(...past)]);
  if (sick) rules.push(['sick', LIMITS.sick]);
  if (level === 2 && train.length) rules.push(['light', LIMITS.light * sum(train) / train.length]);
  if (level === 3) rules.push(['rest', LIMITS.floor]);
  if (color === 'red' && train.length >= 4) rules.push(['red', part(train, 0.25)]); // nur so viel wie an deinen leichteren Trainingstagen
  const [why, value] = rules.sort((a, b) => a[1] - b[1])[0];
  const cap = Math.max(LIMITS.floor, value);
  return { trimp: cap, why, range: rangeOf({ cap, train, color, back: frame.why === 'return' }) };
}
// Bereich für heute (seit 1.21) aus der Erholung und den eigenen Trainingstagen, ohne den Plan zu kennen. Nie ein Soll.
// Grün: vom mittleren Trainingstag bis zur Grenze. Gelb: die mittlere Hälfte der Trainingstage. Rot: bis zur Grenze, die dann niedrig ist.
function rangeOf({ cap, train, color, back }) {
  if (!color) return null;
  const few = back || train.length < 4, hi = color === 'yellow' && !few ? Math.max(LIMITS.floor, Math.min(cap, part(train, 0.75))) : cap;
  const lo = few || color === 'red' ? 0 : part(train, color === 'green' ? 0.5 : 0.25);
  return { lo: lo < hi * 0.9 ? lo : 0, hi, color };
}

// Intensiver Tag: mindestens 10 Minuten ab Zone 4 oder 20 Minuten ab Zone 3 (Annahme). sec: Sekunden je Zone 1 bis 5.
const intense = sec => sum(sec.slice(3)) >= 600 || sum(sec.slice(2)) >= 1200;
export const hardPlan = p => {
  const sec = [0, 0, 0, 0, 0];
  for (const s of p.steps || []) if (s.sport !== 'strength' && s.zone) sec[s.zone - 1] += s.repeat * (s.seconds || s.meters / (s.sport === 'swim' ? 1.4 : s.sport === 'run' ? 3.5 : 9));
  return intense(sec);
};
export const hardDone = list => intense(list.filter(a => sportOf(a.type) !== 'strength').reduce((n, a) => n.map((x, i) => x + (a.zones?.[i] || 0)), [0, 0, 0, 0, 0]));

// Vorschau: heute bis Sonntag, mindestens aber drei Tage voraus. Zu jedem Tag die Belastung der 7 Tage bis dahin.
export function outlook({ trimpOf, everyday = () => 0, today, firstDate, plans, acts, estimate, races = [], from = today, to = null }) {
  if (!firstDate || diffDays(today, firstDate) < LIMITS.days) return null;
  const usual = median(span(everyday, addDays(today, -1), 28)), sunday = addDays(mondayOf(from), 6), soon = addDays(today, 3), end = to || (sunday > soon ? sunday : soon);
  const open = {}, units = {}, loads = {};
  for (const p of plans) if (p.date >= today && p.date <= end) { units[p.id] = estimate(p); (open[p.date] ||= []).push(p); }
  const load = d => (loads[d] ??= (d <= today ? trimpOf(d) : usual) + sum((open[d] || []).map(p => units[p.id] || 0)));
  const hard = d => (d <= today && hardDone(acts[d] || [])) || (open[d] || []).some(hardPlan);
  const days = [];
  for (let d = from > today ? from : today; d <= end; d = addDays(d, 1)) {
    const frame = weekFrame({ trimpOf, everyday, today, firstDate, date: d }); if (!frame) return null;
    days.push({ date: d, sum: sum(span(load, d)), frame, hard: hard(d), pair: hard(d) && hard(addDays(d, -1)), race: races.some(r => r.date === d) });
  }
  return { days, units, open, sunday, load, planned: d => Object.keys(open).some(x => x <= d && open[x].some(p => units[p.id])) };
}
// Schätzt die Belastung einer geplanten Einheit: Minuten mal Zone, wie bei einer trainierten.
// Je Sportart lernt die Schätzung aus den eigenen Einheiten: Tempo, Belastung je Minute und wie Geplantes im Schnitt ausfiel.
export function estimator({ acts, hr, cal, today }) {
  const from = addDays(today, -42), speed = {}, rate = {}, fix = {}, load = {};
  const push = (o, k, v) => { (o[k] ||= []).push(v); }, mid = (o, k, n) => (o[k]?.length >= n ? median(o[k]) : null);
  for (const [date, list] of Object.entries(acts)) for (const a of date < today ? list : []) {
    const sport = sportOf(a.type), t = trimp(a, hr); load['g' + a.id] = t;
    if (date < from || !(a.dur >= 600)) continue;
    push(rate, sport, t / (a.dur / 60)); if (a.dist > 0) push(speed, sport, a.dist / a.dur);
  }
  const perMin = sport => mid(rate, sport, 3) ?? RATE[sport] ?? RATE.other;
  const raw = p => {
    const v = mid(speed, p.sport, 3), dur = p.dur || (p.dist && v ? p.dist / v : 0) || (p.sport === 'strength' ? 2700 : 0), steps = p.steps || [];
    const zoned = steps.filter(s => s.zone && s.sport !== 'strength');
    if (!zoned.length) return dur ? dur / 60 * perMin(p.sport) : null;
    const time = s => s.repeat * s.seconds, pause = s => (s.repeat - 1) * s.rest;
    const meters = steps.reduce((n, s) => n + (s.seconds ? 0 : s.repeat * s.meters), 0), known = steps.reduce((n, s) => n + (s.seconds ? time(s) : 0) + pause(s), 0);
    // Schritte in Metern teilen sich den Rest der Einheit nach Strecke, ohne Dauer zählt das eigene Tempo.
    const left = Math.max(0, dur - known) || (meters && v ? meters / v : 0);
    if (meters && !left) return null;
    return steps.reduce((n, s) => n + (s.seconds ? time(s) : meters ? left * s.repeat * s.meters / meters : 0) / 60 * (s.sport === 'strength' ? RATE.strength : s.zone || perMin(s.sport)) + pause(s) / 60, 0);
  };
  for (const w of cal) for (const d of w.days) if (d.date < today) for (const u of d.units) {
    if (!u.plan?.steps?.length || !load[u.id] || !u.dur || !u.plan.dur || Math.abs(u.dur / u.plan.dur - 1) > 0.25) continue;
    const x = raw(u.plan); if (x) push(fix, u.sport, load[u.id] / x);
  }
  return p => { const x = raw(p), f = p.steps?.length ? mid(fix, p.sport, 5) : null; return x === null ? null : x * clamp(f ?? 1, 0.7, 1.3); };
}

// Gleicher Ablauf, nur kürzer: Warm-up und Ausklang bleiben, der Hauptteil schrumpft.
export function shorter(u, f) {
  const { sport } = u, name = /\(kürzer\)$/.test(u.name || '') ? u.name : `${(u.name || 'Einheit').slice(0, 70)} (kürzer)`, base = { sport, name, note: u.note || '' };
  if (u.steps?.length) {
    const steps = u.steps.map(({ targets, ...s }) => (s.part !== 'main' ? s : s.repeat > 1 ? { ...s, repeat: Math.max(1, Math.round(s.repeat * f)) }
      : { ...s, seconds: s.seconds && Math.min(s.seconds, five(s.seconds * f)), meters: s.meters && Math.min(s.meters, Math.max(100, Math.round(s.meters * f / 100) * 100)) }));
    const t = stepTotals(steps);
    return { ...base, steps, dur: t.dur ?? (u.dur ? five(u.dur * f) : 0), dist: t.dist ?? (u.dist ? Math.round(u.dist * f / 100) * 100 : 0) };
  }
  return { ...base, dur: u.dur ? five(u.dur * f) : 0, dist: u.dist ? Math.round(u.dist * f / 100) * 100 : 0 };
}
// Kürzt, bis die Einheit in den Platz passt. Unter 20 Minuten lohnt sich das nicht mehr: null.
export function fitInto(u, room, estimate, whole = false) {
  if (whole && estimate(u) <= room) return u;
  for (const f of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1]) {
    const x = shorter(u, f);
    if (x.dur && x.dur < 1200) return null;
    if ((x.dur < u.dur || x.dist < u.dist) && estimate(x) <= room) return whole ? { ...x, name: u.name } : x;
  }
  return null;
}

// Lauf deutlich länger als der längste der letzten 30 Tage? Verglichen wird die Strecke, sonst die Dauer. Nur ein Hinweis.
export function longRun({ plans, acts, today }) {
  const from = addDays(today, -30), runs = Object.entries(acts).filter(([d]) => d >= from && d < today).flatMap(([, l]) => l).filter(a => sportOf(a.type) === 'run');
  const top = k => Math.max(0, ...runs.map(a => a[k] || 0));
  for (const p of plans) {
    const steps = p.sport === 'multi' ? (p.steps || []).filter(s => s.sport === 'run') : null, t = steps && stepTotals(steps);
    const x = p.sport === 'run' ? p : steps?.length ? { dur: t.dur || 0, dist: t.dist || 0 } : null; if (!x) continue;
    for (const [k, least] of [['dist', 5000], ['dur', 1800]]) {
      if (!x[k] || !top(k)) continue;
      if (x[k] >= least && x[k] > LIMITS.run * top(k)) return { id: p.id, by: k, plan: x[k], longest: top(k) };
      break;
    }
  }
  return null;
}

export const longRuns = ({ plans, ...o }) => plans.map(p => longRun({ ...o, plans: [p] })).filter(Boolean);

const over = d => d.sum > d.frame.trimp * LIMITS.slack;
// Der Tag, an dem der Rahmen am weitesten überschritten wird. Wettkampftage zählen nicht, und ohne geplante Einheit bis dahin gibt es nichts zu ändern.
export const worstDay = ahead => ahead.days.filter(d => over(d) && !d.race && ahead.planned(d.date)).sort((a, b) => b.sum / b.frame.trimp - a.sum / a.frame.trimp)[0] || null;

// Für die App: alles in Prozent der üblichen Woche.
function weekView({ ahead, trimpOf, today, level }) {
  const last = ahead.days.find(d => d.date === ahead.sunday), { frame } = last, pct = v => Math.round(v / frame.ref * 100);
  const done = sum(span(trimpOf, today, diffDays(today, mondayOf(today)) + 1)), much = !!worstDay(ahead), tired = level >= 2;
  return {
    done: pct(done), plan: pct(last.sum), frame: pct(frame.trimp), state: over(last) ? 'over' : last.sum > frame.trimp ? 'close' : 'ok',
    status: much && tired ? 'both' : much ? 'much' : tired ? 'tired' : 'ok', later: much && !over(last),
    back: frame.why === 'return' ? { days: frame.days, week: frame.week, weeks: frame.weeks } : null,
    pairs: ahead.days.filter(d => d.pair && !d.race).map(d => d.date),
  };
}
// Hinweise zu einem Entwurf der KI. Gerechnet wird nur hier auf dem Server, an die KI geht davon nichts.
export function draftLoad({ units, own, monday, today, ...o }) {
  const from = monday > today ? monday : today, plans = [...units.map((u, i) => ({ ...u, id: 'e' + i })), ...own.map((u, i) => ({ ...u, id: 'o' + i }))].filter(p => !p.off);
  const ahead = outlook({ ...o, today, plans, from, to: addDays(monday, 6) }); if (!ahead) return [];
  const last = ahead.days.at(-1), pct = v => Math.round(v / last.frame.ref * 100), worst = worstDay(ahead), out = [], name = d => DAYS[(new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7];
  if (worst) out.push(last.frame.why === 'return' ? `Nach deiner Pause von ${last.frame.days} Tagen ist das viel: Die Woche käme auf etwa ${pct(last.sum)} % deiner üblichen Woche davor, dein Rahmen liegt bei ${pct(last.frame.trimp)} %.`
    : over(last) ? `Mit diesem Entwurf käme die Woche auf etwa ${pct(last.sum)} % deiner üblichen Woche, dein Rahmen liegt bei ${pct(last.frame.trimp)} %.` : `Bis ${name(worst.date)} käme in 7 Tagen deutlich mehr zusammen als in deinen üblichen Wochen.`);
  for (const d of ahead.days.filter(d => d.pair)) out.push(`${name(addDays(d.date, -1))} und ${name(d.date)}: zwei intensive Tage hintereinander.`);
  for (const r of longRuns({ plans, acts: o.acts, today })) out.push(`Ein Lauf ist mit ${far(r, r.plan)} mehr als 10 % länger als dein längster der letzten 30 Tage (${far(r, r.longest)}).`);
  return out;
}
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const far = (r, v) => (r.by === 'dist' ? `${(v / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(v / 60)} Minuten`);

// Alles zur Belastung von heute und den nächsten Tagen. open: heute geplante, noch offene Einheiten.
export function guide({ trimpOf, everyday, today, firstDate, level, race, open, plans = open, races = [], acts, estimate, sick = false, color = null }) {
  const limit = race ? { trimp: null, why: 'race' } : dayLimit({ trimpOf, everyday, today, firstDate, level, sick, color });
  const done = trimpOf(today), list = open.map(p => ({ id: p.id, trimp: estimate(p) })), plan = list.reduce((n, x) => n + (x.trimp || 0), 0), all = done + plan, cap = limit.trimp;
  const ahead = outlook({ trimpOf, everyday, today, firstDate, plans, acts, estimate, races });
  const range = limit.range && { lo: Math.round(loadScore(limit.range.lo)), hi: Math.round(loadScore(limit.range.hi)), color }, score = v => Math.round(loadScore(v));
  const easy = t => Math.max(0, Math.round(t / 2 / 5) * 5); // Minuten in Zone 2
  return {
    // Für die Vorschläge im Server, geht nicht an die App.
    calc: { cap, done, units: Object.fromEntries(list.map(x => [x.id, x.trimp])), run: race ? null : longRun({ plans: open, acts, today }), ahead: ahead && { ...ahead, runs: longRuns({ plans: plans.filter(p => p.date > today && ahead.open[p.date]), acts, today }) } },
    out: {
      limit: cap === null ? null : Math.round(loadScore(cap)), why: limit.why, ...(limit.wait ? { wait: limit.wait } : {}),
      range: range || null, above: !!range && all <= cap && score(all) > range.hi,
      plan: list.length ? Math.round(loadScore(all)) : null, unknown: list.filter(x => x.trimp === null).length,
      state: cap === null ? null : all <= cap ? 'ok' : all <= cap * LIMITS.slack ? 'close' : 'over',
      left: cap === null ? null : easy(cap - done), over: cap === null ? 0 : easy(all - cap), overDone: cap !== null && done > cap * LIMITS.slack,
      week: ahead && weekView({ ahead, trimpOf, today, level }),
    },
  };
}
