// BikeFit Lab (seit 1.42): gespeicherte Messungen, Radmaße und Beweglichkeit anzeigen und an den eigenen Server schicken.
// Gespeichert wird nur nach Zustimmung und nur Zahlen, nie Video, Bild oder Gelenkpunkte.
import { compare } from './advice.js';
import { SOURCES, rate } from './refs.js';
import * as V from './views.js';

let F;
export const db = { data: null, error: '', tried: false };
export const GOALS = { comfort: 'Komfort', mid: 'Ausgewogen', race: 'Wettkampf' };
// Vorzeichen als Auswahl, weil die Zahlentastatur am iPhone kein Minus hat.
export const SIZES = {
  saddle: ['Sattelhöhe', 'Mitte Tretlager bis Oberkante Sattel, entlang des Sitzrohrs'], setback: ['Sattelversatz', 'waagerecht von der Sattelspitze zur Mitte des Tretlagers', ['Spitze hinter dem Tretlager', 'Spitze vor dem Tretlager']],
  drop: ['Höhenunterschied zum Lenker', 'senkrecht von der Oberkante des Sattels', ['Lenker tiefer als der Sattel', 'Lenker höher als der Sattel']], reach: ['Abstand zum Lenker', 'waagerecht von der Sattelspitze'], crank: ['Kurbellänge', 'steht meist innen auf der Kurbel'], base: ['Radstand', 'Vorderachse bis Hinterachse, steht in der Geometrietabelle des Herstellers'],
};
export const TESTS = { kea: { label: 'Beinstreckung im Liegen', unit: '°', more: true }, floor: { label: 'Finger zum Boden', unit: ' cm', more: false } };
export const init = f => { F = f; V.init(f); };
export const forget = () => { Object.assign(db, { data: null, error: '', tried: false }); };
export async function load() { db.tried = true; try { db.data = await F.api('GET', '/v1/bikefit'); db.error = ''; } catch (e) { db.error = e.message; db.tried = false; } }
export async function send(body) { db.data = await F.api('POST', '/v1/bikefit', body); db.error = ''; }
export const day = d => d.split('-').reverse().join('.');
export const link = s => `<a href="https://doi.org/${s.doi}" target="_blank" rel="noopener noreferrer">${s.name}</a>`;
export const mine = bike => (db.data?.fits || []).filter(f => f.bike === bike);
export const sizesOf = bike => db.data?.bikes?.[bike] || {};
export const agreed = () => !!db.data?.consent;
export const consent = () => (agreed() ? '' : '<label class="check"><input type="checkbox" id="bf_yes"><span class="small">Ich stimme zu, dass die App meine Messwerte, Radmaße und Angaben zur Beweglichkeit auf meinem Server in der EU speichert, damit ich sie vergleichen kann. Videos, Fotos und Gelenkpunkte nie. Das kann ich unter „Frühere Messungen“ jederzeit beenden, dann wird alles davon gelöscht.</span></label>');

