// Bild einer Einheit zum Teilen, zum Beispiel für Instagram. Entsteht nur auf dem Gerät, nichts davon geht an den Server.
// Strecke: nur, was der Server liefert, also ohne Start, Ziel und private Orte. Puls ist anfangs aus.
import { FIGURE, loadFigures, watermark } from './figures.js';
import { lapRows, overlays, paint } from './overlays.js';
let X = null;
export const init = ctx => { X = ctx; };

const SIZE = { story: [1080, 1920], post: [1080, 1350] };
const SPORT = { swim: 'Schwimmen', ride: 'Rad', run: 'Laufen', multi: 'Koppeltraining', strength: 'Kraft' };
let P = null; // offenes Bild { u, date, sport, name, d, look, format, on, photo, file }

// Alle Werte, die es für diese Einheit gibt. Was fehlt, erscheint gar nicht erst zur Auswahl.
export function values({ u, sport, d }, { num, longTime, shortSpeed, km }) {
  const w = d?.swim, v = w ? w.v : u.dist && u.dur && sport !== 'multi' ? u.dist / u.dur : 0, out = [];
  if (u.dist) out.push({ k: 'dist', name: 'Distanz', text: km(sport, u.dist) });
  if (u.dur) out.push({ k: 'dur', name: 'Zeit', text: longTime(u.dur) });
  if (v > 0.2 && ['swim', 'ride', 'run'].includes(sport)) out.push({ k: 'v', name: 'Tempo', text: sport === 'ride' ? shortSpeed(sport, v) : `${shortSpeed(sport, v)} ${sport === 'run' ? '/km' : '/100 m'}` });
  if (d?.up && ['ride', 'run', 'multi'].includes(sport)) out.push({ k: 'up', name: 'Höhenmeter', text: `${num(d.up)} m` });
  if (d?.kcal) out.push({ k: 'kcal', name: 'Kalorien', text: `${num(d.kcal)} kcal`, off: true });
  if (u.avgHr) out.push({ k: 'hr', name: 'Puls', text: `${num(u.avgHr)} /min`, off: true });
  return out;
}

// Strecke ohne Ortsangaben in ein Feld einpassen. Lücken (private Bereiche) bleiben Lücken.
export function fitRoute(parts, x, y, w, h) {
  const all = parts.flat(); if (all.length < 2) return [];
  const k = Math.cos(all[0].lat * Math.PI / 180), xs = all.map(q => q.lon * k), ys = all.map(q => -q.lat);
  const min = a => a.reduce((m, n) => Math.min(m, n), Infinity), max = a => a.reduce((m, n) => Math.max(m, n), -Infinity), x0 = min(xs), y0 = min(ys), dx = max(xs) - x0, dy = max(ys) - y0;
  const s = Math.min(w / (dx || 1e-6), h / (dy || 1e-6)), ox = x + (w - dx * s) / 2, oy = y + (h - dy * s) / 2;
  return parts.filter(p => p.length > 1).map(p => p.map(q => [ox + (q.lon * k - x0) * s, oy + (-q.lat - y0) * s]));
}


