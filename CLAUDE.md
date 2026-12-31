# TRI[A]HOLIC365 Coach (Projektname Formwerk)

Seit 1.19.0 heißt die App für den Nutzer **TRI[A]HOLIC365 Coach**, unter dem Symbol „365 Coach“. In Texten der App steht „die App“, nie mehr „Formwerk“. Intern bleibt überall `formwerk` (Repository, Adresse, Speicher, Schlüssel, Cache, `app` in Antworten und Export): nie umbenennen.

Persönliche Erholungs-App mit Garmin-Daten, Schwerpunkt Krafttraining. Der Nutzer hat keine Programmierkenntnisse: Schritte einfach und auf Deutsch erklären.

## Aufbau
- `worker/`: Server (Cloudflare Worker + Durable Object `Store` mit SQLite). Keine Bibliotheken.
  - `src/model.js` Rechenmodell, reine Funktionen · `src/normalize.js` Garmin-Antworten auslesen · `src/garmin.js` Abrufe und Token
  - `src/fit.js` Originaldatei einer Einheit auslesen · `src/detail.js` Verlauf, Intervalle, Ausdauer, Strecke, private Orte, Runden, Kurven, Zonen, Bestwerte, Belastung einer Einheit
  - `src/swim.js` Schwimmen: Bahnen, Serien, Tempo ohne Pausen, Zonen nach der CSS, Technik
  - `src/profile.js` Athletenprofil, Trainingszonen, Zieltempo · `src/input.js` Hilfen zum Prüfen von Eingaben · `src/auth.js` Anmeldeschlüssel und Cookie
  - `src/coach.js` Kraft im KI-Plan: Übungsliste, Beschwerden, Prüfen der Antworten, neue Übungen (liest `app/kraft/data.js`)
  - `src/ai.js` Anfrage an die KI und Kosten · `src/session.js` Ablauf einer Einheit, eigene Werte je Zone, Abgleich mit dem Profil
  - `src/adapt.js` Plan an die Erholung anpassen: Stufen, leichtere Fassung, Verschieben, Original
  - `src/load.js` Belastungssteuerung: Grenze für heute, Rahmen der Woche, Wiedereinstieg, geplante Belastung schätzen, Einheiten kürzen
  - `src/analysis.js` Trainingsanalyse: geplant gegen trainiert, Wochenbilanz, Formverlauf, Gewohnheiten
  - `src/review.js` Wochenrückblick: diese und letzte Woche, Schnitt der Nächte, Sätze
  - `src/imported.js` aus TrainingPeaks übernommene Daten prüfen und unter Garmin legen
  - `src/longterm.js` Fortschritt über Zeiträume: Training und Erholung, Vergleich mit dem Zeitraum davor
  - `src/raceplan.js` KI-Plan bis zum Rennen: Sportart und Schwerpunkte des Wettkampfs, Wochen und Tage
  - `src/library.js` Baukasten und Trainingsbibliothek: Einheiten prüfen, aus dem Kalender übernehmen
  - `src/strength.js` Krafttraining: Einstellungen prüfen, zusätzliche Angaben je Einheit, letzte Werte je Übung
  - `src/index.js` Anmeldung, Schnittstelle, Speicher, Abruf-Takt · `src/page.js` Testseite unter `/test`
- `app/`: PWA in reinem HTML/CSS/JavaScript, ohne Build-Schritt. Der Server liefert sie unter `/` selbst aus (`assets` in `wrangler.jsonc`, Kopfzeilen in `app/_headers`). `docs/` ist eine genaue Kopie davon für die bisherige Adresse bei GitHub Pages.
- `app/builder.js`: Baukasten für eigene Einheiten und Bibliothek (Kalender, Ansicht „Bibliothek“), lädt wie `app/kraft/` im Hintergrund.
- `app/areas.js` (seit 1.27): Seite „Trainingsbereiche“ unter „Mehr“, Vorlagen und Fenster zum Anlegen, lädt im Hintergrund.
- `app/tpimport.js` (seit 1.31): Übernahme aus TrainingPeaks, lädt erst beim ersten Öffnen.
- `app/longterm.js` (seit 1.29): Reiter „Fortschritt“ in der Analyse (bis 1.30 ein Fenster), lädt erst beim ersten Öffnen.
- `app/raceplan.js` (seit 1.35): Fenster und Karten zum KI-Plan bis zum Rennen, lädt im Hintergrund.
- `app/share.js` (seit 1.24, vom Nutzer nach dem Vorbild von Strava gewünscht): Bild einer Einheit zum Teilen, gezeichnet auf einem Canvas. Entsteht nur auf dem Gerät: Foto und Bild nie hochladen oder speichern. Strecke nur aus `GET /v1/unit`, also ohne Start, Ziel und private Orte, ohne Karte. Puls und Kalorien sind anfangs aus. Logo immer drauf. Seit 1.25.3 neue, freigegebene Sportlermotive auf dunklem Hintergrund (figures.js und athletes.png), abschaltbar. Die alten Zeichnungen bleiben entfernt. Fotos als `data:` laden, `blob:` sperrt die CSP. Das Bild muss vor dem Tipp fertig sein, sonst öffnet iOS das Teilen-Menü nicht.
- `app/kraft/`: Krafttraining, ES-Module, laden gleich nach dem Start im Hintergrund. `kraft.js` Karten für Übersicht, Kalender, Analyse (Bereich Kraft) und „Mehr“ samt Trainingsbegleiter · `logic.js` reine Rechenregeln · `data.js`, `plan.js`, `anim.js`, `anims.js`, `musclemap.js`, `bilder/` aus der Athletik-App (nur Bildpfade geändert, Bilder verkleinert). Änderungen an Übungen möglichst in beiden Apps gleich halten.
- Anmeldung: unter der Server-Adresse mit Cookie (`OWN` in `app.js`), unter GitHub Pages und für die Trainings-App mit Passwort in `Authorization`.
- Gerechnet wird nur im Server. Die App zeigt an und schickt Eingaben. Ausnahme `app/kraft/`: Übungsauswahl nach Regeln und Gewichtsvorschlag laufen auf dem Gerät, weil das Training ohne Netz gehen muss. Der Baukasten zeigt beim Bauen Summen und Watt zur Vorschau, gespeichert wird, was der Server rechnet.