const kneeBend = f => (f.stats.knee?.bottom ?? null) === null ? '–' : `${Math.round(180 - f.stats.knee.bottom)}°`;
export const viewOf = f => f.view || 'side';
const name = (f, types, grips) => [f.name || 'Anderes Rad', types[f.type], grips[f.type][f.grip], viewOf(f) !== 'side' ? V.VIEWS[f.view].toLowerCase() : f.side === 'left' ? 'links' : 'rechts'].join(' · ');
export function sizeList(s) {
  const rows = Object.entries(SIZES).filter(([k]) => Number.isFinite(s[k])).map(([k, [label, , signs]]) => `<li><span>${label}${signs && s[k] ? `<small>${signs[s[k] < 0 ? 1 : 0]}</small>` : ''}</span><b>${F.num(Math.abs(s[k]))} mm</b></li>`);
  return rows.length ? `<ul class="bf-rows">${rows.join('')}</ul>` : '';
}
// Sattelhöhe im Verhältnis zur Beinlänge, nur zur Einordnung.
export function legNote(s) {
  const leg = db.data?.body?.leg; if (!leg || !s.saddle || !s.crank) return '';
  return `<p class="soft small">Sattelhöhe und Kurbel zusammen sind ${F.num((s.saddle + s.crank) / leg / 10 * 100, 1)} % deiner Beinlänge. 50 gut trainierte Männer hatten von selbst im Schnitt 97 % gewählt, meist 95 bis 99 % (${link(SOURCES.flex)}). Das ist kein Zielwert.</p>`;
}
export function sizeForm(s) {
  return Object.entries(SIZES).map(([k, [label, text, signs]]) => { const v = Number.isFinite(s[k]) ? s[k] : null;
    return `<div class="stack" style="gap:8px"><label class="field">${label} in mm<span class="soft small">${text}</span><input id="bf_s_${k}" inputmode="numeric" autocomplete="off" value="${v === null ? '' : Math.abs(v)}"></label>${signs ? `<div class="field"><select id="bf_d_${k}" aria-label="${label}, Richtung">${signs.map((l, i) => `<option value="${i}" ${(v < 0 ? 1 : 0) === i ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}</div>`; }).join('');
}
export function readSizes(root) {
  const out = {}; for (const [k, [label]] of Object.entries(SIZES)) { const t = root.querySelector(`#bf_s_${k}`).value.trim().replace(',', '.'); if (!t) continue; const v = Number(t); if (!Number.isFinite(v)) throw new Error(`${label}: Bitte eine Zahl eintragen.`); out[k] = Math.round(root.querySelector(`#bf_d_${k}`)?.value === '1' ? -Math.abs(v) : v); }
  return out;
}

// ---------- Vergleich ----------
const sign = d => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '±0');
// sides: linke gegen rechte Seite statt vorher gegen nachher.
export function compareView(a, b, sides = false) {
  if (viewOf(a) !== viewOf(b)) return '<p class="banner">Diese Messungen zeigen dich aus verschiedenen Richtungen und lassen sich nicht vergleichen.</p>';
  if (viewOf(a) !== 'side') return V.compareView(a, b);
  const c = compare(a, b, sides), curve = f => f.stats.knee?.curve, both = curve(a) && curve(b), size = Object.entries(SIZES).filter(([k]) => Number.isFinite(a.sizes?.[k]) && Number.isFinite(b.sizes?.[k]) && a.sizes[k] !== b.sizes[k]);
  return `${c.fair ? '' : '<p class="banner">Radtyp, Griffposition, Seite oder Anstrengung waren verschieden. Der Vergleich sagt deshalb wenig aus.</p>'}
    <table class="bf-table"><thead><tr><th>Winkel</th><th>${sides ? 'Links' : 'Vorher'}</th><th>${sides ? 'Rechts' : 'Nachher'}</th><th aria-label="${sides ? 'Unterschied' : 'Änderung'}">+/−</th></tr></thead><tbody>${c.rows.map(r => `<tr><td>${r.label}</td><td>${r.from}°</td><td>${r.to}°</td><td>${r.clear ? `<b>${sign(r.diff)}°</b>` : `<span class="soft">${sign(r.diff)}°</span>`}</td></tr>`).join('')}</tbody></table>
    <p class="soft small">${sides ? 'Graue Unterschiede sind' : 'Graue Änderungen sind'} so klein, dass sie vom Messen kommen können (Annahme der App).${sides ? '' : ' Ob eine Änderung besser ist, sagt nur dein Gefühl beim Fahren.'}</p>
    ${sides ? '' : size.length ? `<h3>Am Rad geändert</h3><ul class="bf-rows">${size.map(([k, [label]]) => `<li><span>${label}</span><b>${sign(b.sizes[k] - a.sizes[k])} mm</b></li>`).join('')}</ul>` : '<p class="soft small">Trägst du bei jeder Messung die Radmaße ein, steht hier auch, was du verstellt hast.</p>'}
    ${both ? `<h3>Kniewinkel über eine Umdrehung</h3>${twoCurves(curve(a), curve(b), sides ? ['links', 'rechts'] : ['vorher', 'nachher'])}` : ''}`;
}
function twoCurves(a, b, [one, two]) {
  const W = 340, H = 170, all = [...a, ...b], lo = Math.floor(Math.min(...all) / 20) * 20, hi = Math.ceil(Math.max(...all) / 20) * 20, x = i => 36 + i / 36 * 296, y = v => 8 + (hi - v) / (hi - lo) * 140, path = c => `M${c.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`; let g = '';
  for (let v = lo; v <= hi; v += 20) g += `<path class="grid" d="M36 ${y(v)}H332"/><text x="30" y="${y(v) + 4}" text-anchor="end">${v}°</text>`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kniewinkel über eine Umdrehung, ${one} gestrichelt, ${two} durchgezogen">${g}<path class="old" d="${path(a)}"/><path class="line" d="${path(b)}"/>${[[0, 'oben', 'start'], [9, 'vorn', 'middle'], [18, 'unten', 'middle'], [27, 'hinten', 'middle'], [36, 'oben', 'end']].map(([i, l, t]) => `<text x="${x(i)}" y="${H - 5}" text-anchor="${t}">${l}</text>`).join('')}</svg></div><p class="soft small">Gestrichelt ${one}, durchgezogen ${two}.</p>`;
}

// ---------- Seiten ----------
const problem = () => (db.error ? `<p class="banner bad">${F.esc(db.error)}</p><button class="btn" data-bf="reload">Noch einmal laden</button>` : '<p class="soft">Lädt …</p>');
export function logPage(pick, types, grips) {
  const back = '<button class="btn" data-bf="back">Zurück</button>';
  if (!db.data) return F.card(`<div class="stack"><h2>Frühere Messungen</h2>${problem()}${back}</div>`);
  const fits = db.data.fits, a = fits.find(f => f.id === pick.a), b = fits.find(f => f.id === pick.b), choose = (k, label) => `<label class="field">${label}<select data-pick="${k}">${fits.map(f => `<option value="${f.id}" ${f.id === pick[k] ? 'selected' : ''}>${day(f.date)} · ${F.esc(f.name || 'Anderes Rad')} · ${viewOf(f) !== 'side' ? V.VIEWS[f.view] : `Knie ${kneeBend(f)}`}${f.note ? ` · ${F.esc(f.note.slice(0, 30))}` : ''}</option>`).join('')}</select></label>`;
  return (fits.length > 1 ? F.card(`<div class="stack"><h2>Vorher und nachher</h2>${choose('a', 'Vorher')}${choose('b', 'Nachher')}${a && b && a !== b ? compareView(a, b) : '<p class="soft small">Wähle zwei verschiedene Messungen.</p>'}</div>`) : '')
    + F.card(`<div class="stack"><h2>Frühere Messungen</h2>${fits.length ? `<ul class="bf-log">${fits.map(f => { const r = rate(f.stats.knee?.bottom, { checked: true, effort: f.effort, ok: true }); return `<li><div><b>${day(f.date)}</b><p class="small names">${F.esc(name(f, types, grips))}</p><p class="small">${viewOf(f) !== 'side' ? V.summary(f) : `<i class="bf-dot ${r.color}"></i>Knie unten ${kneeBend(f)} Beugung · ${r.word}`}</p>${f.note ? `<p class="soft small names">${F.esc(f.note)}</p>` : ''}</div><button class="btn" data-bf="delfit" data-id="${f.id}" aria-label="Messung vom ${day(f.date)} löschen">Löschen</button></li>`; }).join('')}</ul>` : '<p class="soft">Noch nichts gespeichert. Nach einer Messung mit geprüften Gelenkpunkten kannst du die Werte speichern.</p>'}<p class="error" role="alert"></p>${back}</div>`)
    + (agreed() ? F.card('<div class="stack"><h2>Speichern beenden</h2><p class="soft small">Nimmt deine Zustimmung zurück und löscht alle Messungen, Radmaße und Angaben zur Beweglichkeit aus dem BikeFit Lab. Deine Räder bleiben.</p><button class="btn" data-bf="stopstore">Alles aus dem BikeFit Lab löschen</button></div>') : '');
}
export function bodyPage(error) {
  const back = '<button class="btn" data-bf="back">Zurück</button>'; if (!db.data) return F.card(`<div class="stack"><h2>Beweglichkeit</h2>${problem()}${back}</div>`);
  const { leg, tests } = db.data.body, list = k => Object.entries(tests).filter(([n]) => n.startsWith(k + ':')).map(([n, v]) => ({ key: n, date: n.slice(k.length + 1), v })).sort((x, y) => (x.date < y.date ? 1 : -1));
  const past = k => { const l = list(k), t = TESTS[k]; return l.length ? `<ul class="bf-rows">${l.slice(0, 8).map(x => `<li><span>${day(x.date)}</span><b>${F.num(x.v, x.v % 1 ? 1 : 0)}${t.unit}</b><button data-bf="deltest" data-test="${k}" data-date="${x.date}" aria-label="${t.label} vom ${day(x.date)} löschen">×</button></li>`).join('')}</ul>` : '<p class="soft small">Noch kein Wert.</p>'; };
  return F.card(`<div class="stack"><h2>Beweglichkeit und Beinlänge</h2><p>In einer Studie mit 50 gut trainierten Männern fuhren die hinten am Oberschenkel beweglicheren mit tieferem Lenker und höherem Sattel (${link(SOURCES.flex)}). Das ist ein Zusammenhang, kein Beweis. Einen Wert, ab dem du „beweglich genug“ bist, gibt es nicht. Vergleiche deshalb nur dich mit dir selbst.</p>${consent()}<p class="error" role="alert">${F.esc(error)}</p></div>`)
    + F.card(`<div class="stack"><h2>Beinstreckung im Liegen</h2><ol class="small"><li>Einige Minuten aufwärmen, dann auf den Rücken legen. Ein Bein bleibt gestreckt am Boden.</li><li>Den anderen Oberschenkel senkrecht nach oben stellen und mit beiden Händen halten.</li><li>Das Knie langsam strecken, bis es hinten leicht zieht. Nie in den Schmerz hinein.</li><li>Jemand macht genau von der Seite ein Foto, das Handy gerade und auf Höhe des Knies.</li></ol><label class="btn main file">Foto aufnehmen<input type="file" data-file="flex" accept="image/*" capture="environment"></label><label class="btn file">Foto auswählen<input type="file" data-file="flex" accept="image/*"></label><p class="soft small">180° heißt ganz gestreckt. Das Foto bleibt auf dem Gerät. Nimm immer dasselbe Bein.</p>${past('kea')}</div>`)
    + F.card(`<div class="stack"><h2>Finger zum Boden</h2><p class="small">Mit gestreckten Beinen langsam nach vorn beugen. Wie viele Zentimeter fehlen zwischen Fingerspitzen und Boden? 0 heißt, du berührst ihn.</p><label class="field">Abstand in cm<input id="bf_floor" inputmode="decimal" autocomplete="off"></label><button class="btn" data-bf="savefloor">Wert speichern</button>${past('floor')}</div>`)
    + F.card(`<div class="stack"><h2>Beinlänge</h2><p class="small">Ohne Schuhe hinstellen und vom Boden bis zum seitlichen Knochen an der Hüfte (Rollhügel) messen. Das ist nicht die Schrittlänge.</p><label class="field">Beinlänge in cm<input id="bf_leg" inputmode="decimal" autocomplete="off" value="${leg === null ? '' : String(leg).replace('.', ',')}"></label><button class="btn" data-bf="saveleg">Beinlänge speichern</button>${back}</div>`);
}
