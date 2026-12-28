// Testseite unter „/test“: zeigt, was Garmin liefert und was die App daraus liest.
const HTML = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>TRI[A]HOLIC365 Coach – Testseite</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;background:#050913;color:#e9eefb;margin:0;padding:20px;max-width:900px;margin:auto}
h1{font-size:24px}h2{font-size:18px;margin-top:32px}p{color:#a9b4cf}
form{display:flex;gap:10px;flex-wrap:wrap}input,button{font:inherit;padding:12px 14px;border-radius:12px;border:1px solid #2a3553;min-height:48px;box-sizing:border-box}
input{background:#0e1526;color:inherit;flex:1;min-width:180px}button{background:#2563eb;color:#fff;border:0;font-weight:600}
button:disabled{opacity:.6}.scroll{overflow-x:auto}table{border-collapse:collapse;font-size:14px;white-space:nowrap}td,th{padding:7px 12px;border-bottom:1px solid #1d2742;text-align:right}
td:first-child,th:first-child{text-align:left}details{border:1px solid #1d2742;border-radius:12px;padding:10px 14px;margin:10px 0}summary{cursor:pointer;min-height:28px;overflow-wrap:anywhere}
pre{overflow:auto;max-height:420px;font-size:12px;color:#c5d0ea}.ok{color:#34dfa0}.bad{color:#ff8495}
</style></head><body>
<h1>TRI[A]HOLIC365 Coach – Testseite</h1>
<p>Passwort eingeben und 7 Tage laden. Die Seite speichert nichts. Die Rohdaten sind Gesundheitsdaten: nur an Menschen weitergeben, denen du vertraust.</p>
<form id="f"><input id="p" type="password" autocomplete="current-password" aria-label="Passwort" placeholder="Passwort" required><button id="b">7 Tage laden</button></form>
<p id="m" role="status"></p><div id="o"></div>
<script>
const $=i=>document.getElementById(i);
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e};
const h=s=>s?Math.floor(s/3600)+':'+String(Math.round(s%3600/60)).padStart(2,'0'):'–';
function table(head,rows){const w=el('div','scroll'),t=el('table'),r=el('tr');head.forEach(x=>r.append(el('th','',x)));t.append(r);
rows.forEach(c=>{const r=el('tr');c.forEach(x=>r.append(el('td','',x===null||x===undefined?'–':String(x))));t.append(r)});w.append(t);return w}
$('f').onsubmit=async ev=>{ev.preventDefault();$('b').disabled=true;$('m').className='';$('m').textContent='Lädt …';$('o').replaceChildren();
try{const r=await fetch('/v1/raw?days=7',{headers:{Authorization:'Bearer '+$('p').value}});const d=await r.json();
if(!r.ok)throw new Error(d.message);
const bad=d.calls.filter(c=>!c.ok).length;$('m').className=bad?'bad':'ok';$('m').textContent=bad?bad+' von '+d.calls.length+' Abrufen haben nicht geklappt.':'Alle Abrufe haben geklappt.';
const o=$('o');o.append(el('h2','','Was die App daraus liest'));
const T=(s)=>s&&s.end?new Date(s.end).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:s.local?'UTC':'Europe/Berlin'}):null;
o.append(table(['Tag','HRV','Ruhepuls','Schlaf','Tief','REM','Wert','Wach um','Schritte','Stress','BB hoch','BB tief','ohne Messung'],Object.entries(d.read.days).sort().reverse().map(([k,v])=>[k,v.hrv,v.rhr,h(v.sleep&&v.sleep.total),h(v.sleep&&v.sleep.deep),h(v.sleep&&v.sleep.rem),v.sleep&&v.sleep.score,T(v.sleep),v.steps,v.stress,v.bbHigh,v.bbLow,v.noMeasureMin===undefined?null:v.noMeasureMin+' min'])));
o.append(el('h2','','Aktivitäten'));
o.append(table(['Tag','Zeit','Name','Art','Minuten','Puls','Zonen (min)'],Object.values(d.read.activities).flat().map(a=>[a.date,a.time,a.name,a.type,Math.round(a.dur/60),a.avgHr,a.zones.map(z=>Math.round(z/60)).join(' / ')])));
o.append(el('p','','Pulswerte: Ruhe '+((d.read.hr&&d.read.hr.rest)||'–')+', maximal '+((d.read.hr&&d.read.hr.max)||'–')));
o.append(el('h2','','Rohdaten je Abruf'));
d.calls.forEach(c=>{const e=el('details'),s=el('summary',c.ok?'ok':'bad',(c.ok?'OK – ':'Fehler – ')+c.name);e.append(s,el('p','',c.path),el('pre','',c.ok?JSON.stringify(c.data,null,2):c.error));o.append(e)});
}catch(e){$('m').className='bad';$('m').textContent=e.message||'Keine Verbindung.'}$('b').disabled=false};
</script></body></html>`;

export const page = () => new Response(HTML, {
  headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
  },
});
