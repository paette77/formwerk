// BikeFit Lab (seit 1.41): Fahrer von der Seite, seit 1.43 auch von vorn und hinten filmen, Gelenke auf dem Gerät erkennen, Winkel im Treten messen.
// Video, Bilder und Gelenkpunkte bleiben im Arbeitsspeicher. Gespeichert werden nur Messwerte, und nur nach Zustimmung (log.js).
import * as M from './motion.js';
import * as pose from './pose.js';
import * as A from './advice.js';
import * as Log from './log.js';
import * as Fr from './front.js';
import * as V from './views.js';
import * as Live from './live.js';
import { MARGIN, NOTES, RANGES, SOURCES, TARGETS, crankPlace, rate } from './refs.js';

const TYPES = { road: 'Rennrad', tri: 'Triathlon / Zeitfahren', gravel: 'Gravel' };
const GRIPS = { road: { hoods: 'Bremsgriffe', tops: 'Oberlenker', drops: 'Unterlenker' }, tri: { aero: 'Aeroposition', base: 'Basislenker' }, gravel: { hoods: 'Bremsgriffe', tops: 'Oberlenker', drops: 'Unterlenker' } };
const JOINTS = {
  hip: ['Hüfte', 'auf den seitlichen Knochen am Oberschenkel (Rollhügel). Er bewegt sich beim Treten kaum.'], knee: ['Knie', 'seitlich auf den Gelenkspalt, etwa in die Mitte des Knies von vorn nach hinten.'], ankle: ['Knöchel', 'auf den Außenknöchel.'], shoulder: ['Schulter', 'auf die Mitte des Schultergelenks.'],
  elbow: ['Ellenbogen', 'seitlich auf das Gelenk.'], wrist: ['Handgelenk', 'auf die Mitte des Gelenks.'], heel: ['Ferse', 'hinten an die Schuhsohle.'], toe: ['Fußspitze', 'vorn an die Schuhsohle.'],
};
// Punkte am Rad für die Maße aus dem Bild und am Bein für den Beweglichkeitstest.
const SPOTS = {
  rear: ['Hinterachse', 'genau auf die Mitte der hinteren Nabe.'], front: ['Vorderachse', 'genau auf die Mitte der vorderen Nabe.'], bb: ['Tretlager', 'auf die Mitte der Achse, um die sich die Kurbel dreht.'],
  saddle: ['Sattel oben', 'auf die Oberkante des Sattels, dort wo die Linie vom Tretlager durch die Sattelstütze endet.'], nose: ['Sattelspitze', 'ganz vorn an den Sattel.'], bar: ['Lenker', 'auf die Mitte des Lenkers an der Klemmung. Beim Aerolenker oben auf die Armauflage.'],
};
const LEG = { hip: ['Hüfte', 'auf den seitlichen Knochen am Oberschenkel (Rollhügel).'], knee: ['Knie', 'seitlich auf den Gelenkspalt.'], ankle: ['Knöchel', 'auf den Außenknöchel.'] };
const FRAME = [['rear', 'front'], ['bb', 'saddle'], ['saddle', 'nose'], ['nose', 'bar'], ['rear', 'bb'], ['bb', 'front']], EDIT = ['edit', 'bike', 'flex', 'bar'];
const BONES = [['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'toe'], ['toe', 'ankle']];
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
const FORMAT = 'Dieses Video kann der Browser nicht öffnen. Beim iPhone hilft: Einstellungen, Kamera, Formate, „Maximale Kompatibilität“. Nimm es danach neu auf.';

let F, el, ready, st, run = 0;
const setup = { view: 'side', bike: '', type: 'road', grip: 'hoods', effort: 'mix', goal: 'mid' }, pick = { a: '', b: '' };
const fresh = () => ({ step: 'start', error: '', url: null, video: null, photo: null, w: 0, h: 0, from: 0, len: 10, frames: [], info: {}, near: 'right', all: {}, one: {}, checked: false, a: null, q: null, at: 0, sel: 'knee', joint: 'knee', only: false, speed: 0.5, playing: false, moving: null, every: true, marks: {}, placed: new Set(), k: null, sizes: null, saved: '', stale: false, view: 'side', cam: null, delay: 10, take: 20, rec: null, head: null, area: null, m2: null, cut: '', busy: false, say: '' });
// Über mehrere Aufnahmen hinweg, nur im Arbeitsspeicher: beide Seiten für den Vergleich, letzte Körperfläche.
let halves = {}, lastArea = null;
const front = () => st.view !== 'side', names = () => (front() ? Fr.NAMES : Object.keys(M.POINTS)), pairs = () => (front() ? Fr.BONES : BONES);
const $ = s => el.querySelector(s), deg = v => (v === null || v === undefined ? '–' : `${Math.round(v)}°`), wait = ms => new Promise(r => setTimeout(r, ms));
const clock = s => `${F.num(s, 1)} s`;

export function init(f) {
  F = f; Log.init(f); st = fresh(); el = document.createElement('div'); el.className = 'bf';
  const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'bikefit/bikefit.css' });
  ready = new Promise(r => { css.onload = css.onerror = r; }); document.head.append(css);
  el.addEventListener('click', e => { const b = e.target.closest('button[data-bf]'); if (b && !b.disabled) act[b.dataset.bf]?.(b); });
  el.addEventListener('change', change); el.addEventListener('input', input);
  el.addEventListener('pointerdown', grab); el.addEventListener('pointermove', move); el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', () => { if (st.moving) { st.moving = null; paint(); } });
  // Beim Verschieben eines Punkts darf weder die Seite scrollen noch neu geladen werden.
  for (const t of ['touchstart', 'touchmove']) el.addEventListener(t, e => { if (e.target.closest?.('.bf-view.edit')) { e.stopPropagation(); if (st.moving && e.cancelable) e.preventDefault(); } }, { passive: false });
  el.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d && e.target.closest('.bf-view.edit')) { e.preventDefault(); nudge(...d); } });
}
export const view = () => '<div id="bikefit" class="wide"></div>';
// Nach jedem Neuzeichnen der App: das eigene Element wieder einhängen, damit Video und Messung erhalten bleiben.
export async function mount() {
  const box = document.querySelector('#bikefit');
  if (!box) { if (st.step === 'live') { clear(); st.error = 'Die Kamera ist aus, weil du die Seite verlassen hast.'; draw(); } if (st.step === 'work') { if (st.photo) clear(); else { run++; st.step = 'clip'; } st.error = 'Die Messung wurde angehalten, weil du die Seite verlassen hast.'; draw(); } pause(); return; }
  if (!Log.db.tried) Log.load().then(() => { if (el.isConnected && ['start', 'log', 'body'].includes(st.step) && !el.contains(document.activeElement)) draw(); else if (el.isConnected && st.step === 'result') extra(); });
  if (el.firstChild) { box.append(el); if (st.playing) st.video.play().catch(pause); return paint(); }
  await ready; if (box.isConnected) { box.append(el); draw(); }
}
export function reset() { clear(); Log.forget(); halves = {}; lastArea = null; Object.assign(setup, { view: 'side', bike: '', type: 'road', grip: 'hoods', effort: 'mix', goal: 'mid' }); Object.assign(pick, { a: '', b: '' }); if (el) el.replaceChildren(); pose.close(); }
function clear() {
  run++; pause(); st?.rec?.stop(); st?.cam?.stop(); pose.closeShape(); if (st?.video) { st.video.removeAttribute('src'); st.video.load(); } if (st?.url) URL.revokeObjectURL(st.url); st?.photo?.close?.(); st = fresh();
}

