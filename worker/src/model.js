// Rechenmodell: nur reine Funktionen, kein Speicher, kein Netz.
import { paces, zones } from './profile.js';
import { withTargets } from './session.js';
import { adaptPlan, levelOf } from './adapt.js';
import { draftLoad, estimator, guide } from './load.js';
import { addChecks, analysisHints, balance, habits, lateHard, ownZones, progress, split, zoneGap } from './analysis.js';
import { review } from './review.js';

// ---------- Datum und Zeit ----------
// Tage werden immer auf dem Datumstext mit 12 Uhr UTC gerechnet, damit die Sommerzeit nichts verschiebt.
const DAY = 86400000;
const noon = date => Date.parse(date + 'T12:00:00Z');
export const addDays = (date, n) => new Date(noon(date) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((noon(a) - noon(b)) / DAY);
export const isWeekend = date => [0, 6].includes(new Date(noon(date)).getUTCDay());
export const mondayOf = date => addDays(date, -((new Date(noon(date)).getUTCDay() + 6) % 7));

const formats = new Map();
function localParts(ms, tz) {
  if (!formats.has(tz)) {
    formats.set(tz, new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  const p = {};
  for (const { type, value } of formats.get(tz).formatToParts(ms)) p[type] = value;
  return p;
}
export function localDate(ms, tz) {
  const p = localParts(ms, tz);
  return `${p.year}-${p.month}-${p.day}`;
}
// Ortszeit, als wäre sie UTC (so liefert Garmin seine „Local“-Zeitstempel).
export function utcToLocalMs(ms, tz) {
  const p = localParts(ms, tz);
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
export function localMsToUtc(localMs, tz) {
  let utc = localMs - (utcToLocalMs(localMs, tz) - localMs);
  return utc + (localMs - utcToLocalMs(utc, tz));
}
export const localToUtc = (date, time, tz) => localMsToUtc(Date.parse(`${date}T${time || '12:00'}:00Z`), tz);

// ---------- Hilfen ----------
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const round = Math.round;
const round1 = v => Math.round(v * 10) / 10;
const de = (v, digits = 1) => v.toFixed(digits).replace('.', ',');
function sd(a, m = mean(a)) {
  return a.length < 2 ? 0 : Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}
function median(a) {
  const s = [...a].sort((x, y) => x - y), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
export const hoursText = sec => {
  const min = round(sec / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`;
};

// ---------- Erholung ----------
export const zPoints = z => 100 / (1 + Math.exp(-(0.9 + 1.2 * z)));
const YELLOW_FROM = 34;
export const colorOf = score => (score >= 67 ? 'green' : score >= YELLOW_FROM ? 'yellow' : 'red');

export function baseStats(values, minSd, trimSd) {
  if (!values.length) return null;
  let list = values;
  if (list.length >= 10) {
    const m = mean(list), s = Math.max(sd(list, m), trimSd);
    list = list.filter(v => Math.abs(v - m) <= 2.5 * s);
  }
  const m = mean(list);
  return { mean: m, sd: Math.max(sd(list, m), minSd), n: values.length };
}

export function sleepQuality(sleep) {
  if (isNum(sleep.score)) return sleep.score;
  if ((isNum(sleep.deep) || isNum(sleep.rem)) && sleep.total > 0) {
    return Math.min(100, ((sleep.deep || 0) + (sleep.rem || 0)) / sleep.total / 0.4 * 100);
  }
  return 70;
}
export const sleepPoints = (totalSec, needSec, quality) =>
  100 * (0.65 * Math.min(1, totalSec / needSec) ** 1.5 + 0.35 * quality / 100);

const hasSleep = d => !!(d && d.sleep && d.sleep.total > 0);
export const hasNight = d => !!d && (hasSleep(d) || isNum(d.hrv));

// Basis = die 30 Tage vor dem Tag, ohne kranke Tage.
export function baseline(days, date, checks = {}) {
  const hrv = [], rhr = [], sleep = [];
  let nights = 0;
  for (let i = 1; i <= 30; i++) {
    const key = addDays(date, -i), d = days[key];
    if (!d || checks[key]?.sick) continue;
    if (!hasNight(d)) continue;
    nights++;
    if (isNum(d.hrv)) hrv.push(Math.log(d.hrv));
    if (isNum(d.rhr)) rhr.push(d.rhr); // zählt nur mit gemessener Nacht
    if (hasSleep(d)) sleep.push(d.sleep.total);
  }
  const usual = sleep.length ? mean(sleep) : null;
  return {
    nights,
    hrv: baseStats(hrv, 0.05, 0.08),
    rhr: baseStats(rhr, 1.5, 1.5),
    usualSleep: usual,
    need: sleep.length < 5 ? 8 * 3600 : clamp(usual, 7 * 3600, 9 * 3600),
  };
}

export const isPartialNight = (day, base) =>
  hasSleep(day) && base.usualSleep > 0 && day.sleep.total < 0.8 * base.usualSleep && (day.noMeasureMin || 0) >= 90;

const EST_QUALITY = { schlecht: 40, okay: 70, gut: 90 };
export const estimatePoints = (est, need) => sleepPoints(est.h * 3600, need, EST_QUALITY[est.q] ?? 70);

function measured(days, date, checks) {
  const base = baseline(days, date, checks);
  const day = days[date];
  const out = { base, score: null, parts: [], partial: false, onlyHrv: false };
  if (base.nights < 5 || !hasNight(day)) return out;
  const est = checks[date]?.sleepEst;
  out.partial = isPartialNight(day, base);
  const parts = [];

  if (isNum(day.hrv) && base.hrv && base.hrv.n >= 5) {
    const z = (Math.log(day.hrv) - base.hrv.mean) / base.hrv.sd;
    const usual = Math.exp(base.hrv.mean);
    const word = z > 0.5 ? 'höher als üblich, das ist gut' : z < -0.5 ? 'niedriger als üblich' : 'im üblichen Bereich';
    parts.push({ key: 'hrv', label: 'HRV', weight: 50, points: zPoints(z), low: z < -0.5, text: `${round(day.hrv)} ms, üblich sind ${round(usual)} ms – ${word}.` });
  }
  const hasHrv = parts.length > 0;
  if (isNum(day.rhr) && base.rhr && base.rhr.n >= 5) {
    const z = (base.rhr.mean - day.rhr) / base.rhr.sd;
    const word = z > 0.5 ? 'niedriger als üblich, das ist gut' : z < -0.5 ? 'höher als üblich' : 'im üblichen Bereich';
    parts.push({ key: 'rhr', label: 'Ruhepuls', weight: hasHrv ? 25 : 50, points: zPoints(z), low: z < -0.5, text: `${round(day.rhr)} Schläge, üblich sind ${round(base.rhr.mean)} – ${word}.` });
  }
  const vital = parts.length > 0;
  if (hasSleep(day) && !out.partial) {
    const q = sleepQuality(day.sleep), share = day.sleep.total / base.need;
    const word = share >= 0.95 ? 'im üblichen Rahmen' : share >= 0.8 ? 'etwas kurz' : 'zu kurz';
    parts.push({ key: 'sleep', label: 'Schlaf', weight: hasHrv ? 25 : 50, points: sleepPoints(day.sleep.total, base.need, q), low: share < 0.8 || q < 50, text: `${hoursText(day.sleep.total)} bei ${hoursText(base.need)} Vergleichswert, Qualität ${round(q)} – ${word}.` });
  } else if (est) {
    parts.push({ key: 'sleep', label: 'Schlaf (eigene Angabe)', weight: hasHrv ? 25 : 50, points: estimatePoints(est, base.need), low: est.h * 3600 < 0.8 * base.need || est.q === 'schlecht', text: `${de(est.h)} h, Gefühl ${est.q}.` });
  }
  if (!vital) return out; // nur Schlaf allein ergibt keinen Wert
  const sum = parts.reduce((s, p) => s + p.weight, 0);
  out.score = round(parts.reduce((s, p) => s + p.points * p.weight, 0) / sum);
  // Ist nur die HRV auffällig, wird es höchstens gelb: Ein einzelner HRV-Wert darf kein Training absagen.
  if (out.score < YELLOW_FROM && parts.every(p => p.low === (p.key === 'hrv'))) { out.score = YELLOW_FROM; out.onlyHrv = true; }
  out.parts = parts
    .map(p => ({ ...p, points: round(p.points), weight: round(p.weight / sum * 100), effect: (p.points - zPoints(0)) * p.weight / sum }))
    .sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect))
    .map(({ effect, low, ...p }) => ({ ...p, direction: effect > 3 ? 'up' : effect < -3 ? 'down' : 'flat' }));
  return out;
}

// Grund für eine fehlende Nacht. syncedUntil ist ein echter Zeitpunkt (UTC).
export function missingReason(day, date, tz) {
  const six = localToUtc(date, '06:00', tz);
  if (!day || !(day.syncedUntil >= six)) return 'notSynced';
  return (day.noMeasureMin || 0) >= 180 ? 'notWorn' : 'notDetected';
}

export function recovery(days, date, { checks = {}, tz = 'Europe/Berlin' } = {}) {
  const m = measured(days, date, checks);
  const { base } = m;
  const out = {
    status: 'ok', score: null, color: null, title: '', text: '', provisional: false, estimated: false,
    partial: m.partial, missing: null, nights: base.nights, parts: m.parts,
  };
  const anyDay = Object.values(days).some(hasNight);
  if (!anyDay) return { ...out, status: 'nodata', title: 'Noch keine Daten', text: 'Sobald Garmin die ersten Nächte liefert, geht es hier los.' };
  if (!hasNight(days[date])) out.missing = missingReason(days[date], date, tz);
  if (base.nights < 5) {
    return { ...out, status: 'building', title: 'Basis wird aufgebaut', text: `${base.nights} von 5 Nächten gesammelt. Danach gibt es den ersten Wert.` };
  }
  out.provisional = base.nights < 14;
  if (m.score !== null) {
    return { ...out, score: m.score, color: colorOf(m.score), title: { green: 'Gut erholt', yellow: 'Teilweise erholt', red: 'Wenig erholt' }[colorOf(m.score)], text: [m.partial && `Die Uhr hat nur einen Teil der Nacht gemessen. ${checks[date]?.sleepEst ? 'Beim Schlaf zählt deshalb deine eigene Angabe.' : 'Der Schlaf zählt heute nicht mit.'}`, m.onlyHrv && 'Von deinen Nachtwerten ist nur die HRV auffällig. Das allein macht den Wert vom Morgen nicht rot.'].filter(Boolean).join(' ') };
  }
  if (!out.missing) return { ...out, status: 'insufficient', title: 'Zu wenig gemessen', text: 'Für heute fehlen HRV und Ruhepuls.' };
  if (out.missing === 'notSynced') return { ...out, status: 'waiting', title: 'Warte auf die Nacht', text: 'Öffne kurz Garmin Connect, damit die Uhr ihre Daten überträgt.' };

  const why = out.missing === 'notWorn' ? 'Die Uhr wurde nachts nicht getragen.' : 'Die Uhr hat keinen Schlaf erkannt.';
  const last = [];
  for (let i = 1; i <= 7 && last.length < 3; i++) {
    const s = measured(days, addDays(date, -i), checks).score;
    if (s !== null) last.push(s);
  }
  if (!last.length) return { ...out, status: 'missing', title: 'Keine Nacht gemessen', text: why };
  let w = 0, sum = 0;
  last.forEach((s, i) => { sum += s * (3 - i); w += 3 - i; });
  let score = sum / w;
  const est = checks[date]?.sleepEst;
  if (est) score = 0.6 * score + 0.4 * estimatePoints(est, base.need);
  score = round(score);
  return {
    ...out, status: 'estimated', estimated: true, score, color: colorOf(score), title: 'Geschätzt',
    text: `${why} Der Wert ist aus den letzten Tagen${est ? ' und deiner Schlafangabe' : ''} geschätzt.`,
  };
}

// Erholung nach dem Training (seit 1.34, vom Nutzer so gewünscht): Es gilt der Wert vom Morgen, nur gemachtes Training senkt ihn. Bis 1.33 folgte der Ring der Body Battery.
// Abzug in Prozent: TRAINING_CUT mal Belastung des heutigen Trainings (Skala 0 bis 100, ohne Schritte). Annahme, höchstens 40 %.
// Nur für den Ring. Grenze, Bereich, Vorschläge und Verlauf rechnen weiter mit dem Wert vom Morgen, sonst zählte das Training von heute doppelt.
const TRAINING_CUT = 0.4;
export function recoveryNow(rec, trained) {
  if (!isNum(rec.score) || !(trained > 0)) return null;
  const load = round(loadScore(trained)), minus = round(load * TRAINING_CUT), score = round(rec.score * (1 - minus / 100));
  return score < rec.score ? { score, color: colorOf(score), load, minus } : null;
}

// ---------- Belastung ----------
export const loadScore = trimp => 100 * (1 - Math.exp(-trimp / 220));
export const stepsTrimp = steps => (isNum(steps) ? 1.2 * Math.max(0, steps - 3000) / 1000 : 0);

export function trimp(act, hr = {}) {
  const zones = act.zones || [];
  if (zones.some(z => z > 0)) return zones.reduce((s, sec, i) => s + (sec || 0) / 60 * (i + 1), 0);
  const min = (act.dur || 0) / 60;
  const rest = hr.rest || 60, max = hr.max || 190;
  if (act.avgHr > 0 && max > rest) {
    const x = clamp((act.avgHr - rest) / (max - rest), 0, 1);
    return min * x * 0.64 * Math.exp(1.92 * x);
  }
  return min * 1.5;
}

// Art einer Radfahrt nach der Aktivitätsart von Garmin. Zeitfahren kennt Garmin nicht als eigene Art.
export const BIKE_KINDS = ['road', 'gravel', 'mtb', 'indoor'];
export function bikeKind(type) {
  const t = String(type || '').toLowerCase();
  return /indoor|virtual|spin/.test(t) ? 'indoor' : /gravel|cyclocross|mixed/.test(t) ? 'gravel' : /mountain|downhill|enduro|bmx/.test(t) ? 'mtb' : 'road';
}
export function sportOf(type) {
  const t = String(type || '').toLowerCase();
  if (/multi_?sport|triathlon|duathlon|aquathlon|swimrun|brick/.test(t)) return 'multi';
  if (/strength|weight_training/.test(t)) return 'strength';
  if (/swim/.test(t)) return 'swim';
  if (/cycling|biking|bike|bmx|ride/.test(t)) return 'ride';
  if (/running|run$/.test(t)) return 'run';
  if (/hiking|walking|mountaineering|rucking/.test(t)) return 'hike';
  return 'other';
}

const actSpan = (a, tz) => {
  const start = localToUtc(a.date, a.time, tz);
  return { start, end: start + (a.dur || 0) * 1000 };
};
// Eine kurze Quick Session (Dehnen, Rumpf …) ermüdet Muskeln, zählt aber nicht als Krafteinheit der Woche und erfüllt keinen Plan. Grenze ist eine Annahme.
export const isShort = s => !!s?.quick && s.end - s.start < 25 * 60000;
// Welche Aufzeichnung der Uhr und welche Krafteinheit aus der App sind dasselbe Training? list und sessions: alles von einem Tag.
// Nur was die Uhr als Kraft aufzeichnet: höchstens 3 h Abstand, oder es gibt an dem Tag genau eine von beiden (Annahme).
// Was der Nutzer getrennt hat (apart), bleibt getrennt.
// of: Kennung der Uhr-Einheit → Krafteinheit, done: Kennungen der Krafteinheiten, die in einer Uhr-Einheit stecken.
export function strengthPairs(list, all, tz) {
  const of = new Map(), done = new Set(), sessions = all.filter(s => !s.apart), watch = sessions.length ? list.filter(a => sportOf(a.type) === 'strength') : [];
  if (!watch.length) return { of, done };
  const long = sessions.filter(s => !isShort(s)), single = watch.length === 1 && long.length === 1;
  const pairs = watch.flatMap(a => {
    const { start, end } = actSpan(a, tz);
    return sessions.map(s => {
      const both = Math.min(end, s.end) - Math.max(start, s.start), half = both > 0 && both >= Math.min(end - start, s.end - s.start) / 2;
      return { a, s, both, half, ok: half || both >= -3 * 3600000 || (single && s === long[0]) };
    });
  }).filter(p => p.ok).sort((x, y) => y.both - x.both);
  for (const { a, s } of pairs) if (!of.has(a.id) && !done.has(s.id)) { of.set(a.id, s); done.add(s.id); }
  // Zwei Aufzeichnungen in einem Training oder umgekehrt: gehören dazu, statt doppelt zu zählen.
  for (const { a, s, half } of pairs) if (half) { if (!of.has(a.id)) of.set(a.id, s); done.add(s.id); }
  return { of, done };
}

export function dayTrimp(date, { days, acts, sessions, hr, tz }) {
  const list = acts[date] || [];
  let sum = stepsTrimp(days[date]?.steps);
  for (const a of list) sum += trimp(a, hr);
  const own = sessions.filter(s => s.date === date), { done } = strengthPairs(list, own, tz);
  for (const s of own) {
    if (done.has(s.id)) continue;
    sum += trimp({ dur: (s.end - s.start) / 1000 }); // ohne Puls
  }
  return sum;
}

export function loadRatio(trimpOf, date, firstDate) {
  if (!firstDate) return { ratio: null, high: false };
  const span = Math.min(28, diffDays(date, firstDate) + 1);
  if (span < 14) return { ratio: null, high: false };
  const avg = n => { let s = 0; for (let i = 0; i < n; i++) s += trimpOf(addDays(date, -i)); return s / n; };
  const long = avg(span);
  if (long <= 5) return { ratio: null, high: false };
  const ratio = avg(7) / long;
  return { ratio: Math.round(ratio * 100) / 100, high: ratio > 1.5 };
}

// Formkurve: Fitness = gleitendes Mittel der Tagesbelastung über 42 Tage, Ermüdung über 7 Tage.
// Beide starten beim Schnitt der ersten 28 Tage (seit 1.33.1, Annahme). Von null aus stiege die Fitness monatelang, auch wenn sich am Training nichts ändert.
export function formCurve(trimpOf, today, firstDate, show = 90) {
  if (!firstDate || firstDate > today) return [];
  const out = [];
  const first = Math.min(28, diffDays(today, firstDate) + 1);
  let fit = mean(Array.from({ length: first }, (_, i) => trimpOf(addDays(firstDate, i)))), tired = fit;
  for (let date = firstDate; date <= today; date = addDays(date, 1)) {
    const load = trimpOf(date), form = fit - tired; // Frische zählt den Stand vom Vorabend
    fit += (load - fit) / 42;
    tired += (load - tired) / 7;
    out.push({ date, fitness: round(fit), fatigue: round(tired), form: round(form), early: diffDays(date, firstDate) < 42 });
  }
  return out.slice(-show);
}

// ---------- Morgen-Check und Anzeichen für schlechte Erholung ----------
// Fünf Fragen von 1 (schlecht) bis 5 (gut), zusammen 5 bis 25 Punkte. Ältere Einträge haben nur „feel“.
export const SCALES = ['energy', 'sleep', 'muscles', 'calm', 'drive'];
// Angaben zu gestern und zur Nacht. Sie erklären nur und zählen nie als Anzeichen. Alkohol steht aus älteren Versionen in „alc“.
// Bis 1.31 galt PAST_OLD. Andere Bedeutung heißt anderer Schlüssel, alte Einträge bleiben, werden aber nicht mehr verglichen.
export const PAST_OLD = ['late', 'caffeine', 'food', 'drink', 'work', 'travel', 'relax', 'nap'];
export const YESTERDAY = ['coffee', 'meal', 'longday', 'trip', 'nap', 'boots', 'hot', 'woken'];
export const checkScore = c => (c?.scales ? SCALES.reduce((n, k) => n + c.scales[k], 0) : null);

const SIGN_Z = -0.5; // Annahme: halbe übliche Schwankung
// Mittlere Nacht (Median, damit eine einzelne Nacht nichts auslöst) der letzten 7 Tage gegen die 30 Tage davor. HRV zählt doppelt so viel wie der Ruhepuls, wie beim Erholungswert.
export function nightTrend(days, today, checks = {}) {
  const base = baseline(days, addDays(today, -6), checks), hrv = [], rhr = [];
  for (let i = 0; i < 7; i++) {
    const d = days[addDays(today, -i)];
    if (!hasNight(d)) continue;
    if (isNum(d.hrv)) hrv.push(Math.log(d.hrv));
    if (isNum(d.rhr)) rhr.push(d.rhr);
  }
  const z = [];
  if (hrv.length >= 4 && base.hrv?.n >= 10) z.push([2, (median(hrv) - base.hrv.mean) / base.hrv.sd]);
  if (rhr.length >= 4 && base.rhr?.n >= 10) z.push([1, (base.rhr.mean - median(rhr)) / base.rhr.sd]);
  return z.length ? z.reduce((s, [w, v]) => s + w * v, 0) / z.reduce((s, [w]) => s + w, 0) : null;
}
// Drei mögliche Anzeichen. Nachtwerte zählen zusammen nur als eines. Viel Belastung ist eine Ursache und seit 1.21 kein Anzeichen mehr.
export function badSigns({ days, checks = {}, today, share }) {
  const out = [], c = checks[today], add = (key, text) => out.push({ key, text });
  const trend = nightTrend(days, today, checks);
  if (trend !== null && trend <= SIGN_Z) add('night', 'HRV und Ruhepuls in den letzten 7 Tagen meist schlechter als üblich');
  const badNight = date => { const s = share(date); return (isNum(s) && s < 0.75) || checks[date]?.scales?.sleep <= 2; };
  if (badNight(today) && badNight(addDays(today, -1))) add('sleep', 'Zwei Nächte hintereinander zu kurz oder schlecht geschlafen');
  const score = checkScore(c), before = [];
  for (let i = 1; i <= 60; i++) { const old = checks[addDays(today, -i)], v = checkScore(old); if (v !== null && !old.sick) before.push(v); }
  if (c?.scales ? c.scales.energy <= 2 : c?.feel === 1) add('feel', 'Du hast heute wenig Energie');
  else if (score !== null && before.length >= 14 && score <= mean(before) - Math.max(3, sd(before))) add('feel', 'Dein Morgen-Check liegt deutlich unter deinem Schnitt');
  return out;
}

// ---------- Muskeln ----------
export const TAU = {
  quads: 40, hams: 40, lowback: 40, glutes: 36, chest: 32, lats: 30, upperback: 30, fdelt: 26,
  sdelt: 24, rdelt: 24, biceps: 24, triceps: 24, calves: 22, forearms: 20, abs: 20, obliques: 20,
};
export const GROUPS = {
  brust: { label: 'Brust', muscles: ['chest'] },
  lat: { label: 'Latissimus', muscles: ['lats'] },
  trapez: { label: 'Trapez', muscles: ['upperback'] },
  schultern: { label: 'Schultern', muscles: ['fdelt', 'sdelt', 'rdelt'] },
  bizeps: { label: 'Bizeps', muscles: ['biceps'] },
  trizeps: { label: 'Trizeps', muscles: ['triceps'] },
  griff: { label: 'Unterarme', muscles: ['forearms'] },
  rumpf: { label: 'Rumpf', muscles: ['abs', 'obliques', 'lowback'] },
  vorn: { label: 'Beine vorn', muscles: ['quads'] },
  hinten: { label: 'Po & Beinbeuger', muscles: ['glutes', 'hams'] },
  waden: { label: 'Waden', muscles: ['calves'] },
};
export const PAIN = {
  nacken: { label: 'Nacken', groups: ['trapez'] },
  schulter: { label: 'Schulter', groups: ['schultern', 'brust'] },
  ellbogen: { label: 'Ellbogen', groups: ['bizeps', 'trizeps', 'griff'] },
  knie: { label: 'Knie', groups: ['vorn'] },
  ruecken: { label: 'Rücken', groups: ['lat', 'trapez', 'rumpf', 'hinten'] },
  huefte: { label: 'Hüfte', groups: ['hinten'] },
  wade: { label: 'Wade/Achillessehne', groups: ['waden'] },
  fuss: { label: 'Fuß', groups: ['waden'] },
  sonstiges: { label: 'Sonstiges', groups: [] },
};
const SPORT_STIM = {
  swim: { lats: 1.2, upperback: 0.8, fdelt: 0.8, sdelt: 0.4, triceps: 0.8, chest: 0.5, abs: 0.4 },
  ride: { quads: 1.4, glutes: 0.8, calves: 0.5 },
  run: { calves: 1.2, hams: 0.8, quads: 0.8, glutes: 0.6 },
  multi: { quads: 1, calves: 0.7, glutes: 0.6, hams: 0.3, lats: 0.2, upperback: 0.1, fdelt: 0.1, triceps: 0.1 }, // Annahme: halb Rad, ein Drittel Laufen, Rest Schwimmen
  hike: { quads: 0.6, calves: 0.6, glutes: 0.4 },
  strength: { chest: 2.2, lats: 2, upperback: 1.6, fdelt: 1.2, sdelt: 0.6, biceps: 1.2, triceps: 1.2, quads: 2.2, glutes: 1.8, hams: 1.2, abs: 1 },
};
const SORE_MIN = [0, 25, 35, 50, 70, 85];
const PAIN_MIN = [0, 20, 35, 55, 70, 85];
export const setStim = rir => (isNum(rir) ? [1.15, 0.95, 0.85, 0.7, 0.55][Math.max(0, Math.floor(rir))] ?? 0.4 : 0.8);

export function muscleFatigue({ sessions = [], acts = {}, hr, tz, now }) {
  const units = Object.fromEntries(Object.keys(TAU).map(m => [m, 0]));
  const add = (muscle, stim, end) => {
    if (!(muscle in TAU) || end > now) return;
    units[muscle] += stim * Math.exp(-(now - end) / 3600000 / TAU[muscle]);
  };
  for (const s of sessions) {
    for (const ex of s.exercises || []) {
      const stim = (ex.sets || []).reduce((sum, set) => sum + setStim(set.rir), 0);
      for (const m of ex.muscles?.primary || []) add(m, stim, s.end);
      for (const m of ex.muscles?.secondary || []) add(m, stim / 2, s.end);
    }
  }
  const paired = new Set(Object.entries(acts).flatMap(([date, list]) => [...strengthPairs(list, sessions.filter(s => s.date === date), tz).of.keys()]));
  for (const a of Object.values(acts).flat()) {
    const sport = sportOf(a.type), table = SPORT_STIM[sport];
    if (!table || !(a.dur > 0) || paired.has(a.id)) continue; // die Übungen selbst sind genauer
    const factor = sport === 'strength' ? 1 : clamp(trimp(a, hr) / (a.dur / 60) / 2.5, 0.4, 1.4);
    const { end } = actSpan(a, tz);
    for (const [m, per60] of Object.entries(table)) add(m, per60 * a.dur / 3600 * factor, end);
  }
  return Object.fromEntries(Object.entries(units).map(([m, u]) => [m, u * 20])); // 5 volle Sätze = 100 %
}

const muscleState = value => (value >= 55 ? 'tired' : value >= 25 ? 'partly' : 'ready');
export function muscleGroups(fatigue, check) {
  return Object.entries(GROUPS).map(([id, g]) => {
    let muscle = g.muscles[0];
    for (const m of g.muscles) if (fatigue[m] > fatigue[muscle]) muscle = m;
    let value = fatigue[muscle], from = 'training';
    const sore = SORE_MIN[check?.sore?.[id] || 0];
    let painLevel = 0;
    for (const [spot, level] of Object.entries(check?.pain || {})) {
      if (PAIN[spot]?.groups.includes(id)) painLevel = Math.max(painLevel, level);
    }
    const floor = Math.max(sore, PAIN_MIN[painLevel]);
    if (floor > value) { value = floor; from = 'check'; }
    const state = muscleState(value);
    const tau = Math.max(...g.muscles.map(m => (m === muscle || from === 'check' ? TAU[m] : 0)));
    return {
      id, label: g.label, fatigue: Math.min(100, round(value)), state,
      readyIn: value >= 25 ? Math.max(1, Math.ceil(tau * Math.log(value / 25))) : 0, pain: painLevel, from,
    };
  });
}

// ---------- Ring Schlaf ----------
// Letzte Nacht in Prozent des Schlafziels (8 Stunden, vom Nutzer festgelegt). Eine unvollständig gemessene oder fehlende Nacht zählt nur mit eigener Angabe.
// Ab 90 % im Ziel, ab 75 % etwas kurz, darunter zu kurz (Annahme, genauer misst die Uhr nicht).
// Erholungswert, Anzeichen und Kraft-Empfehlung rechnen weiter mit der eigenen Gewohnheit (base.need).
export const SLEEP_GOAL = 8 * 3600;
export function sleepRing({ day, base, est = null }) {
  const full = hasSleep(day) && !isPartialNight(day, base), sec = full ? day.sleep.total : est ? est.h * 3600 : null;
  if (sec === null) return { pct: null, sec: null, state: null, own: false };
  const pct = round(sec / SLEEP_GOAL * 100);
  return { pct, sec: round(sec), state: pct >= 90 ? 'enough' : pct >= 75 ? 'short' : 'low', own: !full };
}

// ---------- Empfehlung ----------
const RACE_REST = 4; // Tage vor einem A- oder B-Wettkampf ohne Krafttraining (seit 1.33.1, Annahme, passend zur Tapering-Phase in plan.js)
// signLevel: Stufe aus den Anzeichen für schlechte Erholung (adapt.js). raceIn: Tage bis zum nächsten A- oder B-Wettkampf.
export function recommend(x) {
  const { check = null, rec, groups, strained = groups, sleepShare, prevShares = [], strengthToday, hoursSinceStrength, daysSinceStrength, recentPain = [], week, signLevel = 0, raceIn = null } = x;
  const notes = [];
  const good = groups.filter(g => g.state === 'ready' && g.pain < 2).map(g => g.label);
  const tired = groups.filter(g => g.state === 'tired').map(g => g.label);
  const done = (level, title, text) => ({ level, title, text, good, tired, notes, week });

  if (recentPain.filter(p => p >= 2).length >= 3) notes.push('Schmerzen an mehreren Tagen: bitte abklären lassen.');
  if (check?.sick) return done('pause', 'Krank – Pause', 'Heute kein Training. Erst wieder anfangen, wenn du dich gesund fühlst.');
  if (Math.max(0, ...Object.values(check?.pain || {})) >= 4) return done('pause', 'Pause', 'Bei starken Schmerzen heute nicht trainieren.');
  if (strengthToday) return done('done', 'Kraft erledigt', 'Für heute reicht es. Jetzt zählt die Erholung.');
  if (rec.color === 'red') return done('pause', 'Pause', 'Dein Körper ist noch nicht erholt. Lass das Krafttraining heute aus.');
  if (raceIn !== null && raceIn <= RACE_REST) return done('pause', 'Pause vor dem Wettkampf', raceIn ? `Dein Wettkampf ist ${raceIn === 1 ? 'morgen' : `in ${raceIn} Tagen`}. Krafttraining macht jetzt nur noch müde.` : 'Heute ist dein Wettkampf.');
  if (signLevel >= 3) return done('pause', 'Pause', 'Heute gibt es mehrere Anzeichen für schlechte Erholung.');

  let level = rec.color ? (rec.color === 'green' ? 'full' : 'light') : (isNum(sleepShare) && sleepShare >= 0.8 ? 'full' : 'light');
  const lower = () => { level = level === 'full' ? 'light' : 'pause'; };
  const reasons = [];
  if (isNum(sleepShare) && sleepShare < 0.75) {
    if (sleepShare < 0.6 || prevShares.some(s => isNum(s) && s < 0.75)) reasons.push('zu wenig Schlaf');
    else notes.push('Kurze Nacht: heute früher ins Bett.');
  }
  if (reasons.length) lower();
  const why = reasons.length ? ` Grund: ${reasons.join(' und ')}.` : '';

  // strained: müde nur durch Krafttraining und Morgen-Check. Rad, Laufen und Schwimmen allein lösen keine Kraft-Pause aus.
  if (isNum(hoursSinceStrength) && hoursSinceStrength < 48 && strained.filter(g => g.state === 'tired').length >= 2) {
    return done('pause', 'Kraft-Pause', 'Das letzte Training ist weniger als zwei Tage her und mehrere Muskeln sind davon oder nach deinem Morgen-Check noch müde.');
  }
  const comeback = level !== 'pause' && daysSinceStrength >= 10;
  if (!comeback) {
    if (check?.feel === 3 && level === 'light') level = 'full';
    if (check?.feel === 1 && level === 'full') level = 'light';
  }
  if (signLevel === 2 && level === 'full') { level = 'light'; if (check?.health !== 'weak') reasons.push('zwei Anzeichen für schlechte Erholung'); }
  if (check?.health === 'weak') { if (level === 'full') level = 'light'; notes.push('Du bist leicht angeschlagen: heute lieber weniger.'); }
  if (check?.alc) notes.push('Alkohol gestern: heute nicht steigern.');
  if (check?.stress) notes.push('Viel Stress: Pausen zwischen den Sätzen ruhig länger machen.');
  if (comeback) return done('return', 'Wiedereinstieg', 'Die letzte Krafteinheit ist länger her. Mach etwa zwei Drittel der Sätze.');
  if (level === 'pause') return done('pause', 'Pause', `Heute besser kein Krafttraining.${why}`);
  if (level === 'full') return done('full', 'Kraft voll', check?.alc ? 'Trainiere wie geplant, aber ohne zu steigern.' : 'Trainiere wie geplant. Steigern ist erlaubt.');
  return done('light', 'Kraft leicht', `Sätze wie geplant, aber nicht steigern.${reasons.length ? ` Grund: ${reasons.join(' und ')}.` : ''}`);
}

// ---------- Gewicht ----------
export function weightTrend(days, manual, date) {
  const get = d => manual[d]?.kg ?? days[d]?.gKg ?? null;
  const week = off => {
    const list = [];
    for (let i = 0; i < 7; i++) { const v = get(addDays(date, -i - off)); if (v !== null) list.push(v); }
    return list.length ? mean(list) : null;
  };
  let latest = null;
  for (let i = 0; i < 90 && !latest; i++) {
    const d = addDays(date, -i), kg = get(d);
    if (kg !== null) latest = { date: d, kg: round1(kg), manual: !!manual[d] };
  }
  const now7 = week(0), prev7 = week(7);
  return { latest, avg7: now7 === null ? null : round1(now7), trendPct: now7 && prev7 ? round1((now7 / prev7 - 1) * 100) : null };
}

// ---------- Schlafenszeit ----------
const sleepMinute = (ms, local, tz) => {
  const d = new Date(local ? ms : utcToLocalMs(ms, tz));
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const clock = min => { const m = ((round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// Schnitt der letzten 7 Nächte, ab 4 ganz gemessenen.
export function sleepAverage(night, today) {
  const l = Array.from({ length: 7 }, (_, i) => night(addDays(today, -i))?.sleep).filter(v => v > 0);
  return l.length >= 4 ? { sec: round(mean(l)), n: l.length } : null;
}
// 30 Minuten Puffer zum Einschlafen und für Wachphasen, höchstens 30 Minuten früher als die übliche Einschlafzeit (Annahmen).
export function bedtime(days, date, need, tz) {
  const all = [], same = [], asleep = [], tomorrow = addDays(date, 1);
  for (let i = 0; i < 30; i++) {
    const key = addDays(date, -i), s = days[key]?.sleep;
    if (!s?.end || !(s.total > 0)) continue;
    const min = sleepMinute(s.end, s.local, tz);
    all.push(min);
    const like = isWeekend(key) === isWeekend(tomorrow), from = s.start ? sleepMinute(s.start, s.local, tz) : null;
    if (like) same.push(min);
    if (from !== null) asleep.push([from >= 720 ? from - 1440 : from, like]);
  }
  if (all.length < 5) return null;
  const wake = median(same.length ? same : all);
  const near = asleep.filter(x => x[1]).map(x => x[0]), usual = asleep.length >= 5 ? median(near.length ? near : asleep.map(x => x[0])) : null;
  const full = wake - need / 60 - 30, bed = usual === null || usual - 30 - full < 10 ? full : usual - 30; // unter 10 Minuten Unterschied zählt das Ziel
  return { bed: clock(bed), full: bed > full ? clock(full) : null, wake: clock(wake), weekend: isWeekend(tomorrow) };
}

// ---------- Kalender ----------
export const CALENDAR_WEEKS = 13;
export const CALENDAR_AHEAD = 12;
export const SPORTS = ['swim', 'ride', 'run', 'multi', 'strength', 'other'];
// Erster und letzter Tag, den der Kalender zeigt. Nur darin lässt sich planen.
// until: Reicht ein Plan weiter (KI-Plan bis zum Rennen), geht der Kalender bis zu dieser Woche.
export const PLAN_AHEAD = 52; // Wochen voraus, in denen sich planen lässt. Weiter als calendarSpan reicht der Kalender erst mit einem Plan.
export const planEnd = today => addDays(mondayOf(today), 7 * PLAN_AHEAD + 6);
export const calendarSpan = (today, until = '') => { const from = addDays(mondayOf(today), -7 * (CALENDAR_WEEKS - 1)), to = addDays(mondayOf(today), 7 * CALENDAR_AHEAD + 6); return { from, to: until > to ? addDays(mondayOf(until), 6) : to }; };
// Wochen ab Montag, neueste zuletzt: Einheiten und Geplantes je Tag, Summen je Sportart.
// Das Rad einer Fahrt: von Hand gewählt, sonst nach der Art der Fahrt. auto = was ohne Auswahl gilt.
export function bikeOf(a, bikes, rides) {
  const auto = bikes.find(b => b.kinds.includes(bikeKind(a.type)))?.id || '', chosen = rides['g' + a.id]?.bike;
  const own = chosen === '' || bikes.some(b => b.id === chosen);
  return { id: own ? chosen : auto, auto, own };
}
export const withPlanTargets = (plans, z) => plans.map(p => ({ ...withTargets(p, z), ...(p.orig ? { orig: withTargets(p.orig, z) } : {}) }));
export function calendar({ acts = {}, sessions = [], plans = [], ratings = {}, pulse = {}, bikes = [], rides = {}, today, tz, until = '', span = null }) { // span: ältere Wochen statt der üblichen
  const { from: first, to: end } = span || calendarSpan(today, plans.reduce((m, p) => (p.date > m ? p.date : m), until));
  return Array.from({ length: (diffDays(end, first) + 1) / 7 }, (_, w) => {
    const monday = addDays(first, 7 * w);
    const sums = Object.fromEntries(SPORTS.map(s => [s, { n: 0, dur: 0, dist: 0, plan: 0 }]));
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i), list = date <= today ? acts[date] || [] : [];
      // Kennung einer trainierten Einheit: „g“ und die Nummer von Garmin oder „s“ und die Nummer aus der Trainings-App.
      const mine = date > today ? [] : sessions.filter(s => s.date === date), { of, done } = strengthPairs(list, mine, tz);
      const units = list.map(a => {
        const twin = of.get(a.id), sport = sportOf(a.type);
        // Die eigene Angabe gilt vor der vom Garmin-Gerät.
        const own = ratings['g' + a.id] || (twin && ratings['s' + twin.id]) || null, told = pulse[`${date}:${a.id}`];
        return { id: 'g' + a.id, ...(twin ? { log: twin.id } : {}), ...(isShort(twin) ? { short: true } : {}), rpe: own?.rpe ?? told?.rpe ?? null, feel: own?.feel ?? told?.feel ?? null, own: !!own, device: { rpe: !own?.rpe && !!told?.rpe, feel: !own?.feel && !!told?.feel }, split: split(a), sport, ...(sport === 'ride' ? { bike: bikeOf(a, bikes, rides) } : {}), name: twin?.name || a.name || '', time: a.time || '', dur: a.dur || 0, dist: a.dist || 0, avgHr: a.avgHr ?? null, watts: a.watts ?? null };
      });
      // Krafteinheiten aus der Trainings-App nur, wenn die Uhr sie nicht schon hat.
      for (const s of mine) {
        if (done.has(s.id)) continue;
        units.push({ id: 's' + s.id, log: s.id, ...(s.apart && list.some(a => sportOf(a.type) === 'strength') ? { apart: true } : {}), ...(isShort(s) ? { short: true } : {}), rpe: ratings['s' + s.id]?.rpe ?? null, feel: ratings['s' + s.id]?.feel ?? null, own: !!ratings['s' + s.id], device: { rpe: false, feel: false }, split: null, sport: 'strength', name: s.name || 'Kraft', time: '', dur: Math.round((s.end - s.start) / 1000), dist: 0, avgHr: null, watts: null });
      }
      units.sort((a, b) => a.time.localeCompare(b.time));
      for (const u of units) { const s = sums[u.sport] || sums.other; s.n++; s.dur += u.dur; s.dist += u.dist; }
      return { date, units, planned: matchPlans(units, plans.filter(p => p.date === date), date, today, sums) };
    });
    const planTotal = SPORTS.reduce((s, k) => s + sums[k].plan, 0);
    return { monday, days, sums, total: days.flatMap(d => d.units).reduce((s, u) => s + u.dur, 0), planTotal };
  });
}

// Reihenfolge am Tag: erst nach Uhrzeit, Einheiten ohne Uhrzeit danach in der Reihenfolge, in der sie entstanden sind.
export const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99') || (a.created || 0) - (b.created || 0);
// Geplant gegen trainiert: je Plan höchstens eine Einheit derselben Sportart am selben Tag.
// Zuerst finden die Paare zusammen, die in Dauer (sonst Distanz) am besten passen. Ohne Angaben im Plan: die längste Einheit.
// Ein erfüllter Plan hängt an der Einheit, der Rest bleibt als offen oder nicht gemacht stehen.
function matchPlans(units, plans, date, today, sums) {
  const list = [...plans].sort((a, b) => (a.created || 0) - (b.created || 0));
  const gap = (u, p) => {
    for (const key of ['dur', 'dist']) if (p[key] > 0 && u[key] > 0) return Math.abs(Math.log(u[key] / p[key]));
    return Infinity;
  };
  const pairs = [];
  list.forEach((p, i) => {
    if (p.off) return; // heute ausgesetzt: bleibt sichtbar, zählt aber nicht
    (sums[p.sport] || sums.other).plan += p.dur || 0;
    for (const u of units) if (u.sport === p.sport && !u.short) pairs.push({ u, p, i, gap: gap(u, p) });
  });
  pairs.sort((a, b) => (a.gap === b.gap ? 0 : a.gap - b.gap) || a.i - b.i || b.u.dur - a.u.dur);
  const done = new Set();
  for (const { u, p } of pairs) if (!u.plan && !done.has(p)) { u.plan = p; done.add(p); }
  // Koppeltraining, das die Uhr als zwei Einheiten gespeichert hat: Rad und Laufen vom selben Tag erfüllen es zusammen.
  for (const p of list) {
    if (p.off || p.sport !== 'multi' || done.has(p) || !p.steps?.length) continue;
    const both = ['ride', 'run'].map(s => units.find(u => u.sport === s && !u.plan));
    if (both.every(Boolean)) { for (const u of both) u.plan = p; done.add(p); }
  }
  return list.filter(p => !done.has(p)).sort(byTime).map(p => ({ ...p, missed: date < today && !p.off }));
}

// Offene Einheiten der KI ab heute. fromAi steht an von Hand geänderten. Ältere geänderte erkennt der Server am genauen Ablauf, den nur die KI anlegt.
// Seit 1.18 gibt es eigene Einheiten mit Ablauf, sie tragen own.
export const madeByAi = p => { const o = p.orig || p; return !!(p.ai || p.fromAi || (!p.own && (o.steps?.length || o.exercises?.length))); };
export const openAi = (cal, today) => cal.flatMap(w => w.days).filter(d => d.date >= today).flatMap(d => d.planned.filter(madeByAi));

// ---------- Saisonplan ----------
// Ein Vorschlag, rückwärts vom Hauptwettkampf: Grundlage, Aufbau (8 Wochen), Tapering, Wettkampfwoche.
// Folgt ein weiterer Hauptwettkampf, geht es nach der Erholung (recover, in Wochen) direkt darauf zu.
// Seit 1.35 auch Laufen, Rennrad und Gravel. Stunden, Tapering und Erholung sind Annahmen. label geht an die KI.
const RIDES = { short: ['bis 70 km', 7, 1, 1], mid: ['70 bis 120 km', 9, 1, 1], long: ['120 bis 180 km', 11, 1, 1], ultra: ['über 180 km', 13, 2, 2] };
const rides = sport => Object.fromEntries(Object.entries(RIDES).map(([k, [label, peak, taper, recover]]) => [`${sport}_${k}`, { sport, label, peak, taper, recover }]));
export const RACE_TYPES = {
  sprint: { peak: 7, taper: 1, recover: 1 }, olympic: { peak: 9, taper: 1, recover: 1 }, middle: { peak: 12, taper: 2, recover: 2 }, long: { peak: 16, taper: 2, recover: 3 }, other: { peak: 8, taper: 1, recover: 1 },
  run_5: { sport: 'run', label: '5 km', peak: 5, taper: 1, recover: 1 }, run_10: { sport: 'run', label: '10 km', peak: 6, taper: 1, recover: 1 }, run_half: { sport: 'run', label: 'Halbmarathon', peak: 7, taper: 1, recover: 1 },
  run_marathon: { sport: 'run', label: 'Marathon', peak: 9, taper: 2, recover: 2 }, run_other: { sport: 'run', label: 'andere Distanz', peak: 7, taper: 1, recover: 1 }, ...rides('road'), ...rides('gravel'),
};
export const raceSport = type => RACE_TYPES[type]?.sport || 'tri';
const weeksBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / (7 * 864e5));
const halfHours = h => Math.round(h * 2) / 2;
// Stunden je Woche, mit denen der Plan beginnt: Schnitt der letzten vier ganzen Wochen.
export function startHours(cal, today) {
  const last = cal.filter(w => w.monday < mondayOf(today)).slice(-4);
  return last.length ? halfHours(last.reduce((s, w) => s + w.total, 0) / last.length / 3600) : 0;
}
// Wichtigkeit eines Wettkampfs: Auf A läuft der Plan zu, bei B wird nur die Wettkampfwoche leichter, C ändert nichts.
// Bis 1.15.0 gab es nur „main“ (Hauptwettkampf ja oder nein): ja ist A, nein ist C.
export const PRIOS = ['A', 'B', 'C'];
export const prioOf = r => (PRIOS.includes(r.prio) ? r.prio : r.main ? 'A' : 'C');
const EASY = 0.65; // Entlastungswoche
const B_WEEK = 0.7; // Annahme: Anteil der üblichen Stunden in der Woche eines B-Wettkampfs
// Macht die Woche leichter. Eine Entlastungswoche direkt daneben entfällt, sonst wären es zwei leichte Wochen hintereinander.
function lighterWeek(weeks, i, id) {
  const w = weeks[i];
  if (!w || !['base', 'build'].includes(w.phase)) return; // Tapering und Erholung sind schon leicht
  if (!w.easy) {
    w.hours *= B_WEEK; w.easy = true;
    for (const x of [weeks[i - 1], weeks[i + 1]]) if (x?.easy && !x.b && x.phase !== 'recover') { x.easy = false; x.hours /= EASY; }
  }
  w.b = id;
}
// prev: der Hauptwettkampf davor mit den dort erreichten Stunden.
function proposal(race, n, { max, normal, prev }) {
  const { taper } = RACE_TYPES[race.type] || RACE_TYPES.other, peak = Math.min(race.peak, max || Infinity);
  const recover = prev ? Math.max(0, Math.min((RACE_TYPES[prev.type] || RACE_TYPES.other).recover, n - 1 - taper)) : 0;
  const weeks = Array.from({ length: n }, (_, i) => {
    const left = n - 1 - i, k = left - taper;
    if (left === 0) return { phase: 'race', left };
    if (i < recover) return { phase: 'recover', left, easy: true, nr: i };
    if (k <= 0) return { phase: 'taper', left };
    return { phase: k <= 8 ? 'build' : 'base', left, easy: k % 4 === 0 && i > recover };
  });
  // Ohne nennenswertes Training zuletzt beginnt der Vorschlag bei 40 % der stärksten Woche. Nach einem Wettkampf bei 85 % des Erreichten.
  const before = prev ? prev.reached * 0.85 : race.base || normal || 0;
  const base = Math.min(peak, Math.max(before, peak * 0.4));
  const loads = weeks.filter(w => (w.phase === 'base' || w.phase === 'build') && !w.easy).length;
  const step = Math.min((peak - base) / Math.max(1, loads - 1), base * 0.1); // höchstens 10 % mehr je Woche
  let idx = 0, reached = prev && !loads ? Math.min(peak, prev.reached) : base;
  for (const w of weeks) {
    if (w.phase === 'race') w.hours = reached * 0.35;
    else if (w.phase === 'recover') w.hours = Math.min(peak, prev.reached * [0.4, 0.6, 0.7][w.nr]);
    else if (w.phase === 'taper') w.hours = reached * (taper === 1 ? 0.6 : w.left === 2 ? 0.7 : 0.55);
    else if (w.easy) w.hours = reached * EASY;
    else w.hours = reached = Math.min(peak, base + step * idx++);
  }
  return { weeks, reached };
}
export function season({ races = [], targets = {}, cal, today, time = null }) {
  const sorted = [...races].sort((a, b) => a.date.localeCompare(b.date)).map(r => ({ ...r, prio: prioOf(r), pace: paces(r.type, r.goal, r.km) }));
  const next = sorted.filter(r => r.date >= today);
  const main = next.find(r => r.prio === 'A') || next[0];
  if (!main) return { races: sorted, main: null, weeks: [] };
  const known = Object.fromEntries(cal.map(w => [w.monday, w]));
  const { max, normal } = time || {}, weeks = [];
  let prev = null;
  // Alle Hauptwettkämpfe der Reihe nach, auch vergangene: Sonst verschöben sich nach dem ersten die Wochen des zweiten.
  for (const race of main.prio === 'A' ? sorted.filter(r => r.prio === 'A') : [main]) {
    const raceMonday = mondayOf(race.date), after = prev && addDays(prev.monday, 7);
    if (after > raceMonday) continue; // zwei Wettkämpfe in einer Woche
    let start = race.start < raceMonday ? race.start : raceMonday;
    const linked = after && after >= start; // sonst liegt der letzte Wettkampf vor dem Beginn dieses Plans
    if (linked) start = after;
    const plan = proposal(race, weeksBetween(start, raceMonday) + 1, { max, normal, prev: linked ? prev : null });
    prev = { type: race.type, monday: raceMonday, reached: plan.reached };
    // B zählt ab der Woche, in der er eingetragen wurde, damit sich vergangene Wochenziele nicht verschieben.
    for (const b of sorted) if (b.prio === 'B' && b.id !== race.id && b.date >= start && !(mondayOf(b.date) < b.start)) lighterWeek(plan.weeks, weeksBetween(start, mondayOf(b.date)), b.id);
    if (race.date < today) continue;
    plan.weeks.forEach((w, i) => {
      const monday = addDays(start, 7 * i), c = known[monday];
      weeks.push({ monday, race: race.id, phase: w.phase, easy: !!w.easy, ...(w.b && { b: w.b }), target: Math.round((targets[monday] ?? Math.min(max || Infinity, halfHours(w.hours))) * 3600), own: monday in targets, done: c?.total ?? 0, planned: c?.planTotal ?? 0 });
    });
  }
  return { races: sorted, main: main.id, weeks: weeks.filter(w => w.monday >= cal[0].monday) }; // ältere Wochen kennt der Kalender nicht mehr
}

// ---------- Alles zusammen ----------
export const DEFAULT_SETTINGS = { strengthGoal: 2, rideGoal: 3, stepGoal: 7500, aiBudget: null }; // aiBudget: Grenze für KI-Kosten im Monat in US-Dollar, null = keine

export function buildSummary({ days = {}, acts: watchActs = {}, sessions = [], plans = [], races = [], targets = {}, checks = {}, weights = {}, settings = {}, hr = {}, profile = null, ratings = {}, pulse = {}, bikes = [], rides: chosenBikes = {}, style = '', draft = null, until = '', now, tz }) {
  const today = localDate(now, tz);
  // Belastung und Analyse zählen nach den Pulszonen im Profil, sobald die Originaldatei gelesen ist.
  const z = zones(profile?.perf, profile?.areas), acts = ownZones(watchActs, pulse, z);
  const goals = { ...DEFAULT_SETTINGS, ...settings };
  const check = checks[today] || null;
  const rec = recovery(days, today, { checks, tz });
  const base = baseline(days, today, checks);
  const day = days[today] || {};
  const ctx = { days, acts, sessions, hr, tz };

  const trimps = {};
  const trimpOf = d => (trimps[d] ??= dayTrimp(d, ctx));
  const firstDate = [...Object.keys(days), ...Object.keys(acts)].sort()[0];
  const { ratio, high } = loadRatio(trimpOf, today, firstDate);

  const groups = muscleGroups(muscleFatigue({ sessions, acts, hr, tz, now }), check);
  const lifted = Object.fromEntries(Object.entries(acts).map(([d, list]) => [d, list.filter(a => sportOf(a.type) === 'strength')]));
  const strained = muscleGroups(muscleFatigue({ sessions, acts: lifted, hr, tz, now }), check);

  const strength = [
    ...sessions.filter(s => !isShort(s)).map(s => ({ date: s.date, end: s.end })),
    ...Object.entries(acts).flatMap(([date, list]) => { const { of } = strengthPairs(list, sessions.filter(s => s.date === date), tz); return list.filter(a => sportOf(a.type) === 'strength' && !isShort(of.get(a.id))); }).map(a => ({ date: a.date, end: actSpan(a, tz).end })),
  ].filter(s => s.date <= today).sort((a, b) => b.end - a.end);
  const strengthDates = new Set(strength.map(s => s.date));

  const monday = mondayOf(today);
  const inWeek = d => d >= monday && d <= today;
  const rides = Object.entries(acts).filter(([d]) => inWeek(d)).flatMap(([, l]) => l).filter(a => sportOf(a.type) === 'ride' && a.dur >= 600);
  const steps = [];
  for (let i = 1; i <= 7; i++) { const v = days[addDays(today, -i)]?.steps; if (isNum(v)) steps.push(v); }
  const week = {
    strength: { done: [...strengthDates].filter(inWeek).length, goal: goals.strengthGoal },
    ride: { done: rides.length, goal: goals.rideGoal },
    steps: { avg: steps.length ? round(mean(steps)) : null, goal: goals.stepGoal },
  };

  const share = date => {
    const d = days[date], est = checks[date]?.sleepEst, b = date === today ? base : baseline(days, date, checks);
    if (hasSleep(d) && !isPartialNight(d, b)) return d.sleep.total / b.need;
    return est ? est.h * 3600 / b.need : null;
  };
  const recentPain = [];
  for (let i = 0; i < 5; i++) recentPain.push(Math.max(0, ...Object.values(checks[addDays(today, -i)]?.pain || {})));
  const daysSince = strength.length ? diffDays(today, strength[0].date) : (firstDate ? diffDays(today, firstDate) : 0);

  const signs = badSigns({ days, checks, today, share }), nextRace = races.filter(r => r.date >= today && prioOf(r) !== 'C').map(r => r.date).sort()[0];
  const recommendation = recommend({
    check, rec, groups, strained, sleepShare: share(today), prevShares: [share(addDays(today, -1)), share(addDays(today, -2))],
    strengthToday: strengthDates.has(today),
    hoursSinceStrength: strength.length ? (now - strength[0].end) / 3600000 : null,
    daysSinceStrength: daysSince, recentPain, week: week.strength, signLevel: levelOf(signs, check), raceIn: nextRace ? diffDays(nextRace, today) : null,
  });

  const history = [];
  for (let i = 89; i >= 0; i--) {
    const date = addDays(today, -i), d = days[date];
    const night = hasNight(d);
    const known = !!d || !!acts[date] || sessions.some(s => s.date === date);
    const kg = weights[date]?.kg ?? d?.gKg ?? null;
    history.push({
      date,
      recovery: night ? measured(days, date, checks).score : null,
      hrv: isNum(d?.hrv) ? round(d.hrv) : null,
      rhr: night && isNum(d.rhr) ? round(d.rhr) : null,
      sleep: hasSleep(d) ? Math.round(d.sleep.total / 36) / 100 : null,
      load: known ? round(loadScore(trimpOf(date))) : null,
      weight: kg === null ? null : round1(kg),
      check: checkScore(checks[date]),
    });
  }

  const cal = calendar({ acts, sessions, plans: withPlanTargets(plans, z), ratings, pulse, bikes, rides: chosenBikes, today, tz, until });
  addChecks(cal);
  const plan = season({ races, targets, cal, today, time: profile?.time }), weeks = balance(cal, today), gaps = zoneGap(hr, z);
  const night = date => {
    const d = days[date];
    return hasSleep(d) && !isPartialNight(d, baseline(days, date, checks)) ? { sleep: d.sleep.total, hrv: d.hrv ?? null, rhr: d.rhr ?? null } : null;
  };
  // Belastungssteuerung: Grenze für heute und Rahmen für die nächsten Tage.
  const estimate = estimator({ acts, hr, cal, today });
  const openIds = new Set(cal.flatMap(w => w.days).filter(d => d.date >= today).flatMap(d => d.planned).filter(p => !p.off).map(p => p.id)), open = plans.filter(p => openIds.has(p.id));
  const everyday = d => stepsTrimp(days[d]?.steps), sick = [1, 2].some(i => checks[addDays(today, -i)]?.sick);
  const steer = guide({ trimpOf, everyday, today, firstDate, level: levelOf(signs, check), race: races.some(r => r.date === today), open: open.filter(p => p.date === today), plans: open, races, acts, estimate, sick, color: rec.color });
  return {
    today,
    ...(draft ? { draftLoad: draftLoad({ ...draft, trimpOf, everyday, today, firstDate, acts, estimate, races }) } : {}),
    adapt: adaptPlan({
      load: { ...steer.calc, why: steer.out.why }, estimate, signs, check, recommendation, plans, week: cal.find(w => w.monday === monday),
      today, time: profile?.time, races, zones: z, painLabels: Object.fromEntries(Object.entries(PAIN).map(([k, p]) => [k, p.label])),
    }),
    recovery: { ...rec, now: recoveryNow(rec, dayTrimp(today, { ...ctx, days: {} })) },
    recommendation,
    muscles: groups,
    sleep: {
      ...(day.sleep || {}), need: SLEEP_GOAL, share: hasSleep(day) ? round(day.sleep.total / SLEEP_GOAL * 100) : null, avg7: sleepAverage(night, today),
      ring: sleepRing({ day, base, est: check?.sleepEst }), partial: rec.partial, missing: rec.missing, bedtime: bedtime(days, today, SLEEP_GOAL, tz),
    },
    load: { today: round(loadScore(trimpOf(today))), yesterday: round(loadScore(trimpOf(addDays(today, -1)))), ratio, high, steps: day.steps ?? null, guide: steer.out },
    bodyBattery: { high: day.bbHigh ?? null, low: day.bbLow ?? null, now: day.bbNow ?? null, curve: day.bbCurve || [] },
    vitals: {
      hrv: { value: isNum(day.hrv) ? round(day.hrv) : null, base: base.hrv ? round(Math.exp(base.hrv.mean)) : null },
      rhr: { value: hasNight(day) && isNum(day.rhr) ? round(day.rhr) : null, base: base.rhr ? round(base.rhr.mean) : null },
    },
    week,
    weight: weightTrend(days, weights, today),
    checkin: check,
    history,
    profile: profile || null,
    zones: z,
    form: formCurve(trimpOf, today, firstDate),
    calendar: cal, season: plan,
    review: review({ cal, weeks, season: plan, races, gaps, style, goals, today, days, strengthDates, nights: night }),
    analysis: {
      weeks, hints: analysisHints({ cal, weeks, season: plan, races, gaps, style, today }), zoneGap: gaps,
      progress: progress({ acts, rest: hr?.rest || base.rhr?.mean, today }), habits: habits({ checks, keys: YESTERDAY.filter(k => k !== 'woken'), night }), lateHard: lateHard({ days, acts, night, tz }),
    },
  };
}
