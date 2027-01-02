// Konten: welche E-Mail-Adresse zu welchem Speicher gehört, dazu Passwörter und Codes für die Anmeldung.
// Hier liegen nie Gesundheitswerte. Von außen ist dieses Objekt nicht erreichbar: Nur der Worker und die Speicher rufen es auf.
import { newToken, sign } from './auth.js';
import { BadRequest, numIn, text } from './input.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const CODE_TIME = 10 * MIN, CODE_TRIES = 5; // so lange gilt ein Code, so viele Versuche
const CODE_GAP = MIN, CODE_HOUR = 5, CODE_DAY = 10; // Abstand und Höchstzahl der Codes je Konto
const WRONG_MAX = 10, LOCK = 15 * MIN; // falsche Passwörter je Konto in einer Stunde, dann Pause
const IP_MAX = 30, IP_TIME = 10 * MIN; // Versuche je Anschluss, nur im Arbeitsspeicher
const PASS_MIN = 12, PASS_MAX = 200;
const ROUNDS = 100000, TURNS = 6; // Cloudflare erlaubt höchstens 100.000 Runden je Aufruf, deshalb sechs hintereinander
const INVITE_TIME = 7 * DAY, INVITES_OPEN = 50, INVITES_DAY = 20; // so lange gilt eine Einladung, so viele offene und neue je Tag
export const ALL_USD = 20; // Monatsgrenze der KI-Kosten für alle Eingeladenen zusammen, der Besitzer kann sie ändern
const WRONG_LOGIN = 'Die Angaben stimmen nicht. Nach zu vielen Versuchen ist die Anmeldung 15 Minuten gesperrt.';
const WRONG_CODE = 'Der Code stimmt nicht oder ist abgelaufen.';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const fail = (status, error, message) => json({ error, message }, status);
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
export function cleanMail(v) {
  const mail = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return mail.length <= 254 && /^[^\s@<>"(),:;\\[\]]{1,64}@([a-z0-9äöüß-]+\.)+[a-zäöü0-9-]{2,}$/.test(mail) ? mail : null;
}
// Wer die App betreibt (Impressum und Datenschutz). Steht nur im Cloudflare-Dashboard. Fehlt etwas davon, sind Einladungen aus.
export function operator(env) {
  const [name, address, mail] = ['BETREIBER_NAME', 'BETREIBER_ANSCHRIFT', 'BETREIBER_MAIL'].map(k => text(env[k], 300));
  return name && address && cleanMail(mail) ? { name, address, mail } : null;
}
function checkNewPassword(password, mail) {
  if (password.trim().length < PASS_MIN) throw new BadRequest(`Das Passwort braucht mindestens ${PASS_MIN} Zeichen.`);
  if (password.length > PASS_MAX) throw new BadRequest(`Das Passwort darf höchstens ${PASS_MAX} Zeichen haben.`);
  if (new Set(password).size < 5 || password.toLowerCase().includes(mail.split('@')[0]) && password.length < PASS_MIN + 8) throw new BadRequest('Dieses Passwort ist zu leicht zu erraten.');
}
async function stretch(password, salt) {
  let key = new TextEncoder().encode(password.normalize('NFC'));
  const s = new TextEncoder().encode(salt);
  for (let i = 0; i < TURNS; i++) {
    const k = await crypto.subtle.importKey('raw', key, 'PBKDF2', false, ['deriveBits']);
    key = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: s, iterations: ROUNDS }, k, 256));
  }
  return hex(key);
}
function sixDigits() {
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= 4294000000); // sonst wären manche Codes etwas häufiger
  return String(a[0] % 1000000).padStart(6, '0');
}
// IPv6: Ein Anschluss hat viele Adressen, gezählt wird der gemeinsame vordere Teil.
const line = ip => (ip?.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip) || '';

