// BikeFit Lab: Vorschläge aus einer Messung. Reine Rechenregeln (Tests: worker/test/bikefit.test.js).
// Vorschläge gibt es nur, wo eine Studie dahinter steht. Immer höchstens eine Änderung auf einmal.
import { MARGIN, RANGES } from './refs.js';

// Annahmen dieser App.
export const STEP = 5;           // höchstens so viele Millimeter Sattelhöhe auf einmal
export const SURE = { knee: 6, hip: 5, trunk: 4, shoulder: 5, elbow: 9, ankle: 15, foot: 15 }; // ab diesem Unterschied zweier Messungen zählt er nicht mehr als Messfehler
export const COMFY = 45;         // Oberkörper in Grad: Im Versuch waren 45 und 55° bequemer als 35° (Priego Quesada 2017)

// Um wie viel sich der Abstand Hüfte–Knöchel ändert, wenn sich die Kniebeugung ändert. Längen in mm, Fuß bleibt gleich (Annahme).
export const reachOf = (thigh, shank, bend) => Math.sqrt(thigh ** 2 + shank ** 2 + 2 * thigh * shank * Math.cos(bend * Math.PI / 180));
export const saddleShift = (thigh, shank, now, want) => reachOf(thigh, shank, want) - reachOf(thigh, shank, now);

// Abweichung der Kniebeugung vom Bereich: negativ = zu gestreckt, positiv = zu gebeugt, 0 = passt.
export function kneeOff(bottom, effort) { const r = RANGES[effort], bend = Math.round(180 - bottom); return bend < r.from ? bend - r.from : bend > r.to ? bend - r.to : 0; }

// m: { stats, effort, goal, type, grip, level, checked, sizes }, legs: { thigh, shank } in mm oder null, before: frühere Messungen, neueste zuerst.
export function advise(m, { legs = null, before = [], loose = null } = {}) {
  const s = m.stats || {}, out = [], add = (kind, title, text, source, extra = {}) => out.push({ kind, title, text, source, ...extra });
  if (!m.checked || m.level === 'bad' || !s.knee || s.knee.bottom === null) { add('first', 'Erst die Messung sichern', m.checked ? 'Die Messung reicht für einen Vorschlag nicht aus. Beachte die Hinweise unter „Messqualität“ und nimm das Video neu auf.' : 'Prüfe zuerst die Gelenkpunkte, vorher gibt es keine Vorschläge.', null); return out; }
  const off = kneeOff(s.knee.bottom, m.effort), up = off > 0;
  if (off) {
    // Bestätigt: Eine frühere Messung am selben Rad mit gleicher Sattelhöhe zeigt in dieselbe Richtung.
    const same = before.find(f => f.bike === m.bike && f.type === m.type && f.grip === m.grip && f.stats.knee?.bottom !== null && (f.sizes?.saddle ?? null) === (m.sizes?.saddle ?? null)), again = same && Math.sign(kneeOff(same.stats.knee.bottom, same.effort)) === Math.sign(off);
    const r = RANGES[m.effort], mm = legs ? Math.abs(saddleShift(legs.thigh, legs.shank, 180 - s.knee.bottom, up ? r.to : r.from)) : null, way = up ? 'höher' : 'tiefer', near = Math.abs(off) <= MARGIN;
    const size = `${mm === null ? '' : `Bis zum Rand des Bereichs sind es gerechnet etwa ${Math.max(1, Math.round(mm))} mm. `}Ändere höchstens ${STEP} mm auf einmal, fahre ein paar Tage damit und miss dann neu.${up ? ' Beachte die Markierung für den höchsten Auszug der Sattelstütze.' : ''}`;
    if (near && !again) add('repeat', 'Messung wiederholen', `Dein Knie ist ${Math.abs(off)}° stärker ${up ? 'gebeugt' : 'gestreckt'} als der Orientierungsbereich. Das kann noch am Messfehler liegen. Speichere diese Messung und nimm ein zweites Video auf. Zeigt es dasselbe, schlägt die App den nächsten Schritt vor.`, 'swart');
    else add('saddle', `Sattel etwas ${way} stellen`, `Dein Knie ist ${Math.abs(off)}° stärker ${up ? 'gebeugt' : 'gestreckt'} als der Orientierungsbereich${again ? ', auch in deiner Messung davor' : ''}. ${again ? '' : 'Prüfe vorher noch einmal die Gelenkpunkte. '}${size}`, 'swart', { mm: mm === null ? null : Math.round(mm), dir: up ? 1 : -1 });
  }
  const t = s.trunk?.mean;
  if (m.goal === 'comfort' && m.grip === 'aero' && t !== undefined && t !== null) add('bar', 'Armauflagen etwas höher probieren', `Dein Oberkörper liegt bei ${Math.round(t)}°. Aufrechter ist oft bequemer, geprüft wurde das aber nicht in der Aeroposition. Du sitzt dann weniger windschnittig.`, 'comfort', { hint: true });
  else if (m.goal === 'comfort' && m.grip !== 'drops' && t !== undefined && t !== null && t < COMFY - SURE.trunk) add('bar', 'Lenker etwas höher', `Dein Oberkörper liegt bei ${Math.round(t)}°. In einem Versuch mit 20 Radfahrern war eine aufrechtere Haltung bequemer: 45 und 55° besser als 35°. Probiere einen Abstandsring mehr unter dem Vorbau, wenn der Gabelschaft lang genug ist. Du sitzt dann weniger windschnittig.`, 'comfort');
  if (m.goal === 'race' && t !== undefined && t !== null) add('aero', m.type === 'tri' ? 'Aeroposition testen, nicht raten' : 'Tiefer nur mit Test', `Dein Oberkörper liegt bei ${Math.round(t)}°. Flacher spart Luftwiderstand, kostet aber je nach Tempo Leistung, und einen besten Winkel für alle gibt es nicht. Ändere wenig und vergleiche Watt, Puls und Tempo auf derselben Strecke.${loose ? '' : ' Miss vorher deine Beweglichkeit: Wer hinten am Oberschenkel beweglicher war, fuhr in einer Studie mit tieferem Lenker.'}`, 'fintelman', { hint: true });
  if (!out.some(x => !x.hint)) out.unshift({ kind: 'keep', title: 'Nichts verstellen', text: 'Das Knie liegt im Orientierungsbereich. Für andere Einstellungen gibt es keinen belegten Grund, etwas zu ändern, solange du dich wohlfühlst.', source: 'swart' });
  return out;
}

