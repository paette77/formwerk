// Athletenprofil: Eingaben prüfen, Trainingszonen und Zieltempo berechnen. Reine Funktionen.
import { BadRequest, isObj, list, numIn, optional, text } from './input.js';

const HOUR = 3600;
const whole = (v, lo, hi, label) => { const n = optional(v, lo, hi, label); return n === null ? null : Math.round(n); };

// ---------- Zeiten im Wettkampf ----------
// Meter je Teilstrecke. „other“ hat keine feste Distanz, dort gibt es nur Zeiten.
const DISTANCES = { sprint: [750, 20000, 5000], olympic: [1500, 40000, 10000], middle: [1900, 90000, 21097.5], long: [3800, 180000, 42195] };
const LEGS = { total: ['Gesamtzeit', 17], swim: ['Schwimmen', 3], ride: ['Rad', 10], run: ['Laufen', 8], change: ['Wechsel', 1] };
const PARTS = ['swim', 'ride', 'run', 'change'];
export function cleanTimes(b) {
  const t = Object.fromEntries(Object.entries(LEGS).map(([k, [label, max]]) => [k, whole(isObj(b) ? b[k] : null, 1, max * HOUR, label)]));
  if (t.total && PARTS.reduce((s, k) => s + (t[k] || 0), 0) > t.total) throw new BadRequest('Die Teilzeiten sind zusammen länger als die Gesamtzeit.');
  return Object.values(t).some(v => v !== null) ? t : null;
}
// Tempo je Teilstrecke. Fehlt nur eine Sportart, ergibt sie sich aus der Gesamtzeit.
// Reine Lauf- und Radrennen (seit 1.35) haben nur die Gesamtzeit.
const RUNS = { run_5: 5000, run_10: 10000, run_half: 21097.5, run_marathon: 42195 };
export function paces(type, times, km = null) {
  if (!times) return null;
  const one = /^(run|road|gravel)_/.exec(type)?.[1];
  if (one) {
    const sec = times.total, m = km ? km * 1000 : RUNS[type], none = { derived: null, rest: null, missing: [], swim: null, ride: null, run: null, change: null };
    return !sec ? none : one === 'run' ? { ...none, run: { sec, perKm: m ? Math.round(sec / m * 1000) : null } } : { ...none, ride: { sec, kmh: m ? Math.round(m / sec * 36) / 10 : null } };
  }
  const known = { ...times }, missing = PARTS.filter(k => !known[k]);
  let rest = known.total ? known.total - PARTS.reduce((s, k) => s + (known[k] || 0), 0) : null, derived = null;
  if (rest > 0 && missing.length === 1 && missing[0] !== 'change') { derived = missing.pop(); known[derived] = rest; rest = 0; }
  const [swim, ride, run] = DISTANCES[type] || [];
  return {
    derived, rest, missing,
    swim: known.swim ? { sec: known.swim, per100: swim ? Math.round(known.swim / swim * 100) : null } : null,
    ride: known.ride ? { sec: known.ride, kmh: ride ? Math.round(ride / known.ride * 36) / 10 : null } : null,
    run: known.run ? { sec: known.run, perKm: run ? Math.round(known.run / run * 1000) : null } : null,
    change: known.change ? { sec: known.change } : null,
  };
}