// Schlüssel: „k:“ Konto, „m:“ E-Mail-Adresse → Konto, „c:“ offener Code (nur Prüfsumme), „n:“ Zeiten verschickter Codes, „f:“ falsche Passwörter,
// „i:“ offene Einladung (nur Prüfsumme des Links), „einladungen“ Zeiten der letzten, „kosten“ KI-Kosten aller Eingeladenen im Monat, „grenze“ dazu.
export class Accounts {
  constructor(ctx, env) {
    this.ctx = ctx; this.db = ctx.storage; this.env = env;
    this.now = () => Date.now();
    this.ips = new Map();
    this.turn = Promise.resolve();
  }
  // Lesen und Zählen immer nacheinander, sonst gelten viele gleichzeitige Versuche als einer.
  inTurn(work) { const p = this.turn.then(work); this.turn = p.catch(() => {}); return p; }
  get mailReady() { return !!(this.env.EMAIL?.send && this.env.MAIL_FROM); }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    try {
      const b = await request.json(), run = this.calls[path];
      return run ? await run.call(this, b) : fail(404, 'notfound', 'Diese Adresse gibt es nicht.');
    } catch (e) {
      if (e instanceof BadRequest) return fail(400, 'invalid', e.message);
      console.error(e?.stack); // nur der Programmfehler, keine Werte
      return fail(500, 'server', 'Auf dem Server ist etwas schiefgegangen.');
    }
  }
  calls = {
    '/options': async () => json({ mail: this.mailReady, operator: operator(this.env) }),
    '/login': b => this.login(b),
    '/code': b => this.loginCode(b),
    '/ids': async () => { await this.tidy(); return json({ ids: [...(await this.all('k:')).values()].filter(k => !k.owner).map(k => k.id) }); },
    '/info': async b => json(this.view(await this.db.get('k:' + b.id))),
    '/act': b => this.act(b),
    '/remove': async b => { await this.remove(b.id); return json({ ok: true }); },
    // Einladen und verwalten darf nur der Besitzer, das prüft sein Speicher.
    '/invites': b => this.inviteList(b),
    '/invite': b => this.invite(b),
    '/invite-drop': async b => { for (const [key, i] of await this.all('i:')) if (i.mail === cleanMail(b.mail)) await this.db.delete(key); return json({ ok: true }); },
    '/plus': async b => { const k = await this.byMail(cleanMail(b.mail)); if (!k || k.owner) throw new BadRequest('Dieses Konto gibt es nicht.'); k.plus = b.plus === true; await this.db.put('k:' + k.id, k); return json({ id: k.id, plus: k.plus }); },
    '/limit': async b => { const usd = numIn(b.usd, 0, 500); if (usd === null) throw new BadRequest('Bitte einen Betrag von 0 bis 500 US-Dollar angeben.'); await this.db.put('grenze', Math.round(usd * 100) / 100); return json({ ok: true }); },
    '/invite-open': b => this.inviteOpen(b),
    '/invite-accept': b => this.inviteAccept(b),
    // KI-Kosten der Eingeladenen: nur die Summe im Monat, nicht von wem.
    '/cost': async b => { await this.inTurn(async () => { const c = await this.costs(b.month); await this.db.put('kosten', { month: b.month, usd: Math.round((c.usd + b.usd) * 1e6) / 1e6 }); }); return json({ ok: true }); },
    '/budget': async b => { const c = await this.costs(b.month); return json({ ...c, reached: c.usd >= c.limit }); },
  };
  async costs(month) { const c = await this.db.get('kosten'); return { usd: c?.month === month ? c.usd : 0, limit: (await this.db.get('grenze')) ?? ALL_USD }; }
  async newPass(password) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return { salt, hash: await stretch(text(password, PASS_MAX), salt), turns: TURNS, changed: this.now() }; }

  // ---------- Einladungen ----------
  inviteKey(token) { return sign(this.env.APP_PASSWORD, 'einladung:' + token).then(h => 'i:' + h); }
  async inviteList(b) {
    const now = this.now(), open = [...(await this.all('i:')).values()].filter(i => i.until > now), list = [...(await this.all('k:')).values()].filter(k => !k.owner);
    return json({
      ready: { operator: !!operator(this.env), mail: this.mailReady }, cost: await this.costs(b.month),
      invites: open.sort((x, y) => y.at - x.at).map(({ mail, plus, until }) => ({ mail, plus, until })),
      accounts: list.sort((x, y) => x.created - y.created).map(k => ({ mail: k.mail, plus: !!k.plus, created: k.created })),
    });
  }
  async invite(b) {
    const who = operator(this.env), mail = cleanMail(b.mail), now = this.now();
    if (!who || !this.mailReady) throw new BadRequest('Einladungen sind noch nicht eingerichtet.');
    if (!mail) throw new BadRequest('Diese E-Mail-Adresse ist nicht gültig.');
    if (await this.byMail(mail)) throw new BadRequest('Zu dieser Adresse gibt es schon ein Konto.');
    const token = newToken(), key = await this.inviteKey(token);
    await this.inTurn(async () => {
      const open = [...await this.all('i:')], sent = ((await this.db.get('einladungen')) || []).filter(t => t > now - DAY);
      if (sent.length >= INVITES_DAY || open.filter(([, i]) => i.mail !== mail && i.until > now).length >= INVITES_OPEN) throw new BadRequest('Das sind zu viele Einladungen auf einmal. Bitte versuche es morgen wieder.');
      for (const [old, i] of open) if (i.mail === mail) await this.db.delete(old); // die neue ersetzt die alte
      await this.db.put({ [key]: { mail, plus: b.plus === true, at: now, until: now + INVITE_TIME }, einladungen: [...sent, now] });
    });
    try {
      await this.send(mail, 'Einladung zum 365 Coach', [`${who.name} lädt dich ein, den TRI[A]HOLIC365 Coach zu nutzen, eine App für dein Triathlontraining.`, `Hier legst du dein Konto an:\n${b.origin}/#einladung=${token}`, 'Der Link gilt sieben Tage und nur einmal. Gib ihn nicht weiter. Vorher kannst du in Ruhe lesen, was mit deinen Daten passiert.', `Möchtest du nicht mitmachen, ignoriere diese E-Mail. Deine Adresse wird dann nach sieben Tagen gelöscht. Fragen beantwortet ${who.name}: ${who.mail}`]);
    } catch (e) {
      await this.db.delete(key); console.error('E-Mail nicht verschickt:', e?.code || e?.name); // nie die Adresse protokollieren
      throw new BadRequest('Die E-Mail ließ sich nicht verschicken. Bitte versuche es später noch einmal.');
    }
    return json({ ok: true });
  }
  async openInvite(b) {
    if (this.tooMany(b.ip)) throw new BadRequest('Zu viele Versuche. Bitte in zehn Minuten noch einmal.');
    const key = /^[0-9a-f]{64}$/.test(b.token) ? await this.inviteKey(b.token) : null, i = key && await this.db.get(key);
    if (!operator(this.env) || !i || i.until <= this.now() || await this.db.get('m:' + i.mail)) throw new BadRequest('Diese Einladung ist abgelaufen oder wurde schon benutzt. Bitte frag nach einer neuen.');
    return { key, ...i };
  }
  async inviteOpen(b) { const { mail, plus } = await this.openInvite(b); return json({ mail, plus, operator: operator(this.env), codes: this.mailReady }); }
  // Der Link kam per E-Mail, damit ist die Adresse bestätigt. Ohne Passwort meldet man sich mit einem Code an.
  async inviteAccept(b) {
    const i = await this.openInvite(b), password = typeof b.password === 'string' ? b.password : '';
    if (!password && !this.mailReady) throw new BadRequest('Bitte lege ein Passwort fest.');
    if (password) checkNewPassword(password, i.mail);
    const pass = password ? await this.newPass(password) : null;
    return this.inTurn(async () => {
      if (await this.db.get('m:' + i.mail) || !await this.db.delete(i.key)) throw new BadRequest('Diese Einladung wurde schon benutzt.');
      await this.db.put({ ['k:' + b.id]: { id: b.id, owner: false, mail: i.mail, verified: true, pass, plus: i.plus, created: this.now() }, ['m:' + i.mail]: b.id });
      return json({ id: b.id, plus: i.plus });
    });
  }

  async all(prefix) {
    const out = new Map(); let startAfter;
    for (;;) {
      const part = await this.db.list({ prefix, limit: 100, ...(startAfter ? { startAfter } : {}) });
      for (const [k, v] of part) { out.set(k, v); startAfter = k; }
      if (part.size < 100) return out;
    }
  }
  view(k) { return { mail: k?.mail || null, verified: !!k?.verified, password: !!k?.pass, created: k?.created || null, plus: !!k?.plus, mailReady: this.mailReady }; }
  async byMail(mail) { const id = mail && await this.db.get('m:' + mail); return (id && await this.db.get('k:' + id)) || null; }

  tooMany(ip) {
    const key = line(ip), now = this.now(); if (!key) return false;
    if (this.ips.size > 5000) for (const [k, l] of this.ips) if (l.at(-1) < now - IP_TIME) this.ips.delete(k);
    const list = (this.ips.get(key) || []).filter(t => t > now - IP_TIME);
    if (list.length >= IP_MAX) return true;
    this.ips.set(key, [...list, now]); return false;
  }

  // ---------- Anmelden ----------
  // Ob es ein Konto gibt, verrät keine Antwort: gleicher Text, gleiche Rechenarbeit.
  async login(b) {
    if (this.tooMany(b.ip)) return fail(429, 'locked', 'Zu viele Versuche. Bitte in zehn Minuten noch einmal.');
    const k = await this.byMail(cleanMail(b.mail)), withCode = typeof b.code === 'string';
    const ok = withCode ? !!(k?.verified && await this.checkCode(k.id, 'login', b.code)) : await this.checkPassword(k, b.password);
    if (ok) return json({ id: k.id });
    await new Promise(r => setTimeout(r, 800));
    return fail(401, 'auth', withCode ? WRONG_CODE : WRONG_LOGIN);
  }
  async loginCode(b) {
    if (!this.mailReady) return fail(409, 'nomail', 'Der Versand von Codes ist noch nicht eingerichtet.');
    const mail = cleanMail(b.mail); if (!mail) throw new BadRequest('Diese E-Mail-Adresse ist nicht gültig.');
    if (this.tooMany(b.ip)) return fail(429, 'locked', 'Zu viele Versuche. Bitte in zehn Minuten noch einmal.');
    const k = await this.byMail(mail);
    if (k?.verified) this.later(this.sendCode(k.id, 'login', k.mail));
    return json({ ok: true });
  }

  // Der Versuch zählt schon vor dem Rechnen. So helfen auch viele gleichzeitige Anfragen nicht beim Raten.
  async checkPassword(k, given) {
    const password = text(given, PASS_MAX), now = this.now(); let free = !!k?.pass;
    if (k) await this.inTurn(async () => {
      const state = (await this.db.get('f:' + k.id)) || {};
      if (state.until > now) { free = false; return; }
      const wrong = [...(state.wrong || []).filter(t => t > now - HOUR), now];
      await this.db.put('f:' + k.id, wrong.length >= WRONG_MAX ? { until: now + LOCK } : { wrong });
    });
    const same = await stretch(password, k?.pass?.salt || 'kein-konto') === k?.pass?.hash;
    if (!free || !same) return false;
    await this.db.delete('f:' + k.id); return true;
  }
  async checkCode(id, purpose, given) {
    const key = `c:${id}:${purpose}`, c = await this.inTurn(async () => {
      const open = await this.db.get(key);
      if (!open || open.until <= this.now() || open.tries >= CODE_TRIES) return null;
      await this.db.put(key, { ...open, tries: open.tries + 1 }); return open;
    });
    if (!c) return null;
    if (await this.seal(id, purpose, String(given ?? '').replace(/\D/g, '')) !== c.hash) return null;
    return await this.db.delete(key) ? c : null; // jeder Code gilt nur einmal
  }
  seal(id, purpose, code) { return sign(this.env.APP_PASSWORD, `code:${id}:${purpose}:${code}`); }

  // ---------- E-Mail ----------
  later(promise) { const p = promise.catch(e => console.error('E-Mail nicht verschickt:', e?.code || e?.name)); this.ctx.waitUntil?.(p); return p; } // nie die Adresse protokollieren
  async send(to, subject, lines) { await this.env.EMAIL.send({ from: { email: this.env.MAIL_FROM, name: '365 Coach' }, to, subject, text: lines.join('\n\n') }); }
  async sendCode(id, purpose, to) {
    const now = this.now(), free = await this.inTurn(async () => {
      const sent = ((await this.db.get('n:' + id)) || []).filter(t => t > now - DAY);
      if (sent.at(-1) > now - CODE_GAP || sent.filter(t => t > now - HOUR).length >= CODE_HOUR || sent.length >= CODE_DAY) return false;
      await this.db.put('n:' + id, [...sent, now]); return true;
    });
    if (!free) return false;
    const code = sixDigits();
    await this.db.put(`c:${id}:${purpose}`, { hash: await this.seal(id, purpose, code), mail: to, until: now + CODE_TIME, tries: 0 });
    await this.send(to, 'Dein Code für den 365 Coach', [`Dein Code: ${code}`, 'Er gilt zehn Minuten und nur einmal. Gib ihn nur in der App ein und sag ihn niemandem.', 'Hast du keinen Code angefordert? Dann kannst du diese E-Mail ignorieren.']);
    return true;
  }
  notice(k, what) { if (k.verified && this.mailReady) this.later(this.send(k.mail, 'Änderung an deinem Konto', [what, 'Warst du das nicht? Dann melde dich in der App an, ändere dein Passwort und melde alle Geräte ab.'])); }

  // ---------- Konto ändern ----------
  // id kommt vom Speicher selbst, nie vom Gerät. proved: Der Speicher hat das App-Passwort des Besitzers schon geprüft.
  async act(b) {
    const k = (await this.db.get('k:' + b.id)) || (b.owner ? { id: b.id, owner: true, mail: null, verified: false, pass: null, created: this.now() } : null);
    if (!k) throw new BadRequest('Dieses Konto gibt es nicht.');
    const done = extra => json({ ok: true, ...extra, account: this.view(k) }), save = () => this.db.put('k:' + k.id, k);
    const prove = async () => {
      if (b.proved || (b.proof && await this.checkPassword(k, b.proof)) || (b.proofCode && await this.checkCode(k.id, 'proof', b.proofCode))) return;
      throw new BadRequest(b.proofCode ? WRONG_CODE : 'Dein jetziges Passwort stimmt nicht. Nach zehn Versuchen sind 15 Minuten Pause.');
    };
    const wait = 'Gerade wurde schon ein Code verschickt. Bitte warte kurz und versuche es noch einmal.';
    if (b.action === 'proof-code') {
      if (!this.mailReady || !k.verified) throw new BadRequest('Dafür brauchst du eine bestätigte E-Mail-Adresse.');
      if (!await this.sendCode(k.id, 'proof', k.mail)) throw new BadRequest(wait);
      return done();
    }
    if (b.action === 'mail') {
      const mail = cleanMail(b.mail); if (!mail) throw new BadRequest('Diese E-Mail-Adresse ist nicht gültig.');
      if (!this.mailReady && !k.owner) throw new BadRequest('Der Versand von Codes ist noch nicht eingerichtet.');
      await prove();
      const other = await this.db.get('m:' + mail), free = !other || other === k.id;
      if (this.mailReady) {
        // Gehört die Adresse zu einem anderen Konto, kommt kein Code. Gesagt wird das nicht.
        if (free && !await this.sendCode(k.id, 'mail', mail)) throw new BadRequest(wait);
        return done({ sent: true });
      }
      if (!free) throw new BadRequest('Diese E-Mail-Adresse geht nicht.');
      await this.setMail(k, mail, false); return done({ changed: true });
    }
    if (b.action === 'mail-confirm') {
      const c = await this.checkCode(k.id, 'mail', b.code), other = c && await this.db.get('m:' + c.mail);
      if (!c || (other && other !== k.id)) throw new BadRequest(WRONG_CODE);
      if (k.mail !== c.mail) this.notice(k, 'Die E-Mail-Adresse deines Kontos wurde geändert.');
      await this.setMail(k, c.mail, true); return done({ changed: true });
    }
    if (b.action === 'password') {
      const password = typeof b.password === 'string' ? b.password : '';
      if (!k.mail) throw new BadRequest('Bitte hinterlege zuerst deine E-Mail-Adresse.');
      checkNewPassword(password, k.mail);
      await prove();
      k.pass = await this.newPass(password);
      await save(); await this.db.delete('f:' + k.id); this.notice(k, 'Das Passwort deines Kontos wurde geändert.');
      return done({ changed: true });
    }
    if (b.action === 'no-password') {
      if (!k.owner && !(k.verified && this.mailReady)) throw new BadRequest('Ohne Passwort brauchst du den Code per E-Mail. Der ist noch nicht eingerichtet.');
      await prove(); k.pass = null; await save(); this.notice(k, 'Das Passwort deines Kontos wurde entfernt.');
      return done({ changed: true });
    }
    throw new BadRequest('Das geht nicht.');
  }
  async setMail(k, mail, verified) {
    if (k.mail && k.mail !== mail) await this.db.delete('m:' + k.mail);
    Object.assign(k, { mail, verified });
    await this.db.put({ ['k:' + k.id]: k, ['m:' + mail]: k.id });
    for (const p of ['login', 'proof', 'mail']) await this.db.delete(`c:${k.id}:${p}`); // alte Codes gingen an die alte Adresse
  }
  async remove(id) {
    const k = await this.db.get('k:' + id);
    await this.db.delete(['k:' + id, 'f:' + id, 'n:' + id, ...['login', 'proof', 'mail'].map(p => `c:${id}:${p}`), ...(k?.mail ? ['m:' + k.mail] : [])]);
  }
  // Abgelaufenes wegräumen, läuft mit dem Takt der Mitteilungen.
  async tidy() {
    const now = this.now();
    for (const [key, c] of await this.all('c:')) if (c.until <= now) await this.db.delete(key);
    for (const [key, i] of await this.all('i:')) if (i.until <= now) await this.db.delete(key);
    for (const [key, l] of await this.all('n:')) if (!(l.at(-1) > now - DAY)) await this.db.delete(key);
    for (const [key, f] of await this.all('f:')) if (!(f.until > now) && !(f.wrong?.at(-1) > now - HOUR)) await this.db.delete(key);
  }
}