## Feste Regeln
- Gespeicherte Felder und Schlüssel (`d:`, `a:`, `m:` und `n:` aus TrainingPeaks, `s:`, `c:`, `w:`, `p:`, `r:`, `v:`, `u:` Trainingsbibliothek, `e:` Anstrengung und Befinden je Einheit, `kraft` Einstellungen fürs Krafttraining (`level`, `equipment`, `weak`, `weakness`, `own`, `swaps`, `weights`, `tests`), `raeder` Räder, `b:` gewähltes Rad je Fahrt, `h:` Sekunden je Pulswert und beim Schwimmen je Tempo (`pace`), Stand der Originaldatei, Anstrengung und Befinden von Garmin, `t:` Verlauf ohne Ort mit Runden, Kalorien und Bahnen (`pool`), `g:` Strecke, `privat` private Orte, `puls` letzter Fehler dabei, `settings`, `goal`, `profile`, `ki`, `meta`, `hr`, `garmin:token`, `l:` Anmeldungen, `sperre`, `entwurf` letzter KI-Entwurf, `rennplan` Stand des KI-Plans bis zum Rennen und `j:` seine fertigen Wochen, `uebungen` von der KI vorgeschlagene und aufgenommene Übungen, `kikosten` je Monat) nie umbenennen oder löschen, nur ergänzen.
- `jurisdiction('eu')` und der Name `formwerk` in `storeOf` nie ändern: Sonst entsteht ein neuer, leerer Speicher und die EU-Bindung ist weg.
- Secrets (`GARMIN_API_KEY`, `APP_PASSWORD`, `ANTHROPIC_API_KEY`) nur im Cloudflare-Dashboard, nie im Repository oder Chat.
- Keine echten Gesundheitswerte im Repository, auch nicht in Tests oder Beispielen. Keine Gesundheitswerte in Protokollen.
- DSGVO: Neue Daten müssen in „Daten exportieren“, „Alles löschen“ und im Datenschutzhinweis (`PRIVACY` in `app/app.js`) vorkommen. Keine Schriften, Programme oder Zählungen von fremden Servern.
- Bei jedem Update, egal ob App oder Server, `VERSION` in `app/app.js` und in `worker/src/index.js` gemeinsam auf dieselbe Nummer erhöhen (vom Nutzer so gewünscht, der Modelltest prüft es), dazu `CACHE` in `app/sw.js`. Neue App-Dateien in `FILES` in `sw.js` eintragen.
- Ändert sich das Auslesen der Garmin-Daten: `NORM_VERSION` in `worker/src/index.js` erhöhen, dann lädt der Server alles einmal neu.
- `worker/src/index.js` darf nur `Store` und `default` exportieren, sonst startet Cloudflare nicht.
- Der kostenlose Plan erlaubt 50 Anfragen nach außen je Aufruf. Der erste Abruf braucht rund 45.
- `localStorage`: nur Schlüssel mit `formwerk_`, nie `localStorage.clear()`. Texte von außen immer mit `esc()` ausgeben.
- Anmeldeschlüssel nie im Klartext speichern, protokollieren, exportieren oder für JavaScript lesbar machen. Schreibende Anfragen mit Cookie nur mit gleicher `Origin`. `sw.js` speichert nur Dateien aus `FILES`, nie `/v1/`.
- Keine medizinischen Aussagen oder Diagnosen.
- An die KI (`worker/src/ai.js`) nie Messwerte (HRV, Puls, Schlaf, Gewicht, Morgen-Check, Gründe einer Anpassung, Anstrengung, Befinden, Räder, Ergebnisse der Trainingsanalyse, Belastungsgrenze, Wochenrückblick, Trainingsbibliothek, Strecken, private Orte, alles unter `kraft` außer Erfahrung und Geräten, also Schwachstellen und Gewichte, und trainierte Krafteinheiten), Leistungswerte (FTP, Schwellen, CSS) oder Namen schicken. Aus dem Athletenprofil hat der Nutzer nur freigegeben: Zeiten je Wochentag, Ruhe- und Schwimmtage, zwei Einheiten, Obergrenze, Krafterfahrung und Geräte (die letzten zwei gehen seit 1.16 wieder mit, dazu die Liste der Übungen). Seit 1.16 außerdem die angetippten Schwerpunkte (Körperstellen) und ein Freitext zu Beschwerden und Ergänzungen zum Krafttraining (`note`, höchstens 500 Zeichen, vom Nutzer so gewünscht). Er geht nur in den zweiten Aufruf zur Prüfung der Krafteinheiten und nur mit Häkchen bei jedem Entwurf. Alles andere erst nach seiner ausdrücklichen Zustimmung. Die KI schreibt Zonen, Watt, Pace und Puls setzt der Server dazu. Ändert sich, was gesendet wird: `PRIVACY` und den Hinweis im Fenster „KI-Plan erstellen“ anpassen.

## Prüfen
```
cp -r app/. docs/
cd worker
node test/model.test.js
node test/worker.test.js
PLAYWRIGHT_DIR=<Ordner mit Playwright> node test/app.test.js <Ordner für Bilder>
```
Mit `TEIL=1/4` bis `TEIL=4/4` läuft der App-Test in vier Teilen gleichzeitig.
Die Bilder selbst ansehen. `jurisdiction` gibt es nur bei Cloudflare, nicht in `wrangler dev`.

