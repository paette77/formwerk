// Wochenrückblick für die Übersicht: diese und letzte Woche, Erholung im Schnitt, höchstens je zwei Sätze.
// Nur reine Funktionen aus vorhandenen Daten. Alle Grenzen sind Annahmen. Der Rückblick ändert nie den Plan und geht nie an die KI.
import { addDays, mondayOf } from './model.js';
import { CONCEPTS } from './session.js';

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const hm = sec => { const m = Math.round(sec / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const LIMITS = { nights: 4, most: 0.8, few: 0.6, plans: 3, more: 1.3, hours: 4 * 3600, longer: 15 * 60, shorter: 30 * 60, big: 3600 };
const NAMES = { swim: 'Schwimmen', ride: 'Rad', run: 'Laufen', multi: 'Multisport', strength: 'Kraft', other: 'Sonstiges' };
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

const unitsOf = w => w.days.flatMap(d => d.units);
// Alle Einheiten, die in der Woche geplant waren. Ausgesetzte zählen nicht.
const plansOf = w => [...new Map(w.days.flatMap(d => [...d.units.map(u => u.plan).filter(Boolean), ...d.planned.filter(p => !p.off)]).map(p => [p.id, p])).values()];

// Trainierte und geplante Zeit je Sportart. Fehlt bei einer geplanten Einheit die Dauer, gibt es dort keinen Vergleich.
function sportRows(w) {
  const rows = Object.fromEntries(Object.keys(NAMES).map(k => [k, { sport: k, n: 0, dur: 0, plan: 0, open: false }]));
  // Rad und Laufen, die zusammen ein Koppeltraining erfüllen, stehen beim Koppeltraining wie im Plan.
  for (const u of unitsOf(w)) { const r = rows[u.plan?.sport === 'multi' ? 'multi' : u.sport] || rows.other; r.n++; r.dur += u.dur || 0; }
  for (const p of plansOf(w)) { const r = rows[p.sport] || rows.other; r.plan += p.dur || 0; if (!(p.dur > 0)) r.open = true; }
  const list = Object.values(rows), open = list.some(r => r.open);
  return {
    total: { dur: list.reduce((s, r) => s + r.dur, 0), plan: open ? 0 : list.reduce((s, r) => s + r.plan, 0) },
    sports: list.filter(r => r.n || r.plan || r.open).map(({ open: o, ...r }) => ({ ...r, plan: o ? 0 : r.plan })),
  };
}

// Schnitt der Nächte einer Woche, erst ab vier Werten.
function rest(nights, monday) {
  const get = (from, key) => { const l = Array.from({ length: 7 }, (_, i) => nights(addDays(from, i))?.[key]).filter(isNum); return l.length >= LIMITS.nights ? mean(l) : null; };
  const row = (key, round) => {
    const now = get(monday, key), before = get(addDays(monday, -7), key);
    return now === null ? null : { value: round(now), diff: before === null ? null : round(now) - round(before) };
  };
  return { sleep: row('sleep', v => Math.round(v / 60) * 60), hrv: row('hrv', Math.round), rhr: row('rhr', Math.round) };
}

function sentences({ w, before, share, strength, sleep, calm, trusted, style }) {
  const good = [], care = [], plans = plansOf(w), units = unitsOf(w), done = new Set(units.map(u => u.plan?.id).filter(Boolean)).size;
  const all = plans.length, sum = l => l.reduce((s, u) => s + (u.dur || 0), 0), total = sum(units);
  if (all >= LIMITS.plans && done === all) good.push(`Alle ${all} geplanten Einheiten trainiert.`);
  else if (all >= LIMITS.plans && done / all >= LIMITS.most) good.push(`${done} von ${all} geplanten Einheiten trainiert.`);
  else if (all >= LIMITS.plans && done / all < LIMITS.few) care.push(`${done} von ${all} geplanten Einheiten trainiert. Hol Verpasstes nicht nach, mach einfach mit dem Plan weiter.`);

  const easy = units.filter(u => u.check?.easyPlan && u.check.effort && trusted(u)), hot = easy.filter(u => u.check.effort === 'harder').length;
  if (hot >= 2) care.push(`${hot} von ${easy.length} lockeren Einheiten waren intensiver als geplant. Hier darfst du bewusst langsamer machen.`);
  const c = CONCEPTS[style], sure = !!c && !calm && share?.easy !== null && share?.sec >= LIMITS.hours && units.every(u => !u.split || trusted(u));
  if (sure && share.easy >= c.low && share.easy <= c.high) good.push(`${share.easy} % deiner Ausdauerzeit waren locker. Das passt zu deinem Konzept (${c.name}).`);
  if (sure && share.easy < c.low && hot < 2) care.push(`Nur ${share.easy} % deiner Ausdauerzeit waren locker. Für dein Konzept (${c.name}) ist das wenig.`);

  if (strength.goal > 0 && strength.done >= strength.goal) good.push(`Dein Wochenziel beim Krafttraining ist erreicht: ${strength.done} von ${strength.goal}.`);
  const past = before.map(x => sum(unitsOf(x))), usual = past.length === 3 && past.every(Boolean) ? mean(past) : null;
  if (usual && total >= LIMITS.hours && total > usual * LIMITS.more) care.push(`Du hast deutlich mehr trainiert als im Schnitt der drei Wochen davor: ${hm(total)} statt ${hm(usual)} h. Achte diese Woche auf deine Erholung.`);
  if (isNum(sleep?.diff) && sleep.diff >= LIMITS.longer) good.push(`Du hast im Schnitt ${hm(sleep.diff)} h länger geschlafen als in der Woche davor.`);
  if (isNum(sleep?.diff) && -sleep.diff >= LIMITS.shorter) care.push(`Du hast im Schnitt ${hm(-sleep.diff)} h kürzer geschlafen als in der Woche davor.`);
  const short = calm ? null : w.days.flatMap((d, i) => d.units.filter(u => u.check?.time === 'muchless' && u.plan.dur >= LIMITS.big).map(u => ({ i, p: u.plan }))).sort((a, b) => b.p.dur - a.p.dur)[0];
  if (short) care.push(`${NAMES[short.p.sport] || 'Training'} am ${DAYS[short.i]} war deutlich kürzer als geplant.`);
  return { good: good.slice(0, 2), care: care.slice(0, 2) };
}

// nights(Datum): Schlaf in Sekunden, HRV und Ruhepuls einer vollständigen Nacht. strengthDates: Tage mit Krafttraining.
export function review({ cal, weeks, season, races = [], gaps = [], style, goals, today, days, strengthDates, nights }) {
  const monday = mondayOf(today), at = m => cal.find(w => w.monday === m);
  const page = w => {
    const to = addDays(w.monday, 6), inside = d => d >= w.monday && d <= to && d <= today;
    // Schritte von heute zählen noch nicht mit, der Tag ist nicht vorbei.
    const steps = Array.from({ length: 7 }, (_, i) => addDays(w.monday, i)).filter(d => d < today).map(d => days[d]?.steps).filter(isNum);
    const b = weeks.find(x => x.monday === w.monday);
    return {
      monday: w.monday, to, ...sportRows(w),
      strength: { done: [...strengthDates].filter(inside).length, goal: goals.strengthGoal },
      ride: { done: unitsOf(w).filter(u => u.sport === 'ride' && u.dur >= 600).length, goal: goals.rideGoal },
      steps: { avg: steps.length ? Math.round(mean(steps)) : null, goal: goals.stepGoal },
      easy: b?.easy ?? null, planEasy: b?.plan ?? null,
    };
  };
  const cur = at(monday), prev = at(addDays(monday, -7));
  if (!cur) return null;
  const left = cur.days.flatMap(d => d.planned.filter(p => !p.off && !p.missed));
  const now = { ...page(cur), left: { n: left.length, dur: left.every(p => p.dur > 0) ? left.reduce((s, p) => s + p.dur, 0) : 0 } };
  if (!prev) return { now, last: null };
  const last = page(prev), r = rest(nights, prev.monday);
  if (!last.sports.length && !r.sleep && !r.hrv && !r.rhr) return { now, last: null };
  // Tapering, Wettkampf und Erholung danach: weniger und anders zu trainieren ist hier Absicht.
  const phase = season?.weeks?.find(w => w.monday === prev.monday)?.phase;
  const calm = ['taper', 'race', 'recover'].includes(phase) || races.some(x => mondayOf(x.date) === prev.monday);
  const trusted = u => !!u.split?.own || !gaps.some(g => g.sport === u.sport || g.sport === 'all');
  const before = [1, 2, 3].map(i => at(addDays(prev.monday, -7 * i))).filter(Boolean);
  return { now, last: { ...last, rest: r, ...sentences({ w: prev, before, share: weeks.find(x => x.monday === prev.monday), strength: last.strength, sleep: r.sleep, calm, trusted, style }) } };
}
