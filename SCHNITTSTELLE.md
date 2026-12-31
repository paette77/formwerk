# Schnittstelle

So schließt man eine Trainings-App an Formwerk an. Adresse des Servers: `https://HIER-SERVER-ADRESSE-EINTRAGEN`

Jede Anfrage unter `/v1/` braucht diese Kopfzeile:

```
Authorization: Bearer <APP_PASSWORD>
```

Die App selbst nutzt unter der Server-Adresse stattdessen ein geschütztes Cookie (`POST /v1/login`, `/v1/logout`, `/v1/logout-all`). Das ist nur für die App gedacht. Nach zehn verschiedenen falschen Passwörtern innerhalb einer Stunde ist die Anmeldung 15 Minuten gesperrt (Fehler `locked`, Status 429).

Antworten sind JSON. Fehler sehen so aus: `{"error": "auth", "message": "Das Passwort stimmt nicht."}`.
Aus dem Browser ist nur die Adresse in `ALLOWED_ORIGIN` erlaubt. Liegt die Trainings-App auf derselben Adresse (gleiches GitHub-Konto), geht es ohne Änderung.

| Anfrage | Zweck |
|---|---|
| `GET /v1/ping` | Verbindungstest: Version, Garmin-Schlüssel vorhanden, letzter Abruf, Speicherort |
| `GET /v1/summary[?force=1]` | alles für die App |
| `GET /v1/weeks?before=2025-12-15` | acht ältere Kalenderwochen vor diesem Montag: `weeks` wie `calendar` in der Übersicht, `more` = davor gibt es noch etwas |
| `GET /v1/today` | kleine Fassung für andere Apps: Erholung, Empfehlung, Muskelgruppen |
| `POST /v1/sessions` | Krafteinheiten schicken, ändern, löschen |
| `GET /v1/checkin[?date=]`, `POST /v1/checkin` | Morgen-Check |
| `POST /v1/rating` | Anstrengung einer trainierten Einheit, `{"id": "g123", "rpe": 6, "feel": 4}` (`rpe` 1 bis 10, `feel` 1 sehr schwach bis 5 sehr stark, eines genügt); `"rpe": null` allein löscht beides |
| `GET /v1/unit?id=g123&date=2026-03-09[&plan=]` | trainierte Einheit im Detail: Kurven, Runden, Zonen, Bestwerte, Belastung, Intervalle, Pulsanstieg, Bahnen und Serien beim Schwimmen, Strecke ohne private Bereiche |
| `POST /v1/bikes` | Rad anlegen oder ändern: `name`, `kinds` (`road`, `gravel`, `mtb`, `indoor`), zum Ändern `id`; `delete` (Kennung) löscht |
| `POST /v1/unit-bike` | Rad einer Fahrt: `id` der Einheit, `bike` (Kennung, `""` = keins, `null` = automatisch) |
| `POST /v1/privacy` | Strecken: `on`, `ends` (0, 200, 400, 800, 1200, 1600 m), `add` (`name`, `lat`, `lon`, `r`), `remove` (Kennung) |
| `GET /v1/weight`, `POST /v1/weight` | Gewicht, `{"date": "2026-03-09", "kg": 80.5}`; `"kg": null` löscht |
| `GET /v1/settings`, `PUT /v1/settings` | Ziele: `strengthGoal`, `rideGoal`, `stepGoal` |
| `POST /v1/refetch` | Garmin komplett neu laden |
| `GET /v1/raw?days=7` | Rohdaten und was daraus gelesen wurde |
| `GET /v1/export` | alle gespeicherten Daten, ohne Zugänge |
| `POST /v1/delete-all` | alles löschen, `{"confirm": "ALLES LÖSCHEN"}` |

## Krafteinheiten schicken

`POST /v1/sessions` (erfundenes Beispiel):

```json
{
  "sessions": [
    {
      "id": "2026-03-09-a",
      "date": "2026-03-09",
      "start": 1773075600000,
      "end": 1773079200000,
      "name": "Oberkörper",
      "sig": "v1",
      "exercises": [
        {
          "id": "bankdruecken",
          "name": "Bankdrücken",
          "muscles": { "primary": ["chest"], "secondary": ["triceps", "fdelt"] },
          "sets": [
            { "reps": 8, "kg": 60, "sec": null, "rir": 2 },
            { "reps": 7, "kg": 60, "sec": null, "rir": 1 }
          ]
        }
      ]
    }
  ],
  "deleted": ["2026-03-02-a"]
}
```

Antwort:

```json
{ "ok": true, "saved": 1, "rejected": [], "have": { "2026-03-09-a": "v1" } }
```

- `id`: bleibt für immer gleich. Buchstaben, Ziffern und `. _ : -`, höchstens 64 Zeichen. Die gleiche `id` ersetzt die alte Einheit.
- `sig`: beliebige Kennung des Inhalts. Ändert sich die Einheit, ändert die Trainings-App auch `sig`.
- `have`: alle Einheiten der letzten 60 Tage. So schickt die Trainings-App nur, was fehlt oder eine andere `sig` hat.
- `start`, `end`: Millisekunden seit 1970 (UTC). `date`: Tag in Ortszeit.
- `rir`: Wiederholungen, die noch möglich gewesen wären. Unbekannt = `null`.
- Höchstens 200 Einheiten je Anfrage. Einheiten in der Zukunft oder älter als 400 Tage stehen in `rejected`.

Muskeln: `chest`, `lats`, `upperback`, `lowback`, `fdelt`, `sdelt`, `rdelt`, `biceps`, `triceps`, `forearms`, `abs`, `obliques`, `quads`, `hams`, `glutes`, `calves`. Unbekannte Namen werden weggelassen.

## Morgen-Check schicken

```json
{ "date": "2026-03-09", "sore": { "brust": 2 }, "pain": { "knie": 3 }, "feel": 2, "alc": false, "stress": false, "sick": false, "sleepEst": { "h": 7.5, "q": "gut" } }
```

`sore`: `brust`, `lat`, `trapez`, `schultern`, `bizeps`, `trizeps`, `griff`, `rumpf`, `vorn`, `hinten`, `waden` (1–5). `pain`: `schulter`, `ellbogen`, `knie`, `ruecken`, `sonstiges` (1–5). `feel`: 1 schlapp, 2 normal, 3 fit. `sleepEst` ist freiwillig, `q` ist `schlecht`, `okay` oder `gut`.