## Festlegungen, die im Auftrag offen waren
- Das Belastungsverhältnis vergleicht TRIMP einschließlich heute und braucht mindestens 14 Tage Daten.
- Krafteinheiten aus einer Trainings-App ohne passende Uhr-Aktivität zählen zur Belastung mit Minuten × 1,5.
- Uhr und Krafttraining zusammenfügen (`strengthPairs` in `model.js`, seit 1.18.3 erweitert, vom Nutzer so gewünscht), nur beim Rechnen, gespeichert bleiben beide: nur wenn die Uhr Kraft aufzeichnet (Cardio ausdrücklich nicht), bei höchstens 3 h Abstand oder wenn es an dem Tag je genau eine gibt (Annahme). Titel und Übungen kommen aus der App, Zeit, Dauer, Puls und Belastung von der Uhr. Je Uhr-Einheit höchstens eine Krafteinheit, außer sie überschneiden sich zur Hälfte. Trennen und wieder zusammenfügen über `POST /v1/pair`, gespeichert als `apart` an der Krafteinheit, bleibt auch beim erneuten Senden.
- HRV und Ruhepuls zählen erst ab je 5 Basis-Werten.
- Wurde noch nie Kraft trainiert, zählt die Zeit seit dem ersten Datentag für „Wiedereinstieg“.
- Wettkämpfe A, B, C (`prio`, seit 1.15.1, vom Nutzer so gewünscht): A = Plan läuft darauf zu, B = nur die Wettkampfwoche hat 70 % der Stunden (`B_WEEK`, Annahme) und ersetzt eine Entlastungswoche direkt daneben, C = keine Änderung. `main` bleibt gespeichert und heißt A; ältere Einträge ohne `prio`: `main` ja = A, nein = C. Ohne A läuft der Plan auf den nächsten zu. Die KI erfährt nur den A-Wettkampf, eine B-Woche heißt dort „Entlastung“.
- Mehrere A-Wettkämpfe: Der Saisonplan läuft der Reihe nach auf jeden zu, dazwischen 1 bis 3 Wochen Erholung, dann 85 % der zuvor erreichten Stunden.
- Die Obergrenze aus dem Profil begrenzt Vorschläge; neue Wochenziele und KI-Stunden darüber lehnt der Server ab.
- Zonen: Leistung nach Coggan, Puls und Laufpace nach Friel, Schwimmen als Abstand zur CSS (Annahme).
- Eigene Trainingsbereiche (seit 1.27, vom Nutzer so gewünscht, weil es viele Konzepte gibt): `profile.areas`, je Messgröße (`ftp`, `lthrRide`, `runPace`, `lthrRun`, `css`) 2 bis 10 Bereiche mit Name, Beginn und Stufe. Grenzen in Prozent der Schwelle, des Maximalpulses oder als feste Werte. Bei Pace meint Prozent das Tempo.
  - Gerechnet wird überall weiter mit fünf Stufen (`rows` in `zones()`), eigene Bereiche stehen daneben in `own`. Fehlt eine Stufe, bekommt sie nie Zeit (`toLevels`). Der erste Bereich ist Stufe 1 oder 2, der letzte 3 bis 5. Ändern rechnet auch vergangene Belastung neu, das steht im Fenster.
  - `area` an einem Schritt („ftp:6“) zeigt auf einen eigenen Bereich, `zone` bleibt die Stufe. Passt beides nicht mehr zusammen, gilt die Stufe. `label` entsteht erst beim Lesen, nie speichern.
  - Namen und Grenzen gehen nie an die KI, sie kennt nur die Stufen. Grenzen der Vorlagen (Coggan, Friel, drei Bereiche, GA) sind Richtwerte, nie als gemessen bezeichnen.
- „Mehr“ (seit 1.27, vom Nutzer nach dem Vorbild der Pushing-Limits-App gewünscht): oben FTP, Laufschwelle und CSS, Suche, dann Gruppen mit einer Zeile je Einstellung, „Abmelden“ ganz unten. Neues kommt als Zeile in `moreList`, längere Inhalte als Unterseite in `MORE`. Die Suche blendet nur aus (`data-find`).
- Anmeldung: endet 60 Tage nach der letzten Nutzung, spätestens nach einem Jahr, höchstens 20 Geräte. Ändern von `APP_PASSWORD` beendet alle.
- KI-Entwurf: entsteht im Hintergrund (`async: true`), gespeichert unter `entwurf`, bis er übernommen, verworfen oder die Woche vorbei ist. Kosten sind geschätzt (Preise in `src/ai.js`), die Grenze `settings.aiBudget` ist freiwillig.
- „KI-Plan entfernen“ (seit 1.17, `POST /v1/ai-clear`): löscht alle offenen Einheiten der KI ab heute in allen Wochen (`openAi` in `model.js`), auch geänderte und verschobene (`fromAi`). Trainiertes, Vergangenes und selbst Geplantes bleibt. Eine Saisonplanung in zwei Stufen (Grundplan, Details je Woche) hatte der Nutzer abgelehnt, seit 1.35 gibt es auf seinen Wunsch den ganzen Plan bis zum Rennen.
- KI-Plan bis zum Rennen (seit 1.35, vom Nutzer so gewünscht): Rennen, Sportart (Triathlon, Laufen, Rennrad, Gravel) und Distanz wählen, die KI plant alle Wochen bis dahin.
  - `POST /v1/ai-race` mit `action` (`start`, `stop`, `go`, `apply`, `discard`), `GET /v1/ai-race`. Je Wecker genau eine Woche und sonst nichts, sonst reicht die Grenze für Anfragen nach außen nicht. Nur ein KI-Lauf gleichzeitig, auch mit dem Wochenplan.
  - Phasen und Stunden kommen aus dem Saisonplan, das Rennen wird dafür A-Wettkampf. Jede Woche bekommt Titel, Sportart und Dauer der letzten drei Planwochen mit. Der Renntag und andere Wettkampftage bleiben frei.
  - Nur ein Entwurf bis zum Übernehmen, auch angefangene Pläne lassen sich übernehmen. Die Kostengrenze gilt vor jeder Woche. Ein Freitext zu Beschwerden gehört bewusst nicht dazu, dafür gibt es den Wochenplan.
  - Distanzen in `RACE_TYPES` (`model.js`) und `RACES` (`app.js`) gleich halten. Bei Laufen und Rad stehen `km`, `focus` und `time` am Wettkampf, bei Triathlon gelten Schwerpunkte und Zielzeit aus dem Ziel. Stunden, Tapering und Schwerpunkte (`MIX`) sind Annahmen.
  - Der Kalender reicht bis zur letzten geplanten Einheit, mindestens 12 Wochen voraus.
