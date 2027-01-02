'use strict';
// App: zeigt an und schickt Eingaben. Gerechnet wird nur im Server.
const VERSION = '1.59.0'; // bei jedem Update erhöhen, zusammen mit CACHE in sw.js
const PRE = 'formwerk_';
// Unter der Adresse des eigenen Servers meldet man sich mit einem geschützten Cookie an (das Passwort wird nie gespeichert).
// Unter GitHub Pages bleibt vorerst der bisherige Weg mit Server-Adresse und Passwort.
const OWN = !location.hostname.includes('github.io');

// ---------- Kleine Helfer ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mem = {
  get(k) { try { return localStorage.getItem(PRE + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(PRE + k, v); } catch { /* Speicher voll oder gesperrt */ } },
  del(k) { try { localStorage.removeItem(PRE + k); } catch { /* egal */ } },
  // Nur eigene Einträge: Andere Seiten derselben Adresse teilen sich den Speicher.
  wipe() { try { Object.keys(localStorage).filter(k => k.startsWith(PRE)).forEach(k => localStorage.removeItem(k)); } catch { /* egal */ } },
};
const num = (v, d = 0) => (v === null || v === undefined ? '–' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }));
const dur = sec => { if (!sec && sec !== 0) return '–'; const m = Math.round(sec / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const tz = () => S.data?.status?.tz || 'Europe/Berlin';
const isoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
const dayText = (iso, opt = { day: 'numeric', month: 'short' }) => new Date(iso + 'T12:00:00Z').toLocaleDateString('de-DE', { ...opt, timeZone: 'UTC' });
const clock = (ms, zone = tz()) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: zone });
const stamp = ms => {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
  return d === isoToday() ? `${clock(ms)} Uhr` : `${dayText(d)}, ${clock(ms)} Uhr`;
};

const SPOTS = { nacken: 'Nacken', schulter: 'Schulter', ellbogen: 'Ellbogen', ruecken: 'Rücken', huefte: 'Hüfte', knie: 'Knie', wade: 'Wade/Achillessehne', fuss: 'Fuß', sonstiges: 'Sonstiges' };
// Fünf Fragen im Morgen-Check, 5 ist immer gut.
const ASK = [['energy', 'Energie', 'Wie frisch bist du?', 'völlig erschöpft', 'voller Energie'], ['sleep', 'Schlaf', 'Wie gut hast du geschlafen?', 'sehr schlecht', 'sehr gut'], ['muscles', 'Muskeln', 'Wie fühlen sich deine Muskeln an?', 'sehr schwer', 'ganz locker'], ['calm', 'Stress', 'Wie angespannt bist du?', 'sehr gestresst', 'ganz entspannt'], ['drive', 'Lust', 'Wie gern willst du trainieren?', 'gar nicht', 'sehr gern']];
const GROUPS = { brust: 'Brust', lat: 'Latissimus', trapez: 'Trapez', schultern: 'Schultern', bizeps: 'Bizeps', trizeps: 'Trizeps', griff: 'Unterarme', rumpf: 'Rumpf', vorn: 'Beine vorn', hinten: 'Po & Beinbeuger', waden: 'Waden' };
// Angaben zu gestern und zur Nacht nach Themen: Text zum Antippen, Kurztext. Schlüssel wie YESTERDAY im Server, Alkohol ist dort „alc“.
const PAST = {
  'Essen und Trinken': { alc: ['Alkohol getrunken', 'Alkohol'], coffee: ['Nach 14 Uhr Kaffee, Cola oder Energydrink', 'Koffein nach 14 Uhr'], meal: ['Große Mahlzeit unter 2 Stunden vor dem Schlafen', 'große Mahlzeit vor dem Schlafen'] },
  Tag: { longday: ['Mehr als 10 Stunden gearbeitet', 'mehr als 10 Stunden gearbeitet'], trip: ['Mehr als 4 Stunden auf Reisen', 'mehr als 4 Stunden auf Reisen'], nap: ['Mittagsschlaf gemacht', 'Mittagsschlaf'], boots: ['Reboots benutzt (Kompressionsmassage)', 'Reboots'] },
  Nacht: { hot: ['Zu warm im Schlafzimmer', 'zu warm im Schlafzimmer'], woken: ['Nachts gestört worden (Kind, Lärm, Bereitschaft)', 'nachts gestört'] },
};
const PASTS = Object.assign({}, ...Object.values(PAST));
// Bis 1.31 gefragt, nur noch für alte Einträge.
const PAST_OLD = { late: ['', 'spät schwer gegessen'], caffeine: ['', 'Koffein am Abend'], food: ['', 'zu wenig gegessen'], drink: ['', 'zu wenig getrunken'], work: ['', 'langer Arbeitstag'], travel: ['', 'lange Reise'], relax: ['', 'Sauna, Massage oder Dehnen'] };
const { nap: _nap, boots: _boots, ...MAYBE } = PASTS; // kommt als Erklärung für eine schlechte Erholung infrage
const pastDay = (c, from) => Object.entries(from).filter(([k]) => (k === 'alc' ? c?.alc : c?.yesterday?.includes(k))).map(([, v]) => v[1]);
const ICON = {
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.500 1.500h-15zM10 21h4"/>',
  cal: '<path d="M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 11h16M8 3v5M16 3v5"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', chart: '<path d="M4 20V11M10 20V4M16 20v-7M21 20H3"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.500 10.500z"/>', more: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  run: '<circle cx="14.500" cy="4.500" r="1.800"/><path d="M6.500 10.500l4-3 3.500 1.500-2.500 5 3.500 2.500-1 4.500M11 14l-1.500 3H5M14 9l1.500 2.500H19"/>', swim: '<circle cx="17" cy="9" r="2"/><path d="M4 13l6-5 5 5M3 17.500c1.500-1.300 3-1.300 4.500 0s3 1.300 4.500 0 3-1.300 4.500 0 3 1.300 4.500 0"/>',
  lift: '<path d="M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  angle: '<path d="M5 20L15 4M5 20h15M12.500 20a8 8 0 0 0-3.300-6.500"/>', back: '<path d="M15 5l-7 7 7 7"/>', search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l5 5"/>', clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3 2"/>', pulse: '<path d="M2 12h5l2.500-7 5 14 2.500-7h5"/>',
  target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.500"/>', bike: '<circle cx="6" cy="16" r="3.500"/><circle cx="18" cy="16" r="3.500"/><path d="M6 16l4-8h5l3 8M10 8l3.500 8H6M14 5h3"/>', cup: '<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.500 5M17 6h3c0 3-1 5-3.500 5M12 15v4M8 20h8"/>',
  mail: '<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M4 7.500l8 6 8-6"/>', coin: '<circle cx="12" cy="12" r="8.500"/><path d="M15 9a3.500 3.500 0 1 0 0 6M8 11h5M8 13.500h5"/>', star: '<path d="M12 4l2.500 5 5.500.8-4 3.900 1 5.500-5-2.600-5 2.600 1-5.500-4-3.900 5.500-.8z"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1-4 4-6 8-6s7 2 8 6"/>', flag: '<path d="M6 21V4h12l-3 4 3 4H6"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>', half: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500a8.500 8.500 0 0 1 0 17z" fill="currentColor"/>', pin: '<path d="M12 21c5-6 7-8.500 7-11.500a7 7 0 0 0-14 0C5 12.500 7 15 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>', out: '<path d="M12 15V4M8 8l4-4 4 4M5 13v7h14v-7"/>', in: '<path d="M12 4v11M8 11l4 4 4-4M5 13v7h14v-7"/>', bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 7.500v.5"/>',
  reload: '<path d="M20 11a8 8 0 1 0-2.300 6.300M20 4v7h-7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

// ---------- Zustand ----------
const S = {
  url: OWN ? location.origin : mem.get('url'), pass: OWN ? null : mem.get('pass'), login: OWN && mem.get('login') === '1', note: '', data: null, tab: matchMedia('(min-width: 900px)').matches ? 'cal' : 'home', calMode: 'week', range: 30,
  loading: false, offline: false, auth: true, problem: null, run: 0,
};
try { S.data = JSON.parse(mem.get('last')); } catch { S.data = null; }
const signedIn = () => (OWN ? S.login : !!(S.url && S.pass)); // angemeldet oder verbunden

function applyTheme() {
  const want = mem.get('theme') || 'dark';
  const light = want === 'light' || (want === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('meta[name=theme-color]').content = light ? '#eef2f9' : '#050913';
}
applyTheme();
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);

// ---------- Server ----------
async function api(method, path, body, { url = S.url, pass = S.pass, wait = 90000 } = {}) {
  let res, data = null;
  try {
    res = await fetch(url + path, {
      method, cache: 'no-store', credentials: OWN ? 'same-origin' : 'omit', signal: AbortSignal.timeout?.(wait),
      headers: { ...(OWN ? {} : { Authorization: 'Bearer ' + pass }), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw Object.assign(new Error('Keine Verbindung zum Server.'), { offline: true }); }
  try { data = await res.json(); } catch { /* keine lesbare Antwort */ }
  if (OWN && res.status === 401 && !path.startsWith('/v1/login') && S.login) { forget(true); S.note = data?.message || 'Bitte melde dich neu an.'; $('#connect')?.remove(); render(); }
  if (!res.ok || !data) throw Object.assign(new Error(data?.message || 'Der Server antwortet nicht richtig.'), { status: res.status, code: data?.error });
  return data;
}
function take(summary) { S.data = summary; mem.set('last', JSON.stringify(summary)); }

async function load(force) {
  if (!signedIn() || S.loading) return;
  const run = S.run;
  S.loading = true; render();
  try {
    await sendKraft();
    const d = await api('GET', '/v1/summary' + (force ? '?force=1' : ''));
    if (run !== S.run) return; // inzwischen getrennt oder gelöscht
    take(d); S.consent = false; S.offline = false; S.auth = true; S.problem = null;
    if (d.status.draft?.state === 'running') watchDraft();
    R?.watch();
  } catch (e) {
    if (run !== S.run) return;
    if (e.code === 'consent') { await loadJoin().catch(() => {}); S.legal ||= (await api('GET', '/v1/login-options').catch(() => null))?.operator; S.consent = !!J; }
    S.offline = !!e.offline; S.auth = e.status !== 401; S.problem = e.offline || e.status === 401 ? null : e.message;
  } finally { if (run === S.run) { S.loading = false; render(); } }
}

// ---------- Kraft ----------
// Eigene Dateien unter kraft/. Sie laden gleich nach dem Start, ohne die Anzeige aufzuhalten.
let K = null;
async function loadKraft() {
  if (K) return K;
  try {
    const m = await import('./kraft/kraft.js');
    if (!K) { m.init({ S, $, ERR, esc, num, mem, api, take, tz, isoToday, dayText, card, bar, head, stand, banner, render: () => render(), openSheet, closeSheet, toast, submit, doneSheet, unitSheet, findPlan, allDays, forms }); K = m; }
    return K;
  } catch { throw new Error('Krafttraining lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Konto und Anmeldung (account.js), lädt erst beim ersten Öffnen.
let N = null;
async function loadAccount() {
  if (N) return N;
  try {
    const m = await import('./account.js');
    if (!N) { m.init({ api, esc, card, ERR, submit, toast, openSheet, closeSheet, render: () => render() }); Object.assign(forms, m.forms); N = m; }
    return N;
  } catch { throw new Error('Diese Seite lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Einladung annehmen, Einwilligungen, Einladungen verwalten (join.js), lädt erst, wenn es gebraucht wird.
let J = null;
async function loadJoin() {
  if (J) return J;
  try { const m = await import('./join.js'); if (!J) { m.init({ S, api, esc, num, card, usd, ERR, submit, toast, openSheet, closeSheet, dayText, load, enter, aiSheet, take, render: () => render() }); Object.assign(forms, m.forms); J = m; } return J; } catch { throw new Error('Diese Seite lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
const member = () => S.data?.status.member; // nur bei eingeladenen Konten
const operator = () => S.data?.status.operator || S.legal; // wer die App betreibt, null beim rein privaten Betrieb
// Link aus der Einladung: Der Schlüssel verschwindet sofort aus der Adresszeile.
function readInvite() {
  const token = OWN && /^#einladung=([0-9a-f]{64})$/.exec(location.hash)?.[1]; if (!token) return;
  history.replaceState(null, '', location.pathname);
  if (signedIn()) return openSheet('Du bist schon angemeldet', '<p>Auf diesem Gerät ist schon ein Konto angemeldet. Um die Einladung anzunehmen, melde dich zuerst ab und öffne dann den Link noch einmal.</p><button class="btn main" data-act="close">Verstanden</button>');
  S.invite = { token }; $('#connect')?.remove(); render(); loadJoin().then(m => m.open(), e => { S.invite = null; S.note = e.message; render(); });
}
// Baukasten und Bibliothek (builder.js), laden genauso im Hintergrund.
let E = null;
async function loadBuilder() {
  if (E) return E;
  try {
    const m = await import('./builder.js');
    if (!E) { m.init({ S, $, ERR, esc, api, card, toast, submit, render: () => render(), openSheet, closeSheet, forms, decimal, findPlan, allDays, lastDay, isoToday, savePlan, SPORTS, ZONES, PART, UNIT, span, km, dur, amount, percent, info, lines, detail, hasDetail, sportName, distLabel }); E = m; }
    return E;
  } catch { throw new Error('Der Baukasten lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Eigene Trainingsbereiche (areas.js), laden genauso im Hintergrund.
let Z = null;
async function loadAreas() {
  if (Z) return Z;
  try { const m = await import('./areas.js'); if (!Z) { m.init({ S, $, ERR, esc, card, submit, openSheet, closeSheet, forms, decimal, span, mss, putProfile }); Z = m; } return Z; } catch { throw new Error('Die Trainingsbereiche lassen sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Fortschritt über Zeiträume (longterm.js), lädt erst beim ersten Öffnen.
let L = null;
async function loadLong() {
  if (L) return L;
  try { const m = await import('./longterm.js'); if (!L) { m.init({ $, ERR, api, esc, num, dur, dayText, openSheet, icon, forms, findUnit, today: isoToday, stamp: () => S.data?.status.now, balance: weekCard, member: () => !!member() }); L = m; } return L; } catch { throw new Error('Der Fortschritt lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Steht im Reiter „Fortschritt“. Ohne Netz bleibt „Locker und intensiv“ zu sehen.
function mountLong() {
  if (!$('#longterm')) return;
  if (L) L.mount(); else loadLong().then(m => m.mount(), e => { if ($('#ltop')) { $('#ltop').innerHTML = `<p class="soft">${esc(e.message)}</p>`; $('#lbody').innerHTML = weekCard(); } });
}
// KI-Plan bis zum Rennen (raceplan.js), lädt im Hintergrund.
let R = null;
async function loadRacePlan() {
  if (R) return R;
  const m = await import('./raceplan.js');
  if (!R) { m.init({ S, $, ERR, esc, api, card, toast, submit, post, reload: () => load(), render: () => render(), openSheet, closeSheet, forms, decimal, plain, dur, dayText, info, lines, detail, hasDetail, sportKey, usd, aiSheet, raceSheet, planSwap, aiHead, aiRemove, stylePick, raceKind, raceName, sportOfRace, prio, SPORTS, PHASES, focusPick, noteField, saveShare }); R = m; }
  R.watch();
  return R;
}
// Mitteilungen (push.js), lädt erst beim ersten Öffnen der Seite.
let P = null;
async function loadPush() {
  if (P) return P;
  try { const m = await import('./push.js'); if (!P) { m.init({ S, $, ERR, esc, api, card, toast, submit, forms, render: () => render() }); P = m; } return P; } catch { throw new Error('Die Mitteilungen lassen sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// BikeFit Lab (bikefit/lab.js), lädt erst beim ersten Öffnen. Hängt sein eigenes Element nach jedem Neuzeichnen wieder ein.
let B = null;
async function loadFit() {
  if (B) return B;
  try { const m = await import('./bikefit/lab.js'); if (!B) { m.init({ S, api, esc, num, card, toast }); B = m; } return B; } catch { throw new Error('Das BikeFit Lab lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Beim Abmelden gilt die Adresse für Mitteilungen auf diesem Gerät nicht mehr.
async function endPush() { P?.reset(); try { await (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription())?.unsubscribe(); } catch { /* der Server räumt sie selbst auf */ } }
// Tipp auf eine Mitteilung: zur passenden Ansicht.
function goTo(tab) { if (!['home', 'cal'].includes(tab) || !signedIn()) return; S.tab = tab; S.more = null; closeSheet(); render(); toTop(); }
// Übernahme aus TrainingPeaks (tpimport.js), lädt erst beim ersten Öffnen.
let T = null;
async function loadImport() {
  if (T) return T;
  try { const m = await import('./tpimport.js'); if (!T) { m.init({ $, ERR, api, esc, num, dur, dayText, openSheet, submit, toast, today: isoToday, changed: () => { formReset(); L?.reset(); } }); T = m; } return T; } catch { throw new Error('Die Übernahme lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
// Bild einer Einheit zum Teilen (share.js), lädt erst beim ersten Öffnen und geht danach auch ohne Netz.
let I = null;
async function loadShare() {
  if (I) return I;
  try { const m = await import('./share.js'); m.init({ S, $, esc, num, openSheet, toast, dayText, km, longTime, shortSpeed, LOGO, glyph: sport => ICON[SYMBOL[sport] || SYMBOL.other] }); return (I = m); } catch { throw new Error('Das Teilen lässt sich gerade nicht laden. Öffne die App einmal mit Internet.'); }
}
const trainCard = () => card(`<div class="stack"><h2>Jetzt trainieren</h2><div class="go"><button data-kraft="session"><i>${icon('lift')}</i>Kraft&shy;einheit</button><button data-kraft="quick"><i>${icon('bolt')}</i>Quick Session</button></div><p class="soft small">Quick Session: Dehnen, Mobility, Rumpf oder kurze Kraft, ab 5 Minuten.</p>${K ? K.setupHint() : ''}</div>`);
const unsent = () => !!(mem.get('kraft_offen') || mem.get('kraft_setup'));
// Im Studio ohne Netz Gespeichertes geht mit, sobald der Server erreichbar ist. Ein Fehler hier hält die Übersicht nicht auf.
async function sendKraft() { if (unsent()) try { await (await loadKraft()).flush(); } catch { /* bleibt auf dem Gerät und wird angezeigt */ } }

// ---------- Diagramme ----------
// Zerlegt eine Reihe in zusammenhängende Stücke: Lücken bleiben Lücken.
function pieces(values, x, y) {
  let d = '', dots = '', open = false;
  values.forEach((v, i) => {
    if (v === null) { open = false; return; }
    const alone = (i === 0 || values[i - 1] === null) && (i === values.length - 1 || values[i + 1] === null);
    if (alone) dots += `<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.500"/>`;
    else d += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    open = true;
  });
  return (d ? `<path class="line" d="${d}"/>` : '') + dots;
}
function spark(key) {
  const v = S.data.history.slice(-14).map(h => h[key]), real = v.filter(n => n !== null);
  if (real.length < 2) return '<svg class="spark" viewBox="0 0 120 34" aria-hidden="true"></svg>';
  const lo = Math.min(...real), hi = Math.max(...real), span = hi - lo || 1;
  return `<svg class="spark" viewBox="0 0 120 34" aria-hidden="true">${pieces(v, i => 3 + i * 114 / 13, n => 30 - (n - lo) / span * 26)}</svg>`;
}
const CHARTS = [
  { key: 'recovery', label: 'Erholung', unit: '', d: 0, fix: [0, 100] }, { key: 'hrv', label: 'HRV', unit: 'ms', d: 0 }, { key: 'rhr', label: 'Ruhepuls', unit: 'Schläge', d: 0 },
  { key: 'sleep', label: 'Schlaf', unit: 'h', d: 1 }, { key: 'load', label: 'Belastung', unit: '', d: 0, fix: [0, 100] }, { key: 'weight', label: 'Gewicht', unit: 'kg', d: 1 },
  { key: 'check', label: 'Morgen-Check', unit: 'Punkte', d: 0, fix: [5, 25] },
];
const CH = { w: 340, l: 34, r: 8, t: 8, b: 118, h: 138 };
const chartX = n => i => CH.l + 4 + (n < 2 ? 0 : i * (CH.w - CH.l - CH.r - 8) / (n - 1));
function scale(c, real) {
  if (c.fix) return c.fix;
  let lo = Math.min(...real), hi = Math.max(...real);
  const pad = Math.max((hi - lo) * 0.12, c.d ? 0.5 : 2);
  lo -= pad; hi += pad;
  return c.d ? [lo, hi] : [Math.floor(lo), Math.ceil(hi)];
}
function chart(c) {
  const rows = S.data.history.slice(-S.range), v = rows.map(h => h[c.key] ?? null), real = v.filter(n => n !== null);
  const avg = real.length ? real.reduce((a, b) => a + b, 0) / real.length : null;
  const info = avg === null ? 'Noch keine Werte' : `Schnitt ${num(avg, c.d)}${c.unit ? ' ' + c.unit : ''}`;
  let svg = '';
  if (real.length) {
    const [lo, hi] = scale(c, real), y = n => CH.b - (n - lo) / (hi - lo) * (CH.b - CH.t), x = chartX(v.length);
    svg = [lo, (lo + hi) / 2, hi].map(g => `<line class="grid" x1="${CH.l}" x2="${CH.w - CH.r}" y1="${y(g)}" y2="${y(g)}"/><text x="${CH.l - 6}" y="${y(g) + 4}" text-anchor="end">${num(g, c.d)}</text>`).join('')
      + pieces(v, x, y) + `<text x="${CH.l}" y="${CH.h - 4}">${dayText(rows[0].date)}</text><text x="${CH.w - CH.r}" y="${CH.h - 4}" text-anchor="end">${dayText(rows.at(-1).date)}</text><g class="mark"></g>`;
    svg = `<svg viewBox="0 0 ${CH.w} ${CH.h}" data-chart="${c.key}" role="img" aria-label="${c.label}, ${S.range} Tage, ${info}">${svg}</svg>`;
  }
  return `<section class="card chart"><div class="row"><h2>${c.label}</h2><span class="soft small" data-info="${esc(info)}">${esc(info)}</span></div>${svg}</section>`;
}
function probe(e) {
  const svg = e.target.closest?.('[data-chart]');
  document.querySelectorAll('[data-chart]').forEach(o => {
    if (o === svg) return;
    o.querySelector('.mark').innerHTML = '';
    const i = o.closest('.card').querySelector('[data-info]'); i.textContent = i.dataset.info;
  });
  if (!svg) return;
  const c = CHARTS.find(k => k.key === svg.dataset.chart), rows = S.data.history.slice(-S.range), box = svg.getBoundingClientRect();
  const x = chartX(rows.length), want = (e.clientX - box.left) / box.width * CH.w;
  let best = -1;
  rows.forEach((r, i) => { if ((r[c.key] ?? null) !== null && (best < 0 || Math.abs(x(i) - want) < Math.abs(x(best) - want))) best = i; });
  if (best < 0) return;
  const v = rows[best][c.key], [lo, hi] = scale(c, rows.map(r => r[c.key]).filter(n => n !== null)), y = CH.b - (v - lo) / (hi - lo) * (CH.b - CH.t);
  svg.querySelector('.mark').innerHTML = `<line class="cross" x1="${x(best)}" x2="${x(best)}" y1="${CH.t}" y2="${CH.b}"/><circle class="hit" cx="${x(best)}" cy="${y}" r="5"/>`;
  svg.closest('.card').querySelector('[data-info]').textContent = `${dayText(rows[best].date)}: ${num(v, c.d)}${c.unit ? ' ' + c.unit : ''}`;
}

// ---------- Formkurve ----------
const FORM = [['fitness', 'Fitness'], ['fatigue', 'Ermüdung'], ['form', 'Frische']];
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v));
function formCard() {
  const all = S.data.form;
  if (!all?.length) return '';
  const rows = all.slice(-Math.max(S.range, 30)), now = rows.at(-1);
  const values = rows.flatMap(r => FORM.map(([k]) => r[k]));
  const lo = Math.min(0, ...values), hi = Math.max(10, ...values), tall = matchMedia('(min-width: 900px)').matches ? 70 : 0, H = 170, B = 150 + tall;
  // Am PC breiter zeichnen, sonst wird die Schrift mitvergrößert.
  const W = matchMedia('(min-width: 900px)').matches ? 960 : CH.w;
  const x = i => CH.l + 4 + i * (W - CH.l - CH.r - 8) / Math.max(1, rows.length - 1), y = n => B - (n - lo) / (hi - lo) * (B - CH.t);
  const lines = FORM.map(([k]) => `<path class="line f-${k}" d="${rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(r[k]).toFixed(1)}`).join('')}"/>`).join('');
  const grid = [...new Set([lo, 0, hi])].map(g => `<line class="grid" x1="${CH.l}" x2="${W - CH.r}" y1="${y(g)}" y2="${y(g)}"/><text x="${CH.l - 6}" y="${y(g) + 4}" text-anchor="end">${signed(g).replace('+', '')}</text>`).join('');
  const summary = `Fitness ${num(now.fitness)}, Ermüdung ${num(now.fatigue)}, Frische ${signed(now.form)}`;
  return card(`<div class="stack"><div class="row"><h2>Formkurve</h2><span class="soft small">${rows.length} Tage</span></div>
    <div class="formnow">${FORM.map(([k, l]) => `<div class="f-${k}"><span class="soft small"><i class="key"></i>${l}</span><strong>${k === 'form' ? signed(now[k]) : num(now[k])}</strong></div>`).join('')}</div>
    <svg viewBox="0 0 ${W} ${H + tall}" role="img" aria-label="Formkurve, ${rows.length} Tage. Heute: ${summary}">${grid}${lines}<text x="${CH.l}" y="${H + tall - 4}">${dayText(rows[0].date)}</text><text x="${W - CH.r}" y="${H + tall - 4}" text-anchor="end">${dayText(now.date)}</text></svg>
    ${rows.some(r => r.early) ? '<p class="soft small">Wie fit du vor deinem ersten Datentag warst, weiß die App nicht. Sie startet mit dem Schnitt der ersten vier Wochen, der Anfang der Kurve ist deshalb geschätzt.</p>' : ''}
    <p class="soft small">Fitness: Belastung der letzten sechs Wochen. Ermüdung: der letzten 7 Tage. Frische: Fitness minus Ermüdung vom Vortag. Unter 0 ist im Aufbau normal.</p></div>`, 'wide chart');
}

// ---------- Bausteine ----------
const card = (html, cls = '') => `<section class="card ${cls}">${html}</section>`;
const bar = (pct, cls = '') => `<div class="bar"><i class="${cls}" style="width:${Math.max(0, Math.min(100, pct || 0))}%"></i></div>`;
// Triaholic-Schriftzug wie in der Athletik-App, in der Textfarbe. Auf breiten Bildschirmen steht er in der Leiste links.
const LOGO = '<svg class="brand-logo" viewBox="226 1282 2549 350" fill="currentColor" role="img" aria-label="Triaholic365"><polygon points="1294.9 1300.1 1294.9 1410.7 1317.7 1410.7 1317.7 1300.1 1403.1 1300.1 1403.1 1614.8 1317.7 1614.8 1317.7 1481.6 1294.9 1481.6 1294.9 1614.8 1212.2 1614.8 1212.2 1300.1 1294.9 1300.1"/><path d="M549.8,1300.1c3.3.3,15.4,2.5,19.3,3.5,48.1,11.5,54.1,78.8,43.5,118.6-2,7.5-5.3,14.8-11.5,19.8l-24.3,11.3c15.3,2,31.3,13.1,35.7,28.3.7,2.5,4.2,17.6,4.2,18.5v114.8h-79.8v-129c0-7.3-15.6-13.9-22.8-12.8v141.8h-82.6v-314.8c38.1,2.6,80.6-3.5,118.2,0ZM514.2,1354v70.9c23.6,4.6,25.4-16.7,25.8-35.4.4-18.6-3.1-37.4-25.8-35.5Z"/><path d="M1598.8,1597c-41.4,39.5-139.6,31.3-160.9-26.7-18.9-51.5.8-146.5-6.1-203.3,11.7-104,182.9-103.1,190.7,5.3,3.3,45.9,3.8,124.8-.1,170.3-1.6,18.8-9.9,41.2-23.7,54.4ZM1536.4,1563.2c1.9-2.3,3.3-13.8,3.6-17.7,3.3-48.7,4.4-133.8,0-181.7-.6-6.2-2.4-18-10-18.6-12.7-.9-14.8,8-15.7,18.6-5,60,3.9,126.5,0,187.3-1.9,13.2,14.8,21.2,22.3,12.1Z"/><path d="M864.7,1614.8l44.4-314.9,117.9.2,45.7,314.7h-82.6l-5.8-56.6h-28.4c0,0-5.7,56.6-5.7,56.6h-85.5ZM984.3,1501.4l-12.8-127.6-18.5,127.6h31.3Z"/><path d="M2115.4,1433.4h-85.5v-80.8c0-.8-5.7-6-7.6-6.6-16.3-5-20,11-21,23.5-4.4,57.4,3.4,120.5.3,178.6,3.7,27.6,28.3,19,28.3,8.7v-72.3h85.5c2,15.2-1.5,29.5-2.9,43.9-3,31.5-1.5,48.8-28.4,71-41.4,34.3-136.3,30.4-157.3-25-20.9-55-1-150.2-7.7-210.2,10.7-93.8,167.1-95.5,189.9-19.4,2.1,7.1,6.4,33,6.4,39v49.6Z"/><polygon points="411.7 1300.1 411.7 1362.5 363.2 1362.5 363.2 1614.8 280.6 1614.8 280.6 1362.5 232.2 1362.5 232.2 1300.1 411.7 1300.1"/><path d="M1736.5,1300.1v252.4h51.3v52.5c0,1.3-4.6,6.2-2.8,9.9h-131.1v-314.8h82.6Z"/><rect x="648.1" y="1300.1" width="82.6" height="314.8"/><rect x="1804.9" y="1300.1" width="82.6" height="314.8"/><polygon points="1178.1 1300.1 1178.1 1614.8 1086.9 1614.8 1086.9 1566.6 1104 1566.6 1104 1348.3 1086.9 1348.3 1086.9 1300.1 1178.1 1300.1"/><polygon points="850.4 1300.1 850.4 1348.3 833.3 1348.3 833.3 1566.6 850.4 1566.6 850.4 1614.8 762.1 1614.8 762.1 1300.1 850.4 1300.1"/><path d="M2753.6,1294.4v62.4h-96.9v31.2c48.9-28.6,105.5-7.4,111.1,52.4,2.4,25.9,3,112.9-4.3,134.8-3.3,10-13.6,25.6-21.6,32.3-36.4,30.3-126.6,28.2-156.5-11.1-16.3-21.4-14.8-37.8-17-62.5-1.3-14.3-4.9-28.7-2.9-43.9h94v66.6c0,1.2,6,11.3,9.9,9.9,5.2-3.8,6.6-6.4,7.3-12.6,2.6-22.6,2.5-82.5-.3-104.9-1.1-8.5-5.3-14.8-14.2-8.8-5.1,3.4-1.9,18.1-2.7,24.3h-91.2l2.8-170.1h182.3ZM2739.3,1305.7h-156.7l-2.8,147.5h65.5c-7-24.7,31-39.8,40.6-19.1,7.7,16.6,6.3,81.8,5.1,102.9s-4.4,20.1-3.5,30.6c-7.1,14.9-33,15.5-38.1-.8s-4.1-17.6-4.1-18.6v-44h-65.5c-.3,35.3-1.2,76.1,32.2,97,39.5,24.7,127.7,19.9,140.3-34.4,6.9-29.7,7.2-104.5.6-134.2-3.7-16.8-10.5-31.2-27.1-38.2-36.2-15.2-58.8-.7-83.3,24.8v-73.7h96.9v-39.7Z"/><path d="M2135.3,1355.4c.8-7.3,5.4-24.2,8.4-31.3,9.5-22.1,35.4-33.4,58.5-35.4,47.1-4,106.4-2.6,124.6,49,6.8,19.3,9,64.1-2.1,81.3s-15.5,12.2-15.6,18.5c18.5,8.3,24.1,29.7,25.7,48.2,3.8,43.8,4.3,107.6-39.8,130.6-50.5,26.4-144.9,14.8-156.6-51.4-.6-3.5-3.1-20.8-3.1-22.5v-58.1h91.2c-.8,27.7.3,55,2.9,82.2h11.3c-.7-5.7,2.2-10.9,2.7-15.9,1.3-13.8,3.6-69.5-10.2-74.4-10.7-3.8-26.6-3.2-37.9-3.4v-55.3c0-9.1,39.1.2,44.2-7,5.8-8.1,6.1-47.1,2.1-56-5.4-11.8-9.9-6.9-12.1,3.5-3.3,15.5-3.2,31-2.8,46.8h-91.2c1.2-16-1.6-33.9,0-49.6ZM2149.6,1495.7v61c0,4.2,9.7,28,13,32.5,25.8,34.5,119.9,35.2,145,0,10.3-14.5,15.1-43.1,16-60.7.7-15.1-1.5-53.5-8.1-65.9s-21.7-16.9-34.7-24.9c14.2-10.4,31.1-16.2,36.4-34.7,8.2-29,1.5-74.5-26.8-91.1-28.4-16.7-112.9-19.2-131.7,12.8-1.4,2.4-8.9,21.1-8.9,22.3v44h65.5c1.7-16.6-7.2-50.4,15.8-53.8,17.5-2.5,22.9,4.8,24.2,21,1,12.1,1.6,47.3-3.4,56.5-8.2,14.9-27.6,13.6-42.4,13.1v34.1c25.9-2.3,43.6,4.8,45.7,32.5,1.1,14.7,2.1,57.6-.7,70.5-2.9,13.3-19.4,17.8-30.8,12-1.9-1-8.5-10.3-8.5-11.4v-69.5h-65.5Z"/><path d="M2554.2,1390.8h-91.2l-3.1-39.4-9.3-2.7c-1.8.4-7.5,6.1-7.5,6.6v52.5c7.2.2,12.4-6.4,19.1-7.9,37.1-8.6,79.2,7.3,88.5,46.8,6.4,27.4,6.1,100.2-2.1,127.1-6.3,20.7-21.4,35.6-40.9,44.4-31.5,14.3-86.7,13.6-116.9-3.8s-36.9-39.2-39-66.1c-3.8-48.8-3.8-132.9,0-181.7,5.4-69.4,72.8-85.2,131.9-77.2,52.8,7.2,73.2,52.9,70.5,101.4ZM2434.5,1453.2c3-.9,5.2-4.8,10-5.6,13.1-2.3,26.2,2.1,29.3,16.1,3,13.5,2.3,77.5.4,92.8-3.4,26.6-35.7,30.5-41.9,8.1-7.4-26.7-5-84.3,2.2-111.4-1.5.5-6,1-5.7-1.6,1.8-27.6-2.3-57.7,0-85s3.4-26.3,13.4-29.2c27.6-8.2,36.4,16.4,32.3,39.2h65.5c4.6-73.8-81.5-91.8-136.8-66.7-29.8,13.5-37.9,43.5-39.9,73.7-2.9,43.2-4.6,137.3,4.2,177.4,16.1,73.9,162.8,75.2,172.3-7.5,2.5-22,2.4-68.3.3-90.5-2.7-28.5-21-48.9-50.1-52.2-33.7-3.8-47.4,12.8-55.3,42.3ZM2459.8,1563.5c1.4-28.1,8.8-73.5-.2-99.8-3.3-9.6-15-3.9-16.6,5.2-4.3,25.3,3.1,61.3,0,87.9l7.5,9.5,9.3-2.7Z"/></svg>';
const BRAND = `<span class="brand">${LOGO}<span>Coach</span></span>`;
const head = (title, sub) => `<header class="head"><div>${BRAND}<p class="soft small">${sub}</p><h1>${title}</h1></div><button class="icon ${S.loading ? 'busy' : ''}" data-act="reload" aria-label="Aktualisieren">${icon('reload')}</button></header>`;
const stand = () => {
  if (S.loading) return 'Wird aktualisiert …';
  const t = S.data?.status.lastOk || S.data?.status.now;
  return t ? `Stand ${stamp(t)}` : '';
};

function banner() {
  const st = S.data?.status, e = st?.error;
  const box = (cls, text, act, label) => `<div class="banner ${cls}" role="status"><p>${text}</p>${act ? `<button class="link" data-act="${act}">${label}</button>` : ''}</div>`;
  if (!S.auth) return box('bad', 'Das Passwort stimmt nicht mehr. Deine gespeicherten Werte bleiben sichtbar.', 'reconnect', 'Passwort neu eingeben');
  if (S.offline) return box('', `Offline.${S.data ? ` Du siehst die Werte von ${stamp(S.data.status.now)}.` : ''}`, 'reload', 'Noch einmal versuchen');
  if (S.problem) return box('bad', esc(S.problem), 'reload', 'Noch einmal versuchen');
  if (!st) return '';
  if (!st.garminKey && st.member) return ''; // Garmin gibt es für Eingeladene noch nicht
  if (!st.garminKey) return box('bad', 'Auf dem Server fehlt der Garmin-Schlüssel.', 'keyhelp', 'So trägst du ihn ein');
  if (st.paused) return box('info', 'Alle Daten sind gelöscht. Der Garmin-Abruf ruht, bis du ihn wieder startest.', 'refetch', 'Garmin-Abruf starten');
  if (e?.kind === 'key') return box('bad', 'Dein Garmin-Schlüssel ist abgelaufen oder ungültig.', 'keyhelp', 'So erneuerst du ihn');
  if (e?.kind === 'rate') return box('', 'Garmin bremst gerade. Später geht es von selbst weiter.');
  if (e?.kind === 'other') return box('', 'Garmin ist gerade nicht erreichbar. Du siehst die letzten Werte.');
  if (st.stale) return box('', `Deine Uhr hat seit ${stamp(st.syncedUntil)} nichts übertragen. Öffne kurz Garmin Connect.`);
  if (e?.kind === 'partial') return box('', `Garmin hat nicht alles geliefert. Es fehlt: ${esc([...new Set(e.sources.map(s => s.source))].join(', '))}.`);
  return '';
}

const checkOpen = () => S.data.today !== isoToday() || !S.data.checkin;
function checkText(c) {
  const list = [];
  if (c.scales) list.push(`${ASK.reduce((n, [k]) => n + c.scales[k], 0)} von 25 Punkten`);
  if (c.sick) list.push('krank'); else if (c.health === 'weak') list.push('leicht angeschlagen');
  if (Object.keys(c.sore).length) list.push('Muskelkater');
  if (Object.keys(c.pain).length) list.push('Schmerz');
  if (!c.scales && c.feel !== 2) list.push(c.feel === 3 ? 'fit' : 'schlapp');
  const past = pastDay(c, { ...PASTS, ...PAST_OLD }); if (past.length) list.push(`angekreuzt: ${past.join(', ')}`);
  if (c.stress && !c.scales) list.push('Stress');
  if (c.sleepEst) list.push(`Schlaf ${num(c.sleepEst.h, 1)} h`);
  return list.join(', ') || 'Alles gut';
}
const checkCard = () => (checkOpen()
  ? card('<div class="stack"><div><h2>Morgen-Check</h2><p class="soft small">Fünf kurze Fragen, etwa eine halbe Minute.</p></div><button class="btn main" data-act="check">Ausfüllen</button></div>', 'wide')
  : '');
const checkLine = () => (checkOpen() ? '' : card(`<div class="row"><p class="names"><span class="soft">Morgen-Check:</span> ${esc(checkText(S.data.checkin))}</p><button class="link" data-act="check">Ändern</button></div>`));

// Drei Ringe: Erholung (voll = gut, sinkt nur durch heutiges Training, blass = Wert vom Morgen), Schlaf (voll = 8 Stunden erreicht), Belastung mit dem Bereich für heute als Bogen außen (sonst ein Strich an der Grenze) und blass dazu der offene Plan.
const SLEPT = { enough: ['im Ziel', 'green'], short: ['etwas kurz', 'yellow'], low: ['zu kurz', 'red'] };
function gauge({ act, label, value, pct, color, sub, mark = null, band = null, plan = null, aria }) {
  const C = 2 * Math.PI * 43, arc = (v, cls) => (v > 0 ? `<circle class="${cls}" cx="50" cy="50" r="43" stroke-dasharray="${(C * Math.min(100, v) / 100).toFixed(1)} ${C.toFixed(1)}"/>` : '');
  return `<button class="gauge ${color}" ${act} aria-label="${esc(aria)}"><span class="dial"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="43"/>${plan === null ? '' : arc(plan, 'soon')}${arc(pct, 'val')}${band ? `<circle class="band ${band.color}" cx="50" cy="50" r="52" stroke-dasharray="${(2 * Math.PI * 52 * Math.max(1, band.hi - band.lo) / 100).toFixed(1)} 400" transform="rotate(${(band.lo * 3.6).toFixed(1)} 50 50)"/>` : ''}${mark === null ? '' : `<line class="cap" x1="87" x2="99" y1="50" y2="50" transform="rotate(${(Math.min(100, mark) * 3.6).toFixed(1)} 50 50)"/>`}</svg><b>${value}</b></span><strong>${label}</strong><span class="soft small">${sub}</span></button>`;
}
const trained = r => (r.now?.minus ? r.now : null); // ältere Server liefern hier noch den Wert nach der Body Battery
function rings() {
  const r = S.data.recovery, l = S.data.load, g = l.guide, n = S.data.sleep.ring, slept = n?.pct ?? null, has = r.score !== null, [say, tone] = SLEPT[n?.state] || [r.partial ? 'unvollständig' : 'keine Daten', 'plain'];
  const pills = [r.provisional && has ? 'vorläufig' : '', r.estimated ? 'geschätzt' : ''].filter(Boolean).map(p => `<span class="pill">${p}</span>`).join(' ');
  const less = trained(r), cur = less || r, state = has && less ? `morgens ${r.score}` : has ? { green: 'gut erholt', yellow: 'teilweise erholt', red: 'wenig erholt' }[r.color] : r.status === 'building' ? 'im Aufbau' : 'keine Daten';
  const cap = g?.limit ?? null, span = cap ? g.range || null : null, loadSub = cap === null ? (g?.why === 'race' ? 'Wettkampftag' : 'heute') : cap === 0 ? 'heute Pause' : span ? `Bereich <span class="nowrap">${span.lo ? `${num(span.lo)}–` : 'bis '}${num(span.hi)}</span>` : `höchstens ${num(cap)}`;
  const fits = !g || cap === null || g.plan === null || S.data.today !== isoToday() ? (g?.overDone ? 'Du liegst heute über deiner Grenze. Mach es morgen lieber ruhig.' : '')
    : { ok: g.above ? 'Dein Plan für heute liegt über deinem Bereich, aber noch unter deiner Grenze.' : `Dein Plan für heute passt zu deiner Erholung${less ? ' von heute Morgen' : ''}.`, close: 'Dein Plan für heute reicht knapp an deine Grenze heran.', over: 'Dein Plan für heute liegt über deiner Grenze.' }[g.state];
  const estimate = ['notWorn', 'notDetected'].includes(r.missing) || r.partial;
  return card(`<div class="stack"><div class="gauges">
    ${gauge({ act: 'data-act="why"', label: 'Erholung', value: has ? cur.score : '–', pct: has ? cur.score : r.status === 'building' ? r.nights / 5 * 100 : 0, color: cur.color || 'plain', plan: has && less ? r.score : null, sub: state, aria: `Erholung ${has ? `${less ? 'nach dem Training ' : ''}${cur.score} von 100${less ? `, heute Morgen ${r.score}` : ''}` : r.title}. Warum?` })}
    ${gauge({ act: 'data-act="sleep"', label: 'Schlaf', value: slept === null ? '–' : `<span>${slept}<small>%</small></span>`, pct: slept || 0, color: tone, sub: n?.own ? 'eigene Angabe' : say, aria: `Schlaf ${slept === null ? say : `${slept} Prozent deines Ziels, ${dur(n.sec)} Stunden, ${say}${n.own ? ', eigene Angabe' : ''}`}. Mehr zum Schlaf` })}
    ${gauge({ act: 'data-act="load"', label: 'Belastung', value: num(l.today), pct: l.today || 0, color: 'plain', sub: loadSub, mark: span ? null : cap || null, band: span, plan: g?.plan ?? null, aria: `Belastung heute ${num(l.today)}${span ? `, Bereich ${span.lo ? `${num(span.lo)} ` : ''}bis ${num(span.hi)}` : ''}${cap === null ? '' : `, höchstens ${num(cap)}`}. Mehr dazu` })}
  </div>${has ? '' : `<p><b>${esc(r.title)}</b></p>`}${pills ? `<p>${pills}</p>` : ''}${r.text ? `<p class="soft small">${esc(r.text)}</p>` : ''}${estimate ? '<button class="link start" data-act="check">Schlaf selbst angeben</button>' : ''}
  ${fits || weekLine(g?.week) ? `<p class="small line-top">${[fits, weekLine(g?.week)].filter(Boolean).join(' ')}</p>` : ''}</div>`, 'wide');
}
// Vorschlag für heute. Der Server rechnet, übernommen wird erst nach einem Tipp.
const ADAPT = { light: 'Leichter', cut: 'Kürzer', rest: 'Ruhetag', short: 'Kurz und sehr locker', move: 'Verschieben' };
function adaptCard() {
  const a = S.data.adapt;
  if (!a || S.data.today !== isoToday()) return '';
  const notes = a.notes.map(n => `<p class="banner info">${esc(n)}</p>`).join('');
  const open = a.units.filter(u => u.options.length), kept = a.units.filter(u => u.kept);
  if (!open.length) {
    const keptLine = kept.map(u => `<div class="row"><p class="small">${esc(planName(findPlan(u.id)))}: Du trainierst wie geplant.</p><button class="link" data-adapt="undo" data-id="${esc(u.id)}">Vorschlag zeigen</button></div>`).join('');
    const hint = a.level === 1 && a.units.length ? `<div><h2>Training wie geplant</h2><p class="soft small">Ein Anzeichen: ${esc(a.reasons[0])}. Das allein ändert deinen Plan nicht.</p></div>` : '';
    return hint || keptLine || notes ? card(`<div class="stack">${hint}${keptLine}${notes}<p class="error" id="adapterr" role="alert"></p></div>`) : '';
  }
  const top = Math.max(...open.map(u => u.level));
  const past = checkOpen() ? [] : pastDay(S.data.checkin, MAYBE);
  const reasons = [...new Set(open.flatMap(u => u.reasons))];
  const rows = open.map(adaptRow).join('');
  return card(`<div class="stack"><div><h2>${top >= 3 ? 'Heute lieber Pause' : open.every(u => u.cause === 'load') ? 'Heute etwas weniger' : 'Heute lieber locker'}</h2><p class="soft small">Mein Vorschlag, du entscheidest.${checkOpen() ? ' Noch ohne deinen Morgen-Check.' : ''}</p></div><div><p class="small"><b>Grund</b></p><ul class="why">${reasons.map(t => `<li class="small">${esc(t)}</li>`).join('')}</ul>${past.length ? `<p class="soft small">Deine Angaben zu gestern und heute Nacht: ${past.join(', ')}. Das kann mitspielen, muss es aber nicht.</p>` : ''}</div>${rows}${notes}<p class="error" id="adapterr" role="alert"></p></div>`);
}
// Eine Einheit mit ihren Möglichkeiten.
function adaptRow(u) {
  const p = findPlan(u.id), id = esc(u.id);
  const say = o => (o.action === 'move' ? `Auf ${dayText(o.date, { weekday: 'long' })} verschieben` : o.unit ? `${ADAPT[o.action]}: ${info(sportKey(o.unit.sport), o.unit) || esc(o.unit.name)}` : ADAPT[o.action]);
  const more = u.options.filter(o => o.unit).map(o => `<details><summary class="small">Was heißt „${ADAPT[o.action]}“?</summary><p class="small">${esc(o.unit.note)}</p>${hasDetail(o.unit) ? detail(o.unit) : ''}</details>`).join('');
  return `<div class="stack adapt"><p><span class="soft small">Geplant:</span> <b class="names">${esc(planName(p))}</b>${p && info(sportKey(p.sport), p) ? ` <span class="soft small">${info(sportKey(p.sport), p)}</span>` : ''}</p>
    ${u.options.map((o, i) => `<button class="btn ${i ? '' : 'main'}" data-adapt="${o.action}" data-id="${id}">${say(o)}</button>`).join('')}<button class="btn" data-adapt="keep" data-id="${id}">Wie geplant</button>${more}</div>`;
}
// Nach einer Pause ein Satz, sonst nichts: Die Woche steht nur im Fenster „Belastung“.
const weekLine = w => (w?.back ? `Du steigst nach ${w.back.days} Tagen Pause wieder ein: Steigere dich langsam.` : '');
const planName = p => (p ? p.name || sportName(p) : 'Einheit');
const adaptPlan = (b, action, id) => submit(b, $('#sheet:not([hidden]) .error') || b.closest('.card')?.querySelector('.error') || $('#adapterr'), () => post('/v1/adapt', { id, action }, { keep: 'Bleibt wie geplant', undo: 'Zurück zum Original' }[action] || 'Übernommen'));

function tiles() {
  const { sleep, vitals, weight: w } = S.data;
  const t = (to, label, value, unit, sub, key) => `<button class="card tile" ${to}><span class="soft small">${label}</span><strong>${value}${value === '–' ? '' : `<small>${unit}</small>`}</strong><span class="soft small">${sub}</span>${spark(key)}</button>`;
  const usual = v => (v ? `üblich ${v}` : 'noch keine Basis');
  return `<div class="tiles">${t('data-act="sleep"', 'Schlaf', dur(sleep.total), 'h', `Ziel ${dur(sleep.need)} h`, 'sleep')}${t('data-area="recovery"', 'HRV', num(vitals.hrv.value), 'ms', usual(vitals.hrv.base), 'hrv')}
    ${t('data-area="recovery"', 'Ruhepuls', num(vitals.rhr.value), '', usual(vitals.rhr.base), 'rhr')}${t('data-act="weight"', 'Gewicht', w.latest ? num(w.latest.kg, 1) : '–', 'kg', w.latest?.date === S.data.today ? 'heute, ändern' : w.latest ? `${dayText(w.latest.date)}, eintragen` : 'eintragen', 'weight')}</div>`;
}
const ready = h => (h >= 48 ? `bereit in ${Math.round(h / 24)} Tagen` : `bereit in ${h} h`);
function muscles() {
  const all = [...S.data.muscles].sort((a, b) => b.fatigue - a.fatigue);
  const row = m => `<div class="item"><div class="row"><span>${esc(m.label)}</span><span class="soft small">${m.state === 'ready' ? (m.pain ? 'Schmerz' : 'erholt') : `${m.state === 'tired' ? 'ermüdet' : 'teilweise'}, ${ready(m.readyIn)}`}</span></div>${bar(Math.max(3, m.fatigue), m.state)}</div>`;
  const top = Math.max(5, all.filter(m => m.state !== 'ready' || m.pain).length); // Müde und schmerzende Muskeln sind immer zu sehen
  return card(`<div class="stack"><h2>Muskelgruppen</h2>${all.slice(0, top).map(row).join('')}${all.length > top ? `<details><summary class="small">Alle ${all.length} zeigen</summary><div class="stack">${all.slice(top).map(row).join('')}</div></details>` : ''}<p class="soft small">Je länger der Balken, desto müder der Muskel. Die müdesten stehen oben.</p></div>`);
}

// ---------- Kalender ----------
const SPORTS = { swim: 'Schwimmen', ride: 'Rad', run: 'Laufen', multi: 'Multisport', strength: 'Kraft', other: 'Sonstiges' };
const km = (sport, m) => (!m ? '' : sport === 'swim' ? `${num(m)} m` : `${num(m / 1000, 1)} km`);
const at = p => (p?.time ? `${esc(p.time)} Uhr` : ''); // geplante Uhrzeit, freiwillig
const info = (sport, u) => [km(sport, u.dist), u.dur ? `${dur(u.dur)} h` : '', u.watts ? `${num(u.watts)} W` : '', u.avgHr ? `Puls ${num(u.avgHr)}` : ''].filter(Boolean).join(' · ');
const sportKey = v => (SPORTS[v] ? v : 'other');
const sportName = p => (p.sport === 'multi' && p.steps?.length ? 'Koppeltraining' : SPORTS[sportKey(p.sport)]);
const lines = (sport, name, ...more) => `<b>${SPORTS[sport]}</b>${name && name !== SPORTS[sport] ? `<span class="small">${esc(name)}</span>` : ''}${more.filter(Boolean).map(t => `<span class="soft small">${t}</span>`).join('')}`;
// Ergebnis von „geplant gegen trainiert“ in einem Satz.
const TIME = { muchless: 'deutlich kürzer', less: 'kürzer', more: 'länger' }, EFFORT = { harder: 'intensiver', easier: 'lockerer' };
function verdict(u) {
  const c = u.check; if (!c) return '';
  const l = [TIME[c.time], EFFORT[c.effort]].filter(Boolean).join(' und ');
  if (l) return `${l[0].toUpperCase()}${l.slice(1)} als geplant`;
  return c.effort === 'ok' && c.time ? 'Wie geplant' : c.time ? `${c.by === 'dist' ? 'Strecke' : 'Dauer'} wie geplant` : c.effort === 'ok' ? 'Intensität wie geplant' : '';
}
const SYMBOL = { swim: 'swim', ride: 'bike', run: 'run', strength: 'lift', multi: 'cup', other: 'pulse' };
// Nur auf breiten Bildschirmen (Klasse „pc“): Sportzeichen oben auf der Einheit und ihr Ablauf als kleine Balken, Höhe und Farbe nach Zone.
const unitTop = (sport, done) => `<span class="utop pc" aria-hidden="true">${icon(SYMBOL[sport])}${done ? '<i>✓</i>' : ''}</span>`;
const SPEED = { swim: 0.8, ride: 8, run: 3 }; // Meter je Sekunde, nur für die Breite von Schritten ohne Zeit
function flowBars(steps) {
  const l = [];
  for (const s of steps || []) for (let i = 0; i < Math.min(s.repeat || 1, 40) && l.length < 80; i++) {
    const t = s.seconds || (s.meters || 0) / (SPEED[s.sport] || 3); if (t) l.push([t, s.zone || 1]);
    if (s.rest && s.repeat > 1) l.push([s.rest, 0]);
  }
  const all = l.reduce((n, x) => n + x[0], 0); if (!all) return '';
  let x = 0;
  return `<svg class="flowbars pc" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">${l.map(([t, z]) => { const w = t / all * 100, h = 6 + z * 3.6, r = `<rect class="z${z}" x="${x.toFixed(2)}" y="${(24 - h).toFixed(1)}" width="${Math.max(0.4, w - 0.5).toFixed(2)}" height="${h.toFixed(1)}"/>`; x += w; return r; }).join('')}</svg>`;
}
// Trainiert. War es geplant, steht das Ziel dabei. Antippen zeigt den Vergleich.
function unit(u) {
  const sport = sportKey(u.sport), p = u.plan, goal = p ? [at(p), info(sport, p)].filter(Boolean).join(' · ') : '', check = verdict(u);
  return `<li><button class="unit s-${sport}" data-unit="${esc(u.id)}">${unitTop(sport, true)}${lines(sport, p?.name || u.name, info(sport, u), p ? `✓ Geplant${goal ? ': ' + goal : ''}` : '', check && check !== 'Wie geplant' ? check : '', u.rpe ? `Anstrengung ${u.rpe} von 10` : '')}</button></li>`;
}
// Geplant, aber (noch) nicht trainiert.
function planned(p) {
  const sport = sportKey(p.sport);
  const state = p.off ? 'Ausgesetzt' : p.missed ? 'Nicht gemacht' : p.orig ? (p.orig.date !== p.date ? `Geplant, verschoben von ${dayText(p.orig.date, { weekday: 'long' })}` : 'Geplant, angepasst') : 'Geplant';
  return `<li><button class="unit plan ${p.missed || p.off ? 'missed' : ''} s-${sport}" data-plan="${esc(p.id)}" ${p.off ? '' : 'data-drag'}>${unitTop(sport)}${lines(sport, p.name, [at(p), info(sport, p)].filter(Boolean).join(' · '), state)}${flowBars(p.steps)}</button></li>`;
}
const allDays = () => (S.data.calendar || []).flatMap(w => w.days);
function findUnit(id) {
  for (const d of seenDays()) { const u = d.units.find(x => x.id === id); if (u) return { u, date: d.date }; }
  return null;
}
function findPlan(id) {
  for (const d of seenDays()) {
    const p = (d.planned || []).find(x => x.id === id) || d.units.find(u => u.plan?.id === id)?.plan;
    if (p) return p;
  }
  return null;
}
// ---------- Saison ----------
// Name, Stunden der stärksten Woche, Sportart. Gleich halten mit RACE_TYPES in worker/src/model.js.
const TRI_RACES = { sprint: ['Sprint', 7], olympic: ['Olympisch', 9], middle: ['Mitteldistanz', 12], long: ['Langdistanz', 16], other: ['Andere', 8] };
const rideRaces = s => ({ [`${s}_short`]: ['Bis 70 km', 7, s], [`${s}_mid`]: ['70 bis 120 km', 9, s], [`${s}_long`]: ['120 bis 180 km', 11, s], [`${s}_ultra`]: ['Über 180 km', 13, s] });
const RACES = { ...TRI_RACES, run_5: ['5 km', 5, 'run'], run_10: ['10 km', 6, 'run'], run_half: ['Halbmarathon', 7, 'run'], run_marathon: ['Marathon', 9, 'run'], run_other: ['Andere', 7, 'run'], ...rideRaces('road'), ...rideRaces('gravel') };
const RACE_SPORTS = { tri: 'Triathlon', run: 'Laufen', road: 'Rennrad', gravel: 'Gravel' }, FIRST_RACE = { tri: 'olympic', run: 'run_10', road: 'road_mid', gravel: 'gravel_mid' };
const sportOfRace = type => RACES[type]?.[2] || 'tri';
const raceName = r => { const s = sportOfRace(r.type), l = RACES[r.type]?.[0] || ''; return s === 'tri' ? l : `${RACE_SPORTS[s]}, ${r.km ? `${plain(r.km)} km` : l === 'Andere' ? 'andere Distanz' : l}`; };
// Sportart und Distanz eines Wettkampfs. Beim Wechsel der Sportart zeichnet das Ereignis unten nur den Teil mit der Distanz neu.
const raceDist = (type, km) => `<fieldset><legend>Distanz</legend><div class="chips">${Object.entries(RACES).filter(([k]) => sportOfRace(k) === sportOfRace(type)).map(([k, [l]]) => `<label class="chip"><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>${sportOfRace(type) === 'tri' ? '' : `<label class="field" data-km ${needsKm(type) ? '' : 'hidden'}>Genaue Strecke in km (freiwillig)<input name="km" type="text" inputmode="decimal" autocomplete="off" value="${plain(km)}"></label>`}`;
const needsKm = type => /_other$|^(road|gravel)_/.test(type);
function raceKind(r) {
  const type = RACES[r.type] ? r.type : 'olympic', sport = sportOfRace(type);
  return `<fieldset><legend>Sportart</legend><div class="chips">${Object.entries(RACE_SPORTS).map(([k, l]) => `<label class="chip"><input type="radio" name="rsport" value="${k}" ${k === sport ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset><div class="stack" data-racedist>${raceDist(type, r.km)}</div>`;
}
const PHASES = { recover: 'Erholung', base: 'Grundlage', build: 'Aufbau', taper: 'Tapering', race: 'Wettkampfwoche' };
const PRIO = { A: ['Hauptziel', 'Der Plan läuft darauf zu, mit Tapering davor und Erholung danach.'], B: ['Wichtig', 'Nur die Wettkampfwoche wird leichter, danach geht der Plan weiter.'], C: ['Training', 'Der Plan ändert sich nicht.'] };
const prio = r => (PRIO[r.prio] ? r.prio : r.main === false ? 'C' : 'A'); // ältere Server kennen nur „main“
// Was der Plan aus einem Wettkampf macht. warn: Er lässt einen A-Wettkampf aus.
function raceRole(r, season) {
  const p = prio(r), planned = season.weeks.some(w => (w.race ?? season.main) === r.id), monday = [...season.weeks].reverse().find(w => w.monday <= r.date)?.monday;
  if (planned) return { text: p === 'A' ? 'Plan läuft darauf zu' : 'Plan läuft darauf zu, weil kein A-Wettkampf eingetragen ist' };
  if (p === 'A') { const other = season.races.find(x => x.id !== r.id && prio(x) === 'A' && x.date >= monday && x.date <= r.date); return { warn: true, text: `Der Plan lässt ihn aus${other ? `: „${other.name}“ ist in derselben Woche` : ''}. Setze einen der beiden auf B oder C.` }; }
  return { text: p === 'C' ? 'Plan ändert sich nicht' : season.weeks.some(w => w.b === r.id) ? 'Wettkampfwoche wird leichter' : 'Plan ändert sich hier nicht' };
}
const phaseName = w => (w.b ? 'B-Wettkampf, leichtere Woche' : w.easy && w.phase !== 'recover' ? 'Entlastung' : PHASES[w.phase]);
const hours = sec => `${num(sec / 3600, sec % 3600 ? 1 : 0)} h`;
const daysTo = date => Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(S.data.today + 'T12:00:00Z')) / 864e5);
const countdown = date => { const n = daysTo(date); return n === 0 ? 'heute' : n === 1 ? 'morgen' : n > 0 ? `in ${n} Tagen` : 'vorbei'; };
const mainRace = () => S.data.season?.races.find(r => r.id === S.data.season.main);
function raceCard() {
  const r = mainRace();
  if (!r) return '';
  const w = S.data.season.weeks.find(x => x.monday <= S.data.today && daysTo(x.monday) > -7);
  return card(`<div class="row"><p class="names"><span class="soft small">Nächster ${prio(r) === 'A' ? 'A-' : ''}Wettkampf</span><br><b>${esc(r.name)}</b></p><p class="right small">${countdown(r.date)}${w ? `<br><span class="soft">${phaseName(w)}, Ziel ${hours(w.target)}</span>` : ''}</p></div>`);
}
function seasonView() {
  const s = S.data.season;
  if (!s) return card('<p class="soft">Der Saisonplan erscheint, sobald der Server aktualisiert ist.</p>', 'wide');
  const main = mainRace(), planned = new Set(s.weeks.map(w => w.race ?? s.main)), upcoming = s.races.filter(r => r.date >= S.data.today);
  const races = upcoming.map(r => `<li><button class="unit ${planned.has(r.id) ? 's-ride' : 's-other'}" data-race="${esc(r.id)}"><b class="names">${esc(r.name)}</b><span class="soft small">${dayText(r.date, { day: 'numeric', month: 'long', year: 'numeric' })} · ${raceName(r)}</span><span class="soft small">${countdown(r.date)} · ${prio(r)}-Wettkampf</span>${(x => `<span class="small ${x.warn ? '' : 'soft'}">${x.warn ? '⚠️ ' : ''}${esc(x.text)}</span>`)(raceRole(r, s))}${paceText(r) ? `<span class="soft small">${paceText(r)}</span>` : ''}</button></li>`).join('');
  const top = Math.max(1, ...s.weeks.map(w => Math.max(w.target, w.done)));
  const rows = id => s.weeks.filter(w => (w.race ?? s.main) === id).map(w => {
    const current = w.monday <= S.data.today && daysTo(w.monday) > -7;
    return `<li><button class="sweek ${current ? 'now' : ''}" data-target="${w.monday}"><span class="row"><span><b>${dayText(w.monday)}</b> <span class="soft small">${phaseName(w)}</span></span><span class="small">${w.monday <= S.data.today ? `${hours(w.done)} von ` : ''}${hours(w.target)}${w.own ? ' ✎' : ''}</span></span><span class="sbar" aria-hidden="true"><i class="goal" style="width:${w.target / top * 100}%"></i><i style="width:${w.done / top * 100}%"></i></span></button></li>`;
  }).join('');
  return goalCard() + card(`<div class="stack"><h2>Wettkämpfe</h2>${races ? `<ul class="units">${races}</ul>` : '<p class="soft">Trag deinen Wettkampf ein, dann schlägt die App Phasen und Wochenstunden vor.</p>'}<button class="btn" data-act="race">Wettkampf eintragen</button></div>`, 'wide') + (R ? R.card() : '')
    + (main ? upcoming.filter(r => planned.has(r.id)).map((r, i) => card(`<div class="stack"><h2>Wochen bis ${esc(r.name)}</h2>${i ? '' : `<p class="soft small">Die Stunden sind ein Vorschlag. Tippe auf eine Woche, um deinen eigenen Wert einzutragen (✎).${S.data.profile?.time?.max ? ` Deine Obergrenze: ${plain(S.data.profile.time.max)} h.` : ''}</p>`}<ul class="units">${rows(r.id)}</ul></div>`, 'wide names')).join('') : '');
}
// back: danach geht es zurück zum KI-Plan bis zum Rennen.
function raceSheet(r = {}, back = false) {
  const type = RACES[r.type] ? r.type : 'olympic', chosen = back ? 'A' : r.id ? prio(r) : S.data.season?.races.some(x => x.date >= S.data.today && prio(x) === 'A') ? '' : 'A'; // gibt es schon einen A-Wettkampf, soll bewusst gewählt werden
  openSheet(r.id ? 'Wettkampf ändern' : 'Wettkampf eintragen', `<form id="race" class="stack" data-id="${esc(r.id || '')}" ${back ? 'data-back' : ''}>
    <label class="field">Name<input name="name" type="text" maxlength="80" autocomplete="off" value="${esc(r.name || '')}" required></label>
    <label class="field">Tag<input name="date" type="date" value="${esc(r.date || '')}" required></label>
    ${raceKind({ ...r, type })}
    <label class="field">Stunden in der stärksten Woche<input name="peak" type="text" inputmode="decimal" autocomplete="off" value="${num(r.peak ?? RACES[type][1], (r.peak ?? 0) % 1 ? 1 : 0)}"></label>
    <fieldset><legend>Wie wichtig ist er?</legend><div class="chips">${Object.entries(PRIO).map(([k, [l]]) => `<label class="chip"><input type="radio" name="prio" value="${k}" ${k === chosen ? 'checked' : ''}>${k} · ${l}</label>`).join('')}</div>
      ${Object.entries(PRIO).map(([k, [, t]]) => `<p class="soft small"><b>${k}</b> ${t}</p>`).join('')}<p class="soft small">Du kannst mehrere A-Wettkämpfe haben. Der Plan läuft der Reihe nach auf jeden zu.</p></fieldset>
    <details ${r.goal ? 'open' : ''}><summary>Zielzeiten (freiwillig)</summary>${timeFields(r.goal, sportOfRace(type) !== 'tri')}</details>
    <div class="foot">${ERR}<button class="btn main">Speichern</button>${r.id ? `<button type="button" class="btn t-red" data-act="racedel" data-id="${esc(r.id)}">Löschen</button>` : ''}</div></form>`);
}
function targetSheet(monday) {
  const w = S.data.season.weeks.find(x => x.monday === monday);
  if (!w) return;
  openSheet(`Woche ab ${dayText(monday)}`, `<form id="target" class="stack" data-monday="${monday}"><p class="soft">${phaseName(w)}</p><label class="field">Ziel in Stunden<input name="hours" type="text" inputmode="decimal" autocomplete="off" value="${num(w.target / 3600, w.target % 3600 ? 1 : 0)}"></label>${ERR}<button class="btn main">Speichern</button>${w.own ? `<button type="button" class="btn" data-act="targetreset" data-monday="${monday}">Zurück zum Vorschlag</button>` : ''}</form>`);
}
// ---------- Athletenprofil ----------
const plain = v => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const two = n => String(n).padStart(2, '0');
const hms = sec => `${Math.floor(sec / 3600)}:${two(Math.floor(sec % 3600 / 60))}${sec % 60 ? ':' + two(sec % 60) : ''}`;
const mss = sec => `${Math.floor(sec / 60)}:${two(sec % 60)}`;
const LEGS = { total: ['Gesamt', 17], swim: ['Schwimmen', 3], ride: ['Rad', 10], run: ['Laufen', 8], change: ['Wechsel', 1] };
const andList = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} und ${l.at(-1)}` : l[0]);
function paceText(r) {
  const p = r.pace, g = r.goal;
  if (!p || !g) return '';
  if (sportOfRace(r.type) !== 'tri') { const v = p.run?.perKm ? `${mss(p.run.perKm)} min/km` : p.ride?.kmh ? `${num(p.ride.kmh, 1)} km/h` : ''; return g.total ? `Ziel ${hms(g.total)} h${v ? ` (${v})` : ''}` : ''; }
  const legs = [p.swim && `Schwimmen ${hms(p.swim.sec)}${p.swim.per100 ? ` (${mss(p.swim.per100)} min/100 m)` : ''}`, p.ride && `Rad ${hms(p.ride.sec)}${p.ride.kmh ? ` (${num(p.ride.kmh, 1)} km/h)` : ''}`, p.run && `Laufen ${hms(p.run.sec)}${p.run.perKm ? ` (${mss(p.run.perKm)} min/km)` : ''}`];
  return [g.total && `Ziel ${hms(g.total)} h`, ...legs, p.rest > 0 && p.missing.length < 4 && p.missing.length && `übrig für ${andList(p.missing.map(k => LEGS[k][0]))}: ${hms(p.rest)} h`].filter(Boolean).join(' · ');
}
const timeFields = (t, one = false) => `<div class="stack"><p class="soft small">Als Stunden:Minuten oder Stunden:Minuten:Sekunden, zum Beispiel 0:38 oder 2:45:30. Leer lassen, was du nicht weißt.</p><div class="pair">${Object.entries(LEGS).map(([k, [l]]) => `<label class="field" ${k === 'total' ? '' : 'data-leg'} ${one && k !== 'total' ? 'hidden' : ''}>${l}<input name="t_${k}" type="text" autocomplete="off" value="${t?.[k] ? hms(t[k]) : ''}"></label>`).join('')}</div></div>`;
// „2:45“ sind Stunden:Minuten. Passt das nicht zur Strecke (z. B. 12:30 beim Schwimmen), sind es Minuten:Sekunden.
function readTime(v, maxHours) {
  const p = v.trim().split(':');
  if (p.length < 2 || p.length > 3 || !p.every((x, i) => (i ? /^[0-5]\d$/ : /^\d{1,2}$/).test(x))) return NaN;
  const [a, b, c = 0] = p.map(Number), sec = a * 3600 + b * 60 + c;
  return sec > maxHours * 3600 && p.length === 2 ? a * 60 + b : sec;
}
function readTimes(d) {
  const out = {};
  for (const [k, [l, max]] of Object.entries(LEGS)) {
    const v = k !== 'total' && (d.get('rsport') || 'tri') !== 'tri' ? '' : d.get('t_' + k).trim(), sec = v ? readTime(v, max) : null;
    if (v && !(sec > 0 && sec <= max * 3600)) { sheetErr().textContent = `${l}: Bitte die Zeit so angeben: 2:45 oder 2:45:30.`; return null; }
    out[k] = sec;
  }
  return out;
}
const putProfile = async (body, message = 'Gespeichert') => { const r = await api('PUT', '/v1/profile', body); take(r.summary); render(); toast(message); };
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const PERF = [['ftp', 'FTP in Watt', 'Leistung, die du etwa eine Stunde halten kannst'], ['lthrRide', 'Schwellenpuls Rad'], ['runPace', 'Laufschwelle in min/km', 'Tempo, das du etwa eine Stunde halten kannst, z. B. 4:45'], ['lthrRun', 'Schwellenpuls Laufen'], ['css', 'CSS in min/100 m', 'Schwelle beim Schwimmen, z. B. 1:50'], ['hrMax', 'Maximalpuls'], ['hrRest', 'Ruhepuls']];
const isPace = k => k === 'runPace' || k === 'css';
// Bei Pace (auch CSS) ist die kleinere Zahl schneller, deshalb andere Worte an den offenen Enden.
function span(k, r) {
  const pace = isPace(k), text = v => (pace ? mss(v) : num(v));
  if (r.from === r.to) return text(r.from);
  return r.from === null ? `${pace ? 'ab' : 'bis'} ${text(r.to)}` : r.to === null ? `${pace ? 'bis' : 'ab'} ${text(r.from)}` : `${text(r.from)} bis ${text(r.to)}`;
}
const field = (name, label, value, { mode = 'text', hint = '' } = {}) => `<label class="field">${label}${hint ? `<span class="soft small">${hint}</span>` : ''}<input name="${name}" type="text" inputmode="${mode}" autocomplete="off" value="${esc(value)}"></label>`;
const area = (name, label, value, hint) => `<label class="field">${label}<textarea name="${name}" rows="2" maxlength="300" placeholder="${hint}">${esc(value || '')}</textarea></label>`;
const save = extra => `<div class="foot">${ERR}<button class="btn main">Speichern</button>${extra || ''}</div>`;
const profileSheets = {
  time() {
    const t = S.data.profile?.time;
    openSheet('Trainingszeit', `<form id="ptime" class="stack" style="gap:20px"><div class="pair">${field('normal', 'Normale Woche (h)', plain(t?.normal), { mode: 'decimal' })}${field('max', 'Obergrenze (h)', plain(t?.max), { mode: 'decimal' })}</div>
      <p class="soft small">Die Obergrenze gilt für Saisonplan, Wochenziele und KI-Plan. Die Angaben je Wochentag gelten für den KI-Plan und gehen dafür an die KI. Ein leeres Feld heißt: keine Vorgabe.</p>
      ${DAYS.map((l, i) => { const d = t?.days[i] || {}; const chip = (k, c) => `<label class="chip"><input type="checkbox" name="${k}${i}" ${d[k] ? 'checked' : ''}>${c}</label>`; return `<fieldset><legend>${l}</legend>${`<input class="plainfield" name="h${i}" type="text" inputmode="decimal" autocomplete="off" aria-label="${l}, Stunden" placeholder="Stunden, z. B. 1,5" value="${d.min ? plain(Math.round(d.min / 60 * 100) / 100) : ''}">`}<div class="chips">${chip('rest', 'Ruhetag')}${chip('swim', 'Schwimmen')}${chip('double', '2 Einheiten')}</div></fieldset>`; }).join('')}${save()}</form>`);
  },
  perf() {
    const f = S.data.profile?.perf || {};
    openSheet('Leistungswerte', `<form id="pperf" class="stack"><p class="soft small">Trag nur ein, was du kennst. Daraus berechnet dein Server die Trainingszonen.</p>${PERF.map(([k, l, hint]) => field(k, l, f[k] ? (isPace(k) ? mss(f[k]) : f[k]) : '', { mode: isPace(k) ? 'text' : 'numeric', hint })).join('')}${save()}</form>`);
  },
  experience() {
    const x = S.data.profile?.experience || {};
    openSheet('Erfahrung und Vorlieben', `<form id="pexperience" class="stack">${field('since', 'Triathlon seit (Jahr)', plain(x.since), { mode: 'numeric' })}${area('good', 'Das kann ich gut', x.good, 'z. B. lange Radfahrten')}${area('improve', 'Daran will ich arbeiten', x.improve, 'z. B. Freiwasser, Verpflegung')}${area('likes', 'Das mag ich, das nicht', x.likes, 'z. B. im Winter Rolle, ungern Laufband')}${save()}</form>`);
  },
  results() {
    const l = S.data.profile?.results || [];
    openSheet('Bisherige Ergebnisse', `${l.length ? `<ul class="units">${l.map((r, i) => `<li><button class="unit names" data-profile="result" data-nr="${i}"><b>${esc(r.name)}</b><span class="soft small">${[r.year, RACES[r.type]?.[0], r.times?.total && `${hms(r.times.total)} h`].filter(Boolean).join(' · ')}</span></button></li>`).join('')}</ul>` : '<p class="soft">Mit Teilzeiten sieht man später, wo du am meisten Zeit gewinnen kannst.</p>'}<button class="btn main" data-profile="result">Ergebnis eintragen</button>`);
  },
  result(nr) {
    const r = nr === undefined ? {} : S.data.profile.results[nr];
    openSheet(nr === undefined ? 'Ergebnis eintragen' : 'Ergebnis ändern', `<form id="presult" class="stack" data-nr="${nr ?? ''}">${field('name', 'Wettkampf', r.name || '')}${field('year', 'Jahr', plain(r.year), { mode: 'numeric' })}
      <fieldset><legend>Distanz</legend><div class="chips">${Object.entries(TRI_RACES).map(([k, [l]]) => `<label class="chip"><input type="radio" name="kind" value="${k}" ${k === (r.type || 'middle') ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
      ${timeFields(r.times)}${save(nr === undefined ? '' : `<button type="button" class="btn t-red" data-act="resultdel" data-nr="${nr}">Löschen</button>`)}</form>`);
  },
  // Beides steht unter „Mehr“ bei „Krafttraining“ (seit 1.55). Im Speicher heißen die Ergänzungen weiter „gear“.
  extra() {
    openSheet('Ergänzungen', `<form id="pbody" class="stack"><label class="field">Was soll fürs Krafttraining noch gelten?<textarea name="gear" rows="6" maxlength="500" placeholder="z. B. Kettlebell 10 kg, TRX, keine Klimmzüge">${esc(S.data.profile?.body?.gear || '')}</textarea></label>
      <p class="soft small">Der KI-Coach richtet sich danach, wenn du unter „Angaben für den KI-Coach“ zugestimmt hast. Aktuelle Beschwerden schreibst du besser direkt beim KI-Plan dazu, dort prüft sie eine zweite Anfrage. Die Übungen, die die App selbst auswählt, richten sich nur nach „Ausrüstung und Erfahrung“ und „Schwachstellen“.</p>${save()}</form>`);
  },
  share() {
    openSheet('Angaben für den KI-Coach', `<form id="pshare" class="stack"><p>Erfahrung, Ausrüstung und deine Trainingsphase nutzt der KI-Coach immer. Mit deiner Zustimmung plant er auch nach Schwachstellen und Ergänzungen.</p><label class="check"><input type="checkbox" name="share" ${S.data.profile?.body?.ai ? 'checked' : ''}><span>${SHARE}</span></label><p class="soft small">Jahrgang, Größe, Gewichte aus deinen Einheiten und Testergebnisse gehen nicht mit. Ausschalten gilt ab der nächsten Anfrage.</p>${save()}</form>`);
  },
  body() {
    const b = S.data.profile?.body || {};
    openSheet('Körperdaten', `<form id="pbody" class="stack"><div class="pair">${field('born', 'Geburtsjahr', plain(b.born), { mode: 'numeric' })}${field('height', 'Größe in cm', plain(b.height), { mode: 'numeric' })}</div><p class="soft small">Das geht nicht an die KI. Dein Gewicht trägst du wie bisher in der Übersicht ein.</p>${save()}</form>`);
  },
};

async function post(path, body, message = 'Gespeichert') { const r = await api('POST', path, body); take(r.summary); render(); toast(message); }

// ---------- Ablauf einer Einheit ----------
const ZONES = ['', 'Locker', 'Grundlage', 'Tempo', 'Schwelle', 'Sehr hart'];
const PART = { warmup: 'Aufwärmen', main: 'Hauptteil', cooldown: 'Ausklang' };
const hasDetail = p => !!(p.steps?.length || p.exercises?.length);
const amount = sec => (sec < 60 ? `${sec} s` : sec % 60 ? `${mss(sec)} min` : `${sec / 60} min`);
const UNIT = { css: ' min/100 m', runPace: ' min/km', ftp: ' W' };
const OF = { ride: '% der FTP', run: '% vom Schwellentempo', swim: '% vom CSS-Tempo' };
const percent = ({ pct: p, sport }) => `${p[0] === p[1] ? p[0] : `${p[0]} bis ${p[1]}`} ${OF[sport]}`; // eigener Bereich statt Zone
function stepRow(s, multi) {
  const size = [s.meters ? km(s.sport === 'swim' || s.meters < 1000 ? 'swim' : s.sport, s.meters) : '', s.seconds ? amount(s.seconds) : ''].filter(Boolean).join(' in ');
  const goal = (s.targets || []).map(t => `${UNIT[t.key] ? '' : 'Puls '}${span(t.key, t)}${UNIT[t.key] || ''}`);
  return `<li><b>${multi ? `${SPORTS[s.sport]}: ` : ''}${s.repeat > 1 ? `${s.repeat} × ` : ''}${size || esc(s.text)}</b>${s.pct ? `<span class="small">${percent(s)}, ${esc(s.label || `Zone ${s.zone}`)}</span>` : s.zone ? `<span class="small">${esc(s.label || `Zone ${s.zone}, ${ZONES[s.zone]}`)}</span>` : ''}${goal.length ? `<span class="small aim">${goal.join(' · ')}</span>` : ''}${size && s.text ? `<span class="soft small">${esc(s.text)}</span>` : ''}${s.rest && s.repeat > 1 ? `<span class="soft small">dazwischen ${amount(s.rest)} ${s.restPct ? `bei ${percent({ pct: s.restPct, sport: s.sport })}${(s.restTargets || []).map(t => ` (${span(t.key, t)}${UNIT[t.key]})`).join('')}` : 'Pause'}</span>` : ''}</li>`;
}
function detail(p) {
  const steps = p.steps || [], ex = p.exercises || [];
  const need = steps.some(s => s.zone && s.sport !== 'strength' && !s.targets?.length);
  return `<div class="flow">${Object.entries(PART).map(([k, l]) => { const l2 = steps.filter(s => s.part === k); return l2.length ? `<h3>${l}</h3><ul>${l2.map(s => stepRow(s, p.sport === 'multi')).join('')}</ul>` : ''; }).join('')}
    ${ex.length ? `<h3>Übungen</h3><ul>${ex.map(e => `<li><b>${esc(e.name)}</b><span class="small">${e.sets} ${e.sets === 1 ? 'Satz' : 'Sätze'}${e.reps ? `, je ${esc(e.reps)}` : ''}</span>${e.why ? `<span class="small">${esc(e.why)}</span>` : ''}<span class="soft small">${[e.reserve !== null ? `aufhören, wenn noch ${e.reserve} gehen würden` : '', e.rest ? `${amount(e.rest)} Pause` : ''].filter(Boolean).join(' · ')}</span></li>`).join('')}</ul>` : ''}
    ${need ? '<p class="soft small">Deine eigenen Werte zu den Zonen erscheinen, sobald du unter „Mehr“ deine Leistungswerte einträgst.</p>' : ''}</div>`;
}
// Was ursprünglich geplant war und warum es geändert wurde.
function origBlock(p) {
  if (!p.orig) return '';
  const o = p.orig, sport = sportKey(o.sport), why = p.adapt?.reasons || [];
  return `<div class="stack orig"><h3>Ursprünglicher Plan</h3><p>${esc(planName(o))} <span class="soft small">${[dayText(o.date, { weekday: 'long', day: 'numeric', month: 'short' }), info(sport, o)].filter(Boolean).join(' · ')}</span></p>${!p.off && hasDetail(o) ? `<details><summary class="small">Ablauf im Original</summary>${detail(o)}</details>` : ''}
    ${why.length ? `<p class="soft small">Geändert am ${dayText(p.adapt.date)}, Grund: ${why.map(esc).join('; ')}.</p>` : ''}${p.date >= S.data.today ? `${ERR}<button class="btn" data-adapt="undo" data-id="${esc(p.id)}">Zurück zum Original</button>` : ''}</div>`;
}
const keepButton = p => (E && hasDetail(p) ? `<button type="button" class="btn" data-b="keep" data-id="${esc(p.id)}">In Bibliothek speichern</button>` : '');
function unitSheet(p) {
  const sport = sportKey(p.sport), live = sport === 'strength' && !p.off && !p.missed, coach = live && !!p.exercises?.length && p.exercises.every(e => e.id), own = live && p.exercises?.length && !coach, auto = live && !own;
  openSheet(esc(p.name || SPORTS[sport]), `<div class="stack"><p class="soft">${sportName(p)} · ${dayText(p.date, { weekday: 'long', day: 'numeric', month: 'long' })}${p.time ? `, ${at(p)}` : ''}${info(sport, p) ? ` · ${info(sport, p)}` : ''}</p>${p.off ? '<p><b>Ausgesetzt</b></p>' : ''}${p.note ? `<p>${esc(p.note)}</p>` : ''}${coach ? '' : detail(p)}${own ? '<div class="box stack"><p class="soft small">Diese Übungen stammen noch aus einem früheren KI-Plan. Mit den Übungen der App kannst du die Einheit hier starten.</p><p class="error" role="alert"></p><button class="btn" data-act="planown" data-id="' + esc(p.id) + '">Übungen der App nehmen</button></div>' : ''}${auto ? '<div id="kplan" class="stack"><p class="soft small">Übungen laden …</p></div>' : ''}${origBlock(p)}${keepButton(p)}${p.date < allDays()[0]?.date ? '' : `<button class="btn" data-plan-edit="${esc(p.id)}">${p.off ? 'Ändern und wieder einplanen' : 'Ändern oder verschieben'}</button>`}</div>`);
  if (auto) { const el = $('#kplan'); loadKraft().then(k => k.planBox(el, p), e => { el.innerHTML = `<p class="soft small">${esc(e.message)}</p>`; }); }
}

// ---------- Trainierte Einheit: Vergleich und Anstrengung ----------
const EFFORTS = ['', 'sehr leicht', 'leicht', 'leicht', 'mittel', 'mittel', 'anstrengend', 'hart', 'sehr hart', 'sehr hart', 'alles gegeben'];
const FEELS = ['', 'Sehr schwach', 'Schwach', 'Normal', 'Stark', 'Sehr stark']; // Stufen wie bei Garmin
const TABS4 = [['over', 'Übersicht'], ['flow', 'Verlauf'], ['laps', 'Runden'], ['zones', 'Zonen']];
const box = html => `<section class="box stack">${html}</section>`;
// Aufzeichnung der Uhr und Krafteinheit aus der App: trennen oder wieder zusammenfügen.
function pairBox(u) {
  const joined = u.log && u.id[0] === 'g'; if (!joined && !u.apart) return '';
  return box(`<h3>Uhr und Übungen</h3><p class="soft small">${joined ? 'Zusammengefügt: Zeit, Dauer und Puls von der Uhr, Übungen und Sätze aus dem Krafttraining.' : 'Getrennt: Die Aufzeichnung deiner Uhr steht als eigene Einheit im Kalender, beide zählen zur Belastung.'}</p>${ERR}<button type="button" class="btn" data-act="pair" data-id="${esc(u.log)}" ${joined ? 'data-apart="1"' : ''}>${joined ? 'Trennen' : 'Wieder zusammenfügen'}</button>`);
}
function doneSheet({ u, date }) {
  const old = date < allDays()[0]?.date; // aus nachgeladenen Wochen: nur ansehen
  const sport = sportKey(u.sport), p = u.plan, tabs = /^g\d+$/.test(u.id) && ['swim', 'ride', 'run', 'multi'].includes(sport);
  track = { u, date, sport, d: null };
  const wait = '<p class="soft small">Aufzeichnung lädt …</p>';
  openSheet(esc(p?.name || u.name || SPORTS[sport]), `<p class="soft">${p ? sportName(p) : SPORTS[sport]} · ${dayText(date, { weekday: 'long', day: 'numeric', month: 'long' })}${u.time ? `, ${esc(u.time)} Uhr` : ''}</p>
    ${tabs ? `<div class="seg four" role="group" aria-label="Ansicht">${TABS4.map(([k, l], i) => `<button type="button" data-view="${k}" aria-pressed="${!i}">${l}</button>`).join('')}</div>` : ''}
    <div class="view" data-panel="over"><div id="over" class="view">${overview()}</div><button type="button" class="btn" data-act="share">Bild teilen</button>${sport === 'ride' && !old ? bikeBox(u) : ''}${old ? '' : pairBox(u)}${u.log ? '<div id="klog" class="view"><p class="soft small">Übungen laden …</p></div>' : ''}${tabs ? `<div id="detail" class="view">${wait}</div>` : ''}
      ${old ? (u.rpe || u.feel ? box(`<h3>Deine Angaben</h3><p>${[u.rpe && `Anstrengung ${u.rpe} von 10`, u.feel && FEELS[u.feel]].filter(Boolean).join(' · ')}</p>`) : '') : `<form id="rating" class="box stack" data-id="${esc(u.id)}"><fieldset><legend>Wie anstrengend war es?</legend><div class="seg ten">${Array.from({ length: 10 }, (_, i) => i + 1).map(n => `<label aria-label="${n}, ${EFFORTS[n]}"><input type="radio" name="rpe" value="${n}" ${u.rpe === n ? 'checked' : ''}>${n}</label>`).join('')}</div><div class="row ends soft small" aria-hidden="true"><span>1 = sehr leicht</span><span>10 = alles gegeben</span></div></fieldset>
      <fieldset><legend>Wie ging es dir?</legend><div class="chips">${FEELS.slice(1).map((l, i) => `<label class="chip"><input type="radio" name="feel" value="${i + 1}" ${u.feel === i + 1 ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
      ${u.device?.rpe || u.device?.feel ? `<p class="soft small">${u.device?.rpe && u.device?.feel ? 'Beide Angaben kommen' : u.device?.rpe ? 'Die Anstrengung kommt' : 'Das Befinden kommt'} von deinem Garmin-Gerät. Speicherst du hier etwas anderes, gilt deine Angabe.</p>` : ''}
      ${ERR}<button class="btn main">Speichern</button>${u.own ? '<button type="button" class="btn" data-act="ratingdel">Eigene Angabe löschen</button>' : ''}</form>`}
      ${p ? box(`${p.note ? `<p>${esc(p.note)}</p>` : ''}${hasDetail(p) ? `<details><summary class="small">Geplanter Ablauf</summary>${detail(p)}</details>` : ''}${origBlock({ ...p, date: '' })}${keepButton(p)}${old ? '' : `<button class="btn" data-plan-edit="${esc(p.id)}">Plan ändern</button>`}`) : ''}</div>
    ${tabs ? TABS4.slice(1).map(([k]) => `<div class="view" data-panel="${k}" id="v-${k}" hidden>${wait}</div>`).join('') : ''}`);
  if (tabs) loadDetail();
  if (u.log) { const el = $('#klog'); loadKraft().then(k => k.fill(el, u.log), () => { el.innerHTML = '<p class="soft small">Die Übungen lassen sich gerade nicht anzeigen.</p>'; }); }
}
function showView(k) {
  $('#sheet').querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === k));
  $('#sheet').querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== k; });
  $('#sheet .panel').scrollTop = 0;
}
// Übersicht: erst aus der Wochenliste, mit der Aufzeichnung dann vollständig.
function overview() {
  const { u, date, sport, d } = track, p = u.plan, c = u.check, title = verdict(u), endurance = ['swim', 'ride', 'run', 'multi'].includes(sport);
  const easy = u.split ? 100 - Math.round(u.split.hard / u.split.sec * 100) : null, both = c && seenDays().find(x => x.date === date).units.filter(x => x.plan?.id === p.id).length > 1;
  const time = v => (v ? longTime(v) : '–'), done = { dur: c ? c.dur : u.dur, dist: c ? c.dist : u.dist }, q = d?.planned, about = q?.about ? 'ca. ' : '', load = d?.load?.points ? d.load : null, w = d?.swim;
  const goal = { dur: p?.dur || 0, dist: p?.dist || (both ? 0 : q?.dist) || 0 }, speed = (m, sec) => (m && sec && !both && sport !== 'multi' ? m / sec : 0), v = w ? w.v : speed(done.dist, done.dur), v0 = q?.v || speed(goal.dist, p?.dist ? goal.dur : q?.dur);
  const diff = (x, y) => { if (!x || !y) return ''; const n = Math.round((y / x - 1) * 100); return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} %`; };
  const rows = [
    ['Dauer', time(goal.dur), time(done.dur), diff(goal.dur, done.dur)],
    ...(w ? [['Im Wasser', '–', time(w.sec), ''], ...(w.rest ? [['Pausen', '–', time(w.rest), '']] : [])] : []),
    ...(goal.dist || done.dist ? [['Distanz', goal.dist ? about + km(sport, goal.dist) : '–', km(sport, done.dist) || '–', diff(goal.dist, done.dist)]] : []),
    ...(v ? [[sport === 'ride' ? 'Tempo' : sport === 'swim' ? 'Tempo je 100 m' : 'Tempo je km', v0 ? (q?.v ? 'ca. ' : about) + shortSpeed(sport, v0) : '–', shortSpeed(sport, v), diff(v0, v)]] : []),
    ...(w ? [[`Bahnen (${poolText(w.pool)})`, '–', num(w.count), ''], ...(w.strokes ? [['Züge je Bahn', '–', num(w.strokes, 1), '']] : [])] : []),
    ...(load ? [['Belastung', q?.points ? `ca. ${num(q.points)}` : '–', num(load.points), diff(q?.points, load.points)], ['Intensität', q?.factor ? `ca. ${num(q.factor, 2)}` : '–', num(load.factor, 2), diff(q?.factor, load.factor)]] : []),
    ...(endurance && (easy !== null || c?.planHard != null) ? [['Locker', c?.planHard == null ? '–' : `${100 - c.planHard} %`, c ? (c.doneHard === null ? '–' : `${100 - c.doneHard} %`) : `${easy} %`, '']] : []),
    ...(d?.up ? [['Höhenmeter', '–', `${num(d.up)} m`, '']] : []), ...(d?.kcal ? [['Kalorien', '–', `${num(d.kcal)} kcal`, '']] : []),
  ];
  const notes = [
    both ? 'Rad und Laufen sind hier zusammengezählt.' : '',
    c?.effort === 'harder' && c.easyPlan ? 'Das sollte eine lockere Einheit sein. Hier darfst du bewusst langsamer machen.' : '',
    c?.effort === 'lag' ? 'Bei kurzen Intervallen steigt der Puls verzögert. Sie wirken deshalb lockerer, als sie waren.' : '',
    ['harder', 'easier'].includes(c?.effort) && !u.split?.own && S.data.analysis?.zoneGap.some(g => [sport, 'all'].includes(g.sport)) ? 'Diese Einheit zählt noch nach den Pulszonen deiner Uhr. Die weichen von deinem Profil ab, der Vergleich ist deshalb ungenau.' : '',
    c?.felt ? 'Für eine lockere Einheit hat sie sich hart angefühlt.' : '',
    endurance && c && c.doneHard === null ? 'Für diese Einheit fehlen genug Pulswerte. Ob sie locker genug war, lässt sich nicht sagen.' : '',
    w ? 'Das Tempo ist ohne Pausen gerechnet.' : '',
    sport === 'swim' && u.split ? (u.split.pace ? `Locker zählt hier nach deinem Tempo und deiner CSS, nicht nach dem Puls.${w?.other ? ' Andere Stile als Kraul sind meist langsamer und zählen deshalb eher als locker.' : ''}` : 'Im Wasser misst die Uhr den Puls oft ungenau.') : '',
    load ? `Eine Stunde an deiner Schwelle ergibt Belastung 100. Berechnet aus ${sport === 'ride' ? 'Watt und FTP' : sport === 'swim' ? 'Tempo und CSS, ohne Pausen' : 'Tempo und Schwellenpace, ohne Steigungen'}. Die Formkurve rechnet anders, nach dem Puls.` : '',
    d?.ready && d.load?.reason === 'target' ? `Für Belastung und Intensität fehlt ${sport === 'ride' ? 'deine FTP' : sport === 'swim' ? 'deine CSS' : 'deine Schwellenpace'} im Profil.` : '',
    q?.about || q?.points ? '„ca.“ ist aus den geplanten Zonen geschätzt.' : '',
  ].filter(Boolean);
  const tile = (l, x) => `<div><span>${l}</span><b>${x}</b></div>`, third = load ? tile('Belastung', num(load.points)) : u.avgHr ? tile('Puls', num(u.avgHr)) : '';
  const tiles = [tile('Dauer', time(u.dur)), u.dist ? tile('Distanz', km(sport, u.dist)) : '', third].filter(Boolean);
  // Grenzen des Balkens wie bei „kürzer“ und „länger“ im Urteil
  const at = n => { const e = [0, 60, 80, 125, 150, 210], x = [0, 100 / 6, 200 / 6, 400 / 6, 500 / 6, 100], i = Math.min(4, Math.max(0, e.findLastIndex(z => n >= z))); return Math.min(100, x[i] + (n - e[i]) / (e[i + 1] - e[i]) * (x[i + 1] - x[i])); };
  const keep = c?.pct != null ? `<div class="keep" role="img" aria-label="${num(c.pct)} Prozent vom Plan"><i></i><i></i><i></i><i></i><i></i><em style="left:${at(c.pct).toFixed(1)}%"></em></div><p class="center"><b class="mid">${num(c.pct)} %</b><br><span class="soft small">der geplanten ${c.by === 'dist' ? 'Distanz' : 'Dauer'}</span></p>` : '';
  return `<div class="tiles" style="grid-template-columns:repeat(${tiles.length},minmax(0,1fr))">${tiles.join('')}</div>${box(`${c ? `<h3>Einhaltung</h3>${keep}${title ? `<p class="center"><b>${title}</b></p>` : ''}` : '<h3>Werte</h3>'}
    <table class="versus done"><tr><td></td>${c ? '<th>Geplant</th>' : ''}<th>Trainiert</th>${c ? '<td></td>' : ''}</tr>${rows.map(([l, a, b, x]) => `<tr><th>${l}</th>${c ? `<td class="soft">${a}</td>` : ''}<td><b>${b}</b></td>${c ? `<td>${x}</td>` : ''}</tr>`).join('')}</table>${notes.map(n => `<p class="soft small">${n}</p>`).join('')}`)}`;
}

// ---------- Trainingsanalyse ----------
const fileError = e => ({ key: `Garmin gibt die Originaldateien nicht heraus (Antwort ${num(e.status)}). Der Server versucht es morgen wieder.`, rate: 'Garmin bremst gerade. Weiter geht es in etwa einer Stunde.', file: 'Eine Datei ließ sich nicht lesen.' }[e.kind] || `Eine Datei ließ sich nicht laden (Antwort ${num(e.status)}).`);
const filesInfo = p => (p?.all ? `<p class="soft small">Aufzeichnungen ausgewertet: ${num(p.done)} von ${num(p.all)} Einheiten${p.open ? `, ${num(p.open)} noch offen` : ''}.${p.error ? ` ${fileError(p.error)}` : ''}</p>` : '');

// ---------- Einheit im Detail: Intervalle, Strecke ----------
let track = null; // offene Einheit { u, date, sport, d: Aufzeichnung }, nur im Arbeitsspeicher
// Entkopplung in Worten. Die Grenzen 3 und 8 % sind Annahmen der App.
const RISE = pct => (pct < -3 ? 'Niedrig: Dein Puls lag hinten sogar tiefer.' : pct < 3 ? 'Niedrig: Dein Puls blieb stabil.' : pct <= 8 ? 'Mäßig: Dein Puls ist etwas gestiegen.' : 'Hoch: Dein Puls ist deutlich gestiegen.');
const risePct = x => `${x.pct > 0 ? '+' : x.pct < 0 ? '−' : ''}${num(Math.abs(x.pct), 1)} %`;
const speedText = (sport, v) => (!(v > 0.2) ? '–' : sport === 'run' ? `${mss(Math.round(1000 / v))} min/km` : sport === 'swim' ? `${mss(Math.round(100 / v))} min/100 m` : `${num(v * 3.6, 1)} km/h`);
const shortSpeed = (sport, v) => (sport === 'ride' ? `${num(v * 3.6, 1)} km/h` : mss(Math.round((sport === 'swim' ? 100 : 1000) / v)));
const longTime = sec => (sec >= 3600 ? `${Math.floor(sec / 3600)}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}` : mss(sec));
const readUnit = ({ u, date }) => api('GET', `/v1/unit?id=${encodeURIComponent(u.id)}&date=${date}${u.plan ? `&plan=${encodeURIComponent(u.plan.id)}` : ''}`);
async function loadDetail() {
  const mine = track, here = () => track === mine && $('#detail');
  try {
    const d = await readUnit(mine);
    if (!here()) return; // inzwischen geschlossen
    Object.assign(track, d, { d });
    const has = k => d.route.flat().some(q => q[k] !== null);
    track.modes = [['hr', 'Puls'], ['v', 'Tempo'], ['w', 'Watt']].filter(([k]) => has(k)); track.mode = track.modes[0]?.[0];
    $('#over').innerHTML = overview();
    $('#detail').innerHTML = [repsBlock(d), swimGoals(d), techniqueBlock(d), driftBlock(d)].join('') + (d.ready ? '' : detailNote(d));
    $('#v-flow').innerHTML = (d.route.length ? '<div id="route" class="view"></div>' : '') + lengthsBlock(d) + curvesBlock(d) + detailNote(d);
    $('#v-laps').innerHTML = d.swim ? setsBlock(d) : lapsBlock(d); $('#v-zones').innerHTML = zonesBlock(d);
    if (d.route.length) drawRoute(); if (d.swim) drawLengths('v');
  } catch (e) { if (here()) for (const id of ['#detail', '#v-flow', '#v-laps', '#v-zones']) $(id).innerHTML = `<p class="soft small">${esc(e.message)} Die Aufzeichnung lässt sich gerade nicht anzeigen.</p>`; }
}
function detailNote(d) {
  if (!d.ready) return `<p class="soft small">${d.failed ? 'Die Aufzeichnung dieser Einheit ließ sich nicht lesen.' : 'Die Aufzeichnung ist noch nicht ausgewertet. Das macht dein Server im Hintergrund.'}</p>`;
  if (!d.current) return '<p class="soft small">Nach dem Update liest dein Server die Aufzeichnung noch einmal ein. Danach stehen hier alle Werte.</p>';
  if (d.swim) return ''; // im Becken gibt es keine Strecke
  if (d.routeState === 'off') return '<p class="soft small">Strecken speicherst du nicht. Ändern kannst du das unter „Mehr“.</p>';
  if (d.routeState === 'wait') return '<p class="soft small">Die Strecke wird gerade neu eingelesen.</p>';
  return d.route.length ? '' : '<p class="soft small">Keine Strecke: Es fehlt GPS, oder alles liegt in deinen privaten Bereichen.</p>';
}
const REPS_WHY = {
  target: 'Für die Intervalle fehlt dein Schwellenwert im Profil: FTP beim Rad, Schwellenpace beim Laufen.', signal: 'Für die Intervalle fehlen Watt oder Tempo in der Aufzeichnung.',
  short: 'Intervalle unter etwa einer Minute prüft die App nicht, das wäre zu ungenau.', unclear: 'Die geplanten Intervalle sind in der Aufzeichnung nicht sicher zu erkennen.',
};
function repsBlock(d) {
  const r = d.intervals; if (!r) return '';
  if (r.reason) return `<div class="box stack"><h3>Intervalle</h3><p class="soft small">${REPS_WHY[r.reason] || REPS_WHY.unclear}</p></div>`;
  const ride = track.sport === 'ride', show = v => (ride ? `${num(v)} W` : mss(v)), n = r.list.length, ok = r.list.filter(x => x.state === 'ok').length;
  const STATE = ride ? { ok: 'im Ziel', low: 'zu wenig', high: 'zu viel' } : { ok: 'im Ziel', low: 'zu langsam', high: 'zu schnell' };
  const goal = x => (ride ? (x.to ? `${num(x.from)} bis ${num(x.to)} W` : `ab ${num(x.from)} W`) : x.to ? `${mss(x.from)} bis ${mss(x.to)}` : `${mss(x.from)} oder schneller`);
  const goals = [...new Set(r.list.map(goal))];
  return `<div class="box stack"><h3>Intervalle</h3><p><b>${n === 1 ? (ok ? 'Im Zielbereich' : `Nicht im Zielbereich: ${STATE[r.list[0].state]}`) : `${ok} von ${n} im Zielbereich`}</b></p><p class="soft small">Ziel${ride ? '' : ' in min/km'}: ${goals.join(' und ')}</p>
    <table class="versus reps"><tr><td></td><th>Dauer</th><th>${ride ? 'Watt' : 'Pace'}</th><th>Puls</th><th>Ziel</th></tr>${r.list.map((x, i) => `<tr><th>${i + 1}</th><td>${mss(x.sec)}</td><td>${show(x.value)}</td><td>${num(x.hr)}</td><td>${STATE[x.state]}</td></tr>`).join('')}</table>
    <p class="soft small">Puls ist der höchste Wert. Der Server sucht die Intervalle selbst, auf einige Sekunden genau.</p></div>`;
}
// ---------- Schwimmen: Serien, Technik, Bahnen ----------
const STROKES = ['Kraul', 'Rücken', 'Brust', 'Schmetterling', 'Übung', 'gemischt', 'Lagen', 'Lagen', 'Lagen'], styleName = s => STROKES[s] || 'Stil unbekannt';
const per100 = v => mss(Math.round(100 / v)), poolText = m => `${num(m, m % 1 ? 1 : 0)} m`;
const SWIM_STATE = { ok: 'im Ziel', low: 'langsam', high: 'schnell' };
const swimAim = g => (g.from && g.to ? `${mss(g.to)} bis ${mss(g.from)}` : g.from ? `${mss(g.from)} oder schneller` : `${mss(g.to)} oder langsamer`);
function swimGoals(d) {
  const g = d.swim?.goals; if (!g) return '';
  const why = { target: 'Für den Vergleich fehlt deine CSS im Profil.', unclear: 'Die geplanten Serien sind in der Aufzeichnung nicht sicher zu erkennen. Dafür müssen Anzahl und Strecke genau passen.' };
  return box(`<h3>Geplante Serien</h3>${g.reason ? `<p class="soft small">${why[g.reason] || why.unclear}</p>` : `<p><b>${num(g.ok)} von ${num(g.n)} im Zieltempo</b></p><p class="soft small">Einzeln stehen sie unter „Runden“. Bis 2 % daneben gilt als getroffen.</p>`}`);
}
function techniqueBlock(d) {
  const t = d.swim?.technique; if (!t) return '';
  const head = { more: 'Gegen Ende mehr Züge je Bahn', less: 'Gegen Ende weniger Züge je Bahn', same: 'Gleich viele Züge bis zum Schluss' }[t.trend];
  return box(`<h3>Technik</h3><p><b>${head}</b></p><table class="versus"><tr><td></td><th>1. Hälfte</th><th>2. Hälfte</th></tr><tr><th>Züge je Bahn</th>${t.strokes.map(x => `<td>${num(x, 1)}</td>`).join('')}</tr><tr><th>Tempo je 100 m</th>${t.pace.map(x => `<td>${mss(x)}</td>`).join('')}</tr></table>
    <p class="soft small">Verglichen sind ${num(t.n)} Kraulbahnen mit ähnlichem Tempo. ${t.trend === 'more' ? 'Das kann an Ermüdung liegen, auch Übungen oder eine bewusst höhere Frequenz ändern die Zahl. ' : ''}Die Uhr zählt nur die Züge des Arms, an dem du sie trägst.</p>`);
}
// Aufeinanderfolgende Serien mit gleicher Strecke, gleichem Stil und gleichem Ziel stehen zusammen: „8 × 100 m“.
function setsBlock(d) {
  const groups = [], key = s => [s.m, s.style, s.goal?.from, s.goal?.to].join();
  for (const s of d.swim.sets) { if (groups.length && key(groups.at(-1)[0]) === key(s)) groups.at(-1).push(s); else groups.push([s]); }
  const goal = d.swim.sets.some(s => s.goal), strokes = d.swim.sets.some(s => s.strokes), cols = 4 + goal + strokes;
  const row = (s, i) => `<tr><th>${i + 1}</th><td>${longTime(s.sec)}</td><td><b>${per100(s.v)}</b></td>${strokes ? `<td>${s.strokes ? num(s.strokes, 1) : '–'}</td>` : ''}<td>${s.rest ? mss(s.rest) : '–'}</td>${goal ? `<td>${s.goal ? SWIM_STATE[s.goal.state] : ''}</td>` : ''}</tr>`;
  return box(`<h3>Serien</h3><p class="soft small">Becken: ${poolText(d.swim.pool)}. Eine neue Serie beginnt nach einer Pause oder wenn du die Rundentaste drückst.</p>
    <table class="versus done sets"><tr><td></td><th>Zeit</th><th>je 100 m</th>${strokes ? '<th>Züge</th>' : ''}<th>Pause</th>${goal ? '<th>Ziel</th>' : ''}</tr>${groups.map(g => `<tr class="group"><th colspan="${cols}">${g.length > 1 ? `${g.length} × ` : ''}${num(g[0].m)} m ${styleName(g[0].style)}${g[0].goal ? `<span class="soft small">Ziel ${swimAim(g[0].goal)}</span>` : ''}</th></tr>${g.map(row).join('')}`).join('')}</table>
    <p class="soft small">${strokes ? 'Züge sind der Schnitt je Bahn. ' : ''}Die Uhr kann Bahnen falsch zählen oder den Stil verwechseln.</p>`);
}
// Ein Balken je Bahn auf der Zeitachse, Pausen bleiben frei.
const lengthsBlock = d => (d.swim ? '<div id="lengths" class="view"></div>' : '');
const BH = 120;
function drawLengths(mode) {
  const area = $('#lengths'), w = track.swim; if (!area || !w) return;
  const l = w.lengths, total = Math.max(...l.map(b => b[0] + b[1])), value = b => (mode === 'v' ? w.pool / b[1] : b[2] || 0), all = l.map(value).filter(Boolean), hi = Math.max(...all), lo = Math.min(...all);
  const low = mode === 'v' ? Math.max(0, lo - (hi - lo) * 0.35 - 0.05) : 0, modes = [['v', 'Tempo'], ...(w.strokes ? [['n', 'Züge']] : [])];
  track.swimMode = mode;
  area.innerHTML = box(`<h3>Bahnen</h3>${modes.length > 1 ? `<div class="seg" role="group" aria-label="Höhe der Balken">${modes.map(([m, t]) => `<button type="button" data-swim-mode="${m}" aria-pressed="${m === mode}">${t}</button>`).join('')}</div>` : ''}
    <svg class="lengths" viewBox="0 0 ${LW} ${BH}" preserveAspectRatio="none" data-lengths role="img" aria-label="${num(l.length)} Bahnen im Verlauf, die Serien stehen unter Runden">${l.map((b, i) => { const x = b[0] / total * LW, wide = b[1] / total * LW, h = value(b) ? Math.max(3, (value(b) - low) / (hi - low || 1) * (BH - 4)) : 0; return `<rect data-n="${i}" x="${x.toFixed(2)}" y="${(BH - h).toFixed(1)}" width="${Math.max(0.6, wide - Math.min(0.8, wide * 0.2)).toFixed(2)}" height="${h.toFixed(1)}"/>`; }).join('')}</svg>
    <div class="row soft small" aria-hidden="true">${[0, 0.25, 0.5, 0.75, 1].map(p => `<span>${longTime(Math.round(total * p))}</span>`).join('')}</div>
    <p class="small" data-length aria-live="off">Tippe auf einen Balken für genaue Werte.</p>
    <p class="soft small">${mode === 'v' ? `Höher heißt schneller. Schnellste Bahn ${per100(hi)}, langsamste ${per100(lo)} min/100 m.` : `Höher heißt mehr Züge: ${num(lo)} bis ${num(hi)} je Bahn.`} Lücken sind Pausen.</p>`);
}
function probeLength(e, svg) {
  const w = track.swim, b = svg.getBoundingClientRect(), total = Math.max(...w.lengths.map(l => l[0] + l[1])), t = (e.clientX - b.left) / b.width * total, far = l => Math.max(l[0] - t, t - l[0] - l[1], 0);
  let i = 0; w.lengths.forEach((l, k) => { if (far(l) < far(w.lengths[i])) i = k; });
  const l = w.lengths[i]; svg.querySelectorAll('.on').forEach(r => r.classList.remove('on')); svg.querySelector(`[data-n="${i}"]`).classList.add('on');
  $('#lengths [data-length]').textContent = [`Bahn ${num(i + 1)}`, `${num(l[1], 1)} s`, `${per100(w.pool / l[1])} min/100 m`, l[2] ? `${num(l[2])} Züge` : '', styleName(l[3])].filter(Boolean).join(' · ');
}
const driftHelp = () => `<details><summary class="small">So liest du den Wert</summary><div class="stack small"><p>Anfangs gehören Puls und Tempo oder Leistung fest zusammen. Wirst du müde, steigt der Puls, obwohl du nicht schneller wirst: Beide entkoppeln sich.</p><p><b>Beispiel:</b> In beiden Hälften fährst du 180 Watt. Dein Puls liegt erst bei 140, dann bei 147. Das sind 5 % Entkopplung.</p>
    <ul class="plain"><li><b>Unter 3 %, niedrig:</b> Der Puls blieb stabil. Du hast das Tempo gut durchgehalten.</li><li><b>3 bis 8 %, mäßig:</b> Der Puls ist etwas gestiegen. Das kommt bei langen Einheiten oft vor.</li><li><b>Über 8 %, hoch:</b> Vielleicht war die Einheit für diesen Tag zu lang oder zu schnell, oder es war heiß.</li><li><b>Unter 0 %:</b> Der Puls war hinten tiefer als vorn. Weit unter 0 ist nicht besser als 0. Oft liegt es am Wetter, am Wind oder an der Pulsmessung.</li></ul>
    <p><b>Zielbild:</b> Der Wert bleibt meist unter 3 %, auch wenn deine Einheiten länger werden. Das spricht für eine gute Ausdauer. Eine einzelne Einheit sagt wenig.</p>
    <p><b>Was den Wert erhöht:</b> Ermüdung, Hitze (<a href="https://doi.org/10.1097/JES.0b013e31824c43af" target="_blank" rel="noopener noreferrer">Wingo 2012</a>) und zu wenig Trinken (<a href="https://doi.org/10.1097/00003677-200104000-00009" target="_blank" rel="noopener noreferrer">Coyle 2001</a>). Vergleiche deshalb Einheiten mit ähnlicher Länge und ähnlichem Wetter.</p>
    <p class="soft">Gezählt werden gleichmäßige Läufe ab 60 und Radfahrten ab 90 Minuten mit Watt, ohne die ersten zehn Minuten. Die Grenzen 3 und 8 % sind eine Festlegung dieser App. Im Marathon waren Läufer mit niedriger Entkopplung im Schnitt schneller (<a href="https://doi.org/10.1007/s40279-022-01680-5" target="_blank" rel="noopener noreferrer">Smyth 2022</a>, 82.303 Freizeitläufer). Das ist ein Zusammenhang, kein Beweis.</p></div></details>`;
function driftBlock(d) {
  const x = d.drift; if (!x) return '';
  const ride = track.sport === 'ride', show = v => (ride ? `${num(v)} W` : `${mss(v)} min/km`);
  return `<div class="box stack"><div class="row"><h3>Entkopplung</h3><b>${risePct(x)}</b></div><p>${RISE(x.pct)}</p><table class="versus"><tr><td></td><th>1. Hälfte</th><th>2. Hälfte</th></tr><tr><th>Puls</th><td>${num(x.hr[0])}</td><td>${num(x.hr[1])}</td></tr><tr><th>${ride ? 'Watt' : 'Pace'}</th><td>${show(x.out[0])}</td><td>${show(x.out[1])}</td></tr></table>
    <p class="soft small">${x.pct < 0 ? `Im Verhältnis zu${ride ? 'r Leistung' : 'm Tempo'} war dein Puls hinten sogar ${num(-x.pct, 1)} % niedriger.` : `Im Verhältnis zu${ride ? 'r Leistung' : 'm Tempo'} lag dein Puls hinten ${num(x.pct, 1)} % höher.`} Auch Hitze, wenig Trinken oder Wind können das ändern.</p>${driftHelp()}</div>`;
}
// Fünf Stufen einer Farbe von wenig nach viel. Puls nach den Zonen im Profil, sonst fünf gleich große Gruppen.
function buckets(mode, points) {
  const v = points.map(q => q[mode]).filter(x => x !== null && x > 0).sort((a, b) => a - b);
  const limits = mode === 'hr' && track.zones ? track.zones.slice(1) : [0.2, 0.4, 0.6, 0.8].map(p => v[Math.floor(p * v.length)] ?? 0);
  const level = x => (x === null ? 0 : limits.filter(l => x >= l).length);
  const text = x => (mode === 'v' ? (track.sport === 'ride' ? num(x * 3.6) : x > 0 ? mss(Math.round((track.sport === 'run' ? 1000 : 100) / x)) : '–') : num(x));
  const unitName = mode === 'hr' ? 'Schläge pro Minute' : mode === 'w' ? 'Watt' : track.sport === 'ride' ? 'km/h' : track.sport === 'run' ? 'min/km' : 'min/100 m';
  const labels = ['unter ' + text(limits[0]), ...limits.map(l => 'ab ' + text(l))];
  return { level, labels: mode === 'v' && track.sport !== 'ride' ? ['über ' + text(limits[0]), ...limits.map(l => 'bis ' + text(l))] : labels, unitName };
}
const RT = { w: 340, h: 260, pad: 14 };
function drawRoute() {
  const area = $('#route'), all = track.route.flat(); if (!area || !all.length) return;
  const { level, labels, unitName } = buckets(track.mode, all), k = Math.cos(all[0].lat * Math.PI / 180);
  const xs = all.map(q => q.lon * k), ys = all.map(q => -q.lat), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const scale = Math.min((RT.w - 2 * RT.pad) / (x1 - x0 || 1e-6), (RT.h - 2 * RT.pad) / (y1 - y0 || 1e-6)), ox = (RT.w - (x1 - x0) * scale) / 2, oy = (RT.h - (y1 - y0) * scale) / 2;
  const at = q => [ox + (q.lon * k - x0) * scale, oy + (-q.lat - y0) * scale], xy = q => at(q).map(n => n.toFixed(1)).join(' ');
  const reps = track.intervals?.list || [], inRep = q => reps.some(r => q.t >= r.start && q.t <= r.start + r.sec);
  // Aufeinanderfolgende Punkte derselben Stufe bilden ein Stück.
  const runs = (part, key) => { const out = []; for (let i = 1; i < part.length; i++) { const l = key(part[i]), last = out.at(-1); if (last && last.l === l) last.d += `L${xy(part[i])}`; else out.push({ l, d: `M${xy(part[i - 1])}L${xy(part[i])}` }); } return out; };
  const under = track.route.flatMap(p => runs(p, inRep)).filter(r => r.l).map(r => `<path class="rep" d="${r.d}"/>`).join('');
  const line = track.route.flatMap(p => runs(p, q => level(q[track.mode]))).map(r => `<path class="r${r.l}" d="${r.d}"/>`).join('');
  area.innerHTML = `<div class="box stack"><h3>Strecke</h3>${track.modes.length > 1 ? `<div class="seg" role="group" aria-label="Farbe nach">${track.modes.map(([m, l]) => `<button type="button" data-route-mode="${m}" aria-pressed="${m === track.mode}">${l}</button>`).join('')}</div>` : ''}
    <div class="chart" data-route><svg viewBox="0 0 ${RT.w} ${RT.h}" role="img" aria-label="Strecke ohne Karte, gefärbt nach ${track.modes.find(([m]) => m === track.mode)?.[1] || 'Verlauf'}">${under}${line}<circle class="spot" r="6" hidden/></svg></div>
    <p class="small" data-readout aria-live="off">Tippe auf die Linie für genaue Werte.</p>
    ${track.mode ? `<ul class="ramp" aria-label="Farben">${labels.map((t, i) => `<li><i class="r${i}"></i>${t}</li>`).join('')}</ul><p class="soft small">${unitName}${track.mode === 'hr' && track.zones ? ', nach deinen Zonen 1 bis 5' : ''}${reps.length ? '. Der orange Rand zeigt die Intervalle' : ''}.</p>` : ''}
    <p class="soft small">${S.data.status.privacy?.ends ? 'Start und Ziel sind ausgeblendet' : 'Start und Ziel sind sichtbar'}${S.data.status.privacy?.places.length ? ', deine privaten Orte auch ausgeblendet' : ''}.</p></div>`;
  track.points = all.map(q => ({ q, xy: at(q) }));
}
// Kurven untereinander über derselben Zeitachse. Die Höhe kommt aus der Strecke, in privaten Bereichen fehlt sie.
const LW = 340, LH = 58;
function curvesBlock(d) {
  const c = d.curves; if (!c) return '';
  const sport = track.sport, n = Math.max(...['hr', 'v', 'w', 'c'].map(k => c[k]?.length || 0)), total = n * c.step, all = d.route.flat(), alt = Array(n).fill(null);
  for (const part of d.route) part.forEach((q, i) => { // Lücken zwischen zwei Punkten derselben Strecke füllen
    if (q.alt === null) return;
    const from = Math.floor(q.t / c.step), next = part[i + 1], to = next ? Math.floor(next.t / c.step) : from;
    for (let j = from; j <= Math.max(from, to - 1) && j < n; j++) alt[j] = q.alt;
  });
  const pace = v => (sport === 'ride' ? num(v * 3.6, 1) : v > (sport === 'swim' ? 0.2 : 0.7) ? mss(Math.round((sport === 'swim' ? 100 : 1000) / v)) : 'Pause');
  const heights = alt.filter(x => x !== null), h = heights.length ? { min: Math.min(...all.filter(q => q.alt !== null).map(q => q.alt)), avg: heights.reduce((a, b) => a + b, 0) / heights.length, max: Math.max(...all.filter(q => q.alt !== null).map(q => q.alt)) } : null;
  track.lanes = [
    { k: 'hr', name: 'Puls', unit: '', v: c.hr, s: d.stats?.hr, show: num }, { k: 'v', name: 'Tempo', unit: sport === 'ride' ? 'km/h' : sport === 'swim' ? 'min/100 m' : 'min/km', v: c.v, s: d.stats?.v, show: pace },
    { k: 'w', name: 'Watt', unit: 'W', v: c.w, s: d.stats?.w, show: num }, { k: 'c', name: sport === 'run' ? 'Schrittfrequenz' : 'Trittfrequenz', unit: sport === 'run' ? 'Schritte/min' : 'U/min', v: c.c, s: d.stats?.c, show: num },
    { k: 'alt', name: 'Höhe', unit: 'm', v: h && alt, s: h, show: num },
  ].filter(l => l.v && l.s);
  track.bins = { n, step: c.step };
  const reps = (d.intervals?.list || []).map(r => `<rect class="band" x="${(r.start / total * LW).toFixed(1)}" y="0" width="${(r.sec / total * LW).toFixed(1)}" height="${LH}"/>`).join('');
  const lane = l => {
    const sorted = l.v.filter(x => x !== null).sort((a, b) => a - b), at = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]; // einzelne Ausreißer schneiden, sonst wird die Kurve flach
    let lo = at(0.02), hi = l.k === 'v' ? at(0.99) : at(1); const least = { hr: 20, v: 0.6, w: 40, c: 16, alt: 40 }[l.k]; if (hi - lo < least) { const m = (hi + lo) / 2; lo = m - least / 2; hi = m + least / 2; }
    const x = i => i / Math.max(1, n - 1) * LW, y = v => LH - 4 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo) * (LH - 10), hill = [];
    l.v.forEach((v, i) => { if (v === null) return; if (i && l.v[i - 1] !== null) hill.at(-1).push([x(i), y(v)]); else hill.push([[x(i), y(v)]]); });
    const path = hill.map(p => 'M' + (p.length > 1 ? p : [p[0], [p[0][0] + 1, p[0][1]]]).map(q => q.map(z => z.toFixed(1)).join(' ')).join('L'));
    return `<div class="lane"><p class="row"><b>${l.name}</b><span><b data-value="${l.k}">Ø ${l.show(l.s.avg)}</b> <span class="soft small">${l.unit}</span></span></p><svg viewBox="0 0 ${LW} ${LH}" preserveAspectRatio="none" data-lane role="img" aria-label="${l.name} im Verlauf, Werte in der Tabelle darunter">${reps}<line class="grid" x1="0" x2="${LW}" y1="${LH - 1}" y2="${LH - 1}"/>${l.k === 'alt' ? hill.map((p, i) => `<path class="hill" d="${path[i]}L${p.at(-1)[0].toFixed(1)} ${LH - 1}L${p[0][0].toFixed(1)} ${LH - 1}Z"/>`).join('') : ''}<path class="line l-${l.k}" d="${path.join('')}"/><line class="now" y1="0" y2="${LH}" hidden/></svg></div>`;
  };
  if (!track.lanes.length) return '';
  return box(`<h3>Kurven</h3><p class="soft small" data-when aria-live="off">Tippe auf eine Kurve: Dann siehst du alle Werte dieses Moments${all.length ? ' und den Punkt auf der Strecke' : ''}.</p>${track.lanes.map(lane).join('')}<div class="row soft small" aria-hidden="true">${[0, 0.25, 0.5, 0.75, 1].map(p => `<span>${longTime(Math.round(total * p))}</span>`).join('')}</div>${reps ? '<p class="soft small">Orange hinterlegt sind die Intervalle.</p>' : ''}`)
    + box(`<h3>Werte</h3><table class="versus done"><tr><td></td><th>Min.</th><th>Ø</th><th>Max.</th></tr>${track.lanes.map(l => `<tr><th>${l.name}</th><td>${l.show(l.s.min)}</td><td><b>${l.show(l.s.avg)}</b></td><td>${l.show(l.s.max)}</td></tr>`).join('')}</table>`);
}
function lapsBlock(d) {
  if (!d.ready) return detailNote(d);
  const l = d.laps.list, sport = track.sport; if (!l.length) return d.current ? '<p class="soft">Für diese Einheit gibt es keine Runden.</p>' : detailNote(d);
  const even = l.length > 2 && l.slice(0, -1).every(x => Math.abs(x.m - l[0].m) <= l[0].m * 0.02) && l[0].m >= 900 && l[0].m <= 5100, speeds = l.map(x => x.v || 0), hi = Math.max(...speeds), lo = Math.min(...speeds.filter(Boolean)), low = lo - (hi - lo) * 0.25 - 0.02, watts = l.some(x => x.w), size = l[0].m / 1000;
  const v = x => (x.v ? shortSpeed(sport, x.v).replace(' km/h', '') : '–'), head = sport === 'ride' ? 'km/h' : sport === 'swim' ? 'je 100 m' : 'min/km', way = m => (m >= 1000 && sport !== 'swim' ? `${num(m / 1000, 2)} km` : `${num(m)} m`);
  if (even) {
    let sum = 0; const rows = l.map(x => { sum += x.m; return `<tr><th>${num(sum / 1000, Math.abs(sum / 1000 - Math.round(sum / 1000)) < 0.06 ? 0 : 1)}</th><td class="left"><b>${v(x)}</b></td><td class="wide"><i style="width:${x.v ? Math.max(4, (x.v - low) / (hi - low || 1) * 100).toFixed(0) : 0}%"></i></td><td>${num(x.hr)}</td>${watts ? `<td>${num(x.w)}</td>` : ''}</tr>`; }).join('');
    return box(`<h3>Runden</h3><p class="soft small">${d.laps.own ? 'Runden deiner Uhr' : `Alle ${num(size)} km. Runden deiner Uhr gibt es hier nicht`}. Längerer Balken heißt schneller.</p><table class="versus done laps"><tr><th>km</th><th class="left">${head}</th><td></td><th>Puls</th>${watts ? '<th>Watt</th>' : ''}</tr>${rows}</table>`);
  }
  return box(`<h3>Runden</h3><p class="soft small">Runden deiner Uhr.</p><table class="versus done laps"><tr><td></td><th>Zeit</th><th>Distanz</th><th>${head}</th><th>Puls</th>${watts ? '<th>Watt</th>' : ''}</tr>${l.map((x, i) => `<tr><th>${i + 1}</th><td>${longTime(x.sec)}</td><td>${x.m ? way(x.m) : '–'}</td><td><b>${v(x)}</b></td><td>${num(x.hr)}</td>${watts ? `<td>${num(x.w)}</td>` : ''}</tr>`).join('')}</table>`);
}
function zonesBlock(d) {
  const range = (z, pace) => (pace ? (z.from === null ? `über ${mss(z.to)}` : z.to === null ? `bis ${mss(z.from)}` : `${mss(z.from)} bis ${mss(z.to)}`) : z.from === null ? `bis ${num(z.to)}` : z.to === null ? `ab ${num(z.from)}` : `${num(z.from)} bis ${num(z.to)}`);
  const block = (title, note, z, pace) => { if (!z) return ''; const top = Math.max(1, ...z.rows.map(x => x.sec)); return box(`<h3>${title}</h3><p class="soft small">${note}</p>${z.rows.map((x, i) => `<div class="zone"><span class="names">${esc(x.name)}${x.from === null && x.to === null ? '' : `<small>${range(x, pace)}</small>`}</span><div><i style="width:${(x.sec / top * 100).toFixed(1)}%;background:var(--r${(x.level || i + 1) - 1})"></i></div><b>${longTime(Math.round(x.sec))}</b></div>`).join('')}`); };
  const swim = track.sport === 'swim', t = swim && d.times.v ? { v: d.times.v } : d.times, ride = track.sport === 'ride', best = d.peaks, col = [['v', ride ? 'km/h' : 'min/km', x => shortSpeed(track.sport, x).replace(' km/h', '')], ['w', 'Watt', num], ['hr', 'Puls', num]].filter(([k]) => best.some(p => p[k]));
  return [block('Puls', t.hr?.own ? 'Zeit je Zone, nach deinem Profil' : 'Zeit je Zone, nach den Pulszonen deiner Uhr', t.hr), block('Tempo', swim ? 'Zeit je Zone in min/100 m, nach deiner CSS. Pausen zählen nicht mit. Die CSS ist ein Richtwert, keine gemessene Grenze.' : 'Zeit je Zone in min/km, nach deinem Profil. Stehen zählt nicht mit.', t.v, true), swim && d.ready && !t.v ? `<p class="soft small">${d.load?.reason === 'target' ? 'Für Tempozonen fehlt deine CSS im Profil. ' : ''}Im Wasser misst die Uhr den Puls oft ungenau.</p>` : '', block('Watt', 'Zeit je Zone, nach deinem Profil', t.w),
    best.length ? box(`<h3>Bestwerte dieser Einheit</h3><table class="versus done"><tr><td></td>${col.map(([, l]) => `<th>${l}</th>`).join('')}</tr>${best.map(p => `<tr><th>${p.sec === 60 ? '1 Minute' : `${p.sec / 60} Minuten`}</th>${col.map(([k, , f]) => `<td>${p[k] ? f(p[k]) : '–'}</td>`).join('')}</tr>`).join('')}</table><p class="soft small">Höchster Schnitt am Stück.</p>`) : ''].join('') || (d.ready ? '<p class="soft">Für diese Einheit fehlen Puls und Zonen.</p>' : detailNote(d));
}
// Antippen oder Überfahren: derselbe Moment auf Strecke und allen Kurven.
function probeRoute(e) {
  const pool = e.target.closest?.('[data-lengths]'); if (pool && track?.swim) { probeLength(e, pool); return; }
  const map = e.target.closest?.('[data-route]'), lane = e.target.closest?.('[data-lane]'); if (!track?.d || !(map || lane)) return;
  const b = (lane || map.querySelector('svg')).getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height * RT.h, points = track.points || [], near = far => points.reduce((a, c) => (!a || far(c) < far(a) ? c : a), null);
  let t, p;
  if (map) { p = near(q => Math.hypot(q.xy[0] - x * RT.w, q.xy[1] - y)); if (!p) return; t = p.q.t; }
  else { t = Math.min(track.bins.n - 1, Math.max(0, Math.round(x * (track.bins.n - 1)))) * track.bins.step; p = near(q => Math.abs(q.q.t - t)); if (p && Math.abs(p.q.t - t) > Math.max(30, track.bins.step)) p = null; }
  const spot = $('#route .spot'), q = p?.q;
  if (spot) { if (p) { spot.removeAttribute('hidden'); spot.setAttribute('cx', p.xy[0]); spot.setAttribute('cy', p.xy[1]); } else spot.setAttribute('hidden', ''); }
  if (track.bins) {
    const i = Math.min(track.bins.n - 1, Math.round(t / track.bins.step)), px = i / Math.max(1, track.bins.n - 1) * LW;
    $('#sheet').querySelectorAll('.lane .now').forEach(l => { l.removeAttribute('hidden'); l.setAttribute('x1', px); l.setAttribute('x2', px); });
    for (const l of track.lanes || []) $(`#sheet [data-value=${l.k}]`).textContent = l.v[i] === null || l.v[i] === undefined ? '–' : l.show(l.v[i]);
    const when = $('#sheet [data-when]'); if (when) when.textContent = `Nach ${longTime(Math.round(t))}${q?.d != null ? `, bei ${num(q.d / 1000, 1)} km` : points.length && !p ? ', dieser Teil der Strecke fehlt oder ist privat' : ''}`;
  }
  const out = $('#route [data-readout]'); if (out && q) out.textContent = [q.d === null ? '' : `${num(q.d / 1000, 1)} km`, `nach ${longTime(q.t)}`, q.hr ? `Puls ${num(q.hr)}` : '', q.v === null ? '' : speedText(track.sport, q.v), q.w === null ? '' : `${num(q.w)} W`, q.alt === null ? '' : `Höhe ${num(q.alt)} m`].filter(Boolean).join(' · ');
}

// ---------- Strecken und private Orte ----------
const RADII = [[200, '200 m'], [400, '400 m'], [800, '800 m'], [1200, '1,2 km'], [1600, '1,6 km']];
const radiusText = r => RADII.find(([v]) => v === r)?.[1] || `${num(r)} m`;
const pick = (name, label, options, value, hint = '') => `<label class="field">${label}${hint ? `<span class="soft small">${hint}</span>` : ''}<select class="plainfield" name="${name}">${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
function privacySheet() {
  const p = S.data.status.privacy; if (!p) { toast('Bitte zuerst neu laden.'); return; }
  openSheet('Strecken und private Orte', `<form id="privat" class="stack"><p class="soft small">Was du hier ausblendest, speichert dein Server gar nicht erst.</p>
    ${pick('on', 'Strecken speichern', [['1', 'Ja'], ['0', 'Nein']], p.on ? '1' : '0', 'Bei „Nein“ werden alle Strecken gelöscht.')}
    ${pick('ends', 'Start und Ziel ausblenden', [[0, 'Nicht ausblenden'], ...RADII.map(([v, l]) => [v, `Im Umkreis von ${l}`])], p.ends, 'Gilt für jede Einheit, egal wo sie beginnt.')}
    ${ERR}<button class="btn main">Speichern</button></form>
    <div class="stack orig"><h3>Private Orte</h3>${p.places.length ? `<ul class="units">${p.places.map(x => `<li class="row"><span>${esc(x.name)}<span class="soft small"> · Umkreis ${radiusText(x.r)}</span></span><button class="btn slim" data-act="placedel" data-id="${esc(x.id)}" aria-label="${esc(x.name)} entfernen">Entfernen</button></li>`).join('')}</ul>` : '<p class="soft small">Zum Beispiel Zuhause oder die Arbeit. Dort ist die Strecke immer ausgeblendet, auch wenn du nur vorbeikommst.</p>'}<button class="btn" data-act="placenew">Ort hinzufügen</button></div>`);
}
// ---------- Räder ----------
const KINDS = { road: 'Straße', gravel: 'Gravel', mtb: 'Mountainbike', indoor: 'Rolle' };
const bikeName = id => (S.data.bikes || []).find(b => b.id === id)?.name || '';
function bikeBox(u) {
  const bikes = S.data.bikes || [], b = u.bike || { id: '', auto: '', own: false };
  if (!bikes.length) return box('<h3>Rad</h3><p class="soft small">Lege deine Räder einmal an, dann ordnet die App sie deinen Fahrten zu.</p><button type="button" class="btn" data-act="bikes">Räder anlegen</button>');
  const options = [['auto', bikeName(b.auto) ? `${bikeName(b.auto)} (automatisch)` : 'Keins (automatisch)'], ...bikes.map(x => ['b' + x.id, x.name]), ['none', 'Kein Rad']], value = !b.own ? 'auto' : b.id ? 'b' + b.id : 'none';
  return box(pick('bike', 'Rad', options.map(([v, l]) => [esc(v), esc(l)]), value).replace('<select', `<select data-unit-bike="${esc(u.id)}"`) + ERR);
}
async function saveUnitBike(sel) {
  const v = sel.value, err = sel.closest('.box').querySelector('.error'), id = sel.dataset.unitBike; sel.disabled = true; err.textContent = '';
  try { await post('/v1/unit-bike', { id, bike: v === 'auto' ? null : v === 'none' ? '' : v.slice(1) }); sel.dataset.was = v; } catch (e) { err.textContent = e.message; sel.value = sel.dataset.was || [...sel.options].find(o => o.defaultSelected)?.value || 'auto'; } finally { sel.disabled = false; }
}
function bikesSheet() {
  const bikes = S.data.bikes || [];
  openSheet('Meine Räder', `<div class="stack">${bikes.length ? `<ul class="units">${bikes.map(b => `<li class="row wheel"><span class="names">${esc(b.name)}<br><span class="soft small">${b.kinds.length ? 'Für ' + b.kinds.map(k => KINDS[k]).join(', ') : 'Nur von Hand auswählen'}</span></span><button class="btn slim" data-act="bikeedit" data-id="${esc(b.id)}" aria-label="${esc(b.name)} ändern">Ändern</button></li>`).join('')}</ul>` : ''}<p class="soft small">Die App erkennt an der Aktivitätsart von Garmin, ob du auf der Straße, im Gelände oder auf der Rolle warst. Bei jeder Fahrt kannst du ein anderes Rad wählen.</p><button class="btn main" data-act="bikenew">Rad hinzufügen</button></div>`);
}
function bikeSheet(b = { id: '', name: '', kinds: [] }) {
  openSheet(b.id ? 'Rad ändern' : 'Neues Rad', `<form id="bike" class="stack" data-id="${esc(b.id)}">${field('name', 'Name', b.name, { hint: 'Zum Beispiel Rennrad' })}
    <fieldset><legend>Automatisch zuordnen bei</legend><div class="chips">${Object.entries(KINDS).map(([k, l]) => `<label class="chip"><input type="checkbox" name="kind" value="${k}" ${b.kinds.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    <p class="soft small">Jede Art gehört nur zu einem Rad. Ein Zeitfahrrad erkennt Garmin nicht, das wählst du bei der Fahrt selbst aus.</p>
    ${ERR}<button class="btn main">Speichern</button>${b.id ? '<button type="button" class="btn" data-act="bikedel">Rad löschen</button>' : ''}</form>`);
}

const savePrivacy = body => post('/v1/privacy', body, 'Gespeichert. Strecken werden neu gelesen.');

function weekCard() {
  const a = S.data.analysis; if (!a?.weeks.length) return '';
  const w = a.weeks.at(-1), style = S.data.goal?.style;
  const share = w.easy === null ? '<p class="soft small">Locker und intensiv siehst du hier nach der ersten Ausdauereinheit mit Puls.</p>'
    : `<div class="share"><p><b>${w.easy} % locker, ${100 - w.easy} % intensiv</b></p>${bar(w.easy)}<p class="soft small">${[w.plan === null ? '' : `Geplant für die ganze Woche: ${w.plan} % locker.`, AIM_TEXT[style] ? `Dein Konzept: ${AIM_TEXT[style]}.` : '', w.noPulse >= 60 ? `Ohne Puls und nicht mitgezählt: ${dur(w.noPulse)} h.` : ''].filter(Boolean).join(' ')}</p></div>`;
  const watch = a.weeks.reduce((n, x) => n + x.watch, 0), g = a.zoneGap[0], files = S.data.status.files;
  const gap = g && watch ? `<p class="soft small">${watch === 1 ? 'Eine Einheit zählt' : `${num(watch)} Einheiten zählen`} hier noch nach den Pulszonen deiner Uhr: Zone 3 beginnt dort bei Puls ${num(g.watch)}, in deinem Profil bei ${num(g.own)}. Hinweise gibt es dazu nicht. ${files?.error ? fileError(files.error) : files?.open ? 'Dein Server wertet sie nach und nach neu aus.' : 'Für sie gibt es keine lesbare Datei mit Puls.'}</p>` : '';
  const past = a.weeks.slice(0, -1).filter(x => x.easy !== null).reverse();
  const table = past.length ? `<details><summary class="small">Die Wochen davor</summary><ul class="units">${past.map(x => `<li><div class="row"><span class="small">Ab ${dayText(x.monday)}</span><span class="soft small">${x.easy} % locker${g && x.watch ? ' (Uhr)' : ''} · ${dur(x.sec)} h</span></div>${bar(x.easy)}</li>`).join('')}</ul></details>` : '';
  return card(`<div class="stack"><div><h2>Locker und intensiv</h2><p class="soft small">Diese Woche</p></div>${share}${a.hints.map(h => `<p class="banner info">${esc(h)}</p>`).join('')}${table}${gap}</div>`);
}
// Formverlauf (vom Nutzer so gewünscht): alle Einheiten, ein Mittelwert je Zeitraum. Gezeigt wird der Puls bei gleicher Leistung oder Pace.
// Monate stehen in der Zusammenfassung, Quartale und Jahre lädt die App erst beim Antippen (GET /v1/form). Sie bleiben nur im Arbeitsspeicher.
const formOut = (p, v) => (p.sport === 'run' ? `${mss(v)} min/km` : `${num(v)} W`);
const formMonth = (m, month = 'short') => dayText(`${m}-01`, { month });
const QUARTERS = ['Jan–Mär', 'Apr–Jun', 'Jul–Sep', 'Okt–Dez'], quarter = d => (d.slice(5, 7) - 1) / 3;
const formSpan = (d, by) => (by === 'y' ? d.slice(0, 4) : `${QUARTERS[quarter(d)]} ${d.slice(0, 4)}`);
const formHead = (diff, trend) => { const n = trend === 'same' ? 0 : Math.abs(diff); return n ? `${diff < 0 ? '↓' : '↑'} ${num(n)} ${n === 1 ? 'Schlag' : 'Schläge'}` : 'Etwa gleich'; };
function formText(p, diff, trend, when) {
  const same = p.sport === 'run' ? 'gleicher Pace' : 'gleicher Leistung';
  return trend === 'same' || !diff ? `Dein Puls ist${when} bei ${same} fast unverändert.` : diff < 0 ? `Dein Puls ist${when} bei ${same} <b>gesunken</b>. Das spricht für eine bessere Form.` : `Dein Puls ist${when} bei ${same} <b>gestiegen</b>. Hitze, Müdigkeit oder viel Training können dahinterstecken.`;
}
// points: { label, sub, long, n, pulse, weak }. weak = unvollständiger Zeitraum, hohler Punkt.
function formCurve(p, points) {
  const at = points.map((m, i) => ({ ...m, i })).filter(m => m.n), v = [p.ref, ...at.map(m => m.pulse)], lo = Math.min(...v, p.ref - 4) - 3, hi = Math.max(...v, p.ref + 4) + 3, w = CH.w - CH.l - CH.r, x = i => (CH.l + w * (i + 0.5) / points.length).toFixed(1), y = n => CH.b - (n - lo) / (hi - lo) * (CH.b - CH.t), deep = points.some(m => m.sub) ? 15 : 0;
  return `<svg class="longs s-${p.sport}" viewBox="0 0 ${CH.w} ${CH.h + deep}" data-formline="${p.sport}" role="img" aria-label="${p.sport === 'run' ? 'Laufen' : 'Rad'}: Puls bei ${formOut(p, p.same)}: ${at.map(m => `${m.long} ${num(m.pulse)}`).join(', ')}">
    <rect class="warm" x="${CH.l}" width="${w}" y="${CH.t}" height="${y(p.ref) - CH.t}"/><rect class="calm" x="${CH.l}" width="${w}" y="${y(p.ref)}" height="${CH.b - y(p.ref)}"/><path class="ref" d="M${CH.l} ${y(p.ref)}H${CH.w - CH.r}"/><text x="${CH.l - 6}" y="${y(p.ref) + 4}" text-anchor="end">${num(p.ref)}</text>
    ${at.length > 1 ? `<path class="line" d="${at.map((m, i) => `${i ? 'L' : 'M'}${x(m.i)} ${y(m.pulse).toFixed(1)}`).join('')}"/>` : ''}${at.map(m => `<circle class="pt${m.weak ? ' weak' : ''}" cx="${x(m.i)}" cy="${y(m.pulse).toFixed(1)}" r="5"/><text class="on" x="${x(m.i)}" y="${(y(m.pulse) - 11).toFixed(1)}" text-anchor="middle">${num(m.pulse)}</text>`).join('')}
    ${points.map((m, i) => `<text x="${x(i)}" y="${CH.h - 4}" text-anchor="middle">${m.label}</text>${m.sub ? `<text x="${x(i)}" y="${CH.h + 11}" text-anchor="middle">${m.sub}</text>` : ''}`).join('')}</svg>
    <p class="soft small"><b class="down">Grün:</b> Puls tiefer als im Schnitt, das ist gut. <b class="up">Gelb:</b> höher als im Schnitt.${at.some(m => m.weak) ? ' <b>Hohler Punkt:</b> Der Zeitraum ist noch nicht vollständig.' : ''}</p>`;
}
function formOne(p) {
  const run = p.sport === 'run', row = (title, f) => `<tr><th>${title}</th>${p.months.map(m => `<td>${m.n ? f(m) : '–'}</td>`).join('')}</tr>`;
  const diff = p.trend === null ? null : p.months.filter(m => m.n).at(-1).pulse - p.months.find(m => m.month === p.since).pulse;
  return `<div class="stack"><p class="soft">Dein Puls bei ${formOut(p, p.same)}</p>${diff === null ? '<p>Für einen Vergleich braucht es mindestens zwei Monate mit je drei Einheiten.</p>' : `<p class="big">${formHead(diff, p.trend)}</p><p>${formText(p, diff, p.trend, ` seit ${formMonth(p.since, 'long')}`)}</p>`}
    ${formCurve(p, p.months.map(m => ({ ...m, label: formMonth(m.month), long: formMonth(m.month, 'long') })))}
    <table class="versus months"><tr><td class="soft small">Mittelwert</td>${p.months.map(m => `<th>${formMonth(m.month)}</th>`).join('')}</tr>${row(run ? 'Pace' : 'Watt', m => (run ? mss(m.out) : num(m.out)))}${row('Puls', m => num(m.hr))}${row(run ? 'Läufe' : 'Fahrten', m => num(m.n))}</table></div>`;
}
function formMany(p, by) {
  const run = p.sport === 'run', c = p.compare, years = by === 'y', name = d => formSpan(d, by);
  return `<div class="stack"><p class="soft">Dein Puls bei ${formOut(p, p.same)}</p>${c ? `<p class="big">${formHead(c.diff, c.trend)}</p><p class="soft small">${name(c.to)} gegenüber ${name(c.from)}</p><p>${formText(p, c.diff, c.trend, '')}</p>` : `<p>Für einen Vergleich braucht es zwei volle ${years ? 'Jahre' : 'Quartale'} mit je drei Einheiten.</p>`}
    ${formCurve(p, p.parts.map((m, i) => ({ ...m, weak: m.open || m.part, long: name(m.from), label: years ? m.from.slice(0, 4) : `Q${quarter(m.from) + 1}`, sub: !years && (!i || !quarter(m.from)) ? m.from.slice(0, 4) : '' })))}
    <table class="versus spans"><tr><td class="soft small">Mittelwert</td><th>${run ? 'Pace' : 'Watt'}</th><th>Puls</th><th>${run ? 'Läufe' : 'Fahrten'}</th></tr>${[...p.parts].reverse().map(m => `<tr><th>${name(m.from)}${m.open ? '<span>läuft noch</span>' : m.part ? '<span>nicht alles geladen</span>' : ''}</th>${m.n ? `<td>${run ? mss(m.out) : num(m.out)}</td><td>${num(m.hr)}</td><td>${num(m.n)}</td>` : '<td>–</td><td>–</td><td>0</td>'}</tr>`).join('')}</table></div>`;
}
let formLoaded = {}, formTurn = 0; // geladene Quartale und Jahre: { q: { stamp, data, error }, y: … }
async function mountForm() {
  const by = $('#formlong')?.dataset.by, stamp = S.data?.status.now; if (!by || formLoaded[by]?.stamp === stamp) return;
  const my = formTurn, old = formLoaded[by]?.data; formLoaded[by] = { stamp, data: old };
  let next; try { next = { stamp, data: await api('GET', '/v1/form?by=' + by) }; } catch (e) { next = { stamp, data: old, error: e.message }; }
  if (my !== formTurn) return; // inzwischen abgemeldet oder Daten geändert
  formLoaded[by] = next; if ($('#formlong')) render();
}
const formReset = () => { formLoaded = {}; formTurn++; };
function progressCard() {
  const all = S.data.analysis?.progress; if (!all) return '';
  const list = all.filter(p => p.months), old = all.length && !list.length; // ältere Daten auf dem Gerät kennen die Monate noch nicht
  const by = S.formBy || 'm', long = by === 'm' ? null : formLoaded[by] || {}, from = long?.data?.sports || (long ? [] : list);
  // Ein Schalter statt zwei Kurven (Wunsch des Nutzers). Ohne Auswahl zuerst Rad, außer es gibt nur Läufe.
  const has = k => list.some(p => p.sport === k), sport = S.form || (!has('ride') && has('run') ? 'run' : 'ride'), one = from.find(p => p.sport === sport);
  const none = sport === 'run' ? 'Hier fehlen noch Werte. Es braucht mindestens drei Läufe mit Puls.' : 'Hier fehlen noch Werte. Es braucht mindestens drei Fahrten mit Puls und Wattmessung.';
  const pick = (key, label, options, now) => `<div class="seg" role="group" aria-label="${label}">${options.map(([k, l]) => `<button data-${key}="${k}" aria-pressed="${k === now}">${l}</button>`).join('')}</div>`, o = long?.data?.older;
  const more = o?.state === 'run' ? 'Dein Server lädt gerade ältere Daten von Garmin. Schau später noch einmal nach.' : o?.options.length ? 'Weiter zurück vergleichen: Lade unter „Fortschritt“ ganz unten ältere Daten von Garmin.' : '', gone = sport === 'ride' ? long?.data?.noWatts : null;
  const lost = gone?.n ? `<div class="stack"><p class="banner info">${gone.n === 1 ? 'Eine Radfahrt fehlt hier, weil zu ihr' : `${num(gone.n)} Radfahrten fehlen hier, weil zu ihnen`} keine Wattwerte gespeichert sind.${gone.imported ? ` ${gone.n === 1 ? 'Sie kommt' : gone.imported === gone.n ? 'Sie kommen' : `${num(gone.imported)} davon kommen`} aus TrainingPeaks. Übernimm deine TrainingPeaks-Dateien noch einmal, dann kommen die Wattwerte dazu. Doppelt wird nichts.` : ''}</p>${gone.imported ? '<button class="btn" data-act="tpimport">TrainingPeaks-Dateien übernehmen</button>' : ''}</div>` : '';
  const body = long ? (one ? `<div class="twin">${formMany(one, by)}</div>` : long.data ? `<p class="soft">${none}</p>` : long.error ? '' : '<p class="soft">Wird geladen …</p>') + (long.error ? `<p class="soft">Das lässt sich gerade nicht laden. ${esc(long.error)}</p><button class="btn" data-act="formagain">Noch einmal versuchen</button>` : '') + lost + (more ? `<div class="stack"><p class="soft small">${more}</p><button class="btn" data-stats="week">Zu „Fortschritt“</button></div>` : '')
    : old ? '<p class="soft">Die neuen Werte kommen, sobald die App wieder Verbindung zu deinem Server hat.</p>' : one ? `<div class="twin">${formOne(one)}</div>` : `<p class="soft">${none}</p>`;
  return card(`<div class="stack"${long ? ` id="formlong" data-by="${by}"` : ''}><div><h2>Formverlauf</h2><p class="small">Wie viel Puls brauchst du für dieselbe Leistung oder Pace? Geht die Linie nach unten, schlägt dein Herz dafür langsamer.</p></div>${pick('form', 'Sportart', [['ride', 'Rad'], ['run', 'Laufen']], sport)}${pick('formby', 'Zeitraum', [['m', 'Monate'], ['q', 'Quartale'], ['y', 'Jahre']], by)}${body}${one ? `
    <details><summary class="small">So liest du die Grafik</summary><div class="stack small"><p>Die App nimmt alle deine Läufe und alle Radfahrten mit Wattmessung und bildet für jeden Monat, jedes Quartal oder jedes Jahr einen Mittelwert. Das siehst du in der Tabelle.</p><p>Mal bist du schneller unterwegs, mal langsamer. Damit sich die Zeiträume vergleichen lassen, rechnet die App sie auf dieselbe Pace oder Leistung um. Übrig bleibt nur dein Puls, das ist die Linie.</p><ul class="plain"><li><b>Gestrichelt</b> ist dein mittlerer Puls aus allen gezeigten Zeiträumen.</li><li><b>Punkt darunter:</b> weniger Puls für dieselbe Leistung oder Pace.</li><li><b>Punkt darüber:</b> mehr Puls dafür, zum Beispiel durch Hitze oder Müdigkeit.</li></ul><p><b>Zielbild:</b> Die Linie sinkt mit der Zeit.</p><p><b>Quartale</b> sind drei Monate: Q1 ist Januar bis März. Verglichen wird mit demselben Quartal im Vorjahr, weil das Wetter dann ähnlich ist. Fehlt es, nimmt die App das volle Quartal davor. <b>Jahre</b> vergleicht sie mit dem vollen Jahr davor.</p><p>Weil alle Einheiten zählen, können auch viele Intervalle, Berge oder Wettkämpfe den Wert verschieben. Der laufende Zeitraum kommt dazu, sobald er drei Einheiten hat.</p></div></details>` : ''}<p class="soft small">Das ist ein Trend, kein Leistungstest.</p></div>`, 'wide chart');
}
function habitCard() {
  const names = { ...PASTS, lateHard: ['Spät hart trainiert', 'spät hart trainiert'] }, all = S.data.analysis?.habits; if (!all) return '';
  const list = [...all, S.data.analysis.lateHard].filter(h => names[h?.key]), ready = list.filter(h => h.sleep !== null || h.hrv !== null), wait = list.filter(h => !ready.includes(h));
  const row = h => {
    const parts = [h.sleep === null ? '' : Math.abs(h.sleep) < 15 ? 'Schlaf etwa gleich' : `${num(Math.abs(h.sleep))} Minuten ${h.sleep < 0 ? 'kürzer' : 'länger'} geschlafen`, h.hrv === null ? '' : Math.abs(h.hrv) < 5 ? 'HRV etwa gleich' : `HRV ${num(Math.abs(h.hrv))} % ${h.hrv < 0 ? 'niedriger' : 'höher'}`].filter(Boolean);
    return `<li><b>${names[h.key][0]}</b><p class="small">${parts.join(', ')}</p><p class="soft small">${num(h.n)} Nächte mit, ${num(h.without)} ohne${h.key === 'lateHard' ? ', aus deinen Garmin-Daten' : ''}</p></li>`;
  };
  return card(`<div class="stack"><h2>Gewohnheiten</h2>${ready.length ? `<p class="soft small">So waren die Nächte danach, im Schnitt:</p><ul class="habits">${ready.map(row).join('')}</ul>` : '<p class="soft">Sobald du etwas an mindestens zehn Tagen angekreuzt hast und an zehn nicht, siehst du hier, wie du danach geschlafen hast.</p>'}
    ${wait.length ? `<p class="soft small">Noch zu wenige Nächte zum Vergleichen: ${wait.map(h => `${names[h.key][1]} (${num(h.n)})`).join(', ')}.</p>` : ''}${ready.length ? '<p class="soft small">Das ist ein Zusammenhang, kein Beweis. Bei wenigen Nächten kann es auch Zufall sein.</p>' : ''}</div>`, 'wide');
}

// ---------- KI-Trainingsplan ----------
const STYLES = { '': 'Keine Vorgabe', 8020: 'Polarisiert (80:20)', pyr: 'Pyramidal', mix: 'Pyramidal, dann polarisiert', thr: 'Schwelle' };
const STYLE_ORDER = ['8020', 'pyr', 'mix', 'thr', ''], AIM_TEXT = { 8020: 'rund 80 % locker', pyr: 'rund 75 bis 80 % locker', mix: 'rund 75 bis 80 % locker', thr: 'rund 60 bis 70 % locker' };
// Kurz erklärt. Balken: Anteil locker, mittel (Zone 3 und 4) und sehr hart (Zone 5), nur zur Veranschaulichung.
const POL = [80, 5, 15], PYR = [78, 17, 5];
const STYLE_INFO = {
  8020: ['Viel locker, dazu kurze, harte Intervalle, kaum mittleres Tempo. Gut mit Trainingserfahrung.', POL],
  pyr: ['Viel locker, etwas mittleres Tempo, wenig Hartes. Gut für viele Freizeitsportler und lange Strecken.', PYR],
  mix: ['Erst pyramidal, ab der Aufbauphase polarisiert. Gut ab etwa 16 Wochen bis zum Rennen.', PYR, POL],
  thr: ['Weniger locker, viel mittleres Tempo rund um die Schwelle. Gut bei wenig Zeit, aber anstrengender.', [65, 32, 3]],
  '': ['Die KI verteilt locker und hart selbst.'],
};
const mixBar = v => `<span class="mixbar" aria-hidden="true">${v.map((n, i) => `<i class="m${i}" style="width:${n}%"></i>`).join('')}</span>`;
const stylePick = cur => `<fieldset><legend>Trainingskonzept</legend><p class="soft small">Sie unterscheiden sich darin, wie viel du locker, mittel und hart trainierst. Das eine beste für alle gibt es nicht.</p>
  <p class="soft small mixkey"><span><i class="m0"></i>locker</span><span><i class="m1"></i>mittel</span><span><i class="m2"></i>sehr hart</span></p>
  <div class="racepick">${STYLE_ORDER.map(k => { const [what, ...bars] = STYLE_INFO[k]; return `<label class="chip"><input type="radio" name="style" value="${k}" ${k === (cur || '') ? 'checked' : ''}><b>${STYLES[k]}</b><span class="small">${what}</span>${bars.map(mixBar).join('')}</label>`; }).join('')}</div></fieldset>`;
const AIMS = { finish: 'Gut ankommen', time: 'Zielzeit erreichen', improve: 'In einer Disziplin besser werden' };
const TRI = ['swim', 'ride', 'run', 'strength'];
// Vorschlag für die Schwerpunkte: die schwächste Sportart bekommt mehr, die stärkste weniger.
function suggestFocus(weak, strong) {
  const f = { swim: 20, ride: 40, run: 30, strength: 10 };
  if (weak && weak !== strong) { const give = strong || TRI.filter(s => s !== weak).sort((a, b) => f[b] - f[a])[0]; f[weak] += 10; f[give] -= 10; }
  return f;
}
const focusText = f => TRI.map(s => `${SPORTS[s]} ${f[s]} %`).join(' · ');
let aiWeek = null, aiDraft = null, watching = false;
function goalCard() {
  const g = S.data.goal;
  return card(`<div class="stack"><h2>Ziel und Schwerpunkte</h2>${g ? `<p>${AIMS[g.aim] || ''}${g.time ? `: ${esc(g.time)}` : ''}</p><p class="soft small">${focusText(g.focus)}</p>${g.style ? `<p class="soft small">Trainingskonzept: ${STYLES[g.style]}</p>` : ''}` : '<p class="soft">Sag der KI, worauf du hinarbeitest.</p>'}<button class="btn" data-act="goal">${g ? 'Ändern' : 'Ziel eintragen'}</button></div>`, 'wide');
}
function goalSheet() {
  const g = S.data.goal || { aim: 'finish', focus: suggestFocus('', '') };
  const chips = (name, opts, cur) => `<div class="chips">${opts.map(([v, l]) => `<label class="chip"><input type="radio" name="${name}" value="${v}" ${v === cur ? 'checked' : ''}>${l}</label>`).join('')}</div>`;
  const sports = [['', 'Keine'], ...TRI.slice(0, 3).map(s => [s, SPORTS[s]])];
  openSheet('Dein Ziel', `<form id="goal" class="stack" style="gap:20px">
    <fieldset><legend>Was willst du erreichen?</legend>${chips('aim', Object.entries(AIMS), g.aim)}</fieldset>
    <label class="field">Zielzeit oder Zusatz (freiwillig)<input name="time" type="text" maxlength="40" autocomplete="off" placeholder="z. B. unter 3 Stunden" value="${esc(g.time || '')}"></label>
    <fieldset><legend>Wo bist du am schwächsten?</legend>${chips('weak', sports, g.weak || '')}</fieldset>
    <fieldset><legend>Wo bist du am stärksten?</legend>${chips('strong', sports, g.strong || '')}</fieldset>
    ${stylePick(g.style)}
    <fieldset><legend>Schwerpunkte in Prozent (zusammen 100)</legend><div class="pair">${TRI.map(s => `<label class="field">${SPORTS[s]}<input name="f_${s}" type="text" inputmode="numeric" autocomplete="off" value="${g.focus[s]}"></label>`).join('')}</div></fieldset>
    <label class="field">Wünsche (freiwillig)<textarea name="wishes" rows="3" maxlength="500" placeholder="z. B. dienstags nur 45 Minuten, kein Schwimmen am Montag">${esc(g.wishes || '')}</textarea></label>
    <p class="soft small">Die Wünsche gehen an die KI. Schreib dort nichts über deine Gesundheit hinein.</p>
    <div class="foot">${ERR}<button class="btn main">Speichern</button></div></form>`);
}
// Schwerpunkte im Krafttraining, Kennungen wie in worker/src/coach.js. Oben Trainingsziele, darunter Körperstellen.
const STRENGTH_AIMS = {
  maxkraft: ['Maximalkraft', 'Schwere Übungen für die Beine, wenige Wiederholungen. Am besten belegt, fürs Laufen und fürs Rad.'],
  sprung: ['Sprungkraft', 'Kurze, schnelle Sprünge. Können das Laufen sparsamer machen, am besten zusammen mit schwerem Krafttraining.'],
  zug: ['Zugkraft', 'Rücken, Arme und Schultern für den Armzug. Kann zusammen mit Schwimmtraining schneller machen.'],
  huefte: ['Hüfte und Gesäß', 'Für ein stabiles Becken beim Laufen und auf dem Rad.'],
  rumpf: ['Rumpf', 'Für eine ruhige, stabile Haltung. Ob es schneller macht, ist weniger gut belegt.'],
  beweglich: ['Beweglichkeit', 'Mehr Mobilisieren und Dehnen. Macht dich beweglicher, aber nicht nachweislich schneller.'],
};
const FOCUS = { nacken: 'Nacken', schulter: 'Schulter', ruecken: 'Rücken', leiste: 'Leiste', oberschenkel: 'Oberschenkel', knie: 'Knie', wade: 'Wade/Achillessehne', fuss: 'Fuß/Sprunggelenk' };
const focusPick = () => `<fieldset><legend>Schwerpunkte im Krafttraining (freiwillig)</legend><p class="soft small">Am besten höchstens drei. Ohne Auswahl plant die KI ausgewogen. Wie schwer es wird, richtet sich nach deiner Trainingsphase und Erfahrung.</p>
  <div class="racepick">${Object.entries(STRENGTH_AIMS).map(([k, [name, what]]) => `<label class="chip"><input type="checkbox" name="focus" value="${k}"><b>${name}</b><span class="small">${what}</span></label>`).join('')}</div>
  <details><summary>Einzelne Körperstellen stärken</summary><div class="chips">${Object.entries(FOCUS).map(([k, l]) => `<label class="chip"><input type="checkbox" name="focus" value="${k}">${l}</label>`).join('')}</div></details></fieldset>`;
// Angaben unter „Krafttraining“ für die KI: eine Zustimmung, die gilt, bis sie ausgeschaltet wird. Ohne Angaben fehlt das Häkchen.
const SHARE = 'Mein Server darf meine Schwachstellen (auch aus den Athletik-Tests), meine schwächste Disziplin und meine Ergänzungen bei jedem KI-Plan an Anthropic (USA) schicken, damit die KI mein Krafttraining danach plant. Darin können Gesundheitsangaben stehen. Das gilt, bis ich es ausschalte.';
const hasOwn = () => { const k = S.data.strength?.setup; return !!(S.data.profile?.body?.gear || k?.weak?.length || k?.weakness || Object.keys(k?.tests || {}).length); };
const shareBox = () => (S.data.profile !== undefined && hasOwn() ? `<fieldset><legend>Meine Angaben aus „Krafttraining“ nutzen</legend><label class="check"><input type="checkbox" name="share" ${S.data.profile?.body?.ai ? 'checked' : ''}><span>${SHARE}</span></label></fieldset>` : '');
async function saveShare(f) { const c = f.elements.share; if (c && c.checked !== !!S.data.profile?.body?.ai) take((await api('PUT', '/v1/profile', { body: { ai: c.checked } })).summary); }
// Freitext zum Krafttraining. Geht nur mit Häkchen und nur in die Prüfung der Krafteinheiten. race: Plan bis zum Rennen.
const noteField = race => `${shareBox()}<label class="field">Weitere Infos zum Krafttraining (freiwillig)<textarea name="note" rows="4" maxlength="500" placeholder="z. B. lieber freie Gewichte, keine Klimmzüge. Oder Beschwerden: Knie zieht beim Treppensteigen."></textarea></label>
    <div id="hurts" class="banner" hidden><div class="stack"><p class="small">Eine zweite KI-Anfrage${race ? ' je Woche' : ''} passt damit die Krafteinheiten an, bei Beschwerden aus Sicht der Physiotherapie. Dein Text gilt nur fürs Krafttraining${race ? ' und für alle Wochen des Plans. Bei frischen Beschwerden planst du besser oben „Eine Woche“' : ''}. Das ist eine KI, keine echte Physiotherapie und keine Behandlung. Lass starke oder anhaltende Schmerzen untersuchen.</p>
      <label class="check"><input type="checkbox" name="noteok"><span>Ich stimme zu: Mein Text geht für ${race ? 'jede der nächsten Wochen' : 'diesen Entwurf'} an Anthropic (USA), auch Angaben zu Beschwerden. Ich schreibe keine Namen hinein.</span></label></div></div>`;
// Alles zum KI-Plan steht unter einem Knopf: oben die Wahl, unten das Entfernen.
const aiHead = race => (R?.ready() ? `<div class="seg" role="group" aria-label="Was soll die KI planen?"><button type="button" data-ai="${aiWeek || S.data.calendar.find(w => w.days[6].date >= S.data.today).monday}" aria-pressed="${!race}">Eine Woche</button><button type="button" data-rp="start" aria-pressed="${race}">Bis zum Rennen</button></div>` : '');
const aiRemove = () => (S.data.status.aiPlan?.n ? '<button type="button" class="btn" data-act="aiclearask">KI-Plan entfernen</button>' : '');
// Wechselt den Inhalt, ohne das Fenster neu einzublenden.
function planSwap(html) {
  const b = $('#sheet .body');
  if (b?.querySelector('#ai, #rpstart, [data-aiplan]')) { b.innerHTML = html; b.scrollTop = 0; } else openSheet('KI-Coach', html);
}
function aiSheet(monday) {
  aiWeek = monday;
  if (!S.data.status.aiKey && member()) return loadJoin().then(m => m.aiSheet(monday, aiRemove()), e => toast(e.message));
  if (!S.data.status.aiKey) return openSheet('KI-Schlüssel fehlt', `<div class="text"><p>Für den KI-Plan braucht dein Server einen Schlüssel von Anthropic. Die Nutzung kostet Geld.</p><ol style="margin:0;padding-left:20px" class="stack"><li>Öffne <b>platform.claude.com</b> und lege ein Konto an.</li><li>Lade unter „Billing“ ein kleines Guthaben auf.</li><li>Erstelle unter „API keys“ einen Schlüssel und kopiere ihn.</li><li>Öffne <b>dash.cloudflare.com</b>, deinen Worker „formwerk“, Einstellungen, Variablen und Geheimnisse.</li><li>Lege <b>ANTHROPIC_API_KEY</b> als Secret an und speichere.</li></ol><p>Gib den Schlüssel nie weiter und schreib ihn in keinen Chat.</p></div>${aiRemove()}`);
  if (!S.data.goal) return goalSheet();
  const goal = S.data.season?.weeks.find(x => x.monday === monday)?.target;
  planSwap(`<form id="ai" class="stack" style="gap:20px">${aiHead(false)}<div><p>Woche ab ${dayText(monday)}</p><p class="soft small">${focusText((R && R.mixOf(S.data.season?.races.find(r => r.id === (S.data.season.weeks.find(x => x.monday === monday)?.race ?? S.data.season.main)))) || S.data.goal.focus)}</p></div>
    <label class="field">Stunden in dieser Woche<input name="hours" type="text" inputmode="decimal" autocomplete="off" value="${goal ? num(goal / 3600, goal % 3600 ? 1 : 0) : '6'}"></label>
    ${stylePick(S.data.goal.style)}
    ${focusPick()}
    ${noteField(false)}
    <p class="soft small">An Anthropic (USA) gehen: Ziel, Trainingskonzept, Schwerpunkte, Wünsche, Sportart, Distanz und Datum des Wettkampfs, Phase, deine Trainingszeiten der letzten Wochen und selbst geplante Einheiten dieser Woche (Tag, Sportart, Dauer, Distanz). Aus dem Profil: Zeiten je Wochentag, Ruhe- und Schwimmtage, Obergrenze. Fürs Krafttraining: Schwerpunkte, Krafterfahrung, Anzahl pro Woche, Studio- und Zuhause-Tage, Geräte und die Liste der Übungen. Keine Messwerte wie HRV, Puls oder Schlaf und keine Leistungswerte wie FTP.</p>${costLine()}<button type="button" class="btn" data-act="goal">Ziel ändern</button>${aiRemove()}<div class="foot">${ERR}<button class="btn main">Entwurf erstellen</button></div></form>`);
}
const usd = v => `${num(v, 2)} US-Dollar`;
function costLine() {
  const c = S.data.status.ai, limit = S.data.settings.aiBudget;
  if (!c) return '';
  if (member()) return `<p class="soft small">Diesen Monat hast du noch ${member().weeks} von ${member().of} einzelnen Wochen.</p>`;
  return `<p class="soft small">KI-Kosten in diesem Monat: etwa ${usd(c.usd)}${limit === null || limit === undefined ? '' : ` von höchstens ${usd(limit)}`}.</p>`;
}
function costCard() {
  const c = S.data.status.ai;
  if (!c || member() || (!S.data.status.aiKey && !c.n)) return '';
  const limit = S.data.settings.aiBudget, has = limit !== null && limit !== undefined;
  return card(`<div class="stack"><div><h2>KI-Kosten</h2><p class="soft small">Dieser Monat, geschätzt</p></div><p class="big">${usd(c.usd)}</p>${has ? bar(limit ? c.usd / limit * 100 : 100) : ''}<p class="soft small">${c.n === 1 ? '1 Anfrage' : `${c.n} Anfragen`} · ${has ? `Grenze ${usd(limit)}` : 'keine Grenze'}</p><button class="btn" data-act="budget">Grenze ${has ? 'ändern' : 'setzen'}</button></div>`);
}
// Der Entwurf entsteht auf dem Server. Die App fragt nach, bis er fertig ist, auch nach dem Entsperren des Handys.
const waitSheet = () => openSheet('Die KI plant', '<div id="aiwait" class="stack"><p>Das dauert meist ein bis fünf Minuten.</p><p class="soft">Du kannst das Fenster schließen oder das Handy sperren. Der Entwurf wartet danach im Kalender auf dich.</p><div class="bar"><i class="flowing"></i></div></div>');
async function watchDraft() {
  if (watching) return;
  watching = true;
  const run = S.run;
  try {
    for (let i = 0; i < 200 && run === S.run; i++) {
      let r = null;
      try { r = await api('GET', '/v1/ai-draft', null, { wait: 20000 }); } catch (e) { if (!e.offline) throw e; }
      if (run !== S.run) return;
      if (r && r.draft?.state !== 'running') {
        const d = r.draft, open = !!$('#aiwait');
        S.data.status.draft = d && { state: d.state, monday: d.monday };
        load();
        if (!d) { if (open) closeSheet(); } else if (open) showDraft(d); else toast(d.state === 'ready' ? 'Dein KI-Entwurf ist fertig' : 'Der KI-Entwurf hat nicht geklappt');
        render(); return;
      }
      await new Promise(ok => setTimeout(ok, i < 3 ? 1000 : 3000));
    }
  } catch (e) { if ($('#aiwait')) openSheet('Entwurf nicht fertig', `<p>${esc(e.message)}</p><button class="btn" data-act="close">Schließen</button>`); } finally { watching = false; }
}
function showDraft(d) {
  aiWeek = d.monday;
  if (d.state === 'running') { waitSheet(); watchDraft(); return; }
  if (d.state === 'error') return openSheet('Das hat nicht geklappt', `<p>${esc(d.message)}</p><button class="btn main" data-ai="${esc(d.monday)}">Noch einmal versuchen</button><button class="btn" data-act="aidiscard">Schließen</button>`);
  aiDraft = d; draftSheet();
}
// Hinweis im Kalender und in der Übersicht, solange ein Entwurf wartet.
function draftCard() {
  const d = S.data.status.draft;
  if (!d) return '';
  const text = { running: ['Die KI plant gerade', 'Ansehen'], ready: ['Dein KI-Entwurf ist fertig', 'Entwurf ansehen'], error: ['Der KI-Entwurf hat nicht geklappt', 'Ansehen'] }[d.state];
  return text ? card(`<div class="stack"><div><h2>${text[0]}</h2><p class="soft small">Woche ab ${dayText(d.monday)}</p></div><button class="btn main" data-act="aishow">${text[1]}</button></div>`, 'wide') : '';
}
// Wie viel vom Entwurf locker ist. Gerechnet hat der Server.
function shareBlock({ intensity: i, style }) {
  if (!i) return '';
  const sports = Object.entries(i.sports);
  return `<div class="share"><p><b>${i.easy} % locker, ${100 - i.easy} % intensiv</b></p>${bar(i.easy)}<p class="soft small">Nach Ausdauerzeit in diesem Entwurf${AIM_TEXT[style] ? `, dein Konzept: ${AIM_TEXT[style]}` : ''}.${sports.length > 1 ? ` Locker je Sportart: ${sports.map(([s, v]) => `${SPORTS[s]} ${v} %`).join(', ')}.` : ''}</p></div>`;
}
function draftSheet() {
  const rows = aiDraft.units.map(u => `<li class="unit s-${sportKey(u.sport)}">${lines(sportKey(u.sport), u.name, `${dayText(u.date, { weekday: 'long', day: 'numeric', month: 'short' })} · ${info(u.sport, u)}`, esc(u.note))}${u.gone?.length ? `<p class="small">Nicht mehr dabei: ${u.gone.map(esc).join(', ')}</p>` : ''}${hasDetail(u) ? `<details><summary class="small">${u.exercises?.length ? 'Übungen' : 'Ablauf'}</summary>${detail(u)}</details>` : ''}</li>`).join('');
  const total = aiDraft.units.reduce((n, u) => n + u.dur, 0), hints = aiDraft.hints || [];
  openSheet('Entwurf der KI', `<p>${esc(aiDraft.summary)}</p>${aiDraft.power ? `<p><b>Krafttraining:</b> ${esc(aiDraft.power)}</p>` : ''}${total ? `<p class="soft small">Zusammen ${dur(total)} h${aiDraft.hours ? `, gewünscht für die ganze Woche: ${plain(aiDraft.hours)} h` : ''}</p>` : ''}${aiDraft.focus?.length ? `<p class="soft small">Schwerpunkte Kraft: ${aiDraft.focus.map(esc).join(', ')}</p>` : ''}${shareBlock(aiDraft)}${hints.length ? `<div class="banner"><div><p><b>Bitte prüfen</b></p>${hints.map(h => `<p class="small">${esc(h)}</p>`).join('')}</div></div>` : ''}${aiDraft.check ? box(`<h3>Prüfung der Krafteinheiten</h3><p class="soft small names">Deine Angaben: ${esc(aiDraft.note)}</p><p>${esc(aiDraft.check)}</p><p class="soft small">Von einer KI, keine Behandlung.</p>`) : ''}<ul class="units">${rows}</ul>${aiDraft.added?.length ? box(`<h3>Neue Übungen</h3><p class="soft small">Von der KI vorgeschlagen, ohne Bild. Mit Häkchen kommen sie beim Übernehmen in deine Übungsdatenbank. Ohne Häkchen fallen sie aus dem Plan.</p>${aiDraft.added.map(e => `<div class="stack"><label class="check"><input type="checkbox" name="addex" value="${esc(e.id)}" checked><span><b>${esc(e.name)}</b></span></label><p class="small">${esc(e.cue)}</p></div>`).join('')}`) : ''}<p class="soft small">Von einer KI erzeugt. Prüfe den Plan, bevor du ihn übernimmst. Frühere KI-Einheiten dieser Woche ab heute werden ersetzt, selbst geplante bleiben.</p><div class="foot">${ERR}${aiDraft.units.length ? '<button class="btn main" data-act="aiapply">In den Kalender übernehmen</button>' : ''}<button class="btn" data-act="aidiscard">Verwerfen</button></div>`);
}

const calSwitch = () => `<div class="seg wide calsw" role="group" aria-label="Ansicht">${[['week', 'Woche'], ['season', 'Saison'], ['library', 'Bibliothek']].map(([k, l]) => `<button data-cal="${k}" aria-pressed="${S.calMode === k}">${l}</button>`).join('')}</div>`;

// ---------- Endloskalender (seit 1.39) ----------
// Alle Wochen untereinander. Die jüngsten 13 und die nächsten 12 liefert die Übersicht, ältere GET /v1/weeks beim Hochscrollen, spätere leere entstehen hier.
const plusDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const past = { weeks: [], done: false, error: '', busy: false }; // nur im Arbeitsspeicher
let ahead = 0, home = true, moving = 0, touching = false; // home: zeigt noch auf heute, seit dem Öffnen nicht gescrollt
const endless = () => S.data && S.tab === 'cal' && S.calMode === 'week' && !!S.data.calendar?.length;
const lastDay = () => { const l = allDays().at(-1)?.date || S.data.today, to = S.data.status.planTo || ''; return to > l ? to : l; }; // so weit lässt sich planen
const seenDays = () => [...past.weeks.flatMap(w => w.days), ...allDays()];
function calWeeks() {
  const l = S.data.calendar;
  if (past.weeks.length && plusDays(past.weeks.at(-1).monday, 7) !== l[0].monday) Object.assign(past, { weeks: [], done: false }); // neue Woche: Übersicht ist weitergerückt
  const out = [...past.weeks, ...l];
  for (let i = 0, m = plusDays(l.at(-1).monday, 7); i < ahead && m <= lastDay(); i++, m = plusDays(m, 7)) out.push(emptyWeek(m));
  return out;
}
const emptyWeek = monday => ({ monday, total: 0, planTotal: 0, sums: {}, days: Array.from({ length: 7 }, (_, i) => ({ date: plusDays(monday, i), units: [], planned: [] })) });
const racesOn = date => (S.data.season?.races || []).filter(r => r.date === date);
function dayBox(d, opt) {
  const today = S.data.today, race = racesOn(d.date).map(r => `<li><button class="unit s-other" data-race="${esc(r.id)}"><b class="names">🏁 ${esc(r.name)}</b><span class="soft small">Wettkampf</span></button></li>`).join('');
  const items = race + d.units.map(unit).join('') + (d.planned || []).map(planned).join('');
  const add = d.date >= today && d.planned ? `<button class="link add" data-plan-new="${d.date}" aria-label="Einheit planen am ${dayText(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}">+</button>` : '';
  return `<div class="day ${d.date === today ? 'today' : ''} ${items ? '' : 'empty'}" data-date="${d.date}"><div class="row"><h3>${dayText(d.date, opt)}</h3>${add}</div>${items ? `<ul>${items}</ul>` : ''}</div>`;
}
// Beschreibung der KI aus dem übernommenen Plan. Im Kalender gekürzt, ganz nach dem Antippen.
const weekNote = monday => { const n = S.data.weekNotes?.[monday]; return n ? `<button class="wknote" data-act="weeknote" data-monday="${esc(monday)}"><b class="small">Idee der Woche</b>${n.text ? `<span class="small">${esc(n.text)}</span>` : ''}${n.power ? `<span class="small"><b>Krafttraining:</b> ${esc(n.power)}</span>` : ''}</button>` : ''; };
function weekView(w) {
  const today = S.data.today, end = w.days[6].date, now = w.monday <= today && end >= today, sunday = dayText(end, { day: 'numeric', month: 'long', ...(end.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
  const range = w.monday.slice(0, 7) === end.slice(0, 7) ? `${+w.monday.slice(8)}. bis ${sunday}` : `${dayText(w.monday, { day: 'numeric', month: 'long' })} bis ${sunday}`;
  const sums = Object.entries(SPORTS).filter(([k]) => w.sums[k] && (w.sums[k].n || w.sums[k].plan)).map(([k, label]) => {
    const s = w.sums[k];
    return `<div class="sum s-${k}"><i class="sbadge pc" aria-hidden="true">${icon(SYMBOL[k])}</i><span class="soft small">${label}</span><strong>${dur(s.dur)}</strong><span class="soft small">${s.plan ? `von ${dur(s.plan)}` : `${s.n}×`}</span></div>`;
  }).join('');
  // Balken der Woche: Anteil je Sportart, der freie Rest ist noch geplant.
  const full = Math.max(w.total, w.planTotal || 0), mix = full ? `<div class="weekmix pc" aria-hidden="true">${Object.keys(SPORTS).filter(k => w.sums[k]?.dur).map(k => `<i class="s-${k}" style="width:${(w.sums[k].dur / full * 100).toFixed(1)}%"></i>`).join('')}</div>` : '';
  const days = w.days.map(d => dayBox(d, { weekday: 'short', day: 'numeric' })).join('');
  const goal = S.data.season?.weeks.find(x => x.monday === w.monday), phase = goal ? `<p class="soft small">${phaseName(goal)} · Wochenziel ${hours(goal.target)}</p>` : '';
  const head = `<div class="row"><h2>${range}</h2>${full ? `<span class="nowrap"><b>${dur(w.total)}</b>${w.planTotal ? ` <span class="soft">von ${dur(w.planTotal)}</span>` : ''} h</span>` : ''}</div>${now ? '<p class="small thisweek">Diese Woche</p>' : ''}${phase}`;
  return `<section class="wk" data-w="${w.monday}">${now ? draftCard() + (R ? R.card() : '') : ''}${sums ? card(`${head}<div class="sums">${sums}</div>${mix}`, 'weeksum') : `<div class="wkhead">${head}</div>`}${weekNote(w.monday)}<div class="week">${days}</div></section>`;
}
const pastText = () => (past.error ? `<p class="soft">${esc(past.error)}</p><button class="btn" data-act="older">Noch einmal versuchen</button>` : past.done ? '<p class="soft small">Davor sind keine Trainings gespeichert.</p>' : '<p class="soft small">Frühere Wochen laden …</p>');
const monthText = monday => dayText(plusDays(monday, 3), { month: innerWidth < 480 ? 'short' : 'long', year: 'numeric' });
const thisMonday = () => S.data.calendar.find(w => w.days.some(d => d.date === S.data.today))?.monday || S.data.calendar.at(-1).monday;
// Kopfzeile bleibt beim Scrollen stehen: Monat, „Heute“, KI-Coach und Ansicht.
// Solange die KI plant, ist der Knopf gesperrt. Ansehen und Anhalten geht über die Karte im Kalender.
const aiBusy = () => S.data.status.draft?.state === 'running' || S.data.status.racePlan?.state === 'run';
const calHead = () => `<div class="calbar wide"><header class="head"><div>${BRAND}<p class="soft small">${stand()}</p><h1><button id="calpick" data-act="calpick" aria-haspopup="dialog" title="Datum auswählen"><span id="calmonth">${monthText(thisMonday())}</span>${icon('back')}</button></h1></div><button class="btn" id="caltoday" data-act="caltoday" hidden>Heute</button><button class="btn" id="calai" data-ai="${thisMonday()}" ${aiBusy() ? 'disabled>KI plant …' : '>KI-Coach'}</button><button class="icon ${S.loading ? 'busy' : ''}" data-act="reload" aria-label="Aktualisieren">${icon('reload')}</button></header>${calSwitch()}${banner()}</div>`;
function calendarView() {
  if (!S.data.calendar?.length) return card('<p class="soft">Der Kalender erscheint, sobald der Server aktualisiert ist.</p>', 'wide');
  return `<div id="older" class="wide stack center">${pastText()}</div><div id="weeks" class="wide">${calWeeks().map(weekView).join('')}</div>`;
}
// Stelle auf der Seite, auch wenn gerade ein Fenster offen ist und die Seite dahinter feststeht.
const locked = () => document.body.classList.contains('locked');
function moveBy(d) { if (Math.abs(d) < 1) return; if (locked()) { scrollPos += d; document.body.style.top = -scrollPos + 'px'; } else scrollTo(0, scrollY + d); }
const barEnd = () => { const b = $('.calbar'); return b ? parseFloat(getComputedStyle(b).top) + b.offsetHeight + 12 : 0; };
const topWeek = () => { const y = barEnd() + 24; return [...document.querySelectorAll('.wk')].find(e => e.getBoundingClientRect().bottom > y); };
// Der oberste sichtbare Tag, sonst die Woche: Er bleibt an seiner Stelle, auch wenn sich darüber etwas ändert.
const anchor = () => { const y = barEnd(), week = topWeek(), e = [...(week?.querySelectorAll('.day') || [])].find(d => d.getBoundingClientRect().bottom > y) || week; return e && { q: e === week ? `.wk[data-w="${e.dataset.w}"]` : `#weeks [data-date="${e.dataset.date}"]`, top: e.getBoundingClientRect().top }; };
const anchorDay = () => { const w = topWeek(); return (rowed.matches ? '' : /data-date="([^"]+)/.exec(anchor()?.q || '')?.[1]) || (w?.dataset.w === thisMonday() ? S.data.today : w?.dataset.w); };
const holdAt = a => { const e = a && $(a.q); if (e) moveBy(e.getBoundingClientRect().top - a.top); };
// Sieben Tage nebeneinander: am PC und am quer gehaltenen Handy. Gleiche Grenzen wie in style.css.
const rowed = matchMedia('(min-width: 1180px), (orientation: landscape) and (min-width: 640px) and (max-width: 899.98px) and (max-height: 500px)');
let seenWeek = ''; // Woche, die zuletzt oben stand
// Beim Drehen bleibt die Woche stehen. Das iPhone verschiebt die Seite danach manchmal selbst, deshalb ein zweites Mal.
function turned() {
  dragEnd(false); if (!endless() || !$('#weeks')) return;
  const w = seenWeek, show = () => { const e = $(`.wk[data-w="${w}"]`); if (!endless() || !e || w === thisMonday()) { if (endless()) toToday(); } else { moveBy(e.getBoundingClientRect().top - barEnd()); calSeen(); } };
  show(); setTimeout(() => { if (!touching && !moving) show(); }, 350);
}
rowed.addEventListener('change', turned);
// Zu heute: am Handy zum Tag, am PC und bei einer Karte zum KI-Plan zum Anfang der Woche.
function toToday() {
  const week = $(`.wk[data-w="${thisMonday()}"]`); if (!week) return;
  const day = week.querySelector('.day.today'), e = rowed.matches || !week.firstElementChild.matches('.weeksum, .wkhead') || !day || day === week.querySelector('.day') ? week : day;
  moveBy(e.getBoundingClientRect().top - barEnd()); home = true; calSeen();
}
function calSeen() {
  const e = topWeek(), day = $('.day.today'); if (!e || !$('#calmonth')) return;
  seenWeek = e.dataset.w; $('#calmonth').textContent = monthText(e.dataset.w);
  $('#calai').dataset.ai = e.dataset.w > thisMonday() ? e.dataset.w : thisMonday(); // plant die Woche, die gerade oben steht
  const r = day?.getBoundingClientRect(), away = !r || r.bottom < barEnd() || r.top > innerHeight - 90;
  $('#caltoday').hidden = !away; $('.calbar').classList.toggle('away', away);
}
function calScroll() {
  if (!endless() || locked() || !$('#weeks')) return;
  clearTimeout(moving); moving = setTimeout(() => { moving = 0; }, 150); calSeen();
  if (document.documentElement.scrollHeight - scrollY - innerHeight < 1500) {
    const from = calWeeks().length; ahead += 8;
    $('#weeks').insertAdjacentHTML('beforeend', calWeeks().slice(from).map(weekView).join(''));
  }
  if (scrollY < 1500) loadPast();
}
// Datum auswählen (vom Nutzer so gewünscht): Jahr, Monat, Tag antippen, der Kalender springt dorthin.
function pickSheet(month, focus = '') {
  const first = past.done ? calWeeks()[0].monday : '2000-01-01', last = lastDay(), year = +month.slice(0, 4), count = new Date(Date.UTC(year, +month.slice(5), 0)).getUTCDate(), lead = (new Date(month + '-01T12:00:00Z').getUTCDay() + 6) % 7, off = (a, b) => (b < first || a > last ? 'disabled' : ''), m2 = n => String(n).padStart(2, '0'), two = y => `${y}-${month.slice(5)}`;
  const arrow = (y, label, cls) => `<button class="icon larrow ${cls}" data-pickmonth="${two(y)}" aria-label="${label}" ${off(`${y}-01-01`, `${y}-12-31`)}>${icon('back')}</button>`;
  const html = `<div class="stack datepick"><div class="lhead">${arrow(year - 1, 'Jahr davor', '')}<h3 class="center">${year}</h3>${arrow(year + 1, 'Jahr danach', 'fwd')}</div>
    <div class="pmonths" role="group" aria-label="Monat">${Array.from({ length: 12 }, (_, i) => { const m = `${year}-${m2(i + 1)}`; return `<button data-pickmonth="${m}" aria-pressed="${m === month}" aria-label="${dayText(m + '-01', { month: 'long' })}" ${off(m + '-01', m + '-31')}>${dayText(m + '-01', { month: 'short' }).replace('.', '')}</button>`; }).join('')}</div>
    <div class="pdays" role="group" aria-label="Tag">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<span class="soft small" aria-hidden="true">${d}</span>`).join('')}${'<i></i>'.repeat(lead)}${Array.from({ length: count }, (_, i) => { const d = `${month}-${m2(i + 1)}`; return `<button data-goday="${d}" class="${d === S.data.today ? 'now' : ''}" aria-label="${dayText(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}" ${off(d, d)}>${i + 1}</button>`; }).join('')}</div>
    <p class="soft small" role="status" data-picksay></p>${ERR}<button class="btn" data-goday="${S.data.today}">Heute</button></div>`;
  if ($('.datepick')) $('.datepick').outerHTML = html; else openSheet('Datum auswählen', html);
  if (focus) $(`.datepick ${focus}`)?.focus({ preventScroll: true });
}
// Lädt fehlende Wochen in einem Zug, damit der Kalender lückenlos bleibt, und zeigt dann den Tag.
async function goDay(date) {
  const say = $('[data-picksay]'), err = $('.datepick .error'), run = S.run; err.textContent = ''; $('.datepick').inert = true;
  const open = () => run === S.run && say.isConnected && endless();
  try {
    while (open() && !past.done && calWeeks()[0].monday > date) {
      say.textContent = 'Wird geladen …';
      if (past.busy) { await new Promise(ok => setTimeout(ok, 60)); continue; }
      const before = calWeeks()[0].monday, monday = plusDays(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7)); past.busy = true;
      try { const r = await api('GET', `/v1/weeks?before=${before}&from=${monday}`); if (run === S.run && S.data && calWeeks()[0].monday === before) { past.weeks = [...r.weeks, ...past.weeks]; past.done = !r.more; past.error = ''; } } finally { past.busy = false; }
    }
  } catch (e) {
    if (e.status === 404) past.done = true; else { if (open()) { $('.datepick').inert = false; say.textContent = ''; err.textContent = e.message; } return; }
  }
  if (!open()) return; // Fenster geschlossen: dortbleiben
  const first = calWeeks()[0].days[0].date, to = date < first ? first : date;
  while (calWeeks().at(-1).days[6].date < to) { const n = calWeeks().length; ahead += 8; if (calWeeks().length === n) break; }
  closeSheet(); home = false; render();
  if (to === S.data.today) { toToday(); return; }
  const day = $(`#weeks [data-date="${to}"]`), e = rowed.matches ? day?.closest('.wk') : day; if (!e) return;
  const show = () => { if (e.isConnected) { moveBy(e.getBoundingClientRect().top - barEnd()); calSeen(); } }; show(); requestAnimationFrame(show);
  day.classList.add('found'); setTimeout(() => day.classList.remove('found'), 2500);
  if (to !== date) toast('Davor sind keine Trainings gespeichert.');
}
async function loadPast() {
  if (past.busy || past.done || past.error) return;
  past.busy = true; const run = S.run, before = calWeeks()[0].monday;
  try {
    const r = await api('GET', '/v1/weeks?before=' + before);
    // Erst einfügen, wenn die Seite ruht: Sonst springt das iPhone mitten im Schwung.
    while (endless() && (touching || moving)) await new Promise(ok => setTimeout(ok, 60));
    if (run !== S.run || !S.data || calWeeks()[0].monday !== before) return;
    past.weeks = [...r.weeks, ...past.weeks]; past.done = !r.more;
    if (endless() && $('#weeks')) { const a = anchor(); $('#weeks').insertAdjacentHTML('afterbegin', r.weeks.map(weekView).join('')); $('#older').innerHTML = pastText(); holdAt(a); }
  } catch (e) {
    if (e.status === 404) past.done = true; else past.error = 'Frühere Wochen lassen sich gerade nicht laden.'; // 404: älterer Server
    if ($('#older')) { const a = anchor(); $('#older').innerHTML = pastText(); holdAt(a); }
  } finally { past.busy = false; }
}
for (const t of ['wheel', 'touchmove', 'keydown', 'pointerdown']) addEventListener(t, () => { home = false; }, { passive: true, capture: true });
addEventListener('touchstart', () => { touching = true; }, { passive: true }); for (const t of ['touchend', 'touchcancel']) addEventListener(t, () => { touching = false; });
let calFrame = 0; addEventListener('scroll', () => { if (!calFrame && S.tab === 'cal') calFrame = requestAnimationFrame(() => { calFrame = 0; calScroll(); }); }, { passive: true });
const toTop = () => { if (endless()) toToday(); else scrollTo(0, 0); };
function todayPlan() {
  const d = allDays().find(x => x.date === S.data.today);
  if (!d?.planned) return '';
  const items = d.units.map(unit).join('') + d.planned.map(planned).join('');
  const ask = d.units.some(u => !u.rpe) ? '<p class="soft small">Tippe auf eine trainierte Einheit und gib an, wie anstrengend sie war.</p>' : '';
  return items ? card(`<div class="stack"><h2>${d.units.length ? 'Training heute' : 'Heute geplant'}</h2><ul class="units">${items}</ul>${K ? K.todayStart() : ''}${ask}</div>`) : '';
}

// ---------- Planen ----------
const distLabel = sport => (sport === 'swim' ? 'Distanz in m' : 'Distanz in km');
function planSheet(p) {
  const sport = sportKey(p.sport || 'run'), span = allDays();
  const dist = p.dist ? String(sport === 'swim' ? p.dist : p.dist / 1000).replace('.', ',') : '';
  openSheet(p.id ? 'Einheit ändern' : 'Einheit planen', `<form id="plan" class="stack" data-id="${esc(p.id || '')}">
    ${hasDetail(p) ? '<p class="soft small">Der genaue Ablauf bleibt dabei unverändert. Änderst du die Sportart, wird er entfernt.</p>' : ''}<button type="button" class="btn line" data-b="fromplan">${hasDetail(p) ? 'Ablauf oder Übungen ändern' : 'Ablauf oder Übungen zusammenstellen'}</button>
    <fieldset><legend>Sportart</legend><div class="chips">${Object.entries(SPORTS).map(([k, l]) => `<label class="chip"><input type="radio" name="sport" value="${k}" ${k === sport ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    <div class="pair"><label class="field">Tag<input name="date" type="date" value="${esc(p.date)}" min="${span[0]?.date}" max="${lastDay()}" required></label><label class="field">Uhrzeit (freiwillig)<input name="time" type="time" value="${esc(p.time || '')}"></label></div>
    <label class="field">Titel (freiwillig)<input name="name" type="text" maxlength="80" autocomplete="off" placeholder="z. B. Lockerer Dauerlauf" value="${esc(p.name || '')}"></label>
    <div class="pair"><label class="field">Dauer in Minuten<input name="min" type="text" inputmode="numeric" autocomplete="off" value="${p.dur ? Math.round(p.dur / 60) : ''}"></label>
    <label class="field"><span data-dist>${distLabel(sport)}</span><input name="dist" type="text" inputmode="decimal" autocomplete="off" value="${dist}"></label></div>
    <label class="field">Notiz (freiwillig)<textarea name="note" rows="3" maxlength="500">${esc(p.note || '')}</textarea></label>
    <div class="foot">${ERR}<button class="btn main">Speichern</button>${p.id ? `<button type="button" class="btn t-red" data-act="plandel" data-id="${esc(p.id)}">Löschen</button>` : ''}</div></form>`);
}
async function savePlan(body, message = 'Gespeichert') { const r = await api('POST', '/v1/plan', body); take(r.summary); render(); toast(message); }
async function movePlan(id, date) {
  const p = findPlan(id);
  if (!p || p.date === date) return;
  try { await savePlan({ ...p, date }, `Verschoben auf ${dayText(date, { weekday: 'long', day: 'numeric', month: 'long' })}`); } catch (e) { toast(`Nicht verschoben. ${e.message}`); }
}

// ---------- Mehr: gruppierte Liste mit Suche, dahinter Unterseiten und Fenster (seit 1.27) ----------
const themeName = () => ({ dark: 'Dunkel', light: 'Hell', auto: 'Automatisch' }[mem.get('theme') || 'dark']);
const MORE = {
  areas: { title: 'Trainingsbereiche', view: () => (Z ? Z.view() : card('<p class="soft">Trainingsbereiche laden …</p>', 'wide')) },
  push: { title: 'Mitteilungen', view: () => (P ? P.view() : card('<p class="soft">Mitteilungen laden …</p>', 'wide')) },
  bikefit: { title: 'BikeFit Lab', view: () => (B ? B.view() : card('<p class="soft">BikeFit Lab laden …</p>', 'wide')) },
  strength: { title: 'Krafttraining', view: () => (K ? K.moreCard() : card('<p class="soft">Krafttraining laden …</p>')) },
  cost: { title: 'KI-Kosten', view: costCard },
  theme: { title: 'Darstellung', view: () => card(`<div class="seg" role="group" aria-label="Darstellung">${[['dark', 'Dunkel'], ['light', 'Hell'], ['auto', 'Automatisch']].map(([k, l]) => `<button data-theme-set="${k}" aria-pressed="${(mem.get('theme') || 'dark') === k}">${l}</button>`).join('')}</div>`) },
  invites: { title: 'Einladungen', view: () => (J ? J.invitesView() : card('<p class="soft">Einen Moment …</p>')) },
  aiplus: { title: 'KI-Coach', view: () => (J ? J.aiView() : card('<p class="soft">Einen Moment …</p>')) },
  account: { title: 'Konto und Anmeldung', view: () => (N ? N.view() : card('<p class="soft">Einen Moment …</p>')) },
  server: { title: 'Garmin und Server', view() {
    const st = S.data.status;
    return (st.member ? '' : card(`<div class="stack"><h2>Garmin</h2><p class="soft small">${st.lastOk ? `Garmin zuletzt geladen: ${stamp(st.lastOk)}` : 'Von Garmin wurde noch nichts geladen.'}</p>${filesInfo(st.files)}<button class="btn" data-act="refetch">Garmin neu laden</button></div>`))
      + card(`<div class="stack"><h2>Server</h2><p class="soft small names">${esc(S.url)}</p><p class="soft small">Speicherort der Datenbank: ${st.region === 'eu' ? 'EU' : 'nicht bestätigt'}</p>${OWN ? `<p class="soft small">Angemeldete Geräte: ${num(st.logins)}</p><button class="btn" data-act="logoutall">Alle Geräte abmelden</button>` : ''}</div>`);
  } },
  calc: { title: 'So wird gerechnet', view: () => card(CALC, 'wide') },
};
let moreAt = 0; // Stelle in der Liste, zu der „Zurück“ führt
function openMore(key) {
  if (key) moreAt = scrollY;
  const from = S.more; S.more = key || null; render(); scrollTo(0, key ? 0 : moreAt);
  (key ? $('#main .head button') : $(`#main [data-more="${from}"]`))?.focus({ preventScroll: true });
  if (key === 'push') loadPush().then(m => { m.reset(); render(); }, e => toast(e.message));
  if (key === 'account') loadAccount().then(m => m.load(), e => toast(e.message));
  if (key === 'invites') loadJoin().then(m => m.loadInvites(), e => toast(e.message));
  if (key === 'aiplus') loadJoin().then(render, e => toast(e.message));
  if (key === 'bikefit' && !B) loadFit().then(render, e => toast(e.message));
  if (key === 'areas' && !Z) loadAreas().then(render, e => toast(e.message));
}
function moreList() {
  const p = S.data.profile || {}, f = p.perf || {}, t = p.time, x = p.experience, b = p.body, n = p.results?.length || 0, st = S.data.status, own = Object.keys(p.areas || {}).length, bikes = S.data.bikes || [];
  const join = l => l.filter(Boolean).join(' · '), known = S.data.profile !== undefined; // älterer Server: ohne Profil
  // Zeile: Symbol, Name, Ziel, Wert rechts, zweite Zeile, weitere Suchwörter
  const row = (sym, label, to, { value = '', sub = '', words = '', cls = '' } = {}) => `<li data-find="${esc(`${label} ${words}`.toLowerCase())}"><button class="mrow ${cls}" ${to}>${icon(sym)}<span class="names">${label}${sub ? `<small class="soft">${esc(sub)}</small>` : ''}</span>${value ? `<span class="soft mval">${esc(value)}</span>` : ''}<i class="chev" aria-hidden="true"></i></button></li>`;
  const group = (title, rows, note = '') => `<section class="mgroup"><h2>${title}</h2><ul class="card">${rows.filter(Boolean).join('')}</ul>${note ? `<p class="soft small">${note}</p>` : ''}</section>`;
  const free = t ? t.days.filter(d => !d.rest).length : 0, value = (key, unit, sport) => `<span><strong>${f[key] ? (isPace(key) ? mss(f[key]) : num(f[key])) : '–'}<small>${unit}</small></strong><span class="soft small">${sport}</span></span>`;
  return (known ? `<button class="mvals wide" data-profile="perf" aria-label="Leistungswerte ändern">${value('ftp', 'W', 'Rad')}${value('runPace', '/km', 'Laufen')}${value('css', '/100 m', 'Schwimmen')}</button>` : '')
    + `<label class="find wide">${icon('search')}<input id="find" type="search" autocomplete="off" placeholder="Suchen" aria-label="Einstellung suchen" value="${esc(S.find || '')}"></label>`
    + group('Training', [
      known && row('clock', 'Trainingszeit', 'data-profile="time"', { value: t ? join([t.normal ? `${plain(t.normal)} h` : t.max && `bis ${plain(t.max)} h`, free < 7 && `${free} Tage`]) : '', words: 'woche stunden ruhetag schwimmtag obergrenze verfügbar' }),
      known && row('bolt', 'Leistungswerte', 'data-profile="perf"', { value: PERF.some(([k]) => f[k]) ? dayText(f.date, { day: 'numeric', month: 'short', year: 'numeric' }) : '', words: 'schwelle ftp css puls maximalpuls laufschwelle test' }),
      known && row('pulse', 'Trainingsbereiche', 'data-more="areas"', { value: own ? (own === 1 ? '1 eigener' : `${own} eigene`) : 'Richtwerte', words: 'zonen herzfrequenz pulszonen watt pace ga1 ga2' }),
      row('lift', 'Krafttraining', 'data-more="strength"', { words: 'anzahl wochenziel studio tage ausrüstung geräte erfahrung schwachstellen ergänzungen übungen athletik tests richtwert kraft und körper körperdaten größe alter geburtsjahr' }),
      row('bike', 'Meine Räder', 'data-act="bikes"', { value: bikes.length ? num(bikes.length) : '', words: `rad ${bikes.map(y => y.name).join(' ')}` }),
      row('angle', 'BikeFit Lab', 'data-more="bikefit"', { words: 'rad sitzposition sattelhöhe winkel video bikefitting knie aero kamera' }),
      row('flag', 'Wettkämpfe und Zielzeiten', 'data-act="seasonview"', { words: 'saison rennen' }),
      st.member && row('star', 'KI-Coach', 'data-more="aiplus"', { value: st.member.plus ? (st.member.ai ? `${st.member.weeks} von ${st.member.of} Wochen` : 'Aus') : 'Nur mit Plus', words: 'ki plus zustimmung einwilligung anthropic' }),
      costCard() && row('coin', 'KI-Kosten', 'data-more="cost"', { value: usd(st.ai.usd), words: 'grenze anthropic' }),
    ])
    + (known ? group('Über mich', [
      row('star', 'Erfahrung und Vorlieben', 'data-profile="experience"', { sub: x ? join([x.since && `Triathlon seit ${x.since}`, x.good && `stark: ${x.good}`, x.improve && `üben: ${x.improve}`, x.likes]) : '' }),
      row('cup', 'Bisherige Ergebnisse', 'data-profile="results"', { value: n ? num(n) : '', words: 'wettkampf zeiten' }),
    ], 'Alles ist freiwillig. Nichts davon geht an die KI.') : '')
    + group('App', [
      OWN && st.accounts && row('user', 'Konto und Anmeldung', 'data-more="account"', { words: 'e-mail passwort code anmelden login sicherheit' }),
      OWN && st.owner && st.accounts && row('mail', 'Einladungen', 'data-more="invites"', { words: 'nutzer einladen konten plus ki grenze' }),
      st.push !== undefined && row('bell', 'Mitteilungen', 'data-more="push"', { value: st.push ? (st.push === 1 ? '1 Gerät' : `${num(st.push)} Geräte`) : 'Aus', words: 'push benachrichtigung erinnerung nachricht' }),
      row('half', 'Darstellung', 'data-more="theme"', { value: themeName(), words: 'dunkel hell design' }),
      row('link', st.member ? 'Server und Geräte' : 'Garmin und Server', 'data-more="server"', { value: st.lastOk ? stamp(st.lastOk) : '', words: 'verbindung uhr neu laden geräte abmelden aufzeichnungen' }),
      row('info', 'So wird gerechnet', 'data-more="calc"', { words: 'hilfe erklärung erholung belastung quellen studien' }),
    ])
    + group('Daten und Datenschutz', [
      row('pin', 'Strecken und private Orte', 'data-act="privat"', { words: 'gps karte zuhause' }), row('shield', 'Datenschutzhinweis', 'data-act="privacy"', { words: 'dsgvo' }), operator() && row('info', 'Impressum', 'data-act="legal"', { words: 'betreiber kontakt anschrift' }),
      row('in', 'Aus TrainingPeaks übernehmen', 'data-act="tpimport"', { words: 'import csv datei metriken körperwerte alte daten gewicht' }),
      row('out', 'Daten exportieren', 'data-act="export"', { words: 'sichern datei' }), row('bin', st.member ? 'Konto löschen' : 'Alles löschen', 'data-act="wipe"', { words: 'konto löschen alles löschen einwilligung widerrufen', cls: 't-red' }),
    ])
    + `<p id="nofind" class="soft wide center" role="status" hidden>Dazu gibt es keine Einstellung.</p><button class="btn line t-red wide" data-act="disconnect">${OWN ? 'Abmelden' : 'Von diesem Gerät trennen'}</button><p class="soft small wide center">TRI[A]HOLIC365 Coach ${VERSION}, Server ${esc(st.version)}</p>`;
}
// Blendet nur aus, damit die Tastatur beim Tippen offen bleibt.
function findRows() {
  const words = (S.find || '').toLowerCase().split(/\s+/).filter(Boolean); let any = false;
  document.querySelectorAll('.mgroup').forEach(g => { let n = 0; g.querySelectorAll('[data-find]').forEach(li => { const ok = words.every(w => li.dataset.find.includes(w)); li.hidden = !ok; n += ok; }); g.hidden = !n; any ||= n > 0; });
  $('#nofind').hidden = any;
}
const CALC = `<div class="text soft">
        <h3>Erholung</h3><p>Deine HRV zählt zur Hälfte, Ruhepuls und Schlaf je zu einem Viertel. Verglichen wird immer mit deinen eigenen letzten 30 Tagen, nie mit anderen Menschen. Ab 67 ist der Wert grün, unter 34 rot.</p><p>Der Wert vom Morgen gilt den ganzen Tag. Nur wenn du trainierst, sinkt der Ring: Je höher die Belastung der Einheit, desto mehr, höchstens um 40 %. Ein Beispiel: Morgens steht er bei 80, dein Training hat eine Belastung von 50. Dann zieht die App 20 % ab und der Ring zeigt 64. Blass dahinter siehst du den Wert vom Morgen. Schritte, Stress und Body Battery ändern den Ring nicht. Die Höhe des Abzugs ist eine Annahme dieser App. Belastungsbereich und Vorschläge rechnen mit dem Wert vom Morgen.</p>
        <h3>HRV</h3><p>So stark schwankt die Zeit zwischen zwei Herzschlägen im Schlaf. Höher als bei dir üblich heißt meist: gut erholt.</p>
        <h3>Belastung</h3><p>Minuten zählen mehr, je höher dein Puls war. Bei Schwimmen, Rad und Laufen gelten die Zonen aus deinem Profil, sonst und ohne lesbare Aufzeichnung die der Uhr. Dazu kommen Schritte über 3000.</p>
        <h3>Belastungssteuerung</h3><p>Sie richtet sich danach, wie müde oder erholt dein Körper ist: nach dem Erholungswert (HRV, Ruhepuls, Schlaf), deinem Morgen-Check und Krankmeldungen. Wie viel du zuletzt trainiert hast, senkt die Grenze nicht. Den Maßstab geben deine Trainingstage der letzten vier Wochen, einen Plan braucht es nicht.</p>
        <p>Grün: Bereich vom mittleren deiner Trainingstage bis 10 % über dem härtesten der letzten 30 Tage. Gelb: die mittlere Hälfte deiner Trainingstage. Rot: höchstens so viel wie an den leichteren. Bei zwei Anzeichen für schlechte Erholung gilt die Hälfte eines üblichen Trainingstags, bei dreien nur sehr lockere Bewegung, krank oder mit starken Schmerzen gar nichts. Nach einer Krankmeldung gelten zwei Tage lang etwa 45 lockere Minuten. Bei Fieber, Brustschmerz oder Atemnot frag bitte einen Arzt, bevor du wieder trainierst.</p>
        <p>Der Bereich ist kein Soll, weniger ist immer in Ordnung. Einen Vorschlag gibt es erst, wenn der Plan mehr als 10 % über der Grenze liegt. Die Idee stammt von WHOOP, die Rechnung ist eine eigene. Gute Nachtwerte heißen nicht, dass auch Muskeln und Sehnen erholt sind. Deshalb zeigt das Fenster „Belastung“ zusätzlich, wie voll deine Woche im Vergleich ist, und der Entwurf der KI bekommt Hinweise dazu.</p>
        <p>Alle diese Zahlen sind Annahmen. Bei 5.205 Läufern gingen einzelne Läufe über 110 % des längsten der letzten 30 Tage mit mehr Überlastungsverletzungen einher, ein höheres Wochenverhältnis nicht (PubMed: <a href="https://doi.org/10.1136/bjsports-2024-109380" target="_blank" rel="noopener noreferrer">Frandsen 2025</a>). Steuern nach dem Belastungsverhältnis senkte Beschwerden bei Nachwuchsfußballern nicht (<a href="https://doi.org/10.1136/bjsports-2020-103003" target="_blank" rel="noopener noreferrer">Dalen-Lorentsen 2021</a>). Nach hochintensivem Training brauchte die HRV mindestens 48 Stunden, nach lockerem bis zu 24 (<a href="https://doi.org/10.1007/s40279-013-0083-4" target="_blank" rel="noopener noreferrer">Stanley 2013</a>). Bereich und Grenze erscheinen ab 28 Tagen Daten.</p>
        <p>Geplante Einheiten schätzt der Server aus Minuten und Zonen und gleicht das mit deinen bisherigen Einheiten ab. Erst wenn der Plan mehr als 10 % darüber liegt, schlägt er etwas Kürzeres, Lockereres oder einen anderen Tag vor. Geändert wird nur, was du antippst, und mehr Training schlägt er nie vor.</p>
        <p>Diese Grenzen sind eine Festlegung dieser App. Dass so eine Steuerung Verletzungen verhindert, ist nicht belegt. Häuften sich bei 25 Sportlern Erkrankungen, hatten sie meist ihre persönliche Belastungsgrenze überschritten.</p>
        <p class="small">Quellen (PubMed): ${[['Dalen-Lorentsen 2021', '10.1136/bjsports-2020-103003'], ['Impellizzeri 2020', '10.1123/ijspp.2019-0864'], ['Foster 1998', '10.1097/00005768-199807000-00023'], ['Frandsen 2025', '10.1136/bjsports-2024-109380']].map(([n, d]) => `<a href="https://doi.org/${d}" target="_blank" rel="noopener noreferrer">${n}</a>`).join(', ')}</p>
        <h3>Formkurve</h3><p>Fitness ist das gleitende Mittel deiner Belastung über 42 Tage, Ermüdung das über 7 Tage, Frische die Differenz vom Vortag. Gerechnet wird aus Puls, Dauer und Schritten, nicht aus Watt oder Tempo. Die Zahlen sind deshalb nicht mit anderen Programmen vergleichbar. Startwert ist der Schnitt der ersten vier Wochen, die ersten sechs Wochen sind geschätzt.</p>
        <h3>Saisonplan</h3><p>Ein Vorschlag, rückwärts vom A-Wettkampf: Grundlage, acht Wochen Aufbau, ein bis zwei Wochen Tapering. Jede vierte Woche ist leichter, die Stunden steigen höchstens um 10 % je Woche. Er beginnt bei deinem Schnitt der letzten vier Wochen. Nach einem A-Wettkampf folgen ein bis drei Wochen Erholung, dann geht es auf den nächsten zu. In der Woche eines B-Wettkampfs sind es etwa 30 % weniger Stunden (eine Annahme), eine Entlastungswoche direkt daneben entfällt dafür. C-Wettkämpfe ändern nichts. Deine Obergrenze aus dem Profil gilt für jede Woche. Er ersetzt keinen Trainer.</p>
        <h3>Trainingskonzepte</h3><p>Du wählst das Konzept unter „KI-Coach“ oder beim Ziel. Die KI richtet die Verteilung danach aus, dein Server zählt nach: Zone 1 und 2 und die Pausen zwischen Wiederholungen gelten als locker, Zone 3 bis 5 als intensiv. Bei Strecken ohne Zeitangabe schätzt er die Minuten. Kraft, selbst geplante und schon trainierte Einheiten zählen im KI-Entwurf nicht mit, für trainierte Einheiten gilt die Trainingsanalyse.</p>
        <p><b>Was Studien zeigen:</b> Ein Konzept, das für alle das beste ist, gibt es bisher nicht. In zwei großen Auswertungen (17 Studien mit 437 und 13 Studien mit 348 Sportlern) waren polarisiertes Training und die anderen Konzepte im Zeitfahren gleich gut.</p>
        <p><b>Polarisiert (80:20):</b> Die maximale Sauerstoffaufnahme stieg damit etwas mehr, vor allem bei gut Trainierten und in Studien unter zwölf Wochen.</p>
        <p><b>Pyramidal:</b> Freizeitsportler verbesserten ihre maximale Sauerstoffaufnahme damit eher mehr als mit 80:20. Bei rund 120.000 Marathonläufern war es die häufigste Verteilung, besonders bei den schnellsten. Das ist ein Zusammenhang, kein Beweis.</p>
        <p><b>Pyramidal, dann polarisiert:</b> Bei 60 gut trainierten Läufern brachte dieser Wechsel nach acht von 16 Wochen am meisten. Das ist eine einzelne Studie nur mit Männern.</p>
        <p><b>Schwelle:</b> 38 Freizeitläufer wurden in acht Wochen mit viel mittlerem Tempo gleich viel besser wie mit 80:20, bei 17 % weniger Trainingszeit. Eine Übersicht zu Läufern sah dagegen Vorteile, wenn mindestens 70 % locker sind.</p>
        <p><b>Bewusst nicht dabei:</b> die norwegische Methode, weil sie Laktatmessungen und sehr viel Umfang braucht, und Blöcke mit mehreren harten Tagen hintereinander, weil das zur Erholungssteuerung der App nicht passt.</p>
        <p>Die Grenze zwischen locker und intensiv ist aus deinen Leistungswerten geschätzt, nicht gemessen.</p>
        <p>Hinweise kommen, wenn weniger locker ist als 75 % (80:20), 70 % (pyramidal) oder 50 % (Schwelle), im Entwurf auch bei deutlich mehr. Diese Grenzen sind eine Festlegung dieser App. Unter vier Stunden Ausdauer sowie in Tapering und Wettkampfwoche gibt es keine.</p>
        <p class="small">Quellen (PubMed): ${[['Silva Oliveira 2024', '10.1007/s40279-024-02034-z'], ['Rosenblat 2025', '10.1007/s40279-024-02149-3'], ['Campos 2022', '10.1055/a-1559-3623'], ['Festa 2019', '10.3389/fspor.2019.00070'], ['Filipas 2022', '10.1111/sms.14101'], ['Muniz-Pumares 2025', '10.1007/s40279-024-02137-7'], ['Casado 2023', '10.3390/ijerph20053782']].map(([n, d]) => `<a href="https://doi.org/${d}" target="_blank" rel="noopener noreferrer">${n}</a>`).join(', ')}</p>
        <h3>Fortschritt</h3><p>Schlaf, HRV und Ruhepuls erscheinen als Schnitt erst, wenn genug Nächte gemessen sind.</p>
        <h3>Trainingsanalyse</h3><p>Bei einer trainierten Einheit vergleicht der Server Dauer (sonst Strecke) und den lockeren Anteil mit dem Plan. Unter 80 % der geplanten Dauer heißt „kürzer“, unter 60 % „deutlich kürzer“, über 125 % „länger“. Weicht der intensive Anteil um mehr als 20 Prozentpunkte ab, heißt es „intensiver“ oder „lockerer“.</p>
        <p>Locker ist die Zeit bis Zone 2, intensiv ab Zone 3. Dafür lädt der Server die Originaldatei jeder Einheit und zählt die Sekunden je Pulswert. Die Grenze kommt aus deinem Profil, für Laufen und Rad getrennt, beim Schwimmen nach Puls gilt die vom Rad. Lücken über 30 Sekunden zählen als Pause. Beim Schwimmen zählt mit eingetragener CSS das Tempo statt des Pulses, Pausen sind locker. Fehlt die Datei oder ein Pulswert im Profil, zählen die Pulszonen deiner Uhr. Der Puls steigt verzögert: Kurze Intervalle wirken lockerer, als sie waren. </p>
        <p>Intervalle: Der Server sucht in der Aufzeichnung der Reihe nach die Abschnitte mit den meisten Watt oder dem höchsten Tempo, die zu den geplanten Wiederholungen ab Zone 3 passen. Bis 2 % neben dem Ziel gilt als getroffen. Heben sie sich zu wenig vom Rest ab, gibt es keine Aussage. Unter etwa einer Minute prüft er nicht.</p>
        <p>Schwimmen: Im Becken liest der Server jede Bahn mit Zeit, Zügen und Stil. Tempo, Belastung und Zonen rechnet er ohne Pausen und nach deiner CSS, die Zonen im Becken in Stücken von etwa 100 m. Geplante Serien erkennt er nur, wenn Anzahl und Strecke genau passen. Mehr Züge je Bahn meldet er ab einem Zug und 5 % Unterschied, bei mindestens zwölf Kraulbahnen mit ähnlichem Tempo. Diese Grenzen sind eine Festlegung dieser App.</p>
        <p>Bei acht trainierten Schwimmern lag die CSS etwas über dem Tempo, bei dem das Laktat gerade noch stabil bleibt (PubMed: <a href="https://doi.org/10.1055/s-2004-821227" target="_blank" rel="noopener noreferrer">Dekerle 2005</a>). Sie ist also ein Richtwert.</p>
        <p>Belastung und Intensität einer Einheit: beim Rad aus Watt und FTP, beim Laufen aus Tempo und Schwellenpace, beim Schwimmen aus Tempo und CSS. Der Server mittelt über 30 Sekunden und gewichtet harte Abschnitte stärker. Eine Stunde an der Schwelle ergibt 100. Steigungen gleicht er nicht aus. Geplante Werte schätzt er aus der Mitte jeder Zone. Die Formkurve rechnet weiter nach dem Puls.</p>
        <p>Entkopplung: Bei gleichmäßigen Läufen ab 60 und Radfahrten ab 90 Minuten mit Watt vergleicht er Tempo oder Leistung je Pulsschlag in beiden Hälften, ohne die ersten zehn Minuten. Hügelige Läufe bleiben weg. Unter 3 % heißt „niedrig“, bis 8 % „mäßig“, darüber „hoch“. Diese Grenzen sind eine Festlegung dieser App. Bei 82.303 Freizeitläufern waren im Marathon die mit niedriger Entkopplung schneller (PubMed: <a href="https://doi.org/10.1007/s40279-022-01680-5" target="_blank" rel="noopener noreferrer">Smyth 2022</a>). Das ist ein Zusammenhang, kein Beweis.</p>
        <p>Formverlauf: Der Server nimmt alle Läufe und alle Radfahrten mit Watt und Puls ab zehn Minuten. Für jeden Monat, jedes Quartal oder jedes Jahr bildet er den Mittelwert von Tempo oder Watt und Puls, lange Einheiten zählen dabei mehr. Dann rechnet er den Puls auf dasselbe Tempo oder dieselben Watt um. Dafür nimmt er an, dass der Puls über dem Ruhepuls gleichmäßig mit der Leistung steigt. Verglichen werden der letzte Monat mit dem ersten von dreien, das letzte volle Quartal mit demselben im Vorjahr und das letzte volle Jahr mit dem davor, ab je drei Einheiten. Er rechnet überall mit deinem heutigen Ruhepuls. Ab 2 % Unterschied gilt es als Veränderung. Ein ähnlicher Wert passte bei 45 Freizeitläufern mittelstark zur Entwicklung im Leistungstest (PubMed: <a href="https://doi.org/10.1519/JSC.0000000000000349" target="_blank" rel="noopener noreferrer">Vesterinen 2014</a>).</p>
        <p>Gewohnheiten: Verglichen werden Schlafdauer und HRV nach Tagen mit und ohne deine Angabe, ab je zehn Nächten. „Spät hart trainiert“ erkennt die App selbst: mindestens 10 Minuten über locker, Ende höchstens 4 Stunden vor dem Einschlafen. „Nachts gestört“ wird nicht verglichen, das wäre selbstverständlich. Unter 15 Minuten oder 5 % gilt es als etwa gleich. Alle diese Grenzen sind Annahmen. Die Analyse ändert deinen Plan nicht.</p>
        <h3>Trainingszonen</h3><p>Gerechnet aus deinen Leistungswerten im Profil: Leistung in Prozent der FTP, Pace und Puls in Prozent der Schwelle, Schwimmen als Abstand zur CSS. Das sind übliche Richtwerte, keine Messung. Die Werte sind nur so gut wie dein letzter Test.</p><p>Unter „Mehr“ bei „Trainingsbereiche“ kannst du eine Methode mit 3 oder 5 Zonen wählen oder eigene Bereiche festlegen. Jeder bekommt eine Stufe von 1 bis 5. Bereiche, die sich mit anderen überschneiden, zählen dabei nicht mit. Mit diesen Stufen rechnet der Server Belastung, locker und intensiv weiter, die App zeigt überall deine Bereiche. Zone 1 bis 5 meint in diesen Erklärungen immer die Stufe.</p>
        <h3>Morgen-Check</h3><p>Fünf Fragen mit je 1 bis 5 Punkten, zusammen höchstens 25. Fragen dieser Art werden bei Sportlern häufig verwendet, wie eng sie mit der Belastung zusammenhängen, ist aber uneinheitlich (Übersicht: doi.org/10.4085/1062-6050-0528.19).</p>
        <h3>Vorschlag für heute</h3><p>Es gibt drei mögliche Anzeichen: HRV und Ruhepuls in den letzten 7 Tagen meist schlechter als üblich (zählen zusammen nur als eines), zwei schlechte Nächte hintereinander und dein Morgen-Check. Eines allein ändert nichts, bei zweien kommt eine leichtere Einheit, bei dreien eine Pause. Viel Belastung ist kein Anzeichen, sondern eine mögliche Ursache, und zählt in der Belastungssteuerung. „Angeschlagen“ reicht für eine leichtere Einheit, „krank“ oder Schmerzen ab Stärke 4 für eine Pause. Diese Grenzen sind eine Annahme. Deine Angaben zu gestern ändern den Plan nicht, sie stehen nur als mögliche Erklärung dabei.</p><p>Training nach mehreren Erholungswerten brachte Freizeitläufern in einer kleinen Studie mehr als ein fester Plan (doi.org/10.1249/MSS.0000000000002968). Nach der HRV allein war der Vorteil klein und nicht gesichert (doi.org/10.1016/j.jsams.2021.04.012).</p>
        <h3>Ring Schlaf</h3><p>Deine letzte Nacht in Prozent deines Ziels von 8 Stunden. Ab 90 % bist du im Ziel, ab 75 % ist es etwas kurz, darunter zu kurz. Garmin-Uhren zeigen im Schnitt eher zu viel Schlaf an, einzelne Nächte können deutlich abweichen. Diese Grenzen sind Annahmen. Ein Mittagsschlaf ist nicht enthalten. Hat die Uhr die Nacht nicht oder nur zum Teil gemessen, zählt deine eigene Angabe im Morgen-Check. Wie gut du geschlafen hast, steckt im Erholungswert.</p>
        <h3>Muskeln</h3><p>Die Muskelgruppen findest du in der Analyse unter „Kraft“. Sie ändern deinen Erholungswert nicht. Jeder Satz ermüdet den Muskel, schwere Sätze mehr. Danach erholt er sich Stunde für Stunde, große Muskeln langsamer als kleine. Dein Morgen-Check zählt mit. Zu einer Kraft-Pause raten müde Muskeln nur, wenn sie vom Krafttraining oder aus deinem Morgen-Check kommen, nicht von Rad, Laufen oder Schwimmen.</p>
        <h3>Krafttraining</h3><p>Der Kalender legt Tag und Dauer fest, die offenen Krafteinheiten einer Woche werden der Reihe nach Ganzkörper A, B und C. Ist die geplante Dauer kürzer, fallen zuerst Sätze und zuletzt Übungen weg. In den letzten vier Tagen vor einem A- oder B-Wettkampf rät die App vom Krafttraining ab. Eine Quick Session unter 25 Minuten zählt nicht als Krafteinheit der Woche. Die Übungen wählt die App nach deiner Ausrüstung, Erfahrung, deinen Schwachstellen und der Zeit bis zum nächsten Hauptwettkampf: über 16 Wochen Grundlage, dann Maximalkraft, ab acht Wochen Erhalt, ab zwei Wochen Tapering, danach zwei Wochen Übergang. Alle vier Wochen wechseln einzelne Übungen. In einem KI-Plan wählt der KI-Coach die Übungen aus derselben Datenbank. Schreibst du dort weitere Infos, prüft eine zweite KI-Anfrage damit die Krafteinheiten. Erkennt sie in deinem Text starke Beschwerden, nimmt dein Server alle Übungen heraus, die diese Stelle belasten. Das sind Annahmen, keine Behandlung. Schaffst du alle Sätze bei einer Anstrengung bis 8, schlägt sie beim nächsten Mal mehr Gewicht vor, bei deutlich weniger Wiederholungen weniger. Rät die App heute von einer Steigerung ab, bleibt es beim letzten Gewicht. Sind heute viel mehr Wiederholungen geplant als zuletzt, schätzt sie ein passendes, leichteres Gewicht (Formel von Epley, ein Richtwert).</p><p>Zu den Schwerpunkten beim KI-Coach: Schweres Krafttraining verbesserte in Übersichtsarbeiten die Leistung beim Laufen (<a href="https://doi.org/10.1007/s40279-024-02018-z" target="_blank" rel="noopener noreferrer">Llanos-Lagos 2024</a>) und auf dem Rad (<a href="https://doi.org/10.1007/s00421-025-05883-2" target="_blank" rel="noopener noreferrer">Llanos-Lagos 2025</a>), am stärksten beim Laufen zusammen mit anderen Methoden wie Sprüngen. Bei 25 Langdistanz-Triathleten wurden Laufen und Radfahren ökonomischer (<a href="https://doi.org/10.1123/ijspp.2020-0170" target="_blank" rel="noopener noreferrer">Luckin-Baldwin 2021</a>). Krafttraining neben dem Schwimmen brachte dort etwa 2 bis 2,5 % (<a href="https://doi.org/10.1186/s40798-022-00410-5" target="_blank" rel="noopener noreferrer">Übersicht 2022</a>). Bei 325 Laufanfängern gab es mit angeleitetem Hüft- und Rumpftraining weniger Verletzungen (<a href="https://doi.org/10.1136/bjsports-2023-107926" target="_blank" rel="noopener noreferrer">Leppänen 2024</a>), über mehrere Studien hinweg ist ein Schutz durch Übungen aber nicht belegt (<a href="https://doi.org/10.1007/s40279-024-01993-7" target="_blank" rel="noopener noreferrer">Wu 2024</a>). Dehnen veränderte die Laufökonomie nicht (<a href="https://doi.org/10.1186/s40798-025-00859-0" target="_blank" rel="noopener noreferrer">Warneke 2025</a>). Die Belege sind meist schwach bis mittelstark.</p><p>Der Fortschritt je Übung zeigt je Tag dein schwerstes Gewicht, ohne Gewicht die längste Zeit oder die meisten Wiederholungen in einem Satz. Liegt dein letzter Wert in einem Athletik-Test unter dem Richtwert, behandelt die App das wie eine Schwachstelle und nimmt passende Übungen auf. Die Richtwerte sind grobe Annahmen für Ausdauersportler, keine Norm.</p>
        <p>Für die Muskelgruppen zählt jeder Satz: große Muskeln und der Hauptmuskel voll, Helfer halb, Dehnen gar nicht. Diese Regeln sind eine Festlegung dieser App und keine medizinische Bewertung.</p>
        <h3>Schlafziel und Vergleichswert</h3><p>Dein Ziel sind 8 Stunden. Es gilt für den Ring, das Fenster „Schlaf“ und die Bettzeit. Erholung und Trainingsvorschläge vergleichen mit deiner Gewohnheit: dem Schnitt der letzten 30 Tage, mindestens 7 und höchstens 9 Stunden. So fallen dort nur Nächte auf, die für dich ungewöhnlich sind. Die Bettzeit rechnet 30 Minuten zum Einschlafen und für Wachphasen ein und liegt meist höchstens 30 Minuten vor deiner üblichen Einschlafzeit. So kommst du in kleinen Schritten zu 8 Stunden.</p>
        <p>TRI[A]HOLIC365 Coach ist kein Medizinprodukt und stellt keine Diagnosen.</p></div>`;

// ---------- Reiter ----------
const AREAS = { week: 'Fortschritt', endurance: 'Ausdauer', strength: 'Kraft', recovery: 'Erholung' };
const views = {
  cal() { if (endless()) return calHead() + calendarView(); return head('Kalender', stand()) + banner() + calSwitch() + (S.calMode === 'season' ? seasonView() : S.calMode === 'library' ? (E ? E.view() : card('<p class="soft">Bibliothek laden …</p>', 'wide')) : calendarView()); },
  home() { return head('Übersicht', stand()) + banner() + (K ? K.topCards() : '') + checkCard() + rings() + adaptCard() + draftCard() + (R ? R.card() : '') + todayPlan() + trainCard() + tiles() + raceCard() + checkLine(); },
  stats() {
    const area = AREAS[S.stats] ? S.stats : 'week', only = (...keys) => CHARTS.filter(c => keys.includes(c.key)).map(chart).join('');
    const rows = S.data.history.slice(-S.range).reverse();
    const range = `<div class="seg" role="group" aria-label="Zeitraum">${[7, 30, 90].map(n => `<button data-range="${n}" aria-pressed="${S.range === n}">${n} Tage</button>`).join('')}</div>`;
    const table = () => card(`<details><summary>Werte als Tabelle</summary><div class="scroll" tabindex="0"><table><tr><th>Tag</th>${CHARTS.map(c => `<th>${c.label}</th>`).join('')}</tr>${rows.map(r => `<tr><td>${dayText(r.date)}</td>${CHARTS.map(c => `<td>${num(r[c.key], c.d)}</td>`).join('')}</tr>`).join('')}</table></div></details>`, 'wide');
    const show = {
      week: () => `<div id="longterm" class="wide"><div id="ltop" class="stack"><p class="soft">Wird geladen …</p></div><div id="lbody" class="lcols"></div></div>`,
      endurance: () => progressCard() + range + formCard() + only('load'),
      strength: () => muscles() + (K ? K.statsView() : card('<p class="soft">Krafttraining lässt sich gerade nicht laden. Öffne die App einmal mit Internet.</p>')),
      recovery: () => range + only('recovery', 'hrv', 'rhr', 'sleep') + habitCard() + only('check', 'weight') + table(),
    };
    return head('Analyse', stand()) + banner() + `<div class="seg four wide" role="group" aria-label="Bereich">${Object.entries(AREAS).map(([k, l]) => `<button data-stats="${k}" aria-pressed="${area === k}">${l}</button>`).join('')}</div>` + show[area]();
  },
  more() {
    const page = MORE[S.more];
    if (page) return `<header class="head sub"><button class="icon" data-more="" aria-label="Zurück zu Mehr">${icon('back')}</button><h1>${S.more === 'server' && member() ? 'Server und Geräte' : page.title}</h1></header>` + banner() + page.view();
    return head('Mehr', stand()) + banner() + (!OWN && S.data.status.ownApp ? card('<div class="stack"><div><h2>Die App hat eine neue Adresse</h2><p class="soft">Dort ist deine Anmeldung besser geschützt.</p></div><button class="btn main" data-act="move">So wechselst du</button></div>', 'wide') : '') + moreList();
  },
};
const TABS = [['home', 'Übersicht', 'home'], ['cal', 'Kalender', 'cal'], ['stats', 'Analyse', 'chart'], ['more', 'Mehr', 'more']];
// Zusätzliche Einträge in der Leiste am PC. Am Handy blendet style.css sie aus.
const SIDE = { find: () => { S.tab = 'more'; S.more = null; S.find = ''; render(); scrollTo(0, 0); $('#find')?.focus(); }, ai: () => aiSheet(S.data.calendar.find(w => w.days.some(d => d.date === S.data.today)).monday), session: () => loadKraft().then(k => k.open('session'), e => toast(e.message)), quick: () => loadKraft().then(k => k.open('quick'), e => toast(e.message)) };
const side = (key, sym, label, off = false) => `<button class="side" data-side="${key}" ${off ? 'disabled' : ''}>${icon(sym)}<span>${label}</span></button>`;

const codeSent = () => { try { const c = JSON.parse(mem.get('code')); return c && Date.now() - c.at < 600000 && c.at <= Date.now() ? c : null; } catch { return null; } };
function restart() { S.mail = $('#connect')?.mail?.value ?? S.mail; $('#connect')?.remove(); render(); } // Anmeldeseite neu zeichnen
async function loadWays() { try { const { mail, operator: who } = await api('GET', '/v1/login-options'); if (who && !S.legal) { S.legal = who; $('#legal')?.removeAttribute('hidden'); } if (mail && !S.codes && !signedIn()) { S.codes = true; const f = $('#connect'); if (!f?.pass?.value) restart(); } } catch { /* dann nur mit Passwort */ } }
const legalLink = () => `<button class="link" id="legal" data-act="legal" ${operator() ? '' : 'hidden'}>Impressum</button>`;
function startView() {
  if (S.invite) return J ? J.view() : card('<p class="soft">Einen Moment …</p>');
  if (OWN) {
    // Code per E-Mail gibt es erst, wenn der Server ihn verschicken kann. Der Schritt bleibt zehn Minuten gemerkt, weil das iPhone die App beim Wechsel zur Mail schließen kann.
    const sent = codeSent(), code = S.codes && (sent || S.way === 'code'), mail = esc(sent?.mail ?? S.mail ?? '');
    const field = `<label class="field">E-Mail-Adresse<input name="mail" type="email" autocomplete="username" autocapitalize="off" maxlength="254" value="${mail}"${code ? ' required' : ''}></label>`;
    const ways = S.codes ? `<div class="seg" role="group" aria-label="Wie möchtest du dich anmelden?"><button type="button" data-way="pass" aria-pressed="${!code}">Passwort</button><button type="button" data-way="code" aria-pressed="${!!code}">Code per E-Mail</button></div>` : '';
    const body = sent && code ? `<p>Gibt es ein Konto zu <b class="names">${mail}</b>, ist ein Code dorthin unterwegs. Er gilt zehn Minuten.</p><label class="field">Code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label><p class="error" role="alert"></p><button class="btn main">Anmelden</button><button type="button" class="link" data-way="again">Andere Adresse oder neuer Code</button>`
      : code ? `${field}<p class="error" role="alert"></p><button class="btn main">Code senden</button>`
      : `${field}<label class="field">Passwort<input name="pass" type="password" autocomplete="current-password" required></label><p class="soft small">Meldest du dich mit dem App-Passwort vom Server an, lass die E-Mail-Adresse leer.</p><p class="error" role="alert"></p><button class="btn main">Anmelden</button>`;
    return `<div style="padding:28px 4px 8px"><img src="icon.svg" alt="" width="72" height="72" style="border-radius:18px;display:block;margin-bottom:20px"><h1>${BRAND}</h1><p class="soft">Erholung und Triathlontraining mit den Daten deiner Garmin-Uhr.</p></div>
    ${S.note ? `<div class="banner info" role="status"><p>${esc(S.note)}</p></div>` : ''}
    <form class="card stack" id="connect">${ways}${body}</form>
    <p class="soft small">Das Passwort wird nicht auf diesem Gerät gespeichert. Du bleibst angemeldet, solange du die App mindestens alle 60 Tage öffnest, höchstens ein Jahr. Die App verarbeitet Gesundheitsdaten von deiner Uhr.</p><button class="link" data-act="privacy">Datenschutzhinweis lesen</button> ${legalLink()}`;
  }
  return `<div style="padding:28px 4px 8px"><img src="icon.svg" alt="" width="72" height="72" style="border-radius:18px;display:block;margin-bottom:20px"><h1>${BRAND}</h1><p class="soft">Erholung und Triathlontraining mit den Daten deiner Garmin-Uhr.</p></div>
    <form class="card stack" id="connect"><label class="field">Server-Adresse<input name="url" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="formwerk.name.workers.dev" value="${esc(S.url || '')}" required></label>
    <label class="field">Passwort<input name="pass" type="password" autocomplete="current-password" required></label><p class="error" role="alert"></p><button class="btn main">Verbinden</button></form>
    <p class="soft small">Beides bleibt nur auf diesem Gerät. Die App verarbeitet Gesundheitsdaten von deiner Uhr.</p><button class="link" data-act="privacy">Datenschutzhinweis lesen</button>`;
}
function emptyView() {
  return head('Übersicht', '') + (S.loading
    ? card('<div class="stack"><h2>Erste Daten werden geladen</h2><p class="soft">Beim ersten Mal kann das bis zu einer Minute dauern.</p></div>')
    : banner() || card('<h2>Noch keine Daten</h2>'));
}
function render() {
  if (drag) { drag.again = true; return; } // erst nach dem Loslassen, sonst verschwindet die Karte unter dem Finger
  const main = $('#main'), start = !signedIn();
  if ((start && $('#connect, #join')) || (S.consent && $('#consent'))) return; // Eingaben nicht überschreiben
  const f = document.activeElement?.id === 'find' ? document.activeElement : null, typing = f && [f.selectionStart, f.selectionEnd]; // Suche unter „Mehr“ nicht unterbrechen
  const open = [...main.querySelectorAll('details')].map(d => d.open), at = $('#weeks') && !home ? anchor() : null;
  const plain = start || S.consent;
  main.className = plain ? 'start' : 'v-' + (S.data ? S.tab : 'empty') + (!plain && endless() ? ' endless' : '');
  main.innerHTML = start ? startView() : S.consent ? J.consentView() : S.data ? views[S.tab]() : emptyView();
  main.querySelectorAll('details').forEach((d, i) => { d.open = !!open[i]; });
  if (!plain && endless()) { if (at) holdAt(at); else toToday(); calSeen(); }
  mountLong(); mountForm(); B?.mount();
  if ($('#find')) { findRows(); if (typing) { $('#find').focus({ preventScroll: true }); $('#find').setSelectionRange(typing[0], typing[1]); } }
  const nav = $('#tabs');
  nav.hidden = plain || !S.data;
  const tab = ([id, l, i]) => `<button data-tab="${id}" ${S.tab === id ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`, now = !nav.hidden && S.data.calendar?.some(w => w.days.some(d => d.date === S.data.today));
  nav.innerHTML = nav.hidden ? '' : BRAND + side('find', 'search', 'Suchen') + TABS.slice(0, 3).map(tab).join('') + '<h2 class="side">Training</h2>' + (now ? side('ai', 'star', aiBusy() ? 'KI plant …' : 'KI-Coach', aiBusy()) : '') + side('session', 'lift', 'Krafteinheit') + side('quick', 'bolt', 'Quick Session') + tab(TABS[3]);
}

// ---------- Fenster von unten ----------
let scrollPos = 0, opener = null;
function openSheet(title, html) {
  const el = $('#sheet');
  $('#toast').classList.remove('on'); // darf keine Knöpfe verdecken
  if (el.hidden) { scrollPos = scrollY; opener = document.activeElement; document.body.classList.add('locked'); document.body.style.top = -scrollPos + 'px'; }
  el.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-labelledby="st" tabindex="-1"><header><h2 id="st">${title}</h2><button class="icon" data-act="close" aria-label="Schließen">${icon('close')}</button></header><div class="body">${html}</div></div>`;
  el.hidden = false; $('#root').inert = true; if ($('#workout')) $('#workout').inert = true;
  el.firstChild.focus({ preventScroll: true });
}
function closeSheet() {
  const el = $('#sheet'); if (el.hidden) return;
  el.hidden = true; el.innerHTML = ''; $('#root').inert = !!K?.active(); if ($('#workout')) $('#workout').inert = false;
  document.body.classList.remove('locked'); document.body.style.top = ''; scrollTo(0, scrollPos);
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}
const leaveSheet = () => { if (!E?.guard() && !Z?.guard()) closeSheet(); }; // fragt nach, wenn im Baukasten oder bei den Bereichen etwas nicht gespeichert ist
let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600); }

// Sperrt den Knopf, bis der Server geantwortet hat. Fehler bleiben sichtbar, Eingaben erhalten.
async function submit(button, errorBox, work) {
  const label = button.innerHTML; button.disabled = true; button.textContent = 'Einen Moment …';
  if (errorBox) errorBox.textContent = '';
  try { await work(); return true; } catch (e) {
    const text = e.message;
    if (errorBox?.isConnected) errorBox.textContent = text; else toast(text);
    return false;
  } finally { button.disabled = false; button.innerHTML = label; }
}
const ERR = '<p class="error" role="alert"></p>';
const sheetErr = () => $('#sheet .error');

function checkSheet() {
  const c = (!checkOpen() && S.data.checkin) || { sore: {}, pain: {} };
  const radio = (name, opts, cur) => `<div class="seg">${opts.map(([v, l, a]) => `<label ${a ? `aria-label="${a}"` : ''}><input type="radio" name="${name}" value="${v}" ${String(cur) === String(v) ? 'checked' : ''}>${l}</label>`).join('')}</div>`;
  const chip = (name, label, on) => `<label class="chip"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${label}</label>`;
  const { missing, partial } = S.data.recovery, est = c.sleepEst, health = c.sick ? 'sick' : c.health || 'ok';
  const own = S.data.today === isoToday() && (['notWorn', 'notDetected'].includes(missing) || partial || est);
  const one = [1, 2, 3, 4, 5].map(n => [n, n]);
  openSheet('Morgen-Check', `<form id="check" class="stack" style="gap:22px">
    ${ASK.map(([k, label, q, low, high]) => `<fieldset><legend><b>${label}:</b> ${q}</legend>${radio('q_' + k, [1, 2, 3, 4, 5].map(n => [n, n, n === 1 ? `1, ${low}` : n === 5 ? `5, ${high}` : '']), c.scales?.[k])}<div class="row ends soft small" aria-hidden="true"><span>${low}</span><span>${high}</span></div></fieldset>`).join('')}
    ${own ? `<label class="field">Wie viele Stunden hast du geschlafen?<input name="h" type="text" inputmode="decimal" autocomplete="off" placeholder="z. B. 7,5" value="${est ? num(est.h, 1) : ''}"></label>` : ''}
    <fieldset><legend>Bist du gesund?</legend>${radio('health', [['ok', 'gesund'], ['weak', 'angeschlagen'], ['sick', 'krank']], health)}</fieldset>
    <fieldset><legend>Was war gestern und heute Nacht?</legend><p class="soft small">Nur antippen, was zutrifft.</p>${Object.entries(PAST).map(([t, l]) => `<div class="item past" role="group" aria-label="${t}"><span class="small">${t}</span><div class="chips">${Object.entries(l).map(([k, v]) => chip('past_' + k, v[0], pastDay(c, { [k]: v }).length)).join('')}</div></div>`).join('')}</fieldset>
    <fieldset><legend>Schmerzen?</legend><div class="chips">${Object.entries(SPOTS).map(([k, l]) => chip('pain_' + k, l, c.pain[k])).join('')}</div>
      ${Object.entries(SPOTS).map(([k, l]) => `<div class="item" data-painrow="${k}" role="radiogroup" aria-label="Wie stark: ${l}" ${c.pain[k] ? '' : 'hidden'}><span class="small">${l}: 1 = leicht, 5 = sehr stark</span>${radio('level_' + k, one, c.pain[k])}</div>`).join('')}</fieldset>
    <details data-sore ${Object.keys(c.sore).length || c.scales?.muscles <= 3 ? 'open' : ''}><summary>Muskelkater genauer angeben</summary><p class="soft small">0 = keiner, 5 = stark</p>${Object.entries(GROUPS).map(([k, l]) => `<div class="item" role="radiogroup" aria-label="${esc(l)}"><span class="small">${esc(l)}</span>${radio('sore_' + k, [0, 1, 2, 3, 4, 5].map(n => [n, n]), c.sore[k] || 0)}</div>`).join('')}</details>
    <label class="field">Notiz (freiwillig)<textarea name="note" rows="2" maxlength="300">${esc(c.note || '')}</textarea></label>
    <div class="foot">${ERR}<button class="btn main">Speichern</button></div></form>`);
}
const decimal = v => { const t = String(v).trim().replace(',', '.'); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
async function sendCheck(body) { const r = await api('POST', '/v1/checkin', { date: isoToday(), ...body }); take(r.summary); render(); toast('Gespeichert'); }

function enter(r, f) { // nach Anmeldung oder Einladung
  // Meldet sich jemand anderes an, verschwinden auch nicht gesendete Krafttrainings: Sie dürfen nie in ein fremdes Konto.
  const before = mem.get('device'); if (r.device && (before ? before !== r.device : !r.owner)) { K?.reset(); ['kraft_offen', 'kraft_setup', 'kraft_lauf', 'last'].forEach(k => mem.del(k)); S.data = null; }
  if (r.device) mem.set('device', r.device); mem.del('code'); S.mail = ''; S.way = null;
  S.login = true; S.invite = null; S.consent = false; S.note = ''; S.auth = true; S.run++; S.loading = false; mem.set('login', '1');
  f.remove(); S.tab = 'home'; scrollTo(0, 0); load();
}
const forms = {
  async rating(f, btn) {
    const rpe = +f.rpe.value || null, feel = +f.feel.value || null, err = f.querySelector('.error');
    if (!rpe && !feel) { err.textContent = 'Bitte tippe eine Zahl von 1 bis 10 an oder wähle, wie es dir ging.'; return; }
    if (await submit(btn, err, () => post('/v1/rating', { id: f.dataset.id, rpe, feel }))) closeSheet();
  },
  async connect(f, btn) {
    if (OWN) {
      const box = f.querySelector('.error'), mail = f.mail?.value.trim() || '';
      if (!f.pass && !f.code) { if (await submit(btn, box, () => api('POST', '/v1/login-code', { mail }))) { mem.set('code', JSON.stringify({ mail, at: Date.now() })); restart(); $('#connect [name=code]')?.focus(); } return; }
      let r; if (await submit(btn, box, async () => { r = await api('POST', '/v1/login', f.code ? { mail: codeSent()?.mail || S.mail, code: f.code.value } : mail ? { mail, password: f.pass.value } : { password: f.pass.value }); })) {
        enter(r, f);
      }
      return;
    }
    let url = f.url.value.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const box = f.querySelector('.error');
    try { url = new URL(url).origin; } catch { box.textContent = 'Diese Adresse ist nicht gültig.'; return; }
    if (!url.startsWith('https://')) { box.textContent = 'Die Adresse muss mit https:// beginnen.'; return; }
    const pass = f.pass.value;
    if (await submit(btn, box, async () => { const r = await api('GET', '/v1/ping', null, { url, pass }); if (r.app !== 'formwerk') throw new Error('Das ist nicht der Server dieser App.'); })) {
      if (S.url && S.url !== url) { S.data = null; mem.del('last'); }
      S.url = url; S.pass = pass; S.auth = true; S.run++; S.loading = false; mem.set('url', url); mem.set('pass', pass);
      f.remove(); S.tab = 'home'; scrollTo(0, 0); load();
    }
  },
  async check(f, btn) {
    const d = new FormData(f), sore = {}, pain = {}, stop = t => { sheetErr().textContent = t; };
    const miss = ASK.filter(([k]) => !d.get('q_' + k)).map(a => a[1]);
    if (miss.length) return stop(`Es fehlt noch: ${miss.join(', ')}.`);
    const scales = Object.fromEntries(ASK.map(([k]) => [k, +d.get('q_' + k)]));
    for (const [k, v] of d) if (k.startsWith('sore_') && +v) sore[k.slice(5)] = +v;
    for (const k of Object.keys(SPOTS)) {
      if (!d.has('pain_' + k)) continue;
      if (!d.get('level_' + k)) return stop(`Bitte gib an, wie stark der Schmerz ist: ${SPOTS[k]}.`);
      pain[k] = +d.get('level_' + k);
    }
    let sleepEst = null;
    if (d.get('h')?.trim()) {
      const h = decimal(d.get('h'));
      if (!(h >= 0 && h <= 16)) return stop('Bitte die Stunden als Zahl angeben, zum Beispiel 7,5.');
      sleepEst = { h, q: scales.sleep <= 2 ? 'schlecht' : scales.sleep === 3 ? 'okay' : 'gut' };
    }
    if (await submit(btn, sheetErr(), () => sendCheck({ scales, sore, pain, alc: d.has('past_alc'), past: 2, yesterday: Object.keys(PASTS).filter(k => k !== 'alc' && d.has('past_' + k)), health: d.get('health'), note: d.get('note'), sleepEst }))) closeSheet();
  },
  async goal(f, btn) {
    const d = new FormData(f), focus = Object.fromEntries(TRI.map(s => [s, Number(d.get('f_' + s).trim() || 0)]));
    if (!Object.values(focus).every(v => Number.isInteger(v) && v >= 0) || TRI.reduce((a, s) => a + focus[s], 0) !== 100) { sheetErr().textContent = 'Die Schwerpunkte müssen ganze Zahlen sein und zusammen 100 ergeben.'; return; }
    const body = { aim: d.get('aim'), time: d.get('time'), weak: d.get('weak'), strong: d.get('strong'), wishes: d.get('wishes'), style: d.get('style') || '', focus };
    if (await submit(btn, sheetErr(), async () => { const r = await api('PUT', '/v1/goal', body); take(r.summary); render(); toast('Gespeichert'); })) closeSheet();
  },
  async ai(f, btn) {
    const hours = decimal(f.hours.value);
    if (!(hours >= 0.5 && hours <= 40)) { sheetErr().textContent = 'Bitte zwischen 0,5 und 40 Stunden angeben.'; return; }
    const box = sheetErr(), note = f.elements.note.value.trim();
    if (note && !f.noteok.checked) { box.textContent = 'Bitte stimme zu, dass dein Text an Anthropic geht, oder lösche ihn.'; return; }
    btn.disabled = true; btn.textContent = 'Einen Moment …'; box.textContent = '';
    try {
      await saveShare(f);
      const r = await api('POST', '/v1/ai-draft', { monday: aiWeek, hours, focus: new FormData(f).getAll('focus'), style: f.elements.style.value, note, noteOk: !!note, async: true }, { wait: 180000 });
      if (r.running) { S.data.status.draft = { state: 'running', monday: aiWeek }; render(); if (box.isConnected) waitSheet(); watchDraft(); return; }
      if (!box.isConnected) return; // Fenster inzwischen geschlossen
      aiDraft = { ...r, monday: aiWeek }; draftSheet();
    } catch (e) {
      if (box.isConnected) box.textContent = e.message; else toast(e.message);
      btn.disabled = false; btn.textContent = 'Entwurf erstellen';
    }
  },
  async budget(f, btn) {
    const v = f.usd.value.trim(), usd = v ? decimal(v) : null;
    if (usd !== null && !(usd >= 0 && usd <= 500)) { sheetErr().textContent = 'Bitte einen Betrag angeben, zum Beispiel 5.'; return; }
    if (await submit(btn, sheetErr(), async () => { const r = await api('PUT', '/v1/settings', { aiBudget: usd }); take(r.summary); render(); toast('Gespeichert'); })) closeSheet();
  },
  async race(f, btn) {
    const d = new FormData(f), peak = d.get('peak').trim() ? decimal(d.get('peak')) : null;
    const km = d.get('km')?.trim() && needsKm(d.get('type')) ? decimal(d.get('km')) : null;
    if (km !== null && !(km >= 1 && km <= 2000)) { sheetErr().textContent = 'Bitte die Strecke in Kilometern angeben.'; return; }
    if (peak !== null && !(peak >= 1 && peak <= 40)) { sheetErr().textContent = 'Bitte zwischen 1 und 40 Stunden angeben.'; return; }
    if (!d.get('prio')) { sheetErr().textContent = 'Bitte wähle A, B oder C.'; return; }
    const body = { id: f.dataset.id || undefined, name: d.get('name'), date: d.get('date'), type: d.get('type'), km, peak, prio: d.get('prio'), main: d.get('prio') === 'A', goal: readTimes(d) };
    if (!body.goal) return;
    const back = 'back' in f.dataset;
    if (await submit(btn, sheetErr(), () => post('/v1/race', body))) { closeSheet(); if (back) R.start(S.data.season.races.find(x => x.name === body.name.trim() && x.date === body.date)?.id); }
  },
  async target(f, btn) {
    const h = decimal(f.hours.value);
    if (!(h >= 0 && h <= 60)) { sheetErr().textContent = 'Bitte zwischen 0 und 60 Stunden angeben.'; return; }
    if (await submit(btn, sheetErr(), () => post('/v1/week', { monday: f.dataset.monday, hours: h }))) closeSheet();
  },
  async plan(f, btn) {
    const d = new FormData(f), sport = d.get('sport');
    const read = k => (d.get(k).trim() ? decimal(d.get(k)) : 0);
    const min = read('min'), dist = read('dist') * (sport === 'swim' ? 1 : 1000);
    if (!(min >= 0 && min <= 1440)) { sheetErr().textContent = 'Bitte die Dauer in Minuten angeben, zum Beispiel 45.'; return; }
    if (!(dist >= 0 && dist <= 1_000_000)) { sheetErr().textContent = 'Bitte die Distanz als Zahl angeben, zum Beispiel 10,5.'; return; }
    const body = { id: f.dataset.id || undefined, date: d.get('date'), time: d.get('time'), sport, name: d.get('name'), note: d.get('note'), dur: min * 60, dist };
    if (await submit(btn, sheetErr(), () => savePlan(body))) closeSheet();
  },
  async bike(f, btn) {
    const name = f.elements.name.value.trim(), kinds = [...f.querySelectorAll('[name=kind]:checked')].map(x => x.value);
    if (!name) { f.querySelector('.error').textContent = 'Bitte einen Namen eintragen.'; return; }
    if (await submit(btn, f.querySelector('.error'), () => post('/v1/bikes', { ...(f.dataset.id ? { id: f.dataset.id } : {}), name, kinds }))) bikesSheet();
  },
  async privat(f, btn) {
    if (await submit(btn, $('#privat .error'), () => savePrivacy({ on: f.on.value === '1', ends: +f.ends.value }))) closeSheet();
  },
  async place(f, btn) {
    // „52.12345, 13.12345“ oder mit deutschem Komma „52,12345, 13,12345“
    const m = /^\s*(-?\d{1,3}[.,]\d+)\s*(?:[;,]\s*|\s)(-?\d{1,3}[.,]\d+)\s*$/.exec(f.spot.value), read = v => +v.replace(',', '.');
    if (!f.elements.name.value.trim()) { sheetErr().textContent = 'Bitte einen Namen eintragen, zum Beispiel Zuhause.'; return; }
    if (!m) { sheetErr().textContent = 'Bitte deinen Standort verwenden oder Koordinaten so eintragen: 52,12345, 13,12345.'; return; }
    if (await submit(btn, sheetErr(), () => savePrivacy({ add: { name: f.elements.name.value, lat: read(m[1]), lon: read(m[2]), r: +f.r.value } }))) privacySheet();
  },
  async ptime(f, btn) {
    const d = new FormData(f), bad = l => { sheetErr().textContent = `${l}: Bitte Stunden als Zahl angeben, zum Beispiel 1,5.`; };
    const read = k => (d.get(k).trim() ? decimal(d.get(k)) : null), time = { normal: read('normal'), max: read('max'), days: [] };
    if (Number.isNaN(time.normal) || Number.isNaN(time.max)) return bad('Woche');
    for (let i = 0; i < 7; i++) {
      const h = read('h' + i);
      if (h !== null && !(h <= 16)) return bad(DAYS[i]);
      time.days.push({ min: h === null ? null : Math.round(h * 60), rest: d.has('rest' + i), swim: d.has('swim' + i), double: d.has('double' + i) });
    }
    if (await submit(btn, sheetErr(), () => putProfile({ time }))) closeSheet();
  },
  async pperf(f, btn) {
    const perf = {};
    for (const [k, l] of PERF) {
      const v = f[k].value.trim(), pace = /^(\d{1,2}):([0-5]\d)$/.exec(v);
      perf[k] = !v ? null : isPace(k) ? (pace ? pace[1] * 60 + +pace[2] : NaN) : decimal(v);
      if (Number.isNaN(perf[k])) { sheetErr().textContent = `${l}: ${isPace(k) ? 'Bitte so angeben: 4:45.' : 'Bitte eine Zahl angeben.'}`; return; }
    }
    if (await submit(btn, sheetErr(), () => putProfile({ perf }))) closeSheet();
  },
  async pexperience(f, btn) { if (await submit(btn, sheetErr(), () => putProfile({ experience: Object.fromEntries(new FormData(f)) }))) closeSheet(); },
  async pshare(f, btn) { if (await submit(btn, sheetErr(), () => putProfile({ body: { ai: f.elements.share.checked } }))) closeSheet(); },
  async pbody(f, btn) { if (await submit(btn, sheetErr(), () => putProfile({ body: Object.fromEntries(new FormData(f)) }))) closeSheet(); },
  async presult(f, btn) {
    const d = new FormData(f), times = readTimes(d), nr = f.dataset.nr;
    if (!times) return;
    const one = { name: d.get('name'), year: d.get('year').trim(), type: d.get('kind'), times }, results = [...(S.data.profile?.results || [])];
    if (nr === '') results.push(one); else results[nr] = one;
    if (await submit(btn, sheetErr(), () => putProfile({ results }))) profileSheets.results();
  },
  async weight(f, btn) {
    const kg = decimal(f.kg.value);
    if (!(kg >= 25 && kg <= 300)) { sheetErr().textContent = 'Bitte ein Gewicht zwischen 25 und 300 kg eingeben.'; return; }
    if (await submit(btn, sheetErr(), () => saveWeight(kg))) closeSheet();
  },
};
async function saveWeight(kg) { const r = await api('POST', '/v1/weight', { date: isoToday(), kg }); take(r.summary); render(); toast(kg === null ? 'Gelöscht' : 'Gespeichert'); }

// Alles von diesem Gerät entfernen (Server bleibt unberührt). Läuft nur die Anmeldung ab (keepTheme), bleibt ein nicht gesendetes Krafttraining liegen.
function forget(keepTheme) { endPush(); Object.assign(past, { weeks: [], done: false, error: '' }); ahead = 0; formReset(); L?.reset(); B?.reset(); const theme = mem.get('theme'), device = mem.get('device'), kraft = keepTheme ? ['kraft_offen', 'kraft_setup', 'kraft_lauf'].map(k => [k, mem.get(k)]).filter(([, v]) => v) : []; S.run++; K?.reset(); E?.reset(); mem.wipe(); if (keepTheme && theme) mem.set('theme', theme); if (keepTheme && device) mem.set('device', device); N?.reset(); kraft.forEach(([k, v]) => mem.set(k, v)); exportFile = null; Object.assign(S, { url: OWN ? S.url : null, pass: null, login: false, consent: false, invite: null, note: '', data: null, tab: 'home', loading: false, offline: false, auth: true, problem: null }); applyTheme(); closeSheet(); render(); scrollTo(0, 0); if (OWN && !S.codes) loadWays(); }

const PRIVACY = `<div class="text">
  <p>TRI[A]HOLIC365 Coach ist eine private App für eine Person. Es gibt keine Werbung, keine Besucherzählung und keine Schriften oder Programme von fremden Servern.</p>
  <h3>Verantwortlich</h3><p>Du selbst. Die App wird nur privat und für dich betrieben.</p>
  <h3>Welche Daten</h3><p>Von Garmin: HRV, Ruhepuls, Schlaf, Schritte, Stress, Body Battery, Aktivitäten (auch Name, Dauer, Distanz, Höhenmeter, Puls und Leistung), Pulszonen und Gewicht. Beim Einrichten die letzten 120 Tage. Nur wenn du im Fortschritt darauf tippst, lädt und speichert dein Server auch ältere Daten, höchstens drei Kalenderjahre zurück: HRV, Ruhepuls, Schlaf, Zeiten ohne Messung und Aktivitäten. Aus TrainingPeaks, wenn du Dateien davon auswählst: Trainings mit Name, Sportart, Dauer, Distanz, Durchschnittspuls, Durchschnittsleistung beim Rad und Zeit je Pulszone sowie Ruhepuls, HRV, Schlaf und Gewicht. Die Dateien liest die App auf deinem Gerät, Beschreibungen und Kommentare verlassen es nicht. Diese Daten kannst du unter „Mehr“ getrennt löschen. Aus der Originaldatei einer Einheit speichert dein Server den Verlauf von Puls, Tempo, Watt und Trittfrequenz, die Runden, beim Schwimmen im Becken jede Bahn mit Zeit, Zügen und Schwimmstil, die Kalorien, deine Angaben am Gerät zu Anstrengung und Befinden und deine Strecke (GPS) mit Höhe, etwa alle zehn Sekunden einen Punkt. Die Datei selbst verwirft er. Bereiche um Start, Ziel und deine privaten Orte speichert er in der Strecke nicht, auch keine Höhe dort, solange du das so eingestellt hast. Die Mitte deiner privaten Orte speichert er, um sie ausblenden zu können. Strecken kannst du unter „Mehr“ ganz abschalten, dann werden sie gelöscht. Von dir: Morgen-Check (Energie, Schlaf, Muskeln, Stress, Lust, Gesundheit, Schmerzen, Muskelkater, Notiz und Angaben zu Vortag und Nacht: Alkohol, Koffein, spätes Essen, langer Arbeitstag, Reise, Mittagsschlaf, Reboots, Wärme, Störungen, in älteren Einträgen auch zu wenig gegessen oder getrunken und Entspannung), wie anstrengend eine Einheit war und wie es dir dabei ging, die Namen deiner Räder und welches du gefahren bist, Gewicht, Ziele, geplante Einheiten (mit Titel, Notiz, Uhrzeit und Ablauf), deine Trainingsbibliothek, Wettkämpfe mit Sportart, Strecke, Schwerpunkten und Zielzeiten und Wochenziele. Dein Trainingsziel mit Schwerpunkten und Wünschen. Dein Athletenprofil, soweit du es ausfüllst: Trainingszeit, Erfahrung, Ergebnisse, Leistungswerte (FTP, Schwellen, CSS, Maximal- und Ruhepuls), eigene Trainingsbereiche mit Namen und Grenzen, Geburtsjahr, Größe, Krafterfahrung und Ergänzungen zum Krafttraining. Aus dem Krafttraining: jede Einheit mit Übungen, Sätzen, Wiederholungen, Gewichten, Dauer, Anstrengung und Notiz, deine Ausrüstung, Trainingstage, Erfahrung und schwächste Disziplin, getauschte Übungen, eingetragene Gewichte und, wenn du sie angibst, körperliche Schwachstellen und Ergebnisse der Athletik-Tests. Übungen, die die KI vorgeschlagen hat und die du aufgenommen hast. Schwerpunkte und dein Text zu Beschwerden und Ergänzungen im Krafttraining für den KI-Plan stehen nur im Entwurf und verschwinden mit ihm. In geplanten Krafteinheiten, nicht in der Bibliothek, kann ein kurzer Grund für eine Übung stehen bleiben, der deine Beschwerden erwähnt. Dasselbe gilt für Daten, die du aus der Athletik-App übernimmst. Aus einer verbundenen Trainings-App: Krafteinheiten. Das sind überwiegend Gesundheitsdaten, sie sind besonders geschützt (Art. 9 DSGVO).</p>
  <h3>Wofür</h3><p>Nur um dir Erholung, Belastung und eine Trainingsempfehlung anzuzeigen und dir bei schlechter Erholung oder zu hoher Belastung eine leichtere Einheit vorzuschlagen. Dafür rechnet er jeden Tag eine persönliche Belastungsgrenze aus, sie wird nicht gespeichert. Dazu vergleicht er dein Training mit dem Plan, zeigt deinen Formverlauf, deinen Fortschritt über Wochen, Monate und Jahre und wie du nach bestimmten Angaben zum Vortag schläfst. Das rechnet dein eigener Server. Passt du eine Einheit an, speichert er dazu das Original, das Datum und den Grund. Grundlage ist deine Einwilligung. Du kannst sie jederzeit widerrufen, indem du alles löschst und den Garmin-Schlüssel entfernst.</p>
  <h3>KI-Trainingsplan</h3><p>Rechtsgrundlage ist deine Einwilligung. Nur wenn du auf „Entwurf erstellen“ tippst, schickt dein Server diese Angaben an Anthropic (USA): Ziel, Zielzeit, Trainingskonzept, Schwerpunkte, Wünsche, Sportart, Distanz und Datum des Wettkampfs, Trainingsphase, Wochenstunden sowie Anzahl, Dauer und Distanz deiner Einheiten der letzten vier Wochen und der laufenden Woche. Dazu Tag, Sportart, Dauer und Distanz der Einheiten, die du in dieser Woche selbst geplant hast, ohne Titel, Uhrzeit und Notiz. Aus deinem Athletenprofil nur: Zeiten je Wochentag, Ruhe- und Schwimmtage, Obergrenze. Fürs Krafttraining: deine angetippten Schwerpunkte, Krafterfahrung, Anzahl pro Woche, Tage mit Studio, zu Hause oder ohne Krafttraining, Geräte, Trainingsphase und die Liste der möglichen Übungen, auch von der KI vorgeschlagene, die du aufgenommen hast. Stimmst du unter „Krafttraining“ oder beim KI-Plan zu, gehen außerdem deine Schwachstellen (auch solche aus den Athletik-Tests, ohne die Ergebnisse), deine schwächste Disziplin und deine gespeicherten Ergänzungen mit, auch beim automatischen Weiterplanen. Das können Gesundheitsdaten sein. Die Zustimmung gilt, bis du sie dort ausschaltest, dein Server speichert dazu den Tag. Schreibst du im selben Fenster weitere Infos zum Krafttraining, zum Beispiel Wünsche oder Beschwerden, und stimmst dort zu, geht dein Text so, wie du ihn eintippst, zusammen mit den Schwerpunkten und den geplanten Krafteinheiten in einer zweiten Anfrage an Anthropic, ohne Ziel und Tage. Angaben zu Beschwerden sind Gesundheitsdaten, du wirst jedes Mal neu gefragt. Keine Messwerte wie HRV, Puls, Schlaf oder Gewicht, nichts aus dem Morgen-Check, nicht wie anstrengend eine Einheit war oder wie es dir dabei ging, nichts aus der Trainingsanalyse, nichts aus der Trainingsbibliothek, keine Strecken und privaten Orte, keine Räder, keine trainierten Einheiten und Gewichte aus dem Krafttraining, keine Belastungsgrenze, keine Gründe für angepasste Einheiten, keine Leistungswerte, keine eigenen Trainingsbereiche, kein Name und sonst nichts aus dem Profil. Deine Watt, dein Tempo und deinen Puls zu jeder Zone rechnet dein eigener Server aus. Beim Plan bis zum Rennen tippst du einmal auf „Plan erstellen“. Dein Server schickt dann für jede der nächsten Wochen, meist vier, eine Anfrage mit denselben Angaben, auch wenn die App geschlossen ist. Die Wochen danach plant er nur von selbst, wenn du „Automatisch weiterplanen“ einschaltest. Das kannst du unter „KI-Coach“ jederzeit wieder ausschalten. Gibst du unter „Etwas ist anders“ an, dass du krank warst, frei hast oder weniger Zeit, bleibt das auf deinem Server, bis es nicht mehr gebraucht wird. Anthropic bekommt nur die daraus berechneten Stunden und Tage und ob du nach einer Pause wieder einsteigst, nie den Grund. Spätere Wochen gehen als Sammelauftrag an Anthropic. Dein Server löscht ihn dort, sobald die Antwort da ist. Holt er sie nicht mehr ab, liegt sie dort bis zu 29 Tage. Dazu kommt, was die KI für die Wochen davor geplant hat (Sportart, Titel, Dauer). Schreibst du dort weitere Infos zum Krafttraining und stimmst zu, geht dein Text für jede dieser Wochen in einer zweiten Anfrage mit, wie beim Wochenplan. Dein Server löscht ihn, sobald diese Wochen geplant sind, du den Plan übernimmst oder verwirfst, spätestens am Renntag. Du kannst den Plan jederzeit anhalten. Der letzte Entwurf bleibt auf dem Server, bis du ihn übernimmst, verwirfst oder die Woche vorbei ist, ein Plan bis zum Rennen längstens bis zum Renntag. Dazu je Monat die geschätzten KI-Kosten, höchstens 24 Monate. Anthropic bewahrt Anfragen und Antworten nach eigenen Regeln für eine begrenzte Zeit auf.</p>
  <h3>Wo</h3><ul><li>Datenbank: Cloudflare, Speicherort auf die EU festgelegt.</li><li>Auf deinem Gerät: die zuletzt geladenen Werte, ein laufendes Krafttraining und Krafteinheiten, die noch auf Netz warten (auch wenn deine Anmeldung abläuft, damit nichts verloren geht), ${OWN ? 'und ein Anmeldeschlüssel (technisch notwendiges Cookie, nur für diesen Server). Das Passwort wird nicht gespeichert' : 'die Server-Adresse und das Passwort'}.</li><li>Auf dem Server zur Anmeldung: je Gerät eine Prüfsumme des Schlüssels mit den Zeiten von Anmeldung und letzter Nutzung. Nach falschen Passwörtern für kurze Zeit eine Prüfsumme davon, um Ausprobieren zu bremsen.</li><li>Die App-Dateien liegen bei ${OWN ? 'Cloudflare' : 'GitHub'}. Dort stehen keine Gesundheitsdaten.</li></ul>
  <h3>Konto</h3><p>Nur wenn du sie unter „Konto und Anmeldung“ hinterlegst: deine E-Mail-Adresse, ob sie bestätigt ist, und dein eigenes Passwort, aber nur als Prüfsumme, aus der es sich nicht zurückrechnen lässt. Zweck ist nur deine Anmeldung. Sie liegen getrennt von deinen Gesundheitsdaten in einem eigenen Speicher in der EU. Meldest du dich mit einem Code an, verschickt ihn Cloudflare per E-Mail an dich. In der E-Mail stehen nie Gesundheitswerte. Vom Code speichert der Server nur eine Prüfsumme, er gilt zehn Minuten. Bis zum nächsten Tag bleibt gespeichert, wann Codes verschickt wurden, nach falschen Passwörtern für etwa eine Stunde deren Zeitpunkt. Gegen Ausprobieren zählt der Server beim Anmelden für etwa zehn Minuten die Versuche je IP-Adresse, nur im Arbeitsspeicher. Auf deinem Gerät merkt sich die App die Adresse, solange sie auf den Code wartet, und eine Kennung deines Kontos, damit keine Werte in ein anderes Konto geraten.</p>
  <h3>Mitteilungen</h3><p>Nur wenn du sie auf einem Gerät einschaltest. Rechtsgrundlage ist deine Einwilligung, du kannst sie dort jederzeit wieder ausschalten. Dein Server speichert dafür je Gerät die Adresse beim Mitteilungsdienst mit zwei Schlüsseln, deine Auswahl, die Uhrzeiten, wann du es eingeschaltet hast und den Tag der letzten Mitteilung. Verschickt wird über den Dienst deines Geräts: Apple, Google, Mozilla oder Microsoft, alle mit Sitz in den USA. Der Text ist verschlüsselt, nur dein Gerät kann ihn lesen. Der Dienst sieht, dass und wann eine Mitteilung kommt, von welchem Server und an welches Gerät. Im Text stehen Name und Dauer deiner heutigen Einheiten, dass der Morgen-Check offen ist oder was der KI-Coach macht, nie Gesundheitswerte. Er erscheint auch auf dem Sperrbildschirm. Beim Abmelden dieses Geräts wird die Adresse gelöscht.</p>
  <h3>Bild teilen</h3><p>Das Bild einer Einheit und ein Foto dafür verarbeitet nur dein Gerät, sie werden nicht hochgeladen und nicht gespeichert. Kopierst du es, liegt es in der Zwischenablage deines Geräts. Erst wenn du es teilst oder irgendwo einfügst, bekommt die gewählte App das Bild, zum Beispiel Instagram (Meta). Dort gelten deren Regeln. Puls und Kalorien sind anfangs nicht auf dem Bild, Start, Ziel und private Orte fehlen so wie in deiner Strecke.</p>
  <h3>Notizen der KI</h3><p>Übernimmst du einen Entwurf, speichert dein Server die Beschreibung der Woche als Notiz im Kalender, höchstens für 104 Wochen. Die Begründung zum Krafttraining darin kann deine Beschwerden erwähnen, wenn du welche angegeben hast. An die KI gehen die Notizen nicht. Du kannst jede Notiz dort entfernen.</p>
  <h3>BikeFit Lab</h3><p>Videos, Fotos und das Bild der Live-Kamera wertet nur dein Gerät aus. Sie werden nicht hochgeladen, nicht an eine KI im Internet geschickt und nicht gespeichert. Dasselbe gilt für die Gelenkpunkte und den Umriss deines Körpers. Sie sind weg, sobald du eine neue Messung beginnst oder die App schließt.</p><p>Die Live-Kamera startet nur, wenn du sie antippst und dein Gerät es erlaubt. Sie geht aus, sobald du die Seite verlässt. Ton nimmt sie nie auf. Eine Aufnahme damit bleibt im Arbeitsspeicher.</p><p>Nur wenn du im BikeFit Lab zustimmst, speichert dein Server in der EU: Winkel und Trittfrequenz einer Messung, von vorn und hinten auch die Lage der Knie, die Bewegung von Hüfte und Schultern, die Breite der Ellenbogen und die Körperfläche, mit Datum, Blickrichtung, Rad, Griffposition, Anstrengung, Ziel und deiner Notiz, dazu Radmaße, Beinlänge und Werte der Beweglichkeitstests. Zweck ist nur der Vergleich deiner Messungen. Die Werte bleiben, bis du sie löschst, stehen im Export und werden mit „Alles löschen“ entfernt. Deine Zustimmung beendest du unter „BikeFit Lab“, „Frühere Messungen“, dann werden sie sofort gelöscht. An die KI gehen sie nie.</p><p>Das Programm für die Erkennung kommt vom selben Server wie die App und bleibt danach auf deinem Gerät. Nimmst du das Video in der App auf, kann dein Gerät es je nach Einstellung zusätzlich in deiner Fotomediathek ablegen. Sind andere Menschen im Bild, frag sie vorher.</p>
  <h3>Wer etwas sieht</h3><p>${OWN ? 'Cloudflare betreibt den Server und liefert die App aus. Cloudflare sieht beim Aufruf technisch bedingt deine IP-Adresse und sitzt in den USA.' : 'Cloudflare betreibt den Server, GitHub liefert die App aus. Beide sehen beim Aufruf technisch bedingt deine IP-Adresse. Beide Firmen sitzen in den USA.'} Anfragen können kurz über Server außerhalb der EU laufen, auch wenn die Datenbank in der EU liegt. Garmin sieht, dass deine Daten abgerufen werden. Anthropic bekommt nur die oben genannten Angaben zum KI-Plan, der Mitteilungsdienst nur das unter „Mitteilungen“ Genannte. Sonst bekommt niemand etwas.</p>
  <h3>Wie lange</h3><p>Bis du löschst, auch die Trainingsbibliothek. Krafteinheiten, Ergebnisse der Athletik-Tests, geplante Einheiten, Wochenziele und deine Angaben zu Anstrengung, Befinden und gefahrenem Rad werden nach 400 Tagen von selbst gelöscht, Verläufe und Strecken nach etwa vier Monaten. Anstrengung und Befinden von Garmin bleiben, bis du alles löschst. Eine Anmeldung endet 60 Tage nach der letzten Nutzung, spätestens nach einem Jahr. Nach „Alles löschen“ kann Cloudflare technische Sicherungen noch bis zu 30 Tage aufbewahren.</p>
  <h3>Deine Rechte</h3><p>Du kannst deine Daten ansehen, berichtigen, als Datei mitnehmen und löschen: unter „Mehr“ mit „Daten exportieren“ und „Alles löschen“. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.</p>
  <h3>Kein Medizinprodukt</h3><p>Die App stellt keine Diagnosen und ersetzt keinen Arztbesuch.</p></div>`;

// Mit Betreiber: andere Verantwortung, eigener Abschnitt zu Einladung und Zugang, „der Server“ statt „dein Server“.
function privacyText() {
  const o = operator(), change = (t, a, b) => t.replace(a, () => b); if (!o) return PRIVACY;
  const own = [['eigener Server', 'Server'], ['Dein Server', 'Der Server'], ['dein Server', 'der Server'], ['deinem Server', 'dem Server'], ['deinen Server', 'den Server']].reduce((t, [a, b]) => t.replaceAll(a, b), PRIVACY);
  return [
    ['TRI[A]HOLIC365 Coach ist eine private App für eine Person. Es', 'Den TRI[A]HOLIC365 Coach kann nur nutzen, wer eingeladen wurde. Es'],
    ['<p>Du selbst. Die App wird nur privat und für dich betrieben.</p>', `<p class="names">${esc(o.name)}, ${esc(o.address)}. E-Mail: ${esc(o.mail)}</p>`],
    ['<h3>Mitteilungen</h3>', `<h3>Einladung und Zugang</h3><p>Für die Einladung speichert der Server deine E-Mail-Adresse, ob du den KI-Coach nutzen darfst und wann die Einladung verschickt wurde. Nimmst du sie nicht an, wird sie nach sieben Tagen gelöscht. Garmin lässt sich für eingeladene Konten noch nicht verbinden. Alles, was hier zu Garmin steht, betrifft dich deshalb noch nicht. Die E-Mail verschickt Cloudflare. Mit deinem Konto speichert er, wann du welcher Einwilligung zugestimmt hast, und wie viele einzelne KI-Wochen du im Monat schon genutzt hast. Die KI-Kosten aller Eingeladenen zählt er als eine Summe im Monat, ohne Namen.</p><p>${esc(o.name)} sieht in der App deine E-Mail-Adresse, seit wann es dein Konto gibt und ob es Plus hat, aber keine Trainings- und Gesundheitsdaten. Weil der Server dort verwaltet wird, ist ein technischer Zugriff darauf möglich.</p><h3>Deine Einwilligungen</h3><p>Rechtsgrundlage für deine Trainings- und Gesundheitsdaten ist deine ausdrückliche Einwilligung (Art. 6 Abs. 1 Buchst. a und Art. 9 Abs. 2 Buchst. a DSGVO). Sie ist freiwillig. Ohne sie kann die App nicht für dich arbeiten. Du beendest sie, indem du unter „Mehr“ dein Konto löschst. Der KI-Coach braucht eine eigene Zustimmung, die du unter „Mehr“, „KI-Coach“ jederzeit ausschalten kannst. Ohne sie geht nichts an Anthropic. Ein Widerruf gilt ab dann, was vorher geschah, bleibt rechtmäßig. Konten gibt es erst ab 18 Jahren.</p><h3>Mitteilungen</h3>`],
    ['Du kannst sie jederzeit widerrufen, indem du alles löschst und den Garmin-Schlüssel entfernst.', 'Du kannst sie jederzeit widerrufen, indem du dein Konto löschst.'],
    ['mit „Daten exportieren“ und „Alles löschen“. Außerdem', `mit „Daten exportieren“ und „Konto löschen“. Du kannst auch verlangen, dass die Verarbeitung eingeschränkt wird. Schreib dafür an ${esc(o.mail)}. Außerdem`],
    ['<h3>Wie lange</h3><p>Bis du löschst,', '<h3>Wie lange</h3><p>Bis du löschst oder dein Konto endet,'],
  ].reduce((t, [a, b]) => change(t, a, b), own);
}
let exportFile = null;
const lossNote = () => (unsent() || mem.get('kraft_lauf') ? '<p class="banner">Auf diesem Gerät liegt noch ein Krafttraining, das nicht gesendet ist. Öffne vorher einmal die Übersicht mit Internet, sonst geht es verloren.</p>' : '');
const actions = {
  close: leaveSheet, reload: () => load(true), check: checkSheet, reconnect: () => { S.pass = null; render(); },
  why() {
    const r = S.data.recovery, b = S.data.bodyBattery;
    const parts = r.parts.map(p => `<div class="item"><div class="row"><h3>${esc(p.label)}</h3><span class="soft small">${p.points} Punkte, zählt ${p.weight} %</span></div>${bar(p.points)}<p class="small">${esc(p.text)}</p></div>`).join('');
    const v = b.curve.map(p => p[1]);
    const curve = v.length > 1 ? `<svg class="spark" style="width:100%;height:60px" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">${pieces(v, i => 2 + i * 296 / (v.length - 1), n => 57 - n * 0.54)}</svg>` : '';
    const c = trained(r), now = c ? `<div class="item"><h3>Nach deinem Training</h3><p class="small">Heute Morgen lag deine Erholung bei <b>${r.score}</b>. Dein Training von heute hat eine Belastung von ${num(c.load)}, dafür zieht die App ${num(c.minus)} % ab. Jetzt sind es <b>${c.score}</b>.</p><p class="soft small">Das ist eine Schätzung. Schritte, Stress und Alltag zählen nicht. Dein Bereich für die Belastung und die Vorschläge richten sich weiter nach dem Wert von heute Morgen. Morgen früh rechnet die App mit der neuen Nacht.</p></div>` : '';
    openSheet('Warum?', `${now}${r.text || !parts ? `<p>${esc(r.text || r.title)}</p>` : ''}${parts ? `${c ? `<h3>Dein Wert von heute Morgen: ${r.score}</h3>` : ''}<p class="soft small">Der stärkste Einfluss steht oben.</p>${parts}` : ''}
      ${b.high !== null || curve ? `<div class="item"><div class="row"><h3>Body Battery</h3><span class="soft small">hoch ${num(b.high)}, tief ${num(b.low)}</span></div>${curve}<p class="soft small">Nur zur Info. Sie zählt nicht zur Erholung.</p></div>` : ''}`);
  },
  tpimport: () => loadImport().then(m => m.open(), e => toast(e.message)),
  // Alles zum Schlaf, seit 1.23 als Fenster statt als eigener Punkt in der Leiste.
  sleep() {
    const s = S.data.sleep, b = s.bedtime, item = html => `<div class="item">${html}</div>`;
    const why = { notSynced: 'Die letzte Nacht ist noch nicht da. Öffne kurz Garmin Connect.', notWorn: 'Die Uhr wurde nachts nicht getragen.', notDetected: 'Die Uhr hat keinen Schlaf erkannt.' }[s.missing];
    const parts = [['Tief', s.deep, '--deep'], ['Leicht', s.light, '--light'], ['REM', s.rem, '--rem'], ['Wach', s.awake, '--awake']].filter(p => p[1] > 0);
    const zone = s.local ? 'UTC' : tz(), have = s.ring ? s.ring.sec : s.total, pct = s.ring ? s.ring.pct : s.share, diff = have ? have - s.need : null;
    const night = s.total ? `<div class="stack"><div class="row"><h3>Letzte Nacht</h3>${s.score ? `<span class="pill">Garmin-Wert ${num(s.score)}</span>` : ''}</div>
      <div><p class="big">${dur(s.total)} h</p>${s.start && s.end ? `<p class="soft small">${clock(s.start, zone)} bis ${clock(s.end, zone)} Uhr</p>` : ''}</div>
      ${s.partial ? `<p class="banner">Die Uhr hat nur einen Teil der Nacht gemessen. ${s.ring?.own ? 'Deshalb zählt deine eigene Angabe.' : 'Der Schlaf zählt heute nicht mit.'}</p>` : ''}
      ${parts.length ? `<div class="phases" aria-hidden="true">${parts.map(p => `<i style="flex:${p[1]};background:var(${p[2]})"></i>`).join('')}</div>${parts.map(p => `<div class="row"><span><i class="key" style="background:var(${p[2]})"></i>${p[0]}</span><span class="soft">${dur(p[1])} h</span></div>`).join('')}` : ''}</div>`
      : `<div class="stack"><h3>Letzte Nacht</h3><p class="soft">${why || 'Noch keine Nacht gemessen.'}</p>${['notWorn', 'notDetected'].includes(s.missing) ? '<button class="btn" data-act="check">Schlaf selbst angeben</button>' : ''}</div>`;
    openSheet('Schlaf', item(night)
      + item(`<div class="row"><h3>Dein Ziel</h3><span>${dur(s.need)} h</span></div>${have ? `${bar(pct)}<p class="soft small">${diff >= -300 ? 'Ziel erreicht.' : `${pct >= 90 ? 'Im Zielbereich, ' : ''}${dur(-diff)} h unter 8 Stunden.`}${s.ring?.own ? ' Gerechnet mit deiner eigenen Angabe.' : ''} Mittagsschlaf ist nicht enthalten.</p>` : ''}${s.avg7 ? `<div class="row"><span>Schnitt der letzten 7 Nächte</span><b>${dur(s.avg7.sec)} h</b></div>${s.avg7.n < 7 ? `<p class="soft small">Aus ${s.avg7.n} gemessenen Nächten.</p>` : ''}` : ''}`)
      + item(b ? `<div class="row"><h3>Heute ins Bett bis</h3><b>${b.bed} Uhr</b></div><p class="soft small">Du wachst ${b.weekend ? 'am Wochenende' : 'an Werktagen'} meist um ${b.wake} Uhr auf.${b.full ? ` Für volle 8 Stunden wäre es ${b.full} Uhr. Der Vorschlag geht in kleinen Schritten dorthin.` : ''}</p>` : '<h3>Heute ins Bett bis</h3><p class="soft small">Diese Empfehlung gibt es ab 5 gemessenen Nächten.</p>')
      + chart(CHARTS[3]));
  },
  load() {
    const l = S.data.load, g = l.guide, row = (label, value, sub = '') => `<div class="item"><div class="row"><span>${label}</span><b>${value}</b></div>${sub ? `<p class="soft small">${sub}</p>` : ''}</div>`;
    const about = t => (t < 90 ? `${t} Minuten` : `${dur(t * 60)} h`);
    const why = g && { sick: 'Du warst gerade noch krank gemeldet. Zwei Tage lang gilt deshalb die Grenze für etwa 45 lockere Minuten.', day: 'Es gibt heute keinen Grund, sie zu senken. Sie liegt 10 % über deinem härtesten Tag der letzten 30 Tage.', light: 'Heute gibt es Anzeichen für schlechte Erholung. Deshalb gilt etwa die Hälfte eines üblichen Trainingstags.', rest: 'Heute gibt es mehrere Anzeichen für schlechte Erholung. Deshalb ist nur sehr lockere Bewegung drin.', red: 'Deine Erholung ist heute rot. Deshalb gilt so viel wie an deinen leichteren Trainingstagen.', stop: 'Du hast dich krank gemeldet oder starke Schmerzen angegeben. Heute zählt nur Erholung.',
      race: 'Am Wettkampftag gibt es keine Grenze.', data: `Für eine Grenze braucht die App 28 Tage Daten. Es ${g.wait === 1 ? 'fehlt noch 1 Tag' : `fehlen noch ${g.wait} Tage`}.`, little: 'Für eine Grenze gab es in den letzten vier Wochen zu wenige Trainingstage.' }[g.why];
    const w = g?.week, days = w?.pairs?.map(d => `${dayText(new Date(Date.parse(d + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), { weekday: 'long' })} und ${dayText(d, { weekday: 'long' })}`) || [];
    const weekBox = !w ? '' : `<h3>Diese Woche, nur zum Vergleich</h3>${row('Bisher', `${num(w.done)} %`, `Im Vergleich zu deiner üblichen Woche${w.back ? ' vor der Pause' : ''}: dem Schnitt der drei stärksten von vier Wochen.`)}${row('Mit deinem Plan, geschätzt', `${num(w.plan)} %`, w.state === 'ok' ? '' : w.back ? 'Das ist viel für den Wiedereinstieg. Steigere dich lieber langsam.' : 'Das ist mehr als üblich. Achte besonders auf deine Erholung.')}<p class="soft small">Die Woche ändert deine Grenze nicht. Die richtet sich nach deinem Körper.</p>${days.length ? `<p class="banner info">Intensiv an zwei Tagen hintereinander: ${days.join(', ')}. Ein lockerer Tag dazwischen gibt dir mehr Zeit zur Erholung.</p>` : ''}`;
    openSheet('Belastung', `<div class="stack"><h3>Heute</h3>${row('Bisher', num(l.today))}${g?.limit && g.range ? row('Bereich für heute', g.range.lo ? `${num(g.range.lo)} bis ${num(g.range.hi)}` : `bis ${num(g.range.hi)}`, g.range.lo ? { green: 'Du bist gut erholt: vom mittleren bis zum harten Trainingstag passt alles.', yellow: 'Du bist teilweise erholt: Ein üblicher Trainingstag passt gut.' }[g.range.color] : 'Heute ist nur nach oben begrenzt. Weniger ist immer in Ordnung.') : ''}${g?.limit ? row('Grenze für heute', num(g.limit), why) : why ? `<p>${why}</p>` : ''}
      ${g?.plan !== null && g?.plan !== undefined ? row('Mit deinem Plan, geschätzt', num(g.plan), [g.state === 'over' ? `Das ist etwa so viel zu viel wie ${about(Math.max(5, g.over))} lockeres Training.` : g.state === 'close' ? 'Das reicht knapp an deine Grenze heran.' : g.state === 'ok' ? 'Das passt zu deiner Erholung.' : '', g.unknown ? 'Eine Einheit ohne Dauer ist nicht mitgezählt.' : ''].filter(Boolean).join(' ')) : ''}
      ${g?.limit ? (g.left ? row('Bis zur Grenze', `etwa ${about(g.left)} locker`) : '<p>Heute ist deine Grenze erreicht.</p>') : ''}
      ${weekBox}
      ${g?.limit ? '<p class="soft small">Die Skala für heute staucht hohe Werte: Von 80 auf 90 ist es viel mehr Training als von 20 auf 30.</p><p class="soft small">Bereich und Grenze sind eine Orientierung aus deinen eigenen Werten und kein Ziel. Sie schützen nicht sicher vor Verletzungen oder Übertraining.</p>' : ''}
      <button class="btn" data-area="endurance">Verlauf in der Analyse</button></div>`);
  },
  weight() {
    const w = S.data.weight.latest, today = w?.manual && w.date === isoToday();
    openSheet('Gewicht heute', `<form id="weight" class="stack"><label class="field">Gewicht in kg<input name="kg" type="text" inputmode="decimal" autocomplete="off" placeholder="z. B. 80,5" value="${today ? num(w.kg, 1) : ''}"></label>${ERR}<button class="btn main">Speichern</button>${today ? '<button type="button" class="btn" data-act="weightdel">Eintrag löschen</button>' : ''}</form>`);
  },
  weightdel: async b => { if (await submit(b, sheetErr(), () => saveWeight(null))) closeSheet(); },
  plandel: async b => { if (await submit(b, sheetErr(), () => savePlan({ delete: b.dataset.id }, 'Gelöscht'))) closeSheet(); },
  formagain: () => { formReset(); render(); },
  bikes: bikesSheet, bikenew: () => bikeSheet(), bikeedit: b => bikeSheet((S.data.bikes || []).find(x => x.id === b.dataset.id)),
  bikedel: async b => { if (await submit(b, sheetErr(), () => post('/v1/bikes', { delete: b.form.dataset.id }, 'Gelöscht'))) bikesSheet(); },
  privat: privacySheet,
  placenew: () => openSheet('Privater Ort', `<form id="place" class="stack">${field('name', 'Name', '', { hint: 'Zum Beispiel Zuhause' })}<button type="button" class="btn" data-act="locate">Meinen Standort verwenden</button>${field('spot', 'Koordinaten', '', { hint: 'Oder aus einer Karten-App kopieren: 52,12345, 13,12345' })}${pick('r', 'Umkreis', RADII, 400)}<p class="soft small">Der Ort liegt nur in deiner Datenbank. Kein Kartendienst erfährt davon.</p>${ERR}<button class="btn main">Speichern</button></form>`),
  placedel: async b => { if (await submit(b, null, () => savePrivacy({ remove: b.dataset.id }))) privacySheet(); },
  locate: b => submit(b, sheetErr(), () => new Promise((ok, no) => {
    if (!navigator.geolocation) { no(new Error('Dieses Gerät kennt seinen Standort nicht.')); return; }
    navigator.geolocation.getCurrentPosition(p => { const f = $('#place'); if (f) f.spot.value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`; ok(); },
      e => no(new Error(e.code === 1 ? 'Der Standort ist nicht erlaubt. Du kannst ihn in den Einstellungen des Browsers erlauben oder die Koordinaten eintragen.' : 'Der Standort war nicht zu finden. Bitte noch einmal versuchen.')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  })),
  pair: async b => { const apart = !!b.dataset.apart; if (await submit(b, b.closest('.box').querySelector('.error'), () => post('/v1/pair', { log: b.dataset.id, apart }, apart ? 'Getrennt' : 'Zusammengefügt'))) closeSheet(); },
  ratingdel: async b => { if (await submit(b, sheetErr(), () => post('/v1/rating', { id: b.form.dataset.id, rpe: null, feel: null }, 'Gelöscht'))) closeSheet(); },
  race: () => raceSheet(),
  goal: goalSheet,
  aishow: b => submit(b, null, async () => { const { draft } = await api('GET', '/v1/ai-draft'); if (draft) showDraft(draft); else { S.data.status.draft = null; render(); toast('Es gibt keinen Entwurf mehr.'); } }),
  aidiscard: b => submit(b, sheetErr(), async () => { const r = await api('POST', '/v1/ai-discard', {}); aiDraft = null; if (r.summary) take(r.summary); render(); closeSheet(); }),
  budget: () => { const v = S.data.settings.aiBudget; openSheet('KI-Kosten begrenzen', `<form id="budget" class="stack"><p>Ist die Grenze erreicht, erstellt dein Server bis zum Monatsende keine neuen Entwürfe. Der letzte Entwurf kann die Grenze um wenige Cent überschreiten.</p>${field('usd', 'Höchstens im Monat (US-Dollar)', v === null || v === undefined ? '' : num(v, 2), { mode: 'decimal', hint: 'Leer lassen für keine Grenze' })}<p class="soft small">Die Kosten sind eine Schätzung ohne Steuern. Genau siehst du sie auf platform.claude.com. Dort kannst du auch ein festes Limit setzen.</p>${save()}</form>`); },
  aiclearask: () => {
    const { n, from, to } = S.data.status.aiPlan, day = d => dayText(d, { weekday: 'short', day: 'numeric', month: 'long' });
    openSheet('KI-Plan entfernen?', `<p>${n === 1 ? `Eine offene Einheit der KI am ${day(from)} wird gelöscht.` : `${n} offene Einheiten der KI ${from === to ? `am ${day(from)}` : `von ${day(from)} bis ${day(to)}`} werden gelöscht.`} Das gilt für alle Wochen, auch für Einheiten, die du verschoben oder geändert hast.</p><p class="soft small">Es bleiben: trainierte Einheiten, vergangene Tage, selbst geplante Einheiten, Wettkämpfe, Ziele und Wochenstunden. Ein laufender Plan bis zum Rennen endet damit. Rückgängig machen lässt es sich nicht.</p>${ERR}<button class="btn danger" data-act="aiclear">Entfernen</button><button class="btn" data-act="close">Abbrechen</button>`);
  },
  weeknote: b => { const n = S.data.weekNotes?.[b.dataset.monday]; if (!n) return; openSheet('Idee der Woche', `<div class="stack"><p class="soft small">Woche ab ${dayText(b.dataset.monday)}</p>${n.text ? `<p>${esc(n.text)}</p>` : ''}${n.power ? `<h3>Warum dieses Krafttraining</h3><p>${esc(n.power)}</p>` : ''}<p class="soft small">Von der KI beim Planen geschrieben. Hast du danach etwas geändert, steht das hier nicht.</p></div><div class="foot">${ERR}<button class="btn" data-act="weeknotedel" data-monday="${esc(b.dataset.monday)}">Notiz entfernen</button></div>`); },
  weeknotedel: async b => { if (await submit(b, sheetErr(), () => post('/v1/week-note', { monday: b.dataset.monday }, 'Notiz entfernt'))) closeSheet(); },
  aiclear: async b => { if (await submit(b, sheetErr(), () => post('/v1/ai-clear', {}, 'KI-Plan entfernt'))) closeSheet(); },
  aiapply: async b => { if (await submit(b, sheetErr(), () => post('/v1/ai-apply', { monday: aiDraft.monday, units: aiDraft.units, add: [...document.querySelectorAll('#sheet [name=addex]:checked')].map(i => i.value) }, 'Übernommen'))) closeSheet(); },
  racedel: async b => { if (await submit(b, sheetErr(), () => post('/v1/race', { delete: b.dataset.id }, 'Gelöscht'))) closeSheet(); },
  targetreset: async b => { if (await submit(b, sheetErr(), () => post('/v1/week', { monday: b.dataset.monday, hours: null }))) closeSheet(); },
  resultdel: async b => { if (await submit(b, sheetErr(), () => putProfile({ results: S.data.profile.results.filter((_, i) => i !== +b.dataset.nr) }, 'Gelöscht'))) closeSheet(); },
  calpick: () => pickSheet((anchorDay() || S.data.today).slice(0, 7)), caltoday: () => toToday(), older: () => { past.error = ''; $('#older').innerHTML = pastText(); loadPast(); },
  seasonview: () => { S.tab = 'cal'; S.calMode = 'season'; render(); scrollTo(0, 0); },
  share() {
    const t = track, { u, date, sport, d } = t, file = /^g\d+$/.test(u.id) && ['swim', 'ride', 'run', 'multi'].includes(sport);
    loadShare().then(m => m.open({ u, date, sport, d, name: u.plan?.name || u.name || SPORTS[sport], load: async () => (file ? readUnit(t) : null) }), e => toast(e.message));
  },
  privacy: () => openSheet('Datenschutz', privacyText()),
  legal: () => { const o = operator(); if (o) openSheet('Impressum', `<div class="text"><h3>Angaben zum Betreiber</h3><p class="names">${esc(o.name)}<br>${esc(o.address).replace(/\s*(\n|,)\s*/g, '<br>')}</p><h3>Kontakt</h3><p class="names">E-Mail: <a href="mailto:${esc(o.mail)}">${esc(o.mail)}</a></p></div>`); },
  keyhelp: () => openSheet('Garmin-Schlüssel', `<div class="text"><p>Der Schlüssel erlaubt der App, deine Garmin-Daten zu lesen. Er läuft irgendwann ab.</p><ol style="margin:0;padding-left:20px" class="stack"><li>Öffne <b>connect.garmin.com/app/settings/personalApiToken</b> im Browser und melde dich an.</li><li>Erstelle einen neuen Schlüssel mit der längsten Gültigkeit und kopiere ihn. Garmin zeigt ihn nur einmal.</li><li>Öffne <b>dash.cloudflare.com</b>, dann deinen Worker „formwerk“, Einstellungen, Variablen und Geheimnisse.</li><li>Trage den Schlüssel bei <b>GARMIN_API_KEY</b> als Secret ein und speichere.</li><li>Tippe hier unter „Mehr“ bei „Garmin und Server“ auf „Garmin neu laden“.</li></ol><p>Gib den Schlüssel nie weiter und schreib ihn in keinen Chat.</p></div>`),
  refetch: b => submit(b, null, async () => { const r = await api('POST', '/v1/refetch', {}); take(r.summary); render(); toast(r.summary.status.error ? 'Nicht alles geladen' : 'Neu geladen'); }),
  export: b => submit(b, null, async () => {
    const d = await api('GET', '/v1/export');
    exportFile = new File([JSON.stringify(d, null, 1)], `formwerk-export-${isoToday()}.json`, { type: 'application/json' });
    openSheet('Export ist bereit', `<p>Das ist in der Datei:</p><div class="stack">${[['Tage', d.days], ['Aktivitäten', d.activities], ['Krafteinheiten', d.sessions], ['Krafttraining, Einstellungen', d.strength ? [1] : []], ['Geplante Einheiten', d.plans || []], ['Trainingsbibliothek', d.library || []], ['Wettkämpfe', d.races || []], ['Wochennotizen der KI', Object.keys(d.weekNotes || {})], ['Wochenziele', d.weekTargets || []], ['Athletenprofil', d.profile ? [1] : []], ['Morgen-Checks', d.checkins], ['Gewichte', d.weights], ['TrainingPeaks, Einheiten', d.importedActivities || []], ['TrainingPeaks, Tage mit Körperwerten', d.importedDays || []], ['Aufzeichnungen', d.streams || []], ['Strecken', d.routes || []]].map(([l, v]) => `<div class="row"><span>${l}</span><span class="soft">${num(v.length)}</span></div>`).join('')}</div><p class="soft small">Das sind Gesundheitsdaten. Bewahre die Datei sicher auf. Passwort und Garmin-Zugang sind nicht enthalten.</p>${ERR}<button class="btn main" data-act="savefile">Datei sichern</button>`);
  }),
  async savefile() {
    if (navigator.canShare?.({ files: [exportFile] })) {
      try { await navigator.share({ files: [exportFile] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(exportFile); a.download = exportFile.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  planown: async b => { const p = findPlan(b.dataset.id); if (p && await submit(b, b.closest('.box').querySelector('.error'), () => savePlan({ ...p, steps: null }, 'Übernommen'))) { const q = findPlan(p.id); if (q) unitSheet(q); } },
  wipe: () => member() || S.consent ? openSheet('Konto löschen?', `<p>Dein Konto und alle Werte darin werden gelöscht: Trainings, Krafteinheiten, Morgen-Checks, Gewicht, Profil, Ziele, Pläne, Wettkämpfe, Mitteilungen, deine Einwilligungen sowie E-Mail-Adresse und Passwort. Alle Geräte werden abgemeldet. Damit endet auch deine Einwilligung.</p><p>Das lässt sich nicht rückgängig machen. Ein neues Konto bekommst du nur mit einer neuen Einladung.</p><p class="soft small">Tipp: Exportiere deine Daten vorher.</p><button class="btn" data-act="export">Daten exportieren</button><button class="btn" data-act="wipe2">Weiter</button><button class="btn main" data-act="close">Abbrechen</button>`) : openSheet('Alles löschen?', `<p>Gelöscht werden alle Werte auf dem Server und auf diesem Gerät: Garmin-Daten, aus TrainingPeaks übernommene Daten, Krafteinheiten mit Ausrüstung, Schwachstellen und Athletik-Tests, Morgen-Checks, Gewicht, Athletenprofil, Ziele, geplante Einheiten, Trainingsbibliothek, Wettkämpfe, Strecken, private Orte, Mitteilungen sowie E-Mail-Adresse und eigenes Passwort.${OWN ? ' Alle Geräte werden abgemeldet.' : ''}</p><p>Das lässt sich nicht rückgängig machen. Deine Daten bei Garmin bleiben erhalten.</p><p class="soft small">Tipp: Exportiere deine Daten vorher.</p><button class="btn" data-act="wipe2">Weiter</button><button class="btn main" data-act="close">Abbrechen</button>`),
  wipe2: () => openSheet('Wirklich endgültig löschen?', `<p>Danach ist alles weg.${S.consent || member() ? '' : ' Der Garmin-Abruf ruht, bis du ihn neu startest.'}</p>${ERR}<button class="btn danger" data-act="wipe3">Endgültig löschen</button><button class="btn" data-act="close">Abbrechen</button>`),
  wipe3: b => submit(b, sheetErr(), async () => { await api('POST', '/v1/delete-all', { confirm: 'ALLES LÖSCHEN' }); exportFile = null; forget(); toast('Alles gelöscht'); }),
  disconnect: () => OWN ? openSheet('Abmelden?', `<p>Die Anmeldung und alle Werte werden von diesem Gerät entfernt. Auf dem Server bleibt alles erhalten.</p>${lossNote()}${ERR}<button class="btn main" data-act="logout">Abmelden</button><button class="btn" data-act="close">Abbrechen</button>`) : openSheet('Gerät trennen?', `<p>Adresse, Passwort und Werte werden von diesem Gerät entfernt. Auf dem Server bleibt alles erhalten.</p>${lossNote()}<button class="btn main" data-act="disconnect2">Trennen</button><button class="btn" data-act="close">Abbrechen</button>`),
  disconnect2: () => forget(),
  logout: b => submit(b, sheetErr(), async () => { await sendKraft(); await api('POST', '/v1/logout', {}); forget(); toast('Abgemeldet'); }),
  logoutall: () => openSheet('Alle Geräte abmelden?', `<p>Auf allen Geräten musst du dich danach neu anmelden, auch auf diesem. Auf anderen Geräten verschwinden die gespeicherten Werte, sobald die App dort mit Internet geöffnet wird. Nur ein noch nicht gesendetes Krafttraining bleibt dort liegen.</p>${member() ? '' : '<p>Hast du ein Gerät verloren? Dann ändere danach auch das Passwort bei Cloudflare (<b>APP_PASSWORD</b>). Erst damit endet der Zugang über die bisherige GitHub-Adresse.</p>'}${ERR}<button class="btn danger" data-act="logoutall2">Alle Geräte abmelden</button><button class="btn" data-act="close">Abbrechen</button>`),
  logoutall2: b => submit(b, sheetErr(), async () => { await sendKraft(); await api('POST', '/v1/logout-all', {}); forget(); toast('Alle Geräte abgemeldet'); }),
  move: () => openSheet('Zur neuen Adresse wechseln', `<div class="text"><p>Dort liegt dein Passwort nicht mehr im Browser. Deine Daten bleiben auf dem Server, du musst nichts übertragen.</p><ol><li>Kopiere die Adresse und öffne sie im Browser, am iPhone in Safari.</li><li>Füge die App dort zum Home-Bildschirm hinzu.</li><li>Öffne das neue Symbol und melde dich mit deinem Passwort an.</li><li>Läuft alles, tippe hier unter „Mehr“ auf „Von diesem Gerät trennen“ und lösche das alte Symbol.</li></ol></div><p class="names"><b>${esc(S.url)}</b></p><button class="btn main" data-act="copyurl">Adresse kopieren</button><button class="btn" data-act="close">Schließen</button>`),
  copyurl: async () => { try { await navigator.clipboard.writeText(S.url); toast('Adresse kopiert'); } catch { toast('Bitte die Adresse von Hand kopieren.'); } },
};

// ---------- Ereignisse ----------
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') return leaveSheet();
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.account) return N?.click(b);
  if (d.join) return J?.click(b);
  if (d.way) { if (d.way === 'again') { S.mail = codeSent()?.mail; mem.del('code'); S.way = 'code'; } else { if (d.way === 'pass') mem.del('code'); S.way = d.way; } return restart(); }
  if (d.side) SIDE[d.side]();
  else if (d.tab) { S.tab = d.tab; S.more = null; S.find = ''; render(); toTop(); }
  else if (d.adapt) adaptPlan(b, d.adapt, d.id).then(ok => { if (ok && !$('#sheet').hidden) closeSheet(); });
  else if (d.planNew) loadBuilder().then(m => m.build({ date: d.planNew, sport: 'run' }, 'plan'), () => planSheet({ date: d.planNew })); // ohne Baukasten bleibt das einfache Fenster
  else if (d.plan) { const p = findPlan(d.plan); if (p) (hasDetail(p) || p.orig || p.sport === 'strength' ? unitSheet : planSheet)(p); }
  else if (d.unit) { const f = findUnit(d.unit); if (f) doneSheet(f); }
  else if (d.planEdit) { const p = findPlan(d.planEdit); if (p) planSheet(p); }
  else if (d.view) showView(d.view);
  else if (d.swimMode) { drawLengths(d.swimMode); $(`[data-swim-mode=${d.swimMode}]`)?.focus({ preventScroll: true }); }
  else if (d.routeMode) { track.mode = d.routeMode; drawRoute(); $(`[data-route-mode=${d.routeMode}]`)?.focus({ preventScroll: true }); }
  else if (d.cal) { S.calMode = d.cal; render(); toTop(); if (d.cal === 'library') loadBuilder().then(m => { render(); m.refresh(); }, e => toast(e.message)); }
  else if (d.race) { const r = S.data.season.races.find(x => x.id === d.race); if (r) raceSheet(r); }
  else if (d.target) targetSheet(d.target);
  else if (d.ai) aiSheet(d.ai);
  else if (d.area) { S.tab = 'stats'; S.stats = d.area; closeSheet(); render(); scrollTo(0, 0); }
  else if (d.stats) { S.stats = d.stats; render(); }
  else if (d.kraft) loadKraft().then(k => k.open(d.kraft), e => toast(e.message));
  else if (d.range) { S.range = +d.range; render(); }
  else if (d.form) { S.form = d.form; render(); }
  else if (d.pickmonth) pickSheet(d.pickmonth, b.classList.contains('larrow') ? `.larrow${b.classList.contains('fwd') ? '.fwd' : ':not(.fwd)'}` : `.pmonths [data-pickmonth="${d.pickmonth}"]`);
  else if (d.goday) goDay(d.goday);
  else if (d.formby) { S.formBy = d.formby; render(); }
  else if (d.themeSet) { mem.set('theme', d.themeSet); applyTheme(); render(); }
  else if (d.more !== undefined) openMore(d.more);
  else if (d.profile) profileSheets[d.profile]?.(d.nr);
  else if (d.act) actions[d.act]?.(b);
});
document.addEventListener('submit', e => { e.preventDefault(); const b = e.target.querySelector('.btn.main') || e.target.querySelector('.btn.danger'); if (!b.disabled) forms[e.target.id]?.(e.target, b); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') leaveSheet(); });
document.addEventListener('pointerdown', probe);

document.addEventListener('pointerdown', probeRoute);
document.addEventListener('pointermove', probeRoute);
document.addEventListener('pointermove', e => { if (e.target.closest?.('[data-chart]')) probe(e); });

// Geplantes im Kalender auf einen anderen Tag ziehen (seit 1.40): mit der Maus sofort, mit dem Finger nach kurzem Halten.
// Eigene Umsetzung statt „draggable“, weil das am Handy fehlt oder das Scrollen stört. Ziele sind Tage ab heute.
let press = null, drag = null, noClick = false;
function pressStart(target, x, y, touch) {
  const el = target.closest?.('#weeks [data-drag]'); dropPress();
  if (!el || drag || !findPlan(el.dataset.plan)) return;
  press = { el, x, y, touch, timer: touch ? setTimeout(() => dragStart(), 350) : 0 };
}
function dropPress() { clearTimeout(press?.timer); press = null; }
function dragStart() {
  const { el, x, y, touch } = press, r = el.getBoundingClientRect(), ghost = el.cloneNode(true); dropPress();
  ghost.className += ' ghost'; ghost.removeAttribute('data-plan'); ghost.removeAttribute('data-drag'); ghost.setAttribute('aria-hidden', 'true'); ghost.tabIndex = -1;
  ghost.style.width = r.width + 'px'; ghost.style.left = r.left + 'px'; ghost.style.top = r.top + 'px'; document.body.append(ghost);
  drag = { id: el.dataset.plan, el, ghost, x, y, x0: x, y0: y, day: null, moved: false, again: false, touch };
  el.classList.add('dragged'); document.body.classList.add('dragging');
  if (touch) { pullY = null; navigator.vibrate?.(15); }
  requestAnimationFrame(dragFrame);
}
// Je Bild: Karte folgt, Zieltag wird markiert, am Rand scrollt der Kalender weiter.
function dragFrame() {
  if (!drag) return;
  const nav = $('#tabs').getBoundingClientRect(), top = barEnd() + 40, bottom = (nav.top > innerHeight / 2 ? nav.top : innerHeight) - 60;
  if (drag.moved) { const by = drag.y < top ? drag.y - top : drag.y > bottom ? drag.y - bottom : 0; if (by) scrollBy(0, Math.max(-14, Math.min(14, by / 4))); }
  dragOver(); requestAnimationFrame(dragFrame);
}
function dragOver() {
  drag.ghost.style.transform = `translate(${drag.x - drag.x0}px, ${drag.y - drag.y0}px)`;
  const e = document.elementFromPoint(drag.x, drag.y)?.closest('#weeks [data-date]'), ok = e && e.dataset.date >= S.data.today && e.dataset.date <= lastDay() ? e : null;
  if (ok === drag.day) return;
  drag.day?.classList.remove('drop'); ok?.classList.add('drop'); drag.day = ok;
}
function dragMove(x, y) {
  if (drag) { Object.assign(drag, { x, y }); if (Math.hypot(x - drag.x0, y - drag.y0) > 10) drag.moved = true; return; }
  if (!press) return;
  const far = Math.hypot(x - press.x, y - press.y);
  if (press.touch) { if (far > 10) dropPress(); } else if (far > 5) { dragStart(); dragMove(x, y); } // Finger bewegt sich vor Ablauf: Das ist Scrollen
}
function dragEnd(save) {
  dropPress(); if (!drag) return;
  if (save) dragOver();
  const { id, el, ghost, day, again } = drag, date = save && day?.dataset.date; drag = null;
  ghost.remove(); el.classList.remove('dragged'); day?.classList.remove('drop'); document.body.classList.remove('dragging');
  noClick = true; setTimeout(() => { noClick = false; }, 60); // Loslassen ist kein Antippen
  if (again) render();
  if (date) movePlan(id, date);
}
document.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' && e.button === 0) pressStart(e.target, e.clientX, e.clientY, false); });
document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') dragMove(e.clientX, e.clientY); });
document.addEventListener('pointerup', e => { if (e.pointerType !== 'touch') dragEnd(true); });
document.addEventListener('pointercancel', e => { if (e.pointerType !== 'touch') dragEnd(false); });
document.addEventListener('touchstart', e => { if (e.touches.length > 1) dragEnd(false); else pressStart(e.target, e.touches[0].clientX, e.touches[0].clientY, true); }, { passive: true });
document.addEventListener('touchmove', e => { if (drag && e.cancelable) e.preventDefault(); dragMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
document.addEventListener('touchend', e => { if (drag && e.cancelable) e.preventDefault(); dragEnd(true); }, { passive: false });
document.addEventListener('touchcancel', () => dragEnd(false));
document.addEventListener('contextmenu', e => { if (drag || press?.touch) e.preventDefault(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag) { e.stopImmediatePropagation(); dragEnd(false); } }, true);
document.addEventListener('click', e => { if (noClick) { noClick = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
addEventListener('blur', () => dragEnd(false));
document.addEventListener('change', e => {
  if (e.target.dataset.unitBike) saveUnitBike(e.target);
  if (e.target.name === 'q_muscles' && +e.target.value <= 3) $('#sheet [data-sore]').open = true;
  if (e.target.name?.startsWith('pain_')) $(`#sheet [data-painrow="${e.target.name.slice(5)}"]`).hidden = !e.target.checked;
  if ((e.target.name === 'weak' || e.target.name === 'strong') && e.target.form.strong) { const f = e.target.form, v = suggestFocus(f.weak.value, f.strong.value); TRI.forEach(s => { f['f_' + s].value = v[s]; }); }
  if (e.target.name === 'rsport') {
    const f = e.target.form, type = FIRST_RACE[e.target.value], v = f.peak.value.trim();
    f.querySelector('[data-racedist]').innerHTML = raceDist(type); f.querySelectorAll('[data-leg]').forEach(l => { l.hidden = e.target.value !== 'tri'; });
    if (!v || Object.values(RACES).some(r => String(r[1]) === v)) f.peak.value = RACES[type][1];
  }
  if (e.target.name === 'type') { const l = e.target.form.querySelector('[data-km]'); if (l) l.hidden = !needsKm(e.target.value); }
  if (e.target.name === 'type') { const f = e.target.form, v = f.peak.value.trim(); if (!v || Object.values(RACES).some(r => String(r[1]) === v)) f.peak.value = RACES[e.target.value][1]; } if (e.target.name === 'sport') { const l = $('#sheet [data-dist]'); if (l) l.textContent = distLabel(e.target.value); } });

document.addEventListener('input', e => { if (e.target.id === 'find') { S.find = e.target.value; findRows(); } });
// Die Zustimmung erscheint, sobald etwas im Feld für Beschwerden und Ergänzungen steht.
document.addEventListener('input', e => { if (e.target.name === 'note' && ['ai', 'rpstart', 'rpchange'].includes(e.target.form?.id)) $('#hurts').hidden = !e.target.value.trim(); });

// Ziehen zum Aktualisieren
let pullY = null, pullD = 0;
const pullShow = d => { const p = $('#pull'); p.style.opacity = Math.min(1, d / 80); p.style.transform = `translateY(${Math.min(60, d / 2)}px) rotate(${d * 2}deg)`; };
addEventListener('touchstart', e => { pullY = !K?.active() && scrollY <= 0 && $('#sheet').hidden && S.data && e.touches.length === 1 ? e.touches[0].clientY : null; pullD = 0; }, { passive: true });
addEventListener('touchmove', e => { if (pullY === null) return; pullD = scrollY > 0 ? 0 : Math.max(0, e.touches[0].clientY - pullY); if (pullD > 12) pullShow(pullD); }, { passive: true });
for (const t of ['touchend', 'touchcancel']) addEventListener(t, () => { if (pullY !== null) { if (t === 'touchend' && pullD > 90) load(true); pullShow(0); } pullY = null; });

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (Date.now() - hiddenAt > 5000 && signedIn()) load(); });
addEventListener('online', () => { if (signedIn()) load(); });

if (mem.get('kraft_lauf')) S.tab = 'home'; // angefangenes Training: Die Übersicht bietet „Weiter trainieren“ an
loadBuilder().then(render, () => { /* neuer Versuch beim Öffnen der Bibliothek */ });
loadRacePlan().then(render, () => { /* neuer Versuch beim nächsten Start */ });
loadAreas().then(render, () => { /* neuer Versuch beim Öffnen der Seite */ });
loadKraft().then(render, () => { /* neuer Versuch beim nächsten Tippen */ });
render();
if (signedIn()) load(); else if (OWN) loadWays();
readInvite(); addEventListener('hashchange', readInvite);
const wish = new URLSearchParams(location.search).get('go'); if (wish) { history.replaceState(null, '', location.pathname); goTo(wish); }
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.go) goTo(e.data.go); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* ohne Offline-Modus geht es auch */ });
