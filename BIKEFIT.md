# BikeFit Lab: Plan, Messung und Grenzen

„Mehr“ → „BikeFit Lab“, seit 1.41. Ziel ist ein eigenes, belegtes System zur Sitzposition. Dieses Dokument sagt, was gebaut ist, wie gemessen wird, wie genau es ist und was fehlt.

## Phase 1 (gebaut)
- Rad aus „Meine Räder“ (Typ wird aus Name und Art vorgeschlagen, änderbar), Radtyp, Griffposition, Anstrengung.
- Anleitung zum Filmen, Video aufnehmen oder auswählen, Abschnitt von 5, 10 oder 20 Sekunden, Foto als Ergänzung ohne Bewertung.
- Gelenkerkennung auf dem Gerät, Gelenkpunkte prüfen und verschieben (alle Bilder oder nur eines), linke oder rechte Seite.
- Video mit Skelett, Zeitlupe, Bild für Bild, aktueller Winkel, je Winkel kleinster und größter Wert, Schnitt, Umfang, Verlauf über eine Umdrehung und über das Video, Messqualität mit Hinweisen, Quellen.

## Phase 2 (gebaut, seit 1.42)
- Winkel im Bild in Pink (Skelett hellblau), alle zuverlässigen gleichzeitig oder nur der gewählte.
- Fahrziel Komfort, Ausgewogen, Wettkampf: ändert nur Vorschläge, nie Winkel oder die Farbe beim Knie. Einen eigenen Kniebereich je Ziel gibt keine Studie her.
- Vorschläge mit Rangfolge (`advise`), nur nach geprüften Punkten und ausreichender Messung, immer mit Quelle.
- Radmaße: von Hand oder aus dem Video über den Radstand (`measure`), je Rad gespeichert.
- Beweglichkeit: Beinstreckung im Liegen aus einem Foto (drei Punkte von Hand, ohne KI), Finger zum Boden, dazu Beinlänge. Ohne Normwerte, nur eigener Verlauf.
- Speichern nach Zustimmung, Verlauf, Vorher und Nachher, Löschen einzeln oder ganz.

### Regeln der Vorschläge
| Fall | Vorschlag | Beleg |
|---|---|---|
| Knie höchstens 8° neben dem Bereich | erst zweites Video, dann Sattel | Swart und Holliday 2019, Messfehler: Annahme |
| Knie weiter daneben oder zweimal gleich | Sattel höher oder tiefer, höchstens 5 mm auf einmal (Annahme) | Swart und Holliday 2019 |
| Komfort, Oberkörper klar unter 45° | Lenker höher, in der Aeroposition nur als Hinweis | Priego Quesada 2017, 20 Radfahrer |
| Wettkampf | nur Hinweis: Aeroposition testen | Fintelman 2014 |
| Sattelversatz, Kurbel, Schuhplatten | nie | Husband 2024: keine klaren Empfehlungen |

Die Millimeter zum Rand des Bereichs sind aus Ober- und Unterschenkel im Bild gerechnet, bei unverändertem Fuß (Annahme), und erscheinen nur nach dem Ausmessen im Bild. Beweglichkeit und Lenkerhöhe hängen bei 50 trainierten Männern zusammen (10.1016/j.smhs.2021.02.007), eine Grenze lässt sich daraus nicht ableiten.

Radmaße aus dem Bild: An gerechneten Punkten genau. In einem echten Video kamen mit angenommenem Radstand plausible Werte heraus, mit dem Maßband verglichen wurde nichts. Die Angabe „1 bis 2 cm“ ist eine Annahme.

## Aufbau
| Datei in `app/bikefit/` | Aufgabe |
|---|---|
| `motion.js` | reine Rechenregeln: Winkel, Glättung, Kurbelstellung, Umdrehungen, Messqualität |
| `pose.js` | MediaPipe laden und Gelenke finden |
| `refs.js` | Orientierungsbereiche, Einordnung, Quellen |
| `advice.js` | reine Rechenregeln: Vorschläge, Vergleich, Maße aus dem Bild |
| `log.js` | Verlauf, Radmaße, Beweglichkeit, Zustimmung, Verbindung zum Server (`worker/src/bikefit.js`) |
| `lab.js`, `bikefit.css` | Oberfläche |
| `vendor/` | MediaPipe Tasks Vision 0.10.35 und Pose Landmarker „full“ von Google, Apache 2.0, unverändert bis auf den Dateinamen und den entfernten Verweis auf die Quellkarte |

Ablauf: Video gebremst abspielen (Ersatzweg: von Bild zu Bild springen) → 33 Punkte je Bild → in echte Bildpunkte umrechnen → vertauschte Beine und Ausreißer erkennen → glätten ohne Verzögerung → Winkel → Kurbelstellung aus der Fußbahn → Werte je Umdrehung → Mittel und Schwankung. Lücken bleiben leer und werden nie aufgefüllt.

