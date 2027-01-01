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

## Phase 3 (gebaut, seit 1.43)
- Live-Kamera (`live.js`): Bild mit Skelett, Hinweis, ob man richtig im Bild ist, grobe Werte ohne Farbe, Vorlauf 3, 10 oder 30 s, Aufnahme 10, 20 oder 30 s ohne Ton. Danach die normale Auswertung. Während der Aufnahme rechnet die Erkennung nicht, damit keine Bilder fehlen. Aus beim Verlassen der Seite und im Hintergrund.
- Ansicht von vorn und hinten (`front.js`, `views.js`): Kniebahn je Bein, Hüfte und Schultern seitlich, Hüftlinie, Breite der Ellenbogen. Alles grau, nie eine Ampel und kein Vorschlag, weil kein Grenzwert belegt ist.
- Symmetrie: von vorn und hinten im selben Video, von der Seite aus zwei Aufnahmen (beide Seiten, aus der Sitzung oder gespeichert, gleiches Rad, gleicher Typ, Griff und gleiche Anstrengung).
- Aero: von der Seite Oberkörper, Hüftöffnung und Kopfhöhe, von vorn Ellenbogen und Körperfläche auf Knopfdruck. Quadratmeter nur nach Eingabe eines Abstands am Lenker. Nie Widerstand, CdA oder Watt.

### Definitionen von vorn und hinten
| Wert | Definition |
|---|---|
| Knie neben der Linie | waagerechter Abstand des Knies von der Linie Hüfte–Knöchel, in % der Beinlänge im Bild (90. Perzentil Hüfte–Knöchel), plus = außen, Schnitt von 0 bis 180° der eigenen Kurbel |
| Seitlicher Weg des Knies | größter minus kleinster Abstand je Umdrehung |
| Hüfte, Schultern seitlich | Weg der Mitte zwischen links und rechts je Umdrehung, in % der Schulterbreite im Bild |
| Hüfte kippt | Neigung der Linie Hüfte links–rechts, größte minus kleinste je Umdrehung, unzuverlässig |
| Körperfläche | Anteil der Bildpunkte im Umriss, Median aus 15 Bildern, ohne Rad |

Die Kurbel kommt hier aus dem Auf und Ab beider Knöchel. Vertauschte Seiten erkennt die App an der Ansicht: Von vorn liegt links im Bild rechts. Sind über die Hälfte vertauscht, warnt sie vor falscher Ansicht oder gespiegeltem Video.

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
| `front.js` | reine Rechenregeln: Ansicht von vorn und hinten, Körperfläche |
| `views.js` | Karten und Texte dazu |
| `live.js` | Kamera öffnen und aufnehmen |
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