- Baukasten und Bibliothek (seit 1.18):
  - `POST /v1/plan` nimmt Ablauf oder Übungen nur mit `build: true` an, sonst bleibt der gespeicherte Ablauf (so schicken ältere Apps und das Verschieben). `library` plant eine Kopie aus der Bibliothek ein.
  - `own` an einer geplanten Einheit: selbst gebaut oder aus der Bibliothek. „KI-Plan entfernen“ lässt sie stehen. Eine umgebaute KI-Einheit behält `fromAi`.
  - `pct` an einem Schritt: eigener Bereich `[von, bis]` in Prozent, Rad: der FTP (20 bis 250), seit 1.18.1 auch Laufen: vom Schwellentempo, Schwimmen: vom CSS-Tempo (50 bis 150, Anteil des Tempos, nicht der Pace: mehr ist schneller). Die Zone folgt aus der Mitte (`pctZone`), damit alles andere weiter mit Zonen rechnet. Watt und Tempo daraus nur im Server (`zones.base`) und zur Vorschau.
  - Bibliothek unter `u:`, höchstens 300, nur über `GET /v1/library`, nie in `GET /v1/summary` und nur im Arbeitsspeicher der App. Der Grund einer Übung (`why`) kommt nicht hinein, er kann Beschwerden nennen.
  - „Einheit planen“ im Kalender öffnet seit 1.18.2 direkt den Baukasten (`mode: 'plan'`). Das einfache Fenster `planSheet` bleibt fürs Ändern, Verschieben und Löschen und als Ersatz, wenn der Baukasten nicht lädt.
  - Ein Block wiederholt sich für sich, verschachtelte Serien gibt es nicht.
  - Senden an Uhr oder Tacho ist offen: Garmins persönlicher Schlüssel darf nur lesen. Mögliche Wege: Datei per USB oder über Intervals.icu (fremder Dienst, erst nach ausdrücklicher Zustimmung).
- Zeiten je Tag sind Vorgaben für die KI. Weicht sie ab, zeigt der Entwurf Hinweise, er wird nicht abgelehnt.
- Trainingsprinzip 80:20 (`goal.style`, freiwillig): Zeit in Zone 1 und 2 plus Pausen = locker, Zone 3 bis 5 = intensiv, über alle Ausdauersportarten, ohne Kraft. Hinweise unter 75 % und über 90 % locker, keine unter 4 Stunden und in Tapering und Wettkampfwoche. Diese Grenzen sind eine Annahme, keine Studie nennt sie.
  - Nach PubMed: kein gesicherter Vorteil im Zeitfahren (doi 10.1007/s40279-024-02034-z, 10.1007/s40279-024-02149-3); mindestens 70 % locker bei Läufern (10.1055/a-1559-3623); bei wenig Umfang gleichwertig zu mehr Intensität (10.3389/fspor.2019.00070); nach Einheiten gezählt fällt der lockere Anteil kleiner aus als nach Zeit (10.1123/IJSPP.2013-0298); Tapering: Umfang runter, Intensität halten (10.1371/journal.pone.0282838); Grundlage pyramidal, zum Wettkampf hin polarisierter, bei Läufern (10.1123/ijspp.2021-0435).
  - Nie behaupten: 80:20 sei bewiesen das Beste, schütze vor Verletzungen oder die Zonengrenze sei gemessen.
- Morgen-Check (seit 1.8): `scales` mit fünf Fragen von 1 bis 5, 5 ist immer gut. `feel`, `stress` und `sick` werden daraus abgeleitet, weil die Kraft-Empfehlung damit rechnet. Ältere Einträge ohne `scales` bleiben gültig. Angaben zu gestern stehen in `yesterday` (Schlüssel `YESTERDAY`, seit 1.8.1) und `alc`: Sie sind nur eine mögliche Erklärung, zählen nie als Anzeichen und gehen nicht an die KI.
  - Liste seit 1.32 mit einem Sportwissenschaftler-Agenten überarbeitet, nach Themen statt „stören/guttun“ (`PAST` in `app.js`), Reboots auf Wunsch des Nutzers. Einträge mit neuer Liste tragen `past: 2`. Geänderte Bedeutung heißt immer neuer Schlüssel, die alten (`PAST_OLD`) bleiben lesbar, werden aber nicht mehr verglichen. `woken` (nachts gestört) erklärt nur. `lateHard` in `analysis.js` erkennt spätes hartes Training aus den Garmin-Daten.
- Anpassung an die Erholung (seit 1.8), alle Grenzen sind Annahmen: drei Anzeichen (`badSigns` in `model.js`, bis 1.20 vier). Eines ändert nichts, zwei ergeben eine leichtere Einheit, drei eine Pause. „Angeschlagen“ reicht für leichter, krank oder Schmerz ab 4 für Pause. Nie eine Absage wegen eines einzelnen HRV-Werts: Nachtwerte zählen als Median von 7 Tagen und nur als ein Anzeichen.
  - Geändert wird erst nach einem Tipp (`POST /v1/adapt`). Das Original steht in `orig`, Grund und Datum in `adapt`, `off` heißt ausgesetzt (sichtbar, zählt aber nicht). Mehr Training schlägt der Server nie vor.
  - Nach PubMed: Training nach mehreren Erholungswerten besser als fester Plan bei 30 Freizeitläufern (10.1249/MSS.0000000000002968); nach HRV allein kleiner, nicht gesicherter Vorteil (10.1016/j.jsams.2021.04.012); eigenes Empfinden zeigt Belastung empfindlicher an als viele Messwerte (10.1136/bjsports-2015-094758); Einzelfragen: Zusammenhang uneinheitlich (10.4085/1062-6050-0528.19).
- Trainingsanalyse (seit 1.9), alle Grenzen sind Annahmen und stehen in `analysis.js`. Sie wird nur angezeigt, ändert nie den Plan und geht nie an die KI.
  - Locker/intensiv zählt seit 1.9.1 nach den Pulswerten aus der Originaldatei und dem Beginn von Zone 3 im Profil (`split.own`), Mehrkampf nach dem Rad, Schwimmen seit 1.12 nach Tempo und CSS (`split.pace`), ohne CSS nach dem Rad. Ohne Datei oder Profilwert zählt die Zeit je Pulszone der Uhr. Zeit unter Zone 1 ist locker. Fehlt der Puls für mehr als die Hälfte, gibt es keine Aussage. Bei kurzen Intervallen steigt der Puls verzögert: nie „lockerer als geplant“ behaupten (`lag`).
  - `hr.floors` (Beginn der Pulszonen) und `up` (Höhenmeter) sind vermutete Garmin-Felder. Fehlen sie, entfällt nur der Zonenvergleich und das Aussortieren hügeliger Läufe.
  - Formverlauf: lineare Umrechnung auf denselben Puls über den Ruhepuls. Nach PubMed passte ein ähnlicher Wert bei 45 Freizeitläufern mittelstark zum Leistungstest (10.1519/JSC.0000000000000349). Nie als Leistungstest bezeichnen.
  - Gewohnheiten: ab je 10 Nächten (seit 1.32, vorher 5) mit und ohne Angabe, immer als Zusammenhang, nie als Ursache.
  - Anstrengung (1 bis 10) liegt unter `e:` und der Kennung der Einheit: `g` + Garmin-Nummer oder `s` + Nummer der Trainings-App.
  - Originaldateien lädt der Alarm des Durable Object, 5 je Durchgang, höchstens 3 Versuche je Datei. Sie enthalten GPS: Die Datei selbst nie speichern oder protokollieren.
