// Aus TrainingPeaks übernommene Daten. Sie liegen getrennt von Garmin: „m:“ Körperwerte je Tag, „n:“ Einheiten je Tag.
// Garmin und eigene Eingaben gewinnen immer. Nur Fortschritt, Formverlauf über Quartale und Jahre und frühere Kalenderwochen lesen sie, Erholung, Belastung und KI nie.
import { BadRequest, isObj, list, numIn, text } from './input.js';
import { addDays, sportOf } from './model.js';

export const IMPORT_DAYS = 400; // Tage je Anfrage
const TYPES = ['lap_swimming', 'cycling', 'mountain_biking', 'running', 'multi_sport', 'strength_training', 'walking', 'other'];
const GAP = 14; // so viele Tage vor dem nächsten Abschnitt darf ein Import enden, ohne als Lücke zu gelten (Annahme)
const round = (v, k = 1) => (v === null ? null : Math.round(v * k) / k);
const filled = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== 0 && v !== ''));

function cleanAct(a, date, i) {
  if (!isObj(a) || !TYPES.includes(a.type)) return null;
  const dur = round(numIn(a.dur, 0, 172800)) || 0, dist = round(numIn(a.dist, 0, 1000000)) || 0;
  if (!dur && !dist) return null;
  const zones = Array.isArray(a.zones) && a.zones.length === 5 ? a.zones.map(z => round(numIn(z, 0, 172800)) || 0) : [0, 0, 0, 0, 0];
  const watts = /cycling|biking/.test(a.type) ? round(numIn(a.watts, 20, 1000)) : null;
  return { id: `tp${date.replaceAll('-', '')}${String(i).padStart(2, '0')}`, date, time: '', type: a.type, name: text(a.name, 80), dur, dist, avgHr: round(numIn(a.avgHr, 30, 230)), ...(watts ? { watts } : {}), zones };
}
const cleanDay = d => filled({ hrv: round(numIn(d.hrv, 5, 250)), rhr: round(numIn(d.rhr, 25, 130)), sleep: round(numIn(d.sleep, 3600, 57600)), kg: round(numIn(d.kg, 25, 300), 10) });

export function cleanImport(b, goodDate) {
  const check = l => { if (!Array.isArray(l) || l.length > IMPORT_DAYS) throw new BadRequest('Diese Daten sind nicht lesbar.'); for (const x of l) if (!isObj(x) || !goodDate(x.date)) throw new BadRequest('Ein Datum ist ungültig oder liegt in der Zukunft.'); return l; };
  const days = {}, acts = {};
  for (const d of check(b.days || [])) { const v = cleanDay(d); if (Object.keys(v).length) days[d.date] = { date: d.date, ...v }; }
  for (const d of check(b.acts || [])) { const l = list(d.list, 20).map((a, i) => cleanAct(a, d.date, i)).filter(Boolean); if (l.length) acts[d.date] = l; }
  return { days, acts };
}

// Legt Garmin über den Import. Eine Einheit aus dem Import zählt nur, wenn es an dem Tag in dieser Sportart keine von Garmin oder aus der App gibt.
export function overlay({ days, acts, sessions, weights, impDays, impActs }) {
  const d = { ...days }, a = { ...acts }, kg = {};
  for (const [date, i] of Object.entries(impDays)) {
    const g = days[date] || {};
    if (i.kg) kg[date] = i.kg;
    if (!i.hrv && !i.rhr && !i.sleep) continue;
    d[date] = { ...g, date, hrv: g.hrv ?? i.hrv ?? null, rhr: g.rhr ?? i.rhr ?? null, ...(g.sleep || i.sleep ? { sleep: g.sleep || { total: i.sleep } } : {}), imp: true };
  }
  for (const [date, g] of Object.entries(days)) if (g.gKg) kg[date] = g.gKg;
  for (const [date, w] of Object.entries(weights)) if (w.kg) kg[date] = w.kg;
  const lifted = new Set(sessions.map(s => s.date));
  for (const [date, l] of Object.entries(impActs)) {
    const mine = acts[date] || [], known = new Set(mine.map(x => sportOf(x.type)));
    if (lifted.has(date)) known.add('strength');
    if (known.has('multi')) for (const s of ['swim', 'ride', 'run']) known.add(s);
    const extra = l.filter(x => !known.has(sportOf(x.type)) && !(sportOf(x.type) === 'multi' && ['swim', 'ride', 'run'].some(s => known.has(s))));
    if (extra.length) a[date] = [...mine, ...extra];
  }
  return { days: d, acts: a, kg };
}

// Ist ein Zeitraum ganz erfasst? garmin: erster Tag von Garmin, imp: { from, to } oder null.
export const covers = (garmin, imp) => (from, to) => !!((garmin && garmin <= from) || (imp && imp.from <= from && (imp.to >= addDays(to, -GAP) || (garmin && imp.to >= addDays(garmin, -GAP)))));
