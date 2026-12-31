// BikeFit Lab (seit 1.41): Fahrer von der Seite filmen, Gelenke auf dem Gerät erkennen, Winkel im Treten messen.
// Video, Bilder und Messwerte bleiben im Arbeitsspeicher und werden nirgends gespeichert oder gesendet.
import * as M from './motion.js';
import * as pose from './pose.js';
import { MARGIN, NOTES, RANGES, SOURCES, rate } from './refs.js';

const TYPES = { road: 'Rennrad', tri: 'Triathlon / Zeitfahren', gravel: 'Gravel' };
const GRIPS = { road: { hoods: 'Bremsgriffe', tops: 'Oberlenker', drops: 'Unterlenker' }, tri: { aero: 'Aeroposition', base: 'Basislenker' }, gravel: { hoods: 'Bremsgriffe', tops: 'Oberlenker', drops: 'Unterlenker' } };
const JOINTS = {
  hip: ['Hüfte', 'auf den seitlichen Knochen am Oberschenkel (Rollhügel). Er bewegt sich beim Treten kaum.'], knee: ['Knie', 'seitlich auf den Gelenkspalt, etwa in die Mitte des Knies von vorn nach hinten.'], ankle: ['Knöchel', 'auf den Außenknöchel.'], shoulder: ['Schulter', 'auf die Mitte des Schultergelenks.'],
  elbow: ['Ellenbogen', 'seitlich auf das Gelenk.'], wrist: ['Handgelenk', 'auf die Mitte des Gelenks.'], heel: ['Ferse', 'hinten an die Schuhsohle.'], toe: ['Fußspitze', 'vorn an die Schuhsohle.'],
};
const BONES = [['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'toe'], ['toe', 'ankle']];
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
const FORMAT = 'Dieses Video kann der Browser nicht öffnen. Beim iPhone hilft: Einstellungen, Kamera, Formate, „Maximale Kompatibilität“. Nimm es danach neu auf.';

let F, el, ready, st, run = 0;
const setup = { bike: '', type: 'road', grip: 'hoods', effort: 'mix' };
const fresh = () => ({ step: 'start', error: '', url: null, video: null, photo: null, w: 0, h: 0, from: 0, len: 10, frames: [], info: {}, near: 'right', all: {}, one: {}, checked: false, a: null, q: null, at: 0, sel: 'knee', joint: 'knee', only: false, speed: 0.5, playing: false, moving: null });
const $ = s => el.querySelector(s), deg = v => (v === null || v === undefined ? '–' : `${Math.round(v)}°`), wait = ms => new Promise(r => setTimeout(r, ms));
const clock = s => `${F.num(s, 1)} s`;

export function init(f) {
  F = f; st = fresh(); el = document.createElement('div'); el.className = 'bf';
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
  if (!box) { if (st.step === 'work') { if (st.photo) clear(); else { run++; st.step = 'clip'; } st.error = 'Die Messung wurde angehalten, weil du die Seite verlassen hast.'; draw(); } pause(); return; }
  if (el.firstChild) { box.append(el); if (st.playing) st.video.play().catch(pause); return paint(); }
  await ready; if (box.isConnected) { box.append(el); draw(); }
}
export function reset() { clear(); if (el) el.replaceChildren(); pose.close(); }
function clear() {
  run++; pause(); if (st?.video) { st.video.removeAttribute('src'); st.video.load(); } if (st?.url) URL.revokeObjectURL(st.url); st?.photo?.close?.(); st = fresh();
}

// ---------- Schritte ----------
const seg = (key, options, value, label) => `<fieldset><legend>${label}</legend><div class="seg">${Object.entries(options).map(([k, l]) => `<label><input type="radio" name="bf_${key}" value="${k}" ${k === value ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>`;
const chips = (key, options, value, label) => `<fieldset><legend>${label}</legend><div class="chips">${options.map(([k, l]) => `<label class="chip names"><input type="radio" name="bf_${key}" value="${F.esc(k)}" ${k === value ? 'checked' : ''}>${F.esc(l)}</label>`).join('')}</div></fieldset>`;
const error = () => `<p class="error" role="alert">${F.esc(st.error)}</p>`;
const pages = {
  start() {
    const bikes = F.S.data?.bikes || [];
    return F.card(`<div class="stack" style="gap:18px"><div><h2>Sitzposition messen</h2><p class="soft small">Die App erkennt deine Gelenke im Video und misst die Winkel, während du trittst. Alles passiert auf diesem Gerät.</p></div>
      ${bikes.length ? chips('bike', [...bikes.map(b => [b.id, b.name]), ['', 'Anderes Rad']], setup.bike, 'Dein Rad') : '<p class="soft small">Tipp: Unter „Meine Räder“ kannst du deine Räder anlegen und hier auswählen.</p>'}
      ${chips('type', Object.entries(TYPES), setup.type, 'Radtyp')}${chips('grip', Object.entries(GRIPS[setup.type]), setup.grip, 'Griffposition im Video')}
      ${seg('effort', Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, r.label])), setup.effort, 'Wie anstrengend fährst du im Video?')}</div>`)
      + F.card(`<details open><summary>So filmst du richtig</summary>${SKETCH}<ol><li>Rad auf die Rolle stellen, Vorder- und Hinterrad gleich hoch.</li><li>Kamera genau seitlich, etwa 3 Meter entfernt, auf Höhe des Sattels oder etwas darunter. Handy fest hinstellen und gerade ausrichten, am besten quer.</li><li>Rad und Körper ganz im Bild, nichts darf das Bein auf der Kameraseite verdecken.</li><li>Viel Licht, enge Kleidung, die sich vom Hintergrund abhebt. Radschuhe an.</li><li>Mindestens 2 Minuten einfahren, dann 15 bis 20 Sekunden gleichmäßig treten und filmen. Normal filmen, nicht in Zeitlupe.</li></ol></details>`)
      + F.card(`<div class="stack"><h2>Video oder Foto</h2><label class="btn main file">Video aufnehmen<input type="file" data-file="video" accept="video/*" capture="environment"></label><label class="btn file">Video auswählen<input type="file" data-file="video" accept="video/*"></label><label class="btn file">Nur ein Foto prüfen<input type="file" data-file="photo" accept="image/*"></label>${error()}<p class="soft small">Video und Messwerte verlassen dein Gerät nicht und werden nicht gespeichert. Wenn du die App schließt, sind sie weg. Ein Foto zeigt nur einen Augenblick und bekommt keine Bewertung.</p><p class="soft small">Beim ersten Mal lädt die App rund 21 MB für die Erkennung, am besten im WLAN.</p></div>`);
  },
  clip() {
    const d = st.video.duration, small = Math.min(st.w, st.h) < 480;
    return F.card(`<div class="stack"><h2>Abschnitt wählen</h2>${screen(false)}
      ${d > 5.5 ? `<label class="field"><span class="bf-now"><span>Beginn</span><span class="soft" id="bf_from">${clock(st.from)}</span></span><input type="range" data-range="from" min="0" max="${Math.max(0, d - 4)}" step="0.1" value="${st.from}"></label>${seg('len', { 5: '5 s', 10: '10 s', 20: '20 s' }, String(st.len), 'Länge')}` : ''}
      <p class="soft small">Wähle eine Stelle, an der du gleichmäßig trittst. Je länger, desto genauer, aber die Messung dauert länger.</p>${d < 3 ? '<p class="banner">Das Video ist sehr kurz. Für eine Auswertung braucht es mindestens drei ganze Umdrehungen.</p>' : ''}${small ? '<p class="banner">Das Video hat eine niedrige Auflösung. Die Messung wird dadurch ungenauer.</p>' : ''}
      ${error()}<button class="btn main" data-bf="analyse">Messung starten</button><button class="btn" data-bf="restart">Anderes Video</button></div>`);
  },
  work: () => F.card(`<div class="stack"><h2 id="bf_what">Einen Moment …</h2><div class="bar" role="progressbar" aria-label="Fortschritt" aria-valuemin="0" aria-valuemax="100"><i style="width:0"></i></div><p class="soft small" id="bf_sub">Lass die App so lange offen.</p><div class="bf-view" ${ratio()}><canvas id="bf_canvas"></canvas></div><button class="btn" data-bf="stop">Abbrechen</button></div>`),
  edit() {
    const p = st.a.points[st.at], missing = Object.keys(JOINTS).filter(k => !p[k]), many = st.a.points.length > 1;
    return F.card(`<div class="stack"><h2>Gelenkpunkte prüfen</h2><p>Ziehe jeden Punkt an die richtige Stelle. Das ist wichtig: Die KI setzt Hüfte und Knie oft etwas daneben, beim Knie macht das schnell 10° aus.</p>
      <div class="bf-view edit" ${ratio(crop())}><canvas id="bf_canvas" tabindex="0" role="img" aria-label="Bild mit Gelenkpunkten. Mit den Pfeiltasten verschiebst du den gewählten Punkt."></canvas></div>
      ${chips('joint', Object.entries(JOINTS).map(([k, [l]]) => [k, l]), st.joint, 'Punkt')}<p class="small" id="bf_hint">${hint()}</p>
      <div class="bf-nudge" role="group" aria-label="Punkt fein verschieben"><button data-bf="nudge" data-d="-1,0" aria-label="Nach links">←</button><button data-bf="nudge" data-d="1,0" aria-label="Nach rechts">→</button><button data-bf="nudge" data-d="0,-1" aria-label="Nach oben">↑</button><button data-bf="nudge" data-d="0,1" aria-label="Nach unten">↓</button></div>
      ${many ? seg('only', { 0: 'In allen Bildern', 1: 'Nur in diesem Bild' }, st.only ? '1' : '0', 'Änderung gilt') : ''}
      ${missing.length ? `<p class="banner">Hier nicht erkannt: ${missing.map(k => JOINTS[k][0]).join(', ')}.</p>` : ''}
      ${many ? '<div class="pair"><button class="btn" data-bf="prev">Bild zurück</button><button class="btn" data-bf="next">Bild vor</button></div>' : ''}
      <button class="btn main" data-bf="checked">Punkte stimmen</button><button class="btn" data-bf="undo">Korrekturen zurücksetzen</button>${st.checked || !many ? '' : '<button class="btn" data-bf="later">Ohne Prüfung weiter</button>'}</div>`);
  },
  result() {
    const { a, q } = st, many = a.points.length > 1, bike = (F.S.data?.bikes || []).find(b => b.id === setup.bike), name = [bike?.name, TYPES[setup.type], GRIPS[setup.type][setup.grip], st.near === 'left' ? 'linke Seite' : 'rechte Seite'].filter(Boolean).join(' · ');
    const top = F.card(`<div class="stack"><div><h2>${many ? 'Messung im Treten' : 'Foto (nur ein Augenblick)'}</h2><p class="soft small names">${F.esc(name)}</p></div>${screen(true)}
      ${many ? `<div class="bf-play"><button data-bf="play" aria-label="Abspielen">${PLAY}</button><button data-bf="prev" aria-label="Bild zurück"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14l-9-7zM6 5h2v14H6z"/></svg></button><button data-bf="next" aria-label="Bild vor"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l9-7zM16 5h2v14h-2z"/></svg></button><input type="range" data-range="at" min="0" max="${a.points.length - 1}" step="1" value="${st.at}" aria-label="Stelle im Video"></div>${seg('speed', { '0.25': '¼', '0.5': '½', '1.0': 'Normal' }, st.speed.toFixed(2).replace(/0$/, ''), 'Geschwindigkeit')}` : ''}
      <button class="btn" data-bf="edit">Gelenkpunkte korrigieren</button></div>`);
    const side = `<button class="btn" data-bf="side">Andere Körperseite messen</button><button class="btn" data-bf="restart">Neue Messung</button>`;
    return `<div class="col">${top}${many ? F.card(`<h2>Messqualität: ${{ good: 'gut', warn: 'eingeschränkt', bad: 'reicht nicht aus' }[q.level]}</h2><ul class="bf-q" style="margin-top:12px">${q.list.map(x => `<li><i class="bf-dot ${x.level}"></i><span class="small">${x.text}</span></li>`).join('')}</ul>${a.cadence ? `<p class="soft small" style="margin-top:12px">Trittfrequenz etwa ${Math.round(a.cadence)} pro Minute.${Object.keys(st.one).length || Object.keys(st.all).length ? ' Gelenkpunkte von Hand korrigiert.' : ''}</p>` : ''}`) : ''}</div>
      <div class="col">${many ? kneeCard() : F.card('<h2>Keine Bewertung</h2><p class="soft small">Im Stand gemessene Winkel lassen sich nicht auf das Treten übertragen. Nimm für eine Bewertung ein Video auf.</p>')}
      ${F.card(`<h2>Alle Winkel</h2><p class="soft small">Rechts der Wert im gezeigten Bild. Tippe auf einen Winkel für Erklärung und Verlauf.</p><ul class="bf-list" style="margin:10px -12px 0">${Object.entries(M.ANGLES).map(([k, g]) => { const s = a.stats[k]; return `<li><button data-bf="angle" data-k="${k}" aria-pressed="${k === st.sel}"><span>${g.label}${g.weak ? ' <span class="pill">unzuverlässig</span>' : ''}</span><b data-now="${k}">–</b>${s ? `<small>kleinster ${deg(s.min)}, größter ${deg(s.max)}, Schnitt ${deg(s.mean)}, Umfang ${deg(s.range)}</small>` : many ? '<small>Zu wenige sichere Bilder für eine Auswertung.</small>' : ''}</button></li>`; }).join('')}</ul>`)}
      ${F.card('<div id="bf_angle"></div>')}
      ${F.card(`<details><summary>Grenzen und Quellen</summary><div class="stack small"><p>Eine Kamera von der Seite sieht nur zwei Dimensionen. Nicht messbar sind damit: Knie nach innen oder außen, Unterschiede zwischen links und rechts, Beckenkippung, Rücken und Nacken. Längen in Millimetern misst die App ebenfalls nicht.</p><p>Die Gelenkpunkte sind eine Schätzung der KI. Auch die Stellung der Kurbel ist geschätzt: Bei zwei geprüften Videos lag „unten“ 10 bis 15° zu spät, das macht am Knie etwa 3° mehr Beugung aus. Vergleiche deshalb nur Aufnahmen mit gleicher Kameraposition. Die App stellt keine Diagnosen. Bei Schmerzen frag bitte einen Arzt oder Physiotherapeuten, für eine genaue Einstellung einen Bikefitter.</p><ul>${Object.values(SOURCES).map(s => `<li>${link(s)}: ${s.what}</li>`).join('')}</ul><p class="soft">Studien gefunden über PubMed und freie Suche. Gelenkerkennung: MediaPipe Pose Landmarker von Google, <a href="bikefit/vendor/LICENSE.txt" target="_blank" rel="noopener">Lizenz Apache 2.0</a>.</p></div></details>`)}
      ${F.card(`<div class="stack">${side}</div>`)}</div>`;
  },
};
const link = s => `<a href="https://doi.org/${s.doi}" target="_blank" rel="noopener noreferrer">${s.name}</a>`;
const hint = () => `<b>${JOINTS[st.joint][0]}:</b> ${JOINTS[st.joint][1]}`;
const SKETCH = '<svg class="setup" viewBox="0 0 330 112" role="img" aria-label="Von oben gesehen: Das Handy steht genau seitlich, etwa 3 Meter vom Rad entfernt."><path d="M70 28h180" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><path d="M225 14v28" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M160 92L62 36M160 92l98-56" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4"/><path d="M160 40v40" stroke="var(--accent)" stroke-width="2" marker-end="none"/><rect x="146" y="92" width="28" height="9" rx="3" fill="var(--accent)"/><text x="212" y="82">3 m, rechter Winkel</text><text x="184" y="104">Handy</text><text x="70" y="14">Rad von oben</text></svg>';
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
  box.innerHTML = `<h2>${g.label}</h2><p class="small" style="margin-top:6px">${g.text}</p><p class="soft small" style="margin-top:6px">${note}</p>${s ? `<h3 style="margin-top:16px">Über eine Umdrehung</h3><p class="soft small">Schnitt aus ${s.n} Umdrehungen, hell die Schwankung</p>${turnChart(s)}<h3 style="margin-top:16px">Über das ganze Video</h3>${timeChart()}` : ''}`;
}
const W = 340, H = 170, L = 36, B = 22, X0 = L, X1 = W - 8;
function axis(lo, hi) { const span = Math.max(10, hi - lo), step = [5, 10, 20, 30, 50].find(s => span / s <= 5) || 50, a = Math.floor((lo - 1) / step) * step, b = Math.max(a + step, Math.ceil((hi + 1) / step) * step), y = v => 8 + (b - v) / (b - a) * (H - B - 8); let g = ''; for (let v = a; v <= b; v += step) g += `<path class="grid" d="M${X0} ${y(v)}H${X1}"/><text x="${X0 - 6}" y="${y(v) + 4}" text-anchor="end">${v}°</text>`; return { y, g }; }
function turnChart(s) {
  const { y, g } = axis(Math.min(...s.curve.map(c => c.m - c.sd)), Math.max(...s.curve.map(c => c.m + c.sd))), x = d => X0 + d / 360 * (X1 - X0), pt = (c, k) => `${x(c.at).toFixed(1)} ${y(c.m + k * c.sd).toFixed(1)}`;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf über eine Kurbelumdrehung, von ${deg(s.min)} bis ${deg(s.max)}">${g}<path class="band" d="M${s.curve.map(c => pt(c, 1)).join('L')}L${[...s.curve].reverse().map(c => pt(c, -1)).join('L')}Z"/><path class="line" d="M${s.curve.map(c => pt(c, 0)).join('L')}"/><path class="now" id="bf_turn" d=""/>${[[0, 'oben', 'start'], [90, 'vorn', 'middle'], [180, 'unten', 'middle'], [270, 'hinten', 'middle'], [360, 'oben', 'end']].map(([d, l, a]) => `<text x="${x(d)}" y="${H - 5}" text-anchor="${a}">${l}</text>`).join('')}</svg></div>`;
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
  if (st.step === 'result') angleCard();
  if (focus) { const h = $('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); h.style.outline = 'none'; } document.querySelector('#bikefit')?.scrollIntoView({ block: 'start' }); if (scrollY < 200) scrollTo(0, 0); }
  paint();
}
const to = (step, error = '') => { pause(); area = null; st.step = step; st.error = error; draw(true); };

// ---------- Datei öffnen ----------
async function change(e) {
  const t = e.target, k = t.name?.startsWith('bf_') ? t.name.slice(3) : '';
  if (t.dataset.file && t.files[0]) { const f = t.files[0]; t.value = ''; return t.dataset.file === 'photo' ? openPhoto(f) : openVideo(f); }
  if (k === 'len') st.len = +t.value; else if (k === 'speed') { st.speed = +t.value; st.video.playbackRate = st.speed; } else if (k === 'only') st.only = t.value === '1';
  else if (k === 'joint') { st.joint = t.value; $('#bf_hint').innerHTML = hint(); paint(); } else if (k in setup) {
    setup[k] = t.value;
    if (k === 'bike') { const b = (F.S.data?.bikes || []).find(x => x.id === t.value), n = b?.name || ''; if (b) setup.type = /tri|zeitfahr|\btt\b|aero|plasma|speedmax|shiv|p[35]x?\b/i.test(n) ? 'tri' : b.kinds.includes('gravel') && !b.kinds.includes('road') || /gravel/i.test(n) ? 'gravel' : 'road'; }
    if (k === 'bike' || k === 'type') { if (!GRIPS[setup.type][setup.grip]) setup.grip = Object.keys(GRIPS[setup.type])[0]; draw(); $(`[name=bf_${k}]:checked`)?.focus({ preventScroll: true }); }
  }
}
function input(e) {
  const r = e.target.dataset.range;
  if (r === 'from') { st.from = +e.target.value; $('#bf_from').textContent = clock(st.from); st.video.currentTime = st.from; }
  if (r === 'at') { pause(); show(+e.target.value); }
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
  Object.assign(st, { frames: [], all: {}, one: {}, checked: false, a: null, at: 0 }); st.step = 'work'; st.error = ''; draw(true);
  try {
    navigator.wakeLock?.request('screen').then(l => { if (me === run) lock = l; else l.release(); }, () => {});
    await loadPose(me); if (me !== run) return;
    const c = $('#bf_canvas'), g = p2c(c), end = Math.min(v.duration - 0.05, st.from + st.len), step = 1 / 30, light = [], began = performance.now(), alive = () => me === run;
    const frame = t => {
      const n = st.frames.length, f = shot(g, v, c, t), s = c.width / st.w, share = (t - st.from) / (end - st.from); st.frames.push(f); if (n % 15 === 0) light.push(brightness(g, c));
      if (f.left) bones(g, f[M.direction([f]) === 1 ? 'right' : 'left'], ([x, y]) => [x * s, y * s], c.width / 260);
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
    const seen = st.frames.filter(f => f.left).length; if (seen < 10 || seen < st.frames.length * 0.3) throw new Error('Im Video ist kaum ein Mensch zu erkennen. Du musst ganz und von der Seite im Bild sein, bei gutem Licht.');
    st.info = { light: light.reduce((a, b) => a + b, 0) / light.length, fps: st.frames.length / (st.frames[st.frames.length - 1].t - st.frames[0].t) };
    st.near = M.direction(st.frames) === 1 ? 'right' : 'left'; compute(); const b = M.bottomFrame(st.a, st.frames); if (b >= 0) st.at = b;
    const enough = st.a.enough; if (enough) await seek(v, st.a.points[st.at].t + 0.004).catch(() => {}); if (me === run) to(enough ? 'edit' : 'result');
  } catch (e) { if (me === run) to('clip', e.message); } finally { lock?.release().catch(() => {}); }
}
function compute() { st.a = M.analyse(st.frames, { near: st.near, all: st.all, one: st.one }); st.q = M.quality(st.a, st.frames, st.info); }

// ---------- Zeichnen ----------
function bones(g, p, at, k, pick) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [w, c] of [[4.5, 'rgba(0,0,0,.55)'], [2.2, '#5cc8ff']]) { g.lineWidth = w * k; g.strokeStyle = c; for (const [a, b] of BONES) if (p[a] && p[b]) { g.beginPath(); g.moveTo(...at(p[a])); g.lineTo(...at(p[b])); g.stroke(); } }
  for (const n of Object.keys(M.POINTS)) if (p[n]) { const [x, y] = at(p[n]); g.beginPath(); g.arc(x, y, (n === pick ? 5 : 3) * k, 0, 7); g.fillStyle = n === pick ? '#ffb547' : '#fff'; g.fill(); g.lineWidth = k; g.strokeStyle = 'rgba(0,0,0,.7)'; g.stroke(); }
}
// Im Fenster zum Prüfen nur der Ausschnitt mit dem Fahrer, damit man die Punkte genau trifft.
function crop() {
  const l = Object.keys(M.POINTS).map(n => st.a.points[st.at][n]).filter(Boolean), xs = l.map(p => p[0]), ys = l.map(p => p[1]), pad = Math.max(st.h, st.w) * 0.06, x = Math.max(0, Math.min(...xs) - pad), y = Math.max(0, Math.min(...ys) - pad);
  return { x, y, w: Math.min(st.w, Math.max(...xs) + pad) - x, h: Math.min(st.h, Math.max(...ys) + pad) - y };
}
let area = null; // Ausschnitt beim Prüfen, bleibt während des Verschiebens gleich
function paint() {
  const c = $('#bf_canvas'); if (!c || !st.a || !['edit', 'result'].includes(st.step)) return;
  const box = c.getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1); if (!box.width) return;
  if (c.width !== Math.round(box.width * dpr)) { c.width = Math.round(box.width * dpr); c.height = Math.round(box.height * dpr); }
  const g = c.getContext('2d'), p = { ...st.a.points[st.at] }, edit = st.step === 'edit', v = edit ? area ??= crop() : { x: 0, y: 0, w: st.w, h: st.h }, s = c.width / v.w, at = q => [(q[0] - v.x) * s, (q[1] - v.y) * s], src = st.photo || st.video;
  g.clearRect(0, 0, c.width, c.height); if (st.moving) p[st.joint] = st.moving.now;
  if (edit || st.photo) g.drawImage(src, v.x, v.y, v.w, v.h, 0, 0, c.width, c.height);
  bones(g, p, at, dpr * 1.1, edit ? st.joint : null);
  if (edit) { if (st.moving) loupe(g, c, src, p, dpr); return; }
  arc(g, p, at, dpr);
  const now = st.a.angles[st.at]; el.querySelectorAll('[data-now]').forEach(b => { b.textContent = deg(now[b.dataset.now]); });
  const r = $('[data-range=at]'); if (r && document.activeElement !== r) r.value = st.at; else if (r && st.playing) r.value = st.at;
  const line = (id, x) => { const l = $(id); if (l) l.setAttribute('d', x === null ? '' : `M${x.toFixed(1)} 8V${H - B}`); }, ph = st.a.phase[st.at], [a, b] = st.a.points.length > 1 ? span() : [0, 1];
  line('#bf_turn', ph === null || ph === undefined ? null : X0 + ((ph % 360) + 360) % 360 / 360 * (X1 - X0)); line('#bf_time', X0 + (p.t - a) / (b - a) * (X1 - X0));
}
function arc(g, p, at, dpr) {
  const a = M.ANGLES[st.sel], v = st.a.angles[st.at][st.sel]; if (v === null) return;
  const flat = a.needs.length === 2, m = at(p[flat ? a.needs[0] : a.needs[1]]), e1 = flat ? [m[0] + st.a.dir * 100, m[1]] : at(p[a.needs[0]]), e2 = at(p[a.needs[a.needs.length - 1]]), w = q => Math.atan2(q[1] - m[1], q[0] - m[0]);
  let d = w(e2) - w(e1); d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); g.beginPath(); g.moveTo(...m); g.arc(...m, 26 * dpr, w(e1), w(e1) + d, d < 0); g.closePath(); g.fillStyle = 'rgba(255,181,71,.45)'; g.fill();
  const mid = w(e1) + d / 2, t = `${a.label} ${deg(v)}`; g.font = `700 ${15 * dpr}px Inter, system-ui, sans-serif`; const tw = g.measureText(t).width, x = Math.max(6 * dpr, Math.min(g.canvas.width - tw - 6 * dpr, m[0] + Math.cos(mid) * 44 * dpr - (Math.cos(mid) < 0 ? tw : 0))), y = Math.max(20 * dpr, Math.min(g.canvas.height - 8 * dpr, m[1] + Math.sin(mid) * 44 * dpr));
  g.fillStyle = 'rgba(0,0,0,.65)'; g.beginPath(); g.rect(x - 5 * dpr, y - 16 * dpr, tw + 10 * dpr, 22 * dpr); g.fill(); g.fillStyle = '#fff'; g.fillText(t, x, y);
}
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
  if (st.step !== 'edit' || e.target.id !== 'bf_canvas' || !e.isPrimary) return;
  const [x, y, k] = spot(e), p = st.a.points[st.at], near = Object.keys(JOINTS).filter(n => p[n]).map(n => [n, Math.hypot(p[n][0] - x, p[n][1] - y)]).sort((a, b) => a[1] - b[1])[0];
  if (!near || near[1] > 40 * k) return;
  e.preventDefault(); e.target.setPointerCapture?.(e.pointerId); st.joint = near[0]; const r = $(`[name=bf_joint][value=${st.joint}]`); if (r) r.checked = true; $('#bf_hint').innerHTML = hint();
  st.moving = { from: [x, y], start: p[st.joint], now: p[st.joint] }; paint(); // der Punkt springt nicht unter den Finger, er folgt nur der Bewegung
}
const inside = ([x, y]) => [Math.max(0, Math.min(st.w, x)), Math.max(0, Math.min(st.h, y))];
function move(e) { const m = st?.moving; if (!m || !e.isPrimary) return; const [x, y] = spot(e); m.now = inside([m.start[0] + x - m.from[0], m.start[1] + y - m.from[1]]); paint(); }
function drop(e) { const m = st?.moving; if (!m || !e.isPrimary) return; st.moving = null; if (m.now !== m.start) place(m.now); else paint(); }
function nudge(dx, dy) { const p = st.a.points[st.at][st.joint], k = area.w / $('#bf_canvas').getBoundingClientRect().width; if (p) place(inside([p[0] + dx * k, p[1] + dy * k])); }
function place(to) {
  const n = st.joint, b = st.a.points[st.at].base, o = !st.only && st.a.points.length > 1 && b[n] ? M.toLocal(b, n, [to[0] - b[n][0], to[1] - b[n][1]]) : null;
  if (o) { st.all[n] = o; if (st.one[st.at]) delete st.one[st.at][n]; } else (st.one[st.at] ??= {})[n] = to;
  compute(); paint();
}

