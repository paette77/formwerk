# TRI[A]HOLIC365 Coach einrichten

Dauer: etwa 45 Minuten. Du brauchst dein iPhone, deine Garmin-Uhr und **einmal kurz den PC**, um die Dateien hochzuladen. Alles andere geht am iPhone in Safari.

Die Seiten von GitHub, Cloudflare und Garmin sind teils englisch und ändern sich manchmal. Heißt ein Knopf etwas anders, nimm den, der am besten passt.

**Zwei Geheimnisse, die nur dir gehören:** der Garmin-Schlüssel und das App-Passwort. Schreib sie nie in einen Chat, eine E-Mail oder zu GitHub. Am besten speicherst du sie in der Passwörter-App des iPhones.

## 1. Dateien zu GitHub hochladen (am PC)

GitHub bewahrt den Programmcode auf. Cloudflare holt ihn sich von dort.

1. Erstelle ein Konto auf `github.com`. Dein Benutzername wird Teil der App-Adresse.
2. Tippe auf **New repository**. Name: `formwerk`. Wähle **Public** (nötig für die kostenlose App-Seite) und dann **Create repository**.
3. Klicke auf **uploading an existing file**.
4. Ziehe aus dem Projektordner hinein: die Ordner `app`, `docs`, `worker` und die Dateien `CLAUDE.md`, `EINRICHTEN.md`, `SCHNITTSTELLE.md`, `.gitignore`. Die Datei `NACHBAU-PROMPT.md` brauchst du nicht.
5. Klicke unten auf **Commit changes**.

Der Code ist damit öffentlich sichtbar. Das ist in Ordnung: Es stehen keine Gesundheitsdaten und keine Geheimnisse darin.

## 2. Platzhalter (schon erledigt)

Die App-Adresse und der Datenschutzhinweis sind bereits ausgefüllt. Hier ist nichts zu tun. Ab Schritt 3 geht es am iPhone weiter.

## 3. Garmin-Schlüssel erstellen

1. Öffne `connect.garmin.com/app/settings/personalApiToken` und melde dich an.
2. Erstelle einen Schlüssel mit der **längsten Gültigkeit**.
3. Kopiere ihn sofort in deine Passwörter-App. Garmin zeigt ihn nur dieses eine Mal.

Trägt jemand anderes die Uhr, sollte diese Person die Schritte 3 und 5 selbst machen.

## 4. Server bei Cloudflare anlegen

1. Erstelle ein kostenloses Konto auf `dash.cloudflare.com`.
2. Öffne **Workers & Pages**, dann **Create** und **Import a repository**.
3. Verbinde GitHub und erlaube den Zugriff **nur** auf `formwerk`.
4. Trage ein:
   - Name: `formwerk` (genau so)
   - Build command: leer lassen
   - Deploy command: `npx wrangler deploy`
   - Root directory: `worker` (steht oft unter „Advanced settings“)
5. Tippe auf **Deploy** und warte, bis es fertig ist.
6. Notiere die Server-Adresse. Sie sieht so aus: `formwerk.dein-name.workers.dev`.

## 5. Die zwei Geheimnisse eintragen

Öffne bei Cloudflare den Worker `formwerk`, dann **Settings** und **Variables and Secrets**. Lege zwei Einträge an, beide mit Typ **Secret**:

| Name | Wert |
|---|---|
| `GARMIN_API_KEY` | der Garmin-Schlüssel |
| `APP_PASSWORD` | ein neues, langes Passwort (mindestens 16 Zeichen, am besten von der Passwörter-App vorgeschlagen) |

Speichere mit **Deploy**.

## 6. Testseite prüfen

1. Öffne deine Server-Adresse mit `/test` am Ende in Safari.
2. Gib das App-Passwort ein und tippe auf **7 Tage laden**.
3. Vergleiche die Tabelle mit Garmin Connect: Stimmen HRV, Ruhepuls und Schlaf?