// ---------- Schritte ----------
const seg = (key, options, value, label) => `<fieldset><legend>${label}</legend><div class="seg">${Object.entries(options).map(([k, l]) => `<label><input type="radio" name="bf_${key}" value="${k}" ${k === value ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>`;
const chips = (key, options, value, label) => `<fieldset><legend>${label}</legend><div class="chips">${options.map(([k, l]) => `<label class="chip names"><input type="radio" name="bf_${key}" value="${F.esc(k)}" ${k === value ? 'checked' : ''}>${F.esc(l)}</label>`).join('')}</div></fieldset>`;
const error = () => `<p class="error" role="alert">${F.esc(st.error)}</p>`;
const VIEW_TEXT = { side: 'Für Sattelhöhe und Sitzhaltung. Damit fängst du am besten an.', front: 'Für die Bahn der Knie, links gegen rechts und deine Körperfläche im Wind.', back: 'Für die Bahn der Knie, links gegen rechts und die Bewegung der Hüfte.' };
const pages = {
  start() {
    const bikes = F.S.data?.bikes || [];
    return F.card(`<div class="stack" style="gap:18px"><div><h2>Sitzposition messen</h2><p class="soft small">Die App erkennt deine Gelenke im Video und misst die Winkel, während du trittst. Das Video bleibt auf diesem Gerät.</p></div>
      ${chips('view', Object.entries(V.VIEWS), setup.view, 'Kamera')}<p class="soft small">${VIEW_TEXT[setup.view]}</p>
      ${bikes.length ? chips('bike', [...bikes.map(b => [b.id, b.name]), ['', 'Anderes Rad']], setup.bike, 'Dein Rad') : '<p class="soft small">Tipp: Unter „Meine Räder“ kannst du deine Räder anlegen und hier auswählen.</p>'}
      ${chips('type', Object.entries(TYPES), setup.type, 'Radtyp')}${chips('grip', Object.entries(GRIPS[setup.type]), setup.grip, 'Griffposition im Video')}
      ${seg('effort', Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, r.label])), setup.effort, 'Wie anstrengend fährst du im Video?')}
      ${chips('goal', Object.entries(Log.GOALS), setup.goal, 'Was ist dir wichtig?')}<p class="soft small">Das Ziel ändert nur die Vorschläge, nie die gemessenen Winkel.</p></div>`)
      + F.card(`<details open><summary>So filmst du richtig</summary>${setup.view === 'side' ? `${SKETCH}<ol><li>Rad auf die Rolle stellen, Vorder- und Hinterrad gleich hoch.</li><li>Handy genau seitlich und im Hochformat aufstellen, auf Höhe des Sattels oder etwas darunter, fest und gerade. Etwa 2 Meter Abstand reichen.</li><li>Du musst ganz im Bild sein, vom Kopf bis zu den Füßen. Das Rad darf abgeschnitten sein. Nichts darf das Bein auf der Kameraseite verdecken.</li><li>Viel Licht, enge Kleidung, die sich vom Hintergrund abhebt. Radschuhe an.</li><li>Mindestens 2 Minuten einfahren, dann 15 bis 20 Sekunden gleichmäßig treten und filmen. Normal filmen, nicht in Zeitlupe.</li></ol>` : V.guide(setup.view)}</details>`)
      + F.card(`<div class="stack"><h2>${setup.view === 'side' ? 'Video oder Foto' : 'Video'}</h2>${Live.able() ? '<button class="btn main" data-bf="live">Live-Kamera</button><p class="soft small">Zeigt dir sofort, ob du richtig im Bild bist, und nimmt dann mit Vorlauf auf.</p>' : ''}<label class="btn ${Live.able() ? '' : 'main '}file">Video aufnehmen<input type="file" data-file="video" accept="video/*" capture="environment"></label><label class="btn file">Video auswählen<input type="file" data-file="video" accept="video/*"></label>${setup.view === 'side' ? '<label class="btn file">Nur ein Foto prüfen<input type="file" data-file="photo" accept="image/*"></label>' : ''}${error()}<p class="soft small">Das Video verlässt dein Gerät nicht und wird nicht gespeichert. Messwerte speichert die App nur, wenn du zustimmst.${setup.view === 'side' ? ' Ein Foto zeigt nur einen Augenblick und bekommt keine Bewertung.' : ''}</p><p class="soft small">Beim ersten Mal lädt die App rund 21 MB für die Erkennung, am besten im WLAN.</p></div>`)
      + F.card(`<div class="stack"><h2>Verlauf und Maße</h2><button class="btn" data-bf="log">Frühere Messungen${Log.db.data?.fits.length ? ` (${Log.db.data.fits.length})` : ''}</button><button class="btn" data-bf="sizes">Radmaße</button><button class="btn" data-bf="body">Beweglichkeit und Beinlänge</button></div>`);
  },
  live: () => F.card(`<div class="stack"><div><h2>Live-Kamera</h2><p class="soft small">${V.VIEWS[setup.view]}. Das Bild bleibt auf diesem Gerät, Ton nimmt die App nicht auf.</p></div>${st.cam ? `<div class="bf-view" id="bf_live" ${ratio()}><canvas id="bf_canvas"></canvas><b class="bf-count" id="bf_count" role="status"></b></div>` : ''}
      <p id="bf_say" role="status">${st.cam ? 'Gelenkerkennung lädt …' : 'Kamera wird geöffnet …'}</p>${st.cam ? `<ul class="bf-rows" id="bf_now"></ul><p class="soft small">Die Werte sind ungeprüft und nur grob. Gemessen wird erst mit der Aufnahme.</p>
      ${seg('delay', { 3: '3 s', 10: '10 s', 30: '30 s' }, String(st.delay), 'Vorlauf, bis du sitzt und trittst')}${seg('take', { 10: '10 s', 20: '20 s', 30: '30 s' }, String(st.take), 'Länge der Aufnahme')}${error()}
      <button class="btn main" data-bf="rec">Aufnahme starten</button><button class="btn" data-bf="flip">Andere Kamera</button>` : ''}<button class="btn" data-bf="restart">Zurück</button></div>`),
  bar: () => F.card(`<div class="stack"><h2>In Quadratmeter umrechnen</h2><p>Setze die zwei Punkte auf zwei Stellen am Lenker, die du gut siehst, und miss ihren Abstand mit dem Maßband.</p>${editor()}<p class="small" id="bf_left">${left()}</p><label class="field">Abstand in mm<input id="bf_base" inputmode="numeric" autocomplete="off" value="${st.wide || ''}"></label>${error()}<button class="btn main" data-bf="calcbar">Umrechnen</button><button class="btn" data-bf="back">Zurück</button></div>`),
  clip() {
    const d = st.video.duration, small = Math.min(st.w, st.h) < 480;
    return F.card(`<div class="stack"><h2>Abschnitt wählen</h2>${screen(false)}
      ${d > 5.5 ? `<label class="field"><span class="bf-now"><span>Beginn</span><span class="soft" id="bf_from">${clock(st.from)}</span></span><input type="range" data-range="from" min="0" max="${Math.max(0, d - 4)}" step="0.1" value="${st.from}"></label>${seg('len', { 5: '5 s', 10: '10 s', 20: '20 s' }, String(st.len), 'Länge')}` : ''}
      <p class="soft small">Wähle eine Stelle, an der du gleichmäßig trittst. Je länger, desto genauer, aber die Messung dauert länger.</p>${d < 3 ? '<p class="banner">Das Video ist sehr kurz. Für eine Auswertung braucht es mindestens drei ganze Umdrehungen.</p>' : ''}${small ? '<p class="banner">Das Video hat eine niedrige Auflösung. Die Messung wird dadurch ungenauer.</p>' : ''}
      ${error()}<button class="btn main" data-bf="analyse">Messung starten</button><button class="btn" data-bf="restart">Anderes Video</button></div>`);
  },
  work: () => F.card(`<div class="stack"><h2 id="bf_what">Einen Moment …</h2><div class="bar" role="progressbar" aria-label="Fortschritt" aria-valuemin="0" aria-valuemax="100"><i style="width:0"></i></div><p class="soft small" id="bf_sub">Lass die App so lange offen.</p><div class="bf-view" ${ratio()}><canvas id="bf_canvas"></canvas></div><button class="btn" data-bf="stop">Abbrechen</button></div>`),
  edit() {
    const p = st.a.points[st.at], missing = Object.keys(defs()).filter(k => !p[k]), many = st.a.points.length > 1;
    return F.card(`<div class="stack"><h2>Gelenkpunkte prüfen</h2><p>${front() ? `Ziehe jeden Punkt an die richtige Stelle. Sonst sieht ein Messfehler schnell wie ein Unterschied zwischen links und rechts aus. ${V.sideHint(st.view)}` : 'Ziehe jeden Punkt an die richtige Stelle. Das ist wichtig: Die KI setzt Hüfte und Knie oft etwas daneben, beim Knie macht das schnell 10° aus.'}</p>
      ${editor(crop())}
      ${many ? seg('only', { 0: 'In allen Bildern', 1: 'Nur in diesem Bild' }, st.only ? '1' : '0', 'Änderung gilt') : ''}
      ${missing.length ? `<p class="banner">Hier nicht erkannt: ${missing.map(k => defs()[k][0]).join(', ')}.</p>` : ''}
      ${many ? '<div class="pair"><button class="btn" data-bf="prev">Bild zurück</button><button class="btn" data-bf="next">Bild vor</button></div>' : ''}
      <button class="btn main" data-bf="checked">Punkte stimmen</button><button class="btn" data-bf="undo">Korrekturen zurücksetzen</button>${st.checked || !many ? '' : '<button class="btn" data-bf="later">Ohne Prüfung weiter</button>'}</div>`);
  },
  bike: () => F.card(`<div class="stack"><h2>Radmaße aus dem Bild</h2><p>Dafür müssen beide Räder im Bild sein, film dafür im Querformat und mit etwas mehr Abstand. Ziehe jeden Punkt an die richtige Stelle. Aus dem Radstand rechnet die App Bildpunkte in Millimeter um.</p>
      ${editor()}<p class="small" id="bf_left">${left()}</p><label class="field">Radstand in mm<span class="soft small">Vorderachse bis Hinterachse, steht in der Geometrietabelle des Herstellers für deine Rahmengröße</span><input id="bf_base" inputmode="numeric" autocomplete="off" value="${sizes().base || ''}"></label>
      <p class="soft small">Rechne mit etwa 1 bis 2 cm Ungenauigkeit (Annahme der App), bei schräger Kamera oder falschem Radstand mit mehr. Die Sattelhöhe misst du mit dem Maßband genauer und trägst sie danach ein.</p>${error()}<button class="btn main" data-bf="calc">Maße berechnen</button><button class="btn" data-bf="sizes">Zurück</button></div>`),
  flex: () => F.card(`<div class="stack"><h2>Beinstreckung messen</h2><p>Setze die drei Punkte auf das gehobene Bein.</p>${editor()}<p class="small" id="bf_left">${left()}</p><p><span class="big" id="bf_kea">–</span></p>${Log.consent()}${error()}<button class="btn main" data-bf="saveflex">Wert speichern</button><button class="btn" data-bf="body">Zurück</button></div>`),
  sizes() {
    const bike = bikeOf(), s = sizes();
    return F.card(`<div class="stack"><div><h2>Radmaße</h2><p class="soft small names">${bike ? F.esc(bike.name) : 'Ohne ausgewähltes Rad gelten die Maße nur für diese Messung.'}</p></div>${st.a?.enough && st.video ? '<button class="btn main" data-bf="marks">Aus dem Video ablesen</button>' : '<p class="soft small">Nach einer Messung kannst du die Maße auch aus dem Video ablesen.</p>'}${st.k ? '<p class="banner info">Aus dem Bild berechnet, auf etwa 1 bis 2 cm genau. Verbessere Werte, die du mit dem Maßband gemessen hast.</p>' : ''}
      ${Log.sizeForm(s)}${Log.legNote(s)}${bike ? Log.consent() : ''}${error()}<button class="btn main" data-bf="savesizes">${bike ? 'Für dieses Rad speichern' : 'Übernehmen'}</button><button class="btn" data-bf="back">Zurück</button></div>`);
  },
  log() { const f = Log.db.data?.fits || []; if (!f.some(x => x.id === pick.b) || !f.some(x => x.id === pick.a)) { pick.b = f[0]?.id || ''; pick.a = (f.slice(1).find(x => x.bike === f[0].bike && x.type === f[0].type && x.grip === f[0].grip && Log.viewOf(x) === Log.viewOf(f[0])) || f[1])?.id || ''; } return Log.logPage(pick, TYPES, GRIPS); },
  body: () => Log.bodyPage(st.error),
  result() {
    if (front()) return frontPage();
    const { a, q } = st, many = a.points.length > 1, bike = bikeOf(), name = [bike?.name, TYPES[setup.type], GRIPS[setup.type][setup.grip], st.near === 'left' ? 'linke Seite' : 'rechte Seite'].filter(Boolean).join(' · ');
    const top = F.card(`<div class="stack"><div><h2>${many ? 'Messung im Treten' : 'Foto (nur ein Augenblick)'}</h2><p class="soft small names">${F.esc(name)}</p></div>${screen(true)}
      ${many ? player() : ''}
      ${seg('every', { all: 'Alle', one: 'Nur gewählter' }, st.every ? 'all' : 'one', 'Winkel im Bild')}
      <button class="btn" data-bf="edit">Gelenkpunkte korrigieren</button></div>`);
    const side = `<button class="btn" data-bf="side">Andere Körperseite messen</button><button class="btn" data-bf="restart">Neue Messung</button>`;
    return `<div class="col">${top}${many ? qualityCard() : ''}</div>
      <div class="col">${many ? `${kneeCard()}<div class="col" id="bf_extra">${extras()}</div>` : F.card('<h2>Keine Bewertung</h2><p class="soft small">Im Stand gemessene Winkel lassen sich nicht auf das Treten übertragen. Nimm für eine Bewertung ein Video auf.</p>')}
      ${F.card(`<h2>Alle Winkel</h2><p class="soft small">Rechts der Wert im gezeigten Bild. Tippe auf einen Winkel für Erklärung und Verlauf.</p><ul class="bf-list" style="margin:10px -12px 0">${Object.entries(M.ANGLES).map(([k, g]) => { const s = a.stats[k]; return `<li><button data-bf="angle" data-k="${k}" aria-pressed="${k === st.sel}"><span>${g.label}${g.weak ? ' <span class="pill">unzuverlässig</span>' : ''}</span><b data-now="${k}">–</b>${s ? `<small>kleinster ${deg(s.min)}, größter ${deg(s.max)}, Schnitt ${deg(s.mean)}, Umfang ${deg(s.range)}</small>` : many ? '<small>Zu wenige sichere Bilder für eine Auswertung.</small>' : ''}</button></li>`; }).join('')}</ul>`)}
      ${F.card('<div id="bf_angle"></div>')}
      ${F.card(`<details><summary>Grenzen und Quellen</summary><div class="stack small"><p>Eine Kamera von der Seite sieht nur zwei Dimensionen. Nicht messbar sind damit: Knie nach innen oder außen, Beckenkippung, Rücken und Nacken. Für die Knie gibt es die Aufnahme von vorn oder hinten. Radmaße aus dem Bild sind nur auf etwa 1 bis 2 cm genau.</p><p>Die Gelenkpunkte sind eine Schätzung der KI. Auch die Stellung der Kurbel ist geschätzt: Bei zwei geprüften Videos lag „unten“ 10 bis 15° zu spät, das macht am Knie etwa 3° mehr Beugung aus. Vergleiche deshalb nur Aufnahmen mit gleicher Kameraposition. Die App stellt keine Diagnosen. Bei Schmerzen frag bitte einen Arzt oder Physiotherapeuten, für eine genaue Einstellung einen Bikefitter.</p><ul>${Object.entries(SOURCES).filter(([k]) => !['sauer', 'millour', 'area'].includes(k)).map(([, s]) => `<li>${link(s)}: ${s.what}</li>`).join('')}</ul><p class="soft">Studien gefunden über PubMed und freie Suche. Gelenkerkennung: MediaPipe Pose Landmarker von Google, <a href="bikefit/vendor/LICENSE.txt" target="_blank" rel="noopener">Lizenz Apache 2.0</a>.</p></div></details>`)}
      ${F.card(`<div class="stack">${side}</div>`)}</div>`;
  },
};
const player = () => `<div class="bf-play"><button data-bf="play" aria-label="Abspielen">${PLAY}</button><button data-bf="prev" aria-label="Bild zurück"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14l-9-7zM6 5h2v14H6z"/></svg></button><button data-bf="next" aria-label="Bild vor"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l9-7zM16 5h2v14h-2z"/></svg></button><input type="range" data-range="at" min="0" max="${st.a.points.length - 1}" step="1" value="${st.at}" aria-label="Stelle im Video"></div>${seg('speed', { '0.25': '¼', '0.5': '½', '1.0': 'Normal' }, st.speed.toFixed(2).replace(/0$/, ''), 'Geschwindigkeit')}`;
const qualityCard = () => F.card(`<h2>Messqualität: ${{ good: 'gut', warn: 'eingeschränkt', bad: 'reicht nicht aus' }[st.q.level]}</h2><ul class="bf-q" style="margin-top:12px">${st.q.list.map(x => `<li><i class="bf-dot ${x.level}"></i><span class="small">${x.text}</span></li>`).join('')}</ul>${st.a.cadence ? `<p class="soft small" style="margin-top:12px">Trittfrequenz etwa ${Math.round(st.a.cadence)} pro Minute.${Object.keys(st.one).length || Object.keys(st.all).length ? ' Gelenkpunkte von Hand korrigiert.' : ''}</p>` : ''}`);
const { link } = Log, bikeOf = () => (F.S.data?.bikes || []).find(b => b.id === setup.bike), sizes = () => st.sizes || Log.sizesOf(setup.bike);
// Was gerade bearbeitet wird: Gelenke, Punkte am Rad oder das Bein beim Beweglichkeitstest.
const defs = () => ({ bike: SPOTS, flex: LEG, bar: V.BAR })[st.step] || (front() ? V.joints(st.view) : JOINTS), pts = () => (st.step === 'edit' || st.step === 'result' ? st.a.points[st.at] : st.marks);
const hint = () => `<b>${defs()[st.joint][0]}:</b> ${defs()[st.joint][1]}`;
const left = () => { const l = Object.entries(defs()).filter(([k]) => !st.placed.has(k)); return l.length ? `Noch zu setzen: ${l.map(([, [n]]) => n).join(', ')}` : 'Alle Punkte gesetzt.'; };
const editor = c => `<div class="bf-view edit" ${ratio(c)}><canvas id="bf_canvas" tabindex="0" role="img" aria-label="Bild mit Punkten. Mit den Pfeiltasten verschiebst du den gewählten Punkt."></canvas></div>
      ${chips('joint', Object.entries(defs()).map(([k, [l]]) => [k, l]), st.joint, 'Punkt')}<p class="small" id="bf_hint">${hint()}</p>
      <div class="bf-nudge" role="group" aria-label="Punkt fein verschieben"><button data-bf="nudge" data-d="-1,0" aria-label="Nach links">←</button><button data-bf="nudge" data-d="1,0" aria-label="Nach rechts">→</button><button data-bf="nudge" data-d="0,-1" aria-label="Nach oben">↑</button><button data-bf="nudge" data-d="0,1" aria-label="Nach unten">↓</button></div>`;

// ---------- Vorschläge, Radmaße, Speichern ----------
const current = () => ({ bike: setup.bike, type: setup.type, grip: setup.grip, effort: setup.effort, goal: setup.goal, side: st.near, level: st.q.level, checked: st.checked, stats: st.a.stats, sizes: sizes() });
const earlier = () => Log.mine(setup.bike).filter(f => f.id !== st.saved && Log.viewOf(f) === st.view);
function tips() {
  const list = A.advise(current(), { legs: st.k ? A.legsOf(st.a.points, st.k) : null, before: earlier(), loose: Object.keys(Log.db.data?.body?.tests || {}).some(k => k.startsWith('kea:')) }); let n = 0;
  return `<ol class="bf-tips">${list.map(t => { const tag = t.hint ? 'Hinweis' : ['first', 'keep'].includes(t.kind) ? '' : ++n === 1 ? 'Zuerst' : 'Später, einzeln'; return `<li>${tag ? `<span class="pill">${tag}</span>` : ''}<h3>${t.title}</h3><p class="small">${t.text}</p>${t.source ? `<p class="soft small">Quelle: ${link(SOURCES[t.source])}</p>` : ''}</li>`; }).join('')}</ol>`;
}
const saveCard = ok => F.card(`<div class="stack"><h2>Messung speichern</h2>${!Log.db.data ? `<p class="soft small">${F.esc(Log.db.error || 'Lädt …')}</p>${Log.db.error ? '<button class="btn" data-bf="reload">Noch einmal laden</button>' : ''}` : !ok ? '<p class="soft small">Speichern geht erst mit geprüften Gelenkpunkten und ausreichender Messqualität, sonst wäre der Vergleich nichts wert.</p>' : st.saved && !st.stale ? '<p>Gespeichert.</p>' : `<label class="field">Notiz (freiwillig)<input id="bf_note" maxlength="200" autocomplete="off" placeholder="z. B. Sattel 5 mm höher"></label>${Log.consent()}<p class="error" role="alert"></p><button class="btn main" data-bf="savefit">${st.saved ? 'Geänderte Werte speichern' : 'Messwerte speichern'}</button>`}<button class="btn" data-bf="log">Frühere Messungen</button></div>`);
const same = f => f.type === setup.type && f.grip === setup.grip;
// Linke gegen rechte Seite: zwei Aufnahmen von beiden Seiten, aus dieser Sitzung oder gespeichert.
function symmetry(now, ok) {
  if (ok) halves[st.near] = { ...now, src: st.url }; const far = st.near === 'left' ? 'right' : 'left', fit = f => f && f.src !== st.url && same(f) && f.bike === setup.bike && f.effort === setup.effort, other = [halves[far], earlier().find(f => f.side === far && fit(f))].find(fit);
  return F.card(`<div class="stack"><h2>Links und rechts</h2>${ok && other ? `${other.date ? `<p class="soft small">${far === 'left' ? 'Linke' : 'Rechte'} Seite vom ${Log.day(other.date)}</p>` : ''}${Log.compareView(...(st.near === 'left' ? [now, other] : [other, now]), true)}<p class="soft small">Unterschiede sind beim Radfahren häufig, ob sie zu Beschwerden führen, ist nicht geklärt (${link(SOURCES.carpes)}). Steht das Handy auf beiden Seiten nicht genau gleich, entsteht schnell ein scheinbarer Unterschied.</p>` : `<p class="small">Filme auch die ${far === 'left' ? 'linke' : 'rechte'} Seite: Handy auf die andere Seite stellen, gleicher Abstand, gleiche Höhe, sonst nichts ändern. ${ok ? 'Die Werte dieser Seite merkt sich die App, bis du sie schließt.' : 'Prüfe vorher hier die Gelenkpunkte.'} Danach stehen beide Seiten hier nebeneinander.</p>${ok ? '<button class="btn" data-bf="restart">Andere Seite aufnehmen</button>' : ''}`}</div>`);
}
function frontPage() {
  const { a } = st, name = [bikeOf()?.name, TYPES[setup.type], GRIPS[setup.type][setup.grip], V.VIEWS[st.view].toLowerCase()].filter(Boolean).join(' · ');
  return `<div class="col">${F.card(`<div class="stack"><div><h2>Messung im Treten</h2><p class="soft small names">${F.esc(name)}</p></div>${screen(true)}${player()}<p class="soft small">${V.sideHint(st.view)} Pink: die Linie von der Hüfte zum Knöchel und der Weg der Knie.</p><button class="btn" data-bf="edit">Gelenkpunkte korrigieren</button></div>`)}${qualityCard()}</div><div class="col"><div class="col" id="bf_extra">${extras()}</div>${V.limits()}${F.card('<button class="btn" data-bf="restart">Neue Messung</button>')}</div>`;
}
function frontExtras() {
  const good = st.q.level !== 'bad' && !!st.a.knee.left && !!st.a.knee.right, ok = good && st.checked, last = earlier().find(same);
  return V.kneeCard(st.a, st.checked, good) + V.bodyCard(st.a) + V.areaCard(st.a, { ...st, last: lastArea }, st.view) + (ok && last ? F.card(`<div class="stack"><div><h2>Seit deiner letzten Messung</h2><p class="soft small">Vorher: ${Log.day(last.date)}</p></div>${Log.compareView(last, frontFit())}</div>`) : '') + saveCard(ok);
}
const frontFit = () => ({ ...current(), view: st.view, stats: {}, front: { ...Fr.shrink(st.a), area: st.m2 } });
function extras() {
  if (front()) return frontExtras();
  const s = sizes(), last = earlier().find(f => same(f) && f.side === st.near), ok = st.checked && st.q.level !== 'bad' && st.a.stats.knee, now = { ...current(), stats: shrink() };
  return F.card(`<div class="stack"><h2>Vorschläge</h2>${chips('goal', Object.entries(Log.GOALS), setup.goal, 'Was ist dir wichtig?')}<div id="bf_tips">${tips()}</div><p class="soft small">Ändere immer nur eine Sache und miss danach neu. Nur für die Sattelhöhe gibt es einen Bereich aus Studien. Zu Lenkerhöhe, Kurbellänge und Schuhplatten fand eine Übersicht über 47 Studien keine klaren Empfehlungen (${link(SOURCES.husband)}).</p></div>`)
    + (ok && last ? F.card(`<div class="stack"><div><h2>Seit deiner letzten Messung</h2><p class="soft small">Vorher: ${Log.day(last.date)}</p></div>${Log.compareView(last, now)}</div>`) : '')
    + F.card(`<div class="stack"><h2>Radmaße</h2>${Log.sizeList(s) || '<p class="soft small">Noch keine eingetragen. Mit Maßen siehst du später, was du verstellt hast.</p>'}${Log.legNote(s)}<button class="btn" data-bf="sizes">Radmaße eintragen oder ablesen</button></div>`)
    + symmetry(now, ok) + (setup.type === 'tri' || setup.goal === 'race' || setup.grip === 'drops' ? V.aeroSide(st.a, st.head) : '') + saveCard(ok);
}
const extra = () => { const b = $('#bf_extra'); if (b) b.innerHTML = extras(); };
const shrink = () => Object.fromEntries(Object.entries(st.a.stats).filter(([, s]) => s).map(([k, s]) => [k, { min: s.min, max: s.max, mean: s.mean, range: s.range, bottom: s.bottom, bottomSd: s.bottomSd, curve: s.curve.map(c => c.m) }]));
// Schickt etwas an den Server. Beim ersten Mal braucht es das Häkchen.
async function store(b, body, done) {
  const say = t => { const e = $('.error'); if (e) { e.textContent = t; if (t) e.scrollIntoView({ block: 'nearest' }); } else F.toast(t); }; if (!Log.agreed() && !$('#bf_yes')?.checked) return say('Bitte setze zuerst das Häkchen, sonst darf die App nichts speichern.');
  b.disabled = true; say(''); try { await Log.send({ consent: true, ...body }); done(); } catch (e) { b.disabled = false; say(e.message); }
}
const sure = (b, text) => { if (b.dataset.sure) return true; b.dataset.sure = 1; b.textContent = text; return false; };
const number = id => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? null : Number(t); };
const SKETCH = '<svg class="setup" viewBox="0 0 330 112" role="img" aria-label="Von oben gesehen: Das Handy steht genau seitlich, etwa 2 Meter vom Rad entfernt."><path d="M70 28h180" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><path d="M225 14v28" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M160 92L62 36M160 92l98-56" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4"/><path d="M160 40v40" stroke="var(--accent)" stroke-width="2" marker-end="none"/><rect x="146" y="92" width="28" height="9" rx="3" fill="var(--accent)"/><text x="212" y="82">2 m, rechter Winkel</text><text x="184" y="104">Handy</text><text x="70" y="14">Rad von oben</text></svg>';
const ratio = (c = { w: st.w, h: st.h }) => `style="aspect-ratio:${c.w}/${c.h};max-width:min(100%, calc(70vh * ${(c.w / c.h).toFixed(4)}))"`;
const screen = overlay => `<div class="bf-view" id="bf_screen" ${ratio()}>${overlay || st.photo ? '<canvas id="bf_canvas"></canvas>' : ''}</div>`;

function kneeCard() {
  const s = st.a.stats.knee, ok = st.q.level !== 'bad' && !!s, v = s?.bottom ?? null, r = rate(v, { checked: st.checked, effort: setup.effort, ok }), g = RANGES[setup.effort], bend = v === null ? null : Math.round(180 - v), pos = x => Math.max(0, Math.min(100, x / 70 * 100));
  return F.card(`<div class="stack"><div class="row" style="flex-wrap:wrap;gap:6px 12px"><h2>Knie am unteren Punkt</h2><span class="pill">${r.word}</span></div>
    <p><i class="bf-dot ${r.color}"></i><span class="big">${bend === null ? '–' : `${bend}° Beugung`}</span></p>
    ${bend === null ? '' : `<div><div class="bf-scale" role="img" aria-label="Orientierungsbereich ${g.from} bis ${g.to} Grad Beugung, dein Wert ${bend} Grad"><i style="left:${pos(g.from)}%;width:${pos(g.to) - pos(g.from)}%"></i><b style="left:${pos(bend)}%"></b></div><div class="row soft small"><span>gestreckt</span><span>${g.from} bis ${g.to}°</span><span>gebeugt</span></div></div>`}
    <p>${r.text}</p>${ok && !st.checked ? '<button class="btn main" data-bf="edit">Gelenkpunkte prüfen</button>' : ''}
    <p class="soft small">0° Beugung heißt ganz gestreckt. Gemessen, wenn der Fuß unten steht${s ? `, Mittel aus ${s.n} Umdrehungen, Schwankung ±${F.num(s.bottomSd, 1)}°` : ''}. Der Bereich gilt für das Treten (${link(SOURCES.swart)}) und ist eine Orientierung, kein Muss. Gelb heißt höchstens ${MARGIN}° daneben, das ist etwa der Messfehler (Annahme der App). Nur dieser Winkel bekommt eine Farbe, für die anderen fehlen belegte Bereiche.</p></div>`);
}
function angleCard() {
  const box = $('#bf_angle'); if (!box) return;
  const g = M.ANGLES[st.sel], s = st.a.stats[st.sel], note = st.sel === 'knee' && !s ? '' : typeof NOTES[st.sel] === 'string' ? NOTES[st.sel] : NOTES[st.sel][setup.type];
  box.innerHTML = `<h2>${g.label}</h2><p class="small" style="margin-top:6px">${g.text}</p><p class="soft small" style="margin-top:6px">${note}</p>${s ? graphs(s) : ''}`;
}
// Beide Grafiken mit Zielbild und Erklärung. Außer beim Knie unten ist nichts davon eine Bewertung.
function graphs(s) {
  const t = TARGETS[st.sel], low = s.curve.reduce((a, c) => (c.m < a.m ? c : a)), high = s.curve.reduce((a, c) => (c.m > a.m ? c : a)), sd = s.curve.reduce((a, c) => a + c.sd, 0) / s.curve.length, h = x => `<h3 style="margin-top:16px">${x}</h3>`, r = RANGES[setup.effort], where = c => (t.wave ? ` (${crankPlace(c.at)})` : '');
  return `${h('Zielbild')}<p class="small">${t.text}${t.refs.length ? ` <span class="soft">Quellen: ${t.refs.map(k => link(SOURCES[k])).join(', ')}.</span>` : ''}</p>
    ${h('Über eine Umdrehung')}<p class="soft small">Von links nach rechts läuft dein Pedal einmal im Kreis. Die Linie ist der Winkel, im Schnitt aus ${s.n} Umdrehungen. Der helle Rand ist die Schwankung: je schmaler, desto gleichmäßiger. Gestrichelt ist das Bild, das du oben siehst.</p>${turnChart(s)}
    <p class="small"><b>Bei dir:</b> am kleinsten ${deg(low.m)}${where(low)}, am größten ${deg(high.m)}${where(high)}. Umfang je Umdrehung ${deg(s.range)}, Schwankung im Schnitt ±${F.num(sd, 1)}°.</p>
    ${st.sel === 'knee' ? `<p class="soft small"><i class="bf-dot green"></i>Grüner Balken: ${180 - r.to} bis ${180 - r.from}°, das sind ${r.from} bis ${r.to}° Beugung.</p>` : ''}${t.range ? `<p class="soft small">Zum Vergleich: Bei fünf Radfahrern lag der Umfang bei ${t.range[0]} ± ${t.range[1]}° (${link(SOURCES.range)}). Das ist kein Ziel, dafür waren es zu wenige.</p>` : ''}
    ${h('Über das ganze Video')}<p class="soft small">${t.wave ? 'Jede Welle ist eine Umdrehung. Gut lesbar ist das Bild, wenn alle Wellen gleich hoch sind und auf gleicher Höhe bleiben.' : 'Gut lesbar ist das Bild, wenn die Linie auf einer Höhe bleibt.'} Einzelne Zacken sind oft Messfehler. Wandert die Linie nach oben oder unten, hast du die Haltung geändert oder das Handy hat sich bewegt.</p>${timeChart()}${t.wave ? `<p class="soft small">Gleichmäßig heißt nicht automatisch schnell: Einen klaren Zusammenhang fand eine Studie nicht (${link(SOURCES.whittle)}).</p>` : ''}`;
}
const W = 340, H = 170, L = 36, B = 22, X0 = L, X1 = W - 8;
function axis(lo, hi) { const span = Math.max(10, hi - lo), step = [5, 10, 20, 30, 50].find(s => span / s <= 5) || 50, a = Math.floor((lo - 1) / step) * step, b = Math.max(a + step, Math.ceil((hi + 1) / step) * step), y = v => 8 + (b - v) / (b - a) * (H - B - 8); let g = ''; for (let v = a; v <= b; v += step) g += `<path class="grid" d="M${X0} ${y(v)}H${X1}"/><text x="${X0 - 6}" y="${y(v) + 4}" text-anchor="end">${v}°</text>`; return { y, g }; }
function turnChart(s) {
  const r = st.sel === 'knee' ? RANGES[setup.effort] : null, goal = r ? [180 - r.to, 180 - r.from] : [], { y, g } = axis(Math.min(...s.curve.map(c => c.m - c.sd), ...goal), Math.max(...s.curve.map(c => c.m + c.sd), ...goal)), x = d => X0 + d / 360 * (X1 - X0), pt = (c, k) => `${x(c.at).toFixed(1)} ${y(c.m + k * c.sd).toFixed(1)}`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf über eine Kurbelumdrehung, von ${deg(s.min)} bis ${deg(s.max)}${r ? `. Zielbereich unten ${goal[0]} bis ${goal[1]} Grad` : ''}">${g}${r ? `<rect class="goal" x="${x(180) - 7}" y="${y(goal[1])}" width="14" height="${y(goal[0]) - y(goal[1])}" rx="4"/>` : ''}<path class="band" d="M${s.curve.map(c => pt(c, 1)).join('L')}L${[...s.curve].reverse().map(c => pt(c, -1)).join('L')}Z"/><path class="line" d="M${s.curve.map(c => pt(c, 0)).join('L')}"/><path class="now" id="bf_turn" d=""/>${[[0, 'oben', 'start'], [90, 'vorn', 'middle'], [180, 'unten', 'middle'], [270, 'hinten', 'middle'], [360, 'oben', 'end']].map(([d, l, a]) => `<text x="${x(d)}" y="${H - 5}" text-anchor="${a}">${l}</text>`).join('')}</svg></div>`;
}
const span = () => { const p = st.a.points; return [p[0].t, p[p.length - 1].t]; };
function timeChart() {
  const v = st.a.angles.map(a => a[st.sel]), known = v.filter(x => x !== null), { y, g } = axis(Math.min(...known), Math.max(...known)), [a, b] = span(), x = t => X0 + (t - a) / (b - a) * (X1 - X0); let d = '', pen = false;
  v.forEach((n, i) => { if (n === null) pen = false; else { d += `${pen ? 'L' : 'M'}${x(st.a.points[i].t).toFixed(1)} ${y(n).toFixed(1)}`; pen = true; } });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf über ${clock(b - a)}">${g}<path class="line" d="${d}"/><path class="now" id="bf_time" d=""/><text x="${X0}" y="${H - 5}">0 s</text><text x="${X1}" y="${H - 5}" text-anchor="end">${clock(b - a)}</text></svg></div>`;
}

