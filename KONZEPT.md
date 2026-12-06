# Eigene Kartenheld-Alternative – Konzept

Stand: 2026-12-06

## Ziel
Karteikarten-App für Mac, iPad und iPhone mit Lernen in wachsenden Abständen
und **Import aus Tabellen (.xlsx, .ods, .csv/.tsv)**.

## Plattform (geändert 2026-12-06: Web-App statt Xcode)
- Web-App (PWA) in reinem HTML/CSS/JavaScript, ohne Fremdbibliotheken
- Läuft in Safari auf Mac, iPad, iPhone; „Zum Home-Bildschirm“ → eigenes Symbol, offline nutzbar
- Code liegt auf GitHub Pages (öffentlich, nur App-Code, keine Karten)

## Datenhaltung
- Auf dem Gerät: IndexedDB (funktioniert offline)
- Abgleich: eine Datei im App-Ordner der eigenen Dropbox (Dropbox-API, Anmeldung per OAuth/PKCE)
  - Laden beim Start, automatisch speichern nach Änderungen
  - Sperrvermerk mit Lebenszeichen („iPad, zuletzt aktiv 14:05“), läuft nach Inaktivität ab
  - Versionsprüfung (Dropbox-`rev`): bei fremder Änderung Zusammenführen je Karte (letzte Wiederholung gewinnt)
- Sicherung: Export als JSON-Datei

## Lernverfahren
- FSRS-5 (selbst implementiert), Bewertung: Nochmal / Schwer / Gut / Leicht
- Tageslimit für neue Karten, Statistik (fällig heute, gelernt, Trefferquote)

## Kartenarten
- Normal (Vorder-/Rückseite)
- Umkehrkarte (beide Richtungen, getrennter Lernstand)
- Lückentext: `{{c1::Antwort}}` bzw. `{{c1::Antwort::Hinweis}}`
- Bilder auf beiden Seiten
- Vorlesen mit der Sprachausgabe des Browsers (Web Speech API), Sprache je Stapel und Seite

## Import
| Format | Umsetzung |
|---|---|
| .xlsx (Excel) | ZIP entpacken (eigener ZIP-Leser + `DecompressionStream`), `sharedStrings.xml` + `sheet*.xml` lesen |
| .ods (LibreOffice/Numbers-Export) | ZIP entpacken, `content.xml` lesen (Zeilen-/Spaltenwiederholungen beachten) |
| .csv / .tsv | Trennzeichen erkennen, Anführungszeichen korrekt behandeln |
| Kartenheld-Export | Format anhand einer Beispieldatei klären |

- Tabellenblatt wählen, Kopfzeile ja/nein
- Spaltenzuordnung: Vorderseite, Rückseite, Stapel, Tags, Kartenart, Bild vorne/hinten (Dateiname)
- Vorschau der ersten Zeilen vor dem Import
- Doppelte Karten erkennen (gleiche Vorderseite im selben Stapel): überspringen/aktualisieren
- Export zurück nach .xlsx/.ods/.csv

## Reihenfolge
1. Stapel anlegen, Karten bearbeiten, Lernen mit FSRS, Lückentext, Umkehrkarten, Vorlesen
2. Import .xlsx / .ods / .csv, PWA (Home-Symbol, offline)
3. Dropbox-Abgleich mit Sperre und Zusammenführen
4. GitHub Pages
5. Kartenheld-Übernahme, Bilder, Export nach .xlsx/.ods

## Offen
- Beispiel-Export aus Kartenheld (kleiner Stapel, gern mit Bild)
- GitHub-Konto + Repository, Dropbox-App-Schlüssel