// Vergleich zweier Messungen: ältere a, neuere b. clear: größer als der Messfehler.
export function compare(a, b, sides = false) {
  const rows = [];
  for (const [k, part, label] of [['knee', 'bottom', 'Kniebeugung unten'], ['knee', 'min', 'Knie am stärksten gebeugt'], ['hip', 'min', 'Hüftöffnung'], ['trunk', 'mean', 'Oberkörper'], ['shoulder', 'mean', 'Schulter'], ['elbow', 'mean', 'Ellenbogen']]) {
    const x = a.stats[k]?.[part], y = b.stats[k]?.[part]; if (x === null || y === null || x === undefined || y === undefined) continue;
    const turn = k === 'knee' ? v => 180 - v : v => v, from = Math.round(turn(x)), to = Math.round(turn(y)); rows.push({ label, from, to, diff: to - from, clear: Math.abs(to - from) >= SURE[k] });
  }
  return { rows, fair: a.grip === b.grip && a.type === b.type && (sides || a.side === b.side) && a.effort === b.effort };
}

// Maße aus dem Bild. p: Punkte { front, rear, bb, saddle, nose, bar } in Bildpunkten, base: Radstand in mm.
// Die Linie zwischen den Achsen ist die Waagerechte, damit stört eine leicht schiefe Kamera nicht.
export function measure(p, base) {
  const v = [p.front[0] - p.rear[0], p.front[1] - p.rear[1]], px = Math.hypot(...v); if (!(px > 50) || !(base > 0)) return null;
  const k = base / px, ex = [v[0] / px, v[1] / px], ey = ex[0] > 0 ? [ex[1], -ex[0]] : [-ex[1], ex[0]]; // ex nach vorn, ey nach oben
  const to = (a, b) => { const d = [b[0] - a[0], b[1] - a[1]]; return [(d[0] * ex[0] + d[1] * ex[1]) * k, (d[0] * ey[0] + d[1] * ey[1]) * k]; }, r = Math.round;
  return { mmPerPixel: k, sizes: { saddle: r(Math.hypot(...to(p.bb, p.saddle))), setback: r(-to(p.bb, p.nose)[0]), drop: r(-to(p.saddle, p.bar)[1]), reach: r(to(p.nose, p.bar)[0]), base: r(base) } };
}
// Oberschenkel und Unterschenkel aus der Messung in mm, Median über alle Bilder.
export function legsOf(points, k) {
  const len = (a, b) => { const l = points.filter(p => p[a] && p[b]).map(p => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1])).sort((x, y) => x - y); return l.length ? l[l.length >> 1] * k : null; }, thigh = len('hip', 'knee'), shank = len('knee', 'ankle');
  return thigh && shank ? { thigh, shank } : null;
}