function draw(focus) {
  el.className = `bf${st.step === 'result' ? ' two' : ''}`; el.innerHTML = pages[st.step]();
  if (st.video && ['clip', 'work', 'result'].includes(st.step)) { st.video.controls = false; $('.bf-view').prepend(st.video); }
  if (st.step === 'live' && st.cam) $('.bf-view').prepend(st.cam.video);
  if (st.step === 'result' && !front()) angleCard();
  if (focus) { const h = $('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); h.style.outline = 'none'; } document.querySelector('#bikefit')?.scrollIntoView({ block: 'start' }); if (scrollY < 200) scrollTo(0, 0); }
  paint();
}
const to = (step, error = '') => { pause(); area = null; st.step = step; st.error = error; draw(true); };

// ---------- Datei öffnen ----------
async function change(e) {
  const t = e.target, k = t.name?.startsWith('bf_') ? t.name.slice(3) : '';
  if (t.dataset.pick) { pick[t.dataset.pick] = t.value; draw(); return $(`[data-pick=${t.dataset.pick}]`).focus({ preventScroll: true }); }
  if (t.dataset.file && t.files[0]) { const f = t.files[0]; t.value = ''; if (t.dataset.file === 'flex') return openFlex(f); return t.dataset.file === 'photo' ? openPhoto(f) : openVideo(f); }
  if (k === 'len' || k === 'delay' || k === 'take') st[k] = +t.value; else if (k === 'speed') { st.speed = +t.value; st.video.playbackRate = st.speed; } else if (k === 'only') st.only = t.value === '1'; else if (k === 'every') { st.every = t.value === 'all'; paint(); }
  else if (k === 'joint') { st.joint = t.value; $('#bf_hint').innerHTML = hint(); paint(); } else if (k in setup) {
    setup[k] = t.value;
    if (k === 'bike') { const b = (F.S.data?.bikes || []).find(x => x.id === t.value), n = b?.name || ''; if (b) setup.type = /tri|zeitfahr|\btt\b|aero|plasma|speedmax|shiv|p[35]x?\b/i.test(n) ? 'tri' : b.kinds.includes('gravel') && !b.kinds.includes('road') || /gravel/i.test(n) ? 'gravel' : 'road'; }
    if (k === 'goal' && st.step === 'result') { const note = $('#bf_note')?.value; extra(); if (note) $('#bf_note').value = note; $('[name=bf_goal]:checked')?.focus({ preventScroll: true }); }
    if (k === 'bike' || k === 'type' || k === 'view') { if (!GRIPS[setup.type][setup.grip]) setup.grip = Object.keys(GRIPS[setup.type])[0]; draw(); $(`[name=bf_${k}]:checked`)?.focus({ preventScroll: true }); }
  }
}
function input(e) {
  const r = e.target.dataset.range;
  if (r === 'from') { st.from = +e.target.value; $('#bf_from').textContent = clock(st.from); st.video.currentTime = st.from; }
  if (r === 'at' && !st.busy) { pause(); show(+e.target.value); }
}
const event = (t, ok, bad, ms) => new Promise((res, rej) => { const end = (f, v) => { clearTimeout(timer); t.removeEventListener(ok, yes); t.removeEventListener(bad, no); f(v); }, yes = () => end(res), no = () => end(rej, new Error(bad)), timer = setTimeout(() => end(rej, new Error('timeout')), ms); t.addEventListener(ok, yes); t.addEventListener(bad, no); });
async function openVideo(file) {
  clear(); const me = run, v = document.createElement('video');
  Object.assign(v, { muted: true, playsInline: true, preload: 'auto' }); v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.setAttribute('aria-label', 'Dein Video');
  st.url = URL.createObjectURL(file); st.video = v; st.error = 'Video wird geöffnet …'; draw();
  try {
    const loaded = event(v, 'loadedmetadata', 'error', 20000); v.src = st.url; v.load(); await loaded;
    if (!Number.isFinite(v.duration)) { const s = event(v, 'durationchange', 'error', 5000); v.currentTime = 1e7; await s; v.currentTime = 0; }
    if (!v.videoWidth || !Number.isFinite(v.duration)) throw new Error('video');
    if (me !== run) return;
    st.w = v.videoWidth; st.h = v.videoHeight; st.len = v.duration > 5.5 ? 10 : 5; st.from = Math.max(0, Math.min(2, v.duration - 10));
    v.addEventListener('play', () => { if (st.step === 'result') loop(); }); v.currentTime = st.from + 0.01; to('clip');
  } catch { if (me === run) { clear(); to('start', FORMAT); } }
}
async function openPhoto(file) {
  clear(); const me = run;
  try {
    const p = await createImageBitmap(file, { imageOrientation: 'from-image' }); if (me !== run) return p.close();
    Object.assign(st, { photo: p, w: p.width, h: p.height });
  } catch { if (me === run) to('start', 'Dieses Foto kann der Browser nicht öffnen.'); return; }
  st.step = 'work'; draw(true);
  try {
    await loadPose(me); if (me !== run) return;
    const c = $('#bf_canvas'), f = shot(p2c(c), st.photo, c); st.frames = [f];
    if (!f.left) throw new Error('Auf dem Foto ist kein Mensch zu erkennen. Du musst ganz und von der Seite im Bild sein.');
    st.near = M.direction(st.frames) === 1 ? 'right' : 'left'; compute(); to('edit');
  } catch (e) { if (me === run) { clear(); to('start', e.message); } }
}

// Foto für den Beweglichkeitstest: ohne KI, die drei Punkte setzt der Nutzer selbst.
async function openFlex(file) {
  clear(); const me = run;
  try { const p = await createImageBitmap(file, { imageOrientation: 'from-image' }); if (me !== run) return p.close(); Object.assign(st, { photo: p, w: p.width, h: p.height, joint: 'hip', marks: { hip: [p.width * 0.35, p.height * 0.75], knee: [p.width * 0.4, p.height * 0.45], ankle: [p.width * 0.55, p.height * 0.25] } }); to('flex'); } catch { if (me === run) to('body', 'Dieses Foto kann der Browser nicht öffnen.'); }
}
// Innenwinkel des Knies und wie weit der Oberschenkel von der Senkrechten abweicht.
const kea = () => { const { hip, knee, ankle } = st.marks; return { v: M.inner(hip, knee, ankle), tilt: Math.abs(Math.atan2(knee[0] - hip[0], hip[1] - knee[1]) * 180 / Math.PI) }; };
// Erste Lage der Punkte am Rad, grob aus dem Fahrer geschätzt. Gerechnet wird erst, wenn alle gesetzt sind.
function guess() {
  const p = st.a.points[st.at], l = st.a.points.map(x => x.ankle).filter(Boolean), mid = i => l.reduce((s, x) => s + x[i], 0) / l.length, bb = [mid(0), mid(1)], hip = p.hip || [bb[0], bb[1] - st.h * 0.4], u = Math.hypot(hip[0] - bb[0], hip[1] - bb[1]), d = st.a.dir, at = (q, x, y) => inside([q[0] + d * x * u, q[1] + y * u]);
  return { bb, rear: at(bb, -0.55, -0.02), front: at(bb, 0.75, -0.02), saddle: at(hip, 0, 0.12), nose: at(hip, 0.25, 0.13), bar: at(p.wrist || hip, 0, 0.04) };
}

// ---------- Messung ----------
const what = (title, share) => { if (st.step !== 'work') return; $('#bf_what').textContent = title; $('.bar i').style.width = `${Math.round(share * 100)}%`; $('.bar').setAttribute('aria-valuenow', Math.round(share * 100)); };
const loadPose = me => pose.load(s => { if (me === run) what('Gelenkerkennung laden', s); });
function p2c(c) { const s = Math.min(1, 960 / Math.max(st.w, st.h)); c.width = Math.round(st.w * s); c.height = Math.round(st.h * s); return c.getContext('2d', { willReadFrequently: true }); }
function shot(g, source, c, t = 0) { g.drawImage(source, 0, 0, c.width, c.height); return M.toFrame(pose.find(c), t, st.w, st.h); }
function brightness(g, c) { const d = g.getImageData(0, 0, c.width, c.height).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 97) { s += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; n++; } return s / n; }
// Zu einer Stelle springen und warten, bis das Bild wirklich da ist. Gibt die genaue Zeit des Bildes zurück, wenn der Browser sie kennt.
async function seek(v, t) {
  let time = null; const frame = v.requestVideoFrameCallback ? new Promise(r => { v.requestVideoFrameCallback((_, m) => { time = m.mediaTime; r(); }); }) : wait(30);
  const done = event(v, 'seeked', 'error', 6000); v.currentTime = t; await done; await Promise.race([frame, wait(120)]); return time;
}
// Das Video gebremst durchlaufen lassen und jedes gezeigte Bild auswerten. Springen von Bild zu Bild wäre bei vielen Videos zehnmal so langsam.
// Die Geschwindigkeit passt sich an: Fehlen Bilder, läuft es langsamer. Gibt false zurück, wenn der Browser so nicht weiterkommt.
function film(v, from, end, alive, frame) {
  if (!v.requestVideoFrameCallback) return Promise.resolve(false);
  return new Promise((done, fail) => {
    let last = -1, seen = performance.now(), rate = 0.15, n = 0;
    const stop = x => { clearInterval(watch); v.pause(); v.playbackRate = 1; done(x); }, watch = setInterval(() => {
      if (!alive()) return stop(true);
      if (v.ended) return stop(n > 0);
      if (document.hidden) { seen = performance.now(); return; }
      if (v.paused) v.play().catch(() => {}); // hält an, wenn die App neu zeichnet oder im Hintergrund war
      if (performance.now() - seen > 4000) stop(false);
    }, 250);
    const tick = (_, m) => {
      if (!alive()) return stop(true);
      const t = m.mediaTime; seen = performance.now(); if (t >= end) return stop(true);
      if (t >= from - 0.02 && t > last + 0.022) {
        try { frame(t); } catch (e) { clearInterval(watch); v.pause(); return fail(e); }
        const work = (performance.now() - seen) / 1000, want = Math.max(0.0625, Math.min(1, 0.03 / (work * 1.35 + 0.004))); rate += (want - rate) * (want < rate ? 0.5 : 0.1); if (Math.abs(v.playbackRate - rate) > 0.03) v.playbackRate = rate;
        last = t; n++; seen = performance.now();
      }
      v.requestVideoFrameCallback(tick);
    };
    v.requestVideoFrameCallback(tick); v.playbackRate = rate; v.play().catch(() => stop(false));
  });
}
async function analyse() {
  const me = ++run, v = st.video; let lock = null; pause();
  // Auf dem iPhone liefert ein Video erst Bilder, wenn es nach einem Tipp einmal kurz lief.
  try { await v.play(); v.pause(); } catch { /* geht oft auch ohne */ }
  if (me !== run) return;
  Object.assign(st, { frames: [], all: {}, one: {}, checked: false, a: null, at: 0, marks: {}, placed: new Set(), k: null, saved: '', view: setup.view, head: null, area: null, m2: null, cut: '', say: '' }); st.step = 'work'; st.error = ''; draw(true);
  try {
    navigator.wakeLock?.request('screen').then(l => { if (me === run) lock = l; else l.release(); }, () => {});
    await loadPose(me); if (me !== run) return;
    const c = $('#bf_canvas'), g = p2c(c), end = Math.min(v.duration - 0.05, st.from + st.len), step = 1 / 30, light = [], began = performance.now(), alive = () => me === run;
    const frame = t => {
      const n = st.frames.length, f = shot(g, v, c, t), s = c.width / st.w, share = (t - st.from) / (end - st.from); st.frames.push(f); if (n % 15 === 0) light.push(brightness(g, c));
      if (f.left) sketchBones(g, f, s, c.width / 260);
      what('Gelenke erkennen', share); if (n > 10 && n % 15 === 0) $('#bf_sub').textContent = `Noch etwa ${Math.ceil((performance.now() - began) / share * (1 - share) / 1000)} Sekunden. Lass die App so lange offen.`;
    };
    await seek(v, st.from).catch(() => {}); if (!alive()) return;
    if (!await film(v, st.from, end, alive, frame) && alive()) {
      let last = st.frames.at(-1)?.t ?? -1, missed = 0; // Ersatzweg: weiter von Bild zu Bild springen
      for (let want = Math.max(st.from, last + step) + step / 2; want < end; want += step) {
        let t; try { t = await seek(v, want) ?? want; missed = 0; } catch { if (++missed > 3) throw new Error('Das Video lässt sich nicht Bild für Bild lesen. Lass die App offen und versuch es noch einmal.'); continue; }
        if (!alive()) return;
        if (t > last + 0.002) { last = t; frame(t); await wait(0); }
      }
    }
    if (!alive()) return;
    const seen = st.frames.filter(f => f.left).length; if (seen < 10 || seen < st.frames.length * 0.3) throw new Error(`Im Video ist kaum ein Mensch zu erkennen. Du musst ganz und ${front() ? 'genau von vorn oder hinten' : 'von der Seite'} im Bild sein, bei gutem Licht.`);
    st.info = { light: light.reduce((a, b) => a + b, 0) / light.length, fps: st.frames.length / (st.frames[st.frames.length - 1].t - st.frames[0].t) };
    st.near = M.direction(st.frames) === 1 ? 'right' : 'left'; compute(); const b = best(); if (b >= 0) st.at = b; st.joint = front() ? 'kneeL' : 'knee';
    const enough = st.a.enough; if (enough) await seek(v, st.a.points[st.at].t + 0.004).catch(() => {}); if (me === run) to(enough ? 'edit' : 'result');
  } catch (e) { if (me === run) to('clip', e.message); } finally { lock?.release().catch(() => {}); }
}
function compute() {
  st.stale = true; if (front()) { st.a = Fr.analyse(st.frames, { view: st.view, all: st.all, one: st.one }); st.q = Fr.quality(st.a, st.frames, st.info); return; }
  st.a = M.analyse(st.frames, { near: st.near, all: st.all, one: st.one }); st.q = M.quality(st.a, st.frames, st.info); st.head = M.headOf(st.a, st.frames);
}
// Bild, in dem man die Punkte am besten prüft.
const best = () => (front() ? Fr.checkFrame : M.bottomFrame)(st.a, st.frames);

// ---------- Live-Kamera ----------
const sketchBones = (g, f, s, k) => { const at = ([x, y]) => [x * s, y * s]; if (setup.view === 'side') bones(g, f[M.direction([f]) === 1 ? 'right' : 'left'], at, k); else bones(g, Fr.sort([f], setup.view).points[0], at, k, null, Fr.BONES, Fr.NAMES); };
async function live(facing = 'environment') {
  const { delay, take } = st; clear(); Object.assign(st, { step: 'live', delay, take }); const me = run; draw(true); let cam;
  try { cam = await Live.open(facing); } catch (e) { if (me === run) { clear(); to('start', Live.reason(e)); } return; }
  if (me !== run || !el.isConnected) return cam.stop();
  cam.track.addEventListener('ended', () => { if (me === run && st.step === 'live') { clear(); to('start', 'Die Kamera wurde beendet.'); } });
  st.cam = cam; st.w = cam.video.videoWidth; st.h = cam.video.videoHeight; draw(); cam.video.play().catch(() => {});
  const say = t => { const b = $('#bf_say'); if (b && b.textContent !== t) b.textContent = t; }, alive = () => me === run && st.step === 'live'; let lock = null; navigator.wakeLock?.request('screen').then(l => { if (alive()) lock = l; else l.release(); }, () => {});
  try {
    await pose.load(s => { if (alive()) say(`Gelenkerkennung lädt … ${Math.round(s * 100)} %`); });
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), seen = [];
    while (alive()) {
      if (document.hidden) { clear(); to('start', 'Die Kamera ist aus, weil die App im Hintergrund war.'); break; }
      const v = cam.video; if (v.paused) v.play().catch(() => {}); if (v.videoWidth && v.videoWidth !== st.w) { st.w = v.videoWidth; st.h = v.videoHeight; seen.length = 0; const b = $('#bf_live'); b.style.aspectRatio = `${st.w}/${st.h}`; b.style.maxWidth = `min(100%, calc(70vh * ${(st.w / st.h).toFixed(4)}))`; }
      // Während der Aufnahme rechnet die App nicht, damit keine Bilder verloren gehen.
      if (!st.rec?.stop && v.readyState >= 2) { const k = Math.min(1, 640 / Math.max(st.w, st.h)); c.width = Math.round(st.w * k); c.height = Math.round(st.h * k); const now = performance.now() / 1000, f = shot(g, v, c, now); seen.push(f); while (seen[0].t < now - 2.5) seen.shift(); overlay(f); if (!st.counting) say(M.framed(f, st.w, st.h, setup.view) || 'Gut im Bild. Setz dich aufs Rad und starte die Aufnahme.'); rough(seen); }
      await wait(st.rec ? 200 : 30);
    }
  } catch (e) { if (alive()) { clear(); to('start', e.message); } } finally { lock?.release().catch(() => {}); }
}
function overlay(f) { const c = $('#bf_canvas'); if (!c) return; if (c.width !== st.w) { c.width = st.w; c.height = st.h; } const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (f?.left) sketchBones(g, f, 1, c.width / Math.max(1, c.getBoundingClientRect().width) * 1.1); }
// Grobe Werte der letzten Sekunden, ohne Glättung und ohne Farbe.
function rough(seen) {
  const box = $('#bf_now'), ok = seen.filter(f => f.left); if (!box) return; const row = (l, v) => `<li><span>${l}</span><b>${v}</b></li>`; if (ok.length < 5) { box.innerHTML = ''; return; }
  if (setup.view === 'side') { const dir = M.direction(ok), a = ok.map(f => M.anglesOf(f[dir === 1 ? 'right' : 'left'], dir)); box.innerHTML = row('Kleinste Kniebeugung', `${Math.round(180 - M.quantile(a.map(x => x.knee), 0.95))}°`) + row('Oberkörper', `${Math.round(M.median(a.map(x => x.trunk)))}°`); return; }
  const p = Fr.sort(ok, setup.view).points, out = s => p.map(q => Fr.kneeOut(q, s, setup.view === 'front' ? 1 : -1)).filter(x => x !== null), leg = M.quantile(p.flatMap(q => ['L', 'R'].map(s => M.dist(q['hip' + s], q['ankle' + s]))), 0.9), t = s => { const l = out(s); if (!l.length || !leg) return '–'; const v = Math.round(M.median(l) / leg * 100); return v ? `${Math.abs(v)} % ${v < 0 ? 'innen' : 'außen'}` : '0 %'; }; box.innerHTML = row('Linkes Knie', t('L')) + row('Rechtes Knie', t('R'));
}
async function rec(b) {
  const me = run, alive = () => me === run && st.step === 'live' && st.counting; if (st.counting) { st.counting = false; st.rec?.stop(); st.rec = null; $('#bf_count').textContent = ''; b.textContent = 'Aufnahme starten'; return; }
  st.counting = true; $('.error').textContent = ''; b.textContent = 'Abbrechen';
  const big = t => { const c = $('#bf_count'); if (c) c.textContent = t; }, say = t => { const x = $('#bf_say'); if (x) x.textContent = t; };
  for (let n = st.delay; n > 0; n--) { big(n); say('Gleich geht es los. Setz dich aufs Rad und tritt gleichmäßig.'); await wait(1000); if (!alive()) return; }
  let blob; try {
    const r = st.rec = st.cam.record(); overlay(null);
    for (let n = st.take; n > 0; n--) { big(`● ${n}`); say('Aufnahme läuft. Tritt ruhig weiter.'); await wait(1000); if (!alive()) return; }
    r.stop(); blob = await r.done; if (!alive()) return;
  } catch (e) { if (me === run) { st.counting = false; st.rec = null; big(''); b.textContent = 'Aufnahme starten'; $('.error').textContent = e.message || 'Die Aufnahme hat nicht geklappt.'; } return; }
  openVideo(blob);
}