// ---------- Eingaben ----------
export const STRENGTH = ['', 'neu', 'etwas', 'viel'];
const PERF = { ftp: [50, 600, 'FTP'], runPace: [150, 720, 'Laufschwelle'], css: [50, 300, 'CSS'], lthrRun: [90, 220, 'Schwellenpuls Laufen'], lthrRide: [90, 220, 'Schwellenpuls Rad'], hrMax: [120, 230, 'Maximalpuls'], hrRest: [30, 110, 'Ruhepuls'] };
const cleaners = {
  time(b) {
    const normal = optional(b.normal, 1, 40, 'Normale Woche'), max = optional(b.max, 1, 40, 'Obergrenze');
    if (normal && max && normal > max) throw new BadRequest('Die normale Woche liegt über deiner Obergrenze.');
    return {
      normal, max,
      days: Array.from({ length: 7 }, (_, i) => {
        const d = isObj(b.days?.[i]) ? b.days[i] : {}, rest = d.rest === true;
        return { min: rest ? null : whole(d.min, 0, 960, 'Zeit am Tag'), rest, swim: !rest && d.swim === true, double: !rest && d.double === true };
      }),
    };
  },
  experience: (b, today) => ({ since: whole(b.since, 1970, +today.slice(0, 4), 'Triathlon seit'), good: text(b.good, 300), improve: text(b.improve, 300), likes: text(b.likes, 300) }),
  results: (b, today) => list(b, 30).filter(isObj).map(r => {
    const name = text(r.name, 80);
    if (!name) throw new BadRequest('Bitte einen Namen angeben.');
    return { name, year: whole(r.year, 1970, +today.slice(0, 4), 'Jahr'), type: Object.hasOwn(DISTANCES, r.type) ? r.type : 'other', times: cleanTimes(r.times) };
  }).sort((a, b2) => (b2.year || 0) - (a.year || 0)),
  perf: (b, today) => ({ ...Object.fromEntries(Object.entries(PERF).map(([k, [lo, hi, label]]) => [k, whole(b[k], lo, hi, label)])), date: today }),
  areas: (b, today, old) => cleanAreas(b, old),
  // Seit 1.55 auf zwei Fenster verteilt: Was fehlt, bleibt, wie es war. gear sind die Ergänzungen zum Krafttraining.
  body: (given, today, old) => { const b = { ...old, ...given }; return { born: whole(b.born, 1920, +today.slice(0, 4) - 10, 'Geburtsjahr'), height: whole(b.height, 120, 230, 'Größe'), strength: STRENGTH.includes(b.strength) ? b.strength : '', gear: text(b.gear, 500),
    ai: given.ai === true ? old?.ai || today : given.ai === false ? '' : old?.ai || '' }; }, // Tag der Zustimmung: Angaben unter „Krafttraining“ an die KI
};
// Nur die mitgeschickten Abschnitte ändern sich.
export function mergeProfile(old, b, today) {
  const out = { ...old };
  let n = 0;
  for (const [key, clean] of Object.entries(cleaners)) {
    if (!(key in b)) continue;
    if (key === 'results' ? !Array.isArray(b[key]) : !isObj(b[key])) throw new BadRequest('Die Daten sind nicht lesbar.');
    out[key] = clean(b[key], today, old?.[key]); n++;
  }
  if (!n) throw new BadRequest('Es gibt nichts zu speichern.');
  return out;
}

