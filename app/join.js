// Einladung annehmen, Einwilligungen, KI-Coach mit Plus und die Seite „Einladungen“ für den Besitzer.
// Lädt erst, wenn es gebraucht wird. Passwort und Einladungslink werden nie auf dem Gerät gespeichert.
let A, list = null, error = '', way = 'pass';
export const init = tools => { A = tools; };
const box = (name, text, on = false, must = false) => `<label class="check top"><input type="checkbox" name="${name}" ${on ? 'checked' : ''} ${must ? 'required' : ''}><span>${text}</span></label>`;
const privacy = '<button type="button" class="link" data-act="privacy">Datenschutzhinweis lesen</button> <button type="button" class="link" data-act="legal">Impressum</button>';
// Derselbe Wortlaut bei der Einladung und später. Ändert sich der Inhalt, CONSENT in index.js erhöhen.
const DATA = who => `Ich willige ein, dass ${A.esc(who)} meine Trainings- und Gesundheitsdaten in dieser App speichert und auswertet, zum Beispiel Puls, Schlaf, Gewicht, Beschwerden und Einheiten. Das ist freiwillig. Ich kann es jederzeit beenden, indem ich mein Konto lösche.`;
const AI = 'Ich willige ein, dass der KI-Coach Angaben zu meinem Training an Anthropic in die USA schickt, um meinen Plan zu erstellen. Messwerte wie Puls, Schlaf und Gewicht und mein Name gehen nie mit. Das ist freiwillig und jederzeit abschaltbar.';
const ADULT = 'Ich bin mindestens 18 Jahre alt.';
const hello = (title, text) => `<div style="padding:28px 4px 8px"><img src="icon.svg" alt="" width="72" height="72" style="border-radius:18px;display:block;margin-bottom:20px"><h1>${title}</h1><p class="soft">${text}</p></div>`;

// ---------- Einladung annehmen ----------
export async function open() {
  const mine = A.S.invite; way = 'pass';
  try { const r = await A.api('POST', '/v1/invite-open', { token: mine.token }); A.S.legal = r.operator; Object.assign(mine, r); } catch (e) { mine.error = e.message; }
  if (A.S.invite === mine) A.render();
}
export function view() {
  const i = A.S.invite;
  if (i.error) return hello('Einladung', 'Das hat nicht geklappt.') + A.card(`<div class="stack"><p>${A.esc(i.error)}</p><button class="btn" data-join="again">Noch einmal versuchen</button><button class="btn" data-join="leave">Zur Anmeldung</button></div>`);
  if (!i.mail) return A.card('<p class="soft">Die Einladung wird geprüft …</p>');
  return hello('Willkommen', `${A.esc(i.operator.name)} hat dich zum TRI[A]HOLIC365 Coach eingeladen.`)
    + `<form class="card stack" id="join"><h2>Dein Konto</h2><p class="names"><b>${A.esc(i.mail)}</b></p><input type="text" name="username" autocomplete="username" value="${A.esc(i.mail)}" hidden>
      <p>Wie möchtest du dich anmelden?</p>${i.codes ? `<div class="seg" role="group" aria-label="Wie möchtest du dich anmelden?"><button type="button" data-join="pass" aria-pressed="true">Passwort</button><button type="button" data-join="code" aria-pressed="false">Code per E-Mail</button></div>` : ''}
      <div class="stack" data-pass><label class="field">Passwort<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></label><label class="field">Passwort noch einmal<input name="again" type="password" autocomplete="new-password" maxlength="200" required></label><p class="soft small">Mindestens zwölf Zeichen. Am besten nimmst du den Vorschlag deiner Passwörter-App.</p></div>
      <p class="soft small" data-code hidden>Bei jeder Anmeldung bekommst du einen Code an deine E-Mail-Adresse. Ein Passwort kannst du später festlegen.</p>
      <h2>Deine Daten</h2>${box('adult', ADULT, false, true)}${box('data', DATA(i.operator.name), false, true)}${i.plus ? `<h2>KI-Coach</h2>${box('ai', AI)}` : ''}
      <div class="links">${privacy}</div>${A.ERR}<button class="btn main">Konto anlegen</button></form>`;
}

// ---------- Einwilligung nachholen ----------
// Nur nötig, wenn sie fehlt oder der Hinweis sich geändert hat. Export, Löschen und Abmelden gehen auch ohne.
export const consentView = () => hello('Deine Einwilligung', 'Ohne sie darf die App nicht mit deinen Daten arbeiten.')
  + `<form class="card stack" id="consent">${box('adult', ADULT, false, true)}${box('data', DATA(A.S.legal?.name || 'der Betreiber'), false, true)}<div class="links">${privacy}</div>${A.ERR}<button class="btn main">Zustimmen und weiter</button></form>
    ${A.card('<div class="stack"><h2>Du möchtest nicht zustimmen?</h2><p class="soft small">Dann bleibt alles gesperrt. Du kannst deine Daten mitnehmen oder dein Konto löschen.</p><button class="btn" data-act="export">Daten exportieren</button><button class="btn t-red" data-act="wipe">Konto löschen</button><button class="btn" data-act="disconnect">Abmelden</button></div>')}`;