// ---------- Körperfläche von vorn ----------
async function measureArea() {
  const me = run, a = st.a, alive = () => me === run && st.step === 'result' && el.isConnected && st.a === a, say = t => { st.say = t; const b = $('#bf_area_say'); if (b) b.textContent = t; };
  if (!(a.wide > a.leg * Fr.NARROW)) return say('Das sieht nicht nach einer Aufnahme von vorn aus. Die Fläche lässt sich so nicht messen.');
  pause(); st.busy = true; extra(); const home = st.at, c = document.createElement('canvas'), g = p2c(c), inTurns = a.turns.flatMap(t => t.idx).sort((x, y) => x - y), idx = inTurns.length ? inTurns : a.points.map((_, i) => i), N = 15, shares = [], bad = []; let cut = '';
  try {
    say('Erkennung lädt …'); await pose.loadShape(s => { if (alive()) say(`Erkennung lädt … ${Math.round(s * 100)} %`); });
    for (let n = 0; n < N && alive(); n++) {
      const i = idx[Math.floor((n + 0.5) / N * idx.length)], p = a.points[i], pts = ['shoulderL', 'shoulderR', 'hipL', 'hipR', 'kneeL', 'kneeR'].map(k => p[k]).filter(Boolean).map(q => [q[0] / st.w, q[1] / st.h]);
      try { await seek(st.video, p.t + 0.004); } catch { continue; } if (!alive()) break; g.drawImage(st.video, 0, 0, c.width, c.height);
      const r = pose.shape(c, pts, n === N >> 1 || !cut ? (m, w, h) => { cut = tint(c, m, w, h); } : null); if (r && Fr.fits(r.inside, pts.length)) shares.push(r.share); else bad.push(i); say(`Umriss suchen … ${n + 1} von ${N}`); await wait(0);
    }
    if (!alive()) return; const got = Fr.area(shares); if (!got || bad.length > N / 2) throw new Error('Dein Umriss war nicht sicher zu erkennen. Ein ruhiger Hintergrund und mehr Licht helfen. Die anderen Werte gelten weiter.');
    if (got.spread > 15) throw new Error('Der Umriss schwankt von Bild zu Bild zu stark. Ein ruhiger Hintergrund hilft. Die anderen Werte gelten weiter.');
    st.area = got; st.cut = cut; st.say = '';
  } catch (e) { st.say = e.message || 'Das hat nicht geklappt.'; } finally { pose.closeShape(); if (me === run) { st.busy = false; if (st.step === 'result') { extra(); if (st.a === a) show(home); } } }
}
function tint(c, mask, w, h) {
  const m = Object.assign(document.createElement('canvas'), { width: w, height: h }), q = m.getContext('2d'), d = q.createImageData(w, h); mask.forEach((v, i) => { if (v > 0.5) d.data.set([255, 79, 216, 130], i * 4); }); q.putImageData(d, 0, 0);
  const o = document.createElement('canvas'), k = 480 / Math.max(c.width, c.height); o.width = c.width * k; o.height = c.height * k; const g = o.getContext('2d'); g.drawImage(c, 0, 0, o.width, o.height); g.drawImage(m, 0, 0, o.width, o.height); return o.toDataURL('image/jpeg', 0.8);
}

