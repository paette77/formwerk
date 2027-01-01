// BikeFit Lab: Orientierungsbereiche und Quellen. Nur was eine Studie für die Messung im Treten nennt, bekommt eine Farbe.
export const SOURCES = {
  swart: { name: 'Swart und Holliday 2019', doi: '10.1249/JSR.0000000000000665', what: 'Übersicht: Kniebeugung im Treten am unteren Punkt 33 bis 43° bei niedriger, 30 bis 40° bei hoher Intensität. Für andere Gelenke fehlen solche Werte.' },
  peveler: { name: 'Peveler 2012', doi: '10.1519/JSC.0b013e318243fdcb', what: '34 Radfahrer: Im Stand gemessene Kniewinkel lassen sich nicht auf das Treten übertragen, im Treten ist das Knie stärker gebeugt.' },
  bini: { name: 'Bini und Priego-Quesada 2022', doi: '10.1080/02640414.2021.1994727', what: 'Übersicht: Sattelhöhe besser nach dem Kniewinkel im Treten einstellen.' },
  delphi: { name: 'Priego-Quesada 2024', doi: '10.1007/s40279-024-02100-6', what: 'Einigung von Fachleuten, wie man Bewegungen auf dem Rad misst und angibt, mit den Grenzen einfacher Kameras.' },
  husband: { name: 'Husband 2024', doi: '10.1080/02640414.2024.2394752', what: 'Übersicht über 47 Studien: keine klaren Empfehlungen für Lenkerhöhe, Kurbellänge und Schuhplatten.' },
  fintelman: { name: 'Fintelman 2014', doi: '10.1016/j.jbiomech.2014.02.029', what: 'Modell zum Zeitfahren: Flacher ist nicht immer besser, es hängt vom Tempo ab.' },
  heil: { name: 'Heil 1997', doi: '10.1007/s004210050141', what: 'Kein bester Winkel für alle: Am günstigsten waren Winkel nahe an denen des eigenen Rads.' },
  comfort: { name: 'Priego Quesada 2017', doi: '10.1080/02640414.2016.1215496', what: '20 Radfahrer, je 45 Minuten: Aufrechter war bequemer (45 und 55° besser als 35°), stark gebeugte Knie waren unbequemer.' },
  flex: { name: 'Holliday und Swart 2021', doi: '10.1016/j.smhs.2021.02.007', what: '50 gut trainierte Radfahrer (nur Männer): Wer hinten am Oberschenkel beweglicher war, fuhr mit höherem Sattel und tieferem Lenker. Sattelhöhe samt Kurbel im Schnitt 97 % der Beinlänge (Schwankung ±2 %). Das zeigt einen Zusammenhang, keinen Beweis.' },
  carpes: { name: 'Carpes 2010', doi: '10.1016/j.ptsp.2010.06.005', what: 'Übersicht: Unterschiede zwischen links und rechts sind beim Radfahren häufig und ändern sich mit Anstrengung und Trittfrequenz. Der Zusammenhang mit Verletzungen ist nicht geklärt.' },
  sauer: { name: 'Sauer 2007', doi: '10.1249/mss.0b013e3181568b66', what: '26 erfahrene Radfahrer: Das Becken dreht sich beim Treten um etwa 3° und kippt um etwa 2° zur tretenden Seite. Das gehört zum normalen Sitzen.' },
  millour: { name: 'Millour 2021', doi: '10.1080/02640414.2020.1845440', what: '22 Radfahrer: Ein größerer Abstand der Füße änderte die Bewegung der Beine nicht messbar.' },
  debraux: { name: 'Debraux 2011', doi: '10.1080/14763141.2011.592209', what: 'Übersicht: Der Luftwiderstand hängt von der Fläche von vorn und vom Widerstandsbeiwert ab. Die Fläche allein reicht nicht.' },
  area: { name: 'Debraux 2009', doi: '10.1055/s-0028-1105940', what: '9 Radfahrer: Die Fläche von vorn lässt sich aus Fotos zuverlässig bestimmen, dort von Hand am Computer umrandet.' },
  chabroux: { name: 'Chabroux 2012', doi: '10.1123/jab.28.3.317', what: '9 Profis im Windkanal, Zeitfahren: Ellenbogen zusammen und Hände an den Schalthebeln senkten den Widerstand, ein höherer Sattel erhöhte ihn um etwa 3 %.' },
  whittle: { name: 'Whittle 2025', doi: '10.3390/sports13040110', what: '10 trainierte Radfahrer im Zeitfahren: Knie und Hüfte sind unten am weitesten gestreckt, die Fußspitze ist vorn am stärksten angezogen und hinten am stärksten gestreckt (dort aus älteren Studien zitiert). Kein klarer Zusammenhang zwischen gleichmäßiger Bewegung und Tempo.' },
  range: { name: 'Carpes 2009', doi: '10.1080/14763140903414409', what: 'Nur 5 Radfahrer bei 300 Watt: Umfang je Umdrehung an der Hüfte 34 ± 4°, am Knie 57 ± 10°, am Sprunggelenk 19 ± 4°, am Pedal 37 ± 5°.' },
  cannon: { name: 'Cannon 2007', doi: '10.1007/s00421-006-0391-6', what: '11 trainierte Radfahrer: Mit absichtlich tieferer Ferse traten sie 2,6 % weniger sparsam als mit ihrer gewohnten Technik.' },
  neural: { name: 'Studie zu KI-Gelenkpunkten auf dem Rad 2023', doi: '10.1007/s11332-023-01075-7', what: '26 Radfahrer: typische Fehler von 3 bis 9° mit der hier genutzten KI, am Fuß schlecht. Davon lag nur die Zusammenfassung vor.' },
  openpose: { name: 'Bini 2023', doi: '10.1080/02640414.2023.2194725', what: 'Ähnliche KI: Fehler an Hüfte und Knie 4 bis 8°, am Knöchel 15 bis 22°.' },
};