// ---------- KI-Coach ----------
const NEEDS = 'Ziel, Wettkampf, Phase, Stunden und Dauer deiner letzten Einheiten, freie Zeiten, Ruhe- und Schwimmtage, Angaben zum Krafttraining';
const ask = '<p>Der KI-Coach erstellt deine Trainingswochen mit einer KI von Anthropic.</p>';
const aiForm = monday => `<form id="aiyes" class="stack" data-monday="${A.esc(monday || '')}">${ask}<p class="soft small">An Anthropic (USA) gehen zum Beispiel: ${NEEDS}. Alles im Einzelnen steht im Datenschutzhinweis.</p>${box('ai', AI, false, true)}<div class="links">${privacy}</div>${A.ERR}<button class="btn main">Zustimmen</button></form>`;
const noPlus = () => `<p>Der KI-Coach gehört zu Plus. Dein Konto hat kein Plus.</p>${A.S.data.status.operator ? `<p class="soft small names">Fragen dazu beantwortet ${A.esc(A.S.data.status.operator.name)}: ${A.esc(A.S.data.status.operator.mail)}</p>` : ''}<p class="soft small">Einheiten planen kannst du im Kalender auch selbst.</p>`;
export function aiSheet(monday, rest = '') {
  const m = A.S.data.status.member;
  A.openSheet('KI-Coach', `<div class="stack" data-aiplan>${!m.plus ? noPlus() : m.ai ? '<p>Der KI-Coach ist gerade nicht verfügbar. Bitte versuche es später noch einmal.</p>' : aiForm(monday)}${rest}</div>`);
}
export function aiView() {
  const m = A.S.data.status.member;
  if (!m.plus) return A.card(`<div class="stack">${noPlus()}</div>`);
  return A.card(m.ai ? `<div class="stack"><h2>Dein Umfang in diesem Monat</h2><p class="big">${m.weeks} von ${m.of}</p><p>einzelne Wochen übrig</p><p class="soft small">Dazu kommt ein laufender Plan bis zum Rennen. Ab dem 1. des Monats geht es wieder von vorn los.</p></div>` : aiForm(''))
    + (m.ai ? A.card(`<div class="stack"><h2>Deine Zustimmung</h2><p class="soft small">Seit ${A.dayText(new Date(m.ai).toLocaleDateString('sv-SE'), { day: 'numeric', month: 'long', year: 'numeric' })}. Schaltest du sie aus, geht nichts mehr an Anthropic. Ein laufender Plan hält an, Einheiten im Kalender bleiben.</p><p class="error" role="alert"></p><button class="btn" data-join="aioff">Zustimmung ausschalten</button></div>`) : '');
}

// ---------- Einladungen verwalten, nur für den Besitzer ----------
export async function loadInvites() {
  list = null; error = ''; A.render();
  try { list = await A.api('GET', '/v1/invites'); } catch (e) { error = e.message; }
  A.render();
}
const day = at => A.dayText(new Date(at).toLocaleDateString('sv-SE'), { day: 'numeric', month: 'short', year: 'numeric' });
export function invitesView() {
  if (!list) return A.card(error ? `<div class="stack"><p>${A.esc(error)}</p><button class="btn" data-join="reload">Noch einmal versuchen</button></div>` : '<p class="soft">Einen Moment …</p>');
  const { ready, invites, accounts, cost } = list, ok = ready.operator && ready.mail;
  const person = (p, sub, what, label) => `<li class="row wheel"><span class="names">${A.esc(p.mail)}<br><span class="soft small">${p.plus ? 'Plus' : 'Ohne Plus'} · ${sub}</span></span><button class="btn" data-join="${what}" data-mail="${A.esc(p.mail)}" aria-label="${label}: ${A.esc(p.mail)}">${label}</button></li>`;
  return (ok ? A.card('<div class="stack"><h2>Jemanden einladen</h2><p class="soft small">Die Person bekommt eine E-Mail mit einem Link und legt ihr Konto selbst an.</p><button class="btn main" data-join="new">Einladen</button></div>')
    : A.card(`<div class="stack"><h2>Noch nicht eingerichtet</h2><p>Einladen kannst du erst, wenn das hier erledigt ist:</p><ul>${ready.mail ? '' : '<li>Die Domain liegt bei Cloudflare und der E-Mail-Versand ist eingeschaltet.</li>'}${ready.operator ? '' : '<li>Dein Name, deine Anschrift und deine E-Mail-Adresse für Impressum und Datenschutz sind bei Cloudflare eingetragen.</li>'}</ul><p class="soft small">Die Schritte stehen in der Anleitung unter „Andere einladen“.</p></div>`))
    + (invites.length ? A.card(`<div class="stack"><h2>Offene Einladungen</h2><ul class="units">${invites.map(i => person(i, `gilt bis ${day(i.until)}`, 'drop', 'Zurückziehen')).join('')}</ul></div>`) : '')
    + A.card(`<div class="stack"><h2>Konten</h2>${accounts.length ? `<ul class="units">${accounts.map(k => person(k, `seit ${day(k.created)}`, k.plus ? 'plusoff' : 'pluson', k.plus ? 'Plus beenden' : 'Plus geben')).join('')}</ul>` : '<p class="soft">Außer dir hat noch niemand ein Konto.</p>'}<p class="soft small">Trainings- und Gesundheitsdaten der anderen siehst du hier nicht. Mit Plus gibt es den KI-Coach: ein laufender Plan bis zum Rennen und vier einzelne Wochen im Monat.</p></div>`)
    + A.card(`<div class="stack"><h2>KI-Kosten aller Eingeladenen</h2><p class="big">${A.usd(cost.usd)}</p><p class="soft small">Dieser Monat, geschätzt. Bei ${A.usd(cost.limit)} macht der KI-Coach für alle Eingeladenen Pause. Deine eigenen Kosten zählen nicht mit.</p><button class="btn" data-join="limit">Grenze ändern</button></div>`);
}
const change = async body => { list = await A.api('POST', '/v1/invites', body); A.render(); };