// ---------- Zeichnen ----------
const LINE = '#5cc8ff', ANGLE = '#ff4fd8'; // Skelett hellblau, Winkel pink: hebt sich von Haut, dunkler Hose und hellem Hintergrund ab und ist keine Farbe der Bewertung
function bones(g, p, at, k, pick, pairs = BONES, names = Object.keys(M.POINTS)) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [w, c] of [[4.5, 'rgba(0,0,0,.55)'], [2.2, LINE]]) { g.lineWidth = w * k; g.strokeStyle = c; for (const [a, b] of pairs) if (p[a] && p[b]) { g.beginPath(); g.moveTo(...at(p[a])); g.lineTo(...at(p[b])); g.stroke(); } }
  for (const n of names) if (p[n]) { const [x, y] = at(p[n]); g.beginPath(); g.arc(x, y, (n === pick ? 5 : 3) * k, 0, 7); g.fillStyle = n === pick ? '#ffb547' : '#fff'; g.fill(); g.lineWidth = k; g.strokeStyle = 'rgba(0,0,0,.7)'; g.stroke(); }
}
// Im Fenster zum Prüfen nur der Ausschnitt mit dem Fahrer, damit man die Punkte genau trifft.
function crop() {
  const l = names().map(n => st.a.points[st.at][n]).filter(Boolean), xs = l.map(p => p[0]), ys = l.map(p => p[1]), pad = Math.max(st.h, st.w) * 0.06, x = Math.max(0, Math.min(...xs) - pad), y = Math.max(0, Math.min(...ys) - pad);
  return { x, y, w: Math.min(st.w, Math.max(...xs) + pad) - x, h: Math.min(st.h, Math.max(...ys) + pad) - y };
}
let area = null; // Ausschnitt beim Prüfen, bleibt während des Verschiebens gleich
function paint() {
  const c = $('#bf_canvas'); if (!c || !(EDIT.includes(st.step) || st.a && st.step === 'result')) return;
  const box = c.getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1); if (!box.width) return;
  if (c.width !== Math.round(box.width * dpr)) { c.width = Math.round(box.width * dpr); c.height = Math.round(box.height * dpr); }
  const g = c.getContext('2d'), p = { ...pts() }, edit = EDIT.includes(st.step), v = edit ? area ??= st.step === 'edit' ? crop() : { x: 0, y: 0, w: st.w, h: st.h } : { x: 0, y: 0, w: st.w, h: st.h }, s = c.width / v.w, at = q => [(q[0] - v.x) * s, (q[1] - v.y) * s], src = st.photo || st.video;
  g.clearRect(0, 0, c.width, c.height); if (st.moving) p[st.joint] = st.moving.now;
  if (edit || st.photo) g.drawImage(src, v.x, v.y, v.w, v.h, 0, 0, c.width, c.height);
  if (st.step === 'bike') bones(g, p, at, dpr * 1.1, st.joint, FRAME, Object.keys(SPOTS)); else if (st.step === 'flex') { bones(g, p, at, dpr * 1.1, st.joint, [['hip', 'knee'], ['knee', 'ankle']], Object.keys(LEG)); keaText(); } else if (st.step === 'bar') bones(g, p, at, dpr * 1.1, st.joint, [['barL', 'barR']], ['barL', 'barR']); else { if (front() && !edit) paths(g, at, dpr); bones(g, p, at, dpr * 1.1, edit ? st.joint : null, pairs(), names()); }
  if (edit) { if (st.moving) loupe(g, c, src, p, dpr); return; }
  if (front()) offsets(g, p, at, dpr); else arcs(g, p, at, dpr);
  const now = st.a.angles[st.at]; el.querySelectorAll('[data-now]').forEach(b => { b.textContent = deg(now[b.dataset.now]); });
  const r = $('[data-range=at]'); if (r && document.activeElement !== r) r.value = st.at; else if (r && st.playing) r.value = st.at;
  const line = (id, x) => { const l = $(id); if (l) l.setAttribute('d', x === null ? '' : `M${x.toFixed(1)} 8V${H - B}`); }, ph = st.a.phase[st.at], [a, b] = st.a.points.length > 1 ? span() : [0, 1];
  line('#bf_turn', ph === null || ph === undefined ? null : X0 + ((ph % 360) + 360) % 360 / 360 * (X1 - X0)); line('#bf_time', X0 + (p.t - a) / (b - a) * (X1 - X0));
}
// Von vorn und hinten: Weg beider Knie über alle Umdrehungen, darüber der Abstand zur Linie Hüfte–Knöchel.
function paths(g, at, dpr) {
  g.lineWidth = 1.5 * dpr; g.strokeStyle = 'rgba(255,79,216,.45)'; for (const n of ['kneeL', 'kneeR']) { g.beginPath(); let pen = false; for (const t of st.a.turns) for (const i of t.idx) { const q = st.a.points[i][n]; if (!q) { pen = false; continue; } if (pen) g.lineTo(...at(q)); else g.moveTo(...at(q)); pen = true; } g.stroke(); }
}
function offsets(g, p, at, dpr) {
  const way = st.view === 'front' ? 1 : -1; for (const [s, l] of [['L', 'Links'], ['R', 'Rechts']]) {
    const h = p['hip' + s], k = p['knee' + s], a = p['ankle' + s], v = Fr.kneeOut(p, s, way); if (v === null || !st.a.leg) continue; const on = [h[0] + (a[0] - h[0]) * (k[1] - h[1]) / (a[1] - h[1]), k[1]];
    g.setLineDash([6 * dpr, 5 * dpr]); g.lineWidth = 2 * dpr; g.strokeStyle = ANGLE; g.beginPath(); g.moveTo(...at(h)); g.lineTo(...at(a)); g.stroke(); g.setLineDash([]); g.lineWidth = 3.5 * dpr; g.beginPath(); g.moveTo(...at(on)); g.lineTo(...at(k)); g.stroke();
    const r = Math.round(v / st.a.leg * 100), t = `${l} ${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)} %`, px = 13 * dpr, right = (s === 'L') === (way === 1), [x, y] = at(k); g.font = `700 ${px}px Inter, system-ui, sans-serif`; const w = g.measureText(t).width + 8 * dpr, bx = Math.max(2, Math.min(g.canvas.width - w - 2, right ? x + 12 * dpr : x - 12 * dpr - w)); g.fillStyle = 'rgba(0,0,0,.72)'; g.fillRect(bx, y - px, w, px + 7 * dpr); g.fillStyle = '#ff9be9'; g.fillText(t, bx + 4 * dpr, y + 1 * dpr);
  }
}
// Alle zuverlässigen Winkel als pinke Fläche mit Wert, der gewählte größer und mit Namen. Fuß und Sprunggelenk nur, wenn gewählt.
function arcs(g, p, at, dpr) {
  const now = st.a.angles[st.at], size = Math.max(14, Math.min(34, g.canvas.width / dpr * 0.05)) * dpr, used = [], keys = Object.keys(M.ANGLES).filter(k => now[k] !== null && (k === st.sel || st.every && !M.ANGLES[k].weak)).sort((a, b) => (a === st.sel) - (b === st.sel)), show = keys.map(k => {
    const { needs } = M.ANGLES[k], flat = needs.length === 2, m = at(p[flat ? needs[0] : needs[1]]), e1 = flat ? [m[0] + st.a.dir * 100, m[1]] : at(p[needs[0]]), e2 = at(p[needs[needs.length - 1]]), w = q => Math.atan2(q[1] - m[1], q[0] - m[0]), from = w(e1), big = k === st.sel, r = size * (big ? 1.35 : 1) * (k === 'trunk' ? 1.6 : 1); let d = w(e2) - from; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    g.beginPath(); g.moveTo(...m); g.arc(...m, r, from, from + d, d < 0); g.closePath(); g.fillStyle = big ? 'rgba(255,79,216,.5)' : 'rgba(255,79,216,.28)'; g.fill();
    if (flat) { g.setLineDash([5 * dpr, 4 * dpr]); g.beginPath(); g.moveTo(...m); g.lineTo(m[0] + st.a.dir * r * 1.5, m[1]); g.lineWidth = 2 * dpr; g.strokeStyle = ANGLE; g.stroke(); g.setLineDash([]); }
    for (const [l, c] of [[big ? 6 : 4.5, 'rgba(0,0,0,.6)'], [big ? 3.5 : 2.5, ANGLE]]) { g.beginPath(); g.arc(...m, r, from, from + d, d < 0); g.lineWidth = l * dpr; g.strokeStyle = c; g.stroke(); }
    return { k, m, mid: from + d / 2, r, big };
  });
  for (const { k, m, mid, r, big } of show.reverse()) { // der gewählte bekommt zuerst Platz, die anderen weichen aus
    const px = (big ? 15 : 12) * dpr, t = big ? `${M.ANGLES[k].label} ${deg(now[k])}` : deg(now[k]); g.font = `700 ${px}px Inter, system-ui, sans-serif`; const tw = g.measureText(t).width + 8 * dpr, th = px + 7 * dpr, c = Math.cos(mid), q = Math.sin(mid); let box;
    for (let n = 0, far = r + 5 * dpr; n < 12; n++, far += 7 * dpr) { box = [Math.max(2, Math.min(g.canvas.width - tw - 2, m[0] + c * (far + tw / 2) - tw / 2)), Math.max(2, Math.min(g.canvas.height - th - 2, m[1] + q * (far + th / 2) - th / 2))]; if (!used.some(u => box[0] < u[0] + u[2] && u[0] < box[0] + tw && box[1] < u[1] + u[3] && u[1] < box[1] + th)) break; }
    used.push([...box, tw, th]); g.fillStyle = 'rgba(0,0,0,.72)'; g.fillRect(...box, tw, th); g.fillStyle = big ? '#fff' : '#ff9be9'; g.fillText(t, box[0] + 4 * dpr, box[1] + th - 6 * dpr);
  }
}
function keaText() { const b = $('#bf_kea'); if (b) b.textContent = st.placed.size === 3 ? `${Math.round(kea().v)}°` : '–'; }
// Vergrößerung in der Ecke gegenüber, weil der Finger den Punkt verdeckt.
function loupe(g, c, src, p, dpr) {
  const [x, y] = p[st.joint], r = 58 * dpr, s = c.width / area.w * 2.2, cx = (x - area.x) / area.w > 0.5 ? r + 8 * dpr : c.width - r - 8 * dpr, cy = r + 8 * dpr;
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip(); g.fillStyle = '#000'; g.fillRect(cx - r, cy - r, 2 * r, 2 * r); g.drawImage(src, cx - x * s, cy - y * s, st.w * s, st.h * s); g.restore();
  g.lineWidth = 2 * dpr; g.strokeStyle = '#fff'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); g.strokeStyle = '#ffb547'; g.lineWidth = 1.5 * dpr; g.beginPath(); g.moveTo(cx - 12 * dpr, cy); g.lineTo(cx + 12 * dpr, cy); g.moveTo(cx, cy - 12 * dpr); g.lineTo(cx, cy + 12 * dpr); g.stroke();
}
addEventListener('resize', () => { if (el?.isConnected) paint(); });