- Einheit im Detail (seit 1.10), alle Grenzen sind Annahmen und stehen in `detail.js`. Nur Anzeige, ändert nie den Plan, geht nie an die KI.
  - Die Belastung (TRIMP) zählt nach den Pulszonen im Profil (`ownZones`), sobald die Originaldatei gelesen ist. Kraft und Einheiten ohne Datei oder Profilwert zählen nach der Uhr.
  - Strecke: Bereiche um Start, Ziel (`ends`, Voreinstellung 400 m) und private Orte (`places`) nie speichern, nicht nur ausblenden. Koordinaten privater Orte nie in `GET /v1/summary`, weil die App sie auf dem Gerät speichert. Strecken lädt die App erst mit `GET /v1/unit` und nur in den Arbeitsspeicher. Kein Kartendienst.
  - Ändern sich die Einstellungen, steigt `privat.rev`: Alle `g:` sofort löschen und neu lesen. `t:` und `g:` älter als 125 Tage löscht der Server. Liest der Server mehr aus den Dateien: `DETAIL` in `index.js` erhöhen.
  - Intervalle: nur Rad mit Watt und Laufen, ab etwa 1 Minute, ab Zone 3. Heben sie sich nicht klar ab, gibt es keine Aussage.
  - Ausdauer: Pulsanstieg im Verhältnis zu Tempo oder Leistung, Lauf ab 60, Rad ab 90 Minuten. Nach PubMed Zusammenhang mit der Marathonzeit bei 82.303 Freizeitläufern (10.1007/s40279-022-01680-5), kein Beweis. Hitze kann den Puls auch erhöhen.
- Vier Ansichten je Einheit (seit 1.11): Übersicht, Verlauf, Runden, Zonen. Alles kommt aus `GET /v1/unit`.
  - Belastung und Intensität (`unitLoad`): Rad nach Watt und FTP, Laufen nach Tempo und Schwellenpace ohne Steigungen, 30-Sekunden-Mittel hoch vier. Nur Anzeige: Formkurve und Belastungsverhältnis rechnen weiter mit TRIMP. Nie TSS oder IF nennen, das sind fremde Marken und andere Zahlen.
  - Geplante Werte mit „ca.“ (`planned`) sind aus der Mitte jeder Zone geschätzt (`MID`, Annahme).
  - Höhe steht nur in der Strecke (`g:`), nicht im Verlauf (`t:`), damit sie in privaten Bereichen fehlt.
  - `READABLE` in `index.js`: ab diesem Stand zeigt die App alte Auswertungen weiter, bis die Datei neu gelesen ist.
  - Balken „Einhaltung“: Grenzen 60, 80, 125 und 150 % passend zu `compare`.
- Selbsteinschätzung vom Garmin-Gerät (seit 1.11.1): steht als `rpe` (1 bis 10) und `feel` (1 bis 5) in `h:`, gelesen aus der Originaldatei (Session, Felder 193 und 192). Beides ist in der App einstellbar (`e:`, `feel` seit 1.11.1), die eigene Angabe gilt je Wert immer vor. `feel` wird nur angezeigt. Kraft hat keine gelesene Datei, also auch keine Angabe vom Gerät. Später in Garmin Connect Geändertes steht vermutlich nicht in der Datei.
- Räder (seit 1.11.2): Liste unter `raeder` (`id`, `name`, `kinds`), Auswahl je Fahrt unter `b:` und der Kennung der Einheit (`bike: ''` heißt kein Rad). Ohne Auswahl gilt das Rad zur Aktivitätsart (`bikeKind`), rückwirkend für alle Fahrten. Jede Art gehört zu höchstens einem Rad.
  - Garmins persönliche Schnittstelle gibt die Ausrüstung nicht heraus (28.12.2026 an einer echten Fahrt gesehen), und in der Originaldatei steht sie nicht. `gear` und `gearError` in `h:` sind Reste aus 1.11.1 und werden nicht mehr benutzt.
- Schwimmen (seit 1.12), alle Grenzen sind Annahmen und stehen in `swim.js`. Nur Anzeige, ändert nie den Plan, geht nie an die KI.
  - Bahnen stehen in der Originaldatei in den Nachrichten „length“ (101), die Beckenlänge in der Session (Feld 44). An einer echten Einheit geprüft (28.12.2026). Ohne Bahnen (Freiwasser) zählt das Tempo der Uhr je Minute.
  - Eine neue Serie beginnt nach einer Pause oder mit der Rundentaste. Tempozonen zählen im Becken in Stücken von etwa 100 m, weil einzelne Bahnen zu ungenau sind.
  - Nur „locker oder intensiv“ rechnet mit dem Tempo (`hardSwim`). TRIMP, Formkurve und Belastungsverhältnis bleiben beim Puls.
  - Geplante Serien: nur Hauptteil mit Strecke, Anzahl und Strecke müssen genau passen, sonst keine Aussage. 2 % Spielraum.
  - Technik: Züge je Bahn in zwei Hälften, nur Kraulbahnen mit ähnlichem Tempo. Mehr Züge nie als Beweis für Ermüdung bezeichnen. Nach PubMed wurde der Zug bei 13 Langstreckenschwimmern über 30 Minuten an der Schwelle tendenziell kürzer (PMID 25177189).
  - Die CSS nie als gemessene Grenze bezeichnen: Bei 8 trainierten Schwimmern lag sie über dem Tempo im maximalen Laktat-Gleichgewicht (10.1055/s-2004-821227).
  - Stand 5 der Originaldatei gilt nur fürs Schwimmen (`isRead`), andere Einheiten bleiben bei 4 gültig.