const image = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Dieses Foto lässt sich nicht öffnen. Nimm bitte ein anderes.')); i.src = src; });
let logo = null;
const loadLogo = async () => (logo ||= await image('data:image/svg+xml,' + encodeURIComponent(X.LOGO.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="1019" height="140" ').replace('currentColor', '#fff'))));

let glyph = {};
const loadGlyph = async sport => (glyph[sport] ||= await image('data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="130" height="130" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${X.glyph(sport)}</svg>`)));

function wrap(c, text, width, lines) {
  const out = ['']; for (const word of text.split(/\s+/)) { const t = out.at(-1) ? `${out.at(-1)} ${word}` : word; if (c.measureText(t).width <= width || !out.at(-1)) out[out.length - 1] = t; else out.push(word); }
  const cut = out.slice(0, lines), last = i => { let s = cut[i], short = s; while (short && c.measureText(short + '…').width > width) short = short.slice(0, -1); return short.trim() + '…'; };
  cut.forEach((s, i) => { if (c.measureText(s).width > width) cut[i] = last(i); }); if (out.length > lines) cut[lines - 1] = last(lines - 1);
  return cut;
}

// Auswahl der durchsichtigen Vorlagen. Das gewählte Bild muss vor dem Tipp fertig sein, sonst lehnt iOS das Kopieren ab.
async function drawOverlays() {
  const mine = P, box = X.$('#share [data-sh=clear]'); if (!mine || !box) return;
  const btn = [...X.$('#sheet').querySelectorAll('[data-sh-go]')]; btn.forEach(b => { b.disabled = true; }); mine.file = null;
  const run = mine.run = (mine.run || 0) + 1, over = () => P !== mine || mine.run !== run;
  const [, , , g] = await Promise.all([document.fonts.load('800 90px Inter'), document.fonts.load('600 36px Inter'), loadLogo(), loadGlyph(mine.sport)]); if (over()) return;
  const day = X.dayText(mine.date, { day: 'numeric', month: 'long', year: 'numeric' });
  const m = { logo, glyph: g, fit: fitRoute, wrap, route: (mine.d?.route || []).filter(p => p.length > 1), values: mine.values.filter(v => mine.on.has(v.k)), name: mine.name, date: day, sub: `${SPORT[mine.sport] || 'Training'} · ${day}`, start: /^\d\d:\d\d/.exec(mine.u.time || '')?.[0] || '', laps: lapRows(mine.d?.laps, mine.sport, (s, v) => X.shortSpeed(s, v), X.num) };
  const list = overlays(m); if (!list.some(([k]) => k === mine.overlay)) mine.overlay = list[0][0];
  const grid = box.querySelector('.overlays');
  if (grid.children.length !== list.length) grid.innerHTML = list.map(([k, l]) => `<button type="button" data-overlay="${k}"><span class="chess"></span><span>${l}</span></button>`).join('');
  for (const b of grid.children) { b.setAttribute('aria-pressed', b.dataset.overlay === mine.overlay); b.firstChild.replaceChildren(paint(b.dataset.overlay, m, 0.5)); }
  const blob = await new Promise(r => paint(mine.overlay, m).toBlob(r, 'image/png')); if (over() || !blob) return;
  mine.file = new File([blob], `training-${mine.date}.png`, { type: 'image/png' }); btn.forEach(b => { b.disabled = false; });
}

async function draw() {
  if (P?.look === 'clear') return drawOverlays();
  const mine = P, canvas = X.$('#share-img'); if (!mine || !canvas) return;
  const btn = [...X.$('#sheet').querySelectorAll('[data-sh-go]')]; btn.forEach(b => { b.disabled = true; });
  const run = mine.run = (mine.run || 0) + 1, [W, H] = SIZE[mine.format];
  const athletes = mine.look === 'dark' && mine.on.has('figure') ? await loadFigures() : null;
  await Promise.all([document.fonts.load('800 90px Inter'), document.fonts.load('600 36px Inter'), loadLogo()]);
  if (P !== mine || mine.run !== run) return;
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d'), M = 90, font = (w, s) => { c.font = `${w} ${s}px Inter, system-ui, sans-serif`; };
  if (mine.look === 'photo' && mine.photo) {
    const i = mine.photo, s = Math.max(W / i.width, H / i.height); c.drawImage(i, (W - i.width * s) / 2, (H - i.height * s) / 2, i.width * s, i.height * s);
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(5,9,19,.55)'); g.addColorStop(0.35, 'rgba(5,9,19,.15)'); g.addColorStop(0.6, 'rgba(5,9,19,.45)'); g.addColorStop(1, 'rgba(5,9,19,.88)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  } else {
    const g = c.createLinearGradient(0, 0, W * 0.4, H); g.addColorStop(0, '#14264f'); g.addColorStop(0.55, '#0a1330'); g.addColorStop(1, '#050913'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    const l = c.createRadialGradient(W * 0.85, H * 0.12, 0, W * 0.85, H * 0.12, W * 0.9); l.addColorStop(0, 'rgba(46,123,255,.38)'); l.addColorStop(1, 'rgba(46,123,255,0)'); c.fillStyle = l; c.fillRect(0, 0, W, H);
  }
  if (mine.look === 'photo') { c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 18; }
  // Ränder: In einer Story liegen oben und unten Bedienelemente von Instagram.
  const story = mine.format === 'story', top = story ? 270 : 90, end = H - (story ? 330 : 90), list = mine.values.filter(v => mine.on.has(v.k)), parts = mine.on.has('route') ? mine.d?.route || [] : [];
  c.textBaseline = 'alphabetic'; c.fillStyle = '#fff'; let y = top;
  if (mine.on.has('title')) {
    font(600, 36); c.globalAlpha = 0.8; c.fillText(`${SPORT[mine.sport] || 'Training'} · ${X.dayText(mine.date, { day: 'numeric', month: 'long', year: 'numeric' })}`, M, y + 36); c.globalAlpha = 1; y += 60;
    font(800, 78); for (const t of wrap(c, mine.name, W - 2 * M, 2)) { y += 86; c.fillText(t, M, y); } y += 30;
  }
  // Von unten nach oben: Logo, Werte, der Rest gehört der Strecke.
  const lh = 62, lw = lh * 1019 / 140; c.drawImage(logo, M, end - lh, lw, lh); font(700, 50); c.fillStyle = '#6ea4ff'; c.fillText('Coach', M + lw + 22, end - 9); c.fillStyle = '#fff';
  const cols = [0, 1, 2, 3, 2][list.length] || 3, rows = Math.ceil(list.length / cols), rowH = cols === 3 ? 150 : 176, w = (W - 2 * M) / cols; let size = 84;
  for (const v of list) do font(800, size); while (c.measureText(v.text).width > w - 28 && (size -= 2) > 36); // alle Werte gleich groß
  let sy = end - lh - 60 - rows * rowH;
  const shown = athletes || mine.look === 'photo' && mine.photo; if (!parts.length && list.length && !shown) sy = Math.min(sy, y + Math.max(40, (sy - y) / 2)); // ohne Strecke und Sportler in die Mitte
  if (athletes) watermark(c, athletes, mine.sport, y + 16, sy - 24, parts.length > 0);
  list.forEach((v, i) => {
    const x = M + (i % cols) * w, ty = sy + Math.floor(i / cols) * rowH; font(800, size);
    c.fillText(v.text, x, ty + 58 + size * 0.86); font(600, 34); c.globalAlpha = 0.8; c.fillText(v.name, x, ty + 42); c.globalAlpha = 1;
  });
  const h = sy - y - 80;
  if (parts.length && h > 120) {
    const lines = fitRoute(parts, M + 20, y + 40, W - 2 * M - 40, h); c.lineJoin = c.lineCap = 'round';
    const path = () => { c.beginPath(); for (const l of lines) l.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))); c.stroke(); };
    c.strokeStyle = 'rgba(46,123,255,.35)'; c.lineWidth = 30; path(); c.strokeStyle = mine.look === 'photo' ? '#fff' : '#5c98ff'; c.lineWidth = 11; path();
  }
  c.shadowBlur = 0; c.shadowColor = 'transparent';
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92)); if (P !== mine || mine.run !== run || !blob) return;
  mine.file = new File([blob], `training-${mine.date}.jpg`, { type: blob.type }); btn.forEach(b => { b.disabled = false; });
}

const seg = (name, label, now, list) => `<fieldset><legend>${label}</legend><div class="seg">${list.map(([k, l]) => `<label><input type="radio" name="${name}" value="${k}" ${k === now ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>`;
const canShare = () => { try { return !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] }); } catch { return false; } };

export async function open(t) {
  const { $, esc, openSheet } = X; openSheet('Bild teilen', '<p class="soft small">Bild wird vorbereitet …</p>'); P = null;
  const wait = $('#sheet .panel').lastElementChild, d = t.d || await t.load().catch(() => null); if (!wait.isConnected) return; // inzwischen geschlossen
  const vals = values({ ...t, d }, X), has = !!d?.route?.flat().length, ends = X.S.data.status.privacy?.ends;
  P = { ...t, d, values: vals, look: 'dark', format: 'story', on: new Set(['title', ...(FIGURE[t.sport] ? ['figure'] : []), ...(has ? ['route'] : []), ...vals.filter(v => !v.off).map(v => v.k)]), photo: null, file: null };
  const chips = [['title', 'Titel'], ...(FIGURE[t.sport] ? [['figure', 'Sportler']] : []), ...(has ? [['route', 'Strecke']] : []), ...vals.map(v => [v.k, v.name])];
  openSheet('Bild teilen', `<div id="share" class="stack"><canvas id="share-img" role="img" aria-label="Vorschau: ${esc(t.name)}${vals.length ? ', ' + vals.map(v => `${v.name} ${esc(v.text)}`).join(', ') : ''}"></canvas>
    ${seg('look', 'Hintergrund', 'dark', [['dark', 'Dunkel'], ['photo', 'Foto'], ['clear', 'Overlay']])}
    <label class="stack" data-sh="photo" hidden><span class="small">Foto auswählen</span><input class="plainfield" type="file" accept="image/*"></label>
    <div data-sh="format">${seg('format', 'Format', 'story', [['story', 'Story'], ['post', 'Beitrag']])}</div>
    <div class="stack" data-sh="clear" hidden><p class="soft small">Wähle eine Vorlage und tippe auf „In Zwischenablage“. Öffne dann in Instagram deine Story mit Foto und füge sie dort ein. Der Hintergrund ist durchsichtig.</p><div class="overlays" role="group" aria-label="Vorlage"></div></div>
    <label class="stack"><span class="small">Titel</span><input class="plainfield" name="title" maxlength="60" value="${esc(t.name)}"></label>
    <fieldset><legend>Was soll drauf?</legend><div class="chips">${chips.map(([k, l]) => `<label class="chip" ${['title', 'figure', 'route'].includes(k) ? 'data-sh-full' : ''}><input type="checkbox" name="on" value="${k}" ${P.on.has(k) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    ${has ? `<p class="${ends ? 'soft small' : 'banner'}">${ends ? 'Start, Ziel und deine privaten Orte sind nicht auf dem Bild. Andere könnten die Strecke an ihrer Form trotzdem erkennen.' : 'Achtung: Start und Ziel sind bei dir sichtbar, auch auf diesem Bild. Ändern kannst du das unter „Mehr“.'}</p>` : ''}
    <button type="button" class="btn" data-unit="${esc(t.u.id)}">Zurück zur Einheit</button>
    <p class="soft small">Das Bild entsteht auf deinem Gerät. Es verlässt dein Handy erst, wenn du es teilst.</p>
    <div class="foot"><p class="error" role="alert"></p><button type="button" class="btn main" data-sh-go="copy" hidden disabled>In Zwischenablage</button>
    <button type="button" class="btn main" data-sh-go="send" disabled>${canShare() ? 'Teilen' : 'Bild speichern'}</button></div></div>`);
  const root = $('#share'), err = root.querySelector('.error'), part = k => root.querySelector(`[data-sh=${k}]`), show = () => {
    part('photo').hidden = P.look !== 'photo'; part('format').hidden = P.look === 'clear'; const clear = P.look === 'clear', copy = clear && !!window.ClipboardItem; part('clear').hidden = !clear; $('#share-img').hidden = clear;
    root.querySelectorAll('[data-sh-full]').forEach(x => { x.hidden = clear; }); root.querySelector('[data-sh-go=copy]').hidden = !copy; root.querySelector('[data-sh-go=send]').classList.toggle('main', !copy);
    root.querySelector('[data-sh-go=send]').textContent = canShare() ? (clear ? 'Speichern oder teilen' : 'Teilen') : 'Bild speichern';
  };
  root.addEventListener('input', e => { if (e.target.name === 'title') { P.name = e.target.value.trim(); draw().catch(() => {}); } });
  root.addEventListener('change', async e => {
    const i = e.target; err.textContent = ''; if (i.name === 'title') return;
    if (i.name === 'look') { P.look = i.value; show(); } else if (i.name === 'format') P.format = i.value;
    else if (i.name === 'on') P.on[i.checked ? 'add' : 'delete'](i.value);
    else if (i.type === 'file' && i.files[0]) {
      const mine = P; try { const src = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(i.files[0]); }); mine.photo = await image(src); } catch { err.textContent = 'Dieses Foto lässt sich nicht öffnen. Nimm bitte ein anderes.'; return; }
    }
    draw().catch(() => { err.textContent = 'Das Bild ließ sich nicht erstellen.'; });
  });
  root.addEventListener('click', async e => {
    const o = e.target.closest('[data-overlay]'); if (o) { P.overlay = o.dataset.overlay; err.textContent = ''; return draw().catch(() => { err.textContent = 'Das Bild ließ sich nicht erstellen.'; }); }
    const go = e.target.closest('[data-sh-go]')?.dataset.shGo; if (!go || !P?.file) return; err.textContent = '';
    if (go === 'copy') { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': P.file })]); X.toast('In der Zwischenablage'); } catch { err.textContent = 'Kopieren geht hier nicht. Nimm stattdessen den Knopf darunter und sichere das Bild.'; } return; }
    if (navigator.canShare?.({ files: [P.file] })) { try { await navigator.share({ files: [P.file] }); return; } catch (x) { if (x.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(P.file); a.download = P.file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  });
  draw().catch(() => { err.textContent = 'Das Bild ließ sich nicht erstellen.'; });
}