// ---------- Abspielen ----------
function pause() { if (!st) return; st.playing = false; st.video?.pause(); const b = el && $('[data-bf=play]'); if (b) { b.innerHTML = PLAY; b.setAttribute('aria-label', 'Abspielen'); } }
function nearest(t) { const p = st.a.points; let a = 0, b = p.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (p[m].t <= t + 0.004) a = m; else b = m - 1; } return a; }
function loop() {
  const v = st.video, me = run, tick = (_, m) => {
    if (!st.playing || me !== run || st.step !== 'result') return;
    const t = m?.mediaTime ?? v.currentTime, [a, b] = span(); if (t >= b || v.ended) { v.currentTime = a; if (v.paused) v.play().catch(pause); }
    st.at = nearest(t); paint(); next();
  }, next = () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(() => tick()));
  next();
}
async function show(i) {
  st.at = Math.max(0, Math.min(st.a.points.length - 1, i)); const me = run, at = st.at; area = null;
  if (st.video) await seek(st.video, st.a.points[at].t + 0.004).catch(() => {});
  if (me === run && at === st.at) { if (st.step === 'edit') draw(); else paint(); }
}

// ---------- Gelenkpunkte korrigieren ----------
const spot = e => { const b = $('#bf_canvas').getBoundingClientRect(); return [area.x + (e.clientX - b.left) / b.width * area.w, area.y + (e.clientY - b.top) / b.height * area.h, area.w / b.width]; };
function grab(e) {
  if (!EDIT.includes(st.step) || e.target.id !== 'bf_canvas' || !e.isPrimary) return;
  const [x, y, k] = spot(e), p = pts(), near = Object.keys(defs()).filter(n => p[n]).map(n => [n, Math.hypot(p[n][0] - x, p[n][1] - y)]).sort((a, b) => a[1] - b[1])[0];
  if (!near || near[1] > 40 * k) return;
  e.preventDefault(); e.target.setPointerCapture?.(e.pointerId); st.joint = near[0]; const r = $(`[name=bf_joint][value=${st.joint}]`); if (r) r.checked = true; $('#bf_hint').innerHTML = hint();
  st.moving = { from: [x, y], start: p[st.joint], now: p[st.joint] }; paint(); // der Punkt springt nicht unter den Finger, er folgt nur der Bewegung
}
const inside = ([x, y]) => [Math.max(0, Math.min(st.w, x)), Math.max(0, Math.min(st.h, y))];
function move(e) { const m = st?.moving; if (!m || !e.isPrimary) return; const [x, y] = spot(e); m.now = inside([m.start[0] + x - m.from[0], m.start[1] + y - m.from[1]]); paint(); }
function drop(e) { const m = st?.moving; if (!m || !e.isPrimary) return; st.moving = null; if (m.now !== m.start) place(m.now); else paint(); }
function nudge(dx, dy) { const p = pts()[st.joint], k = area.w / $('#bf_canvas').getBoundingClientRect().width; if (p) place(inside([p[0] + dx * k, p[1] + dy * k])); }
function place(to) {
  if (st.step !== 'edit') { st.marks[st.joint] = to; st.placed.add(st.joint); if (st.step === 'bike') st.k = null; $('#bf_left').textContent = left(); $('.error').textContent = ''; return paint(); }
  const n = st.joint, b = st.a.points[st.at].base, o = !st.only && st.a.points.length > 1 && b[n] ? front() ? [to[0] - b[n][0], to[1] - b[n][1]] : M.toLocal(b, n, [to[0] - b[n][0], to[1] - b[n][1]]) : null;
  if (o) { st.all[n] = o; if (st.one[st.at]) delete st.one[st.at][n]; } else (st.one[st.at] ??= {})[n] = to;
  compute(); paint();
}

