// Mitteilungen (seit 1.37): Seite „Mehr“ → „Mitteilungen“. Ein- und ausschalten gilt immer nur für dieses Gerät.
let F, state = null, want = null, busy = false; // state: { why } oder { key, sub, device }, want: noch nicht gespeicherte Auswahl
// Anfangs nichts ausgewählt: Eine Einwilligung mit vorausgewählten Häkchen gilt nach der DSGVO nicht.
const DEFAULT = { topics: { today: false, coach: false, check: false }, times: { today: '07:00', check: '08:00' } };
const TOPICS = [
  ['today', 'Training heute', 'Was heute im Kalender steht. An freien Tagen kommt nichts.', 'Uhrzeit für das Training'],
  ['check', 'Morgen-Check', 'Erinnert dich, wenn er noch offen ist.', 'Uhrzeit für den Morgen-Check'],
  ['coach', 'KI-Coach', 'Wenn dein Plan fertig ist oder angehalten wurde.', ''],
];
const WHY = {
  home: ['Lege die App erst auf den Home-Bildschirm', 'Auf dem iPhone und iPad gehen Mitteilungen nur so. Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Öffne die App danach über das neue Symbol. Nötig ist mindestens iOS 16.4.'],
  none: ['Hier gibt es keine Mitteilungen', 'Dieser Browser unterstützt sie nicht. Auf dem iPhone brauchst du mindestens iOS 16.4.'],
  denied: ['Mitteilungen sind für diese App gesperrt', 'Erlaube sie in den Einstellungen deines Geräts, beim iPhone unter „Mitteilungen“ und dann „365 Coach“. Komm danach hierher zurück.'],
  error: ['Das lässt sich gerade nicht laden', 'Prüfe deine Internetverbindung und öffne die Seite noch einmal.'],
};
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const call = body => F.api('POST', '/v1/push', body);
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const app = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const reg = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('Die App ist noch nicht bereit. Lade sie einmal neu.')), 5000))]);

export function init(f) {
  F = f;
  F.forms.push = save;
  document.addEventListener('change', e => { if (e.target.form?.id === 'push') { want = read(e.target.form); e.target.form.querySelectorAll('[data-time]').forEach(l => { l.hidden = !want.topics[l.dataset.time]; }); } });
  document.addEventListener('click', e => { const b = e.target.closest?.('button[data-push]'); if (b && !b.disabled) ({ test, off })[b.dataset.push](b); });
}
export async function refresh() {
  if (busy) return;
  busy = true;
  try { state = await look(); } catch { state = { why: 'error' }; } finally { busy = false; }
  F.render();
}
async function look() {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return { why: apple() && !app() ? 'home' : 'none' };
  if (Notification.permission === 'denied') return { why: 'denied' };
  const sub = await (await reg()).pushManager.getSubscription(), r = await call({ action: 'state', endpoint: sub?.endpoint || '' });
  return { key: r.key, sub, device: r.device };
}
const read = f => ({ topics: Object.fromEntries(TOPICS.map(([k]) => [k, f['t_' + k].checked])), times: { today: f.at_today.value, check: f.at_check.value } });

export function view() {
  if (!state) { refresh(); return F.card('<p class="soft">Mitteilungen laden …</p>', 'wide'); }
  if (state.why) { const [title, text] = WHY[state.why]; return F.card(`<div class="stack"><h2>${title}</h2><p class="soft">${text}</p></div>`, 'wide'); }
  const on = !!state.device, v = want || state.device || DEFAULT;
  const row = ([k, label, text, time]) => `<div class="stack"><label class="check"><input type="checkbox" name="t_${k}" ${v.topics[k] ? 'checked' : ''}><span><b>${label}</b><br><span class="soft small">${text}</span></span></label>${time ? `<label class="field" data-time="${k}" ${v.topics[k] ? '' : 'hidden'}>${time}<input type="time" name="at_${k}" value="${F.esc(v.times[k])}"></label>` : ''}</div>`;
  return F.card(`<form id="push" class="stack" style="gap:20px"><div><h2>${on ? 'Auf diesem Gerät eingeschaltet' : 'Auf diesem Gerät ausgeschaltet'}</h2><p class="soft small">Eine Mitteilung kommt höchstens etwa fünf Minuten nach der gewählten Uhrzeit.</p></div>
    ${TOPICS.map(row).join('')}
    <div class="stack"><p class="soft small">Mitteilungen laufen immer über den Dienst deines Geräts, beim iPhone über Apple, sonst meist über Google oder Mozilla, alle mit Sitz in den USA. Der Text ist verschlüsselt, nur dein Gerät kann ihn lesen. Der Dienst sieht, dass und wann etwas kommt. Gesundheitswerte stehen nie darin.</p><p class="soft small">Der Text erscheint auch auf dem Sperrbildschirm, zum Beispiel der Name deiner Einheit.</p></div>
    ${F.ERR}<button class="btn main">${on ? 'Speichern' : 'Zustimmen und einschalten'}</button>${on ? '<button type="button" class="btn" data-push="test">Probe senden</button><button type="button" class="btn" data-push="off">Ausschalten</button>' : ''}</form>`, 'wide');
}
const count = n => { const st = F.S.data?.status; if (st) st.push = Math.max(0, (st.push || 0) + n); }; // Anzeige in der Liste
const err = () => F.$('#push .error');
async function save(f, btn) {
  const v = read(f), on = !!state.device;
  if (!Object.values(v.topics).some(Boolean)) { err().textContent = on ? 'Wähle mindestens eine Mitteilung oder tippe auf „Ausschalten“.' : 'Wähle mindestens eine Mitteilung.'; return; }
  if (!v.times.today || !v.times.check) { err().textContent = 'Bitte eine Uhrzeit angeben.'; return; }
  want = v;
  // Die Frage des Geräts muss direkt auf den Tipp folgen, sonst zeigt das iPhone sie nicht.
  const asked = Notification.requestPermission();
  const ok = await F.submit(btn, err(), async () => {
    const answer = await asked;
    if (answer === 'denied') { state = { why: 'denied' }; return; }
    if (answer !== 'granted') throw new Error('Ohne deine Erlaubnis kommen keine Mitteilungen.');
    const push = (await reg()).pushManager;
    let sub = await push.getSubscription();
    if (sub && !state.device) { await sub.unsubscribe(); sub = null; } // gehört zu einer alten Anmeldung
    sub ||= await push.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(state.key) }).catch(() => { throw new Error('Dein Gerät hat die Anmeldung abgelehnt. Bitte später noch einmal.'); });
    try { const { endpoint, keys } = sub.toJSON(), r = await call({ action: 'save', endpoint, keys, ...v }); if (!on) count(1); state = { ...state, sub, device: r.device }; } catch (e) { if (!on) await sub.unsubscribe().catch(() => {}); throw e; }
    F.toast(on ? 'Gespeichert' : 'Mitteilungen sind an');
  });
  if (ok) { want = null; F.render(); }
}
async function test(b) { await F.submit(b, err(), async () => { await call({ action: 'test', endpoint: state.sub.endpoint }); F.toast('Probe gesendet'); }); }
async function off(b) {
  if (await F.submit(b, err(), async () => { await call({ action: 'off', endpoint: state.sub.endpoint }); await state.sub.unsubscribe().catch(() => {}); })) { count(-1); state = { ...state, sub: null, device: null }; want = null; F.toast('Mitteilungen sind aus'); F.render(); }
}
// Beim Öffnen der Seite neu nachsehen.
export const reset = () => { state = null; want = null; };