- Wochenrückblick (seit 1.13), alle Grenzen sind Annahmen und stehen in `review.js` (`LIMITS`). Steht als `review` in `GET /v1/summary`, wird nur aus vorhandenen Daten gerechnet und nicht gespeichert, ändert nie den Plan und geht nie an die KI.
  - Fehlt einer geplanten Einheit die Dauer, gibt es für die Sportart und die Summe keinen Vergleich. Jede Zeile hat einen Balken, ohne Plan oder Ziel grau und leer (vom Nutzer so gewünscht, 1.22.1). Ausgesetzte Einheiten zählen nicht. Rad ohne Plan zählt nach Fahrten und Wochenziel.
  - Nachtwerte: Schnitt ab 4 vollständigen Nächten. Schritte ohne heute.
  - Höchstens je zwei Sätze („Gut gelaufen“, „Darauf kannst du achten“). In Tapering, Wettkampf- und Erholungswochen keine Sätze zu 80:20 oder gekürzten Einheiten. Nie zum Nachholen auffordern.
  - Seit 1.31 zeigt die App den Rückblick nicht mehr (Wunsch des Nutzers), `review` wird aber weiter geliefert, weil ältere Versionen der App es lesen.
- Kraft (seit 1.14), Regeln der Athletik-App, alle Grenzen sind Annahmen. Geht nie an die KI.
  - Kein eigener Punkt in der Leiste (Entscheidung des Nutzers): Übersicht mit „Heute geplant“ und „Jetzt trainieren“ (nur Krafteinheit und Quick Session, kein „Planen“), Übungen im Fenster der geplanten Einheit, Auswertung unter Analyse, Bereich Kraft, Einstellungen unter „Mehr“.
  - KI-Coach (seit 1.16): Schickt die App `focus` mit (auch leer), plant die KI die Übungen der Krafteinheiten aus `app/kraft/data.js`. Ohne `focus` (ältere App) legt sie nur Tag und Dauer fest. Solche Übungen haben eine `id` (`isCoached`), Übungen aus KI-Plänen bis 1.13 nicht. Name, Bereich und Art der Angabe kommen immer aus der Datenbank, nie aus der Antwort.
    - Der Wochenplan entsteht ohne den Freitext. Mit Freitext prüft ein zweiter Aufruf (`physioCheck`) nur die Krafteinheiten, ohne Ziel, Tage und Wettkampf. Klappt er nicht, fehlen die Krafteinheiten im Entwurf, nie ungeprüft übernehmen. Ausdauereinheiten berücksichtigen den Text nicht, darauf weist der Entwurf hin.
    - Starke Beschwerden erkennt die KI im Text (`strong_spots`). Was diese Stellen belastet, nimmt dann der Server heraus (`SPOTS` in `coach.js`, Annahme), egal welche Übungen die KI nennt.
    - Neue Übungen: höchstens drei je Prüfung, erst beim Übernehmen mit Häkchen unter `uebungen`, höchstens 60, Kennung `ki_…`, ohne Bild und Studien. In A, B, C und Quick Sessions kommen sie nicht von selbst (`libOnly`), beim Tauschen schon. Immer als „von der KI vorgeschlagen“ zeigen, nie als echte Physiotherapie bezeichnen.
    - Auf Wunsch des Nutzers: Körperstellen antippen unter „Welche Schwerpunkte willst du setzen?“, Beschwerden und Ergänzungen zum Krafttraining (genauer als die Schwerpunkte) in einem gemeinsamen Freitext.
    - Der Freitext steht nur in `entwurf`. Der Grund je Übung (`why`) bleibt im Plan.
  - Der Text „Kraft heute“ unter den Ringen ist auf Wunsch des Nutzers entfernt (1.16). Die Empfehlung steht weiter im Fenster der Krafteinheit.
  - Der Kalender legt Tag und Dauer fest. `assign` in `logic.js` gibt den offenen Krafteinheiten einer Woche der Reihe nach A, B, C; `fit` kürzt auf die Dauer, nach „leichter“ auf etwa zwei Drittel der Sätze. Diese Übungen werden nicht im Plan gespeichert. Pläne mit `exercises` ohne `id` (KI bis 1.13) bleiben, bis der Nutzer umstellt.
  - `unit` an einer Krafteinheit ist die Kennung des erfüllten Plans. Steht er an einem anderen Tag, zieht der Server ihn beim ersten Speichern einmalig um. Beim spontanen Start fragt die App vorher.
  - Quick Sessions unter 25 Minuten (`isShort` in `model.js`) ermüden Muskeln, zählen aber nicht als Krafteinheit und erfüllen keinen Plan.
  - Einheiten liegen wie die einer Trainings-App unter `s:` (`fw-…` aus der App, `ath-…` aus der Athletik-App) mit `rpe`, `note`, `plan`, `quick`. `rpe` steht zusätzlich unter `e:s…`, eine spätere eigene Angabe gilt vor. Mit der Einheit wird auch `e:s…` gelöscht. `log` an einer Einheit im Kalender ist die Nummer der Krafteinheit, auch wenn die Uhr sie aufgezeichnet hat.
  - Phase nach dem nächsten Hauptwettkampf, zwei Wochen danach Übergang, außer der nächste ist in höchstens 8 Wochen. Zahl der Einheiten nach dem Wochenziel, höchstens 3.
  - Muskeln (`muscles` in `logic.js`): Hauptmuskel und große Muskeln voll, Helfer halb, Dehnen nichts.
  - Ohne Netz: `formwerk_kraft_offen` (Einheiten), `formwerk_kraft_setup` (Änderungen), `formwerk_kraft_lauf` (laufendes Training, 48 Stunden). Sie bleiben, wenn die Anmeldung abläuft; beim Abmelden warnt die App.
  - Schwachstellen sind Gesundheitsangaben und freiwillig. Immer der Hinweis „keine Behandlung“.
  - Stufe 2 (seit 1.28), beides unter Analyse, Bereich Kraft, die Tests auch unter „Mehr“, Krafttraining:
    - Fortschritt je Übung (`progress` in `logic.js`): ein Punkt je Tag, schwerstes Gewicht, sonst längste Zeit, sonst meiste Wiederholungen in einem Satz. Wird auf dem Gerät aus `GET /v1/strength` gerechnet, nichts davon wird gespeichert. Mobility und Dehnen fehlen.
    - Athletik-Tests: `tests` unter `kraft`, Schlüssel `plank:2026-03-09`, je Test und Tag ein Wert, 400 Tage. Tests und Richtwerte stehen in `data.js` (Athletik-App). Liegt der letzte Wert unter dem Richtwert, gilt das über `weakSpots` in `plan.js` wie eine Schwachstelle. Nie an die KI, nie als Norm oder Diagnose bezeichnen.