// Kniebeugung (180° minus Innenwinkel) am unteren Punkt nach Swart und Holliday 2019.
export const RANGES = { easy: { label: 'Locker', from: 33, to: 43 }, hard: { label: 'Hart', from: 30, to: 40 }, mix: { label: 'Weiß nicht', from: 30, to: 43 } };
export const MARGIN = 8; // Grad neben dem Bereich, die noch Gelb sind: So groß ist etwa der Messfehler der KI (Annahme)

// Zielbild je Winkel für die Grafiken: typische Form, nie ein Idealwert. wave: bewegt sich mit jeder Umdrehung. range: Umfang bei fünf Radfahrern (Carpes 2009), nur zum Vergleich.
export const TARGETS = {
  knee: { wave: true, range: [57, 10], refs: ['swart', 'whittle'], text: 'Eine runde Welle: oben ist das Knie am stärksten gebeugt, unten am weitesten gestreckt. Unten sollte die Linie durch den grünen Balken laufen. Das ist der Bereich aus Studien.' },
  hip: { wave: true, range: [34, 4], refs: ['whittle'], text: 'Eine runde Welle, flacher als beim Knie: oben ist die Hüfte am engsten, unten am weitesten offen. Einen belegten Zielwert gibt es nicht.' },
  trunk: { refs: [], text: 'Eine fast gerade Linie: Der Oberkörper bleibt ruhig, kleine Wellen sind normal. Das ist eine Faustregel der App, ein belegter Grenzwert fehlt.' },
  shoulder: { refs: [], text: 'Eine fast gerade Linie: Die Schulter bleibt ruhig, kleine Wellen sind normal. Das ist eine Faustregel der App, ein belegter Grenzwert fehlt.' },
  elbow: { refs: [], text: 'Eine fast gerade Linie: Der Arm bleibt ruhig, kleine Wellen sind normal. Das ist eine Faustregel der App, ein belegter Grenzwert fehlt.' },
  ankle: { wave: true, range: [19, 4], refs: ['whittle', 'cannon'], text: 'Eine Welle: vorn ist die Fußspitze am stärksten angezogen (kleiner Winkel), hinten am stärksten gestreckt. Einen belegten Zielwert gibt es nicht. Die Ferse absichtlich tiefer zu drücken, machte das Treten in einer Studie weniger sparsam.' },
  foot: { wave: true, range: [37, 5], refs: ['whittle', 'cannon'], text: 'Eine Welle: Beim Treten nach unten wird der Fuß meist flacher, beim Hochkommen zeigt die Spitze stärker nach unten. Einen belegten Zielwert gibt es nicht. Die Ferse absichtlich tiefer zu drücken, machte das Treten in einer Studie weniger sparsam.' },
};
// Stellung der Kurbel in Worten, in acht Abschnitten.
export const crankPlace = d => ['oben', 'zwischen oben und vorn', 'vorn', 'zwischen vorn und unten', 'unten', 'zwischen unten und hinten', 'hinten', 'zwischen hinten und oben'][Math.round(((d % 360) + 360) % 360 / 45) % 8];