// ---------- Eigene Trainingsbereiche (seit 1.27) ----------
// Je Messgröße: { name, basis, rows: [{ name, from, level }] }. from ist der Beginn, beim ersten Bereich null (nach unten offen).
// basis: thr = Prozent der Schwelle, max = Prozent des Maximalpulses, hrr = Prozent zwischen Ruhe- und Maximalpuls (seit 1.40), abs = feste Werte (Watt, Puls, Sekunden).
// Seit 1.40 mit festen Werten zusätzlich: to (Ende, freiwillig), Beginn des ersten Bereichs und extra: ein Zusatzbereich, der sich mit anderen überschneiden darf (z. B. Kraftausdauer).
// Gerechnet wird nur mit den Bereichen ohne extra, dort entscheidet allein der Beginn. method: zuletzt gewählte Methode, nur zur Anzeige.
// Prozent meint bei Pace das Tempo: mehr ist immer schneller, wie im Baukasten.
// level (1 bis 5) ist die Stufe, mit der die App rechnet (Belastung, 80:20, KI-Plan). Sie steigt nie ab.
const SCALE = {
  ftp: { label: 'Rad nach Leistung', unit: 'W', lo: 20, hi: 2500 }, lthrRide: { label: 'Rad nach Puls', unit: 'bpm', lo: 40, hi: 230, hr: true },
  runPace: { label: 'Laufen nach Pace', unit: 'min/km', lo: 100, hi: 1200, pace: true }, lthrRun: { label: 'Laufen nach Puls', unit: 'bpm', lo: 40, hi: 230, hr: true },
  css: { label: 'Schwimmen nach Pace', unit: 'min/100 m', lo: 30, hi: 600, pace: true },
};
export const MAX_AREAS = 10;
function cleanArea(b, key) {
  const c = SCALE[key], fail = m => { throw new BadRequest(`${c.label}: ${m}`); };
  if (!isObj(b)) fail('Die Daten sind nicht lesbar.');
  const basis = ['thr', 'abs', ...(c.hr ? ['max', 'hrr'] : [])].includes(b.basis) ? b.basis : fail('Bitte wähle, worauf sich die Grenzen beziehen.');
  if (!Array.isArray(b.rows) || b.rows.length < 2 || b.rows.length > MAX_AREAS) fail(`Bitte 2 bis ${MAX_AREAS} Bereiche anlegen.`);
  const [lo, hi] = basis === 'abs' ? [c.lo, c.hi] : [10, 400], abs = basis === 'abs', falls = abs && c.pace;
  if (b.rows[0]?.extra === true && !abs) fail('Zusatzbereiche gehen nur mit festen Werten.');
  const start = b.rows.findIndex(r => !(abs && r?.extra === true)), later = (x, y) => (falls ? x < y : x > y);
  const rows = b.rows.map((r, i) => {
    const name = text(r?.name, 30), extra = abs && r?.extra === true, level = extra ? 1 : numIn(r?.level, 1, 5), open = i === start, given = x => x !== null && x !== undefined, v = open && (!abs || !given(r?.from)) ? null : numIn(r?.from, lo, hi), to = abs && given(r?.to) ? numIn(r.to, lo, hi) : null;
    if (!name) fail(`Bereich ${i + 1} braucht einen Namen.`);
    if (!Number.isInteger(level)) fail(`Bereich ${i + 1} braucht eine Einstufung.`);
    if (v === null && (!open || (abs && given(r?.from)))) fail(`Der Beginn von Bereich ${i + 1} ist nicht möglich.`);
    if (abs && given(r?.to) && to === null) fail(`Das Ende von Bereich ${i + 1} ist nicht möglich.`);
    if (extra && to === null) fail(`Bereich ${i + 1} überschneidet sich mit anderen und braucht deshalb ein Ende.`);
    if (to !== null && v !== null && !later(Math.round(to), Math.round(v))) fail(`Bereich ${i + 1} muss ${c.pace ? 'schneller' : 'höher'} enden, als er beginnt.`);
    return { name, from: v === null ? null : abs ? Math.round(v) : Math.round(v * 10) / 10, ...(to === null ? {} : { to: Math.round(to) }), level, ...(extra ? { extra: true } : {}) };
  });
  const main = rows.filter(r => !r.extra), nr = r => rows.indexOf(r) + 1;
  if (main.length < 2) fail('Mindestens 2 Bereiche müssen aufeinander folgen.');
  main.forEach((r, i) => {
    const last = main[i - 1]; if (!last) return;
    if (last.from !== null && !later(r.from, last.from)) fail(`Bereich ${nr(r)} muss ${c.pace ? 'schneller' : 'höher'} beginnen als Bereich ${nr(last)}.`);
    if (r.level < last.level) fail(`Bereich ${nr(r)} darf nicht leichter eingestuft sein als Bereich ${nr(last)}.`);
  });
  // Die Stufe eines Zusatzbereichs folgt aus seiner Mitte.
  for (const r of rows) if (r.extra) { const mid = (r.from + r.to) / 2; r.level = (main.findLast((m, i) => !i || !later(m.from, mid)) || main[0]).level; }
  if (main[0].level > 2 || main.at(-1).level < 3) fail('Der erste Bereich muss locker sein (Stufe 1 oder 2), der letzte intensiv (Stufe 3 bis 5).');
  return { name: text(b.name, 40), basis, rows, ...(/^[a-z0-9]{1,12}$/.test(b.method) ? { method: b.method } : {}) };
}
// Nur die mitgeschickten Messgrößen ändern sich. null heißt: zurück zum Standard.
function cleanAreas(b, old) {
  const out = { ...old };
  for (const key of Object.keys(SCALE)) if (key in b) { if (b[key] === null) delete out[key]; else out[key] = cleanArea(b[key], key); }
  return out;
}
// Eigene Bereiche in Watt, Puls oder Sekunden. null, wenn die Schwelle dafür fehlt.
function ownRows(area, key, perf) {
  const c = SCALE[key], rest = area.basis === 'hrr' ? perf?.hrRest : 0, base = area.basis === 'abs' ? 1 : area.basis === 'thr' ? perf?.[key] : perf?.hrMax;
  if (!base || (area.basis === 'hrr' && !(rest < base))) return null;
  const at = v => (v === null || area.basis === 'abs' ? v : Math.round(c.pace ? base * 100 / v : rest + (base - rest) * v / 100)), main = area.rows.filter(r => !r.extra);
  return area.rows.map(r => {
    const next = r.extra ? null : main[main.indexOf(r) + 1];
    return { name: r.name, level: r.level, from: at(r.from), to: r.to ?? (next ? at(next.from) + (c.pace ? 1 : -1) : null), ...(r.extra ? { extra: true } : {}) };
  });
}
// Zum Zählen: ohne Zusatzbereiche und an beiden Enden offen, damit jeder Wert in genau einem Bereich liegt.
export const countRows = rows => { const main = rows.filter(r => !r.extra); return main.map((r, i) => ({ ...r, from: i ? r.from : null, to: i + 1 < main.length ? r.to : null })); };
// Dieselben Bereiche als fünf Stufen, damit alles andere weiter mit fünf Zonen rechnet.
// Kommt eine Stufe nicht vor, beginnt sie da, wo die nächste beginnt, und bekommt so nie Zeit. Fehlen die oberen, ist ihr Beginn unerreichbar.
function toLevels(all, pace) {
  const rows = countRows(all), never = pace ? 0 : 9999, start = [1, 2, 3, 4, 5].map(l => { const r = rows.find(x => x.level >= l); return r ? r.from : never; });
  return NAMES.map((name, i) => ({ name, from: start[i], to: rows.findLast(r => r.level === i + 1)?.to ?? null }));
}
// Was eine Stufe in den eigenen Bereichen heißt: alle Bereiche mit dieser Stufe. Gibt es keinen, der nächste darunter, sonst der nächste darüber.
export function levelRange(g, level) {
  if (!g.own) return { from: g.rows[level - 1].from, to: g.rows[level - 1].to };
  const rows = g.own.rows, main = rows.filter(r => !r.extra), l = main.findLast(r => r.level <= level)?.level ?? main[0].level, a = rows.indexOf(main.find(r => r.level === l)), b = rows.indexOf(main.findLast(r => r.level === l));
  return { from: rows[a].from, to: rows[b].to, label: a === b ? areaLabel(g, a) : `${areaLabel(g, a)} bis ${areaLabel(g, b)}` };
}
export const areaLabel = (g, i) => g.own.rows[i].name;
// In welchem eigenen Bereich ein Wert liegt.
export const areaOf = (g, v) => { const main = g.own.rows.filter(r => !r.extra); return g.own.rows.indexOf(main.findLast(r => r.from === null || (SCALE[g.key].pace ? v <= r.from : v >= r.from)) || main[0]); };

