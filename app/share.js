// Bild einer Einheit zum Teilen, zum Beispiel für Instagram. Entsteht nur auf dem Gerät, nichts davon geht an den Server.
// Strecke: nur, was der Server liefert, also ohne Start, Ziel und private Orte. Puls ist anfangs aus.
let X = null;
export const init = ctx => { X = ctx; };

const SIZE = { story: [1080, 1920], post: [1080, 1350], sticker: [1080, 1350] };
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

// Schematische Sportler als Wasserzeichen, selbst gezeichnet. Maße: Breite, Höhe. l: Glieder als Kette aus x, y, Dicke. o: Linien, w: ihre Breite.
const RUN = { size: [180, 200], l: [[[128, 24, 14]], [[122, 40, 7], [112, 56, 14], [104, 84, 13], [96, 110, 14]], [[112, 58, 8], [138, 82, 6], [162, 64, 4.5]], [[108, 58, 8], [76, 76, 6], [82, 106, 4.5]], [[98, 112, 14], [140, 132, 9.5], [131, 176, 5.5], [150, 182, 4]], [[94, 112, 14], [80, 156, 9.5], [38, 166, 5.5], [28, 182, 4]]] };
const RIDE = { size: [230, 200], w: 5, l: [[[176, 62, 12], [152, 58, 4]], [[162, 72, 7], [146, 76, 13], [118, 80, 14], [92, 96, 14]], [[146, 80, 7.5], [160, 104, 5.5], [190, 99, 4]], [[94, 98, 13], [122, 138, 8.5], [111, 184, 5], [126, 189, 4]], [[94, 98, 13], [136, 112, 8.5], [107, 148, 5], [120, 154, 4]], [[78, 108, 3], [102, 108, 3]], [[152, 108, 3], [192, 103, 3]]],
  o: [[[92, 110], [108, 170], [48, 160]], [[95, 122], [48, 160]], [[95, 122], [154, 116], [160, 132], [108, 170]], [[152, 108], [160, 132], [182, 160]]], c: [[48, 160, 38, true], [182, 160, 38, false], [108, 170, 9, false]] };
const SWIM = { size: [210, 170], w: 6, l: [[[158, 74, 13]], [[146, 78, 8], [130, 80, 14], [100, 86, 14], [74, 92, 12]], [[74, 92, 12], [42, 94, 8], [14, 86, 5], [2, 82, 3.5]], [[74, 94, 12], [44, 104, 8], [18, 108, 5], [6, 112, 3.5]], [[130, 76, 8], [140, 34, 6.5], [180, 44, 4.5], [190, 50, 4]], [[128, 86, 8], [148, 112, 6.5], [128, 134, 4.5]]],
  waves: [142, 160] };
const LIFT = { size: [200, 220], w: 6, k: 0.86, down: 0.05, l: [[[100, 60, 14]], [[100, 76, 8], [100, 90, 20], [100, 108, 18], [100, 128, 17]], ...[-1, 1].flatMap(s => [[[100 + s * 20, 88, 9], [100 + s * 44, 62, 7], [100 + s * 38, 26, 5]], [[100 + s * 9, 132, 13], [100 + s * 24, 170, 9.5], [100 + s * 26, 208, 6], [100 + s * 36, 213, 4]]])], o: [[[2, 24], [198, 24]]], r: [[14, -6, 10, 60], [28, 2, 8, 44], [176, -6, 10, 60], [164, 2, 8, 44]] };
const FIGURE = { run: [RUN], ride: [RIDE], swim: [SWIM], strength: [LIFT], multi: [RIDE, RUN] };