- Aufteilung (seit 1.15, vom Nutzer so gewählt): Übersicht = Morgen-Check, drei Ringe (Erholung, Schlaf, Belastung), Vorschlag, Heute geplant, Jetzt trainieren, Kacheln (Schlaf, HRV, Ruhepuls, Gewicht), Wettkampf. Analyse = „Woche | Ausdauer | Kraft | Erholung“ (`S.stats`), mit dem Wochenrückblick unter „Woche“.
  - Ring Schlaf (seit 1.20, `sleepRing` in `model.js`, vom Nutzer so gewünscht): letzte Nacht in Prozent des Schlafziels, seit 1.33 fest 8 Stunden (`SLEEP_GOAL`, vom Nutzer so gewünscht), ab 90 % grün, ab 75 % gelb. Das Ziel gilt nur für Ring, Fenster „Schlaf“ und Bettzeit. Erholungswert, Anzeichen und Kraft bleiben bei der Gewohnheit (`base.need`), sonst wirkt dauerhaft kurzer Schlaf wie eine akute Verschlechterung. Ring und Kachel öffnen seit 1.23 das Fenster „Schlaf“ (`actions.sleep`), in der Leiste steht Schlaf nicht mehr: Übersicht, Kalender, Analyse, Mehr, der fünfte Platz ist frei. Er ersetzt den Ring Muskeln: Bei täglichem Training stand der fast immer auf Rot. Muskelgruppen nur noch unter Analyse, Bereich Kraft, nicht wieder in die Übersicht nehmen.
  - Ring Erholung (seit 1.34, `recoveryNow` in `model.js`, vom Nutzer so gewünscht): Wert vom Morgen (HRV, Ruhepuls, Schlaf), nur gemachtes Training senkt ihn, blass = Morgen. Abzug in Prozent = 0,4 × Belastung des heutigen Trainings ohne Schritte, höchstens 40 % (Annahme). Die Body Battery (1.26 bis 1.33) fand der Nutzer dafür unpassend, nicht wieder einbauen. Nur Anzeige (`recovery.now`), `recovery.score` bleibt der Morgenwert für Grenze, Bereich, Vorschläge, Verlauf und Trainings-App.
  - Formkurve (seit 1.33.1): Fitness und Ermüdung starten beim Schnitt der ersten 28 Datentage, nie bei null. Die Übersicht lädt nur 125 Tage, von null aus stiege die Fitness auch bei gleichem Training monatelang.
  - Kraft-Empfehlung (`recommend`, seit 1.33.1) kennt die Stufe der Anzeichen (zwei: höchstens „Kraft leicht“, drei: Pause) und den nächsten A- oder B-Wettkampf (vier Tage davor und am Tag selbst Pause, Annahme). Sie darf dem „Vorschlag für heute“ nie widersprechen.
  - Rät sie von einer Steigerung ab, schlägt auch die Übung kein höheres Gewicht vor (`steady` in `kraft.js`, `hold` in `logic.js`). Liegen alle Sätze mindestens 3 Wiederholungen unter dem heutigen Ziel, schätzt `suggestion` ein leichteres Gewicht nach Epley, zum Beispiel beim Wechsel von Fünfern auf zwölf.
  - Teilnacht: Mit eigener Schlafangabe zählt diese, sonst nichts. Texte und Zielvergleich im Fenster „Schlaf“ folgen `ring`, nie der unvollständigen Nacht.
  - Kraft-Pause wegen müder Muskeln (seit 1.20): nur durch Krafttraining (App oder Uhr) und Morgen-Check (`strained`), nie durch Ausdauertraining.
  - Ring Belastung: 0 bis 100, Bogen außen = Bereich für heute, ohne Erholungswert Strich = Grenze, blass = mit offenem Plan.
  - Lange Einheiten: je eine Kurve für Rad und Laufen, höchstens 12 Einheiten je Sportart (`longOnes`), darunter dieselben Werte als Liste.
- Belastungssteuerung (seit 1.15, mit einem Sportwissenschaftler-Agenten überarbeitet in 1.21), alle Grenzen sind Annahmen und stehen in `load.js` (`LIMITS`). Steht als `load.guide` (mit `week`) in `GET /v1/summary`, wird nicht gespeichert, geht nie an die KI.
  - **Entscheidung des Nutzers (1.22): Nur der Körper steuert**, also Erholungswert, Morgen-Check mit Anzeichen und Krankmeldung. Trainingsmenge (Woche, Pause, ATL, CTL, TSB) senkt weder Grenze noch Bereich und löst keine Vorschläge aus. Anlass: Nach einer vollen Woche stand die Grenze trotz Erholung 91 auf dem kleinsten Wert.
  - Grenze für heute (`dayLimit`): 1,1 × härtester der letzten 30 Tage; rot: leichtestes Viertel der Trainingstage; zwei Anzeichen: halber üblicher Trainingstag, drei: 40 TRIMP, krank oder starke Schmerzen: 0, zwei Tage nach einer Krankmeldung: 90. Ab 28 Tagen Daten und 4 Trainingstagen, nicht am Wettkampftag.
  - Bereich (`rangeOf`, Vorbild WHOOP): Grün: Median bis Grenze, Gelb: mittlere Hälfte, Rot: bis zur Grenze. Gelb senkt die Grenze nicht, sonst käme ständig ein Vorschlag, liegt der Plan darüber, gibt es nur einen Satz (`above`). Nie ein Soll. Ohne Erholungswert bleibt der Strich an der Grenze.
  - Nur zum Vergleich (`load.guide.week`, Fenster „Belastung“): übliche Woche (`usualWeek`, Schnitt der drei stärksten der letzten vier ganzen Wochen), Rahmen 1,2 × davon (`weekFrame`), nach mindestens 7 Tagen Pause (`lastBreak`) 60/80/100 %, ab 14 Tagen 50/65/80/100, ab 28 Tagen 40/55/70/85. Nach einer Pause steht dazu ein Satz unter den Ringen. Vorschläge für die nächsten Tage gab es nur in 1.21.
  - Schätzung: Minuten × Zone, ausgeglichen mit eigenen Einheiten (0,7 bis 1,3). Erst über 110 % der Grenze ein Vorschlag für die größte Einheit von heute (`overload`). Zu lange Läufe sind nur ein Hinweis. Geändert wird nur nach einem Tipp über `POST /v1/adapt`. Nie mehr Training vorschlagen.
  - Zwei intensive Tage hintereinander (`hardPlan`, `hardDone`) nur als Hinweis im Fenster „Belastung“ und im Entwurf, nie als Vorschlag. Lange Einheiten zählen bewusst nicht als intensiv, sonst stünde der Hinweis an jedem Wochenende.
  - KI-Entwurf: `draftLoad` prüft ihn auf dem Server, nur Hinweise, nichts davon geht an die KI.
  - Viel Belastung ist kein Anzeichen für schlechte Erholung mehr (`badSigns` hat drei). Nicht einbauen: 10-%-Wochenregel, EWMA, Ampel für Monotonie, sie stünden bei täglichem Training ständig an oder sind nicht belegt.
  - Nach PubMed: Steuern nach dem Belastungsverhältnis senkte Beschwerden bei 482 Nachwuchsfußballern nicht (10.1136/bjsports-2020-103003), Kritik am Verhältnis (10.1123/ijspp.2019-0864); Rechenmodelle für Ermüdung haben deutliche Schwächen (10.1038/s41598-025-88153-7); Erkrankungen häuften sich bei 25 Sportlern über der persönlichen Schwelle (10.1097/00005768-199807000-00023); Läufe über 110 % des längsten der letzten 30 Tage: mehr Überlastungsverletzungen bei 5.205 Läufern (10.1136/bjsports-2024-109380), dazu nur ein Hinweis.
  - Ebenso: höheres Wochenverhältnis ging bei denselben 5.205 Läufern nicht mit mehr Verletzungen einher; 10-%-Aufbau ohne Wirkung bei 532 Laufanfängern (10.1177/0363546507307505); große Wochenschwankungen bei 10 Triathleten üblich (10.3390/sports12090261); HRV nach hochintensivem Training mindestens 48 Stunden, nach lockerem bis 24 (10.1007/s40279-013-0083-4). Kein geprüfter Stufenplan für den Wiedereinstieg und kein Wochenrahmen für Freizeit-Triathleten gefunden.
  - Nie behaupten, Grenze oder Rahmen schützten vor Verletzungen oder seien gemessen, die App erkenne „Überlastung“ oder nach Krankheit sei Training „freigegeben“.