// Innenwinkel des Knies am unteren Punkt einordnen. checked: Punkte von Hand geprüft, ok: Messung reicht aus.
export function rate(angle, { checked, effort = 'mix', ok }) {
  if (angle === null || angle === undefined || !ok) return { color: 'gray', word: 'Keine Bewertung', text: 'Die Messung reicht dafür nicht aus.' };
  if (!checked) return { color: 'gray', word: 'Noch nicht bewertet', text: 'Prüfe zuerst die Gelenkpunkte. Ungeprüft liegt die KI beim Knie oft um etwa 10° daneben.' };
  const r = RANGES[effort], bend = Math.round(180 - angle), off = bend < r.from ? r.from - bend : bend > r.to ? bend - r.to : 0, side = bend < r.from ? 'stärker gestreckt' : 'stärker gebeugt';
  if (!off) return { color: 'green', word: 'Im Bereich', text: 'Deine Kniebeugung liegt im Orientierungsbereich.' };
  if (off <= MARGIN) return { color: 'yellow', word: 'Überprüfen sinnvoll', text: `Dein Knie ist ${off}° ${side} als der Orientierungsbereich. Das kann auch am Messfehler liegen. Wiederhole die Aufnahme, bevor du etwas verstellst.` };
  return { color: 'red', word: 'Deutliche Abweichung', text: `Dein Knie ist ${off}° ${side} als der Orientierungsbereich. Prüfe die Gelenkpunkte noch einmal und wiederhole die Aufnahme.` };
}

// Was sich zu den anderen Winkeln sagen lässt, je Radtyp.
export const NOTES = {
  knee: 'Die Einordnung steht oben unter „Knie am unteren Punkt“.',
  hip: 'Es gibt keinen belegten Richtwert. Ein kleiner Wert heißt, dass Hüfte und Oberkörper oben am Pedal eng zusammenkommen.',
  trunk: { road: 'Es gibt keinen belegten Richtwert. Der Wert hängt stark von der Griffposition ab.', tri: 'Für die Aeroposition gibt es keinen besten Winkel für alle: Flacher spart Luftwiderstand, kann aber Leistung kosten.', gravel: 'Es gibt keinen belegten Richtwert. Der Wert hängt stark von der Griffposition ab.' },
  shoulder: 'Es gibt keinen belegten Richtwert.', elbow: 'Es gibt keinen belegten Richtwert.',
  ankle: 'Unzuverlässig: Am Fuß liegt die KI oft 15 bis 20° daneben. Nur der grobe Verlauf ist brauchbar.', foot: 'Unzuverlässig: Ferse und Fußspitze erkennt die KI am Schuh nur ungenau.',
};