## Definition der Winkel
| Winkel | Definition | Art |
|---|---|---|
| Knie | innen, Hüfte – Knie – Knöchel, 180° = gestreckt. Beugung = 180° minus Wert | dynamisch |
| Hüfte | innen, Schulter – Hüfte – Knie. Kleinster Wert = Hüftöffnung | dynamisch |
| Oberkörper | Linie Hüfte – Schulter gegen die Waagerechte | dynamisch |
| Schulter | innen, Hüfte – Schulter – Ellenbogen | dynamisch |
| Ellenbogen | innen, Schulter – Ellenbogen – Handgelenk | dynamisch |
| Sprunggelenk | innen, Knie – Knöchel – Fußspitze | dynamisch, unzuverlässig |
| Fuß | Linie Ferse – Fußspitze gegen die Waagerechte, positiv = Spitze unten | dynamisch, unzuverlässig |

Kurbel: 0° oben, 90° vorn, 180° unten. Ein Foto liefert nur statische Werte.

## Bewertung
Farbe bekommt nur die Kniebeugung am unteren Punkt, nach der Übersicht von Swart und Holliday 2019 ([DOI](https://doi.org/10.1249/JSR.0000000000000665)): 33 bis 43° bei lockerem, 30 bis 40° bei hartem Fahren, unbekannt 30 bis 43°. Grün: im Bereich. Gelb: höchstens 8° daneben (etwa der Messfehler, Annahme). Rot: mehr. Grau: Messung zu schlecht oder Punkte nicht geprüft. Für die anderen Gelenke fehlen laut derselben Übersicht Werte aus dem Treten. Alle Quellen stehen in `refs.js` und in der App.

## Gemessene Genauigkeit (31.12.2026)
Verglichen mit von Hand markierten Punkten in 480 Bildern von 20 Fahrern (öffentlicher Datensatz, nicht im Repository). Handmarkierung ist selbst nicht exakt. Es sind je Fahrer nur 24 Bilder, also höchstens etwa eine Umdrehung.

| Winkel | mittlerer Fehler ungeprüft | nach Korrektur eines Bildes |
|---|---|---|
| Knie | 9,6° (8,5° zu gestreckt) | 4,0° |
| Hüfte | 5,2° | 3,0° |
| Oberkörper | 3,5° | 2,6° |
| Schulter | 4,6° | 3,2° |
| Ellenbogen | 6,5° | 6,4° (nicht korrigiert) |
| Sprunggelenk | 17,8° | 7,8° |

Die Korrektur kam aus derselben Handmarkierung, im Alltag hängt sie davon ab, wie gut man die Punkte trifft. Einzelne Fahrer lagen auch danach bei der größten Streckung über 10° daneben.

Zwei echte Videos (derselbe Fahrer, 30 Bilder je Sekunde), ohne Korrektur, Vergleich mit einem fremden Programm (auch nur eine Schätzung):

| | Video 1 App | fremd | Video 2 App | fremd |
|---|---|---|---|---|
| Trittfrequenz | 64 | 67 | 61 | 62 |
| Kniebeugung unten | 43° | 40° | 36° | 27° |
| kleinste Kniebeugung | 37° | – | 27° | – |
| Oberkörper | 44° | 45° | 44° | 44° |

Am Bild geprüft: „unten“ liegt in diesen Videos 10 bis 15° Kurbelwinkel zu spät, das macht am Knie etwa 3° mehr Beugung aus. Beim zweiten Video erklärt das den Unterschied nur zum Teil, wie das fremde Programm „unten“ bestimmt, ist nicht bekannt.

## Grenzen
- Eine Kamera von der Seite: kein Knie nach innen oder außen, kein Vergleich links und rechts, kein Becken, kein Rücken oder Nacken.
- Die Kurbel wird als gleichmäßig drehend angenommen. Zeitlupenvideos ergeben eine falsche Trittfrequenz und meist keine Auswertung.
- Geprüft wurde nur in Chromium. Safari auf iPhone und iPad ist nicht geprüft, nötig ist mindestens iOS 16.4.
- Erkennung unter Aeroposition: nur wenige Fahrer im Datensatz, keine eigene Aussage zur Genauigkeit.

## Phase 3 (offen)
Live-Kamera, Aufnahme von vorn und hinten, Symmetrie, Beckenstabilität, erweiterte Aero-Analyse.

## Prüfen
`node worker/test/bikefit.test.js` rechnet bekannte Winkel und ein Bein auf einer Kurbel nach. Der App-Test prüft den Ablauf mit nachgebauter Erkennung und lädt einmal die echte Erkennung unter den Sicherheitsregeln.