### Zielbild in den Grafiken (seit 1.45)
Jeder Winkel hat in `TARGETS` eine typische Form der Kurve und eine Erklärung, wie man beide Grafiken liest. Nur das Knie bekommt einen grünen Balken bei „unten“ (Bereich wie oben, als Innenwinkel). Sonst gibt es keinen Zielwert: Eine Normkurve mit belegten Grenzen wurde nicht gefunden. Form von Knie, Hüfte und Sprunggelenk nach Whittle 2025 ([DOI](https://doi.org/10.3390/sports13040110)), dort aus älteren Studien zitiert. Umfang zum Vergleich nach Carpes 2009 ([DOI](https://doi.org/10.1080/14763140903414409)), nur 5 Radfahrer. Tiefere Ferse nach Cannon 2007 ([DOI](https://doi.org/10.1007/s00421-006-0391-6)). Die ruhige Linie bei Oberkörper, Schulter und Ellenbogen ist eine Faustregel der App, die Form beim Fuß aus dem Sprunggelenk abgeleitet.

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

### Von vorn und hinten (1.1.2027)
Verglichen mit 35 Fotos von Radfahrern aus dem öffentlichen Datensatz COCO 2017 (Gelenke und Umrisse von Menschen markiert, Fotos nicht im Repository). Einzelbilder auf der Straße, kein Rollentrainer.

| Wert | mittlerer Fehler ungeprüft |
|---|---|
| Knie neben der Linie | 4,8 % der Beinlänge (Median 3,3) |
| Unterschied links gegen rechts | 7,9 % (Median 5,3) |
| Neigung der Hüftlinie | vorn 5,3°, hinten 3,9° |
| Breite der Ellenbogen | 20 % der Schulterbreite |
| Körperfläche von vorn | im Median richtig, Streuung 13 % zwischen den Fotos |

Die natürliche Kippung des Beckens beträgt etwa 2° ([DOI](https://doi.org/10.1249/mss.0b013e3181568b66)), die Kamera ist dafür zu ungenau. Dasselbe Foto leicht verschoben, verkleinert oder heller ergab bei der Fläche im Median 5 % Unterschied, jedes zehnte Mal über 16 %. Daraus stammen die Schwellen in `SURE` (Annahmen). Drei andere Umriss-Modelle von Google waren schlechter.

Ein gerechneter Fahrer im Raum vor einer Lochkamera in 4 m Abstand: Kniebahn auf 2,5 % der Beinlänge genau, Trittfrequenz auf 1,5. Ein echtes Video von vorn oder hinten lag nicht vor.

Live-Kamera mit einem echten Video als Kamerabild (Chromium): Kniebeugung unten 44° (Datei direkt: 43°), Trittfrequenz 67 (direkt 64).

### Abstand der Kamera (1.1.2027)
Die App rät seit 1.44 zu 2 m statt 3 m (Seite) und 4 m (vorn, hinten). Gerechnet mit einem Fahrer im Raum und einer Lochkamera, größter Fehler über mehrere Körperbreiten und Kamerahöhen. Nur die Perspektive, ohne Erkennungsfehler und Verzerrung der Linse.

| Abstand, von der Seite | Kniewinkel | Oberkörper | Hüftwinkel |
|---|---|---|---|
| 1,5 m | 2,4° | 2,3° | 3,5° |
| 2 m | 1,7° | 1,7° | 2,5° |
| 3 m | 1,1° | 1,1° | 1,6° |

Von vorn und hinten ändert sich die Kniebahn zwischen 4 und 2 m um höchstens 1,2 Prozentpunkte, der Unterschied links gegen rechts um 0,5. Die Erkennung selbst liegt weiter daneben. Mit der normalen Kamera (etwa 63 mal 38 Grad, Annahme) passt ein 1,55 m hoher und 1,25 m breiter Fahrer im Hochformat ab 1,8 m ganz ins Bild, quer erst ab 2,3 m. Ausnahme Körperfläche: Steht der Lenker 45 cm vor dem Körper, fällt sie bei 2 m rund 40 % zu klein aus, bei 4 m rund 20 %. Deshalb nur bei gleichem Abstand vergleichen.

## Grenzen
- Eine Kamera von der Seite: kein Knie nach innen oder außen, kein Becken, kein Rücken oder Nacken.
- Von vorn und hinten: Steht die Kamera nicht auf der Linie des Rads, entsteht ein scheinbarer Unterschied zwischen links und rechts. Drehung des Knies und Beinlängen sind nicht messbar.
- Körperfläche: braucht die Grafikeinheit des Geräts (WebGL). Auf dem Prozessor bricht MediaPipe 0.10.35 beim Umriss ab. Der Lenker steht näher an der Kamera als der Körper, die Quadratmeter fallen deshalb eher zu klein aus.
- Die Kurbel wird als gleichmäßig drehend angenommen. Zeitlupenvideos ergeben eine falsche Trittfrequenz und meist keine Auswertung.
- Geprüft wurde nur in Chromium. Safari auf iPhone und iPad ist nicht geprüft, nötig ist mindestens iOS 16.4.
- Erkennung unter Aeroposition: nur wenige Fahrer im Datensatz, keine eigene Aussage zur Genauigkeit.

## Prüfen
`node worker/test/bikefit.test.js` rechnet bekannte Winkel und ein Bein auf einer Kurbel nach. Der App-Test prüft den Ablauf mit nachgebauter Erkennung und lädt einmal die echte Erkennung unter den Sicherheitsregeln.
