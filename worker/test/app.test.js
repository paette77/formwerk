// App-Prüfung im echten Browser. Playwright gehört nicht zum Projekt, deshalb liegt es in einem eigenen Ordner:
//   PLAYWRIGHT_DIR=<Ordner mit node_modules/playwright> node test/app.test.js [Ordner für Bilder]
// Die Antworten kommen vom echten Server-Code mit nachgebautem Garmin (erfundene Werte).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activity, fakeAI, fakePhone, fitZip, loop, PASSWORD, poolSwim, setup } from './helpers.js';
import { addDays, localToUtc } from '../src/model.js';
import { EXERCISES } from '../../app/kraft/data.js';
import { WEIGHTED } from '../../app/kraft/logic.js';

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR || '.', 'x.js'))('playwright');
const APP = fileURLToPath(new URL('../../app/', import.meta.url));
const OUT = process.argv[2]; if (OUT) mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const web = createServer((q, r) => {
  const p = q.url.split('?')[0].replace(/\/$/, '/index.html');
  try { const f = readFileSync(join(APP, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'text/plain' }); r.end(f); } catch { r.writeHead(404); r.end(); }
});
await new Promise(r => web.listen(0, '127.0.0.1', r));
// „github.io“ im Namen: So erkennt die App den bisherigen Weg mit Server-Adresse und Passwort.
const HOME = `http://test.github.io.localhost:${web.address().port}/`, API = 'https://server.test', ISO = '2026-03-10T06:30:00Z', T = '2026-03-10';
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }); // künstliche Kamera für das BikeFit Lab
let problems = 0, checks = 0;
// TEIL=1/4 prüft nur jeden vierten Abschnitt. So laufen vier Aufrufe gleichzeitig. Ohne TEIL läuft alles.
const [teil, teile] = (process.env.TEIL || '1/1').split('/').map(Number); let abschnitt = 0;
const mine = () => abschnitt++ % teile === teil - 1;
const bad = (where, what) => { problems++; console.error(`FEHLER ${where}: ${what}`); };

async function open(server, { width = 390, theme = 'dark', connected = true, last = null, serviceWorkers = 'block', home = HOME, from = browser } = {}) {
  const ctx = await from.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: width < 900 ? 2 : 1, hasTouch: width < 900, isMobile: width < 900, locale: 'de-DE', serviceWorkers });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000); const net = { down: false, fail: null };
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith(home) && !r.url().startsWith(API) && !/^(data|blob):/.test(r.url())) page.errors.push('fremde Adresse: ' + r.url()); });
  await page.route(API + '/**', async route => {
    const q = route.request();
    if (net.down) return route.abort();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT' } });
    if (net.fail && q.method() === net.fail) return route.fulfill({ status: 500, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '{"error":"server","message":"Auf dem Server ist etwas schiefgegangen."}' });
    const r = await server.call(q.method(), q.url().slice(API.length), q.postData() ?? undefined, { Authorization: q.headers().authorization });
    let body = r.text; if (net.strip && /\/v1\/(unit\?|summary)/.test(q.url())) { const j = JSON.parse(body); for (const k of net.strip) { delete j[k]; if (j.load) delete j.load[k]; } body = JSON.stringify(j); } // Antwort eines älteren Servers
    return route.fulfill({ status: r.status, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body });
  });
  await page.clock.setFixedTime(server.clock.now);
  // Safari auf dem iPhone zeichnet Datumsfelder von sich aus breiter. Hier mit niedrigstem Vorrang nachgestellt.
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const css = new CSSStyleSheet(); css.replaceSync(':where(input[type=date]) { min-width: 420px; }'); document.adoptedStyleSheets = [css]; }));
  await page.addInitScript(([c, url, pass, theme, last]) => {
    if (sessionStorage.getItem('da')) return; sessionStorage.setItem('da', '1');
    localStorage.setItem('fremd', 'bleibt');
    localStorage.setItem('formwerk_theme', theme);
    if (c) { localStorage.setItem('formwerk_url', url); localStorage.setItem('formwerk_pass', pass); }
    if (last) localStorage.setItem('formwerk_last', last);
  }, [connected, API, PASSWORD, theme, last && JSON.stringify(last)]);
  page.net = net;
  return page;
}
const settle = async page => { await page.waitForFunction(() => !document.querySelector('.busy')); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(350); };

const go = (page, tab) => page.click(`#tabs [data-tab=${tab}]`);
const more = async (page, key) => { await go(page, 'more'); await page.click(`#main [data-more=${key}]`); }; // Unterseite von „Mehr“
const area = async (page, key) => { await go(page, 'stats'); await page.click(`[data-stats=${key}]`); }; // Bereich der Analyse
async function inspect(page, name) {
  checks++;
  const found = await page.evaluate(() => {
    const out = [], root = document.querySelector('#sheet:not([hidden]) .panel') || document.querySelector('#workout:not([hidden])') || document.querySelector('#root');
    if (document.documentElement.scrollWidth > innerWidth) out.push(`seitliches Scrollen (${document.documentElement.scrollWidth} px)`);
    if (root.scrollWidth > root.clientWidth) out.push(`Fenster ist seitlich verschiebbar (${root.scrollWidth} statt ${root.clientWidth} px)`);
    const texts = [];
    for (const e of root.querySelectorAll('*')) {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if (e.closest('details:not([open]) > :not(summary)') || e.closest('.scroll, [inert]')) continue; // inert: die gerade weggewischte Woche
      if (r.right > innerWidth + 1 || r.left < -1) out.push(`ragt heraus: ${e.tagName}.${e.className}`);
      if (e.matches('button, .chip, .seg label, summary') && (r.height < 43.5 || r.width < 43.5)) out.push(`Tippfläche ${Math.round(r.width)}×${Math.round(r.height)}: ${e.textContent.trim() || e.getAttribute('aria-label')}`);
      if (e.matches('input, textarea, select') && parseFloat(getComputedStyle(e).fontSize) < 16) out.push('Eingabefeld unter 16 px');
      if (e.closest('.calbar') || (e.closest('#tabs, .foot, .rest, header') && !e.closest('.head'))) continue;
      for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) {
        const g = document.createRange(); g.selectNodeContents(n);
        for (const b of g.getClientRects()) texts.push([b, n.textContent.trim().slice(0, 30)]);
      }
    }
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const [a, s] = texts[i], [b, t] = texts[j];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 5) out.push(`überlappt: „${s}“ und „${t}“`);
    }
    if (/undefined|NaN|\[object|null/.test(root.innerText)) out.push('Programmtext sichtbar: ' + root.innerText.match(/.{0,30}(undefined|NaN|\[object|null).{0,20}/)[0]);
    return [...new Set(out)];
  });
  found.forEach(f => bad(name, f));
  page.errors.splice(0).forEach(e => bad(name, 'Programmfehler: ' + e));
  if (OUT) {
    const sheet = await page.$('#sheet:not([hidden])');
    const y = await page.evaluate(() => scrollY); await page.screenshot({ path: join(OUT, name + '.png'), fullPage: !sheet }); await page.evaluate(y => scrollTo(0, y), y); // das lange Bild verschiebt sonst die Seite
  }
}
const step = async (name, fn) => { checks++; try { await fn(); } catch (e) { bad(name, e.message.split('\n').slice(0, 6).join(' ')); } };
const text = page => page.locator('#main').innerText();
const has = async (page, re) => assert.match(await text(page), re);

const y = addDays(T, -1), end = localToUtc(y, '18:40', 'Europe/Berlin');
const bench = { id: 'e1', date: y, start: end - 3600000, end, name: 'Oberkörper', sig: '1', exercises: [
  { id: 'b', name: 'Bankdrücken', muscles: { primary: ['chest'], secondary: ['triceps', 'fdelt'] }, sets: Array(5).fill({ reps: 8, kg: 60, rir: 1 }) },
  { id: 'r', name: 'Rudern', muscles: { primary: ['lats', 'upperback'], secondary: ['biceps'] }, sets: Array(4).fill({ reps: 10, kg: 50, rir: 2 }) }] };
const acts = [activity(1, y, '07:00', 'road_biking', 65), activity(2, addDays(T, -3), '10:00', 'running', 40), activity(3, addDays(T, -9), '17:00', 'strength_training', 55), activity(4, addDays(T, -12), '10:00', 'gravel_cycling', 120)];
const normal = async (opts = {}) => { const s = setup({ iso: ISO, garmin: { acts, ...opts.garmin }, env: opts.env }); await s.post('/v1/sessions', { sessions: [bench] }); return s; };

// ---------- Alle Reiter, beide Breiten, hell und dunkel ----------
for (const width of [390, 375]) for (const theme of ['dark', 'light']) {
  if (!mine()) continue;
  const s = await normal(), page = await open(s, { width, theme }), tag = `${width}-${theme}`;
  await page.goto(HOME); await settle(page);
  for (const tab of ['home', 'cal', 'stats', 'more']) {
    await go(page, tab); await page.waitForTimeout(100); await inspect(page, `${tag}-${tab}`);
    if (tab === 'stats') for (const k of ['endurance', 'strength', 'recovery']) {
      await area(page, k); await inspect(page, `${tag}-stats-${k}`); await page.evaluate(() => document.querySelectorAll('#main details').forEach(d => { d.open = true; })); await inspect(page, `${tag}-stats-${k}-offen`);
      if (k !== 'strength') for (const r of [7, 90]) { await page.click(`[data-range="${r}"]`); await inspect(page, `${tag}-stats-${k}-${r}`); }
      if (k === 'strength') await step(`${tag}: alle Muskeln`, async () => assert.equal(await page.locator('#main .item').count(), 11));
    }
    if (tab === 'more') for (const k of ['areas', 'strength', 'push', 'theme', 'server', 'calc']) { await more(page, k); await inspect(page, `${tag}-more-${k}`); await page.click('.head [data-more=""]'); await step(`${tag}: zurück aus ${k}`, async () => assert.equal(await page.locator('#find').count(), 1)); }
  }
  await page.click('#tabs [data-tab=home]');
  await step(`${tag}: drei Ringe`, async () => { assert.deepEqual(await page.locator('.gauge strong').allInnerTexts(), ['Erholung', 'Schlaf', 'Belastung']); assert.equal(await page.locator('.dial .band').count(), 1); await has(page, /Bereich (bis )?\d+/); assert.doesNotMatch(await page.innerText('#main'), /Kraft heute/); });
  await step(`${tag}: Reihenfolge`, () => has(page, /Morgen-Check[^]*Erholung\s+[^]*Jetzt trainieren[^]*Schlaf[^]*HRV[^]*Ruhepuls[^]*Gewicht/));
  await step(`${tag}: Ring Erholung bleibt ohne Training beim Morgenwert`, async () => { const g = page.locator('.gauge[data-act=why]'); assert.doesNotMatch(await g.innerText(), /morgens/); assert.equal(await g.locator('.soon').count(), 0); });
  await page.click('.gauge[data-act=why]'); await page.waitForTimeout(320); await step(`${tag}: Fenster Erholung`, async () => assert.match(await page.innerText('#sheet'), /^(?![^]*Nach deinem Training)[^]*zählt \d+ %/)); await inspect(page, `${tag}-fenster-erholung`); await page.click('#sheet [data-act=close]');
  await step(`${tag}: Ring Schlaf in Prozent`, async () => assert.match(await page.innerText('.gauge[data-act=sleep]'), /^\d+\s*%/)); await step(`${tag}: Schlaf nicht mehr in der Leiste`, async () => assert.deepEqual(await page.locator('#tabs [data-tab] span').allInnerTexts(), ['Übersicht', 'Kalender', 'Analyse', 'Mehr']));
  for (const from of ['.gauge', '.tile']) { await page.click(`${from}[data-act=sleep]`); await page.waitForTimeout(320); await step(`${tag}: Fenster Schlaf über ${from}`, async () => { assert.match(await page.innerText('#sheet'), /Schlaf[^]*Letzte Nacht[^]*Tief[^]*Dein Ziel[^]*8:00 h[^]*Schnitt der letzten 7 Nächte[^]*Heute ins Bett bis/); assert.equal(await page.locator('#sheet [data-chart=sleep]').count(), 1); }); if (from === '.gauge') await inspect(page, `${tag}-fenster-schlaf`); await page.click('#sheet [data-act=close]'); }
  await page.click('.tile[data-area=recovery]'); await step(`${tag}: Kachel führt zur Erholung`, async () => assert.equal(await page.locator('[data-chart=hrv]').count(), 1)); await go(page, 'home');
  for (const [act, n] of [['why', 'warum'], ['load', 'belastung'], ['check', 'check'], ['weight', 'gewicht']]) {
    await page.locator(`#main [data-act=${act}]`).first().click(); await page.waitForTimeout(320); await inspect(page, `${tag}-fenster-${n}`); await page.click('#sheet [data-act=close]');
  }
  await page.context().close();
}

// ---------- PC: Leiste links, Kalender als Woche ----------
for (const width of [900, 1280]) for (const theme of ['dark', 'light']) {
  if (!mine()) continue;
  const page = await open(await normal(), { width, theme }), tag = `${width}-${theme}`;
  await page.goto(HOME); await settle(page);
  await step('PC startet im Kalender', async () => { await has(page, /Diese Woche/); assert.ok(await page.locator('.day').count() >= 175); });
  await inspect(page, `${tag}-cal`);
  await step('Alle Wochen untereinander', async () => { await has(page, /Diese Woche/); assert.ok(await page.locator('.wk').count() >= 25); assert.ok(await page.locator('.unit').count() > 0); });
  await inspect(page, `${tag}-cal-davor`);
  for (const tab of ['home', 'stats', 'more']) { await go(page, tab); await page.waitForTimeout(100); await inspect(page, `${tag}-${tab}`); }
  await page.click('[data-act=privacy]'); await page.waitForTimeout(320); await inspect(page, `${tag}-fenster`);
  await page.context().close();
}