Steht irgendwo ein Strich, obwohl Garmin Connect einen Wert zeigt, oder ist ein Abruf rot? Dann sag Claude, welcher Wert fehlt, und schick nur die **Feldnamen** aus den Rohdaten, zum Beispiel `lastNightAvg`. Die Zahlen sind Gesundheitsdaten und werden dafür nicht gebraucht.

## 7. App auf den Home-Bildschirm

1. Öffne deine Server-Adresse in **Safari**, zum Beispiel `https://formwerk.dein-name.workers.dev`.
2. Tippe auf das Teilen-Symbol und auf **Zum Home-Bildschirm**.
3. Öffne die App **über das neue Symbol** und melde dich erst dort mit dem App-Passwort an.
4. Beim ersten Mal lädt der Server 120 Tage. Das kann bis zu einer Minute dauern.
5. Sieh unter **Mehr**, Abschnitt „Datenschutz“ nach. Dort muss stehen: **Speicherort der Datenbank: EU**.

Das Passwort wird nicht gespeichert. Du bleibst angemeldet, solange du die App mindestens alle 60 Tage öffnest, höchstens ein Jahr.

## Umzug von der GitHub-Adresse (ab Version 1.6.1)

Früher lief die App unter `https://dein-github-name.github.io/formwerk/`. Dort liegt das Passwort lesbar im Browser. So wechselst du:

1. Richte die App wie in Schritt 7 unter der Server-Adresse ein. Deine Daten sind sofort da, denn sie liegen auf dem Server.
2. Öffne die alte App, dann **Mehr** und **Von diesem Gerät trennen**. Lösche danach das alte Symbol.
3. Wiederhole das auf jedem Gerät.
4. Ändere zum Schluss bei Cloudflare das `APP_PASSWORD` (Schritt 5). Danach meldest du dich überall einmal neu an. Eine verbundene Trainings-App braucht ebenfalls das neue Passwort.

## Wenn etwas nicht klappt

| Du siehst | Das hilft |
|---|---|
| „Keine Verbindung zum Server“ | Adresse prüfen. Meist ist der Platzhalter in `worker/wrangler.jsonc` noch da oder hat ein `/` zu viel. Nach einer Änderung baut Cloudflare den Server von selbst neu. |
| „Auf dem Server fehlt das Passwort“ | Schritt 5 wiederholen, Name genau `APP_PASSWORD`. |
| „Garmin-Schlüssel ist abgelaufen“ | Neuen Schlüssel erstellen (Schritt 3), bei Cloudflare ersetzen (Schritt 5), dann „Mehr“, „Garmin und Server“, „Garmin neu laden“. |
| „Zu viele falsche Passwörter“ | 15 Minuten warten. Bereits angemeldete Geräte sind nicht betroffen. |
| „Warte auf die Nacht“ | Garmin Connect kurz öffnen, bis die Uhr übertragen hat. Dann in der App nach unten ziehen. |
| „Basis wird aufgebaut“ | Normal, bis 5 Nächte da sind. Bis 14 Nächte steht „vorläufig“ dabei. |

## KI-Trainingsplan (freiwillig, kostet Geld)

Nur nötig, wenn die KI dir Wochenpläne erstellen soll. Grob 10 bis 30 US-Cent je Entwurf, mit Text unter „Weitere Infos zum Krafttraining“ etwas mehr (geschätzt). Unter „Mehr“ bei „KI-Kosten“ siehst du die ungefähren Kosten des Monats und kannst eine Grenze setzen.

Der Plan bis zum Rennen entsteht in Blöcken von vier Wochen. Schaltest du „Automatisch weiterplanen“ ein, kommt der nächste Block eine Woche vor dem Ende, zum halben Preis und erst als Vorschlag.

1. Öffne **platform.claude.com** und lege ein Konto an. Es ist getrennt von einem Konto bei claude.ai.
2. Lade unter **Billing** ein kleines Guthaben auf, zum Beispiel 5 US-Dollar. Schalte automatisches Aufladen nicht ein, dann kann nie mehr als das Guthaben weg sein.
3. Erstelle unter **API keys** einen Schlüssel und kopiere ihn.
4. Öffne **dash.cloudflare.com**, deinen Worker **formwerk**, **Einstellungen**, **Variablen und Geheimnisse**.
5. Füge **ANTHROPIC_API_KEY** als **Secret** hinzu und speichere.
6. In der App: **Kalender**, dann **KI-Coach**.