// Eine Figur einfarbig zeichnen. Glieder werden zum Ende hin schmaler.
function figure(c, f) {
  for (const chain of f.l) chain.forEach(([x, y, r], i) => {
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); if (!i) return;
    const [a, b, q] = chain[i - 1], n = Math.hypot(x - a, y - b) || 1, dx = (y - b) / n, dy = (a - x) / n;
    c.beginPath(); c.moveTo(a + dx * q, b + dy * q); c.lineTo(x + dx * r, y + dy * r); c.lineTo(x - dx * r, y - dy * r); c.lineTo(a - dx * q, b - dy * q); c.closePath(); c.fill();
  });
  c.lineWidth = f.w || 5; c.lineJoin = c.lineCap = 'round';
  for (const p of f.o || []) { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  for (const [x, y, r, full] of f.c || []) { c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); if (full) c.fill(); }
  for (const [x, y, w, h] of f.r || []) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, 3) : c.rect(x, y, w, h); c.fill(); }
  for (const y of f.waves || []) { c.beginPath(); for (let x = -10; x <= 220; x += 5) c[x === -10 ? 'moveTo' : 'lineTo'](x, y + 5 * Math.sin((x + y) / 12)); c.stroke(); }
}
// Erst deckend auf einer eigenen Fläche, dann zart aufs Bild: So sieht man keine Überlappungen.
function watermark(c, sport, W, H, story) {
  const list = FIGURE[sport]; if (!list) return;
  const layer = document.createElement('canvas'); layer.width = W; layer.height = H; const g = layer.getContext('2d'); g.fillStyle = g.strokeStyle = '#fff';
  list.forEach((f, i) => {
    const two = list.length > 1, [w, h] = f.size, s = Math.min((two ? 0.7 : 1.02) * W / w, (two ? 0.36 : 0.62) * H / h) * (f.k || 1), x = two ? (i ? W - w * s - 10 : -20) : W - w * s + (f.k ? -40 : 30), y = (two ? H * (i ? 0.66 : 0.32) : H * ((story ? 0.46 : 0.45) + (f.down || 0))) - h * s / 2;
    g.setTransform(s, 0, 0, s, x, y); figure(g, f);
  });
  c.globalAlpha = 0.09; c.drawImage(layer, 0, 0); c.globalAlpha = 1;
}

