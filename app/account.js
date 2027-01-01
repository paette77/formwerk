// Konto: Anmelden mit Passwort oder Code, dazu die Seite „Konto und Anmeldung“ unter „Mehr“.
// Lädt erst, wenn es gebraucht wird. Passwörter und Codes werden nie auf dem Gerät gespeichert.
let A, info = null, error = '', draft = null; // draft: neue Adresse, auf deren Code die App wartet
export const init = tools => { A = tools; };
export const reset = () => { info = null; error = ''; draft = null; };
export async function load() {
  reset();
  try { info = await A.api('GET', '/v1/account'); } catch (e) { error = e.message; }
  A.render();
}
const byCode = () => info.mailReady && info.verified;

export function view() {
  if (!info) return A.card(error ? `<div class="stack"><p>${A.esc(error)}</p><button class="btn" data-account="again">Noch einmal versuchen</button></div>` : '<p class="soft">Einen Moment …</p>');
  const state = !info.mail ? 'Noch keine hinterlegt.' : info.verified ? 'Bestätigt.' : info.mailReady ? 'Noch nicht bestätigt. Erst danach bekommst du Codes an diese Adresse.' : 'Bestätigen kannst du sie, sobald der E-Mail-Versand eingerichtet ist.';
  return A.card(`<div class="stack"><h2>E-Mail-Adresse</h2>${info.mail ? `<p class="names"><b>${A.esc(info.mail)}</b></p>` : ''}<p class="soft small">${state}</p>
      <button class="btn" data-account="mail">${!info.mail ? 'Adresse hinterlegen' : info.verified || !info.mailReady ? 'Adresse ändern' : 'Adresse bestätigen'}</button></div>`)
    + A.card(`<div class="stack"><h2>Passwort</h2><p class="soft small">${info.password ? 'Du hast ein eigenes Passwort für dein Konto.' : info.mail ? 'Du hast noch kein eigenes Passwort für dein Konto.' : 'Ein eigenes Passwort kannst du festlegen, sobald deine E-Mail-Adresse hinterlegt ist.'}</p>
      ${info.mail ? `<button class="btn" data-account="password">${info.password ? 'Passwort ändern' : 'Passwort festlegen'}</button>` : ''}
      ${info.password && (info.owner || byCode()) ? '<button class="btn" data-account="drop">Passwort entfernen</button>' : ''}</div>`)
    + A.card(`<div class="stack"><h2>So kannst du dich anmelden</h2><ul class="soft small">${info.password ? '<li>mit E-Mail-Adresse und deinem Passwort</li>' : ''}${byCode() ? '<li>mit einem Code per E-Mail</li>' : ''}${info.owner ? '<li>mit dem App-Passwort vom Server, ohne E-Mail-Adresse</li>' : ''}</ul>${info.mailReady ? '' : '<p class="soft small">Der Code per E-Mail kommt dazu, sobald der E-Mail-Versand eingerichtet ist.</p>'}</div>`, 'wide');
}

// Vor jeder Änderung: Passwort oder Code. Sonst könnte jemand mit deinem entsperrten Handy das Konto übernehmen.
const proof = () => `<div data-proof><label class="field">${info.password ? 'Dein jetziges Passwort' : info.owner ? 'Dein App-Passwort' : 'Code aus der E-Mail'}<input name="${info.password || info.owner ? 'proof' : 'proofCode'}" ${info.password || info.owner ? 'type="password" autocomplete="current-password"' : 'type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7"'} required></label></div>
  ${byCode() ? `<button type="button" class="link" data-account="code">${info.password || info.owner ? 'Stattdessen Code per E-Mail' : 'Code senden'}</button>` : ''}`;
