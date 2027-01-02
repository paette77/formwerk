// KI-Plan bis zum Rennen (seit 1.35): Rennen, Sportart und Distanz wählen, Fortschritt ansehen, prüfen, übernehmen.
// Geplant wird auf dem Server, seit 1.53 in Blöcken von vier Wochen. Hier wird nichts gespeichert.
let F, plan = null, watching = false;
const esc = v => F.esc(v), COST = 0.2; // US-Dollar je Woche, solange es noch keine eigenen Kosten gibt (Annahme)
const MIX = { run: { swim: 0, ride: 15, run: 70, strength: 15 }, road: { swim: 0, ride: 85, run: 0, strength: 15 }, gravel: { swim: 0, ride: 85, run: 0, strength: 15 } }; // wie in worker/src/raceplan.js
const KEYS = ['swim', 'ride', 'run', 'strength'];
const state = () => F.S.data?.status?.racePlan || null, sheet = () => F.$('#rplan'), direct = () => F.S.data.status.owner === false;
const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const monday = d => add(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
const day = (d, o = { day: 'numeric', month: 'long', year: 'numeric' }) => F.dayText(d, o);
const block = n => (n <= 5 ? n : 4); // wie blockEnd in worker/src/raceplan.js
const short = d => day(d, { day: 'numeric', month: 'long' });
const weeksOf = n => (n === 1 ? '1 Woche' : `${n} Wochen`);
export const mixOf = r => (r && MIX[F.sportOfRace(r.type)] ? r.focus || MIX[F.sportOfRace(r.type)] : F.S.data.goal?.focus);
export function init(f) {
  F = f;
  F.forms.rpstart = send; F.forms.rpchange = sendChange;
  document.addEventListener('change', e => {
    const f = e.target.form; if (f?.id !== 'rpstart') return;
    if (e.target.name === 'rprace') start(e.target.value);
    else if (e.target.name === 'rsport') { const m = MIX[e.target.value]; f.querySelector('[data-own]').hidden = !m; f.querySelector('[data-goalmix]').hidden = !!m; if (m) KEYS.forEach(k => { f['m_' + k].value = m[k]; }); }
    else if (e.target.name === 'rpfrom' || e.target.name === 'auto') amount(f);
  });
  document.addEventListener('input', e => { if (e.target.name === 'note' && e.target.form?.id === 'rpstart') amount(e.target.form); });
  document.addEventListener('click', e => {
    const b = e.target.closest?.('button[data-rp]'); if (!b || b.disabled) return;
    ({ start: () => (state() ? show(b) : start()), show: () => show(b), newrace: () => F.raceSheet({}, true), stop: () => act(b, 'stop', 'Angehalten'), go: () => act(b, 'go', 'Es geht weiter'), apply: () => act(b, 'apply', 'Übernommen'), next: () => act(b, 'next', 'Die KI plant'), undo: () => act(b, 'undo', 'Zurückgenommen'), change, back: () => draw(true),
      auto: () => act(b, 'auto', b.dataset.on ? 'Automatisch weiterplanen ist an' : 'Automatisch weiterplanen ist aus', { on: !!b.dataset.on }),
      end: () => { if (b.dataset.sure) return act(b, 'end', 'Plan beendet'); b.dataset.sure = '1'; b.textContent = 'Wirklich beenden?'; },
      discard: () => { if (b.dataset.sure) return act(b, 'discard', 'Verworfen'); b.dataset.sure = '1'; b.textContent = 'Wirklich verwerfen?'; } })[b.dataset.rp]?.();
  });
}

// ---------- Karten im Kalender ----------
export function card() {
  const s = state();
  if (!s) return '';
  if (s.state === 'on') {
    if (!s.open && !s.undo) return ''; // gerade gibt es nichts zu tun
    const text = s.undo ? `Dein Plan steht bis ${short(s.until)} im Kalender. Passt etwas nicht, kannst du die letzte Änderung zurücknehmen.` : s.auto ? `Die nächsten Wochen kommen ab ${short(s.due)}. Ist etwas anders, sag es vorher.` : `Dein Plan endet am ${short(s.until)}. Du kannst die nächsten Wochen planen lassen.`;
    return F.card(`<div class="stack"><div><h2>${s.undo ? 'Neue Wochen im Kalender' : 'Dein Plan bis zum Rennen'}</h2><p class="soft small names">${esc(s.name)}, ${day(s.date)}</p><p class="small">${text}</p></div><button class="btn main" data-rp="show">Plan ansehen</button></div>`, 'wide');
  }
  const [title, text] = { run: [s.redo ? 'Die KI passt deinen Plan an' : s.follow ? 'Die KI plant deine nächsten Wochen' : 'Die KI plant bis zum Rennen', `${s.done} von ${weeksOf(s.total)} fertig`], ready: [s.redo ? 'Dein angepasster Plan ist da' : s.follow ? 'Deine nächsten Wochen sind geplant' : 'Dein Plan bis zum Rennen ist fertig', 'Sieh ihn dir an und übernimm ihn in den Kalender.'], stop: ['Der Plan bis zum Rennen ist angehalten', esc(s.message) || `${s.done} von ${weeksOf(s.total)} fertig`] }[s.state];
  return F.card(`<div class="stack"><div><h2>${title}</h2><p class="soft small names">${esc(s.name)}, ${day(s.date)}</p><p class="small">${text}</p></div>${s.state === 'ready' ? '' : bar(s)}<button class="btn main" data-rp="show">Plan ansehen</button></div>`, 'wide');
}
// Gibt es den Plan bis zum Rennen auf diesem Server?
export const ready = () => !!F.S.data.season && 'racePlan' in F.S.data.status;
const bar = s => `<div class="bar"><i style="width:${Math.max(3, s.done / s.total * 100)}%"></i></div>`;

// ---------- Rennen und Vorgaben wählen ----------
const radio = (name, value, label, on) => `<label class="chip"><input type="radio" name="${name}" value="${esc(value)}" ${on ? 'checked' : ''}>${label}</label>`;
const count = f => Math.max(0, Math.round((Date.parse(monday(f.dataset.date)) - Date.parse(monday(F.S.data.today))) / 6048e5) + (f.rpfrom.value === 'next' ? 0 : 1));
function amount(f) {
  if (F.S.data.status.member) { const n = count(f); F.$('#rpcost').textContent = block(n) < n ? `Zuerst ${block(n)} von ${weeksOf(n)}` : weeksOf(n); F.$('#rpsum').innerHTML = `${block(n) < n ? `<p class="small">Die KI plant in Blöcken von vier Wochen. ${f.auto.checked ? 'Eine Woche vor dem Ende kommt der nächste.' : 'Die nächsten stößt du später selbst an.'}</p>` : ''}<p class="soft small">Die KI braucht meist ein bis fünf Minuten je Woche. Du kannst die App dabei schließen.</p>`; return; }
  const n = count(f), ai = F.S.data.status.ai, each = (ai?.avg || COST) * (f.elements.note.value.trim() ? 2 : 1); // mit Freitext zwei Anfragen je Woche
  F.$('#rpcost').textContent = `${block(n) < n ? `Zuerst ${block(n)} von ${weeksOf(n)}` : weeksOf(n)}, geschätzt etwa ${F.usd(block(n) * each)}`;
  F.$('#rpsum').innerHTML = `${block(n) < n ? `<p class="small">Die KI plant in Blöcken von vier Wochen. ${f.auto.checked ? `Eine Woche vor dem Ende kommt der nächste. Alle ${n} Wochen zusammen kosten geschätzt etwa ${F.usd((block(n) + (n - block(n)) / 2) * each)}, weil spätere Blöcke als Sammelauftrag die Hälfte kosten.` : 'Die nächsten stößt du später selbst an.'}</p>` : ''}<p class="soft small">${ai?.avg ? 'Gerechnet mit deinen bisherigen Kosten je KI-Anfrage.' : 'Grobe Schätzung, weil es noch keine eigenen Werte gibt.'} Deine Kostengrenze unter „Mehr“ gilt auch hier. Die KI braucht meist ein bis fünf Minuten je Woche. Du kannst die App dabei schließen.</p>`;
}
export function start(id) {
  if (!F.S.data.status.aiKey || !F.S.data.goal) return F.aiSheet(monday(F.S.data.today)); // erklärt den Schlüssel oder fragt das Ziel ab
  const races = F.S.data.season.races.filter(r => r.date > F.S.data.today), r = races.find(x => x.id === id) || races.find(x => x.id === F.S.data.season.main) || races[0];
  if (!r) return F.planSwap(`<div class="stack" data-aiplan>${F.aiHead(true)}<p>Trag zuerst das Rennen ein, auf das du trainieren willst.</p><button class="btn main" data-rp="newrace">Rennen eintragen</button>${F.aiRemove()}</div>`);
  const own = MIX[F.sportOfRace(r.type)], mix = own ? mixOf(r) : MIX.run;
  F.planSwap(`<form id="rpstart" class="stack" style="gap:20px" data-date="${r.date}">
    ${F.aiHead(true)}
    <fieldset><legend>Für welches Rennen?</legend><div class="racepick">${races.map(x => `<label class="chip"><input type="radio" name="rprace" value="${esc(x.id)}" ${x.id === r.id ? 'checked' : ''}><b class="names">${esc(x.name)}</b><span class="small">${day(x.date)} · ${F.raceName(x)}</span></label>`).join('')}</div><button type="button" class="btn" data-rp="newrace">Neues Rennen eintragen</button></fieldset>
    ${F.raceKind(r)}
    <label class="field">Stunden in der stärksten Woche<input name="peak" type="text" inputmode="decimal" autocomplete="off" value="${F.plain(r.peak)}"></label>
    <fieldset><legend>Womit beginnen?</legend><div class="chips">${radio('rpfrom', 'this', 'Diese Woche', true)}${radio('rpfrom', 'next', 'Nächste Woche', false)}</div></fieldset>
    ${F.stylePick(F.S.data.goal.style)}
    <p class="soft small" data-goalmix ${own ? 'hidden' : ''}>Schwerpunkte und Zielzeit kommen aus „Ziel und Schwerpunkte“ im Kalender unter „Saison“.</p>
    <div class="stack" data-own ${own ? '' : 'hidden'}><label class="field">Zielzeit oder Zusatz (freiwillig)<input name="rptime" type="text" maxlength="40" autocomplete="off" placeholder="z. B. unter 4 Stunden" value="${esc(r.time || '')}"></label>
      <fieldset><legend>Schwerpunkte in Prozent (zusammen 100)</legend><div class="pair">${KEYS.map(k => `<label class="field">${F.SPORTS[k]}<input name="m_${k}" type="text" inputmode="numeric" autocomplete="off" value="${mix[k]}"></label>`).join('')}</div><p class="soft small">Eine Sportart mit 0 plant die KI nicht.</p></fieldset></div>
    ${F.focusPick()}
    ${F.noteField(true)}
    ${F.prio(r) === 'A' ? '' : '<p class="banner info small">Dieses Rennen wird dabei zum A-Wettkampf, damit Phasen und Stunden darauf zulaufen.</p>'}
    <div id="rpsum"></div>
    <label class="check"><input type="checkbox" name="auto"><span>Automatisch weiterplanen: Alle vier Wochen darf mein Server die Angaben unten wieder an Anthropic (USA) schicken, auch wenn ich die App nicht öffne. Das kann ich jederzeit abschalten.</span></label>
    <p class="soft small">Phasen und Stunden stehen bis zum Rennen fest und werden nie von selbst gekürzt. ${direct() ? 'Die Wochen kommen direkt in deinen Kalender.' : 'Jeder Block kommt erst als Vorschlag.'}</p>
    <p class="soft small">An Anthropic (USA) gehen für jede Woche: ob du nach einer Pause wieder einsteigst (nie der Grund), Sportart, Distanz und Datum des Rennens, Ziel, Zielzeit, Trainingskonzept, Schwerpunkte, Wünsche, Phase, Wochenstunden, deine Trainingszeiten der letzten Wochen, selbst geplante Einheiten (Tag, Sportart, Dauer, Distanz) und was die KI für die Wochen davor geplant hat. Aus dem Profil: Zeiten je Wochentag, Ruhe- und Schwimmtage, Obergrenze. Fürs Krafttraining: Schwerpunkte, Krafterfahrung, Anzahl pro Woche, Studio- und Zuhause-Tage, Geräte und die Liste der Übungen. Nicht der Name des Rennens, keine Messwerte wie HRV, Puls oder Schlaf und keine Leistungswerte wie FTP.</p>
    ${F.aiRemove()}
    <div class="foot">${F.ERR}<p id="rpcost" class="small"></p><button class="btn main">Plan erstellen</button></div></form>`);
  amount(F.$('#rpstart'));
}
async function send(f, btn) {
  const d = new FormData(f), err = F.$('#sheet .error'), say = t => { err.textContent = t; }, peak = F.decimal(d.get('peak')), own = !!MIX[d.get('rsport')], km = d.get('km')?.trim();
  if (!(peak >= 1 && peak <= 40)) return say('Bitte zwischen 1 und 40 Stunden angeben.');
  if (km && !(F.decimal(km) >= 1 && F.decimal(km) <= 2000)) return say('Bitte die Strecke in Kilometern angeben.');
  const mix = Object.fromEntries(KEYS.map(k => [k, Number(d.get('m_' + k).trim() || 0)]));
  if (own && (!Object.values(mix).every(v => Number.isInteger(v) && v >= 0) || KEYS.reduce((a, k) => a + mix[k], 0) !== 100)) return say('Die Schwerpunkte müssen ganze Zahlen sein und zusammen 100 ergeben.');
  if (!count(f)) return say('Bis zum Rennen ist es weniger als eine Woche. Beginne mit dieser Woche.');
  const note = d.get('note').trim();
  if (note && !d.has('noteok')) return say('Bitte stimme zu, dass dein Text an Anthropic geht, oder lösche ihn.');
  const body = { action: 'start', race: d.get('rprace'), type: d.get('type'), peak, start: d.get('rpfrom'), style: d.get('style') || '', strength: d.getAll('focus'), note, noteOk: !!note, auto: d.has('auto'), ...(own ? { km: km ? F.decimal(km) : null, focus: mix, time: d.get('rptime') } : {}) };
  if (await F.submit(btn, err, async () => { await F.saveShare(f); return F.post('/v1/ai-race', body, 'Die KI plant'); })) { plan = null; draw(); watch(); refresh().catch(() => { /* der nächste Durchgang versucht es wieder */ }); }
}

// ---------- Fortschritt und Entwurf ----------
async function refresh() {
  const run = F.S.run, before = state()?.state, r = await F.api('GET', '/v1/ai-race', null, { wait: 30000 });
  if (run !== F.S.run) return;
  plan = r.plan;
  if (plan) { const { weeks, ...s } = plan; F.S.data.status.racePlan = s; } else F.S.data.status.racePlan = null;
  if (sheet()) draw(); else if (before === 'run' && ['ready', 'on'].includes(plan?.state)) F.toast(plan.state === 'on' ? 'Deine Wochen stehen im Kalender' : 'Dein Plan ist fertig');
  if (before === 'run' && plan?.state === 'on') F.reload(); // neue Einheiten laden
  F.render();
}
export async function watch() {
  if (watching || state()?.state !== 'run') return;
  watching = true;
  const run = F.S.run;
  try {
    for (let i = 0; run === F.S.run && state()?.state === 'run'; i++) {
      await new Promise(ok => setTimeout(ok, i < 3 ? 2000 : 10000));
      if (run !== F.S.run || document.hidden) continue;
      try { await refresh(); } catch (e) { if (!e.offline) throw e; }
    }
  } catch { /* beim nächsten Laden geht es weiter */ } finally { watching = false; }
}
async function show(b) { if (await F.submit(b, null, refresh) && state()) draw(); }
async function act(b, action, done, more = {}) {
  if (!await F.submit(b, F.$('#sheet .error'), () => F.post('/v1/ai-race', { action, ...more }, done))) return;
  if (['apply', 'discard', 'end', 'undo'].includes(action)) { plan = null; F.closeSheet(); return; }
  await refresh().catch(() => { /* bleibt beim alten Stand */ }); draw(); watch();
}
const total = w => w.units.reduce((n, u) => n + u.dur, 0);
function week(w, i) {
  const head = `<span><b>Woche ${i + 1}</b> <span class="soft small">ab ${day(w.monday, { day: 'numeric', month: 'short' })}${w.phase ? ` · ${F.PHASES[w.phase] || w.phase}` : ''}</span></span><span class="small nowrap">${w.placed ? 'im Kalender' : w.done ? `${F.dur(total(w))} h` : w.open ? `${F.plain(Math.round(w.hours * 10) / 10)} h, folgt` : 'offen'}</span>`;
  if (!w.done || w.placed) return `<li class="rpweek"><div class="row soft">${head}</div></li>`;
  const units = w.units.map(u => `<li class="unit s-${F.sportKey(u.sport)}">${F.lines(F.sportKey(u.sport), u.name, `${day(u.date, { weekday: 'long', day: 'numeric', month: 'short' })} · ${F.info(u.sport, u)}`, esc(u.note))}${u.gone?.length ? `<p class="small">Nicht mehr dabei: ${u.gone.map(esc).join(', ')}</p>` : ''}${F.hasDetail(u) ? `<details><summary class="small">${u.exercises?.length ? 'Übungen' : 'Ablauf'}</summary>${F.detail(u)}</details>` : ''}</li>`).join('');
  return `<li class="rpweek"><details data-w="${w.monday}"><summary>${head}</summary><div class="stack">${w.summary ? `<p>${esc(w.summary)}</p>` : ''}${w.power ? `<p><b>Krafttraining:</b> ${esc(w.power)}</p>` : ''}<p class="soft small">Vorgabe ${F.plain(Math.round(w.hours * 10) / 10)} h für die ganze Woche${w.intensity ? ` · ${w.intensity.easy} % locker, ${100 - w.intensity.easy} % intensiv` : ''}</p>${w.hints.length ? `<div class="banner"><div><p><b>Bitte prüfen</b></p>${w.hints.map(h => `<p class="small">${esc(h)}</p>`).join('')}</div></div>` : ''}${w.check ? `<div><p><b>Prüfung der Krafteinheiten</b></p><p class="small">${esc(w.check)}</p><p class="soft small">Von einer KI, keine Behandlung.</p></div>` : ''}${units ? `<ul class="units">${units}</ul>` : '<p class="soft">Keine Einheiten von der KI.</p>'}</div></details></li>`;
}
// ---------- Etwas ist anders ----------
// Nur was der Nutzer hier angibt, ändert die Stunden. An die KI geht davon nur das Ergebnis und bei Zustimmung der Text.
function change() {
  const c = plan?.change || {}, today = F.S.data.today;
  F.openSheet('Was ist anders?', `<form id="rpchange" class="stack" style="gap:20px">
    <p>Dein Plan folgt den Phasen bis zum Rennen. Füll nur aus, was zutrifft.</p>
    <fieldset><legend>Warst du krank oder hast länger pausiert?</legend><div class="chips">${[['', 'Nein'], ['short', 'Unter 1 Woche'], ['mid', '1 bis 2 Wochen'], ['long', 'Länger']].map(([v, l]) => radio('pause', v, l, !v)).join('')}</div><p class="soft small">Die nächsten ein bis drei Wochen werden dann kürzer und locker. Wie viel, ist ein Richtwert. Frag im Zweifel deine Ärztin oder deinen Arzt, wann du wieder trainieren kannst.</p></fieldset>
    <fieldset><legend>Freie Tage, zum Beispiel Urlaub</legend><div class="pair"><label class="field">Von<input name="from" type="date" min="${today}" value="${esc(c.off?.from || '')}"></label><label class="field">Bis<input name="to" type="date" min="${today}" value="${esc(c.off?.to || '')}"></label></div></fieldset>
    <label class="field">Höchstens Stunden pro Woche (freiwillig)<input name="max" type="text" inputmode="decimal" autocomplete="off" value="${F.plain(c.max)}"></label>
    ${F.noteField(true)}
    <p class="soft small">Betroffene Wochen plant die KI gleich neu, das kostet wie ein neuer Entwurf. Der nächste Block rechnet deine Angaben mit ein. Krankheit, Urlaub und deine Obergrenze bleiben auf deinem Server, die KI bekommt nur die fertigen Stunden und Tage und ob du nach einer Pause wieder einsteigst.</p>
    <div class="foot">${F.ERR}<button class="btn main">Plan anpassen</button><button type="button" class="btn" data-rp="back">Zurück</button></div></form>`);
}
async function sendChange(f, btn) {
  const d = new FormData(f), err = F.$('#sheet .error'), say = t => { err.textContent = t; }, max = d.get('max').trim(), note = d.get('note').trim();
  if (!d.get('from') !== !d.get('to')) return say('Bitte gib für die freien Tage Anfang und Ende an.');
  if (max && !(F.decimal(max) >= 0.5 && F.decimal(max) <= 40)) return say('Bitte zwischen 0,5 und 40 Stunden angeben.');
  if (!d.get('pause') && !d.get('from') && !max && !note) return say('Bitte gib an, was anders ist.');
  if (note && !d.has('noteok')) return say('Bitte stimme zu, dass dein Text an Anthropic geht, oder lösche ihn.');
  const body = { action: 'change', pause: d.get('pause'), from: d.get('from'), to: d.get('to'), max: max ? F.decimal(max) : null, note, noteOk: !!note };
  if (!await F.submit(btn, err, async () => { await F.saveShare(f); return F.post('/v1/ai-race', body, 'Gespeichert'); })) return;
  plan = null; await refresh().catch(() => { /* der nächste Durchgang versucht es wieder */ }); draw(true); watch();
}
// Übernommen: Der Plan steht im Kalender und wartet auf den nächsten Block.
function onText(s) {
  const rest = s.due ? (s.auto ? `Die nächsten Wochen kommen ab ${short(s.due)}${s.direct ? ' direkt in deinen Kalender' : ' als Vorschlag'}.` : 'Automatisch weiterplanen ist aus.') : 'Alle Wochen bis zum Rennen sind geplant.';
  const c = plan?.change, off = c?.off ? ` Freie Tage: ${short(c.off.from)} bis ${short(c.off.to)}.` : '', max = c?.max ? ` Höchstens ${F.plain(c.max)} Stunden pro Woche.` : '';
  return `Im Kalender bis ${short(s.until)}. ${rest}${off}${max}`;
}
const onButtons = s => `${s.open && !s.auto ? '<button class="btn main" data-rp="next">Nächste Wochen planen</button>' : ''}<button class="btn ${s.open && s.auto ? 'main' : ''}" data-rp="change">Etwas ist anders</button>`;
const onMore = s => `${s.undo ? '<button class="btn" data-rp="undo">Letzte Änderung zurücknehmen</button>' : ''}${s.due ? `<button class="btn" data-rp="auto" ${s.auto ? '' : 'data-on="1"'}>Automatisch weiterplanen ${s.auto ? 'ausschalten' : 'einschalten'}</button>${s.auto ? '' : '<p class="soft small">Dann schickt dein Server alle vier Wochen die Angaben aus dem Datenschutzhinweis an Anthropic (USA), auch wenn du die App nicht öffnest.</p>'}` : ''}<button class="btn" data-rp="end">Plan beenden</button><p class="soft small">Beim Beenden bleibt alles im Kalender.</p>`;
function draw(force = false) {
  const s = state(); if (!s) return;
  const mark = [s.state, s.done, s.message, s.auto, s.undo, plan?.weeks.length].join(); if (!force && sheet()?.dataset.mark === mark) return; // nichts Neues
  const open = [...document.querySelectorAll('#rplan details[data-w][open]')].map(d => d.dataset.w), body = F.$('#sheet .body'), top = sheet() ? body?.scrollTop : 0, weeks = plan?.weeks || [], some = weeks.some(w => w.units.length);
  const text = { on: s.state === 'on' && onText(s), run: s.later ? 'Die KI plant im Hintergrund. Das kann einige Stunden dauern, du bekommst eine Mitteilung, wenn du sie eingeschaltet hast.' : 'Die KI plant gerade, meist ein bis fünf Minuten je Woche. Du kannst die App schließen.', ready: s.all > s.total ? 'Der Vorschlag ist fertig. Tippe auf eine Woche, um sie anzusehen.' : 'Alle Wochen sind geplant. Tippe auf eine Woche, um sie anzusehen.', stop: esc(s.message) || 'Angehalten. Du kannst weiterplanen oder die fertigen Wochen übernehmen.' }[s.state];
  const main = s.state === 'on' ? onButtons(s) : s.state === 'run' ? '<button class="btn" data-rp="stop">Anhalten</button>' : `${s.state === 'stop' ? '<button class="btn main" data-rp="go">Weiterplanen</button>' : ''}${some || s.state === 'ready' ? `<button class="btn ${s.state === 'ready' ? 'main' : ''}" data-rp="apply">${s.state === 'ready' ? 'In den Kalender übernehmen' : 'Fertige Wochen übernehmen'}</button>` : ''}`;
  const html = `<div id="rplan" class="stack" data-mark="${esc(mark)}"><div><h3 class="names">${esc(s.name)}</h3><p class="soft small">${day(s.date)}</p></div><p>${text}</p>${['ready', 'on'].includes(s.state) ? '' : `${bar(s)}<p class="soft small">${s.done} von ${weeksOf(s.total)} fertig</p>`}<ul class="rpweeks">${weeks.map(week).join('')}</ul>
    ${s.state === 'on' ? onMore(s) : ''}<p class="soft small">Von einer KI erzeugt. Prüfe den Plan, bevor du ihn übernimmst. Frühere KI-Einheiten in diesen Wochen ab heute werden ersetzt, selbst geplante bleiben. Einzelne Wochen kannst du später unter „KI-Coach“ neu planen.</p><div class="foot">${F.ERR}${main}${s.state === 'on' ? '' : '<button class="btn" data-rp="discard">Verwerfen</button>'}</div></div>`;
  if (sheet()) body.innerHTML = html; else F.openSheet('Plan bis zum Rennen', html); // offen: nur den Inhalt tauschen, sonst blendet das Fenster jedes Mal neu ein
  for (const d of document.querySelectorAll('#rplan details[data-w]')) d.open = open.includes(d.dataset.w);
  if (top) F.$('#sheet .body').scrollTop = top;
}