export async function click(b) {
  const key = b.dataset.join, mail = b.dataset.mail, f = b.closest('form');
  if (key === 'again') { const i = A.S.invite; A.S.invite = { token: i.token }; A.render(); return open(); }
  if (key === 'leave') { A.S.invite = null; return A.render(); }
  if (key === 'pass' || key === 'code') {
    way = key; f.querySelectorAll('[data-join]').forEach(x => x.setAttribute('aria-pressed', x.dataset.join === key));
    f.querySelector('[data-pass]').hidden = key === 'code'; f.querySelector('[data-code]').hidden = key === 'pass';
    for (const n of ['password', 'again']) f.elements[n].disabled = key === 'code';
    return;
  }
  if (key === 'aioff') { if (await A.submit(b, b.closest('.card').querySelector('.error'), () => A.api('POST', '/v1/consent', { ai: false }))) { A.toast('Ausgeschaltet'); await A.load(); } return; }
  if (key === 'reload') return loadInvites();
  if (key === 'new') return A.openSheet('Einladen', `<form id="invite" class="stack"><label class="field">E-Mail-Adresse<input name="mail" type="email" autocomplete="off" autocapitalize="off" maxlength="254" required></label>${box('plus', 'Mit Plus: Der KI-Coach plant mit. Das kostet dich geschätzt 0,40 bis 3 US-Dollar im Monat.')}<p class="soft small">Der Link gilt sieben Tage und nur einmal. Lade nur Menschen ein, die das möchten.</p>${A.ERR}<button class="btn main">Einladung verschicken</button></form>`);
  if (key === 'limit') return A.openSheet('Grenze für alle Eingeladenen', `<form id="alllimit" class="stack"><label class="field">US-Dollar im Monat<input name="usd" type="text" inputmode="decimal" autocomplete="off" value="${A.num(list.cost.limit, list.cost.limit % 1 ? 2 : 0)}" required></label><p class="soft small">Ein Plan, der gerade rechnet, wird noch fertig. Deshalb kann es etwas mehr werden.</p>${A.ERR}<button class="btn main">Speichern</button></form>`);
  const todo = { drop: { action: 'drop', mail }, pluson: { action: 'plus', mail, plus: true }, plusoff: { action: 'plus', mail, plus: false } }[key];
  if (!todo) return;
  b.disabled = true;
  try { await change(todo); A.toast(key === 'drop' ? 'Zurückgezogen' : 'Gespeichert'); } catch (e) { b.disabled = false; A.toast(e.message); }
}
export const forms = {
  async join(f, btn) {
    const err = f.querySelector('.error'), i = A.S.invite; let r;
    if (way === 'pass' && f.password.value !== f.again.value) { err.textContent = 'Die beiden Passwörter sind verschieden.'; return; }
    if (await A.submit(btn, err, async () => { r = await A.api('POST', '/v1/invite-accept', { token: i.token, ...(way === 'pass' && { password: f.password.value }), adult: f.adult.checked, data: f.data.checked, ai: !!f.ai?.checked }); })) A.enter(r, f);
  },
  async consent(f, btn) { if (await A.submit(btn, f.querySelector('.error'), () => A.api('POST', '/v1/consent', { data: f.data.checked, adult: f.adult.checked }))) { A.S.consent = false; f.remove(); A.load(); } },
  async aiyes(f, btn) {
    if (!await A.submit(btn, f.querySelector('.error'), () => A.api('POST', '/v1/consent', { ai: true }))) return;
    const { monday } = f.dataset; await A.load(); if (monday) A.aiSheet(monday); else A.toast('Der KI-Coach ist an');
  },
  async invite(f, btn) { const mail = f.mail.value.trim(); if (await A.submit(btn, f.querySelector('.error'), () => change({ action: 'add', mail, plus: f.plus.checked }))) { A.closeSheet(); A.toast('Einladung verschickt'); } },
  async alllimit(f, btn) { const usd = f.usd.value.trim().replace(/\./g, '').replace(',', '.'); if (await A.submit(btn, f.querySelector('.error'), () => change({ action: 'limit', usd }))) { A.closeSheet(); A.toast('Gespeichert'); } },
};