Den Schlüssel gibst du nie weiter und schreibst ihn in keinen Chat.

## Mitteilungen (freiwillig, ab Version 1.37)

1. Auf dem iPhone muss die App auf dem Home-Bildschirm liegen (Schritt 7), mindestens mit iOS 16.4. Öffne sie über das Symbol.
2. Tippe auf **Mehr**, dann **Mitteilungen**, und wähle aus, was du möchtest.
3. Tippe auf **Zustimmen und einschalten** und erlaube die Mitteilungen.
4. Mit **Probe senden** siehst du gleich, ob es klappt.

Das gilt je Gerät. Nach dem Abmelden schaltest du sie neu ein.

## Andere einladen

Bis alles hier erledigt ist, kann niemand außer dir ein Konto bekommen. Die App zeigt den Stand unter „Mehr“, „Einladungen“.

1. **Domain:** Sie muss bei Cloudflare liegen und dort für den E-Mail-Versand („Email Sending“) freigegeben sein. Danach wird der Versand in `worker/wrangler.jsonc` eingeschaltet.
2. **Impressum:** Öffne **dash.cloudflare.com**, deinen Worker „formwerk“, „Einstellungen“, „Variablen und Geheimnisse“. Lege drei Einträge als Secret an. Sie stehen dann öffentlich in der App, aber nicht im Repository.
   - `BETREIBER_NAME`: dein Vor- und Nachname
   - `BETREIBER_ANSCHRIFT`: Straße und Hausnummer, Postleitzahl und Ort, mit Komma getrennt
   - `BETREIBER_MAIL`: eine E-Mail-Adresse, die du regelmäßig liest
3. **Verträge:** Schließe mit Cloudflare und Anthropic je einen Vertrag zur Auftragsverarbeitung ab.
4. **Prüfen lassen:** Lass Impressum, Datenschutzhinweis und Einwilligung rechtlich prüfen, bevor du Fremde einlädst. Es geht um Gesundheitsdaten.

Danach lädst du unter „Mehr“, „Einladungen“ Personen per E-Mail ein. Dort vergibst du auch Plus (KI-Coach) und legst fest, was die KI für alle Eingeladenen zusammen im Monat höchstens kosten darf. Lade bei Anthropic zusätzlich nur Guthaben ohne automatisches Aufladen auf. Mehr als das kann dann nie weg sein.

## Datenschutz

- **Mitnehmen:** „Mehr“, dann „Daten exportieren“. Die Datei enthält Gesundheitsdaten, bewahre sie sicher auf.
- **Löschen:** „Mehr“, dann „Alles löschen“. Das leert die Datenbank und dieses Gerät. Alle Geräte werden dabei abgemeldet. Dort verschwinden die Werte, sobald die App mit Internet geöffnet wird.
- **Ganz aufhören:** nach dem Löschen auch den Garmin-Schlüssel bei Garmin entfernen und den Worker bei Cloudflare löschen.
- Cloudflare kann technische Sicherungen noch bis zu 30 Tage aufbewahren.
- **Gerät verloren:** „Mehr“, „Garmin und Server“, dann „Alle Geräte abmelden“. Ändere danach `APP_PASSWORD` bei Cloudflare.
- **Anmelden mit E-Mail-Adresse:** „Mehr“, „Konto und Anmeldung“. Dort hinterlegst du deine Adresse und ein eigenes Passwort. Das `APP_PASSWORD` gilt weiter, auch wenn du dein eigenes Passwort vergisst.
- Nutzt du noch die alte GitHub-Adresse: Andere Seiten unter demselben GitHub-Konto können dort technisch auf den Gerätespeicher der App zugreifen. Wechsle deshalb zur Server-Adresse.
