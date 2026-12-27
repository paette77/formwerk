// Anmeldung: Hilfen für Passwort, Anmeldeschlüssel und Cookie.
// Gespeichert wird nie der Schlüssel selbst, sondern nur seine Prüfsumme (HMAC mit dem Passwort).
// Deshalb gelten alle Anmeldungen nicht mehr, sobald APP_PASSWORD geändert wird.
const COOKIE = '__Host-formwerk';
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export async function sign(secret, value) {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
}
export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const readToken = request => new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})(?:;|$)`).exec(request.headers.get('Cookie') || '')?.[1] || null;
// HttpOnly: Programme auf der Seite können den Schlüssel nicht lesen. SameSite=Strict: Fremde Seiten können ihn nicht mitschicken.
export const setCookie = (token, seconds) => `${COOKIE}=${token}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`;