const image = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Dieses Foto lässt sich nicht öffnen. Nimm bitte ein anderes.')); i.src = src; });
let logo = null;
const loadLogo = async () => (logo ||= await image('data:image/svg+xml,' + encodeURIComponent(X.LOGO.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="1019" height="140" ').replace('currentColor', '#fff'))));

function wrap(c, text, width, lines) {
  const out = ['']; for (const word of text.split(/\s+/)) { const t = out.at(-1) ? `${out.at(-1)} ${word}` : word; if (c.measureText(t).width <= width || !out.at(-1)) out[out.length - 1] = t; else out.push(word); }
  const cut = out.slice(0, lines), last = i => { let s = cut[i], short = s; while (short && c.measureText(short + '…').width > width) short = short.slice(0, -1); return short.trim() + '…'; };
  cut.forEach((s, i) => { if (c.measureText(s).width > width) cut[i] = last(i); }); if (out.length > lines) cut[lines - 1] = last(lines - 1);
  return cut;
}

async function draw() {
  const mine = P, canvas = X.$('#share-img'); if (!mine || !canvas) return;
  const btn = [...X.$('#sheet').querySelectorAll('[data-sh-go]')]; btn.forEach(b => { b.disabled = true; });
  const run = mine.run = (mine.run || 0) + 1, clear = mine.look === 'clear', [W, H] = SIZE[clear ? 'sticker' : mine.format];
  await Promise.all([document.fonts.load('800 90px Inter'), document.fonts.load('600 36px Inter'), loadLogo()]);
  if (P !== mine || mine.run !== run) return;
  canvas.width = W; canvas.height = H; canvas.classList.toggle('clear', clear);
  const c = canvas.getContext('2d'), M = 90, font = (w, s) => { c.font = `${w} ${s}px Inter, system-ui, sans-serif`; };
  if (!clear) {
    if (mine.look === 'photo' && mine.photo) {
      const i = mine.photo, s = Math.max(W / i.width, H / i.height); c.drawImage(i, (W - i.width * s) / 2, (H - i.height * s) / 2, i.width * s, i.height * s);
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(5,9,19,.55)'); g.addColorStop(0.35, 'rgba(5,9,19,.15)'); g.addColorStop(0.6, 'rgba(5,9,19,.45)'); g.addColorStop(1, 'rgba(5,9,19,.88)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    } else {
      const g = c.createLinearGradient(0, 0, W * 0.4, H); g.addColorStop(0, '#14264f'); g.addColorStop(0.55, '#0a1330'); g.addColorStop(1, '#050913'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      const l = c.createRadialGradient(W * 0.85, H * 0.12, 0, W * 0.85, H * 0.12, W * 0.9); l.addColorStop(0, 'rgba(46,123,255,.38)'); l.addColorStop(1, 'rgba(46,123,255,0)'); c.fillStyle = l; c.fillRect(0, 0, W, H);
    }
    if (mine.on.has('figure') && mine.look === 'dark') watermark(c, mine.sport, W, H, mine.format === 'story');
  }
  if (clear || mine.look === 'photo') { c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 18; }
  // Ränder: In einer Story liegen oben und unten Bedienelemente von Instagram.
  const story = !clear && mine.format === 'story', top = story ? 270 : 90, end = H - (story ? 330 : 90), list = mine.values.filter(v => mine.on.has(v.k)), parts = mine.on.has('route') ? mine.d?.route || [] : [];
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
  const shown = mine.on.has('figure') && mine.look === 'dark' || mine.look === 'photo' && mine.photo; if (!parts.length && list.length && !shown) sy = Math.min(sy, y + Math.max(40, (sy - y) / 2)); // ohne Strecke und Sportler in die Mitte
  list.forEach((v, i) => {
    const x = M + (i % cols) * w, ty = sy + Math.floor(i / cols) * rowH; font(800, size);
    c.fillText(v.text, x, ty + 58 + size * 0.86); font(600, 34); c.globalAlpha = 0.8; c.fillText(v.name, x, ty + 42); c.globalAlpha = 1;
  });
  const h = sy - y - 80;
  if (parts.length && h > 120) {
    const lines = fitRoute(parts, M + 20, y + 40, W - 2 * M - 40, h); c.lineJoin = c.lineCap = 'round';
    const path = () => { c.beginPath(); for (const l of lines) l.forEach(([a, b], i) => (i ? c.lineTo(a, b) : c.moveTo(a, b))); c.stroke(); };
    if (!clear) { c.strokeStyle = 'rgba(46,123,255,.35)'; c.lineWidth = 30; path(); } c.strokeStyle = clear || mine.look === 'photo' ? '#fff' : '#5c98ff'; c.lineWidth = 11; path();
  }
  c.shadowBlur = 0; c.shadowColor = 'transparent';
  const blob = await new Promise(r => canvas.toBlob(r, clear ? 'image/png' : 'image/jpeg', 0.92)); if (P !== mine || mine.run !== run || !blob) return;
  mine.file = new File([blob], `training-${mine.date}.${clear ? 'png' : 'jpg'}`, { type: blob.type }); btn.forEach(b => { b.disabled = false; });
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
    ${seg('look', 'Hintergrund', 'dark', [['dark', 'Dunkel'], ['photo', 'Foto'], ['clear', 'Ohne']])}
    <label class="stack" data-sh="photo" hidden><span class="small">Foto auswählen</span><input class="plainfield" type="file" accept="image/*"></label>
    <div data-sh="format">${seg('format', 'Format', 'story', [['story', 'Story'], ['post', 'Beitrag']])}</div>
    <p class="soft small" data-sh="clear" hidden>So kannst du die Werte über dein eigenes Foto legen: Tippe auf „Kopieren“, öffne in Instagram deine Story mit Foto und füge das Bild dort ein.</p>
    <label class="stack"><span class="small">Titel</span><input class="plainfield" name="title" maxlength="60" value="${esc(t.name)}"></label>
    <fieldset><legend>Was soll drauf?</legend><div class="chips">${chips.map(([k, l]) => `<label class="chip"><input type="checkbox" name="on" value="${k}" ${P.on.has(k) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    ${has ? `<p class="${ends ? 'soft small' : 'banner'}">${ends ? 'Start, Ziel und deine privaten Orte sind nicht auf dem Bild. Andere könnten die Strecke an ihrer Form trotzdem erkennen.' : 'Achtung: Start und Ziel sind bei dir sichtbar, auch auf diesem Bild. Ändern kannst du das unter „Mehr“.'}</p>` : ''}
    <p class="error" role="alert"></p>
    <button type="button" class="btn main" data-sh-go="send" disabled>${canShare() ? 'Teilen' : 'Bild speichern'}</button>
    <button type="button" class="btn" data-sh-go="copy" hidden disabled>Kopieren</button>
    <button type="button" class="btn" data-unit="${esc(t.u.id)}">Zurück zur Einheit</button>
    <p class="soft small">Das Bild entsteht auf deinem Gerät. Es verlässt dein Handy erst, wenn du es teilst.</p></div>`);
  const root = $('#share'), err = root.querySelector('.error'), part = k => root.querySelector(`[data-sh=${k}]`), show = () => {
    part('photo').hidden = P.look !== 'photo'; part('format').hidden = P.look === 'clear'; part('clear').hidden = P.look !== 'clear';
    root.querySelector('[data-sh-go=copy]').hidden = P.look !== 'clear' || !window.ClipboardItem;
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
    const go = e.target.closest('[data-sh-go]')?.dataset.shGo; if (!go || !P?.file) return; err.textContent = '';
    if (go === 'copy') { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': P.file })]); X.toast('Kopiert'); } catch { err.textContent = 'Kopieren geht hier nicht. Tippe stattdessen auf „Teilen“ und sichere das Bild.'; } return; }
    if (navigator.canShare?.({ files: [P.file] })) { try { await navigator.share({ files: [P.file] }); return; } catch (x) { if (x.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(P.file); a.download = P.file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  });
  draw().catch(() => { err.textContent = 'Das Bild ließ sich nicht erstellen.'; });
}