const act = {
  restart: () => { clear(); to('start'); }, analyse, stop: () => { run++; if (st.photo) { clear(); to('start'); } else to('clip'); },
  play() { if (st.playing) return pause(); const v = st.video, [a, b] = span(); st.playing = true; v.playbackRate = st.speed; if (v.currentTime < a || v.currentTime >= b - 0.05) v.currentTime = a; v.play().catch(() => { pause(); F.toast('Das Video lässt sich gerade nicht abspielen.'); }); const p = $('[data-bf=play]'); p.innerHTML = PAUSE; p.setAttribute('aria-label', 'Anhalten'); },
  prev: () => { pause(); return show(st.at - 1); }, next: () => { pause(); return show(st.at + 1); },
  async edit() { pause(); area = null; const i = !st.checked && st.a.enough ? M.bottomFrame(st.a, st.frames) : -1; if (i >= 0) st.at = i; if (st.video) await seek(st.video, st.a.points[st.at].t + 0.004).catch(() => {}); to('edit'); },
  checked: () => { st.checked = true; to('result'); }, later: () => to('result'),
  undo: () => { st.all = {}; st.one = {}; compute(); paint(); F.toast('Wieder so, wie die KI sie gesetzt hat'); },
  nudge: b => nudge(...b.dataset.d.split(',').map(Number)),
  angle(b) { st.sel = b.dataset.k; el.querySelectorAll('[data-bf=angle]').forEach(x => x.setAttribute('aria-pressed', x === b)); angleCard(); paint(); },
  side() { pause(); st.near = st.near === 'left' ? 'right' : 'left'; Object.assign(st, { all: {}, one: {}, checked: false }); compute(); st.at = Math.min(st.at, st.a.points.length - 1); draw(); F.toast(`Jetzt ${st.near === 'left' ? 'linke' : 'rechte'} Seite`); },
};
