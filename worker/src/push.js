// Mitteilungen aufs Handy (Web-Push, seit 1.37). Verschlüsselt nach RFC 8291 und RFC 8188, Absender nach RFC 8292. Ohne Bibliothek.
// Der Text ist nur auf dem Gerät lesbar. Apple, Google oder Mozilla sehen, dass und wann etwas kommt.
import { BadRequest, isObj, text } from './input.js';

export const TOPICS = ['today', 'coach', 'check'];
export const MAX_DEVICES = 10;
const WINDOW = 60; // so viele Minuten nach der gewählten Zeit darf eine Mitteilung noch kommen
// Nur bekannte Dienste. Sonst ließe sich der Server dazu bringen, beliebige Adressen aufzurufen.
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
const enc = new TextEncoder(), subtle = crypto.subtle;
export const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const EC = { name: 'ECDH', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', namedCurve: 'P-256' };

// ---------- Eingaben ----------
const bytes = (v, len) => { let b = null; try { b = unb64(text(v, 200)); } catch { /* bleibt leer */ } if (b?.length !== len) throw new BadRequest('Dieses Gerät lässt sich nicht anmelden.'); return b64(b); };
export function cleanEndpoint(v) {
  let u = null; try { u = new URL(text(v, 1000)); } catch { /* bleibt leer */ }
  if (u?.protocol !== 'https:' || u.port || u.username || !HOSTS.test(u.hostname)) throw new BadRequest('Der Mitteilungsdienst dieses Browsers wird nicht unterstützt.');
  return u.href;
}
export const cleanTime = v => { if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new BadRequest('Bitte eine Uhrzeit angeben.'); return v; };
export async function cleanDevice(b) {
  const topics = Object.fromEntries(TOPICS.map(k => [k, isObj(b.topics) && b.topics[k] === true]));
  if (!Object.values(topics).some(Boolean)) throw new BadRequest('Bitte wähle mindestens eine Mitteilung.');
  const p256dh = bytes(b.keys?.p256dh, 65);
  try { await subtle.importKey('raw', unb64(p256dh), EC, false, []); } catch { throw new BadRequest('Dieses Gerät lässt sich nicht anmelden.'); }
  return { endpoint: cleanEndpoint(b.endpoint), p256dh, auth: bytes(b.keys?.auth, 16), topics, times: { today: cleanTime(b.times?.today), check: cleanTime(b.times?.check) } };
}
export const deviceId = async endpoint => [...new Uint8Array(await subtle.digest('SHA-256', enc.encode(endpoint)))].slice(0, 16).map(x => x.toString(16).padStart(2, '0')).join('');

// ---------- Wann ----------
const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const localMinutes = (ms, tz) => minutes(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms));
export const isDue = (d, topic, today, now) => d.topics[topic] && d.sent?.[topic] !== today && now >= minutes(d.times[topic]) && now < minutes(d.times[topic]) + WINDOW;
// Beim Einschalten: Was heute schon vorbei ist, kommt erst morgen.
export const already = (times, today, now) => Object.fromEntries(Object.entries(times).filter(([, t]) => minutes(t) <= now).map(([k]) => [k, today]));

// ---------- Texte ----------
// Sie stehen auf dem Sperrbildschirm: nie Gesundheitswerte, nie Gründe, nie Notizen.
const SPORT = { swim: 'Schwimmen', ride: 'Radfahren', run: 'Laufen', multi: 'Koppeltraining', strength: 'Krafttraining', other: 'Training' };
export function todayText(plans, race) {
  if (race) return { title: 'Heute ist Wettkampftag', body: 'Viel Erfolg!', tag: 'today', go: 'cal' };
  if (!plans.length) return null; // an freien Tagen keine Mitteilung
  const one = p => { const min = Math.round(p.dur / 60), name = p.name || SPORT[p.sport]; return `${p.time ? `${p.time} Uhr: ` : ''}${name}${min ? `, ${min} Minuten` : ''}`; };
  return { title: 'Dein Training heute', body: `${plans.slice(0, 3).map(one).join('\n')}${plans.length > 3 ? `\nund ${plans.length - 3} mehr` : ''}`, tag: 'today', go: 'cal' };
}
export const CHECK_TEXT = { title: 'Guten Morgen', body: 'Dein Morgen-Check ist noch offen.', tag: 'check', go: 'home' };
export const TEST_TEXT = { title: 'Es klappt', body: 'So sehen deine Mitteilungen aus.', tag: 'test', go: 'home' };
export const coachText = body => ({ title: 'KI-Coach', body, tag: 'coach', go: 'cal' });

// ---------- Senden ----------
export async function newKeys() {
  const k = await subtle.generateKey(SIGN, true, ['sign', 'verify']);
  return { pub: b64(await subtle.exportKey('raw', k.publicKey)), jwk: await subtle.exportKey('jwk', k.privateKey) };
}
export async function sender({ pub, jwk }, endpoint, contact, now) {
  const part = o => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`;
  const key = await subtle.importKey('jwk', jwk, SIGN, false, ['sign']);
  return `vapid t=${head}.${b64(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)))}, k=${pub}`;
}
const hkdf = async (secret, salt, info, len) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), len * 8));
// salt und pair sind nur für die Prüfung mit dem Beispiel aus RFC 8291.
export async function encrypt({ p256dh, auth }, message, { salt = crypto.getRandomValues(new Uint8Array(16)), pair = null } = {}) {
  const own = pair || await subtle.generateKey(EC, true, ['deriveBits']), theirs = unb64(p256dh), mine = new Uint8Array(await subtle.exportKey('raw', own.publicKey));
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', theirs, EC, false, []) }, own.privateKey, 256));
  const secret = await hkdf(shared, unb64(auth), join(enc.encode('WebPush: info\0'), theirs, mine), 32);
  const key = await subtle.importKey('raw', await hkdf(secret, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']), iv = await hkdf(secret, salt, enc.encode('Content-Encoding: nonce\0'), 12);
  const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, sealed); // Größe eines Blocks: 4096
}
// „ok“, „gone“ (Gerät hat Mitteilungen abgeschaltet) oder „error“.
export async function push({ device, message, keys, contact, now, fetch }) {
  try {
    const body = await encrypt(device, JSON.stringify(message));
    const res = await fetch(device.endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000), body, headers: { Authorization: await sender(keys, device.endpoint, contact, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '7200', Urgency: 'normal' } });
    await res.body?.cancel();
    if (res.ok) return 'ok';
    console.error('Mitteilung: Status ' + res.status); // ohne Adresse und Inhalt
    return res.status === 404 || res.status === 410 ? 'gone' : 'error';
  } catch { return 'error'; }
}