// ---------- Planen ----------
for (const width of [375, 1280]) {
  if (!mine()) continue;
  const s = await normal();
  for (const [date, sport, name, dur, dist] of [[y, 'ride', 'Grundlage', 3600, 30000], [y, 'swim', 'Technik', 2700, 2000], [addDays(T, 1), 'run', 'Lockerer Dauerlauf', 2700, 8000]]) await s.post('/v1/plan', { date, sport, name, dur, dist });
  const page = await open(s, { width, theme: 'dark' }), tag = `${width}-plan`;
  await page.goto(HOME); await settle(page);
  await page.click('#tabs [data-tab=cal]');
  await step('Geplantes im Kalender', async () => { await has(page, /✓ Geplant/); await has(page, /Nicht gemacht/); await has(page, /Lockerer Dauerlauf/); await has(page, /von 2:30/); });
  await inspect(page, `${tag}-kalender`);
  await page.click(`[data-plan-new="${T}"]`); await page.waitForTimeout(320); await inspect(page, `${tag}-fenster`);
  await step('Anlegen', async () => {
    assert.match(await page.locator('#build').innerText(), /Aufwärmen[^]*Dauerblock[^]*Intervalle/i); assert.match(await page.locator('#sheet h2').first().innerText(), /Einheit planen/);
    await page.click('#sheet .chip:has-text("Schwimmen")'); assert.match(await page.locator('#sheet').innerText(), /Distanz in m/);
    await page.fill('#sheet [name=name]', 'Intervalle <b>'); await page.fill('#sheet [name=min]', '45'); await page.fill('#sheet [name=dist]', '1800');
    await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
    await has(page, /Intervalle <b>/); await has(page, /1\.800 m/);
  });
  await page.click('.day.today button.plan');
  await step('Verschieben im Fenster', async () => {
    await page.fill('#sheet [name=date]', addDays(T, 2)); await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
    assert.match(await page.locator(`[data-date="${addDays(T, 2)}"]`).innerText(), /Intervalle/);
  });
  if (width >= 900) await step('Mit der Maus ziehen', async () => {
    // Mit einzelnen Mausbewegungen: dragAndDrop scrollt mitten im Ziehen, wenn die Spalte aus dem Bild ragt.
    const at = async q => { const r = await page.locator(q).boundingBox(); return [r.x + r.width / 2, r.y + Math.min(r.height / 2, 60)]; }, unit = `[data-date="${addDays(T, 2)}"] button.plan`; await page.locator(unit).scrollIntoViewIfNeeded();
    await page.mouse.move(...await at(unit)); await page.mouse.down(); await page.mouse.move(...await at(`[data-date="${addDays(T, 4)}"]`), { steps: 8 });
    await page.waitForSelector(`[data-date="${addDays(T, 4)}"].drop`); if (OUT) await page.screenshot({ path: join(OUT, `${tag}-ziehen.png`) });
    // Abbrechen mit Escape und Loslassen auf einem vergangenen Tag ändern nichts
    await page.keyboard.press('Escape'); await page.mouse.up(); assert.equal(await page.locator('.ghost').count(), 0); assert.ok(await page.locator('#sheet').isHidden()); assert.match(await page.locator(unit).innerText(), /Intervalle/);
    await page.waitForTimeout(100); await page.mouse.move(...await at(unit)); await page.mouse.down(); await page.mouse.move(...await at(`[data-date="${addDays(T, -1)}"]`), { steps: 8 }); await page.waitForTimeout(60); assert.equal(await page.locator('.drop').count(), 0); await page.mouse.up(); assert.match(await page.locator(unit).innerText(), /Intervalle/);
    await page.waitForTimeout(100); await page.mouse.move(...await at(unit)); await page.mouse.down(); await page.mouse.move(...await at(`[data-date="${addDays(T, 4)}"]`), { steps: 8 }); await page.mouse.up();
    await page.waitForFunction(d => /Intervalle/.test(document.querySelector(`[data-date="${d}"]`).innerText), addDays(T, 4));
  });
  if (width < 900) await step('Handy quer', async () => {
    assert.equal(await page.locator('[data-cal=month]').count(), 0); await page.click('[data-cal=season]'); await page.click('[data-cal=week]'); await page.waitForSelector('#weeks');
    const cols = () => page.evaluate(() => new Set([...document.querySelector('.day.today').closest('.week').children].map(d => Math.round(d.getBoundingClientRect().left))).size);
    const top = () => page.evaluate(() => { const y = document.querySelector('.calbar').offsetHeight + 12, e = [...document.querySelectorAll('.wk')].find(w => w.getBoundingClientRect().bottom > y + 24); return [e.dataset.w, Math.round(e.getBoundingClientRect().top - y)]; });
    const turn = async (w, h) => { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(450); };
    assert.equal(await cols(), 1);
    for (const [w, h] of [[667, 375], [844, 390]]) {
      await turn(width, 844); await turn(w, h); assert.equal(await cols(), 7); assert.ok(Math.abs((await top())[1]) <= 2, `Woche nicht oben: ${await top()}`); assert.ok(await page.evaluate(() => document.querySelector('.calbar').offsetHeight + document.querySelector('#tabs').offsetHeight) < 125, 'Kopfzeile und Reiter zu hoch');
      await inspect(page, `${tag}-quer-${w}`); if (OUT) await page.screenshot({ path: join(OUT, `${tag}-quer-${w}-bild.png`) });
    }
    // Eine andere Woche bleibt beim Drehen stehen, „Heute“ führt zurück
    await page.evaluate(() => { const l = [...document.querySelectorAll('.wk')], e = l[l.findIndex(w => w.querySelector('.day.today')) - 6]; scrollBy(0, e.getBoundingClientRect().top - document.querySelector('.calbar').offsetHeight - 12); }); await page.waitForTimeout(300);
    const [week] = await top(); await turn(width, 844); assert.equal(await cols(), 1); assert.equal((await top())[0], week); await turn(844, 390); assert.equal((await top())[0], week);
    await page.click('#caltoday'); await page.waitForTimeout(200); await turn(width, 844); const r = await page.locator('.day.today').boundingBox(); assert.ok(r.y > 60 && r.y < 760, `heute nicht im Bild: ${r.y}`);
    await turn(844, 390); await page.click('#tabs [data-tab=home]'); await inspect(page, `${tag}-quer-start`); await turn(width, 844); await page.click('#tabs [data-tab=cal]'); await page.waitForSelector('#weeks'); await page.waitForTimeout(200);
  });
  if (width < 900) await step('Mit dem Finger ziehen', async () => {
    const cdp = await page.context().newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const unit = `[data-date="${addDays(T, 2)}"] button.plan`, mid = async q => { const r = await page.locator(q).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    await page.locator(unit).evaluate(e => scrollBy(0, e.getBoundingClientRect().top - 330)); await page.waitForTimeout(250);
    // Kurz wischen scrollt nur
    let [x, y] = await mid(unit); const before = await page.evaluate(() => scrollY);
    await touch('touchStart', x, y); for (let i = 1; i <= 6; i++) await touch('touchMove', x, y - i * 15); assert.equal(await page.locator('.ghost').count(), 0); await touch('touchEnd');
    assert.notEqual(await page.evaluate(() => scrollY), before); await page.waitForTimeout(400);
    // Halten und ziehen: Die Seite bleibt stehen, der Zieltag ist umrandet
    await page.locator(unit).evaluate(e => scrollBy(0, e.getBoundingClientRect().top - 330)); await page.waitForTimeout(250);
    [x, y] = await mid(unit); const [, to] = await mid(`[data-date="${addDays(T, 4)}"]`), stay = await page.evaluate(() => scrollY);
    await touch('touchStart', x, y); await page.waitForSelector('.ghost'); for (let i = 1; i <= 8; i++) await touch('touchMove', x, y + (to - y) * i / 8);
    await page.waitForSelector(`[data-date="${addDays(T, 4)}"].drop`); assert.equal(await page.evaluate(() => scrollY), stay);
    if (OUT) await page.screenshot({ path: join(OUT, `${tag}-ziehen.png`) });
    await touch('touchEnd'); await page.waitForFunction(d => /Intervalle/.test(document.querySelector(`[data-date="${d}"]`).innerText), addDays(T, 4));
    assert.equal(await page.locator('.ghost, .drop, .dragged').count(), 0); assert.ok(await page.locator('#sheet').isHidden());
  });
  await step('Löschen', async () => {
    await page.locator('button.plan', { hasText: 'Intervalle' }).click(); await page.click('#sheet [data-act=plandel]'); await page.waitForSelector('#sheet', { state: 'hidden' });
    assert.doesNotMatch(await text(page), /Intervalle/);
  });
  await inspect(page, `${tag}-naechste`);
  await page.click('#tabs [data-tab=home]'); await inspect(page, `${tag}-home`); await step('Logo genau einmal', async () => assert.equal(await page.locator('svg[aria-label=Triaholic365]:visible').count(), 1));
  await page.context().close();
}

// ---------- Saison ----------
for (const width of [375, 1280]) {
  if (!mine()) continue;
  const page = await open(await normal(), { width, theme: width < 900 ? 'light' : 'dark' }), tag = `${width}-saison`;
  await page.goto(HOME); await settle(page);
  await page.click('#tabs [data-tab=cal]'); await page.click('[data-cal=season]');
  await inspect(page, `${tag}-leer`);
  await page.click('[data-act=race]'); await page.waitForTimeout(320); await inspect(page, `${tag}-fenster`);
  await step('Wettkampf anlegen', async () => {
    await page.click('#sheet .chip:has-text("Mitteldistanz")'); assert.equal(await page.inputValue('#sheet [name=peak]'), '12');
    await page.fill('#sheet [name=name]', 'Seen-Triathlon'); await page.fill('#sheet [name=date]', addDays(T, 150));
    await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
    await has(page, /in 150 Tagen/); await has(page, /Tapering/); await has(page, /Grundlage/);
  });
  await inspect(page, `${tag}-plan`);
  await step('Eigenes Wochenziel', async () => {
    await page.locator('.sweek').nth(1).click(); await page.fill('#sheet [name=hours]', '6,5'); await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
    assert.match(await page.locator('.sweek').nth(1).innerText(), /6,5 h ✎/);
  });
  await page.click('[data-cal=week]');
  await step('Ziel in der Woche', async () => { await has(page, /Wochenziel/); });
  await inspect(page, `${tag}-woche`);
  await page.click('#tabs [data-tab=home]');
  await step('Wettkampf in der Übersicht', async () => { await has(page, /Seen-Triathlon/); });
  await inspect(page, `${tag}-home`);
  await page.context().close();
}

// ---------- Wettkämpfe A, B und C ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'light']]) {
  if (!mine()) continue;
  const s = await normal(), page = await open(s, { width, theme }), tag = `abc-${width}-${theme}`; await page.goto(HOME); await settle(page); await go(page, 'cal'); await page.click('[data-cal=season]');
  const save = async () => { await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); }, chosen = () => page.locator('#sheet [name=prio]:checked').evaluateAll(l => l.map(x => x.value).join());
  const pick = async p => { const c = page.locator(`#sheet .chip:has([value=${p}])`); await c.evaluate(e => e.scrollIntoView({ block: 'center' })); await c.click(); }; // sonst liegt der Knopf unter der festen Leiste
  const add = async (name, days, p) => { await page.click('[data-act=race]'); await page.waitForTimeout(320); await page.fill('#sheet [name=name]', name); await page.fill('#sheet [name=date]', addDays(T, days)); if (p) await pick(p); };
  await add('Eins <b>', 90); await step(`${tag}: erster ist A`, async () => assert.equal(await chosen(), 'A')); await inspect(page, `${tag}-fenster`); await save();
  await add('Zwei', 160); await step(`${tag}: zweiter wird gewählt`, async () => { assert.equal(await chosen(), ''); await page.click('#sheet .btn.main'); assert.match(await page.locator('#sheet .error').innerText(), /A, B oder C/); }); await pick('A'); await save();
  await add('Drei', 40, 'B'); await save(); await add('Vier', 50, 'C'); await save();
  await step(`${tag}: Rollen`, () => has(page, /Drei[^]*B-Wettkampf\s+Wettkampfwoche wird leichter[^]*Vier[^]*C-Wettkampf\s+Plan ändert sich nicht[^]*Eins <b>[^]*A-Wettkampf\s+Plan läuft darauf zu[^]*Zwei[^]*A-Wettkampf\s+Plan läuft darauf zu[^]*Wochen bis Eins <b>[^]*B-Wettkampf, leichtere Woche[^]*Tapering[^]*Wettkampfwoche[^]*Wochen bis Zwei[^]*Erholung[^]*Tapering/)); await inspect(page, `${tag}-plan`);
  await page.click('[data-race]:has-text("Eins")'); await page.waitForTimeout(320); await step(`${tag}: erster bleibt A`, async () => assert.equal(await chosen(), 'A')); await page.click('#sheet [data-act=close]'); await page.waitForTimeout(300);
  await add('Fünf', 91, 'A'); await save(); await step(`${tag}: gleiche Woche`, () => has(page, /Fünf[^]*⚠️ Der Plan lässt ihn aus: „Eins <b>“ ist in derselben Woche/)); await inspect(page, `${tag}-hinweis`);
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Athletenprofil ----------
for (const [width, theme] of [[375, 'dark'], [375, 'light'], [1280, 'light']]) {
  if (!mine()) continue;
  const s = await normal(), page = await open(s, { width, theme }), tag = `${width}-${theme}-profil`;
  const sheet = async (sel, name) => { await page.click(sel); await page.waitForTimeout(320); await inspect(page, `${tag}-${name}`); };
  const ok = async () => { await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); };
  const fill = async o => { for (const [k, v] of Object.entries(o)) await page.fill(`#sheet [name=${k}]`, v); };
  await page.goto(HOME); await settle(page); await page.click('#tabs [data-tab=more]'); await inspect(page, `${tag}-leer`);
  await sheet('[data-profile=time]', 'zeit');
  await step('Trainingszeit', async () => {
    await fill({ normal: 'abc' }); await page.click('#sheet .btn.main'); assert.match(await page.locator('#sheet .error').innerText(), /Zahl/);
    await fill({ normal: '13', max: '20', h1: '1,5', h5: '4' }); await page.click('#sheet [name=rest0]'); await page.click('#sheet [name=swim1]'); await page.click('#sheet [name=swim4]'); await ok();
    await has(page, /Trainingszeit\s+13 h · 6 Tage/); const { time } = (await s.get('/v1/export')).data.profile; assert.equal(time.max, 20); assert.deepEqual(time.days.map(d => d.swim), [false, true, false, false, true, false, false]);
  });
  await sheet('[data-profile=perf]', 'leistung');
  await step('Leistungswerte', async () => {
    await fill({ runPace: '4.45' }); await page.click('#sheet .btn.main'); assert.match(await page.locator('#sheet .error').innerText(), /4:45/);
    await fill({ ftp: '200', runPace: '5:00', css: '1:40', lthrRun: '160' }); await ok(); await has(page, /200\s*W\s+Rad\s+5:00\s*\/km\s+Laufen\s+1:40\s*\/100 m\s+Schwimmen/);
    await more(page, 'areas'); await has(page, /Laufen nach Pace[^]*ab 6:28 min\/km/); await has(page, /bis 4:57 min\/km/); await go(page, 'more');
  });
  await sheet('[data-profile=experience]', 'erfahrung');
  await step('Erfahrung', async () => { await fill({ since: '2020', good: '<b>Rad</b>' }); await ok(); await has(page, /seit 2020 · stark: <b>Rad<\/b>/); });
  await sheet('[data-profile=results]', 'ergebnisse');
  await step('Ergebnis', async () => {
    await page.click('#sheet [data-profile=result]'); await page.waitForTimeout(100); await inspect(page, `${tag}-ergebnis`);
    await fill({ name: 'Testrennen', year: '2024', t_total: '5:60' }); await page.click('#sheet .btn.main'); assert.match(await page.locator('#sheet .error').innerText(), /Gesamt/);
    await fill({ t_total: '5:30', t_swim: '40:15' }); await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet [data-nr="0"]');
    assert.equal((await s.get('/v1/export')).data.profile.results[0].times.swim, 2415);
    await page.click('#sheet [data-nr="0"]'); await page.click('#sheet [data-act=resultdel]'); await page.waitForSelector('#sheet', { state: 'hidden' });
    assert.equal((await s.get('/v1/export')).data.profile.results.length, 0);
  });
  await step('Kraft und Körper ist weg', async () => assert.doesNotMatch(await page.innerText('#main'), /Kraft und Körper/));
  await page.click('[data-more=strength]'); await page.waitForSelector('[data-profile=extra]');
  await sheet('[data-profile=extra]', 'ergaenzungen');
  await step('Ergänzungen', async () => { await fill({ gear: 'Kettlebell <b> 10 kg' }); await ok(); await has(page, /Ergänzungen\s+Kettlebell <b> 10 kg/); });
  await sheet('[data-profile=body]', 'koerper');
  await step('Körperdaten', async () => { await fill({ born: '1980', height: '180' }); await ok(); await has(page, /Körperdaten\s+Jahrgang 1980 · 180 cm/); await has(page, /Kettlebell <b> 10 kg/); });
  await sheet('[data-profile=share]', 'ki-angaben');
  await step('Angaben für die KI', async () => { assert.equal(await page.isChecked('#sheet [name=share]'), false); await page.check('#sheet [name=share]'); await ok(); await has(page, /Schwachstellen und Ergänzungen werden genutzt/); assert.equal(s.storage.map.get('profile').body.ai, T); await page.click('[data-profile=share]'); await page.uncheck('#sheet [name=share]'); await ok(); await has(page, /werden nicht genutzt/); assert.equal(s.storage.map.get('profile').body.gear, 'Kettlebell <b> 10 kg'); });
  await inspect(page, `${tag}-kraftseite`); await page.click('.head [data-more=""]'); await page.waitForSelector('[data-act=seasonview]');
  await inspect(page, `${tag}-voll`);
  await page.click('[data-act=seasonview]');
  const race = async (name, days, times) => {
    await page.click('[data-act=race]'); await page.waitForTimeout(320); await page.click('#sheet .chip:has-text("Mitteldistanz")'); await fill({ name, date: addDays(T, days), peak: '18' });
    if (times) { await page.click('#sheet summary'); await inspect(page, `${tag}-zielzeiten`); await fill(times); } await page.locator('#sheet .chip:has([value=A])').evaluate(e => e.scrollIntoView({ block: 'center' })); await page.click('#sheet .chip:has([value=A])'); await ok();
  };
  await step('Zwei Hauptwettkämpfe', async () => {
    await race('Frühlingsrennen', 100, { t_total: '5:00', t_run: '1:45:30' }); await race('Sommerrennen', 163);
    await has(page, /Ziel 5:00 h · Laufen 1:45:30 \(5:00 min\/km\) · übrig für Schwimmen, Rad und Wechsel: 3:14:30 h/);
    await has(page, /Wochen bis Frühlingsrennen[^]*Wochen bis Sommerrennen[^]*Erholung[^]*Tapering/); await has(page, /Deine Obergrenze: 20 h/);
  });
  await inspect(page, `${tag}-saison`);
  await step('Wettkampf ändern behält Zielzeit', async () => { await page.click('[data-race]:has-text("Frühlingsrennen")'); assert.equal(await page.inputValue('#sheet [name=t_total]'), '5:00'); await ok(); await has(page, /Ziel 5:00 h/); });
  await page.click('#tabs [data-tab=home]'); await inspect(page, `${tag}-uebersicht`);
  await page.context().close();
}
// ---------- Mehr: Suche und eigene Trainingsbereiche ----------
for (const [width, theme] of [[375, 'dark'], [390, 'light'], [1280, 'dark']]) {
  if (!mine()) continue;
  const s = await normal(), page = await open(s, { width, theme }), tag = `${width}-${theme}-bereiche`, sheet = () => page.innerText('#sheet'), f = (i, k) => page.locator(`#areas [data-i="${i}"] [data-zf=${k}]`);
  const start = async key => { await page.click(`[data-z=edit][data-key=${key}]`); await page.waitForTimeout(320); }, save = async () => { await page.click('#areas .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); };
  await s.call('PUT', '/v1/profile', { perf: { ftp: 200, runPace: 300, css: 100 } }); await page.goto(HOME); await settle(page); await go(page, 'more');
  await step(`${tag}: Suche`, async () => {
    await page.fill('#find', 'ftp'); assert.deepEqual(await page.locator('.mrow:visible > .names').allInnerTexts(), ['Leistungswerte']); await inspect(page, `${tag}-suche`);
    await page.fill('#find', 'xyz'); await has(page, /Dazu gibt es keine Einstellung/); await page.fill('#find', ''); assert.ok(await page.locator('.mrow:visible').count() > 12);
  });
  await more(page, 'areas'); await inspect(page, `${tag}-vorher`); await start('ftp'); await inspect(page, `${tag}-fenster`);
  const zone = async (i, name, from, to) => { await f(i, 'name').fill(name); await f(i, 'from').fill(from); await f(i, 'to').fill(to); }, both = async i => [await f(i, 'from').inputValue(), await f(i, 'to').inputValue()], calc = async (m, type) => { if (type) await page.selectOption('[data-zc=type]', type); await page.selectOption('[data-zc=method]', m); await page.click('[data-z=calc]'); };
  await step(`${tag}: nur 3 und 5 Zonen`, async () => assert.ok((await page.locator('[data-zc=method] option').allInnerTexts()).slice(1).every(t => /^[35] Zonen/.test(t) && !/Coggan/.test(t))));
  await step(`${tag}: Methode berechnen`, async () => { await calc('three'); assert.equal(await page.locator('.arow').count(), 3); assert.deepEqual(await both(1), ['152', '199']); await page.fill('[data-zp=thr]', '210'); assert.deepEqual(await both(2), ['210', '']); await page.fill('[data-zp=thr]', '200'); });
  await step(`${tag}: Methode gespeichert`, async () => { await save(); await has(page, /3 Zonen \(LIT, MIT, HIT\), Schwellenleistung[^]*\nMIT\s+152 bis 199 W/); assert.equal((await s.get('/v1/export')).data.profile.areas.ftp.basis, 'thr'); });
  await step(`${tag}: Schwimmen`, async () => { await start('css'); assert.deepEqual((await page.locator('[data-zc=method] option').allInnerTexts()).slice(1), ['5 Zonen TRIAHOLIC', '3 Zonen (LIT, MIT, HIT)']); await calc('triaholic'); assert.deepEqual([await both(1), await both(3), await both(4)], [['1:50', '1:47'], ['1:42', '1:38'], ['1:37', '']]); await calc('three'); assert.deepEqual(await both(1), ['1:46', '1:41']); await inspect(page, `${tag}-schwimmen`); await page.click('#areas .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); });
  await step(`${tag}: nichts nach Friel`, async () => { await start('lthrRide'); assert.deepEqual((await page.locator('[data-zc=method] option').allInnerTexts()).slice(1), ['5 Zonen (KB, GA1, GA2, EB, SB)', '3 Zonen (LIT, MIT, HIT)']); await page.click('#sheet [data-act=close]'); await page.waitForSelector('#sheet', { state: 'hidden' }); });
  await start('ftp'); await calc('triaholic'); assert.equal(await f(0, 'name').inputValue(), 'Regeneration (RE)');
  await step(`${tag}: eigene Bereiche mit Überschneidung`, async () => {
    await zone(0, 'Regeneration', '90', '111'); await zone(4, 'Spitze', '212', '300'); for (const [i, n, a, b] of [[5, 'Anaerob <i>', '242', '301'], [6, 'Kraftausdauer', '170', '195']]) { await page.click('#areas [data-z=add]'); await zone(i, n, a, b); await f(i, 'name').blur(); }
    assert.match(await page.innerText('#anote'), /Selbst festgelegt/); assert.ok(await page.locator('.arow[data-i="6"].extra').count()); await page.click('#alevels summary'); await inspect(page, `${tag}-eigene`);
  });
  await step(`${tag}: fragt vor dem Verwerfen`, async () => { await page.click('#sheet [data-act=close]'); assert.match(await sheet(), /Noch nicht gespeichert/); });
  await step(`${tag}: falsche Grenzen`, async () => { await f(6, 'to').fill('100'); await page.click('#areas .btn.main'); await page.waitForFunction(() => /höher enden/.test(document.querySelector('#areas .error').textContent)); await f(6, 'to').fill('195'); });
  await step(`${tag}: gespeichert`, async () => { await save(); await has(page, /Eigene Bereiche[^]*\nAnaerob <i>\s+242 bis 301 W[^]*\nKraftausdauer\s+170 bis 195 W/); const r = (await s.get('/v1/export')).data.profile.areas.ftp.rows; assert.equal(r.length, 7); assert.equal(r[6].extra, true); assert.equal(r[6].level, 4); }); await inspect(page, `${tag}-nachher`);
  await step(`${tag}: erneut öffnen`, async () => { await start('ftp'); assert.deepEqual(await both(6), ['170', '195']); assert.deepEqual(await both(0), ['90', '111']); await page.click('#sheet [data-act=close]'); await page.waitForSelector('#sheet', { state: 'hidden' }); });
  await step(`${tag}: Ruhe- und Maximalpuls`, async () => { await start('lthrRun'); await page.fill('[data-zp=hrMax]', '190'); await page.fill('[data-zp=hrRest]', '50'); await calc('five', 'hrr'); assert.deepEqual(await both(1), ['134', '147']); await inspect(page, `${tag}-puls`); await save(); await has(page, /Maximal- und Ruhepuls[^]*ab 176/); assert.equal((await s.get('/v1/export')).data.profile.perf.hrRest, 50); assert.equal((await s.get('/v1/export')).data.profile.perf.ftp, 200); });
  await step(`${tag}: Pace selbst festlegen`, async () => { await start('runPace'); await calc('triaholic'); assert.deepEqual(await both(1), ['7:15', '6:16']); assert.deepEqual(await both(3), ['5:19', '4:44']); assert.deepEqual(await both(4), ['4:43', '']); await inspect(page, `${tag}-triaholic`); assert.ok(!/Friel/.test(await sheet())); await f(3, 'name').fill('Marathon'); await f(3, 'from').fill('5:21'); await f(2, 'to').fill('5:22'); await inspect(page, `${tag}-pace`); await save(); await has(page, /\nMarathon\s+5:21 bis /); });
  await go(page, 'cal'); await page.locator('[data-plan-new]').last().click(); await page.waitForSelector('#build'); await page.click('#build .chip:has([value=ride])'); await page.click('#bpal [data-k=steady]');
  await step(`${tag}: Baukasten`, async () => {
    const z = page.locator('#bsteps [data-f=zone]'); assert.match(await z.locator('option:checked').innerText(), /^Grundlage/); assert.doesNotMatch(await z.innerText(), /Bereich \d/); const heads = () => page.locator('#bsteps [data-f=zone] optgroup').evaluateAll(l => l.map(g => `${g.label}: ${g.children.length}`)); assert.deepEqual(await heads(), ['Nach Leistung: 7']); await page.click('#build .chip:has([value=run])'); assert.deepEqual(await heads(), ['Nach Pace: 5', 'Nach Herzfrequenz: 5']); await page.click('#build .chip:has([value=ride])'); await z.selectOption('ftp:6'); await page.locator('#bsteps [data-f=value]').fill('10'); assert.match(await page.innerText('#bsteps'), /Anaerob <i>[^]*Bei dir 242 bis 301 W/); assert.equal(await page.locator('#bsteps [data-f=lo]').inputValue(), '121'); await inspect(page, `${tag}-baukasten`);
    await page.click('#build .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.locator('button.plan.s-ride').last().click(); await page.waitForTimeout(320); assert.match(await sheet(), /Anaerob <i>[^]*242 bis 301 W/); await inspect(page, `${tag}-einheit`); await page.click('#sheet [data-act=close]');
  });
  await step(`${tag}: zurück zu Richtwerten`, async () => { await more(page, 'areas'); await start('ftp'); await page.click('[data-z=reset]'); await page.click('[data-z=reset]'); await page.waitForSelector('#sheet', { state: 'hidden' }); assert.equal((await s.get('/v1/export')).data.profile.areas.ftp, undefined); });
  await page.context().close();
}

// Neue App mit gespeicherten Werten eines älteren Servers (ohne Profil).
if (mine()) {
  const s = await normal(); await s.post('/v1/race', { name: 'Alt', date: addDays(T, 90), type: 'middle' });
  const last = (await s.get('/v1/summary')).data; delete last.profile; delete last.zones; last.season.weeks.forEach(w => delete w.race); last.season.races.forEach(r => { delete r.pace; delete r.goal; });
  const page = await open(s, { width: 375, last }); page.net.down = true;
  await page.goto(HOME); await settle(page); await inspect(page, '375-alt-uebersicht'); await page.click('#tabs [data-tab=more]'); await inspect(page, '375-alt-mehr');
  await page.click('#tabs [data-tab=cal]'); await page.click('[data-cal=season]'); await step('Älterer Saisonplan', async () => has(page, /Wochen bis Alt[^]*Tapering/)); await inspect(page, '375-alt-saison');
  await page.context().close();
}

// ---------- Multisport ----------
for (const width of [375, 1280]) {
  if (!mine()) continue;
  const s = await normal({ garmin: { acts: [activity(9, y, '09:00', 'multi_sport', 130, { name: 'Koppeltraining', distance: 45000 })] } });
  const page = await open(s, { width, theme: width < 900 ? 'dark' : 'light' });
  await page.goto(HOME); await settle(page); await page.click('#tabs [data-tab=cal]');
  await step('Multisport im Kalender', async () => { await has(page, /Multisport[^]*Koppeltraining/); assert.equal(await page.locator('.sum.s-multi').count(), 1); });
  await inspect(page, `${width}-multisport`);
  await page.click('[data-plan-new]'); await page.waitForTimeout(320);
  await step('Multisport planbar', async () => assert.equal(await page.locator('#build [name=bsport][value=multi]').count(), 1));
  await inspect(page, `${width}-multisport-planen`);
  await page.context().close();
}
// Neue App mit gespeicherten Werten eines älteren Servers (ohne Multisport).
if (mine()) {
  const s = await normal(), last = (await s.get('/v1/summary')).data;
  for (const w of last.calendar) delete w.sums.multi;
  const page = await open(s, { width: 375, last }); page.net.down = true;
  await page.goto(HOME); await settle(page); await page.click('#tabs [data-tab=cal]');
  await step('Ältere Werte im Kalender', async () => has(page, /Diese Woche/)); await inspect(page, '375-aelterer-server');
  await page.context().close();
}

// ---------- KI-Plan ----------
for (const width of [375, 1280]) {
  if (!mine()) continue;
  const s = await normal(), tag = `${width}-ki`;
  const page = await open(s, { width, theme: width < 900 ? 'dark' : 'light' });
  await page.goto(HOME); await settle(page);
  await page.click('#tabs [data-tab=cal]');
  await page.click('[data-ai]'); await page.waitForTimeout(320);
  await step('Ohne Schlüssel', async () => assert.match(await page.locator('#sheet').innerText(), /ANTHROPIC_API_KEY/));
  await inspect(page, `${tag}-ohne-schluessel`);
  await page.click('#sheet [data-act=close]');
  const ai = fakeAI(s);
  await page.click('[data-act=reload]'); await settle(page);
  await page.click('[data-ai]'); await page.waitForTimeout(320);
  await inspect(page, `${tag}-ziel`);
  await step('Ziel eintragen', async () => {
    await page.click('#sheet .chip:has-text("Zielzeit")'); await page.locator('#sheet fieldset').nth(1).locator('.chip:has-text("Schwimmen")').click();
    assert.equal(await page.inputValue('#sheet [name=f_swim]'), '30'); assert.equal(await page.inputValue('#sheet [name=f_ride]'), '30');
    await page.fill('#sheet [name=f_run]', '50'); await page.click('#sheet .btn.main'); assert.match(await page.locator('#sheet .error').innerText(), /100/);
    await page.fill('#sheet [name=f_run]', '30'); await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  });
  await page.click('[data-ai]'); await page.waitForTimeout(320);
  await inspect(page, `${tag}-erstellen`);
  await step('Entwurf', async () => { await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet [data-act=aiapply]'); assert.match(await page.locator('#sheet').innerText(), /Technik <b>/); });
  await page.waitForTimeout(320); await inspect(page, `${tag}-entwurf`);
  await step('Entwurf: Ablauf', async () => { await page.locator('#sheet summary').first().click(); const t = await page.innerText('#sheet'); assert.match(t, /12 × 100 m/); assert.match(t, /Zone 4, Schwelle/); assert.match(t, /gleichmäßig <i>/); assert.match(t, /20 s Pause/); assert.match(t, /Leistungswerte einträgst/); });
  await inspect(page, `${tag}-entwurf-ablauf`);
  await step('Übernehmen', async () => { await page.click('#sheet [data-act=aiapply]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await has(page, /Dauerlauf/); });
  await inspect(page, `${tag}-kalender`);
  // Ausführlicher Plan mit Profil: im Hintergrund, Fenster zwischendurch zu
  await s.call('PUT', '/v1/profile', { perf: { ftp: 200, runPace: 300, css: 100, lthrRide: 160, lthrRun: 170 }, time: { max: 20, days: [{}, { rest: true }] } }); await page.click('[data-act=reload]'); await settle(page);
  await page.click('[data-ai]'); await page.waitForTimeout(320); await page.click('#sheet [data-act=goal]'); await page.waitForSelector('#goal'); await page.click('.chip:has([name=style][value="8020"])'); await page.waitForTimeout(320); await page.locator('#goal [name=style]').first().scrollIntoViewIfNeeded(); await inspect(page, `${tag}-prinzip`); await page.click('#goal .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step('Prinzip gespeichert', async () => { assert.equal((await s.get('/v1/summary')).data.goal.style, '8020'); await page.click('[data-ai]'); assert.equal(await page.locator('#ai [name=style]:checked').getAttribute('value'), '8020'); await page.click('#sheet [data-act=close]'); });
  let go; ai.full = true; ai.wait = new Promise(r => { go = r; });
  await page.click('[data-ai]'); await page.waitForTimeout(320); await page.click('#sheet .btn.main'); await page.waitForSelector('#aiwait'); await page.waitForTimeout(320); await inspect(page, `${tag}-warten`); await step('Knopf bei einer Woche', async () => { assert.equal(await page.textContent('#calai'), 'KI plant …'); assert.equal(await page.isDisabled('#calai'), true); });
  await page.click('#sheet [data-act=close]'); await step('Entwurf läuft', () => has(page, /Die KI plant gerade/));
  page.net.down = true; await page.waitForTimeout(1500); page.net.down = false; go(); ai.wait = null;
  await step('Entwurf wartet', async () => { await page.waitForFunction(() => /Entwurf ist fertig/.test(document.querySelector('#main').innerText)); }); await settle(page); await inspect(page, `${tag}-fertig`);
  await page.click('[data-act=aishow]'); await page.waitForSelector('#sheet [data-act=aiapply]'); await page.waitForTimeout(320);
  await step('Hinweise und Summe', async () => { const t = await page.innerText('#sheet'); assert.match(t, /Dienstag ist in deinem Profil ein Ruhetag/); assert.match(t, /Zusammen \d+:\d\d h, gewünscht/); assert.match(t, /\d+ % locker, \d+ % intensiv/); assert.match(t, /dein Konzept: rund 80 % locker/); assert.match(t, /Locker je Sportart: Schwimmen \d+ %, Rad \d+ %, Laufen \d+ %/); });
  await page.evaluate(() => document.querySelectorAll('#sheet details').forEach(d => { d.open = true; })); await inspect(page, `${tag}-entwurf-voll`);
  await page.click('#sheet [data-act=aiapply]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.click('button.plan.s-multi'); await page.waitForTimeout(320); await step('Koppeltraining ansehen', async () => { const t = await page.innerText('#sheet'); assert.match(t, /Rad: 4 × 8 min/); assert.match(t, /182 bis 211 W/); assert.match(t, /Laufen: 20 min/); assert.match(t, /Puls \d+ bis \d+/); }); await inspect(page, `${tag}-koppeln`);
  await page.click('[data-plan-edit]'); await page.waitForSelector('#plan'); await page.waitForTimeout(320); await inspect(page, `${tag}-aendern`); await page.fill('#plan [name=name]', 'Umbenannt'); await page.fill('#plan [name=time]', '17:30'); await page.click('#plan .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step('Uhrzeit im Kalender', async () => assert.match(await page.innerText('button.plan.s-multi'), /17:30 Uhr/)); await page.locator('button.plan.s-multi').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.argv[2]}/${tag}-uhrzeit.png` }); await page.click('button.plan.s-multi'); await step('Ablauf bleibt beim Ändern', async () => assert.match(await page.innerText('#sheet'), /Umbenannt[^]*, 17:30 Uhr[^]*4 × 8 min/)); await page.click('#sheet [data-act=close]');
  await page.click('button.plan.s-strength'); await page.waitForTimeout(320); await step('Krafteinheit ansehen', async () => { await page.waitForSelector('#kplan .exrow'); assert.match(await page.innerText('#sheet'), /KI-Coach ausgewählt[^]*Ganzkörper · \d Übungen/); assert.doesNotMatch(await page.innerText('#sheet'), /8 bis 10/); }); await step('Kraft ohne Zonen-Hinweis', async () => assert.doesNotMatch(await page.innerText('#sheet'), /Leistungswerte/)); await inspect(page, `${tag}-kraft`); await page.click('#sheet [data-act=close]');
  await more(page, 'cost'); await page.click('[data-act=budget]'); await page.waitForTimeout(320); await inspect(page, `${tag}-grenze`);
  await step('Kostengrenze', async () => { await page.fill('[name=usd]', 'x'); await page.click('#budget .btn.main'); assert.match(await page.innerText('#sheet .error'), /Betrag/); await page.fill('[name=usd]', '0,30'); await page.click('#budget .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); await has(page, /0,34 US-Dollar[^]*Grenze 0,30/); });
  await inspect(page, `${tag}-kosten`); await page.click('#tabs [data-tab=cal]'); await page.click('[data-ai]'); await page.waitForTimeout(320); await page.click('#sheet .btn.main');
  await step('Grenze greift', () => page.waitForFunction(() => /Kostengrenze/.test(document.querySelector('#sheet .error')?.textContent))); await s.call('PUT', '/v1/settings', { aiBudget: null }); await page.click('#sheet [data-act=close]');
  // KI-Coach mit Beschwerden: Angaben, Zustimmung, Prüfung, neue Übung, Tauschen, Datenbank, Training
  const pick = (name, v) => page.locator(`#sheet .chip:has([name=${name}][value="${v}"])`).click();
  await page.click('[data-ai]'); await page.waitForTimeout(320); await page.locator('#ai details summary').first().click(); await pick('focus', 'knie'); await pick('focus', 'rumpf'); await step('Zustimmung erst mit Text', async () => assert.equal(await page.locator('#sheet [name=noteok]:visible').count(), 0)); await page.fill('#sheet [name=note]', 'zieht <b> beim Treppensteigen');
  await step('Beschwerden: Zustimmung fehlt', async () => { await page.click('#sheet .btn.main'); assert.match(await page.innerText('#sheet .error'), /stimme zu/); }); await page.click('#sheet label.check'); await inspect(page, `${tag}-beschwerden`);
  await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet [name=addex]'); await page.waitForTimeout(320); await page.evaluate(() => document.querySelectorAll('#sheet details').forEach(d => { d.open = true; })); await inspect(page, `${tag}-pruefung`);
  await step('Prüfung im Entwurf', async () => { const t = await page.innerText('#sheet'); assert.match(t, /Schwerpunkte Kraft: Rumpf, Knie|Schwerpunkte Kraft: Knie, Rumpf/); assert.match(t, /Deine Angaben: zieht <b> beim Treppensteigen/); assert.match(t, /Weniger Druck aufs Knie <b>/); assert.match(t, /Nicht mehr dabei: Kniebeuge/); assert.match(t, /Belastet das Knie wenig/); assert.match(t, /Neue Übungen[^]*Brücke halten <i>/); });
  await page.click('#sheet [data-act=aiapply]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step('Neue Übung gespeichert', async () => assert.equal(s.storage.map.get('uebungen').length, 1));
  await page.click('button.plan.s-strength'); await page.waitForSelector('#kplan .exrow'); await page.waitForTimeout(320); await page.click('#sheet .exrow:has-text("Glute Bridge")'); await page.waitForTimeout(320); await inspect(page, `${tag}-grund`); await step('Grund aus der Prüfung', async () => assert.match(await page.innerText('#sheet'), /Aus der Prüfung: Belastet das Knie wenig/));
  await page.click('[data-k=swap]'); await inspect(page, `${tag}-coach-tauschen`); await page.click('#sheet [data-k=swapto]'); await page.waitForSelector('#kplan .exrow'); await step('Im Plan getauscht', async () => { assert.doesNotMatch(await page.innerText('#kplan'), /Glute Bridge/); assert.equal(Object.keys(s.storage.map.get('kraft')?.swaps || {}).length, 0); });
  await page.click('#sheet .exrow:has-text("Brücke halten")'); await page.waitForTimeout(320); await inspect(page, `${tag}-neue-uebung`); await step('Neue Übung ansehen', async () => { assert.match(await page.innerText('#sheet'), /Brücke halten <i>[^]*KI vorgeschlagen[^]*Rückenlage/); assert.equal(await page.locator('#sheet .anim-box').count(), 0); }); await page.click('#sheet [data-act=close]');
  // Heute trainieren: Die neue Übung läuft im Trainingsbegleiter und zählt für die Muskeln.
  const mine2 = [...s.storage.map.values()].find(p => p?.sport === 'strength' && p.exercises); await s.storage.put('p:' + mine2.id, { ...mine2, date: T, exercises: mine2.exercises.filter(e => e.id.startsWith('ki_')) }); await page.click('[data-act=reload]'); await settle(page); await page.click('#tabs [data-tab=home]'); await page.waitForSelector('[data-k=startplan]'); await page.click('[data-k=startplan]'); await page.waitForTimeout(250); await inspect(page, `${tag}-coach-training`);
  while (!await page.locator('#kfinish').count()) { if (await page.locator('[data-k=skiprest]').count()) await page.click('[data-k=quit]'); else await page.click('[data-k=byhand]'); } await page.click('#kfinish .btn.main'); await page.waitForFunction(() => /gespeichert/i.test(document.body.innerText)); await page.waitForTimeout(500);
  await step('Coach-Training gespeichert', async () => { const x = [...s.storage.map.entries()].find(([k]) => k.startsWith('s:fw-'))?.[1]; assert.equal(x.unit, mine2.id); assert.deepEqual(x.exercises[0].muscles.primary, ['glutes', 'hams']); });
  await more(page, 'strength'); await page.click('[data-k=library]'); await page.waitForTimeout(320); await page.locator('#sheet [data-k=lib]:has-text("Brücke halten")').scrollIntoViewIfNeeded(); await inspect(page, `${tag}-datenbank`); await page.click('#sheet [data-k=lib]:has-text("Brücke halten")'); await page.click('[data-k=exdel]'); await page.click('[data-k=exdel]'); await page.waitForSelector('[data-klib]');
  await step('Übung gelöscht', async () => { assert.equal(s.storage.map.get('uebungen').length, 0); assert.doesNotMatch(await page.innerText('#sheet'), /Brücke halten/); }); await page.click('#sheet [data-act=close]'); await page.click('#tabs [data-tab=cal]');
  // KI-Plan entfernen: erst nach der Rückfrage, Eigenes bleibt.
  const own = 'p:selbst'; await s.storage.put(own, { id: 'selbst', date: T, sport: 'run', name: 'Selbst geplant', note: '', dur: 1800, dist: 0, created: 1 }); await page.click('[data-act=reload]'); await settle(page); const before = [...s.storage.map.keys()].filter(k => k.startsWith('p:')).length;
  await page.click('[data-ai]'); await page.locator('#sheet [data-act=aiclearask]').scrollIntoViewIfNeeded(); await page.waitForTimeout(320); await inspect(page, `${tag}-entfernen-knopf`); await page.click('[data-act=aiclearask]'); await page.waitForTimeout(320); await inspect(page, `${tag}-entfernen`); await step('Entfernen fragt nach', async () => { assert.match(await page.innerText('#sheet'), /offene Einheiten? der KI/); await page.click('#sheet .btn[data-act=close]'); assert.equal([...s.storage.map.keys()].filter(k => k.startsWith('p:')).length, before); });
  await page.click('[data-ai]'); await page.click('[data-act=aiclearask]'); await page.waitForTimeout(320); await page.click('[data-act=aiclear]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step('KI-Plan entfernt', async () => { assert.equal(s.storage.map.has(own), true); assert.deepEqual([...s.storage.map.values()].filter(p => p?.ai && p.date >= T).map(p => p.id), [mine2.id]); await has(page, /Selbst geplant/); await page.click('[data-ai]'); assert.equal(await page.locator('[data-act=aiclearask]').count(), 0); await page.click('#sheet [data-act=close]'); }); await inspect(page, `${tag}-entfernt`);
  ai.empty = true; await page.click('[data-ai]'); await page.waitForTimeout(320); await page.click('#sheet .btn.main'); await page.waitForSelector('#sheet .foot [data-act=aidiscard]');
  await step('Leerer Entwurf', async () => assert.equal(await page.locator('#sheet [data-act=aiapply]').count(), 0));
  await page.click('#sheet .foot [data-act=aidiscard]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step('Verworfen', async () => assert.equal((await s.get('/v1/ai-draft')).data.draft, null));
  await page.click('[data-cal=season]'); await step('Ziel in der Saison', async () => has(page, /Schwimmen 30 %/)); await inspect(page, `${tag}-saison`);
  await page.context().close();
}

// ---------- KI-Plan bis zum Rennen ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'light']]) {
  if (!mine()) continue;
  const s = await normal(), tag = `${width}-rennplan`, ai = fakeAI(s); ai.full = true;
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }); await s.call('PUT', '/v1/profile', { perf: { ftp: 200, runPace: 300 } });
  const page = await open(s, { width, theme }), sheet = () => page.innerText('#sheet'), chip = async (name, v) => { const c = page.locator(`#sheet .chip:has([name=${name}][value="${v}"])`); await c.evaluate(e => e.scrollIntoView({ block: 'center' })); await c.click(); };
  await page.goto(HOME); await settle(page); await go(page, 'cal'); await page.waitForSelector('[data-ai]'); await page.waitForTimeout(300); await step(`${tag}: nur ein Knopf`, async () => assert.deepEqual(await page.locator('.calbar [data-ai]').allInnerTexts(), ['KI-Coach'])); await inspect(page, `${tag}-woche`); await page.click('[data-ai]'); await page.waitForTimeout(320); await inspect(page, `${tag}-einewoche`);
  await page.click('[data-rp=start]'); await step(`${tag}: ohne Rennen`, async () => assert.match(await sheet(), /Trag zuerst das Rennen ein/)); await page.click('[data-rp=newrace]'); await page.waitForTimeout(320);
  await step(`${tag}: Rennen anlegen`, async () => {
    await page.fill('#race [name=name]', 'Herbst <b> Marathon'); await page.fill('#race [name=date]', addDays(T, 33)); assert.equal(await page.inputValue('#race [name=peak]'), '9');
    await chip('rsport', 'road'); assert.equal(await page.locator('#race [name=km]:visible').count(), 1); await inspect(page, `${tag}-rennrad`); await chip('rsport', 'run'); assert.equal(await page.inputValue('#race [name=peak]'), '6'); assert.equal(await page.locator('#race [name=km]:visible').count(), 0); await chip('type', 'run_marathon'); assert.equal(await page.inputValue('#race [name=peak]'), '9');
    await page.locator('#race details summary').click(); assert.equal(await page.locator('#race [name=t_swim]:visible').count(), 0); await page.fill('#race [name=t_total]', '3:30'); await inspect(page, `${tag}-rennen`); await page.click('#race .btn.main'); await page.waitForSelector('#rpstart');
  });
  await page.waitForTimeout(320); await inspect(page, `${tag}-wahl`);
  await step(`${tag}: Vorgaben`, async () => {
    let t = await sheet(); assert.match(t, /Herbst <b> Marathon/); assert.match(t, /Laufen, Marathon/); assert.match(t, /5 Wochen, geschätzt etwa 1,00 US-Dollar/); assert.equal(await page.inputValue('#rpstart [name=m_run]'), '70');
    await chip('rpfrom', 'next'); assert.match(await sheet(), /4 Wochen, geschätzt/); await chip('rpfrom', 'this'); assert.match(await sheet(), /5 Wochen, geschätzt/);
    await chip('rsport', 'tri'); assert.equal(await page.locator('#rpstart [name=m_run]:visible').count(), 0); await chip('rsport', 'gravel'); assert.equal(await page.inputValue('#rpstart [name=m_ride]'), '85'); await page.fill('#rpstart [name=km]', '95'); await chip('rsport', 'run'); await chip('type', 'run_marathon');
    await chip('style', 'thr'); assert.equal(await page.locator('#rpstart [name=style]').count(), 5); await inspect(page, `${tag}-konzept`); await chip('style', 'mix');
    await chip('focus', 'maxkraft'); assert.equal(await page.locator('#rpstart [name=noteok]:visible').count(), 0); await page.fill('#rpstart [name=note]', 'keine <b> Klimmzüge'); assert.match(await sheet(), /geschätzt etwa 2,00 US-Dollar/); await page.click('#rpstart .btn.main'); assert.match(await page.innerText('#sheet .error'), /stimme zu/); await inspect(page, `${tag}-infos`); await page.fill('#rpstart [name=note]', ''); assert.match(await sheet(), /geschätzt etwa 1,00 US-Dollar/);
    await page.fill('#rpstart [name=m_run]', '60'); await page.click('#rpstart .btn.main'); assert.match(await page.innerText('#sheet .error'), /100/); await page.fill('#rpstart [name=m_run]', '70');
  });
  await page.click('#rpstart .btn.main'); await page.waitForSelector('#rplan'); await step(`${tag}: läuft`, async () => { await page.waitForFunction(() => /0 von 5 Wochen fertig[^]*Woche 5/.test(document.querySelector('#sheet').innerText)); }); await inspect(page, `${tag}-laeuft`);
  await s.alarm(); await s.alarm(); await step(`${tag}: Fortschritt`, () => page.waitForFunction(() => /2 von 5 Wochen fertig/.test(document.querySelector('#sheet').innerText)));
  await page.click('[data-rp=stop]'); await page.waitForSelector('[data-rp=go]'); await inspect(page, `${tag}-angehalten`); await page.click('#sheet [data-act=close]'); await step(`${tag}: Karte`, () => has(page, /Plan bis zum Rennen ist angehalten[^]*2 von 5 Wochen/)); await inspect(page, `${tag}-karte`);
  await page.click('[data-rp=show]'); await page.waitForSelector('[data-rp=go]'); await page.click('[data-rp=go]'); await page.waitForSelector('[data-rp=stop]'); for (let i = 0; i < 4; i++) await s.alarm();
  await page.waitForSelector('#rplan .btn.main[data-rp=apply]', { timeout: 20000 }); await page.locator('#rplan summary').first().click(); await page.waitForTimeout(100); await step(`${tag}: Entwurf`, async () => { const t = await sheet(); assert.match(t, /Woche 1 ab 9\. März/); assert.match(t, /Wettkampfwoche/); assert.match(t, /Dauerlauf/); assert.doesNotMatch(t, /Technik <b>|Koppeltraining/); }); await inspect(page, `${tag}-entwurf`);
  await page.click('[data-rp=apply]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: im Kalender`, async () => { await has(page, /Dauerlauf/); assert.equal(await page.locator('.calbar [data-ai]').count(), 1); assert.equal((await s.get('/v1/summary')).data.goal.style, 'mix'); assert.ok([...s.storage.map.values()].filter(p => p?.ai).length >= 8); }); await inspect(page, `${tag}-kalender`);
  await page.click('[data-cal=season]'); await step(`${tag}: Saison`, () => has(page, /Laufen, Marathon[^]*Ziel 3:30 h \(4:59 min\/km\)/)); await inspect(page, `${tag}-saison`);
  await page.click('[data-cal=week]'); await page.click('[data-ai]'); await page.click('[data-rp=start]'); await page.waitForSelector('#rpstart'); await page.click('#rpstart .btn.main'); await page.waitForSelector('#rplan'); await page.click('[data-rp=discard]'); await page.click('[data-rp=discard]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: verworfen`, () => { assert.equal(s.storage.map.has('rennplan'), false); });
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- KI-Plan in Blöcken: weiterplanen, Angaben, Vorschlag ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'light']]) {
  if (!mine()) continue;
  const s = await normal(), tag = `${width}-bloecke`, ai = fakeAI(s); ai.full = true;
  await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 30, ride: 30, run: 30, strength: 10 } }); await s.post('/v1/race', { name: 'Sommer <b> Tri', date: addDays(T, 110), type: 'olympic', prio: 'A' });
  await s.call('PUT', '/v1/profile', { body: { gear: 'TRX und Kettlebell <b>' } });
  const page = await open(s, { width, theme }), sheet = () => page.innerText('#sheet'), on = () => page.waitForSelector('[data-rp=change]'), finish = async () => { for (let i = 0; i < 40 && s.storage.map.get('rennplan')?.state === 'run'; i++) { s.later(6); await s.alarm(); } };
  const jump = async t => { s.clock.now = Date.parse(t); await page.clock.setFixedTime(s.clock.now); await s.pushCron(); await page.reload(); await settle(page); await go(page, 'cal'); await page.waitForSelector('[data-ai]'); };
  await page.goto(HOME); await settle(page); await go(page, 'cal'); await page.waitForSelector('[data-ai]'); await page.click('[data-ai]'); await page.click('[data-rp=start]'); await page.waitForSelector('#rpstart');
  await step(`${tag}: Kosten`, async () => { assert.match(await sheet(), /Zuerst 4 von 16 Wochen, geschätzt etwa 0,80 US-Dollar/); assert.match(await sheet(), /stößt du später selbst an/); assert.equal(await page.isChecked('[name=auto]'), false); await page.check('[name=auto]'); assert.match(await sheet(), /Alle 16 Wochen zusammen kosten geschätzt etwa 2,00 US-Dollar/); });
  await step(`${tag}: Zustimmung`, async () => { assert.equal(await page.isChecked('#rpstart [name=share]'), false); await page.locator('#rpstart [name=share]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.argv[2]}/${tag}-zustimmung.png` }); await page.check('#rpstart [name=share]'); });
  await page.locator('[name=auto]').evaluate(e => e.scrollIntoView({ block: 'center' })); await inspect(page, `${tag}-start`); await page.click('#rpstart .btn.main'); await page.waitForSelector('#rplan'); await finish(); await page.waitForSelector('#rplan [data-rp=apply].main', { timeout: 30000 });
  await step(`${tag}: Ergänzungen an die KI`, () => { assert.equal(s.storage.map.get('profile').body.ai, T); assert.equal(JSON.parse(ai.calls[0].body.messages[0].content).krafttraining.ergänzungen, 'TRX und Kettlebell <b>'); });
  await step(`${tag}: Vorschlag`, async () => { const t = await sheet(); assert.match(t, /Der Vorschlag ist fertig/); assert.match(t, /Woche 5[^]*h, folgt/); }); await inspect(page, `${tag}-vorschlag`); await page.click('[data-rp=apply]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step(`${tag}: Idee der Woche`, async () => { assert.equal(await page.locator('.wknote').count(), 4); await page.locator('.wknote').first().scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.argv[2]}/${tag}-notiz.png` }); await page.locator('.wknote').nth(1).click(); await page.waitForSelector('[data-act=weeknotedel]'); assert.match(await sheet(), /Ruhige Woche[^]*Warum dieses Krafttraining[^]*Kraft für den Rumpf <i>/); await page.waitForTimeout(320); await inspect(page, `${tag}-notiz-ganz`); await page.click('[data-act=weeknotedel]'); await page.waitForSelector('#sheet', { state: 'hidden' }); assert.equal(await page.locator('.wknote').count(), 3); });
  await step(`${tag}: ruhig im Kalender`, async () => assert.equal(await page.locator('#main [data-rp=show]').count(), 0));
  await page.click('[data-ai]'); await page.click('[data-rp=start]'); await on(); await page.waitForTimeout(320); await step(`${tag}: wartet`, async () => assert.match(await sheet(), /Im Kalender bis 5\. April\. Die nächsten Wochen kommen ab 30\. März als Vorschlag\.[^]*im Kalender[^]*folgt/)); await inspect(page, `${tag}-wartet`);
  await page.click('[data-rp=change]'); await page.waitForSelector('#rpchange'); await page.click('#rpchange .btn.main'); await step(`${tag}: nichts angegeben`, async () => assert.match(await page.innerText('#sheet .error'), /was anders ist/)); await inspect(page, `${tag}-anders`);
  await step(`${tag}: Freitext mit Häkchen`, async () => { assert.equal(await page.isChecked('#rpchange [name=share]'), true); await page.fill('#rpchange [name=note]', 'Knie'); await page.waitForSelector('#hurts:not([hidden])'); await page.fill('#rpchange [name=note]', ''); });
  await page.fill('#rpchange [name=from]', addDays(T, 2)); await page.click('#rpchange .btn.main'); await step(`${tag}: Ende fehlt`, async () => assert.match(await page.innerText('#sheet .error'), /Anfang und Ende/)); await page.fill('#rpchange [name=from]', '');
  await page.locator('#rpchange .chip:has([value=short])').click(); await page.click('#rpchange .btn.main'); await page.waitForSelector('#rplan'); await finish(); await page.waitForSelector('#rplan [data-rp=apply].main', { timeout: 30000 }); await inspect(page, `${tag}-angepasst`); await page.click('[data-rp=apply]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await jump('2026-03-27T10:00:00Z'); await step(`${tag}: Frage`, () => has(page, /Die nächsten Wochen kommen ab 30\. März\. Ist etwas anders, sag es vorher\./)); await inspect(page, `${tag}-frage`);
  await jump('2026-03-30T10:00:00Z'); await step(`${tag}: plant`, () => has(page, /Die KI plant deine nächsten Wochen/));
  await step(`${tag}: Knopf gesperrt`, async () => { assert.equal(await page.innerText('#calai'), 'KI plant …'); assert.equal(await page.isDisabled('#calai'), true); assert.equal(await page.locator('#main [data-rp=show]').count(), 1); assert.equal(await page.isDisabled('[data-side=ai]'), true); assert.equal((await page.textContent('[data-side=ai]')).trim(), 'KI plant …'); await page.evaluate(() => { document.querySelector('#caltoday').hidden = false; document.querySelector('.calbar').classList.add('away'); }); assert.ok(await page.evaluate(() => { const b = document.querySelector('.calbar'), r = [...b.querySelectorAll('.head .btn, .head .icon')].filter(e => e.offsetWidth).at(-1).getBoundingClientRect(); return r.right <= b.getBoundingClientRect().right && b.scrollWidth <= b.clientWidth && document.querySelector('#calai').offsetHeight <= 46; })); });
  await page.screenshot({ path: `${process.argv[2]}/${tag}-knopf.png`, clip: { x: 0, y: 0, width, height: 260 } }); await finish(); await page.reload(); await settle(page); await go(page, 'cal'); await step(`${tag}: nächste da`, async () => { await has(page, /Deine nächsten Wochen sind geplant/); assert.equal(await page.innerText('#calai'), 'KI-Coach'); assert.equal(await page.isDisabled('#calai'), false); }); await page.click('[data-rp=show]'); await page.waitForSelector('#rplan [data-rp=apply]'); await page.click('[data-rp=discard]'); await page.click('[data-rp=discard]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.click('[data-rp=show]'); await on(); await page.waitForTimeout(320); await step(`${tag}: aus`, async () => assert.match(await sheet(), /Automatisch weiterplanen ist aus[^]*Automatisch weiterplanen einschalten[^]*Nächste Wochen planen/)); await inspect(page, `${tag}-aus`); await page.click('[data-rp=auto]'); await step(`${tag}: wieder an`, () => page.waitForFunction(() => /ausschalten/.test(document.querySelector('#sheet').innerText)));
  await page.click('[data-rp=end]'); await page.click('[data-rp=end]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: beendet`, () => { assert.equal(s.storage.map.has('rennplan'), false); assert.ok([...s.storage.map.values()].some(p => p?.ai)); });
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Uhr und Krafttraining zusammengefügt ----------
if (mine()) {
  const y = addDays(T, -1), at = t => localToUtc(y, t, 'Europe/Berlin'), s = await normal({ garmin: { acts: [activity(77, y, '18:00', 'strength_training', 55, { name: 'Oberkörper' })] } });
  await s.post('/v1/sessions', { sessions: [{ id: 'fw-uhr', date: y, start: at('18:04'), end: at('18:52'), name: 'Kraft A', sig: '1', exercises: [{ id: 'goblet_squat', name: 'Goblet Squat', muscles: { primary: ['quads'] }, sets: [{ reps: 10, kg: 20, rir: 2 }] }] }] });
  const page = await open(s, { width: 375 }); await page.goto(HOME); await settle(page); await go(page, 'cal'); const row = page.locator(`[data-date="${y}"] .unit.s-strength`);
  await step('Eine Einheit statt zwei', async () => { assert.equal(await row.count(), 1); assert.match(await row.innerText(), /Kraft A[^]*0:55 h/); assert.doesNotMatch(await page.locator(`[data-date="${y}"]`).innerText(), /Oberkörper/); });
  await row.click(); await page.waitForTimeout(500); await step('Uhr und Übungen in einem Fenster', async () => assert.match(await page.innerText('#sheet'), /18:00 Uhr[^]*Zusammengefügt[^]*Goblet Squat/)); await inspect(page, 'kraft-uhr');
  await page.click('[data-act=pair]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step('Getrennt', async () => { assert.equal(await row.count(), 2); assert.match(await page.locator(`[data-date="${y}"]`).innerText(), /Oberkörper/); });
  await row.filter({ hasText: 'Kraft A' }).click(); await page.waitForTimeout(500); await inspect(page, 'kraft-getrennt'); await page.click('[data-act=pair]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step('Wieder zusammengefügt', async () => assert.equal(await row.count(), 1)); await page.context().close();
}

// ---------- Baukasten und Bibliothek ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'light']]) {
  if (!mine()) continue;
  const tag = `bau-${width}`, s = await normal(), page = await open(s, { width, theme }); page.on('dialog', d => d.dismiss());
  await s.call('PUT', '/v1/profile', { perf: { ftp: 200, runPace: 300, css: 100 } }); await page.goto(HOME); await settle(page); await go(page, 'cal');
  const box = i => page.locator(`#bsteps .bstep[data-i="${i}"]`), f = (i, k) => box(i).locator(`[data-f=${k}]`), sport = k => page.locator(`#sheet .chip:has([name=bsport][value=${k}])`).click(), saveIt = async () => { await page.click('#build .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); };
  await page.click('[data-cal=library]'); await step('Bibliothek leer', async () => { await page.waitForSelector('[data-b=new]'); await has(page, /Noch ist nichts gespeichert/); }); await inspect(page, `${tag}-leer`);
  await page.click('[data-b=new]'); await page.waitForTimeout(320); await inspect(page, `${tag}-neu`);
  await page.click('#bpal [data-k=warm]'); await f(0, 'value').fill('10'); await page.click('#bpal [data-k=steady]');
  await f(1, 'value').fill('4:30'); await f(1, 'repeat').fill('5'); await f(1, 'rest').fill('2'); await f(1, 'zone').selectOption('4');
  await step('Zone mit eigenen Watt', async () => { assert.match(await f(1, 'zone').locator('option:checked').innerText(), /Zone 4, Schwelle/); assert.match(await box(1).innerText(), /Bei dir 182 bis 211 W/); assert.match(await box(1).locator('summary').innerText(), /5 × 4:30 min · Zone 4 · 2 min Pause/); assert.match(await page.innerText('#bsum'), /Zusammen 0:41 h · Belastung ca\. \d+/); });
  await inspect(page, `${tag}-zone`);
  await f(1, 'zone').selectOption('pct'); await f(1, 'lo').fill('88'); await f(1, 'hi').fill('94');
  await step('Eigene Prozent', async () => { assert.match(await box(1).innerText(), /Bei dir 176 bis 188 W/); assert.match(await box(1).locator('summary').innerText(), /88 bis 94 % der FTP/); }); await inspect(page, `${tag}-prozent`);
  await box(1).locator('[data-b=copystep]').click(); await f(2, 'text').fill('zweiter <i>'); await f(2, 'lo').fill('9'); await page.click('#build .btn.main');
  await step('Fehler am Block', async () => assert.match(await page.innerText('#sheet .error'), /20 bis 250/)); await inspect(page, `${tag}-fehler`);
  await f(2, 'lo').fill('110'); await f(2, 'hi').fill(''); await box(2).locator('[data-b=up]').click(); await step('Verschoben', async () => assert.match(await box(1).locator('summary').innerText(), /110 % der FTP/));
  await page.click('#build .btn.main'); await step('Titel fehlt', async () => assert.match(await page.innerText('#sheet .error'), /Titel/));
  await page.click('#sheet header [data-act=close]'); await step('Schließen fragt nach', async () => { assert.match(await page.innerText('#sheet .error'), /Noch nicht gespeichert/); assert.equal(await page.locator('#build').count(), 1); });
  await page.fill('#build [name=name]', 'Schwelle <b>'); await saveIt(); await step('Gespeichert', () => has(page, /Schwelle <b>/));
  // Schwimmen mit Metern
  await page.click('[data-b=new]'); await sport('swim'); await page.click('#bpal [data-k=steady]'); await f(0, 'value').fill('100'); await f(0, 'repeat').fill('8'); await f(0, 'zone').selectOption('3'); await page.fill('#build [name=name]', 'Bahnen'); await page.fill('#build [name=min]', '40');
  await step('Schwimmen: Summe', async () => { assert.match(await page.innerText('#bsum'), /800 m/); assert.doesNotMatch(await f(0, 'zone').innerText(), /FTP/); }); await f(0, 'zone').selectOption('pct'); await f(0, 'lo').fill('96'); await f(0, 'hi').fill('100');
  await step('Schwimmen: Prozent der CSS', async () => { assert.match(await box(0).innerText(), /96 bis 100 % vom CSS-Tempo[^]*Bei dir 1:44 bis 1:40 min\/100 m\. 100 % ist deine CSS/); }); await inspect(page, `${tag}-schwimmen`); await saveIt();
  // Laufen: Prozent vom Schwellentempo, ein Wechsel der Sportart setzt sie zurück
  await page.click('[data-b=new]'); await sport('run'); await page.click('#bpal [data-k=steady]'); await f(0, 'value').fill('20'); await f(0, 'zone').selectOption('pct'); await f(0, 'lo').fill('95'); await f(0, 'hi').fill('');
  await step('Laufen: Prozent der Schwelle', async () => { assert.match(await box(0).innerText(), /95 % vom Schwellentempo[^]*Bei dir 5:16 min\/km/); }); await inspect(page, `${tag}-laufen`);
  await sport('ride'); await step('Wechsel der Sportart', async () => assert.equal(await f(0, 'zone').inputValue(), '2')); await page.click('#sheet header [data-act=close]'); await page.click('#sheet header [data-act=close]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  // Koppeltraining
  await page.click('[data-b=new]'); await sport('multi'); for (const [i, k, v] of [[0, 'ride', '60'], [1, 'run', '20']]) { await page.click('#bpal [data-k=steady]'); await f(i, 'sport').selectOption(k); await f(i, 'unit').selectOption('min'); await f(i, 'value').fill(v); } await page.fill('#build [name=name]', 'Koppeln'); await inspect(page, `${tag}-koppeln`); await saveIt();
  // Kraft
  // Fertige Blöcke, Grafik und Pause mit eigener Vorgabe
  await page.click('[data-b=new]'); await sport('ride'); for (const k of ['cool', 'warm', 'up', 'long']) await page.click(`#bpal [data-k=${k}]`);
  await step('Fertige Blöcke in der richtigen Reihenfolge', async () => { assert.deepEqual(await page.locator('#bsteps .bstep summary .soft').allInnerTexts(), ['Aufwärmen', ...Array(5).fill('Hauptteil'), 'Ausklang']); assert.equal(await page.locator('#bchart .bgroup').count(), 7); assert.match(await page.innerText('#bsum'), /Zusammen 1:16 h/); });
  await f(5, 'lo').fill('88'); await f(5, 'rlo').fill('50'); await f(5, 'rhi').fill('60'); await step('Prozent statt Zone, Pause in Watt', async () => { assert.equal(await f(5, 'zone').inputValue(), 'pct'); assert.match(await box(5).innerText(), /Pause bei dir 100 bis 120 W/); }); await box(5).scrollIntoViewIfNeeded(); await inspect(page, `${tag}-grafik-unten`); await page.locator('#sheet .panel').evaluate(e => { e.scrollTop = 0; }); await inspect(page, `${tag}-grafik`);
  await step('Block in der Grafik antippen', async () => { await page.locator('#bchart .bgroup').first().click(); assert.ok(await box(0).evaluate(e => e.open)); assert.ok(!(await box(5).evaluate(e => e.open))); });
  await page.fill('#build [name=name]', 'Blöcke'); await saveIt(); await page.click('[data-b=open]:has-text("Blöcke")'); await step('Pause gespeichert', async () => assert.match(await page.innerText('#sheet'), /dazwischen 4 min bei 50 bis 60 % der FTP \(100 bis 120 W\)/));
  await page.click('[data-b=change]'); await page.click('[data-b=clear]'); await page.click('[data-b=clear]'); await step('Alle Blöcke gelöscht', async () => assert.equal(await page.locator('#bsteps .bstep').count(), 0)); await page.click('#sheet header [data-act=close]'); await page.click('#sheet header [data-act=close]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.click('[data-b=open]:has-text("Blöcke")'); await page.click('[data-b=remove]'); await page.click('[data-b=remove]'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.click('[data-b=new]'); await sport('strength'); await page.click('#bsteps [data-part=ex]'); await f(0, 'id').selectOption('goblet'); await f(0, 'sets').fill('4'); await page.click('#bsteps [data-part=ex]'); await f(1, 'id').selectOption('goblet'); await page.fill('#build [name=name]', 'Beine'); await page.click('#build .btn.main');
  await step('Doppelte Übung', async () => assert.match(await page.innerText('#sheet .error'), /doppelt/)); await f(1, 'id').selectOption('rdl'); await inspect(page, `${tag}-kraft`); await saveIt();
  await step('Vier Einheiten, Filter', async () => { assert.equal(await page.locator('[data-b=open]').count(), 4); await page.click('[data-b=filter][data-sport=ride]'); assert.equal(await page.locator('[data-b=open]').count(), 1); }); await page.click('[data-b=filter][data-sport=""]'); await inspect(page, `${tag}-bibliothek`);
  // Ansehen, einplanen, im Kalender ändern
  await page.click('[data-b=open]:has-text("Schwelle")'); await page.waitForTimeout(320); await step('Einheit ansehen', async () => assert.match(await page.innerText('#sheet'), /110 % der FTP, Zone 5[^]*220 W[^]*88 bis 94 % der FTP, Zone 4[^]*176 bis 188 W/)); await inspect(page, `${tag}-einheit`);
  await page.fill('#libplan [name=time]', '06:45'); await page.click('#libplan .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.click('[data-cal=week]'); await step('Uhrzeit aus der Bibliothek', async () => assert.match(await page.innerText('button.plan.s-ride:has-text("Schwelle")'), /06:45 Uhr/)); await page.click('button.plan.s-ride:has-text("Schwelle")'); await page.waitForTimeout(320); await inspect(page, `${tag}-im-kalender`);
  await page.click('#sheet [data-b=keep]'); await step('Doppelt speichern geht nicht', () => page.waitForFunction(() => /liegt schon/.test(document.querySelector('#toast').textContent)));
  await page.click('#sheet [data-plan-edit]'); await page.waitForSelector('#plan'); await page.click('[data-b=fromplan]'); await page.waitForSelector('#build'); await box(0).locator('summary').click(); await f(0, 'value').fill('15'); await inspect(page, `${tag}-aus-plan`); await saveIt();
  await step('Ablauf im Kalender geändert', async () => { const p = [...s.storage.map.entries()].filter(([k, p]) => k.startsWith('p:') && p.name === 'Schwelle <b>').map(([, p]) => p); assert.equal(p.length, 1); assert.equal(p[0].steps[0].seconds, 900); assert.equal(p[0].own, true); });
  // „Einheit planen“ führt direkt in den Ablauf, auch für Kraft ohne eigene Übungen
  await page.click('.day.today [data-plan-new]'); await sport('ride'); await page.click('#bpal [data-k=steady]'); await f(0, 'value').fill('40'); await f(0, 'zone').selectOption('2'); await page.fill('#build [name=name]', 'Direkt'); await inspect(page, `${tag}-planen`); await saveIt();
  await page.click('.day.today [data-plan-new]'); await sport('strength'); await page.fill('#build [name=name]', 'Regelkraft'); await page.fill('#build [name=min]', '40'); await saveIt();
  await step('Direkt mit Ablauf geplant', async () => { const p = [...s.storage.map.entries()].filter(([k]) => k.startsWith('p:')).map(([, p]) => p), a = p.find(x => x.name === 'Direkt'); assert.deepEqual([a.date, a.dur, a.steps.length, a.own], [T, 2400, 1, true]); assert.equal(p.find(x => x.name === 'Regelkraft').dur, 2400); });
  await page.click('button.plan.s-strength:has-text("Regelkraft")'); await page.waitForSelector('#kplan .exrow'); await step('Ohne eigene Übungen gelten die Regeln', async () => assert.match(await page.innerText('#sheet'), /Der Kalender legt Tag und Dauer fest/)); await page.click('#sheet [data-act=close]');
  // Kraft einplanen: Übungen als selbst zusammengestellt
  await page.click('[data-cal=library]'); await page.click('[data-b=open]:has-text("Beine")'); await page.click('#libplan .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.click('[data-cal=week]'); await page.click('button.plan.s-strength:has-text("Beine")'); await page.waitForSelector('#kplan .exrow'); await step('Eigene Übungen', async () => assert.match(await page.innerText('#sheet'), /selbst zusammengestellt[^]*Goblet Squat[^]*4 × 10/)); await page.click('#sheet [data-act=close]');
  // Kopieren, ohne Netz, löschen
  await page.click('[data-cal=library]'); await page.click('[data-b=open]:has-text("Bahnen")'); await page.click('[data-b=copy]'); page.net.down = true; await page.click('#build .btn.main'); await step('Ohne Netz bleibt alles stehen', async () => { await page.waitForFunction(() => document.querySelector('#sheet .error').textContent); assert.equal(await page.inputValue('#build [name=name]'), 'Bahnen (Kopie)'); }); page.net.down = false; await saveIt();
  await page.click('[data-b=open]:has-text("Kopie")'); await page.click('[data-b=remove]'); await page.click('[data-b=remove]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step('Gelöscht', async () => assert.equal(await page.locator('[data-b=open]').count(), 4));
  await page.context().close();
}

// ---------- Zustände ----------
const noSync = (d, i) => (i === 0 ? { daily: { wellnessChronology: null } } : {});
const skip = new Set([T]);
const states = {
  'keine-daten': [{ garmin: { nights: 0, acts: [] } }, /Noch keine Daten/],
  aufbau: [{ garmin: { nights: 4, acts: [] } }, /Basis wird aufgebaut/],
  vorlaeufig: [{ garmin: { nights: 9 } }, /vorläufig/],
  'nacht-fehlt': [{ garmin: { skip, day: noSync } }, /Warte auf die Nacht/],
  geschaetzt: [{ garmin: { skip } }, /geschätzt/],
  teilnacht: [{ garmin: { day: (d, i) => (i ? {} : { sleep: { sleepTimeSeconds: 12000 }, daily: { stress: { avgLevel: 20, uncategorizedDurationInMillis: 9000000 } } }) } }, /nur einen Teil der Nacht/],
  'nur-hrv': [{ garmin: { day: (d, i) => (i ? {} : { hrv: { lastNightAvg: 30 }, sleep: { sleepTimeSeconds: 0 } }) } }, /Erholung\n+teilweise erholt[^]*nur die HRV auffällig/],
  rot: [{ garmin: { day: (d, i) => (i ? {} : { hrv: { lastNightAvg: 41 }, sleep: { sleepTimeSeconds: 16000 }, daily: { heartRate: { restingValue: 60 } } }) } }, /\n[12]?\d\n+Erholung\n+wenig erholt/],
  'schluessel-abgelaufen': [{ garmin: { fail: { '/token': 401 } } }, /abgelaufen oder ungültig/],
  'schluessel-fehlt': [{ env: { GARMIN_API_KEY: '' } }, /fehlt der Garmin-Schlüssel/],
  gebremst: [{ garmin: { fail: { '/hrv-service': 429 } } }, /Garmin bremst/],
  teilausfall: [{ garmin: { fail: { bodyBattery: 500 } } }, /nicht alles geliefert/],
  'uhr-alt': [{ garmin: { skip: new Set([T, y]), day: (d, i) => (i < 2 ? { daily: { wellnessChronology: null } } : {}) } }, /nichts übertragen/],
};
for (const [name, [opts, expected]] of Object.entries(states)) for (const theme of ['dark', 'light']) {
  if (!mine()) continue;
  const page = await open(await normal(opts), { width: 375, theme });
  await page.goto(HOME); await settle(page);
  await step(name, () => has(page, expected)); await inspect(page, `zustand-${name}-${theme}`);
  await go(page, 'home'); await page.click('.gauge[data-act=sleep]'); await page.waitForTimeout(320); await inspect(page, `zustand-${name}-${theme}-schlaf`); await page.click('#sheet [data-act=close]');
  if (name === 'schluessel-abgelaufen') { await page.click('[data-act=keyhelp]'); await page.waitForTimeout(320); await inspect(page, `zustand-${name}-${theme}-hilfe`); }
  await page.context().close();
}

// Ring Erholung nach dem Training
for (const [width, theme] of [[375, 'dark'], [320, 'light']]) if (mine()) {
  const page = await open(await normal({ garmin: { acts: [activity(1, T, '05:00', 'running', 60, { distance: 10000 })] } }), { width, theme }); await page.goto(HOME); await settle(page); await go(page, 'home');
  await step(`Ring nach Training ${width}`, async () => { const g = page.locator('.gauge[data-act=why]'), m = /(\d+)[^]*morgens (\d+)/.exec(await g.innerText()); assert.ok(m && +m[1] < +m[2], await g.innerText()); assert.equal(await g.locator('.soon').count(), 1); });
  await inspect(page, `ring-training-${width}`); await page.click('.gauge[data-act=why]'); await page.waitForTimeout(320); await step(`Warum nach Training ${width}`, async () => assert.match(await page.innerText('#sheet'), /Nach deinem Training[^]*Heute Morgen lag deine Erholung bei \d+[^]*zieht die App \d+ % ab[^]*Sie zählt nicht zur Erholung/)); await inspect(page, `ring-warum-${width}`); await page.context().close();
}

// Teilnacht im Fenster „Schlaf“: ohne eigene Angabe kein Vergleich mit dem Ziel, mit Angabe zählt sie. Dazu: heute nicht steigern gilt auch fürs Gewicht.
if (mine()) {
  const s = await normal(states.teilnacht[0]), page = await open(s, { width: 375, theme: 'dark' }), sheet = () => page.innerText('#sheet'), look = async () => { await page.goto(HOME); await settle(page); await go(page, 'home'); await page.click('.gauge[data-act=sleep]'); await page.waitForTimeout(320); };
  const check = extra => s.call('POST', '/v1/checkin', { date: T, scales: { energy: 4, sleep: 4, muscles: 4, calm: 4, drive: 4 }, sore: {}, pain: {}, past: 2, yesterday: [], alc: false, health: 'ok', note: '', sleepEst: null, ...extra });
  await look(); await step('Teilnacht ohne Angabe', async () => { const t = await sheet(); assert.match(t, /Der Schlaf zählt heute nicht mit/); assert.doesNotMatch(t, /unter 8 Stunden|Ziel erreicht/); });
  await check({ sleepEst: { h: 6, q: 'okay' } }); await look(); await step('Teilnacht mit Angabe', async () => { const t = await sheet(); assert.match(t, /zählt deine eigene Angabe/); assert.match(t, /2:00 h unter 8 Stunden\. Gerechnet mit deiner eigenen Angabe/); assert.doesNotMatch(t, /nicht mit\./); }); await inspect(page, 'teilnacht-angabe');
  const heavy = EXERCISES.filter(e => WEIGHTED.has(e.eq) && e.type !== 'time'), at = Date.parse(addDays(T, -4) + 'T17:00:00Z');
  await s.call('PUT', '/v1/strength', { level: 3, equipment: ['gym', 'kh', 'stange', 'band'] });
  for (let i = 0; i < heavy.length; i += 10) await s.post('/v1/sessions', { sessions: [{ id: `viel-${i}`, date: addDays(T, -4), start: at + i * 1e3, end: at + 36e5 + i * 1e3, name: 'Viel', sig: '1', rpe: 6, exercises: heavy.slice(i, i + 10).map(e => ({ id: e.id, name: e.name, muscles: { primary: [], secondary: [] }, sets: Array.from({ length: 5 }, () => ({ reps: 15, kg: 20 })) })) }] });
  const weight = async () => { await page.goto(HOME); await settle(page); await go(page, 'home'); await page.click('[data-kraft=session]'); await page.waitForSelector('#sheet .exrow'); await page.waitForTimeout(300); await page.locator('.exrow[data-list=plan]', { hasText: ' kg' }).first().click(); await page.waitForSelector('#kweight'); return sheet(); };
  await check({ sleepEst: { h: 8, q: 'gut' }, alc: true }); await step('heute nicht steigern', async () => { const t = await weight(); assert.match(t, /Heute nicht steigern: Bleib bei diesem Gewicht/); assert.doesNotMatch(t, /Vorschlag heute/); assert.equal(await page.inputValue('#kweight [name=kg]'), '20'); }); await inspect(page, 'nicht-steigern');
  await page.context().close();
}

// ---------- Einheit im Detail: Intervalle, Ausdauer, Strecke, private Orte ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'dark'], [1280, 'light']]) {
  if (!mine()) continue;
  const bend = l => l.map(q => ({ ...q, lat: q.lat + 0.004 * Math.sin((q.lon - 20) * 700), alt: 100 + Math.round(35 * Math.sin(q.d / 1100) + 12 * Math.sin(q.d / 300)) })); // erfundene Runde mit Kurven
  const on = t => (t >= 900 && t < 900 + 5 * 360 && (t - 900) % 360 < 240 ? Math.floor((t - 900) / 360) + 1 : 0), wave = t => Math.sin(t / 90);
  const hard = bend(loop({ sec: 3900, speed: t => (on(t) ? (on(t) === 5 ? 3.0 : 3.4) : 2.4) + wave(t) * 0.05, hr: t => (on(t) ? 164 : 132) + Math.round(wave(t) * 5) }));
  const ride = bend(loop({ sec: 9000, speed: t => 8 + wave(t) * 2, watts: t => Math.round(180 + wave(t) * 25), hr: t => Math.round((t < 4800 ? 134 : 143) + wave(t) * 5) }));
  const acts = [activity(1, T, '05:00', 'running', 65, { distance: 10600 }), activity(2, addDays(T, -1), '09:00', 'road_biking', 150, { distance: 72000 }), activity(3, addDays(T, -1), '18:00', 'running', 20, { distance: 3000 })];
  const s = setup({ iso: ISO, garmin: { acts, files: { 1: fitZip(hard, { kcal: 742 }), 2: fitZip(ride, { kcal: 1800, rpe: 70, feel: 75, laps: [{ start: 0, sec: 4500, m: 36000, hr: 134, w: 180 }, { start: 4500, sec: 4500, m: 36000, hr: 143, w: 180 }, { start: 9000, sec: 30, m: 120, hr: 140, w: 90 }] }), 3: fitZip([[0, 130], [600, 130]]) } } }), page = await open(s, { width, theme }), tag = `detail-${width}-${theme}`;
  const st = (part, repeat, seconds, zone, rest = 0) => ({ part, sport: 'run', repeat, seconds, meters: 0, zone, rest, text: '' }), text = sel => page.innerText(sel), tab = t => page.click(`#tabs [data-tab=${t}]`);
  await s.call('PUT', '/v1/profile', { perf: { runPace: 300, ftp: 240, lthrRun: 165, lthrRide: 160 } });
  await s.storage.put('p:iv', { id: 'iv', date: T, sport: 'run', name: 'Intervalle <b>', note: '', dist: 0, dur: 3900, created: 1, steps: [st('warmup', 1, 900, 1), st('main', 5, 240, 4, 120), st('cooldown', 1, 900, 1)] });
  await page.goto(HOME); await settle(page); await tab('home'); await page.click('#main [data-unit=g1]'); await step(`${tag}: noch nicht ausgewertet`, () => page.waitForFunction(() => /noch nicht ausgewertet/.test(document.querySelector('#detail')?.textContent)));
  await page.click('#sheet [data-act=close]'); await s.alarm(); await page.reload(); await settle(page); await tab('home');
  await page.click('#main [data-unit=g1]'); await page.waitForSelector('#route svg', { state: 'attached' }); await page.waitForTimeout(320);
  await step(`${tag}: Intervalle`, async () => { assert.match(await text('#detail'), /4 von 5 im Zielbereich[^]*zu langsam/); assert.equal(await page.locator('.reps tr').count(), 6); assert.match(await text('#over'), /100 %[^]*Distanz\s+ca\. [^]*Tempo je km[^]*Belastung\s+ca\. \d+\s+\d+[^]*Intensität[^]*Kalorien\s+–\s+742 kcal[^]*Die Formkurve rechnet anders/); });
  await inspect(page, `${tag}-oben`);
  const whole = async name => { await step(`${tag}: ${name} passt in die Breite`, async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#sheet .box')].filter(b => b.offsetWidth && b.scrollWidth > b.clientWidth + 1).map(b => b.innerText.slice(0, 30))), [])); await page.addStyleTag({ content: '#sheet.lang{align-items:flex-start;position:absolute;bottom:auto} #sheet.lang .panel{max-height:none} body:has(#sheet.lang){position:static!important;overflow:visible!important}' }); await page.evaluate(() => document.querySelector('#sheet').classList.add('lang')); await page.locator('#sheet .panel').screenshot({ path: join(OUT, `${tag}-ganz-${name}.png`) }); await page.evaluate(() => document.querySelector('#sheet').classList.remove('lang')); };
  await whole('uebersicht'); await page.click('[data-view=flow]'); await step(`${tag}: Strecke`, async () => { assert.match(await text('#v-flow'), /Strecke[^]*Start und Ziel sind ausgeblendet[^]*Kurven[^]*Puls[^]*Tempo[^]*Schrittfrequenz[^]*Höhe[^]*Werte/); assert.ok(await page.locator('[data-route] .rep').count() >= 3); assert.ok(await page.locator('.lane .band').count() >= 5); }); await inspect(page, `${tag}-strecke`);
  await page.click('[data-route-mode=v]'); await step(`${tag}: Tempo`, async () => assert.match(await text('#route'), /über \d:\d\d[^]*min\/km/)); const b = await page.locator('[data-route] svg').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 3);
  await step(`${tag}: Punkt antippen`, async () => assert.match(await text('[data-readout]'), /km · nach \d+:\d\d · Puls 1\d\d · \d:\d\d min\/km · Höhe/)); await inspect(page, `${tag}-tempo`);
  await page.locator('.lane svg').first().scrollIntoViewIfNeeded(); const l = await page.locator('.lane svg').first().boundingBox(); await page.mouse.click(l.x + l.width / 2, l.y + 20); await step(`${tag}: Kurve antippen`, async () => { assert.match(await text('[data-when]'), /Nach 3\d:\d\d, bei \d,\d km/); assert.match(await text('[data-value=alt]'), /^\d+$/); assert.equal(await page.locator('.lane .now:not([hidden])').count(), 4); });
  await page.mouse.click(l.x + 1, l.y + 20); await step(`${tag}: privater Teil`, async () => { assert.match(await text('[data-when]'), /fehlt oder ist privat/); assert.equal(await text('[data-value=alt]'), '–'); assert.equal(await page.locator('.spot:not([hidden])').count(), 0); }); await page.mouse.click(l.x + l.width * 0.7, l.y + 20); await whole('verlauf');
  await page.click('[data-view=laps]'); await step(`${tag}: Runden`, async () => { assert.match(await text('#v-laps'), /Alle 1 km[^]*Puls/); assert.equal(await page.locator('.laps tr').count(), 12); }); await inspect(page, `${tag}-runden`); await whole('runden');
  await page.click('[data-view=zones]'); await step(`${tag}: Zonen`, async () => assert.match(await text('#v-zones'), /Puls[^]*nach deinem Profil[^]*Locker[^]*Tempo[^]*Bestwerte[^]*1 Minute[^]*60 Minuten/)); await inspect(page, `${tag}-zonen`); await whole('zonen');
  // Bild teilen: entsteht auf dem Gerät, Puls und Kalorien nur auf Wunsch
  await page.click('[data-view=over]'); const asked = []; page.on('request', r => asked.push(r.url())); await page.click('[data-act=share]'); const ready = () => page.waitForSelector('#share [data-sh-go=send]:not([disabled])'), shot = async name => { await page.waitForTimeout(350); await ready(); const url = await page.evaluate(() => document.querySelector('#share-img').toDataURL('image/png')); writeFileSync(join(OUT, `${tag}-teilen-${name}.png`), Buffer.from(url.split(',')[1], 'base64')); }; await ready();
  await step(`${tag}: Bild teilen`, async () => { assert.deepEqual(await page.evaluate(() => { const c = document.querySelector('#share-img'); return [c.width, c.height]; }), [1080, 1920]); assert.deepEqual(await page.locator('#share .chip:has(:checked)').allInnerTexts(), ['Titel', 'Sportler', 'Strecke', 'Distanz', 'Zeit', 'Tempo']); assert.match(await text('#share'), /Start, Ziel und deine privaten Orte sind nicht auf dem Bild/); assert.equal(await page.inputValue('#share [name=title]'), 'Intervalle <b>'); }); await inspect(page, `${tag}-teilen`); await shot('story');
  await page.click('#share .seg label:has-text("Beitrag")'); await page.click('#share .chip:has-text("Puls")'); await page.click('#share .chip:has-text("Kalorien")'); await page.fill('#share [name=title]', 'Ein sehr langer Titel für meine Intervalle am See bei schönstem Sonnenschein und Wind'); await shot('beitrag');
  await page.click('#share .seg label:has-text("Foto")'); await page.setInputFiles('#share input[type=file]', { name: 'foto.png', mimeType: 'image/png', buffer: readFileSync(join(OUT, `${tag}-teilen.png`)) }); await shot('foto'); await page.setInputFiles('#share input[type=file]', { name: 'kaputt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') }); await step(`${tag}: kaputtes Foto`, () => page.waitForFunction(() => /lässt sich nicht öffnen/.test(document.querySelector('#share .error').textContent)));
  await page.click('#share .seg label:has-text("Overlay")'); await ready(); await page.waitForTimeout(350); await inspect(page, `${tag}-overlays`); await page.addStyleTag({ content: '#sheet.lang{align-items:flex-start;position:absolute;bottom:auto} #sheet.lang .panel{max-height:none} body:has(#sheet.lang){position:static!important;overflow:visible!important}' }); await page.evaluate(() => document.querySelector('#sheet').classList.add('lang')); await page.locator('#sheet .panel').screenshot({ path: join(OUT, `${tag}-ganz-overlays.png`) }); await page.evaluate(() => document.querySelector('#sheet').classList.remove('lang'));
  await step(`${tag}: Vorlagen`, async () => { assert.deepEqual(await page.locator('.overlays button').allInnerTexts(), ['Werte und Strecke', 'Werte', 'Raster', 'Groß', 'Felder', 'Mit Titel', 'Zwischenzeiten', 'Startzeit', 'Strecke']); assert.equal(await page.locator('.overlays [aria-pressed=true]').count(), 1); assert.ok(!(await page.locator('#share [data-sh=format]').isVisible())); assert.ok(!(await page.locator('#share-img').isVisible())); });
  await page.evaluate(() => { window.kopie = []; navigator.clipboard.write = async l => { window.kopie.push(await l[0].getType('image/png')); }; });
  for (const k of ['route', 'list', 'grid', 'big', 'pills', 'title', 'laps', 'start', 'trace']) { await page.click(`[data-overlay=${k}]`); await ready(); await page.click('#share [data-sh-go=copy]'); await page.waitForFunction(() => window.kopie.length === 1); const r = await page.evaluate(async () => { const b = window.kopie.pop(), i = await createImageBitmap(b), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const a = x.getImageData(0, 0, c.width, c.height).data; let full = 0; for (let n = 3; n < a.length; n += 4) if (a[n] > 200) full++; return { type: b.type, w: c.width, h: c.height, corner: a[3], full: full / (a.length / 4), url: c.toDataURL() }; }); writeFileSync(join(OUT, `${tag}-overlay-${k}.png`), Buffer.from(r.url.split(',')[1], 'base64')); await step(`${tag}: Overlay ${k} durchsichtig`, async () => { assert.equal(r.type, 'image/png'); assert.ok(r.corner < 20, `Ecke ${r.corner}`); assert.ok(r.full > 0.01 && r.full < 0.4, `deckend ${r.full}`); assert.ok(r.w > 300 && r.w <= 1080 && r.h > 200 && r.h < 1690, `${r.w}×${r.h}`); }); }
  await step(`${tag}: Overlay ohne Werte`, async () => { const on = page.locator('#share .chip:has(:checked):visible'); while (await on.count()) await on.first().click(); await ready(); await page.click('[data-overlay=grid]'); await ready(); assert.equal(await text('#share .error'), ''); });
  await step(`${tag}: Bild sichern`, async () => { const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#share [data-sh-go=send]')]); assert.equal(dl.suggestedFilename(), `training-${T}.png`); }); await step(`${tag}: Bild bleibt auf dem Gerät`, async () => assert.deepEqual(asked.filter(u => !/^(data|blob):|\/(share|figures|overlays)\.js$|\/athletes\.png$|\.woff2/.test(u)), []));
  await page.click('#share [data-unit]'); await page.waitForSelector('#route svg', { state: 'attached' }); await step(`${tag}: zurück zur Einheit`, async () => assert.match(await text('#over'), /742 kcal/));
  await step(`${tag}: nichts auf dem Gerät`, async () => assert.ok(!(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes('\\"lon\\"')));
  await page.click('#sheet [data-act=close]'); await tab('cal');
  await page.click('#main [data-unit=g2]'); await page.waitForSelector('#route svg', { state: 'attached' }); await step(`${tag}: Entkopplung`, async () => { assert.match(await text('#detail'), /Entkopplung\s+\+\d,\d %\s+Mäßig: Dein Puls ist etwas gestiegen[^]*1\. Hälfte[^]*W[^]*höher/); await page.click('#detail summary:has-text("So liest du den Wert")'); assert.match(await text('#detail'), /Beispiel:[^]*Zielbild:[^]*Wingo 2012[^]*Coyle 2001/); }); await inspect(page, `${tag}-entkopplung`); await step(`${tag}: ohne Räder`, async () => assert.match(await text('#sheet'), /Lege deine Räder einmal an/)); await page.click('[data-act=bikes]'); await page.click('[data-act=bikenew]'); await page.click('#bike .btn.main'); await step(`${tag}: Radname fehlt`, async () => assert.match(await text('#bike .error'), /Namen/));
  await page.fill('#bike [name=name]', 'Rennrad <i>'); await page.click('#bike .chip:has-text("Straße")'); await inspect(page, `${tag}-rad-neu`); await page.click('#bike .btn.main'); await page.waitForSelector('[data-act=bikeedit]'); await page.click('[data-act=bikenew]'); await page.fill('#bike [name=name]', 'Zeitfahrrad mit einem ziemlich langen Namen'); await page.click('#bike .btn.main'); await page.waitForFunction(() => document.querySelectorAll('[data-act=bikeedit]').length === 2);
  await step(`${tag}: Räder`, async () => assert.match(await text('#sheet'), /Rennrad <i>\s+Für Straße[^]*Nur von Hand auswählen/)); await page.waitForTimeout(320); await step(`${tag}: Name hat Platz`, async () => assert.ok(await page.evaluate(() => { const [a, b] = [...document.querySelector('.wheel').children].map(x => x.offsetWidth); return a > b; }))); await inspect(page, `${tag}-raeder`); await page.click('[data-act=close]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.click('#main [data-unit=g2]'); await page.waitForSelector('#route svg', { state: 'attached' });
  const chosen = () => page.$eval('[data-unit-bike]', x => x.selectedOptions[0].textContent); await step(`${tag}: Rad automatisch`, async () => assert.equal(await chosen(), 'Rennrad <i> (automatisch)'));
  page.net.fail = 'POST'; await page.selectOption('[data-unit-bike]', { label: 'Kein Rad' }); await page.waitForFunction(() => /schiefgegangen/.test(document.querySelector('.box:has([data-unit-bike]) .error')?.textContent)); page.net.fail = null; await step(`${tag}: Rad nach Fehler`, async () => assert.equal(await chosen(), 'Rennrad <i> (automatisch)'));
  await page.selectOption('[data-unit-bike]', { label: 'Zeitfahrrad mit einem ziemlich langen Namen' }); await page.waitForFunction(() => !document.querySelector('[data-unit-bike]').disabled); await step(`${tag}: Rad gewählt`, async () => assert.equal((await s.get('/v1/export')).data.bikeChoices.length, 1)); await page.locator('[data-unit-bike]').scrollIntoViewIfNeeded(); await page.waitForTimeout(320); await inspect(page, `${tag}-radwahl`);
  await step(`${tag}: Angaben vom Gerät`, async () => { assert.match(await text('#rating'), /Wie ging es dir\?[^]*Stark[^]*Beide Angaben kommen von deinem Garmin-Gerät/); assert.equal(await page.locator('[name=feel]:checked').inputValue(), '4'); assert.equal(await page.locator('[name=rpe]:checked').inputValue(), '7'); assert.equal(await page.locator('[data-act=ratingdel]').count(), 0); }); await page.locator('#rating').scrollIntoViewIfNeeded(); await page.locator('#rating').screenshot({ path: join(OUT, `${tag}-geraet.png`) }); await page.click('[data-view=laps]'); await step(`${tag}: Uhr-Runden`, async () => assert.match(await text('#v-laps'), /Runden deiner Uhr\.[^]*1:15:00\s+36,00 km\s+28,8\s+134\s+180/)); await inspect(page, `${tag}-radrunden`); await page.click('[data-view=over]'); await step(`${tag}: Rad passt in die Breite`, async () => assert.equal(await page.evaluate(() => [...document.querySelectorAll('#sheet .box')].filter(b => b.offsetWidth && b.scrollWidth > b.clientWidth + 1).length), 0)); await page.click('[data-view=zones]'); await step(`${tag}: Wattzonen`, async () => assert.match(await text('#v-zones'), /Watt[^]*Zeit je Zone[^]*km\/h/)); await page.click('[data-view=flow]'); await page.click('[data-route-mode=w]'); await page.waitForTimeout(320); await inspect(page, `${tag}-rad`); await page.click('#sheet [data-act=close]');
  await tab('cal'); await page.click('#main [data-unit=g3]'); await step(`${tag}: ohne Strecke`, () => page.waitForFunction(() => /Keine Strecke/.test(document.querySelector('#v-flow')?.textContent))); await page.click('#sheet [data-act=close]');
  page.net.down = true; await page.click('#main [data-unit=g1]'); await step(`${tag}: offline`, () => page.waitForFunction(() => /nicht anzeigen/.test(document.querySelector('#detail')?.textContent))); await page.click('#sheet [data-act=close]'); page.net.down = false;
  // Private Orte
  await tab('more'); await page.click('[data-act=privat]'); await page.waitForTimeout(320); await inspect(page, `${tag}-privat`); await page.click('[data-act=placenew]'); await page.click('#place .btn.main'); await step(`${tag}: Name fehlt`, async () => assert.match(await text('#sheet .error'), /Namen/));
  await page.fill('#place [name=name]', 'Zuhause <b>'); await page.fill('#place [name=spot]', 'irgendwo'); await page.click('#place .btn.main'); await step(`${tag}: Koordinaten unlesbar`, async () => assert.match(await text('#sheet .error'), /Koordinaten/));
  await page.context().grantPermissions([]); await page.click('[data-act=locate]'); await step(`${tag}: Standort nicht erlaubt`, () => page.waitForFunction(() => /nicht erlaubt|nicht zu finden/.test(document.querySelector('#sheet .error')?.textContent)));
  await page.context().grantPermissions(['geolocation']); await page.context().setGeolocation({ latitude: 10.01234, longitude: 20.01234 }); await page.click('[data-act=locate]'); await step(`${tag}: Standort`, () => page.waitForFunction(() => document.querySelector('#place [name=spot]').value === '10.01234, 20.01234')); await inspect(page, `${tag}-ort`);
  await page.fill('#place [name=spot]', '10,01234, 20,01234'); await page.selectOption('#place [name=r]', '800'); await page.click('#place .btn.main'); await page.waitForSelector('[data-act=placedel]');
  await step(`${tag}: Ort gespeichert`, async () => { assert.match(await text('#sheet'), /Zuhause <b> · Umkreis 800 m/); assert.deepEqual((await s.get('/v1/export')).data.privacy.places.map(p => [p.lat, p.lon, p.r]), [[10.01234, 20.01234, 800]]); assert.ok(!(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes('10.01234')); }); await inspect(page, `${tag}-orte`);
  await page.click('[data-act=placedel]'); await page.waitForSelector('[data-act=placedel]', { state: 'detached' }); await page.selectOption('#privat [name=on]', '0'); await page.click('#privat .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step(`${tag}: Strecken aus`, async () => { const e = (await s.get('/v1/export')).data; assert.equal(e.routes.length, 0); assert.equal(e.privacy.on, false); }); await tab('cal'); await page.click('#main [data-unit=g1]'); await step(`${tag}: Strecken aus sichtbar`, () => page.waitForFunction(() => /Strecken speicherst du nicht/.test(document.querySelector('#v-flow')?.textContent))); await page.click('#sheet [data-act=close]');
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Schwimmen im Detail ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'dark'], [1280, 'light']]) {
  if (!mine()) continue;
  const speed = base => i => base + Math.round(Math.sin(i * 1.7) * 5) / 10, S = (n, sec, strokes, rest, style = 0) => ({ n, sec: speed(sec), strokes, rest, style }); // erfundene Einheit
  const swim = poolSwim([S(16, 28.5, i => 17 + i % 2, 45), ...Array.from({ length: 10 }, (_, k) => S(4, k === 9 ? 27 : 25, i => 18 + (k > 4 ? 2 : 0) + i % 2, 20)), S(4, 34, 10, 30, 2), S(24, 28.5, i => 20 + i % 2, 0)], { hr: t => 128 + Math.round(Math.sin(t / 60) * 8) });
  const y = addDays(T, -1), acts = [activity(1, T, '05:00', 'lap_swimming', Math.round(swim.dur / 60), { distance: swim.dist }), activity(2, y, '09:00', 'open_water_swimming', 30, { distance: 1700 }), activity(3, y, '15:00', 'lap_swimming', 20, { distance: 800 })];
  const s = setup({ iso: ISO, garmin: { acts, files: { 1: fitZip(swim.samples, { ...swim, kcal: 520 }), 2: fitZip(loop({ sec: 1800, speed: t => 0.95 + Math.sin(t / 200) * 0.05, hr: () => 135 })), 3: fitZip([[0, 120], [1200, 125]]) } } }), page = await open(s, { width, theme }), tag = `schwimmen-${width}-${theme}`, text = sel => page.innerText(sel), tab = t => page.click(`#tabs [data-tab=${t}]`);
  const st = (part, repeat, meters, zone, rest = 0) => ({ part, sport: 'swim', repeat, meters, seconds: 0, zone, rest, text: '' }), fits = name => step(`${tag}: ${name} passt in die Breite`, async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#sheet .box')].filter(b => b.offsetWidth && (b.scrollWidth > b.clientWidth + 1 || [...b.querySelectorAll('table')].some(t => t.getBoundingClientRect().right > b.getBoundingClientRect().right - 12))).map(b => b.innerText.slice(0, 30))), []));
  const whole = async name => { await fits(name); await page.addStyleTag({ content: '#sheet.lang{align-items:flex-start;position:absolute;bottom:auto} #sheet.lang .panel{max-height:none} body:has(#sheet.lang){position:static!important;overflow:visible!important}' }); await page.evaluate(() => document.querySelector('#sheet').classList.add('lang')); await page.locator('#sheet .panel').screenshot({ path: join(OUT, `${tag}-ganz-${name}.png`) }); await page.evaluate(() => document.querySelector('#sheet').classList.remove('lang')); };
  await s.storage.put('p:sw', { id: 'sw', date: T, sport: 'swim', name: 'Schwellenserie', note: '', dist: 2000, dur: 2700, created: 1, steps: [st('warmup', 1, 400, 2), st('main', 10, 100, 4, 20), st('cooldown', 1, 600, 1)] });
  await page.goto(HOME); await settle(page); await s.alarm(); await page.reload(); await settle(page); await tab('home'); await page.click('#main [data-unit=g1]'); await page.waitForSelector('#lengths svg', { state: 'attached' }); await page.waitForTimeout(320);
  await step(`${tag}: ohne CSS`, async () => { assert.match(await text('#over'), /Im Wasser[^]*Pausen[^]*Bahnen \(25 m\)[^]*84[^]*Züge je Bahn[^]*fehlt deine CSS/); assert.match(await text('#detail'), /fehlt deine CSS/); await page.click('[data-view=zones]'); assert.match(await text('#v-zones'), /fehlt deine CSS/); }); await page.click('#sheet [data-act=close]');
  await s.call('PUT', '/v1/profile', { perf: { css: 100, lthrRide: 160 } }); await page.reload(); await settle(page); await tab('home'); await page.click('#main [data-unit=g1]'); await page.waitForSelector('#lengths svg', { state: 'attached' }); await page.waitForTimeout(320);
  await step(`${tag}: Übersicht`, async () => { assert.match(await text('#over'), /Tempo je 100 m[^]*Belastung\s+ca\. \d+\s+\d+[^]*Intensität[^]*Locker[^]*ohne Pausen gerechnet[^]*nicht nach dem Puls[^]*Andere Stile[^]*Tempo und CSS/); assert.match(await text('#detail'), /9 von 10 im Zieltempo[^]*Gegen Ende mehr Züge je Bahn[^]*1\. Hälfte[^]*Arms/); }); await inspect(page, `${tag}-oben`); await whole('uebersicht');
  await page.click('[data-view=flow]'); await step(`${tag}: Bahnen`, async () => { assert.equal(await page.locator('.lengths rect').count(), 84); assert.match(await text('#v-flow'), /Höher heißt schneller[^]*Kurven[^]*Puls/); assert.doesNotMatch(await text('#v-flow'), /Keine Strecke/); }); const b = await page.locator('.lengths').boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height - 5);
  await step(`${tag}: Bahn antippen`, async () => { assert.match(await text('[data-length]'), /^Bahn \d+ · \d\d(,\d)? s · 1:\d\d min\/100 m · \d\d Züge · Kraul$/); assert.equal(await page.locator('.lengths .on').count(), 1); }); await inspect(page, `${tag}-verlauf`); await whole('verlauf');
  await page.click('[data-swim-mode=n]'); await step(`${tag}: Züge`, async () => { assert.match(await text('#lengths'), /Höher heißt mehr Züge: 10 bis 21/); assert.equal(await page.getAttribute('[data-swim-mode=n]', 'aria-pressed'), 'true'); }); await inspect(page, `${tag}-zuege`);
  await page.click('[data-view=laps]'); await step(`${tag}: Serien`, async () => { assert.match(await text('#v-laps'), /Becken: 25 m[^]*400 m Kraul[^]*10 × 100 m Kraul\s+Ziel 1:3\d bis 1:42[^]*im Ziel[^]*langsam[^]*100 m Brust[^]*600 m Kraul/); assert.equal(await page.locator('.sets tr:not(.group)').count(), 14); }); await inspect(page, `${tag}-serien`); await whole('serien');
  await page.click('[data-view=zones]'); await step(`${tag}: Zonen`, async () => { assert.match(await text('#v-zones'), /min\/100 m, nach deiner CSS[^]*Richtwert[^]*Schwelle/); assert.doesNotMatch(await text('#v-zones'), /Pulszonen/); }); await inspect(page, `${tag}-zonen`); await whole('zonen');
  await page.click('#sheet [data-act=close]'); await tab('cal'); await page.click('#main [data-unit=g2]'); await page.waitForSelector('#route svg', { state: 'attached' }); await step(`${tag}: Freiwasser`, async () => { assert.match(await text('#over'), /1\.700 m[^]*Belastung[^]*Tempo und CSS/); assert.equal(await page.locator('#lengths').count(), 0); }); await page.click('[data-view=laps]'); await step(`${tag}: Freiwasser ohne Runden`, async () => assert.match(await text('#v-laps'), /keine Runden/)); await fits('freiwasser'); await page.click('#sheet [data-act=close]');
  // Becken ohne gespeicherte Bahnen und eine ältere Antwort ohne die neuen Felder
  await page.click('#main [data-unit=g3]'); await page.waitForFunction(() => !/lädt/.test(document.querySelector('#v-zones')?.textContent)); await step(`${tag}: ohne Bahnen`, async () => assert.equal(await page.locator('#lengths').count(), 0)); await page.click('#sheet [data-act=close]');
page.net.strip = ['swim', 'load']; await page.click('#main [data-unit=g1]'); await step(`${tag}: Antwort ohne neue Felder`, () => page.waitForFunction(() => /Runden deiner Uhr/.test(document.querySelector('#v-laps')?.textContent))); await page.click('#sheet [data-act=close]'); page.net.strip = null;
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Morgen-Check ausfüllen und Plan anpassen ----------
async function answer(page, o = {}) { for (const [k, v] of Object.entries({ energy: 4, sleep: 4, muscles: 4, calm: 4, drive: 4, ...o })) await page.check(`[name=q_${k}][value="${v}"]`); }
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'dark']]) {
  if (!mine()) continue;
  const s = setup({ iso: ISO, garmin: { acts: [] } }), page = await open(s, { width, theme }), tag = `anpassen-${width}`, plan = async () => Object.values((await s.get('/v1/export')).data.plans).find(p => p.id === 'hart');
  const st = (part, repeat, seconds, zone, rest = 0) => ({ part, sport: 'run', repeat, seconds, meters: 0, zone, rest, text: '' });
  for (const k of [...s.storage.map.keys()].filter(k => k.startsWith('p:'))) s.storage.map.delete(k);
  await s.storage.put('p:hart', { id: 'hart', ai: true, created: 1, date: T, sport: 'run', name: 'Intervalle <b>', note: '', dist: 0, dur: 3720, steps: [st('warmup', 1, 900, 1), st('main', 5, 240, 5, 180), st('cooldown', 1, 900, 1)] });
  await s.post('/v1/checkin', { date: addDays(T, -1), scales: { energy: 4, sleep: 2, muscles: 4, calm: 4, drive: 4 } });
  await page.goto(HOME); await settle(page); await page.click('#tabs [data-tab=home]'); await step(`${tag}: ohne Anzeichen kein Vorschlag`, async () => assert.equal(await page.locator('[data-adapt]').count(), 0));
  await page.click('#main [data-act=check]'); await answer(page, { energy: 1, sleep: 4 }); await page.click('#check .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step(`${tag}: ein Anzeichen ist nur ein Hinweis`, async () => { await has(page, /Training wie geplant[^]*wenig Energie[^]*ändert deinen Plan nicht/); assert.equal(await page.locator('[data-adapt]').count(), 0); }); await inspect(page, `${tag}-hinweis`);
  await page.click('#main [data-act=check]'); await page.check('[name=q_sleep][value="1"]'); await page.waitForTimeout(320); await inspect(page, `${tag}-check`); for (const k of ['alc', 'longday', 'nap', 'boots']) await page.check(`[name=past_${k}]`); await page.locator('.past').first().scrollIntoViewIfNeeded(); await inspect(page, `${tag}-gestern`); await page.click('#check .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step(`${tag}: Vorschlag`, () => has(page, /Heute lieber locker[^]*Zwei Nächte[^]*heute Nacht: Alkohol, mehr als 10 Stunden gearbeitet\.[^]*Leichter:[^]*verschieben[^]*Wie geplant/)); await step(`${tag}: Gestern bleibt angekreuzt`, async () => { await has(page, /angekreuzt: Alkohol, mehr als 10 Stunden gearbeitet, Mittagsschlaf, Reboots/); await page.click('#main [data-act=check]'); assert.deepEqual(await page.locator('.past input:checked').evaluateAll(l => l.map(i => i.name)), ['past_alc', 'past_longday', 'past_nap', 'past_boots']); await page.click('#sheet [data-act=close]'); }); await page.click('.adapt summary'); await inspect(page, `${tag}-vorschlag`);
  page.net.fail = 'POST'; await page.click('[data-adapt=light]'); await step(`${tag}: Fehler sichtbar`, async () => { await page.waitForFunction(() => document.querySelector('#adapterr')?.textContent); assert.equal((await plan()).orig, undefined); }); page.net.fail = null;
  await page.click('[data-adapt=keep]'); await step(`${tag}: Wie geplant`, () => page.waitForFunction(() => /Du trainierst wie geplant/.test(document.querySelector('#main').innerText))); await inspect(page, `${tag}-behalten`);
  await page.click('[data-adapt=undo]'); await page.waitForSelector('[data-adapt=light]'); await page.click('[data-adapt=light]'); await page.waitForSelector('#main [data-adapt]', { state: 'detached' });
  await step(`${tag}: angepasst`, async () => { await has(page, /Lockeres Laufen[^]*Geplant, angepasst/); assert.equal((await plan()).orig.name, 'Intervalle <b>'); }); await inspect(page, `${tag}-angepasst`);
  await page.click('#main [data-plan=hart]'); await page.waitForTimeout(320); await step(`${tag}: Original sichtbar`, async () => assert.match(await page.innerText('#sheet'), /Ursprünglicher Plan[^]*Intervalle <b>[^]*Grund:/)); await inspect(page, `${tag}-original`);
  await page.click('#sheet [data-adapt=undo]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: zurück`, async () => { const p = await plan(); assert.deepEqual([p.name, p.orig, p.adapt], ['Intervalle <b>', undefined, undefined]); });
  await page.click('#main [data-act=check]'); await page.check('[name=health][value=sick]'); await page.click('#check .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step(`${tag}: krank`, async () => { await has(page, /Heute lieber Pause[^]*krank gemeldet/); assert.equal(await page.locator('[data-adapt=light]').count(), 0); }); await inspect(page, `${tag}-krank`);
  await page.click('[data-adapt=rest]'); await page.waitForFunction(() => /Ausgesetzt/.test(document.querySelector('#main').innerText)); await page.click('#tabs [data-tab=cal]'); await inspect(page, `${tag}-kalender`);
  await page.click('#main [data-plan=hart]'); await page.waitForTimeout(320); await inspect(page, `${tag}-ausgesetzt`); await page.click('#sheet [data-act=close]');
  await area(page, 'recovery'); await step(`${tag}: Kurve`, async () => { assert.equal(await page.locator('[data-chart=check]').count(), 1); }); await inspect(page, `${tag}-kurve`);
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Belastungssteuerung ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'light']]) {
  if (!mine()) continue;
  const list = [], z = min => ({ hrTimeInZone_1: min * 15, hrTimeInZone_2: min * 45, hrTimeInZone_3: 0, hrTimeInZone_4: 0 }); // erfundene Einheiten
  for (let i = 1; i <= 42; i++) if (i % 7 !== 1) { const ride = i % 7 === 3, id = 100 + i; list.push(activity(id, addDays(T, -i), '07:00', ride ? 'road_biking' : 'running', ride ? 120 : 50, { distance: ride ? 60000 : 9000, ...z(ride ? 120 : 50) })); }
  for (const [id, d] of [[200, -40], [201, -26], [202, -12], [203, -5]]) { list.push(activity(id, addDays(T, d), '17:00', 'running', 70, { distance: 12000, ...z(70) })); }
  const s = setup({ iso: ISO, garmin: { acts: list } }), page = await open(s, { width, theme }), tag = `steuerung-${width}-${theme}`, st = (part, seconds, zone, repeat = 1, rest = 0) => ({ part, sport: 'ride', repeat, seconds, meters: 0, zone, rest, text: '' });
  await s.get('/v1/summary');
  await s.storage.put('p:gross', { id: 'gross', created: 1, date: T, sport: 'ride', name: 'Lange Ausfahrt <b>', note: '', dist: 0, dur: 21600, steps: [st('warmup', 900, 1), st('main', 19800, 2), st('cooldown', 900, 1)] });
  const plan = async () => Object.values((await s.get('/v1/export')).data.plans).find(p => p.id === 'gross');
  await page.goto(HOME); await settle(page); await go(page, 'home');
  await step(`${tag}: zu viel`, async () => { await has(page, /Dein Plan für heute liegt über deiner Grenze[^]*Heute etwas weniger[^]*über deiner Grenze wie \d:\d\d h lockeres Training[^]*Kürzer:[^]*Wie geplant/); assert.equal(await page.locator('.dial .band').count(), 1); assert.equal(await page.locator('.gauge[data-act=load] .soon').count(), 1); assert.equal(await page.locator('#main b b').count(), 0); }); await inspect(page, `${tag}-vorschlag`);
  await page.click('.gauge[data-act=load]'); await page.waitForTimeout(320); await step(`${tag}: Fenster`, async () => assert.match(await page.innerText('#sheet'), /Bisher[^]*Bereich für heute[^]*Grenze für heute[^]*Mit deinem Plan, geschätzt[^]*zu viel wie[^]*Bis zur Grenze[^]*Orientierung[^]*nicht sicher vor Verletzungen/)); await inspect(page, `${tag}-fenster`); await page.click('#sheet [data-act=close]');
  await page.click('[data-adapt=keep]'); await step(`${tag}: wie geplant`, () => page.waitForFunction(() => /Du trainierst wie geplant/.test(document.querySelector('#main').innerText))); await page.click('[data-adapt=undo]'); await page.waitForSelector('[data-adapt=cut]');
  await page.click('[data-adapt=cut]'); await page.waitForSelector('#main [data-adapt]', { state: 'detached' });
  await step(`${tag}: gekürzt`, async () => { await has(page, /passt zu deiner Erholung[^]*Lange Ausfahrt <b> \(kürzer\)[^]*Geplant, angepasst/); const p = await plan(); assert.equal(p.orig.dur, 21600); assert.ok(p.dur < 21600 && p.dur >= 1200); assert.equal(p.steps[0].seconds, 900); }); await inspect(page, `${tag}-angepasst`);
  await page.click('#main [data-plan=gross]'); await page.waitForTimeout(320); await page.click('#sheet [data-adapt=undo]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: zurück`, async () => assert.equal((await plan()).orig, undefined));
  // Die nächsten Tage: eine zu große Einheit am Donnerstag
  await s.post('/v1/plan', { delete: 'gross' }); await s.storage.put('p:bald', { id: 'bald', created: 1, date: addDays(T, 2), sport: 'ride', name: 'Riesenrunde <i>', note: '', dist: 0, dur: 28800, steps: [st('main', 28800, 2)] });
  await page.reload(); await settle(page); await go(page, 'home'); await step(`${tag}: Woche ohne Vorschlag`, async () => { assert.equal(await page.locator('[data-adapt]').count(), 0); assert.doesNotMatch(await page.innerText('#main'), /kommt viel zusammen/); }); await inspect(page, `${tag}-woche`);
  await page.click('.gauge[data-act=load]'); await page.waitForTimeout(320); await step(`${tag}: Woche zum Vergleich`, async () => assert.match(await page.innerText('#sheet'), /Heute[^]*Bereich für heute[^]*Diese Woche, nur zum Vergleich[^]*Bisher[^]*mehr als üblich[^]*ändert deine Grenze nicht/)); await inspect(page, `${tag}-woche-fenster`); await page.click('#sheet [data-act=close]');
  await area(page, 'endurance'); await step(`${tag}: ohne Entkopplung`, async () => { await has(page, /Formverlauf/); assert.doesNotMatch(await page.innerText('#main'), /ntkopp/); }); await inspect(page, `${tag}-ausdauer`);
  // Älterer Server ohne die neuen Felder
  page.net.strip = ['muscle', 'guide']; await page.reload(); await settle(page); await go(page, 'home'); await step(`${tag}: alter Server`, async () => { assert.equal(await page.locator('.gauge').count(), 3); assert.equal(await page.locator('.dial .cap').count(), 0); }); await page.click('.gauge[data-act=load]'); await page.waitForSelector('#sheet:not([hidden])');
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Formverlauf über Quartale und Jahre ----------
for (const [width, theme] of [[320, 'light'], [375, 'dark'], [1280, 'light']]) if (mine()) {
  const s = setup({ iso: ISO }), page = await open(s, { width, theme }), tag = `formjahre-${width}-${theme}`; await s.get('/v1/summary');
  const put = (d, i, hr) => s.storage.put('a:' + d, [{ id: 'f' + i, date: d, time: '07:00', type: i % 2 ? 'running' : 'road_biking', name: 'Erfunden', dur: 3600, dist: i % 2 ? 9800 + i % 5 * 60 : 30000, watts: i % 2 ? null : 170 + i % 4, avgHr: hr, zones: [0, 3600, 0, 0, 0] }]); // erfundene Werte
  for (let d = '2025-09-20', i = 0; d < T; d = addDays(d, 4), i++) await put(d, i, 139 - Math.round(i / 12));
  await s.storage.put('hr', { max: 188, rest: 50, floors: [94, 113, 132, 150, 169] }); await page.goto(HOME); await settle(page); await area(page, 'endurance'); await page.click('[data-formby=q]');
  const ready = () => page.waitForFunction(() => document.querySelector('#formlong') && !/Wird geladen/.test(document.querySelector('#formlong').innerText));
  await ready(); await step(`${tag}: noch wenig Daten`, () => has(page, /zwei volle Quartale[^]*Hohler Punkt[^]*nicht alles geladen[^]*ältere Daten von Garmin/)); await inspect(page, `${tag}-wenig`);
  // Früher übernommene Fahrten ohne Watt: Hinweis mit Knopf zur Übernahme
  for (const d of ['2024-02-01', '2024-06-01']) await s.storage.put('n:' + d, [{ id: 'tp' + d, date: d, time: '', type: 'cycling', name: 'Alt', dur: 3600, dist: 30000, avgHr: 140, zones: [0, 0, 0, 0, 0] }]);
  await page.reload(); await settle(page); await area(page, 'endurance'); await page.click('[data-formby=y]'); await ready(); await step(`${tag}: ohne Watt`, () => has(page, /2 Radfahrten fehlen hier[^]*Sie kommen aus TrainingPeaks/)); await inspect(page, `${tag}-ohnewatt`);
  await page.click('#formlong [data-act=tpimport]'); await page.waitForSelector('#tpimport'); await page.click('#sheet [data-act=close]'); for (const k of [...s.storage.map.keys()]) if (/^n:/.test(k)) s.storage.map.delete(k);
  for (let d = '2023-01-03', i = 0; d < '2025-09-20'; d = addDays(d, 4), i++) await put(d, i, 150 - Math.round(i / 24)); await s.storage.put('aelter', { state: 'done', goal: '2023-01-01', start: '2025-11-01', at: '2023-01-01', gaps: 0 });
  await page.reload(); await settle(page); await area(page, 'endurance'); await page.click('[data-formby=q]'); await ready();
  await step(`${tag}: Quartale`, async () => { await has(page, /↓ \d+ Schläge\s+Okt–Dez 2025 gegenüber Okt–Dez 2024\s+Dein Puls ist bei gleicher Leistung gesunken[^]*Mittelwert\s+Watt\s+Puls\s+Fahrten\s+Jan–Mär 2026\s+läuft noch/); assert.deepEqual([await page.locator('[data-formline] .pt').count(), await page.locator('[data-formline] .pt.weak').count()], [8, 1]); }); await inspect(page, `${tag}-quartale`);
  await page.click('[data-form=run]'); await step(`${tag}: Laufen`, () => has(page, /min\/km[^]*Okt–Dez 2025 gegenüber Okt–Dez 2024[^]*gleicher Pace/));
  await page.click('[data-formby=y]'); await ready(); await step(`${tag}: Jahre`, async () => { await has(page, /2025 gegenüber 2024[^]*2026\s+läuft noch[^]*2025[^]*2024[^]*2023/); assert.equal(await page.locator('[data-formline] .pt').count(), 4); }); await page.click('#main summary:has-text("So liest du die Grafik")'); await inspect(page, `${tag}-jahre`);
  await page.click('[data-formby=m]'); await step(`${tag}: Monate`, async () => assert.equal(await page.locator('[data-formline] .pt').count(), 3));
  // Ohne Netz: Hinweis und neuer Versuch
  await page.reload(); await settle(page); await page.route('**/v1/form*', r => r.abort()); await area(page, 'endurance'); await page.click('[data-formby=y]'); await page.waitForSelector('[data-act=formagain]'); await inspect(page, `${tag}-offline`); await page.unroute('**/v1/form*'); await page.click('[data-act=formagain]'); await page.waitForSelector('[data-formline]');
  await page.context().close();
}

// ---------- Trainingsanalyse ----------
for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'dark'], [1280, 'light']]) {
  if (!mine()) continue;
  const list = [], z = (min, hard) => ({ hrTimeInZone_1: min * 24, hrTimeInZone_2: min * (36 - hard * 0.6), hrTimeInZone_3: min * hard * 0.6, hrTimeInZone_4: 0 });
  for (let i = 0; i < 24; i++) { // erfundene, langsam schneller werdende Einheiten
    const run = addDays(T, -1 - i * 3), ride = addDays(T, -2 - i * 3);
    list.push(activity(100 + i, run, '07:00', 'running', 50, { distance: 9000 - i * 25, averageHR: 138 + i % 3, ...z(50, i < 9 && i % 2 === 0 ? 45 : 8) }), activity(200 + i, ride, '17:00', 'road_biking', 90, { distance: 45000, averageHR: 128 + i % 4, avgPower: 185 - i % 5, ...z(90, 10) }));
  }
  list.push(activity(300, T, '05:30', 'running', 30, { distance: 5000, ...z(30, 60) }), activity(301, addDays(T, -1), '12:00', 'lap_swimming', 40, { distance: 1800, averageHR: null, ...z(0, 0) }));
  const s = setup({ iso: ISO, garmin: { acts: list, day: (d, i) => (i % 4 === 1 ? { sleep: { sleepTimeSeconds: 23000 } } : {}) } }), page = await open(s, { width, theme }), tag = `analyse-${width}-${theme}`;
  const five = { energy: 4, sleep: 4, muscles: 4, calm: 4, drive: 4 };
  for (let i = 1; i < 45; i++) await s.storage.put('c:' + addDays(T, -i), { date: addDays(T, -i), sore: {}, pain: {}, feel: 2, alc: i % 4 === 1, stress: false, sick: false, sleepEst: null, health: 'ok', note: '', past: 2, yesterday: i < 4 ? ['trip'] : [], scales: five });
  const plan = (id, date, name, seconds) => s.storage.put('p:' + id, { id, date, sport: 'run', name, note: '', dur: seconds, dist: 0, created: 1, steps: [{ part: 'main', sport: 'run', repeat: 1, seconds, meters: 0, zone: 2, rest: 0, text: '' }] });
  for (let i = 0; i < 9; i++) await plan('r' + i, addDays(T, -1 - i * 3), 'Lockerer Lauf', 3000);
  await plan('heute', T, 'Dauerlauf <b>', 3600);
  await s.call('PUT', '/v1/profile', { perf: { lthrRide: 160 } }); s.storage.map.set('hr', { max: 188, rest: 50, floors: [94, 113, 132, 150, 169] }); await s.call('PUT', '/v1/goal', { aim: 'finish', focus: { swim: 20, ride: 40, run: 30, strength: 10 }, style: '8020' });
  await page.goto(HOME); await settle(page); await s.storage.put('hr', { max: 188, rest: 50, floors: [94, 113, 132, 150, 169] }); await page.reload(); await settle(page); await page.click('#tabs [data-tab=home]');
  await step(`${tag}: Heute`, () => has(page, /Training heute[^]*Dauerlauf <b>[^]*Deutlich kürzer und intensiver als geplant[^]*wie anstrengend/)); await inspect(page, `${tag}-heute`);
  await page.click('#main [data-unit=g300]'); await page.waitForTimeout(320); await step(`${tag}: Vergleich`, async () => assert.match(await page.innerText('#sheet'), /Einhaltung[^]*50 %[^]*kürzer und intensiver als geplant[^]*Dauer\s+1:00:00\s+30:00\s+−50 %[^]*Locker\s+100 %\s+40 %[^]*langsamer machen/)); await inspect(page, `${tag}-vergleich`);
  await page.click('#rating .btn.main'); await step(`${tag}: Zahl fehlt`, async () => assert.match(await page.innerText('#rating .error'), /1 bis 10/));
  page.net.fail = 'POST'; await page.check('[name=rpe][value="8"]'); await page.click('#rating .chip:text-is("Schwach")'); await page.click('#rating .btn.main'); await step(`${tag}: Fehler sichtbar`, () => page.waitForFunction(() => /schiefgegangen/.test(document.querySelector('#rating .error')?.textContent))); page.net.fail = null;
  await page.click('#rating .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: gespeichert`, async () => { await has(page, /Anstrengung 8 von 10/); const r = (await s.get('/v1/export')).data.ratings[0]; assert.deepEqual([r.rpe, r.feel], [8, 2]); });
  await page.click('#main [data-unit=g300]'); await page.waitForTimeout(320); await step(`${tag}: hart angefühlt`, async () => assert.match(await page.innerText('#sheet'), /hart angefühlt/)); await page.click('#sheet summary'); await inspect(page, `${tag}-bewertet`);
  await page.click('[data-act=ratingdel]'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: gelöscht`, async () => assert.equal((await s.get('/v1/export')).data.ratings.length, 0));
  await page.click('#tabs [data-tab=stats]'); await page.waitForSelector('#lbody details'); await step(`${tag}: Karten`, async () => { await has(page, /Locker und intensiv[^]*Diese Woche[^]*% locker[^]*Dein Konzept: rund 80 % locker/); await has(page, /lockeren Läufe waren oft intensiver/); await has(page, /\d+ Einheiten zählen hier noch nach den Pulszonen deiner Uhr: Zone 3 beginnt dort bei Puls 132, in deinem Profil bei 144[^]*nach und nach/); await area(page, 'endurance'); await has(page, /Formverlauf[^]*Dein Puls bei 1\d\d W[^]*bei gleicher Leistung[^]*Watt\s+1\d\d[^]*Fahrten\s+\d+/); assert.equal(await page.locator('[data-formline]').count(), 1); await page.click('[data-form=run]'); await has(page, /Dein Puls bei \d:\d\d min\/km[^]*bei gleicher Pace[^]*Mittelwert[^]*Pace\s+\d:\d\d[^]*Puls\s+1\d\d[^]*Läufe\s+\d+/); assert.deepEqual([await page.locator('[data-formline]').count(), await page.getAttribute('[data-form=run]', 'aria-pressed'), await page.getAttribute('[data-form=ride]', 'aria-pressed')], [1, 'true', 'false']); assert.ok(await page.locator('[data-formline=run] .pt').count() > 1); await page.click('#main summary:has-text("So liest du die Grafik")'); await inspect(page, `${tag}-ausdauer`); await area(page, 'recovery'); await has(page, /Alkohol getrunken[^]*kürzer geschlafen[^]*kein Beweis/); await inspect(page, `${tag}-erholung`); await area(page, 'week'); });
  await page.waitForSelector('#lbody details'); await page.evaluate(() => document.querySelectorAll('#main details').forEach(d => { d.open = true; })); await inspect(page, `${tag}-karten`);
  // Danach liest der Server die Originaldateien: Es gilt das Profil, der Hinweis zur Uhr verschwindet
  for (const a of list) if (a.averageHR) s.garmin.files[a.activityId] = fitZip(Array.from({ length: a.duration / 10 }, (_, i) => [i * 10, i % 10 < 8 ? 130 : 150]));
  for (let i = 0; i < 12; i++) await s.alarm();
  await page.reload(); await settle(page); await page.click('#tabs [data-tab=stats]'); await page.waitForSelector('#lbody details'); await step(`${tag}: nach Profil`, async () => { await has(page, /80 % locker, 20 % intensiv/); assert.doesNotMatch(await page.innerText('#main'), /Pulszonen deiner Uhr|oft intensiver/); }); await page.waitForSelector('#lbody details'); await page.evaluate(() => document.querySelectorAll('#main details').forEach(d => { d.open = true; })); await inspect(page, `${tag}-profil`);
  await more(page, 'server'); await step(`${tag}: Stand der Dateien`, () => has(page, /Aufzeichnungen ausgewertet: 49 von 50 Einheiten\./));
  await page.click('#tabs [data-tab=cal]'); await inspect(page, `${tag}-kalender`); await page.click('#main [data-unit=g301]'); await page.waitForTimeout(320); await inspect(page, `${tag}-schwimmen`); await page.click('#sheet [data-act=close]');
  assert.deepEqual(page.errors, []); await page.context().close();
}

// ---------- Konto und Anmeldung unter der eigenen Adresse ----------
// Hier läuft alles wie auf dem echten Server: gleiche Herkunft, Anmeldung mit Cookie.
async function openOwn(s, width) {
  const home = `http://eigen.localhost:${web.address().port}/`, page = await open(s, { width, home, connected: false }), jar = { cookie: '' };
  await page.route(home + 'v1/**', async route => {
    const q = route.request(), post = q.method() !== 'GET'; if (page.net.down) return route.abort();
    const r = await s.send(new Request(API + q.url().slice(home.length - 1), { method: q.method(), headers: { ...(jar.cookie && { Cookie: jar.cookie }), ...(post && { Origin: API }) }, body: post ? q.postData() : undefined }));
    const set = r.headers.get('Set-Cookie'); if (set) jar.cookie = /Max-Age=0/.test(set) ? '' : set.split(';')[0];
    return route.fulfill({ status: r.status, contentType: 'application/json', body: await r.text() });
  });
  page.jar = jar; await page.goto(home); await page.waitForSelector('#connect'); await page.waitForTimeout(300); return page;
}
for (const width of [375, 320, 1280]) if (mine()) {
  const s = await normal(), tag = `konto-${width}`, page = await openOwn(s, width), sheet = () => page.innerText('#sheet'), gone = () => page.waitForSelector('#sheet', { state: 'hidden' }), PASS = 'ein-langes-Testpasswort';
  const codeOf = () => /Dein Code: (\d{6})/.exec(s.mails.at(-1).text)[1], enter = () => page.waitForSelector('#tabs:not([hidden])').then(() => settle(page));
  await step(`${tag}: ohne E-Mail-Versand nur Passwort`, async () => assert.equal(await page.locator('[data-way]').count(), 0)); await inspect(page, `${tag}-start`);
  await page.fill('[name=pass]', 'falsch'); await page.click('#connect .btn'); await step(`${tag}: falsch`, () => page.waitForFunction(() => /stimmt nicht/.test(document.querySelector('#connect .error').textContent)));
  await page.fill('[name=pass]', PASSWORD); await page.click('#connect .btn'); await enter();
  await more(page, 'account'); await page.waitForSelector('[data-account=mail]'); await inspect(page, `${tag}-leer`); await step(`${tag}: erst die Adresse`, async () => assert.equal(await page.locator('[data-account=password]').count(), 0));
  await page.click('[data-account=mail]'); await page.waitForTimeout(320); await inspect(page, `${tag}-adresse`); await page.fill('#accmail [name=mail]', 'ich@example.test'); await page.fill('#accmail [name=proof]', 'falsch'); await page.click('#accmail .btn.main');
  await step(`${tag}: Passwort nötig`, async () => { await page.waitForFunction(() => /stimmt nicht/.test(document.querySelector('#sheet .error')?.textContent)); assert.equal(await page.inputValue('#accmail [name=mail]'), 'ich@example.test'); });
  await page.fill('#accmail [name=proof]', PASSWORD); await page.click('#accmail .btn.main'); await gone(); await step(`${tag}: Adresse da`, () => has(page, /ich@example\.test/));
  await page.click('[data-account=password]'); await page.waitForTimeout(320); await inspect(page, `${tag}-passwort`); await page.fill('#accpassword [name=proof]', PASSWORD); await page.fill('#accpassword [name=password]', PASS); await page.fill('#accpassword [name=again]', PASS + 'x'); await page.click('#accpassword .btn.main');
  await step(`${tag}: verschieden`, async () => assert.match(await sheet(), /sind verschieden/)); await page.fill('#accpassword [name=again]', PASS); await page.click('#accpassword .btn.main'); await gone(); await inspect(page, `${tag}-fertig`);
  // Jetzt mit E-Mail-Versand: Adresse bestätigen, Passwort durch Code ersetzen und entfernen
  s.mailOn(); await page.click('#main .head button'); await page.click('#main [data-more=account]'); await page.waitForSelector('[data-account=mail]:has-text("bestätigen")'); await page.click('[data-account=mail]'); await page.fill('#accmail [name=proof]', PASS); await page.click('#accmail .btn.main'); await page.waitForSelector('#accconfirm'); await page.waitForTimeout(320); await inspect(page, `${tag}-code`);
  await page.fill('#accconfirm [name=code]', codeOf()); await page.click('#accconfirm .btn.main'); await gone(); await step(`${tag}: bestätigt`, () => has(page, /Bestätigt\./));
  s.later(2); await page.click('[data-account=drop]'); await page.click('#accdrop [data-account=code]'); await page.waitForSelector('#accdrop [name=proofCode]'); await page.waitForTimeout(320); await inspect(page, `${tag}-entfernen`); await page.fill('#accdrop [name=proofCode]', codeOf()); await page.click('#accdrop .btn.danger'); await gone(); await step(`${tag}: ohne Passwort`, () => has(page, /noch kein eigenes Passwort/));
  // Jemand anderes meldet sich mit Code an: kein Wert und kein offenes Krafttraining vom Vorgänger
  await s.addAccount('anna@example.test'); await page.evaluate(() => localStorage.setItem('formwerk_kraft_offen', '[{"id":"geheim"}]')); s.later(60 * 24 * 61); await page.clock.setFixedTime(s.clock.now); await page.reload(); await page.waitForSelector('#connect'); await page.waitForSelector('[data-way=code]');
  await step(`${tag}: offenes Training bleibt beim Ablaufen`, async () => assert.ok(await page.evaluate(() => localStorage.getItem('formwerk_kraft_offen'))));
  await inspect(page, `${tag}-wahl`); await page.click('[data-way=code]'); await inspect(page, `${tag}-per-code`); await page.fill('#connect [name=mail]', 'anna@example.test'); await page.click('#connect .btn.main'); await page.waitForSelector('#connect [name=code]'); await inspect(page, `${tag}-code-eingeben`);
  await page.reload(); await page.waitForSelector('#connect [name=code]'); // das iPhone hat die App beim Wechsel zur Mail geschlossen
  await page.fill('#connect [name=code]', codeOf()); await page.click('#connect .btn.main'); await page.waitForFunction(() => !document.querySelector('#connect')); await settle(page);
  await step(`${tag}: nichts vom Vorgänger`, async () => { const keys = await page.evaluate(() => JSON.stringify(localStorage)); assert.ok(!keys.includes('geheim')); assert.ok(!keys.includes('Dauerlauf')); assert.match(page.jar.cookie, /\./); const store = [...s.stores.values()].at(-1); assert.ok(![...store.db.map.keys()].some(k => /^[sda]:/.test(k))); });
  await inspect(page, `${tag}-neues-konto`); await page.context().close();
}

// Stufe 2: einladen, Einladung annehmen, KI-Coach zustimmen, Einwilligung nachholen, Konto löschen
for (const width of [375, 320, 1280]) if (mine()) {
  const s = await normal(), tag = `einladung-${width}`, own = await openOwn(s, width), sheet = p => p.innerText('#sheet'), gone = p => p.waitForSelector('#sheet', { state: 'hidden' }), PASS = 'ein-langes-Testpasswort'; fakeAI(s);
  const enter = p => p.waitForSelector('#tabs:not([hidden])').then(() => settle(p)), shot = async (p, name) => { await p.waitForTimeout(320); await inspect(p, `${tag}-${name}`); };
  await step(`${tag}: ohne Betreiber kein Impressum`, async () => assert.equal(await own.locator('[data-act=legal]:visible').count(), 0));
  await own.fill('[name=pass]', PASSWORD); await own.click('#connect .btn'); await enter(own); await more(own, 'invites'); await own.waitForSelector('[data-join=limit]'); await shot(own, 'nicht-eingerichtet'); await step(`${tag}: noch aus`, async () => { await has(own, /Noch nicht eingerichtet/); assert.equal(await own.locator('[data-join=new]').count(), 0); });
  s.mailOn(); s.operatorOn(); await own.click('#main .head button'); await own.click('#main [data-more=invites]'); await own.click('[data-join=new]'); await shot(own, 'einladen');
  await own.fill('#invite [name=mail]', 'anna.mit.einer.langen.adresse@example.test'); await own.check('#invite [name=plus]'); await own.click('#invite .btn.main'); await gone(own); await shot(own, 'offen'); await step(`${tag}: offen`, () => has(own, /Offene Einladungen[^]*anna\.mit/));
  await own.click('[data-join=limit]'); await shot(own, 'grenze'); await own.fill('#alllimit [name=usd]', '12,50'); await own.click('#alllimit .btn.main'); await gone(own); await step(`${tag}: Grenze`, () => has(own, /Bei 12,50 US-Dollar/));
  const token = () => /#einladung=([0-9a-f]{64})/.exec(s.mails.at(-1).text)[1], here = own.url().split('#')[0];
  await own.goto(`${here}#einladung=${token()}`); await own.waitForSelector('#sheet:not([hidden])'); await step(`${tag}: schon angemeldet`, async () => { assert.match(await sheet(own), /schon ein Konto angemeldet/); assert.ok(!own.url().includes('einladung')); });
  // Die eingeladene Person auf ihrem eigenen Gerät
  const anna = await openOwn(s, width); await step(`${tag}: Impressum auf der Startseite`, async () => { await anna.click('[data-act=legal]'); assert.match(await sheet(anna), /Erika Beispiel\s+Beispielweg 1\s+12345 Musterstadt/); }); await shot(anna, 'impressum'); await anna.click('#sheet [data-act=close]');
  await anna.goto(`${here}#einladung=${'0'.repeat(64)}`); await anna.waitForSelector('[data-join=leave]'); await shot(anna, 'ungueltig'); await anna.click('[data-join=leave]'); await anna.waitForSelector('#connect');
  await anna.goto(`${here}#einladung=${token()}`); await anna.waitForSelector('#join'); await shot(anna, 'annehmen');
  await step(`${tag}: nichts vorausgewählt, Link weg`, async () => { assert.equal(await anna.locator('#join :checked').count(), 0); assert.ok(!anna.url().includes('einladung')); assert.ok(!(await anna.evaluate(() => JSON.stringify(localStorage))).includes(token())); });
  await anna.click('[data-join=code]'); await shot(anna, 'mit-code'); await anna.click('[data-join=pass]');
  await anna.fill('#join [name=password]', PASS); await anna.fill('#join [name=again]', PASS + 'x'); await anna.click('#join .btn.main'); await step(`${tag}: Häkchen Pflicht`, async () => assert.equal(await anna.locator('#join').count(), 1)); await anna.check('#join [name=adult]'); await anna.check('#join [name=data]'); await anna.click('#join .btn.main'); await step(`${tag}: verschieden`, () => has(anna, /sind verschieden/));
  await anna.click('#join [data-act=privacy]'); await anna.waitForTimeout(320); await step(`${tag}: Datenschutz nennt den Betreiber`, async () => { const t = await sheet(anna); assert.match(t, /Erika Beispiel, Beispielweg 1/); assert.match(t, /Einladung und Zugang/); assert.match(t, /Art\. 9 Abs\. 2/); assert.match(t, /eingeschränkt wird/); assert.doesNotMatch(t, /Du selbst|für eine Person|[dD]ein Server|[dD]einem Server|eigener Server|Garmin-Schlüssel entfernst/); }); await shot(anna, 'datenschutz'); await anna.click('#sheet [data-act=close]');
  await anna.fill('#join [name=again]', PASS); await anna.click('#join .btn.main'); await enter(anna); await shot(anna, 'uebersicht'); await step(`${tag}: kein Hinweis auf Garmin-Schlüssel`, async () => assert.doesNotMatch(await anna.innerText('#main'), /Garmin|APP_PASSWORD/));
  for (const t of ['cal', 'stats']) { await anna.click(`#tabs [data-tab=${t}]`); await settle(anna); await shot(anna, t); await step(`${tag}: ${t} ohne Garmin`, async () => assert.doesNotMatch(await anna.innerText('#main'), /Garmin/)); }
  await anna.click('#tabs [data-tab=more]'); await settle(anna); await shot(anna, 'mehr'); await step(`${tag}: Mehr für Eingeladene`, async () => { const t = await anna.innerText('#main'); assert.match(t, /Konto löschen/); assert.match(t, /Impressum/); assert.doesNotMatch(t, /Einladungen|KI-Kosten|Alles löschen|US-Dollar/); });
  await anna.click('#main [data-more=server]'); await shot(anna, 'server'); await anna.click('#main .head button');
  await anna.click('#main [data-more=aiplus]'); await anna.waitForSelector('#aiyes'); await shot(anna, 'ki-zustimmung'); await anna.check('#aiyes [name=ai]'); await anna.click('#aiyes .btn.main'); await anna.waitForSelector('[data-join=aioff]'); await shot(anna, 'ki-an'); await step(`${tag}: vier Wochen`, () => has(anna, /4 von 4/));
  await anna.click('[data-join=aioff]'); await anna.waitForSelector('#aiyes'); await anna.evaluate(() => document.querySelector('#toast').classList.remove('on'));
  // Plus beenden: Der KI-Coach erklärt, warum er nicht plant
  await own.click('#sheet [data-act=close]').catch(() => {}); await more(own, 'invites'); await own.waitForSelector('[data-join=plusoff]'); await shot(own, 'konten'); await own.click('[data-join=plusoff]'); await own.waitForSelector('[data-join=pluson]'); await anna.reload(); await enter(anna); await more(anna, 'aiplus'); await anna.waitForFunction(() => /gehört zu Plus/.test(document.querySelector('#main').innerText)); await shot(anna, 'ohne-plus');
  // Hinweis geändert: Einwilligung nachholen, dann Konto löschen
  const store = [...s.stores.values()].at(-1); store.member = { ...store.member, data: null }; await anna.reload(); await anna.waitForSelector('#consent'); await step(`${tag}: Name in der Einwilligung`, () => has(anna, /dass Erika Beispiel meine/)); await shot(anna, 'einwilligung'); await anna.check('#consent [name=adult]'); await anna.check('#consent [name=data]'); await anna.click('#consent .btn.main'); await enter(anna);
  await anna.click('#tabs [data-tab=more]'); await anna.click('#main [data-act=wipe]'); await shot(anna, 'konto-loeschen'); await anna.click('[data-act=wipe2]'); await step(`${tag}: ohne Garmin`, async () => assert.doesNotMatch(await sheet(anna), /Garmin/)); await anna.click('[data-act=wipe3]'); await anna.waitForSelector('#connect'); await step(`${tag}: gelöscht`, async () => assert.equal(store.db.map.size, 0));
  await step(`${tag}: Besitzer behält alles`, async () => assert.ok([...s.storage.map.keys()].some(k => k.startsWith('d:'))));
  await own.context().close(); await anna.context().close();
}

// ---------- Abläufe ----------
if (mine()) {
  const s = await normal(), page = await open(s, { connected: false, width: 375 });
  await page.goto(HOME); await page.waitForTimeout(300); await inspect(page, 'start'); await step('Logo auf der Startseite', async () => assert.equal(await page.locator('svg[aria-label=Triaholic365]:visible').count(), 1));
  await page.click('[data-act=privacy]'); await page.waitForTimeout(320); await inspect(page, 'datenschutz'); await page.click('#sheet [data-act=close]');
  await page.fill('[name=url]', 'server.test/'); await page.fill('[name=pass]', 'falsch'); await page.click('#connect .btn');
  await step('Verbinden mit falschem Passwort', async () => { await page.waitForFunction(() => document.querySelector('#connect .error').textContent); await has(page, /Passwort stimmt nicht/); assert.equal(await page.inputValue('[name=url]'), 'server.test/'); });
  await inspect(page, 'start-fehler');
  await page.fill('[name=pass]', PASSWORD); await page.click('#connect .btn'); await page.waitForSelector('#tabs:not([hidden])'); await settle(page);
  await step('Verbunden', () => has(page, /\d+\n+Erholung\n+(gut|teilweise|wenig) erholt/));

  await step('Kein Alles-gut-Knopf', async () => assert.equal(await page.locator('[data-act=allgood]').count(), 0));
  await page.click('#main [data-act=check]'); await page.waitForTimeout(320); await inspect(page, 'check-leer'); await page.click('#check .btn.main');
  await step('Morgen-Check: fehlende Antworten', async () => assert.match(await page.innerText('#sheet .error'), /Energie, Schlaf, Muskeln, Stress, Lust/));
  await answer(page, { energy: 2, muscles: 3 }); await page.check('[name=pain_knie]'); await page.click('#check .btn.main');
  await step('Morgen-Check: Schmerzstärke nötig', async () => assert.match(await page.innerText('#sheet .error'), /wie stark.*Knie/)); await inspect(page, 'check-schmerz');
  page.net.fail = 'POST'; await page.check('[name=level_knie][value="3"]'); await page.check('[name=sore_vorn][value="4"]'); await page.fill('[name=note]', 'Test <b>');
  await page.click('#check .btn.main');
  await step('Morgen-Check: Eingabe bleibt bei Fehler', async () => { await page.waitForFunction(() => document.querySelector('#sheet .error')?.textContent); assert.ok(await page.isChecked('[name=pain_knie]')); });
  await inspect(page, 'check-fehler');
  page.net.fail = null; await page.click('#check .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' });
  await step('Morgen-Check gespeichert', async () => { await has(page, /Morgen-Check: 17 von 25 Punkten, Muskelkater, Schmerz/); const c = (await s.get('/v1/checkin')).data.checkin; assert.deepEqual([c.pain, c.sore, c.feel, c.scales, c.note], [{ knie: 3 }, { vorn: 4 }, 1, { energy: 2, sleep: 4, muscles: 3, calm: 4, drive: 4 }, 'Test <b>']); assert.ok((await s.get('/v1/summary')).data.recommendation.tired.includes('Beine vorn')); });
  await inspect(page, 'nach-check');

  await page.click('#main [data-act=weight]'); await page.fill('[name=kg]', '12'); await page.click('#weight .btn.main'); await step('Gewicht zu klein', async () => assert.match(await page.innerText('#sheet .error'), /25 und 300/));
  await page.fill('[name=kg]', '81,4'); await page.click('#weight .btn.main'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step('Gewicht mit Komma', () => has(page, /81,4\s?kg/));

  await area(page, 'recovery'); await page.locator('[data-chart=hrv]').tap(); await step('Wert antippen', async () => assert.match(await text(page), /\d+\. \S+: \d+ ms/)); await inspect(page, 'diagramm-wert');
  await step('Keine Seite Wochenziele', async () => { await go(page, 'more'); assert.equal(await page.locator('[data-more=goals]').count(), 0); });
  await go(page, 'more'); await page.click('[data-act=export]'); await page.waitForSelector('[data-act=savefile]'); await page.waitForTimeout(320); await inspect(page, 'export');
  await step('Export-Datei', async () => {
    await page.evaluate(() => { navigator.canShare = undefined; });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=savefile]')]);
    const d = JSON.parse(readFileSync(await dl.path(), 'utf8')); assert.equal(d.weights[0].kg, 81.4); assert.match(dl.suggestedFilename(), /^formwerk-export-2026-03-10\.json$/);
  });
  await page.click('#sheet [data-act=close]');
  await page.click('[data-act=wipe]'); await page.waitForTimeout(320); await inspect(page, 'loeschen-1'); await page.click('[data-act=wipe2]'); await page.waitForTimeout(320); await inspect(page, 'loeschen-2');
  page.net.fail = 'POST'; await page.click('[data-act=wipe3]'); await step('Löschen fehlgeschlagen: nichts ist weg', async () => { await page.waitForFunction(() => document.querySelector('#sheet .error')?.textContent); assert.ok(await page.evaluate(() => localStorage.getItem('formwerk_last'))); });
  page.net.fail = null; await page.click('[data-act=wipe3]'); await page.waitForSelector('#connect');
  await step('Alles gelöscht', async () => { assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ['fremd']); assert.deepEqual([...s.storage.map.keys()], ['meta']); });
  await page.fill('[name=url]', 'server.test'); await page.fill('[name=pass]', PASSWORD); await page.click('#connect .btn'); await page.waitForSelector('#tabs:not([hidden])'); await settle(page);
  await step('Nach dem Löschen ruht der Abruf', () => has(page, /Garmin-Abruf ruht/)); await inspect(page, 'zustand-geloescht');
  await page.click('#main .banner [data-act=refetch]'); await step('Neu gestartet', () => page.waitForFunction(() => !/ruht/.test(document.querySelector('#main').innerText))); await inspect(page, 'neu-gestartet');
  await page.context().close();
}
if (mine()) { // Offline mit alten Werten, falsches Passwort, ganz ohne Werte
  const s = await normal(), last = (await s.get('/v1/summary')).data;
  s.clock.now += 26 * 3600000;
  let page = await open(s, { width: 375, last }); page.net.down = true; await page.goto(HOME); await settle(page);
  await step('Offline', async () => { await has(page, /Offline\. Du siehst die Werte von 10\. März/); await has(page, /Morgen-Check/); }); await inspect(page, 'zustand-offline'); await page.context().close();
  page = await open(s, { width: 375 }); page.net.down = true; await page.goto(HOME); await settle(page); await step('Offline leer', () => has(page, /Offline/)); await inspect(page, 'zustand-offline-leer'); await page.context().close();
  s.env.APP_PASSWORD = 'geaendert'; page = await open(s, { width: 375, last }); await page.goto(HOME); await settle(page);
  await step('Passwort falsch', () => has(page, /Passwort stimmt nicht mehr/)); await inspect(page, 'zustand-passwort');
  await page.click('[data-act=reconnect]'); await inspect(page, 'zustand-passwort-neu'); await page.context().close();
}
if (mine()) { // Fremder Text darf nie als Programm laufen
  const s = await normal(), last = (await s.get('/v1/summary')).data; last.recommendation.tired = ['<img src=x onerror=alert(1)>']; last.recovery.parts[0].text = '<b>x</b>';
  const page = await open(s, { last }); page.net.down = true; await page.goto(HOME); await settle(page);
  await step('Texte escapen', async () => { await page.waitForTimeout(400); await page.click('[data-kraft=session]'); await page.waitForSelector('#sheet .exrow'); assert.equal(await page.locator('#main img, #sheet img').count(), 0); assert.match(await page.innerText('#sheet'), /<img src=x/); }); await page.context().close();
}
if (mine()) { // Fenster: Seite dahinter bleibt stehen
  const page = await open(await normal()); await page.goto(HOME); await settle(page);
  await page.evaluate(() => scrollTo(0, 300)); await page.waitForTimeout(100); await page.evaluate(() => document.querySelector('#main [data-act=weight]').click()); await page.waitForTimeout(300);
  await step('Fenster sperrt die Seite', async () => { assert.equal(await page.evaluate(() => document.body.classList.contains('locked')), true); await page.keyboard.press('Escape'); await page.waitForTimeout(100); assert.equal(await page.evaluate(() => Math.round(scrollY)), 300); });
  await page.context().close();
}
for (const [width, theme] of [[320, 'light'], [375, 'dark'], [390, 'light'], [1280, 'dark']]) if (mine()) { // Kraft
  const s = setup({ iso: ISO, garmin: { acts } }), page = await open(s, { width, theme }), tag = `kraft-${width}-${theme}`, w = () => page.innerText('#workout'), sheet = () => page.innerText('#sheet'), later = async sec => { s.clock.now += sec * 1000; await page.clock.setFixedTime(s.clock.now); await page.waitForTimeout(350); };
  const ses = async () => { await go(page, 'home'); await page.click('[data-kraft=session]'); await page.waitForSelector('#sheet .exrow'); await page.waitForTimeout(300); }, shut = async () => { await page.click('#sheet [data-act=close]'); await page.waitForTimeout(80); };
  await page.goto(HOME); await settle(page); await go(page, 'home'); await page.waitForSelector('[data-k=setup]'); await inspect(page, `${tag}-uebersicht-neu`);
  await step(`${tag}: ohne Einrichtung`, async () => { await has(page, /Jetzt trainieren[^]*Kraft.?einheit[^]*Quick Session[^]*Ausrüstung wählen/); assert.doesNotMatch(await text(page), /Neue Einheit/); assert.equal(await page.locator('#tabs [data-tab=strength]').count(), 0); });
  await page.click('[data-k=setup]'); await page.waitForTimeout(320); await page.click('#sheet .chip:has([value=kh])'); await page.click('#sheet .chip:has([name=level][value="2"])'); await page.click('#sheet .seg label:has([name=perweek][value="3"])'); await page.click('#sheet .seg label:has([name=day5][value=off])'); await inspect(page, `${tag}-einrichten`); await page.locator('#sheet .gymdays').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.argv[2]}/${tag}-tage.png` }); await page.click('#kraftsetup .btn.main'); await page.waitForTimeout(500);
  await step(`${tag}: Tage und Anzahl`, async () => { assert.equal(s.storage.map.get('kraft').days.join(), 'home,home,home,home,home,off,home'); assert.equal(s.storage.map.get('settings').strengthGoal, 3); assert.ok(!('perWeek' in s.storage.map.get('kraft'))); });
  await more(page, 'strength'); await page.click('[data-k=weak]'); await page.waitForTimeout(320); await page.click('#sheet .chip:has([value=knie])'); await inspect(page, `${tag}-schwachstellen`); await page.click('#kraftsetup .btn.main'); await page.waitForTimeout(500);
  await step(`${tag}: eingerichtet`, async () => { await has(page, /Krafttraining[^]*Fortgeschritten · 3 × pro Woche · zu Hause Mo[^]*Schwachstellen[^]*Knie[^]*Alle Übungen/); const k = s.storage.map.get('kraft'); assert.deepEqual([k.level, k.equipment, k.weak, k.own], [2, ['kh'], ['knie'], []]); assert.equal(await page.evaluate(() => localStorage.getItem('formwerk_kraft_setup')), null); }); await inspect(page, `${tag}-mehr`);
  await ses(); await inspect(page, `${tag}-einheit-spontan`); await step(`${tag}: spontan`, async () => assert.match(await sheet(), /Einheit A[^]*Ganzkörper A[^]*Hauptteil|Einheit A[^]*Ganzkörper A[^]*Kräftigen/));
  // Übung ansehen, Gewicht merken, tauschen. Danach geht es zurück zur Einheit.
  const heavy = async () => { const n = await page.locator('.exrow[data-list=plan]').count(); for (let i = 0; i < n; i++) { await page.locator('.exrow[data-list=plan]').nth(i).click(); await page.waitForTimeout(320); if (await page.$('#kweight')) return page.innerText('#sheet h2'); await page.click('[data-k=exback]'); await page.waitForTimeout(100); } throw new Error('keine Übung mit Gewicht'); };
  const name = await heavy(); await inspect(page, `${tag}-uebung`); await page.fill('#kweight [name=kg]', 'abc'); await page.click('#kweight .btn.main'); await step(`${tag}: falsches Gewicht`, async () => assert.match(await sheet(), /zwischen 0 und 500/));
  await page.fill('#kweight [name=kg]', '12,5'); await page.click('#kweight .btn.main'); await page.waitForTimeout(400); await step(`${tag}: Gewicht gespeichert`, async () => assert.deepEqual(Object.values(s.storage.map.get('kraft').weights).map(x => x.kg), [12.5]));
  await step(`${tag}: Gewicht in der Liste`, async () => assert.match(await sheet(), /12,5 kg/)); await page.click(`#sheet .exrow:has-text("${name}")`); await page.waitForTimeout(320); await step(`${tag}: eigenes Gewicht`, async () => assert.match(await sheet(), /Dein eingetragenes Gewicht: 12,5 kg/)); await page.click('[data-k=swap]'); await inspect(page, `${tag}-tauschen`); await page.click('#sheet [data-k=swapto]'); await page.waitForTimeout(400);
  await step(`${tag}: getauscht`, async () => { assert.equal(Object.keys(s.storage.map.get('kraft').swaps).length, 1); assert.doesNotMatch((await page.locator('#sheet .exlist').first().innerText()), new RegExp(name.replace(/[()]/g, '.'))); });
  await shut(); await more(page, 'strength'); await page.click('[data-k=setup]'); await page.click('[data-k=unswap]'); await page.waitForTimeout(400); await step(`${tag}: zurückgesetzt`, async () => assert.deepEqual(s.storage.map.get('kraft').swaps, {}));
  await page.click('[data-k=library]'); await page.waitForTimeout(320); await inspect(page, `${tag}-alle`); await page.selectOption('[data-klib]', 'mobility'); await page.click('#sheet [data-k=lib]'); await inspect(page, `${tag}-mobility`); await page.click('[data-k=exback]'); await step(`${tag}: zurück zur Liste`, async () => assert.equal(await page.inputValue('[data-klib]'), 'mobility')); await shut(); await go(page, 'home');
  await page.click('[data-kraft=quick]'); await page.waitForTimeout(320); await inspect(page, `${tag}-quick`); await page.click('[data-k=q][data-v=studio]'); await step(`${tag}: Quick Studio`, async () => assert.equal(await page.getAttribute('[data-name=type][data-v=studio]', 'aria-pressed'), 'true')); await page.click('#sheet [data-act=close]');
  // Kalender: heute und in zwei Tagen geplant, dazu eine Einheit mit Übungen aus einem früheren KI-Plan
  await s.post('/v1/plan', { date: T, sport: 'strength', name: 'Kraft <i>', dur: 2700, note: 'Stabil bleiben' }); await s.post('/v1/plan', { date: addDays(T, 2), sport: 'strength', name: 'Kraft', dur: 1800 });
  await s.storage.put('p:alt', { id: 'alt', date: addDays(T, 3), sport: 'strength', name: 'Alt', note: '', dur: 2400, dist: 0, ai: true, created: 1, exercises: [{ name: 'Kniebeuge', sets: 3, reps: '8', reserve: 2, rest: 90 }] });
  const plans = () => [...s.storage.map.entries()].filter(([k]) => k.startsWith('p:')).map(([, p]) => p), later2 = () => plans().find(p => p.dur === 1800);
  await page.reload(); await settle(page); await go(page, 'home'); await page.waitForSelector('[data-k=startplan]'); await inspect(page, `${tag}-heute`); await step(`${tag}: heute geplant`, () => has(page, /Heute geplant[^]*Kraft: Ganzkörper A · \d+ Übungen, etwa (4[0-5]|3\d) Minuten[^]*Krafttraining starten[^]*Jetzt trainieren/));
  await go(page, 'cal'); await inspect(page, `${tag}-kalender`); await page.click(`#main [data-plan="${later2().id}"]`); await page.waitForSelector('#kplan .exrow'); await page.waitForTimeout(320); await inspect(page, `${tag}-geplant`); await step(`${tag}: geplante Einheit`, async () => assert.match(await sheet(), /Ganzkörper B · \d+ Übungen, etwa (30|2\d) Minuten[^]*Heute schon trainieren[^]*Ändern oder verschieben/)); await step(`${tag}: Knöpfe frei`, async () => { const [x, y] = await page.evaluate(() => { document.querySelector('[data-plan-edit]').scrollIntoView({ block: 'end' }); return [document.querySelector('#kplan .foot'), document.querySelector('[data-plan-edit]')].map(e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }); }); assert.ok(x[1] <= y[0] + 1, `${x} ${y}`); }); if (OUT) await page.screenshot({ path: join(OUT, `${tag}-geplant-ende.png`) }); await page.click('#kplan .exrow'); await page.waitForTimeout(200); await page.click('[data-k=exback]'); await page.waitForSelector('#kplan .exrow'); await shut();
  await page.click('#main [data-plan=alt]'); await page.waitForTimeout(320); await inspect(page, `${tag}-alt`); await step(`${tag}: alte Übungen`, async () => { assert.match(await sheet(), /Kniebeuge[^]*früheren KI-Plan/); assert.equal(await page.locator('#sheet [data-k=start]').count(), 0); }); await page.click('[data-act=planown]'); await page.waitForSelector('#kplan .exrow'); await step(`${tag}: neue Übungen`, () => assert.ok(!('exercises' in s.storage.map.get('p:alt')))); await shut();
  await go(page, 'home');
  // Training ohne Netz
  page.net.down = true; await page.waitForTimeout(50);
  await page.click('[data-k=startplan]'); await page.waitForTimeout(200); await inspect(page, `${tag}-training`);
  await step(`${tag}: Hintergrund gesperrt`, async () => assert.ok(await page.evaluate(() => document.querySelector('#root').inert)));
  let seen = new Set(), n = 0;
  while (await page.locator('#kfinish').count() === 0 && n++ < 150) {
    if (await page.locator('[data-k=skiprest]').count()) { if (!seen.has('pause')) { seen.add('pause'); await step(`${tag}: Pause`, async () => { const a = await page.innerText('#kclock'); await page.click('[data-k=plus]'); assert.notEqual(await page.innerText('#kclock'), a); }); await inspect(page, `${tag}-pause`); } await page.click('[data-k=skiprest]'); }
    else if (await page.locator('[data-k=set]').count()) {
      if (await page.locator('#kkg').count() && !seen.has('kg')) { seen.add('kg'); await page.fill('#kkg', '14'); await page.click('[data-k=step][data-for=kreps][data-by="1"]'); await inspect(page, `${tag}-gewicht`); }
      await page.click('[data-k=set]');
      if (!seen.has('aendern')) { seen.add('aendern'); if (!await page.locator('[data-k=editset]').count()) { await page.click('[data-k=overview]'); await page.waitForTimeout(320); await inspect(page, `${tag}-liste`); await page.click('#sheet [data-k=jump]:not(:has-text("0 von"))'); } await page.click('[data-k=editset]'); await page.waitForTimeout(320); await inspect(page, `${tag}-satz`); await page.fill('#keditset [name=a]', '9'); await page.click('#keditset .btn'); await step(`${tag}: Satz geändert`, async () => { assert.match(await page.innerText('.setrow .ok'), /9/); assert.ok(await page.evaluate(() => document.querySelector('#root').inert)); }); }
      if (!seen.has('neu')) { // App geschlossen und neu geöffnet: Der Stand bleibt
        seen.add('neu'); const before = await page.innerText('#workout h1'); await page.reload(); await page.waitForSelector('[data-k=resume]'); await inspect(page, `${tag}-weiter`); await go(page, 'more'); await page.click('[data-act=disconnect]'); await step(`${tag}: Abmelden warnt`, async () => assert.match(await sheet(), /noch ein Krafttraining, das nicht gesendet ist/)); await page.click('#sheet [data-act=close]'); await go(page, 'home'); await page.click('[data-k=resume]'); await step(`${tag}: fortgesetzt`, async () => { assert.equal(await page.innerText('#workout h1'), before); assert.equal(await page.locator('.setrow .ok').count(), 1); });
      }
    } else if (await page.locator('[data-k=hold], .hold').count()) {
      if (!seen.has('uhr')) {
        seen.add('uhr'); if (!await page.locator('.hold').count()) await page.click('[data-k=hold]'); await inspect(page, `${tag}-uhr`); await page.click('[data-k=pause]'); await step(`${tag}: Uhr angehalten`, async () => { const a = await page.innerText('#kclock'); await later(20); assert.equal(await page.innerText('#kclock'), a); });
        await page.click('[data-k=pause]'); for (let k = 0; k < 3 && await page.locator('.hold').count(); k++) await later(300); await step(`${tag}: Uhr zählt den Satz`, async () => assert.equal(await page.locator('.hold').count(), 0));
      } else await page.click(await page.locator('.hold').count() ? '[data-k=early]' : '[data-k=byhand]');
    } else await page.waitForTimeout(100);
  }
  await step(`${tag}: alles gesehen`, async () => { for (const k of ['pause', 'kg', 'uhr', 'aendern', 'neu']) assert.ok(seen.has(k), k); });
  await later(1200); await page.click('#kfinish .seg label:nth-child(7)'); await page.fill('#kfinish textarea', 'Ging gut <b>'); await inspect(page, `${tag}-geschafft`); await step(`${tag}: Muskelbild`, async () => assert.match(await w(), /Geschafft![^]*Trainierte Muskeln/)); await page.click('#kfinish .btn.main'); await page.waitForTimeout(400);
  await step(`${tag}: wartet auf Netz`, async () => { await has(page, /1 Krafteinheit wartet auf Netz[^]*Dein Krafttraining ist gespeichert und wartet auf Netz/); assert.equal(await page.locator('[data-k=startplan]').count(), 0); assert.ok(![...s.storage.map.keys()].some(k => k.startsWith('s:fw-'))); assert.equal(await page.evaluate(() => document.querySelector('#root').inert), false); }); await inspect(page, `${tag}-offen`);
  page.net.down = false; await page.click('[data-k=retry]'); await page.waitForTimeout(500);
  await step(`${tag}: nachgesendet`, async () => { const k = [...s.storage.map.keys()].filter(x => x.startsWith('s:fw-')); assert.equal(k.length, 1); const v = s.storage.map.get(k[0]); assert.equal(v.rpe, 7); assert.ok(v.exercises.some(e => e.sets.some(x => x.kg === 14))); assert.equal(await page.evaluate(() => localStorage.getItem('formwerk_kraft_offen')), null); assert.doesNotMatch(await text(page), /wartet auf Netz/); await has(page, /Training heute[^]*✓ Geplant/); });
  await go(page, 'stats'); await page.click('[data-stats=strength]'); await inspect(page, `${tag}-analyse`); await step(`${tag}: Analyse`, async () => { await has(page, /Trainierte Muskeln[^]*Sätze[^]*Letzte Einheiten[^]*Ganzkörper A/); });
  await page.click('[data-k=log]'); await page.waitForTimeout(500); await inspect(page, `${tag}-einheit`); await step(`${tag}: Einheit`, async () => assert.match(await sheet(), /Trainierte Muskeln[^]*Übungen[^]*Ging gut <b>[^]*Krafteinheit löschen/)); await page.click('#sheet [data-act=close]');
  await page.click('[data-k=history]'); await page.waitForTimeout(500); await inspect(page, `${tag}-verlauf`); await page.click('#sheet [data-act=close]');
  // Fortschritt: eine Einheit mehr, damit es eine Linie gibt
  const mine3 = [...s.storage.map.values()].find(v => v?.id?.startsWith?.('fw-') && v.exercises), hv = mine3.exercises.find(e => e.sets.some(x => x.kg === 14)); await s.post('/v1/sessions', { sessions: [{ id: 'frueher', date: '2026-02-20', start: Date.parse('2026-02-20T17:00:00Z'), end: Date.parse('2026-02-20T18:00:00Z'), name: 'Früher', exercises: [{ id: hv.id, name: hv.name, muscles: hv.muscles, sets: [{ reps: 8, kg: 10 }] }, { id: 'fremd-1', name: 'Fremd <b>', muscles: hv.muscles, sets: [{ reps: 5, kg: 30 }] }] }] });
  await page.click(`[data-k=prog][data-id="${hv.id}"]`); await page.waitForSelector('#sheet [data-kchart]'); await page.waitForTimeout(300); await inspect(page, `${tag}-fortschritt`); await step(`${tag}: Fortschritt`, async () => { assert.match(await sheet(), /Bestwert\s+14 kg[^]*Seit dem ersten Mal\s+\+4 kg[^]*Alle Werte/); assert.equal(await page.locator('[data-k=progback]').count(), 0); });
  await page.locator('[data-kchart]').scrollIntoViewIfNeeded(); const kb = await page.locator('[data-kchart]').boundingBox(); await page.mouse.click(kb.x + kb.width * .15, kb.y + kb.height / 2); await step(`${tag}: Punkt angetippt`, async () => assert.match(await page.innerText('[data-kread]'), /20\. Feb\.? 2026: 10 kg/)); await shut();
  await page.click('[data-k=proglist]'); await page.waitForSelector('#sheet [data-k=prog]'); await page.waitForTimeout(300); await inspect(page, `${tag}-fortschritt-alle`); await page.click('#sheet [data-k=prog][data-id="fremd-1"]'); await page.waitForSelector('#sheet .exlist'); await step(`${tag}: fremde Übung`, async () => { assert.match(await sheet(), /Fremd <b>[^]*Ab dem zweiten Training/); assert.equal(await page.locator('#sheet [data-kchart]').count(), 0); }); await page.click('[data-k=progback]'); await page.waitForSelector('#sheet [data-k=prog]');
  page.net.down = true; await page.click(`#sheet [data-k=prog][data-id="${hv.id}"]`); await page.waitForSelector('#sheet [data-kchart]'); await step(`${tag}: Fortschritt ohne Netz`, async () => assert.match(await sheet(), /Ohne Verbindung/));  page.net.down = false; await shut();
  await s.post('/v1/sessions', { deleted: ['frueher'] });
  // Athletik-Tests: eintragen, falsche Eingaben, ohne Netz, wirkt wie eine Schwachstelle, löschen
  await page.click('[data-k=tests]'); await page.waitForTimeout(320); await inspect(page, `${tag}-tests-leer`); await page.click('[data-k=test][data-id=plank]'); await page.fill('#ktest [name=value]', 'abc'); await page.click('#ktest .btn.main'); await step(`${tag}: Test falsch`, async () => assert.match(await sheet(), /Zahl zwischen 0 und 3600/));
  await page.fill('#ktest [name=value]', '60'); await page.fill('#ktest [name=date]', addDays(T, 1)); await page.click('#ktest .btn.main'); await step(`${tag}: Test in der Zukunft`, async () => assert.match(await sheet(), /letzten 400 Tagen/));
  await page.fill('#ktest [name=date]', addDays(T, -50)); await page.click('#ktest .btn.main'); await page.waitForTimeout(400); await step(`${tag}: Test gespeichert`, async () => { assert.deepEqual(s.storage.map.get('kraft').tests, { [`plank:${addDays(T, -50)}`]: 60 }); assert.match(await sheet(), /Noch unter dem Richtwert[^]*Rumpf/); });
  page.net.down = true; await page.fill('#ktest [name=value]', '100'); await page.click('#ktest .btn.main'); await page.waitForTimeout(300); await inspect(page, `${tag}-test`); await step(`${tag}: Test ohne Netz`, async () => { assert.match(await sheet(), /Zuletzt\s+100 s[^]*Gestrichelt: Richtwert 120 s/); assert.equal(Object.keys(s.storage.map.get('kraft').tests).length, 1); });
  page.net.down = false; await page.fill('#ktest [name=value]', '110'); await page.click('#ktest .btn.main'); await page.waitForTimeout(400); await step(`${tag}: Test nachgesendet`, async () => assert.equal(s.storage.map.get('kraft').tests[`plank:${T}`], 110));
  await page.click('#sheet [data-k=tests]'); await page.waitForTimeout(320); await inspect(page, `${tag}-tests`); await step(`${tag}: Testliste`, async () => assert.match(await sheet(), /Unterarmstütz[^]*110 s[^]*darunter[^]*keine Norm/)); await shut(); await inspect(page, `${tag}-analyse-voll`); await more(page, 'strength'); await step(`${tag}: Tests unter Mehr`, async () => has(page, /Schwachstellen[^]*Rumpf[^]*Athletik-Tests[^]*1 von 7 gemacht, 1 unter dem Richtwert/)); await page.click('[data-k=weak]'); await page.waitForTimeout(320); await inspect(page, `${tag}-schwach-test`); await step(`${tag}: Schwachstelle aus Test`, async () => assert.match(await sheet(), /Aus deinen Athletik-Tests zählen außerdem: Rumpf/)); await shut();
  await page.click('[data-k=tests]'); await page.click('[data-k=test][data-id=plank]'); for (let i = 0; i < 2; i++) { await page.locator('[data-k=testdel]').first().click(); await page.locator('[data-k=testdel]').first().click(); await page.waitForTimeout(400); } await step(`${tag}: Tests gelöscht`, async () => assert.deepEqual(s.storage.map.get('kraft').tests, {})); await shut();
  await go(page, 'home'); await inspect(page, `${tag}-uebersicht`);
  // Übernahme aus der Athletik-App: zweimal dieselbe Datei gibt nichts doppelt
  const log = (id, date) => ({ id, date, sessionKey: 'A', phase: 'kraft', durationMin: 45, rpe: 6, items: [{ exId: 'goblet', sets: [{ reps: 8, weight: 16 }] }] }), file = { name: 'sicherung.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ athletes: [{ id: 'a', name: 'Person Eins', level: 3, equipment: ['band'], logs: [log('x1', '2026-03-02T17:00:00Z'), log('x2', '2026-03-04T17:00:00Z')] }, { id: 'b', name: 'Person Zwei', logs: [] }] })) };
  for (let i = 0; i < 2; i++) { await more(page, 'strength'); await page.click('[data-k=import]'); await page.waitForTimeout(320); await page.setInputFiles('[data-kfile]', file); await page.waitForSelector('[data-k=doimport]'); if (!i) await inspect(page, `${tag}-uebernahme`); await page.click('[data-k=doimport][data-i="0"]'); await page.waitForSelector('#sheet .btn.main[data-act=close]'); await step(`${tag}: übernommen`, async () => { assert.match(await sheet(), /2 Einheiten sind jetzt/); assert.equal([...s.storage.map.keys()].filter(k => k.startsWith('s:ath-')).length, 2); }); await page.click('#sheet .btn.main'); }
  await page.click('[data-k=import]'); await page.setInputFiles('[data-kfile]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nein') }); await step(`${tag}: falsche Datei`, async () => { await page.waitForTimeout(200); assert.match(await sheet(), /nicht lesbar/); }); await page.click('#sheet [data-act=close]');
  // Löschen und verwerfen
  await go(page, 'stats'); await page.click('[data-k=log]'); await page.waitForSelector('#sheet [data-k=logdel]'); await page.click('[data-k=logdel]'); await page.click('[data-k=logdel]'); await page.waitForTimeout(500); await step(`${tag}: gelöscht`, async () => assert.ok(![...s.storage.map.keys()].some(k => /^(s:|e:s)fw-/.test(k))));
  // Heute ist wieder offen: Spontan öffnet den Plan von heute. Ohne ihn fragt die App, ob die Einheit eine spätere ersetzt.
  await ses(); await step(`${tag}: heute zuerst`, async () => assert.match(await sheet(), /Kraft <i>[^]*Training starten/)); await shut(); for (const p of plans().filter(x => x.date === T || x.id === 'alt')) await s.post('/v1/plan', { delete: p.id });
  await page.reload(); await settle(page); await ses(); await inspect(page, `${tag}-ersetzen`); await step(`${tag}: ersetzen`, async () => assert.match(await sheet(), /Für Donnerstag ist schon Kraft geplant[^]*Ja, heute statt Donnerstag[^]*Nein, zusätzlich trainieren/)); await page.click('[data-k=start][data-replace]'); await page.click('[data-k=set], [data-k=byhand]'); await page.click('[data-k=quit]'); await page.click('#kfinish .btn.main'); await page.waitForTimeout(600); await step(`${tag}: ersetzt`, () => assert.equal(later2().date, T));
  await ses(); await page.click('[data-k=start]'); await page.click('[data-k=quit]'); await inspect(page, `${tag}-beenden`); await page.click('[data-k=discard]'); await step(`${tag}: verworfen`, async () => { assert.ok(await page.isHidden('#workout')); assert.equal(await page.evaluate(() => localStorage.getItem('formwerk_kraft_lauf')), null); });
  await page.context().close();
}
for (const [width, theme] of [[320, 'light'], [390, 'light'], [390, 'dark'], [1280, 'dark']]) if (mine()) { // Fortschritt
  const s = await normal(), page = await open(s, { width, theme }), tag = `fortschritt-${width}-${theme}`, sheet = () => page.innerText('#longterm'), at = async (l, v) => { await page.click(`#longterm [data-l=${l}][data-v="${v}"]`); await page.waitForSelector('#longterm:not([aria-busy])'); }, shut = async () => {}, show = async () => { await go(page, 'home'); await go(page, 'stats'); }; await page.goto(HOME); await settle(page);
  // Erfundene Daten seit dem 1. Januar des Vorjahres, jeden zweiten Tag eine Einheit
  const kinds = ['road_biking', 'running', 'lap_swimming', 'strength_training', 'hiking', 'running'];
  for (let d = '2025-01-01'; d < '2025-11-01'; d = addDays(d, 1)) s.storage.map.set('d:' + d, { date: d, hrv: 55 + (+d.slice(5, 7)), rhr: 54, sleep: { total: 26000 + 300 * +d.slice(5, 7) } });
  for (let d = '2025-01-01', i = 1000; d < T; d = addDays(d, 2), i++) if (!s.storage.map.has('a:' + d)) s.storage.map.set('a:' + d, [{ id: String(i), date: d, type: kinds[i % 6], dur: 2400 + 700 * (i % 5), dist: [32000, 8000, 2200, 0, 6000, 9000][i % 6], time: '07:00', name: i % 9 ? 'Runde' : 'Lange <b>Runde</b>', zones: [600, 900, 300, 0, 0] }]);
  await go(page, 'stats'); await inspect(page, `${tag}-karte`); await show(); await page.waitForSelector('[data-lchart=bars]'); await page.waitForTimeout(320); await inspect(page, tag);
  await step(`${tag}: drei Monate`, async () => { assert.match(await sheet(), /1\. Jan\. bis 10\. März 2026[^]*Training[^]*Zeit[^]*Einheiten[^]*Distanz[^]*Veränderung zu den drei Monaten davor, beide bis zum selben Tag[^]*Rad[^]*Laufen[^]*Schwimmen[^]*Kraft[^]*Erholung und Gewicht im Schnitt/); assert.doesNotMatch(await sheet(), /Letzte Woche|Noch geplant/); assert.equal(await page.innerText('[data-stats=week]'), 'Fortschritt'); assert.equal(await page.getAttribute('[data-l=range][data-v=q]', 'aria-pressed'), 'true'); assert.ok(await page.isDisabled('.larrow.fwd')); assert.ok(await page.locator('.mbar').count() > 15); assert.equal(await page.locator('#longterm b b').count(), 0); });
  const box = await page.locator('[data-lchart=bars]').boundingBox(); await page.mouse.click(box.x + box.width * .3, box.y + box.height / 2); await step(`${tag}: Balken angetippt`, async () => assert.match(await page.innerText('[data-lread]'), /bis[^]*: \d+:\d\d h/)); await inspect(page, `${tag}-balken`);
  for (const m of ['load', 'dist']) { await at('metric', m); await inspect(page, `${tag}-${m}`); } await step(`${tag}: Distanz`, async () => assert.match(await page.innerText('[data-lread]'), /km/)); await at('metric', 'dur');
  await at('go', '2025-12-31'); await step(`${tag}: zurück`, async () => { assert.match(await sheet(), /1\. Okt\. bis 31\. Dez\. 2025/); assert.ok(await page.isEnabled('.larrow.fwd')); }); await page.click('.larrow.fwd'); await page.waitForSelector('#longterm:not([aria-busy])'); await step(`${tag}: wieder vor`, async () => assert.match(await sheet(), /1\. Jan\. bis 10\. März 2026/));
  for (const r of ['w', 'm', 'y']) { await at('range', r); await inspect(page, `${tag}-${r}`); } await step(`${tag}: Jahr`, async () => { assert.equal(await page.locator('.mbar').count() > 8, true); assert.doesNotMatch(await sheet(), /zum Vorjahr/); }); // Summe mit Kraft lässt sich nicht vergleichen
  await at('sport', 'run'); await inspect(page, `${tag}-laufen`); await step(`${tag}: eine Sportart`, async () => { assert.match(await sheet(), /Alle Sportarten[^]*Laufen[^]*zum Vorjahr, beide bis zum selben Tag/); assert.equal(await page.locator('.mbar:not(.s-run)').count(), 0); }); await page.click('[data-l=all]'); await step(`${tag}: alle Einheiten`, async () => assert.ok(await page.locator('#longterm .exrow').count() > 10));
  await page.locator('#longterm [data-unit]').first().click(); await page.waitForTimeout(400); await step(`${tag}: Einheit öffnet sich`, async () => assert.ok(await page.isVisible('#sheet'))); await page.click('#sheet [data-act=close]'); await show(); await page.waitForSelector('[data-lchart=bars]');
  for (const v of ['hrv', 'rhr', 'sleep']) { await at('vital', v); await page.locator('[data-lchart=line]').scrollIntoViewIfNeeded(); await inspect(page, `${tag}-${v}`); }
  await page.click('#longterm summary:text-is("Werte als Tabelle")'); await inspect(page, `${tag}-tabelle`); await at('range', 'q'); await step(`${tag}: Tabelle bleibt offen`, async () => assert.ok(await page.locator('#longterm details[open] tr').count() > 8));
  await page.click('[data-l=custom]'); await page.fill('#lrange [name=from]', '2026-02-20'); await page.fill('#lrange [name=to]', '2026-02-01'); await page.click('#lrange .btn.main'); await step(`${tag}: falscher Zeitraum`, async () => assert.match(await sheet(), /den früheren zuerst/)); await inspect(page, `${tag}-eigen`);
  await page.fill('#lrange [name=from]', '2025-06-10'); await page.fill('#lrange [name=to]', '2026-02-20'); await page.click('#lrange .btn.main'); await page.waitForSelector('#lrange', { state: 'detached' }); await page.waitForSelector('#longterm:not([aria-busy])'); await step(`${tag}: eigener Zeitraum`, async () => assert.match(await sheet(), /10\. Juni 2025 bis 20\. Feb\. 2026/)); await inspect(page, `${tag}-eigen-lang`); await shut();
  await page.reload(); page.net.down = false; await settle(page); await page.route('**/v1/progress*', r => r.abort()); await show(); await page.waitForSelector('[data-l=again]'); await inspect(page, `${tag}-offline`); await page.unroute('**/v1/progress*'); await page.click('[data-l=again]'); await page.waitForSelector('[data-lchart]'); await shut();
  // Neu eingerichtet: kein Vergleich, Hinweis auf den ersten Tag. Ganz ohne Daten: nur ein Hinweis.
  for (const k of [...s.storage.map.keys()]) if (/^[da]:/.test(k) && k < k.slice(0, 2) + '2026-01-20') s.storage.map.delete(k);
  await page.reload(); await settle(page); await show(); await page.waitForSelector('[data-lchart]'); await page.waitForTimeout(320); await inspect(page, `${tag}-neu`); await step(`${tag}: neu`, async () => { assert.match(await sheet(), /erst ab 20\. Jan\. 2026/); assert.doesNotMatch(await sheet(), /Veränderung/); assert.equal(await page.locator('.larrow:disabled').count(), 2); });
  // Ältere Daten nachladen
  const box2 = page.locator('#lolder'), say = async (t, re) => step(`${tag}: ${t}`, async () => assert.match(await box2.innerText(), re)); await box2.scrollIntoViewIfNeeded(); await inspect(page, `${tag}-aelter`); await say('ältere Daten', /letzten 120 Tage[^]*2025[^]*2024[^]*2023[^]*Ab Januar 2025 laden/);
  await page.click('[data-l=year][data-v="2024-01-01"]'); await say('Jahr gewählt', /Ab Januar 2024 laden/); await page.click('[data-l=year][data-v="2025-01-01"]'); await page.click('[data-l=older]'); await page.waitForSelector('[data-l=older][data-v=stop]'); await say('lädt', /Geladen bis zurück zum 11\. Nov\. 2025[^]*App schließen/); await inspect(page, `${tag}-aelter-laedt`);
  await page.click('[data-l=older]'); await page.waitForSelector('[data-l=older][data-v=start]'); await say('angehalten', /Angehalten/); await inspect(page, `${tag}-aelter-halt`); await page.click('[data-l=older]'); await page.waitForSelector('[data-l=older][data-v=stop]');
  for (let i = 0; i < 40; i++) { s.later(1); await s.alarm(); } await page.waitForFunction(() => /Fertig\. Geladen bis zurück zum 1\. Jan\. 2025/.test(document.querySelector('#lolder')?.innerText), null, { timeout: 15000 }); await inspect(page, `${tag}-aelter-fertig`); await shut();
  for (const k of [...s.storage.map.keys()]) if (/^[das]:/.test(k)) s.storage.map.delete(k);
  await page.click('[data-l=range][data-v=w]'); await page.waitForFunction(() => /Noch keine Daten/.test(document.querySelector('#longterm').innerText)); await page.context().close();
}
// ---------- Übernahme aus TrainingPeaks (erfundene Dateien) ----------
for (const [width, theme] of [[320, 'dark'], [390, 'light'], [1280, 'dark']]) {
  if (!mine()) continue;
  const s = await normal(), page = await open(s, { width, theme }), tag = `tp-${width}-${theme}`; await page.goto(HOME); await settle(page);
  const file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) }), H = '"Title","WorkoutType","WorkoutDescription","WorkoutDay","DistanceInMeters","TimeTotalInHours","HeartRateAverage","AthleteComments"\n';
  const w = Array.from({ length: 60 }, (_, i) => `"Lauf <b>${i}</b>","Run","geheim, ""privat""\nzweite Zeile","${addDays('2024-01-01', i * 6)}","10000","0.9","140","Knie"`).join('\n');
  const m = Array.from({ length: 700 }, (_, i) => `"${addDays('2024-01-01', i)} 06:00:00","Pulse","${48 + i % 5}"\n"${addDays('2024-01-01', i)} 06:00:00","Weight Kilograms","${(75 + i % 4 / 2).toFixed(1)}"\n"${addDays('2024-01-01', i)} 06:00:00","Mood","3"`).join('\n');
  await go(page, 'more'); await inspect(page, `${tag}-mehr`); await page.click('[data-act=tpimport]'); await page.waitForTimeout(320); await inspect(page, `${tag}-start`);
  await page.setInputFiles('#tpimport input', file('falsch.csv', 'a,b\n1,2\n')); await step(`${tag}: falsche Datei`, () => page.waitForFunction(() => /falsch\.csv: Das ist kein Export/.test(document.querySelector('#tpimport .error')?.textContent)));
  await page.setInputFiles('#tpimport input', [file('workouts.csv', H + w + '\n"Plan","Bike","","2024-05-01","","","",""\n'), file('metrics.csv', 'Timestamp,Type,Value\n' + m)]); await page.waitForSelector('[data-tp=save]');
  await step(`${tag}: Vorschau`, async () => { const t = await page.innerText('#tpimport'); assert.match(t, /Laufen\s*60 Einheiten[^]*Ruhepuls\s*700 Tage[^]*Gewicht\s*700 Tage[^]*Lauf <b>59<\/b>[^]*1 nur geplante[^]*Mood/); }); await inspect(page, `${tag}-vorschau`);
  const sent = []; page.on('request', r => { if (/v1\/import/.test(r.url()) && r.method() === 'POST') sent.push(r.postData()); });
  await page.click('[data-tp=save]'); await page.waitForSelector('[data-tp=ask]'); await step(`${tag}: übernommen`, async () => { assert.match(await page.innerText('#tpimport'), /60 Einheiten und Körperwerte an 700 Tagen/); assert.equal(sent.length, 3); assert.doesNotMatch(sent.join(''), /geheim|privat|Knie|Mood/); }); await inspect(page, `${tag}-fertig`);
  await page.click('#sheet [data-act=close]'); await go(page, 'stats'); await page.waitForSelector('[data-lchart]'); await page.click('[data-l=range][data-v=y]'); await page.waitForSelector('#longterm:not([aria-busy])'); await page.click('.larrow:not(.fwd)'); await page.waitForSelector('#longterm:not([aria-busy])'); await page.click('[data-l=vital][data-v=kg]');
  await step(`${tag}: im Fortschritt`, async () => assert.match(await page.innerText('#longterm'), /2025[^]*Erholung und Gewicht im Schnitt[^]*76,0 kg/)); await inspect(page, `${tag}-jahr`);
  await go(page, 'more'); await page.click('[data-act=tpimport]'); await page.click('[data-tp=ask]'); await page.waitForTimeout(320); await inspect(page, `${tag}-loeschen`); await page.click('[data-tp=remove]'); await page.waitForSelector('#tpimport');
  await step(`${tag}: gelöscht`, async () => { await page.waitForTimeout(200); assert.equal(await page.locator('[data-tp=ask]').count(), 0); assert.ok(![...s.storage.map.keys()].some(k => /^[mn]:/.test(k))); });
  assert.deepEqual(page.errors, []); await page.context().close();
}
if (mine()) for (const width of [320, 390, 1440]) { // Endloskalender: vor, zurück, „Heute“, Stelle halten, Fehler beim Nachladen
  const s = await normal(), page = await open(s, { width, theme: width === 390 ? 'dark' : 'light' }), tag = `${width}-endlos`, old = addDays(T, -200);
  await s.storage.put('a:' + old, [{ id: '777', date: old, time: '07:00', type: 'running', name: 'Uralter Lauf', dur: 2400, dist: 8000, avgHr: 130, zones: [0, 2400, 0, 0, 0] }]);
  await page.goto(HOME); await settle(page); await go(page, 'cal'); await page.waitForTimeout(200);
  const top = q => page.evaluate(q => Math.round(document.querySelector(q).getBoundingClientRect().top), q), seen = async q => { const y = await top(q); return y > 0 && y < 800; }, wheel = async (dy, n) => { for (let i = 0; i < n; i++) { await page.mouse.wheel(0, dy); await page.waitForTimeout(60); } };
  await step(`${tag}: beginnt bei heute`, async () => { assert.ok(await seen('.day.today')); assert.equal(await page.isVisible('#caltoday'), false); }); await page.mouse.move(width / 2 + 50, 450);
  await wheel(3000, 25); await step(`${tag}: ein Jahr voraus`, async () => { const l = await page.evaluate(() => [...document.querySelectorAll('.wk')].at(-1).dataset.w); assert.equal(l, addDays('2026-03-09', 364)); assert.equal(await page.isVisible('#caltoday'), true); }); 
  await step(`${tag}: KI-Coach für die gezeigte Woche`, async () => assert.ok(await page.getAttribute('#calai', 'data-ai') > T));
  const w = await page.evaluate(() => [...document.querySelectorAll('.wk')].find(e => e.getBoundingClientRect().top > 150).dataset.w), y0 = await top(`[data-w="${w}"]`); await page.evaluate(() => render()); await step(`${tag}: Stelle bleibt beim Neuzeichnen`, async () => assert.ok(Math.abs(await top(`[data-w="${w}"]`) - y0) < 2));
  await page.click('#caltoday'); await step(`${tag}: Heute`, async () => assert.ok(await seen('.day.today')));
  // Datum auswählen: voraus, zurück zu noch nicht geladenen Wochen, vor dem ersten Training, Fehler
  const jump = async d => { await page.click('#calpick'); await page.waitForSelector('.datepick'); while (+(await page.innerText('.datepick h3')) !== +d.slice(0, 4)) await page.click(`.datepick .larrow${+(await page.innerText('.datepick h3')) < +d.slice(0, 4) ? '.fwd' : ':not(.fwd)'}`); await page.click(`.pmonths [data-pickmonth="${d.slice(0, 7)}"]`); await page.click(`.pdays [data-goday="${d}"]`); };
  await page.click('#calpick'); await page.waitForTimeout(320); await inspect(page, `${tag}-datum`); await page.click('#sheet [data-act=close]');
  const soon = addDays(T, 250); await jump(soon); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: Datum voraus`, async () => assert.ok(await seen(`[data-date="${soon}"]`))); await jump(T); await step(`${tag}: Datum heute`, async () => assert.ok(await seen('.day.today')));
  page.net.fail = 'GET'; await jump(old); await page.waitForFunction(() => document.querySelector('.datepick .error')?.textContent); await step(`${tag}: Datum ohne Verbindung`, async () => assert.ok(await page.isVisible('.datepick'))); page.net.fail = null; await page.click('#sheet [data-act=close]');
  await jump(old); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(400); await step(`${tag}: Datum zurück`, async () => { assert.ok(await seen(`[data-date="${old}"]`)); assert.match(await page.innerText(`[data-date="${old}"]`), /Uralter Lauf/); const l = await page.evaluate(() => [...document.querySelectorAll('.day')].map(e => e.dataset.date)); l.forEach((d, i) => { if (i) assert.equal(d, addDays(l[i - 1], 1)); }); }); await inspect(page, `${tag}-datum-alt`);
  await page.reload(); await settle(page); await go(page, 'cal'); await jump('2024-02-10'); await page.waitForSelector('#sheet', { state: 'hidden' }); await step(`${tag}: Datum vor dem ersten Training`, async () => assert.match(await page.innerText('#toast'), /Davor sind keine/));
  await page.reload(); await settle(page); await go(page, 'cal'); await page.waitForTimeout(200); await page.mouse.move(width / 2 + 50, 450);
  page.net.fail = 'GET'; await wheel(-3000, 14); await page.waitForSelector('#older [data-act=older]'); page.net.fail = null; const count = await page.locator('.wk').count(); await page.click('#older [data-act=older]');
  await page.waitForFunction(n => document.querySelectorAll('.wk').length > n, count); await step(`${tag}: Stelle bleibt beim Nachladen`, async () => assert.ok(await page.evaluate(() => scrollY) > 1000));
  for (let i = 0; i < 12 && !/keine Trainings/.test(await page.innerText('#older')); i++) { await wheel(-3000, 8); await page.waitForTimeout(250); }
  await step(`${tag}: Anfang`, async () => assert.match(await page.innerText('#older'), /Davor sind keine Trainings/)); await page.locator(`[data-date="${old}"] .unit`).click(); await page.waitForTimeout(320);
  await step(`${tag}: ältere Einheit nur ansehen`, async () => { assert.match(await page.innerText('#sheet'), /Uralter Lauf/); assert.equal(await page.locator('#rating').count(), 0); }); await page.click('#sheet [data-act=close]'); await step(`${tag}: Stelle nach dem Fenster`, async () => assert.ok(await seen(`[data-date="${old}"]`)));
  if (OUT) await page.screenshot({ path: join(OUT, `${tag}.png`) }); await step(`${tag}: nichts ragt heraus`, async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
  await page.click('#main [data-cal=season]'); await has(page, /Saison/); await page.click('#main [data-cal=week]'); await step(`${tag}: wieder heute`, async () => assert.ok(await seen('.day.today')));
  page.errors.splice(0).filter(e => !/500|Failed to load/.test(e)).forEach(e => bad(tag, e)); await page.context().close();
}
if (mine()) for (const width of [375, 1000, 1440]) { // Leiste und Wochenkarten am PC, am Handy unverändert
  const s = await normal(), page = await open(s, { width, theme: width === 1440 ? 'light' : 'dark' }), tag = `${width}-pc`, step1 = (part, repeat, seconds, zone, rest = 0) => ({ part, sport: 'run', repeat, seconds, meters: 0, zone, rest, text: '' });
  await s.post('/v1/plan', { build: true, date: T, sport: 'run', name: 'Tempolauf', steps: [step1('warmup', 1, 900, 1), step1('main', 3, 480, 4, 120)] }); await page.goto(HOME); await settle(page); await go(page, 'cal'); await inspect(page, `${tag}-kalender`);
  await step(`${tag}: nur am PC`, async () => { const n = async q => page.locator(q + ':visible').count(); assert.deepEqual([await n('#tabs button'), await n('.sum .sbadge') > 0, await n('.weekmix') > 0, await n('.flowbars'), await n('.utop') > 0], width < 900 ? [4, false, false, 0, false] : [8, true, true, width < 1180 ? 0 : 1, width >= 1180]); });
  await step(`${tag}: Ablauf`, async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.flowbars rect')].map(r => r.getAttribute('class'))), ['z1', 'z4', 'z0', 'z4', 'z0', 'z4', 'z0']));
  if (width > 900) {
    await page.click('#tabs [data-side=find]'); await step(`${tag}: Suche`, async () => assert.equal(await page.evaluate(() => document.activeElement.id), 'find'));
    await page.click('#tabs [data-side=ai]'); await page.waitForTimeout(320); await step(`${tag}: KI-Coach`, async () => assert.match(await page.innerText('#sheet h2'), /KI/)); await page.click('#sheet [data-act=close]');
    await page.click('#tabs [data-side=quick]'); await page.waitForTimeout(500); await step(`${tag}: Quick Session`, async () => assert.ok(await page.locator('#sheet:not([hidden]), #workout:not([hidden])').count())); await inspect(page, `${tag}-quick`);
  }
  assert.deepEqual(page.errors, []); await page.context().close();
}
if (mine()) for (const [width, theme] of [[375, 'dark'], [320, 'light'], [1280, 'light']]) { // Mitteilungen: Browserteil nachgebaut, Server echt
  const s = await normal(), phone = await fakePhone(s), page = await open(s, { width, theme }), tag = `${width}-mitteilungen`;
  await page.addInitScript(({ endpoint, keys }) => {
    const w = window; w.fake = { permission: 'default', answer: 'granted', sub: null, asked: 0 };
    const sub = { endpoint, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => { w.fake.sub = null; return true; } };
    const pushManager = { getSubscription: async () => w.fake.sub, subscribe: async o => { w.fake.opt = [o.userVisibleOnly, o.applicationServerKey.length]; return (w.fake.sub = sub); } }, reg = { pushManager };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(reg), getRegistration: async () => reg, register: async () => reg, addEventListener() {} } });
    w.PushManager = function PushManager() {}; w.Notification = { get permission() { return w.fake.permission; }, requestPermission: async () => { w.fake.asked++; return (w.fake.permission = w.fake.answer); } };
  }, { endpoint: phone.endpoint, keys: phone.keys });
  await page.goto(HOME); await settle(page); await go(page, 'more'); await step(`${tag}: Zeile`, () => has(page, /Mitteilungen\s*Aus/)); await page.click('#main [data-more=push]'); await page.waitForSelector('#push');
  await step(`${tag}: aus`, async () => { await has(page, /ausgeschaltet/); assert.equal(await page.evaluate(() => window.fake.asked), 0); assert.equal(await page.locator('[data-push]').count(), 0); }); await inspect(page, `${tag}-aus`);
  await step(`${tag}: nichts vorausgewählt`, async () => assert.equal(await page.locator('#push input:checked').count(), 0)); await page.click('#push .btn.main'); await step(`${tag}: nichts gewählt`, async () => assert.match(await page.innerText('#push .error'), /mindestens eine/));
  await page.check('#push [name=t_today]'); await page.fill('#push [name=at_today]', '06:30'); await step(`${tag}: Uhrzeit nur bei Auswahl`, async () => assert.equal(await page.locator('#push [name=at_check]:visible').count(), 0));
  await page.click('#push .btn.main'); await page.waitForSelector('[data-push=test]'); await step(`${tag}: an`, async () => { await has(page, /eingeschaltet/); assert.deepEqual(await page.evaluate(() => window.fake.opt), [true, 65]); const [d] = [...s.storage.map].filter(([k]) => k.startsWith('q:')).map(([, v]) => v); assert.deepEqual([d.topics, d.times.today], [{ today: true, coach: false, check: false }, '06:30']); });
  await page.click('[data-push=test]'); await step(`${tag}: Probe`, async () => { await page.waitForFunction(() => /Probe gesendet/.test(document.querySelector('#toast').textContent)); assert.equal(phone.got[0].title, 'Es klappt'); }); await inspect(page, `${tag}-an`);
  await page.click('#main .head button'); await step(`${tag}: Zeile an`, () => has(page, /Mitteilungen\s*1 Gerät/)); await page.click('#main [data-more=push]'); await page.waitForSelector('[data-push=off]'); assert.equal(await page.isChecked('#push [name=t_coach]'), false);
  await page.click('[data-push=off]'); await page.waitForSelector('[data-push=off]', { state: 'detached' }); await step(`${tag}: wieder aus`, async () => { assert.equal([...s.storage.map.keys()].some(k => k.startsWith('q:')), false); assert.equal(await page.evaluate(() => window.fake.sub), null); });
  await page.evaluate(() => { window.fake.answer = 'denied'; }); await page.check('#push [name=t_coach]'); await page.click('#push .btn.main'); await step(`${tag}: gesperrt`, async () => { await page.waitForSelector('#push', { state: 'detached' }); await has(page, /gesperrt/); }); await inspect(page, `${tag}-gesperrt`);
  assert.deepEqual(page.errors, []); await page.context().close();
}
if (mine()) { // Mitteilung kommt im echten Service Worker an, ein Tipp öffnet die passende Ansicht. Der einfache Testbrowser verbietet Mitteilungen, deshalb der vollständige.
  const full = await chromium.launch({ channel: 'chromium' }), page = await open(await normal(), { serviceWorkers: 'allow', from: full }); await page.context().grantPermissions(['notifications'], { origin: new URL(HOME).origin }); await page.goto(HOME); await settle(page);
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await settle(page);
  const cdp = await page.context().newCDPSession(page); let id = null; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { id ??= e.registrations.find(r => r.scopeURL === HOME)?.registrationId; }); await cdp.send('ServiceWorker.enable'); for (let i = 0; i < 40 && !id; i++) await page.waitForTimeout(50);
  await step('Mitteilung kommt an', async () => {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(HOME).origin, registrationId: id, data: JSON.stringify({ title: 'Dein Training heute', body: 'Dauerlauf', tag: 'today', go: 'cal' }) });
    let l = []; for (let i = 0; i < 40 && !l.length; i++) { await page.waitForTimeout(50); l = await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => [n.title, n.body, n.data.go])); }
    assert.deepEqual(l, [['Dein Training heute', 'Dauerlauf', 'cal']]);
  });
  await step('Tipp öffnet den Kalender', async () => {
    const sw = page.context().serviceWorkers()[0]; await sw.evaluate(async () => { const [n] = await self.registration.getNotifications(); const e = new NotificationEvent('notificationclick', { notification: n }); self.dispatchEvent(e); });
    await page.waitForFunction(() => document.querySelector('#tabs [data-tab=cal]')?.getAttribute('aria-current') === 'page');
  });
  await page.goto(HOME + '?go=cal'); await settle(page); await step('Start über eine Mitteilung', async () => { assert.equal(await page.locator('#tabs [data-tab=cal][aria-current=page]').count(), 1); assert.equal(page.url(), HOME); assert.deepEqual(page.errors, []); });
  await full.close();
}
if (mine()) { // Service Worker: App startet ohne Netz, Server-Antworten liegen nie im Cache
  const page = await open(await normal(), { serviceWorkers: 'allow' }); await page.goto(HOME); await settle(page);
  await page.evaluate(async () => { await caches.open('andere-app'); await navigator.serviceWorker.ready; }); await page.reload(); await settle(page);
  await step('Offline-Start', async () => {
    const keys = await page.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) o.push(r.url); return o; });
    assert.equal(keys.length, 110); assert.ok(keys.every(k => k.startsWith(HOME))); assert.ok((await page.evaluate(() => caches.keys())).includes('andere-app'));
    await page.context().setOffline(true); page.net.down = true; await page.reload(); await settle(page); await has(page, /Erholung/);
    await page.click('[data-kraft=session]'); await page.waitForSelector('[data-k=start]'); await page.click('#sheet .exrow'); await page.waitForTimeout(400); assert.ok(await page.evaluate(() => { const i = document.querySelector('#sheet .ex-photo'); return !i || i.naturalWidth > 0 || !!document.querySelector('#sheet svg'); })); assert.deepEqual(page.errors, []);
  });
  await page.context().close();
}
if (mine()) { // Eigene Adresse: App und Schnittstelle vom selben Server, Anmeldung mit Cookie
  const s = await normal(), rules = Object.fromEntries(readFileSync(join(APP, '_headers'), 'utf8').split('\n').slice(1).filter(Boolean).map(l => [l.split(':')[0].trim(), l.slice(l.indexOf(':') + 1).trim()]));
  let down = false;
  const own = createServer(async (q, r) => {
    if (down) return q.destroy();
    if (q.url.startsWith('/v1/')) {
      const parts = []; for await (const c of q) parts.push(c);
      const res = await s.send(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: Object.fromEntries(['cookie', 'origin', 'authorization', 'content-type'].filter(k => q.headers[k]).map(k => [k, q.headers[k]])), body: parts.length ? Buffer.concat(parts) : undefined }));
      r.writeHead(res.status, Object.fromEntries(res.headers)); return r.end(await res.text());
    }
    if (q.url === '/index.html') { r.writeHead(307, { Location: '/' }); return r.end(); } // wie bei Cloudflare
    const p = q.url.split('?')[0].replace(/\/$/, '/index.html');
    try { const f = readFileSync(join(APP, p)); r.writeHead(200, { ...rules, 'Content-Type': MIME[extname(p)] || 'text/plain' }); r.end(f); } catch { r.writeHead(404); r.end(); }
  });
  await new Promise(r => own.listen(0, '127.0.0.1', r));
  const home = `http://localhost:${own.address().port}/`, login = async (page, p = PASSWORD) => { await page.fill('[name=pass]', p); await page.click('#connect .btn'); };
  const page = await open(s, { home, connected: false, width: 375, serviceWorkers: 'allow' }); await page.goto(home); await page.waitForSelector('#connect'); await page.waitForTimeout(300); await inspect(page, 'eigene-anmeldung');
  await step('Eigene Adresse: falsches Passwort', async () => { assert.equal(await page.locator('[name=url]').count(), 0); await login(page, 'falsch'); await page.waitForFunction(() => document.querySelector('#connect .error').textContent); await has(page, /Passwort stimmt nicht/); });
  await login(page); await page.waitForSelector('#tabs:not([hidden])'); await settle(page);
  await step('Eigene Adresse: Passwort und Schlüssel sind nicht lesbar', async () => {
    const seen = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie])); assert.ok(!seen.includes(PASSWORD)); assert.ok(!seen.includes('__Host'));
    const c = (await page.context().cookies()).find(x => x.name === '__Host-formwerk'); assert.ok(c.httpOnly && c.secure && c.sameSite === 'Strict'); assert.ok(!seen.includes(c.value));
  });
  await page.reload(); await settle(page); await step('Eigene Adresse: bleibt angemeldet', () => has(page, /Erholung/)); await inspect(page, 'eigene-uebersicht');
  await page.click('#main [data-act=check]'); await answer(page); await page.click('#check .btn.main'); await step('Eigene Adresse: Speichern geht', async () => { await page.waitForFunction(() => /Gespeichert/.test(document.querySelector('#toast').textContent)); assert.equal((await s.get('/v1/checkin')).data.checkin.feel, 2); });
  await more(page, 'server'); await step('Eigene Adresse: Verbindung', async () => { await has(page, /Angemeldete Geräte: 1/); assert.ok(!/neue Adresse/.test(await page.innerText('#main'))); }); await inspect(page, 'eigene-mehr');
  await go(page, 'more'); await page.click('[data-act=privacy]'); await page.waitForTimeout(320); await inspect(page, 'eigene-datenschutz'); await page.click('#sheet [data-act=close]');
  await step('Eigene Adresse: keine Server-Antwort im Cache, Start ohne Netz', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await settle(page); await page.evaluate(() => fetch('/v1/ping')); await page.evaluate(() => fetch('/test').catch(() => 0));
    const keys = await page.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) o.push(new URL(r.url).pathname); return o; });
    assert.equal(keys.length, 110); assert.ok(!keys.some(k => /v1|test/.test(k)));
    down = true; await page.goto(home + 'index.html'); await settle(page); await has(page, /Offline/); await has(page, /Erholung/); down = false;
  });
  await page.goto(home); await settle(page); await page.click('#tabs [data-tab=more]');
  await page.click('[data-act=disconnect]'); await page.waitForTimeout(320); await inspect(page, 'eigene-abmelden');
  down = true; await page.click('[data-act=logout]'); await step('Abmelden ohne Netz: Fehler sichtbar', () => page.waitForFunction(() => /Verbindung/.test(document.querySelector('#sheet .error')?.textContent))); down = false;
  await page.click('[data-act=logout]'); await page.waitForSelector('#connect');
  await step('Abgemeldet', async () => { assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ['fremd']); assert.equal((await page.context().cookies()).length, 0); });
  await login(page); await page.waitForSelector('#tabs:not([hidden])'); await settle(page);
  // Von einem anderen Gerät abgemeldet: Hier verschwinden auch die gespeicherten Werte
  await more(page, 'theme'); await page.click('[data-theme-set=light]'); await s.post('/v1/logout-all', {}); await page.reload(); await page.waitForSelector('#connect'); await page.waitForTimeout(1000);
  await step('Fremd abgemeldet', async () => { await has(page, /Du bist abgemeldet/); assert.deepEqual((await page.evaluate(() => Object.keys(localStorage))).sort(), ['formwerk_device', 'formwerk_theme', 'fremd']); assert.equal(await page.locator('.busy').count(), 0); }); await inspect(page, 'eigene-abgemeldet');
  // Anmeldung läuft mitten im Krafttraining ab: Der Stand bleibt auf dem Gerät, nach dem Anmelden geht es weiter.
  await login(page); await page.waitForSelector('#tabs:not([hidden])'); await settle(page); await page.click('[data-kraft=session]'); await page.click('[data-k=start]'); await page.click('[data-k=set], [data-k=byhand]');
  await s.post('/v1/logout-all', {}); await page.evaluate(() => dispatchEvent(new Event('online'))); await page.waitForSelector('#connect'); await page.waitForTimeout(500);
  await step('Abgemeldet beim Training', async () => { assert.ok(await page.isHidden('#workout')); assert.deepEqual((await page.evaluate(() => [...Object.keys(localStorage), document.querySelector('#root').inert])).map(String).sort(), ['false', 'formwerk_device', 'formwerk_kraft_lauf', 'formwerk_theme', 'fremd']); assert.deepEqual(page.errors, []); });
  await login(page); await page.waitForSelector('#tabs:not([hidden])'); await settle(page); await go(page, 'home'); await page.click('[data-k=resume]'); await step('Training geht weiter', async () => assert.match(await page.innerText('#workout'), /Übung 2 von/)); await page.click('[data-k=quit]'); await page.click('[data-k=discard]'); await page.click('[data-k=discard]');
  await more(page, 'bikefit'); await page.waitForSelector('.bf [data-file]', { state: 'attached' });
  await step('BikeFit Lab: echte Gelenkerkennung lädt mit den Sicherheitsregeln und bleibt auf dem Gerät', async () => {
    const r = await page.evaluate(async () => { const m = await import('/bikefit/pose.js'), c = document.createElement('canvas'); c.width = c.height = 256; c.getContext('2d').fillRect(0, 0, 256, 256); await m.load(); const found = m.find(c); m.close(); await m.loadShape(); m.shape(c, []); m.closeShape(); return { none: found === undefined, kept: (await (await caches.open('formwerk-ki-1')).keys()).map(k => new URL(k.url).pathname).sort() }; });
    assert.ok(r.none); assert.deepEqual(r.kept, ['pose_full.task', 'vision.js', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm'].map(n => '/bikefit/vendor/' + n));
    page.errors = page.errors.filter(e => !/^(INFO|W\d{4}|I\d{4})|XNNPACK|gl_context/.test(e)); // Meldungen der Bibliothek, keine Fehler
  });
  await more(page, 'server');
  await page.click('[data-act=logoutall]'); await page.waitForTimeout(320); await inspect(page, 'eigene-alle-abmelden'); await page.click('[data-act=logoutall2]'); await page.waitForSelector('#connect');
  await step('Alle abgemeldet', async () => assert.equal([...s.storage.map.keys()].filter(k => k.startsWith('l:')).length, 0));
  assert.deepEqual(page.errors, []); await page.context().close(); own.closeAllConnections(); own.close();
}
// BikeFit Lab: Ablauf mit nachgebauter Erkennung (ein gerechnetes Bein auf der Kurbel) und einem im Browser erzeugten leeren Video.
const RIDER = `export const load = async f => { f?.(1); }; export const close = () => {}; export const closeShape = () => {}; export const loadShape = async () => { if (window.keinUmriss) throw new Error('Auf diesem Gerät nicht.'); };
export const shape = (c, pts, paint) => { paint?.(new Float32Array(400).fill(1), 20, 20); return { share: window.flaeche || 0.2, inside: pts.length }; };
// Von vorn: linke Körperseite rechts im Bild, linkes Knie weiter außen als das rechte.
function vorn(t) {
  const m = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.1, visibility: 0.95 })), put = (n, x, y) => Object.assign(m[n], { x: x / 640, y: y / 480 });
  for (const [s, k, out] of [[0, 1, 30], [1, -1, 0]]) { const a = (t * 450 + s * 180) * Math.PI / 180, y = 400 - 45 * Math.cos(a), hip = 180, knee = (hip + y) / 2 - 10 + 10 * Math.cos(a); put(11 + s, 320 + k * 50, 70); put(13 + s, 320 + k * 60, 120); put(15 + s, 320 + k * 55, 150); put(23 + s, 320 + k * 25, hip); put(25 + s, 320 + k * (30 + out), knee); put(27 + s, 320 + k * 35, y); }
  return m;
}
export function find(c) {
  if (window.niemand) return undefined; if (window.vorn) return vorn(document.querySelector('.bf video')?.currentTime ?? 0);
  const t = document.querySelector('.bf video')?.currentTime ?? 0, m = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.95 }));
  [0, 1].forEach(s => {
    const a = (t * 450 + s * 180) * Math.PI / 180, hip = [470, 390], toe = [600 + 60 * Math.sin(a), 900 - 60 * Math.cos(a)], ankle = [toe[0] - 72, toe[1] - 50], dx = ankle[0] - hip[0], dy = ankle[1] - hip[1], d = Math.hypot(dx, dy), q = (285 ** 2 - 275 ** 2 + d * d) / (2 * d), h = Math.sqrt(285 ** 2 - q * q), knee = [hip[0] + dx / d * q + dy / d * h, hip[1] + dy / d * q - dx / d * h];
    Object.entries({ 11: [800, 160], 13: [850, 330], 15: [980, 420], 23: hip, 25: knee, 27: ankle, 29: [ankle[0] - 28, ankle[1] + 26], 31: toe }).forEach(([n, [x, y]]) => { Object.assign(m[+n + 1 - s], { x: (x - 200) * 0.45 / 640, y: y * 0.45 / 480 }); });
  });
  if (window.andersrum) { m.forEach(q => { q.x = 1 - q.x; }); for (let i = 11; i < 33; i += 2) [m[i], m[i + 1]] = [m[i + 1], m[i]]; } // dasselbe Bein von der anderen Seite
  return m;
}`;
let clip = null;
for (const [width, theme] of [[320, 'dark'], [390, 'light'], [820, 'dark'], [1440, 'light']]) if (mine()) {
  const s = await normal(); await s.call('POST', '/v1/bikes', { name: 'Zeitfahrrad', kinds: [] }); const page = await open(s, { width, theme }), tag = `bikefit-${width}-${theme}`, bf = () => page.innerText('.bf');
  await page.route('**/bikefit/pose.js', r => r.fulfill({ contentType: 'text/javascript', body: RIDER })); await page.goto(HOME); await settle(page); await more(page, 'bikefit'); await page.waitForSelector('.bf [data-file]', { state: 'attached' }); await inspect(page, `${tag}-start`);
  clip ??= Buffer.from(await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }), g = c.getContext('2d'), parts = [], rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' }); let n = 0;
    const draw = setInterval(() => { g.fillStyle = `hsl(${n++ * 7 % 360} 40% 60%)`; g.fillRect(0, 0, 640, 480); }, 33); rec.ondataavailable = e => parts.push(e.data); rec.start(); await new Promise(r => setTimeout(r, 7000)); const end = new Promise(r => { rec.onstop = r; }); rec.stop(); clearInterval(draw); await end;
    return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
  }));
  const file = { name: 'test.webm', mimeType: 'video/webm', buffer: clip }, pick = () => page.locator('.bf input[data-file=video]').nth(1).setInputFiles(file);
  await step(`${tag}: Rad wählt den Typ`, async () => { await page.click('.bf .chip:has-text("Zeitfahrrad")'); assert.ok(await page.isChecked('[name=bf_type][value=tri]')); assert.ok(await page.isChecked('[name=bf_grip][value=aero]')); });
  await step(`${tag}: kaputte Datei`, async () => { await page.locator('.bf input[data-file=video]').nth(1).setInputFiles({ name: 'x.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') }); await page.waitForFunction(() => /nicht öffnen/.test(document.querySelector('.bf .error')?.textContent)); });
  await step(`${tag}: Messung`, async () => {
    await pick(); await page.waitForSelector('[data-bf=analyse]'); await inspect(page, `${tag}-abschnitt`); await page.evaluate(() => { window.niemand = true; }); await page.click('[data-bf=analyse]'); await page.waitForFunction(() => /kaum ein Mensch/.test(document.querySelector('.bf .error')?.textContent), null, { timeout: 40000 });
    await page.evaluate(() => { window.niemand = false; }); await page.click('[data-bf=analyse]'); await page.waitForSelector('[data-bf=checked]', { timeout: 40000 }); await page.waitForTimeout(300); await inspect(page, `${tag}-punkte`);
  });
  await step(`${tag}: ohne Prüfung keine Farbe`, async () => { await page.click('[data-bf=later]'); assert.match(await bf(), /Noch nicht bewertet/); assert.equal(await page.locator('.bf .stack .bf-dot.gray').count(), 1); assert.match(await bf(), /Trittfrequenz etwa 7[3-7]/); });
  await step(`${tag}: Punkt verschieben ändert die Messung, zurücksetzen auch`, async () => {
    const bend = async () => parseInt(await page.textContent('.bf .big'), 10), before = await bend(); await page.click('.bf .stack > [data-bf=edit]:not(.main)'); await page.waitForSelector('[data-bf=checked]'); for (let i = 0; i < 6; i++) await page.click('[data-bf=nudge][data-d="1,0"]'); await page.click('[data-bf=checked]');
    const after = await bend(); assert.ok(after > before, `${before} → ${after}`); assert.ok(!/Noch nicht bewertet/.test(await bf())); await inspect(page, `${tag}-ergebnis`);
    await page.click('.bf .stack > [data-bf=edit]'); await page.click('[data-bf=undo]'); await page.click('[data-bf=checked]'); assert.equal(await bend(), before);
  });
  await step(`${tag}: Speichern erst nach Zustimmung, dann Vergleich`, async () => {
    const kept = () => [...s.storage.map.keys()].filter(k => /^f:|^bikefit$/.test(k)); assert.match(await bf(), /Vorschläge/); assert.equal(kept().length, 0); await page.click('[data-bf=savefit]'); assert.match(await page.innerText('#bf_extra .error'), /Häkchen/); assert.equal(kept().length, 0);
    await page.fill('#bf_note', '<b>vorher</b>'); await page.check('#bf_yes'); await page.click('[data-bf=savefit]'); await page.waitForFunction(() => /Gespeichert\./.test(document.querySelector('#bf_extra').innerText)); assert.equal(kept().length, 2); assert.ok(![...s.storage.map.values()].some(v => /"points"|"video"/.test(JSON.stringify(v))));
    await page.click('.bf .chip:has([name=bf_goal][value=race])'); assert.match(await page.innerText('#bf_tips'), /Aeroposition testen/);
  });
  await step(`${tag}: Radmaße aus dem Bild`, async () => {
    await page.click('#bf_extra [data-bf=sizes]'); await inspect(page, `${tag}-masse`); await page.click('[data-bf=marks]'); await page.waitForSelector('[data-bf=calc]'); await page.click('[data-bf=calc]'); assert.match(await page.innerText('.bf .error'), /Noch zu setzen/);
    for (const k of ['rear', 'front', 'bb', 'saddle', 'nose', 'bar']) { await page.click(`.bf .chip:has([value=${k}])`); await page.click('[data-bf=nudge][data-d="0,1"]'); } assert.match(await page.innerText('#bf_left'), /Alle Punkte/); await page.fill('#bf_base', '1000'); await page.waitForTimeout(200); await inspect(page, `${tag}-radpunkte`); await page.click('[data-bf=calc]');
    await page.waitForSelector('#bf_s_saddle'); assert.ok(+await page.inputValue('#bf_s_saddle') > 300); await page.fill('#bf_s_saddle', '705'); await page.fill('#bf_s_setback', '20'); await page.selectOption('#bf_d_setback', '1'); await page.fill('#bf_s_reach', '500'); await page.fill('#bf_s_drop', '60'); await page.selectOption('#bf_d_drop', '0'); await page.fill('#bf_s_crank', '170'); await page.click('[data-bf=savesizes]'); await page.waitForSelector('#bf_extra');
    assert.deepEqual(Object.values(s.storage.map.get('bikefit').bikes)[0], { saddle: 705, setback: -20, drop: 60, reach: 500, crank: 170, base: 1000 }); assert.match(await page.innerText('#bf_extra'), /705 mm/); await page.click('[data-bf=savefit]'); await page.waitForFunction(() => /Gespeichert\./.test(document.querySelector('#bf_extra').innerText)); assert.equal([...s.storage.map.keys()].filter(k => k.startsWith('f:')).length, 1); // dieselbe Messung, nicht doppelt
  });
  await step(`${tag}: Verlauf mit Vorher und Nachher`, async () => {
    const [k, v] = [...s.storage.map.entries()].find(([k]) => k.startsWith('f:')); s.storage.map.set('f:alt', { ...structuredClone(v), id: 'alt', at: v.at - 864e5 * 9, date: '2026-01-05', sizes: { ...v.sizes, saddle: 695 }, stats: { ...v.stats, knee: { ...v.stats.knee, bottom: v.stats.knee.bottom - 9 } } });
    await page.evaluate(async () => { const m = await import('./bikefit/log.js'); await m.load(); }); await page.click('#bf_extra [data-bf=log]'); assert.match(await bf(), /<b>vorher<\/b>/); assert.match(await bf(), /−9°/); assert.match(await bf(), /\+10 mm/); await inspect(page, `${tag}-verlauf`); assert.ok(k);
    await page.click('[data-bf=delfit][data-id=alt]'); assert.ok(s.storage.map.has('f:alt')); await page.click('[data-bf=delfit][data-id=alt]'); await page.waitForFunction(() => document.querySelectorAll('.bf-log li').length === 1); assert.ok(!s.storage.map.has('f:alt')); await page.click('[data-bf=back]'); await page.waitForSelector('#bf_angle');
  });
  await step(`${tag}: Winkel wählen, Bild vor, bleibt beim Neuzeichnen und verschwindet beim Abmelden`, async () => {
    await page.click('[data-bf=angle][data-k=ankle]'); assert.match(await page.innerText('#bf_angle'), /Unzuverlässig/); for (const [k, re, bar] of [['knee', /grünen Balken[^]*Bei dir: am kleinsten \d+° \((zwischen hinten und oben|oben|zwischen oben und vorn)\), am größten \d+° \((zwischen vorn und unten|unten|zwischen unten und hinten)\)/, 1], ['trunk', /Faustregel/, 0], ['foot', /Zielbild[^]*37 ± 5°/, 0]]) { await page.click(`[data-bf=angle][data-k=${k}]`); assert.match(await page.innerText('#bf_angle'), re); assert.equal(await page.locator('#bf_angle .goal').count(), bar); if (k !== 'trunk') await inspect(page, `${tag}-grafik-${k}`); } await page.click('[data-bf=angle][data-k=ankle]'); const at = +await page.inputValue('[data-range=at]'); await page.click('.bf-play [data-bf=next]'); await page.waitForFunction(v => +document.querySelector('[data-range=at]').value === v + 1, at);
    await page.click('[data-bf=play]'); await page.waitForFunction(v => +document.querySelector('[data-range=at]').value !== v + 1, at); await page.click('[data-bf=play]');
    await page.evaluate(() => render()); assert.match(await bf(), /Alle Winkel/); assert.ok(!Object.keys(await page.evaluate(() => ({ ...localStorage }))).some(k => /fit/.test(k))); await page.evaluate(() => forget()); assert.equal(await page.evaluate(() => B.view() && document.querySelectorAll('video').length), 0);
  });
  await step(`${tag}: von vorn mit Live-Kamera, Körperfläche und Speichern`, async () => {
    const p = await open(s, { width, theme }); await p.context().grantPermissions(['camera'], { origin: new URL(HOME).origin }); await p.route('**/bikefit/pose.js', r => r.fulfill({ contentType: 'text/javascript', body: RIDER })); await p.goto(HOME); await settle(p); await p.evaluate(() => { window.vorn = true; }); await more(p, 'bikefit'); await p.waitForSelector('[data-bf=live]'); const text = () => p.innerText('.bf');
    await p.click('.bf .chip:has([value=front])'); assert.ok(!/Foto prüfen/.test(await text())); await inspect(p, `${tag}-vorn-start`);
    await p.evaluate(() => { const d = navigator.mediaDevices, echt = d.getUserMedia.bind(d); d.getUserMedia = async () => { d.getUserMedia = echt; throw new DOMException('', 'NotAllowedError'); }; }); await p.click('[data-bf=live]'); await p.waitForFunction(() => /darf die Kamera nicht/.test(document.querySelector('.bf .error')?.textContent));
    await p.click('[data-bf=live]'); await p.waitForFunction(() => /Linkes Knie/.test(document.querySelector('#bf_now')?.innerText), null, { timeout: 20000 }); assert.match(await p.innerText('#bf_now'), /außen/); await inspect(p, `${tag}-live`);
    // Seite verlassen schaltet die Kamera aus.
    await p.evaluate(() => { window.spur = document.querySelector('#bf_live video').srcObject.getTracks()[0]; }); await go(p, 'home'); assert.equal(await p.evaluate(() => window.spur.readyState), 'ended'); await more(p, 'bikefit'); assert.match(await p.innerText('.bf .error'), /Kamera ist aus/);
    await p.click('[data-bf=live]'); await p.waitForSelector('[data-bf=rec]'); await p.evaluate(() => { const r = document.querySelector('[name=bf_delay][value="3"]'), t = document.querySelector('[name=bf_take][value="10"]'); r.click(); t.click(); }); await p.click('[data-bf=rec]'); await p.waitForFunction(() => /^\d$/.test(document.querySelector('#bf_count').textContent)); await p.click('[data-bf=rec]'); assert.equal(await p.textContent('#bf_count'), ''); await p.click('[data-bf=rec]'); await p.waitForFunction(() => /●/.test(document.querySelector('#bf_count').textContent), null, { timeout: 8000 });
    await p.waitForSelector('[data-bf=analyse]', { timeout: 30000 }); assert.ok(await p.evaluate(() => document.querySelector('.bf video').duration > 7)); await p.click('[data-bf=restart]');
    await p.locator('.bf input[data-file=video]').nth(1).setInputFiles(file); await p.waitForSelector('[data-bf=analyse]'); await p.click('[data-bf=analyse]'); await p.waitForSelector('[data-bf=checked]', { timeout: 40000 }); await p.waitForTimeout(300); await inspect(p, `${tag}-vorn-punkte`);
    await p.click('[data-bf=later]'); assert.match(await text(), /Ungeprüft/); assert.equal(await p.locator('[data-bf=savefit]').count(), 0); assert.equal(await p.locator('.bf .bf-dot.green, .bf .bf-dot.red').count(), 0);
    await p.click('.bf .stack > [data-bf=edit]:not(.main)'); await p.click('.bf .chip:has([value=kneeL])'); await p.click('[data-bf=nudge][data-d="1,0"]'); await p.click('[data-bf=checked]'); assert.match(await text(), /Unterschied sichtbar/);
    await p.evaluate(() => { window.keinUmriss = true; }); await p.click('[data-bf=area]'); await p.waitForFunction(() => /nicht/.test(document.querySelector('#bf_area_say').textContent)); await p.evaluate(() => { window.keinUmriss = false; }); await p.click('[data-bf=area]'); await p.waitForSelector('.bf-cut', { timeout: 30000 }); assert.match(await text(), /20,0 % des Bildes/);
    await p.click('[data-bf=bar]'); await p.click('[data-bf=calcbar]'); assert.match(await p.innerText('.bf .error'), /Noch zu setzen/); for (const k of ['barL', 'barR']) { await p.click(`.bf .chip:has([value=${k}])`); await p.click('[data-bf=nudge][data-d="0,1"]'); } await p.fill('#bf_base', '420'); await inspect(p, `${tag}-vorn-lenker`); await p.click('[data-bf=calcbar]'); assert.match(await text(), /etwa 0,\d+ m²|etwa 1,\d+ m²/); await p.waitForTimeout(300); await inspect(p, `${tag}-vorn-ergebnis`);
    await p.fill('#bf_note', 'von vorn'); await p.click('[data-bf=savefit]'); await p.waitForFunction(() => /Gespeichert\./.test(document.querySelector('#bf_extra').innerText)); const v = [...s.storage.map.values()].find(x => x?.view === 'front'); assert.ok(v.front.left.out > v.front.right.out && v.front.area > 0); assert.ok(!/points|data:image/.test(JSON.stringify([...s.storage.map.values()])));
    s.storage.map.set('f:vorn2', { ...structuredClone(v), id: 'vorn2', at: v.at - 864e5, date: '2026-01-06', front: { ...v.front, left: { ...v.front.left, out: v.front.left.out + 12 }, area: v.front.area * 1.3 } }); await p.evaluate(async () => { const m = await import('./bikefit/log.js'); await m.load(); }); await p.click('#bf_extra [data-bf=log]'); await p.selectOption('[data-pick=b]', v.id); await p.selectOption('[data-pick=a]', 'vorn2'); assert.match(await text(), /von vorn/); assert.match(await text(), /−12/); assert.match(await text(), /Körperfläche/); await inspect(p, `${tag}-vorn-verlauf`); s.storage.map.delete('f:vorn2'); assert.deepEqual(p.errors, []); await p.context().close();
  });
  await step(`${tag}: linke gegen rechte Seite`, async () => {
    const p = await open(s, { width, theme }); await p.route('**/bikefit/pose.js', r => r.fulfill({ contentType: 'text/javascript', body: RIDER })); await p.goto(HOME); await settle(p); await more(p, 'bikefit'); await p.waitForSelector('[data-bf=live]'); await p.click('.bf .chip:has([name=bf_type][value=tri])');
    for (const other of [false, true]) { await p.evaluate(x => { window.andersrum = x; }, other); await p.locator('.bf input[data-file=video]').nth(1).setInputFiles(file); await p.waitForSelector('[data-bf=analyse]'); await p.click('[data-bf=analyse]'); await p.waitForSelector('[data-bf=checked]', { timeout: 40000 }); await p.click('[data-bf=checked]'); assert.match(await p.innerText('#bf_extra'), /Aero von der Seite/); if (!other) { assert.match(await p.innerText('#bf_extra'), /Filme auch die linke Seite/); await p.click('#bf_extra [data-bf=restart]'); } }
    const t = await p.innerText('#bf_extra'); assert.match(t, /Links\s+Rechts/); assert.match(t, /Kniebeugung unten\s+\d+°\s+\d+°\s+(±0|[+−][12])°/); await inspect(p, `${tag}-seiten`); assert.deepEqual(p.errors, []); await p.context().close();
  });
  await step(`${tag}: Beweglichkeit`, async () => {
    const page2 = await open(s, { width, theme }); await page2.goto(HOME); await settle(page2); await more(page2, 'bikefit'); await page2.waitForSelector('[data-bf=body]'); await page2.waitForTimeout(300); await inspect(page2, `${tag}-start2`); await page2.click('[data-bf=body]'); await page2.waitForSelector('#bf_leg'); await page2.fill('#bf_leg', '90'); await page2.click('[data-bf=saveleg]'); await page2.waitForTimeout(300); assert.equal(s.storage.map.get('bikefit').body.leg, 90);
    await page2.fill('#bf_floor', '4,5'); await page2.click('[data-bf=savefloor]'); await page2.waitForFunction(() => /4,5 cm/.test(document.querySelector('.bf').innerText)); await inspect(page2, `${tag}-beweglich`);
    const png = Buffer.from((await page2.evaluate(() => { const c = Object.assign(document.createElement('canvas'), { width: 600, height: 600 }); c.getContext('2d').fillRect(0, 0, 600, 600); return c.toDataURL(); })).split(',')[1], 'base64'); await page2.locator('[data-file=flex]').nth(1).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await page2.waitForSelector('[data-bf=saveflex]'); await page2.click('[data-bf=saveflex]'); assert.match(await page2.innerText('.bf .error'), /Noch zu setzen/);
    for (const k of ['hip', 'knee', 'ankle']) { await page2.click(`.bf .chip:has([value=${k}])`); await page2.click('[data-bf=nudge][data-d="0,1"]'); } const v = parseInt(await page2.innerText('#bf_kea'), 10); assert.ok(v > 90 && v < 180, String(v)); await inspect(page2, `${tag}-bein`); await page2.click('[data-bf=saveflex]'); await page2.waitForFunction(() => document.querySelector('#bf_leg')); assert.ok(Object.keys(s.storage.map.get('bikefit').body.tests).some(k => k.startsWith('kea:')));
    await page2.click('[data-bf=back]'); await page2.click('[data-bf=log]'); await page2.click('[data-bf=stopstore]'); await page2.click('[data-bf=stopstore]'); await page2.waitForFunction(() => !document.querySelector('[data-bf=stopstore]')); assert.ok(![...s.storage.map.keys()].some(k => /^f:|^bikefit$/.test(k))); assert.deepEqual(page2.errors, []); await page2.context().close();
  });
  assert.deepEqual(page.errors, []); await page.context().close();
}
if (mine()) { // Hinweis auf die neue Adresse in der bisherigen App
  const page = await open(await normal(), { width: 375 }); await page.goto(HOME); await settle(page); await page.click('#tabs [data-tab=more]'); await inspect(page, 'umzug-karte');
  await page.click('[data-act=move]'); await page.waitForTimeout(320); await step('Neue Adresse', async () => assert.match(await page.innerText('#sheet'), /https:\/\/server\.test/)); await inspect(page, 'umzug'); await page.context().close();
}
await browser.close(); web.close();
console.log(`App${teile > 1 ? ` Teil ${teil}/${teile}` : ''}: ${checks} Prüfungen, ${problems} Probleme`);
process.exitCode = problems ? 1 : 0;