const act = {
  live: () => live(), flip: () => live(st.cam?.facing === 'user' ? 'environment' : 'user'), rec, area: measureArea,
  async bar() { pause(); if (!st.marks.barL) { const p = st.a.points[st.at], y = (p.wristL?.[1] ?? st.h * 0.5), s = st.view === 'front' ? 1 : -1, x = st.w / 2; st.marks = { barL: inside([p.wristL?.[0] ?? x + s * st.w * 0.15, y]), barR: inside([p.wristR?.[0] ?? x - s * st.w * 0.15, p.wristR?.[1] ?? y]) }; } st.joint = 'barL'; await seek(st.video, st.a.points[st.at].t + 0.004).catch(() => {}); to('bar'); },
  calcbar() {
    const say = t => { $('.error').textContent = t; }, mm = number('#bf_base'); if (st.placed.size < 2) return say(left()); if (!(mm >= 200 && mm <= 900)) return say('Der Abstand liegt meist zwischen 300 und 800 mm.');
    const v = Fr.squareMeters(st.area.share, st.w, st.h, st.marks, mm); if (!(v > 0.05 && v < 1.2)) return say('Damit kommt keine sinnvolle Fläche heraus. Prüfe die Punkte und den Abstand.'); st.m2 = v; st.wide = mm; st.stale = true; to('result');
  },
  log: () => to('log'), body: () => { if (st.step === 'flex') clear(); to('body'); }, sizes: () => to('sizes'), back: () => to(st.a ? 'result' : 'start'),
  async reload(b) { b.disabled = true; await Log.load(); if (st.step === 'result') extra(); else draw(); },
  async marks() { pause(); if (!st.marks.bb) st.marks = guess(); st.joint = 'rear'; await seek(st.video, st.a.points[st.at].t + 0.004).catch(() => {}); to('bike'); },
  calc() {
    const say = t => { $('.error').textContent = t; }, base = number('#bf_base'); if (st.placed.size < Object.keys(SPOTS).length) return say(left());
    if (!(base >= 800 && base <= 1400)) return say('Der Radstand liegt meist zwischen 950 und 1100 mm.'); const m = A.measure(st.marks, base); if (!m) return say('Die beiden Achsen liegen zu nah beieinander. Prüfe die Punkte.');
    st.k = m.mmPerPixel; st.sizes = { ...sizes(), ...m.sizes }; to('sizes');
  },
  savesizes(b) { let s; try { s = Log.readSizes(el); } catch (e) { $('.error').textContent = e.message; return; } const done = () => { st.sizes = s; if (st.saved) st.stale = true; F.toast('Radmaße übernommen'); to(st.a ? 'result' : 'start'); }; return bikeOf() ? store(b, { action: 'bike', bike: setup.bike, sizes: s }, done) : done(); },
  savefit(b) { const f = { ...(front() ? frontFit() : { ...current(), stats: shrink() }), turns: st.a.turns.length, cadence: st.a.cadence, note: $('#bf_note').value }; delete f.checked; return store(b, { action: 'save', id: st.saved, fit: f }, () => { st.saved = Log.db.data.saved || ''; st.stale = false; extra(); F.toast('Messung gespeichert'); }); },
  delfit(b) { if (sure(b, 'Wirklich löschen?')) return store(b, { action: 'delete', id: b.dataset.id }, () => { if (st.saved === b.dataset.id) st.saved = ''; draw(); F.toast('Gelöscht'); }); },
  stopstore(b) { if (sure(b, 'Wirklich alles löschen?')) return store(b, { action: 'stop' }, () => { st.saved = ''; st.sizes = null; draw(); F.toast('Alles aus dem BikeFit Lab gelöscht'); }); },
  saveflex(b) { if (st.placed.size < 3) { $('.error').textContent = left(); return; } const { v, tilt } = kea(); if (tilt > 10) { $('.error').textContent = `Der Oberschenkel steht ${Math.round(tilt)}° schräg. Für einen vergleichbaren Wert muss er senkrecht sein. Prüfe die Punkte oder mach ein neues Foto.`; return; } return store(b, { action: 'body', test: 'kea', value: Math.round(v) }, () => { clear(); to('body'); F.toast('Wert gespeichert'); }); },
  savefloor(b) { const v = number('#bf_floor'); if (v === null || Number.isNaN(v)) { $('.error').textContent = 'Finger zum Boden: Bitte eine Zahl eintragen.'; $('.error').scrollIntoView({ block: 'center' }); return; } return store(b, { action: 'body', test: 'floor', value: v }, () => { to('body'); F.toast('Wert gespeichert'); }); },
  saveleg(b) { const v = number('#bf_leg'); return store(b, { action: 'body', leg: v !== null && Number.isNaN(v) ? -1 : v }, () => { to('body'); F.toast('Beinlänge gespeichert'); }); },
  deltest: b => store(b, { action: 'body', test: b.dataset.test, date: b.dataset.date, value: null }, () => { to('body'); F.toast('Gelöscht'); }),
  restart: () => { if (st.area) lastArea = { share: st.area.share }; clear(); to('start'); }, analyse, stop: () => { run++; if (st.photo) { clear(); to('start'); } else to('clip'); },
  play() { if (st.busy) return; if (st.playing) return pause(); const v = st.video, [a, b] = span(); st.playing = true; v.playbackRate = st.speed; if (v.currentTime < a || v.currentTime >= b - 0.05) v.currentTime = a; v.play().catch(() => { pause(); F.toast('Das Video lässt sich gerade nicht abspielen.'); }); const p = $('[data-bf=play]'); p.innerHTML = PAUSE; p.setAttribute('aria-label', 'Anhalten'); },
  prev: () => { if (!st.busy) { pause(); return show(st.at - 1); } }, next: () => { if (!st.busy) { pause(); return show(st.at + 1); } },
  async edit() { pause(); area = null; const i = !st.checked && st.a.enough ? best() : -1; if (i >= 0) st.at = i; if (!(front() ? V.joints(st.view) : JOINTS)[st.joint]) st.joint = front() ? 'kneeL' : 'knee'; if (st.video) await seek(st.video, st.a.points[st.at].t + 0.004).catch(() => {}); to('edit'); },
  checked: () => { st.checked = true; to('result'); }, later: () => to('result'),
  undo: () => { st.all = {}; st.one = {}; compute(); paint(); F.toast('Wieder so, wie die KI sie gesetzt hat'); },
  nudge: b => nudge(...b.dataset.d.split(',').map(Number)),
  angle(b) { st.sel = b.dataset.k; el.querySelectorAll('[data-bf=angle]').forEach(x => x.setAttribute('aria-pressed', x === b)); angleCard(); paint(); },
  side() { pause(); st.near = st.near === 'left' ? 'right' : 'left'; Object.assign(st, { all: {}, one: {}, checked: false, saved: '' }); compute(); st.at = Math.min(st.at, st.a.points.length - 1); draw(); F.toast(`Jetzt ${st.near === 'left' ? 'linke' : 'rechte'} Seite`); },
};