- Logo (seit 1.18.4): Triaholic-Schriftzug aus der Athletik-App als `LOGO` in `app.js`, mit „Coach“ dahinter (`BRAND`), oben auf jeder Seite, auf breiten Bildschirmen in der Leiste links. App-Symbol (seit 1.19.1, vom Nutzer so gewählt): zweizeiliges Triaholic-Logo in Weiß mit „Coach“ in Blau (`icon-180/192/512.png`). Im Browser-Tab und auf der Anmeldeseite nur das [A] (`icon.svg`), weil die Schrift dort zu klein wäre.
- Koppeltraining ist Sportart `multi` mit `steps`. Rad und Laufen vom selben Tag erfüllen es zusammen.
- Nach „Alles löschen“ steht `meta.paused`, bis `POST /v1/refetch` kommt.

- Fortschritt (seit 1.29 als „Langzeit“, seit 1.30 so, vom Nutzer nach einem Bildschirmfoto gewünscht), seit 1.31 erster Reiter der Analyse anstelle von „Woche“ (interner Schlüssel weiter `week`): Woche, Monat, drei Monate, Jahr oder eigener Zeitraum (höchstens zwei Jahre), Pfeile zum Blättern, gestapelte Balken je Sportart nach Zeit, Belastung oder Distanz, Sportarten zum Antippen, darunter Erholung im Schnitt.
  - `GET /v1/progress`, bei jedem Öffnen neu gerechnet, wird nirgends gespeichert und geht nie an die KI.
  - Verglichen wird mit dem Zeitraum davor, bei einem laufenden nur bis zum selben Tag, und nur, wenn es dafür schon Daten von Garmin gibt. Der erste Abruf reicht 120 Tage zurück.
  - Krafteinheiten werden nach 400 Tagen gelöscht: Reicht der Vergleich weiter zurück, fehlen dort Kraft und Summe. Belastung ist TRIMP wie in der Formkurve, ohne Schritte.
  - Ein Schnitt für Schlaf, HRV und Ruhepuls braucht 4 Nächte je Woche und 10 je Monat (Annahme), nur zum Teil gemessene zählen nicht. Veränderungen stehen ohne Farbe und ohne Urteil da.
- Ältere Daten von Garmin (seit 1.30), unten im Reiter „Fortschritt“: nur auf Knopfdruck, höchstens drei volle Kalenderjahre zurück, dauerhaft gespeichert. Nur HRV, Ruhepuls, Schlaf, Zeiten ohne Messung und Aktivitäten, keine Originaldateien.
  - `GET` und `POST /v1/older`, Stand unter `aelter`. Vier Wochen je Wecker, alle 20 Sekunden, von neu nach alt. Vorhandene Tage werden nie überschrieben. Bremst Garmin, geht es nach einer Stunde von selbst weiter, lehnt Garmin den Schlüssel ab, hält es an.
  - Ein Wecker für Originaldateien und ältere Daten: `loadFiles` und `loadOlder` geben zurück, wann es weitergeht, `alarm()` stellt den früheren Zeitpunkt.
  - „Alle Daten neu laden“ liest nur die letzten 120 Tage neu, ältere bleiben, wie sie sind.
  - Darunter steht „Locker und intensiv“ (`weekCard` aus `app.js`), ohne Netz als Einziges.
- Übernahme aus TrainingPeaks (seit 1.31), Mehr, Daten: `app/tpimport.js` liest `workouts.csv` und `metrics.csv` (auch im ZIP, mehrere Dateien) nur auf dem Gerät und schickt nur gezeigte Werte an `POST /v1/import`. Beschreibungen und Kommentare nie.
  - Gespeichert unter `m:` (Körperwerte je Tag) und `n:` (Einheiten je Tag), getrennt von Garmin und getrennt löschbar. `overlay` in `src/imported.js`: Garmin und eigene Eingaben gewinnen, eine Einheit zählt nur, wenn es an dem Tag in der Sportart sonst keine gibt.
  - Nur der Fortschritt liest sie. Erholung, Belastungssteuerung, Formkurve und KI nie.
  - Der Aufbau der Dateien stammt aus öffentlichen Quellen, nicht aus einer Datei des Nutzers. Unbekannte Werte nennt die Vorschau, geraten wird nie.

## Noch nicht gebaut, Aufbau dafür offen halten
Mitteilungen (Web-Push), 3D-Muskelfigur, Supplement-Liste, feste Sportzeiten, Lernen der Ermüdung aus dem Morgen-Check, verschiebbare Kacheln.