const sheets = {
  mail: () => A.openSheet(info.mail ? 'E-Mail-Adresse ändern' : 'E-Mail-Adresse hinterlegen', `<form id="accmail" class="stack"><label class="field">E-Mail-Adresse<input name="mail" type="email" autocomplete="email" autocapitalize="off" maxlength="254" value="${A.esc(info.verified ? '' : info.mail || '')}" required></label>${proof()}<p class="soft small">${info.mailReady ? 'Danach bekommst du einen Code an diese Adresse.' : 'Achte auf Tippfehler, die Adresse lässt sich gerade nicht prüfen.'} Deine anderen Geräte werden danach abgemeldet.</p>${A.ERR}<button class="btn main">Weiter</button></form>`),
  confirm: () => A.openSheet('Code eingeben', `<form id="accconfirm" class="stack"><p>Wir haben einen Code an <b class="names">${A.esc(draft)}</b> geschickt. Er gilt zehn Minuten.</p><label class="field">Code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label><p class="soft small">Kommt nichts an? Schau im Spam-Ordner nach und prüfe die Adresse.</p>${A.ERR}<button class="btn main">Bestätigen</button></form>`),
  password: () => A.openSheet(info.password ? 'Passwort ändern' : 'Passwort festlegen', `<form id="accpassword" class="stack"><input type="text" name="username" autocomplete="username" value="${A.esc(info.mail)}" hidden>${proof()}<label class="field">Neues Passwort<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></label><label class="field">Neues Passwort noch einmal<input name="again" type="password" autocomplete="new-password" maxlength="200" required></label><p class="soft small">Mindestens zwölf Zeichen. Am besten nimmst du den Vorschlag deiner Passwörter-App. Deine anderen Geräte werden danach abgemeldet.</p>${A.ERR}<button class="btn main">Speichern</button></form>`),
  drop: () => A.openSheet('Passwort entfernen?', `<form id="accdrop" class="stack"><p>${byCode() ? 'Danach meldest du dich mit einem Code per E-Mail an.' : 'Danach meldest du dich wieder nur mit dem App-Passwort vom Server an.'} Deine anderen Geräte werden abgemeldet.</p>${proof()}${A.ERR}<button class="btn danger">Passwort entfernen</button></form>`),
};
const save = body => A.api('POST', '/v1/account', body).then(r => { info = { owner: info.owner, ...r.account }; return r; });
const proven = f => (f.proofCode ? { proofCode: f.proofCode.value } : { proof: f.proof.value });
const finish = message => { A.closeSheet(); A.render(); A.toast(message); };

export async function click(b) {
  const key = b.dataset.account;
  if (key === 'again') { reset(); A.render(); return load(); }
  if (key !== 'code') return sheets[key]();
  const f = b.closest('form');
  if (!await A.submit(b, f.querySelector('.error'), () => save({ action: 'proof-code' }))) return;
  f.querySelector('[data-proof]').innerHTML = '<label class="field">Code aus der E-Mail, gerade verschickt<input name="proofCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>';
  b.remove(); f.proofCode.focus();
}
export const forms = {
  async accmail(f, btn) {
    const mail = f.mail.value.trim(); let r;
    if (!await A.submit(btn, f.querySelector('.error'), async () => { r = await save({ action: 'mail', mail, ...proven(f) }); })) return;
    if (r.sent) { draft = mail; sheets.confirm(); } else finish('Gespeichert');
  },
  async accconfirm(f, btn) { if (await A.submit(btn, f.querySelector('.error'), () => save({ action: 'mail-confirm', code: f.code.value }))) { draft = null; finish('E-Mail-Adresse bestätigt'); } },
  async accpassword(f, btn) {
    const box = f.querySelector('.error');
    if (f.password.value !== f.again.value) { box.textContent = 'Die beiden neuen Passwörter sind verschieden.'; return; }
    if (await A.submit(btn, box, () => save({ action: 'password', password: f.password.value, ...proven(f) }))) finish('Passwort gespeichert');
  },
  async accdrop(f, btn) { if (await A.submit(btn, f.querySelector('.error'), () => save({ action: 'no-password', ...proven(f) }))) finish('Passwort entfernt'); },
};