// ---------- Trainingszonen ----------
// Übliche Richtwerte in Prozent der Schwelle: Leistung nach Coggan, Puls und Laufpace nach Friel. Schwimmen: Abstand zur CSS in Sekunden (Annahme).
// Jede Zone hat from/to in der Einheit des Werts; null heißt nach dieser Seite offen.
const ORDER = Object.keys(SCALE);
const NAMES = ['Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Sehr hart'];
const rising = (limits, value) => { // Grenzen = Beginn von Zone 2 bis 5
  const start = limits.map(p => Math.round(value * p / 100));
  return NAMES.map((name, i) => ({ name, from: i ? start[i - 1] : null, to: i < start.length ? start[i] - 1 : null }));
};
const falling = start => NAMES.map((name, i) => ({ name, from: i ? start[i - 1] : null, to: i < start.length ? start[i] + 1 : null })); // Pace: kleiner ist schneller
// areas: eigene Bereiche aus dem Profil. Dann steht an der Gruppe zusätzlich own mit den Bereichen des Nutzers, rows sind die fünf Stufen daraus.
export function zones(perf, areas) {
  if (!perf && !areas) return [];
  perf = perf || {};
  const out = [], add = (key, label, unit, rows) => out.push({ key, label, unit, rows });
  if (perf.ftp) add('ftp', 'Rad nach Leistung', 'W', rising([56, 76, 91, 106], perf.ftp));
  if (perf.lthrRide) add('lthrRide', 'Rad nach Puls', 'bpm', rising([81, 90, 94, 100], perf.lthrRide));
  if (perf.runPace) add('runPace', 'Laufen nach Pace', 'min/km', falling([129, 114, 106, 99].map(p => Math.round(perf.runPace * p / 100))));
  if (perf.lthrRun) add('lthrRun', 'Laufen nach Puls', 'bpm', rising([85, 90, 95, 100], perf.lthrRun));
  if (perf.css) add('css', 'Schwimmen nach Pace', 'min/100 m', falling([12, 6, 2, -3].map(s => perf.css + s)));
  for (const [key, c] of Object.entries(SCALE)) {
    const rows = areas?.[key] && ownRows(areas[key], key, perf); if (!rows) continue;
    const g = { key, label: c.label, unit: c.unit, rows: toLevels(rows, c.pace), own: { name: areas[key].name, rows } }, i = out.findIndex(x => x.key === key);
    if (i < 0) out.push(g); else out[i] = g;
  }
  out.sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  if (perf.hrMax && !out.some(g => SCALE[g.key].hr)) add('hrMax', 'Puls nach Maximalpuls', 'bpm', rising([60, 70, 80, 90], perf.hrMax));
  Object.defineProperty(out, 'base', { value: perf }); // Schwellen für eigene Prozentwerte, geht nicht mit in die Antwort an die App
  return out;
}
