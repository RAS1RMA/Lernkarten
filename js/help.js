// Hilfe-Seite
export const HELP_HTML = `
<h1>Hilfe</h1>
<p>Lernkarten ist eine kostenlose Karteikarten-App für Mac, iPad und iPhone. Sie läuft im Browser,
lässt sich wie eine App installieren und funktioniert auch offline.</p>

<details class="panel" open><summary><b>1. App installieren</b></summary>
  <h3>iPad und iPhone</h3>
  <ol>
    <li>Diese Seite in <b>Safari</b> öffnen.</li>
    <li>Auf das <b>Teilen-Symbol</b> tippen (Quadrat mit Pfeil nach oben).</li>
    <li><b>Zum Home-Bildschirm</b> wählen → <b>Hinzufügen</b>.</li>
    <li>Ab jetzt die App über das Symbol auf dem Home-Bildschirm starten.</li>
  </ol>
  <h3>Mac</h3>
  <p>In Safari: Menü <b>Ablage → Zum Dock hinzufügen</b>. Die App startet dann wie ein normales Programm.
  Alternativ einfach ein Lesezeichen anlegen.</p>
  <p class="muted small">Safari-Tab und installierte App speichern getrennt. Am besten immer dieselbe benutzen.</p>
</details>

<details class="panel"><summary><b>2. Karten anlegen</b></summary>
  <p>Auf der Startseite <b>+ Neuer Stapel</b>, dann im Stapel <b>+ Karte</b>. Es gibt drei Kartenarten:</p>
  <ul>
    <li><b>Normal</b>: Vorderseite wird gefragt, Rückseite ist die Antwort.</li>
    <li><b>Normal + Umkehrkarte</b>: wird in beide Richtungen abgefragt. In den Stapel-Einstellungen unter „Umkehrkarten abfragen“ lässt sich das auf eine Richtung beschränken (z. B. nur Rückseite → Vorderseite = Deutsch → Japanisch). Der Lernstand jeder Richtung bleibt erhalten, wenn du umschaltest.</li>
    <li><b>Lückentext</b>: Teile eines Textes werden ausgeblendet. Schreibweise
      <code>{{c1::Wien}}</code>, mit Hinweis <code>{{c1::Wien::Stadt}}</code>. Jede Nummer wird eine eigene Abfrage.
      Im Editor: Text markieren und <b>[…] Lücke</b> tippen.</li>
  </ul>
  <h3>Zusatzinfo auf der Rückseite</h3>
  <p>Alles, was auf der Rückseite <b>nach einer Leerzeile</b> steht, ist Zusatzinfo – z. B. Beispielsätze. Sie erscheint immer erst
    mit der Antwort, auch bei Umkehrkarten. So verrät ein japanischer Beispielsatz bei „Deutsch → Japanisch“ nicht die Lösung.</p>
  <h3>Farbe, Schriftstil und Aufzählungen</h3>
  <p>Im Karten-Editor Text markieren und in der Leiste über „Vorderseite“ auf <b>F</b> (fett), <i>K</i> (kursiv),
    <u>U</u> (unterstrichen), <s>S</s> (durchgestrichen) oder ein Farbfeld tippen – die Formatierung ist sofort im Text zu sehen.
    Die Leiste gilt für das Feld, in dem gerade die Schreibmarke steht (Vorder- oder Rückseite).
    <b>1.</b> macht eine nummerierte, <b>•</b> eine Punkt-Aufzählung; zweimal Eingabe beendet die Aufzählung.
    Das Feld mit dem roten Strich entfernt die Farbe. ⌘Z bzw. Strg+Z macht Änderungen rückgängig, ⌘B/⌘I/⌘U gehen auch.
    Farben: rot, orange, gelb, grün, blau, lila, grau – im hellen und dunklen Modus gut lesbar.</p>
  <p class="small muted">In Tabellen (Import/Export) werden echte Schriftfarben und -stile übernommen. Wer lieber tippt, kann auch
    Kurzschreibweisen verwenden: <code>{rot:Text}</code>, <code>**fett**</code>, <code>*kursiv*</code>,
    <code>__unterstrichen__</code>, <code>~~durchgestrichen~~</code>, Zeilen mit <code>1. </code> bzw. <code>- </code> am Anfang = Aufzählung.</p>
  <h3>Furigana (Lesehilfe über Kanji)</h3>
  <p>Lesung in eckigen Klammern direkt hinter die Kanji schreiben: <code>日本語[にほんご]</code> →
    <ruby>日本語<rt>にほんご</rt></ruby>. Mitten im Text kann die Lesung auch für ein ganzes Wort gelten – dann ein Leerzeichen davor: <code>… お茶[おちゃ]</code>.
    In den Stapel-Einstellungen lässt sich wählen, ob Furigana immer, erst mit der Antwort oder nie angezeigt werden.</p>
</details>

<details class="panel"><summary><b>3. Tabelle importieren (Excel, LibreOffice, CSV)</b></summary>
  <p>Unter <b>Import</b> eine Datei wählen: <b>.xlsx</b>, <b>.ods</b>, <b>.csv</b> oder <b>.tsv</b>. Eine Zeile = eine Karte.</p>
  <p>Mögliche Spalten (die Überschriften werden automatisch erkannt, die Zuordnung lässt sich ändern):</p>
  <div class="table-wrap"><table class="preview">
    <tr><th>Spalte</th><th>Inhalt</th></tr>
    <tr><td>Vorderseite</td><td>Pflicht. Frage, Begriff oder Lückentext.</td></tr>
    <tr><td>Rückseite</td><td>Antwort (bei Lückentext: Zusatzinfo).</td></tr>
    <tr><td>Stapel</td><td>Name des Stapels; fehlt er, wird ein Stapel angelegt.</td></tr>
    <tr><td>Tags</td><td>Stichwörter, durch Leerzeichen oder Komma getrennt.</td></tr>
    <tr><td>Erstellt</td><td>Datum, z. B. 26.11.2026. Fehlt es, gilt der Importtag. Für „Neueste zuerst“.</td></tr>
    <tr><td>Kartenart</td><td><code>Umkehr</code> oder <code>beide</code> = beide Richtungen, <code>Lücke</code> = Lückentext, leer = normal.</td></tr>
  </table></div>
  <p><a href="testdaten/beispiel.xlsx" download>Beispieltabelle (.xlsx)</a> ·
     <a href="testdaten/beispiel.ods" download>Beispieltabelle (.ods)</a></p>
  <p><b>Farben, Fett, Kursiv, Unterstrichen und Durchgestrichen aus der Tabelle werden übernommen</b> – einfach in Excel oder LibreOffice die Schriftfarbe ändern
    (ganze Zelle oder nur einzelne Wörter). Jede Farbe wird der ähnlichsten App-Farbe zugeordnet; schwarze Schrift bleibt normal.
    Hintergrundfarben von Zellen werden nicht übernommen.</p>
  <p><a href="vorlage/Lernkarten-Vorlage.xlsx" download>Vorlage (.xlsx)</a> · <a href="vorlage/Lernkarten-Vorlage.ods" download>Vorlage (.ods)</a>
    – mit Beispielen und Anleitung.</p>
  <p><b>Stapel-Spalte:</b> Steht in der Datei ein Stapelname, den es noch nicht gibt, fragt die App, ob er neu angelegt
    oder einem vorhandenen Stapel zugeordnet werden soll. Mit „Alles in einen Stapel“ wird die Spalte ganz übergangen.
    Vor dem Import zeigt eine Vorschau, wie viele Karten neu, aktualisiert oder übersprungen werden und ob ein neuer Stapel entsteht.</p>
  <p class="muted small">Ist eine Karte mit gleicher Vorderseite schon im Stapel, kann sie übersprungen oder aktualisiert werden –
    der Lernstand bleibt dabei erhalten. Das alte Excel-Format .xls bitte vorher als .xlsx speichern.</p>
</details>

<details class="panel"><summary><b>4. Lernen</b></summary>
  <p>Auf der Startseite einen Stapel antippen. Die drei Zahlen bedeuten:
    <span class="c-new">neu</span> · <span class="c-learn">gerade in Lernphase</span> · <span class="c-due">heute zur Wiederholung fällig</span>.</p>
  <p>Erst überlegen, dann <b>Antwort zeigen</b> und ehrlich bewerten. Unter jedem Knopf steht, wann die Karte wiederkommt:</p>
  <ul>
    <li><b class="c-learn">Nochmal</b> – nicht gewusst, kommt gleich wieder.</li>
    <li><b style="color:var(--hard)">Schwer</b> – mit Mühe gewusst.</li>
    <li><b class="c-due">Gut</b> – richtig gewusst. Der Normalfall.</li>
    <li><b class="c-new">Leicht</b> – sofort und sicher gewusst; kommt deutlich später wieder.</li>
  </ul>
  <p>Neue Karten kommen anfangs nach Minuten wieder, danach nach Tagen, Wochen und Monaten.
    Die App plant mit dem Verfahren <b>FSRS</b> für jede Karte einzeln den Zeitpunkt, an dem man sie gerade noch weiß.</p>
  <p><b>Neue Karten pro Tag</b> (Stapel-Einstellungen) begrenzt, wie viele Karten täglich zum ersten Mal kommen.
    Wiederholungen kommen immer zusätzlich. Faustregel: jede neue Karte bringt in den folgenden Wochen 5–10 Wiederholungen.
    Ein neuer Lerntag beginnt um 4 Uhr früh.</p>
  <p>🔊 liest die Karte vor (Sprache in den Stapel-Einstellungen wählen, dort auch „Automatisch vorlesen“).
    ✎ bearbeitet die aktuelle Karte, ↶ macht die letzte Bewertung rückgängig.</p>
  <p class="muted small">Auf Tablet und Smartphone: Karte nach links oder nach oben wischen = Antwort zeigen.</p>
  <p class="muted small">Tastatur: Leertaste = Antwort zeigen bzw. „Gut“, 1–4 = Bewertung, Z = rückgängig, V = vorlesen.</p>
  <p><b>Lernfortschritt</b>: Im Stapel zeigt ein Balken, wie viele Karten <span class="c-new">neu</span>, in der
    <span class="c-learn">Lernphase</span>, <span style="color:var(--hard)">fällig</span>, gelernt oder <b>gefestigt</b>
    (Gedächtnis hält mindestens 3 Wochen) sind. In der Kartenliste steht bei jeder Karte ihr Stand und wann sie wiederkommt.
    „Schwierig“ heißt: schon mehrmals vergessen.</p>
  <p><b>Gezielt lernen</b>: In der Kartenliste über das Filter-Menü (z. B. „Neu (nicht gelernt)“ oder „Schwierig“) oder die Suche
    Karten eingrenzen und oben auf „… Karten lernen“ tippen (der Lernen-Knopf fragt bei aktivem Filter nur die angezeigten Karten ab) – oder mit „Auswählen“ einzelne Karten markieren und „Lernen“.
    Diese Karten kommen dann sofort dran, unabhängig vom Tageslimit und vom Fälligkeitsdatum. Die Bewertungen zählen normal
    für den Lernplan; „Nochmal“ bringt die Karte ein paar Karten später erneut.</p>
</details>

<details class="panel"><summary><b>5. Mehrere Geräte (Dropbox)</b></summary>
  <p>Unter <b>Einstellungen → Mit Dropbox verbinden</b> werden Karten und Lernstand in der <b>eigenen</b> Dropbox gespeichert
    (Ordner <i>Apps/…</i>) und auf allen verbundenen Geräten abgeglichen.</p>
  <ul>
    <li>Dropbox zeigt beim ersten Verbinden einen Warnhinweis („Bevor Sie diese App verknüpfen …“) – das ist bei kleinen Apps normal.</li>
    <li>Jedes Gerät einmal verbinden. Auf iPad/iPhone in der <b>Home-Bildschirm-App</b>, nicht im Safari-Tab.</li>
    <li>Karten nur auf <b>einem</b> Gerät importieren – die anderen bekommen sie über den Abgleich.</li>
    <li>Die App speichert automatisch. ☁︎ oben = abgeglichen, ⟳ = gleicht ab, ⚠︎ = Problem (antippen für Details).</li>
    <li>Ist die App auf einem anderen Gerät noch offen, erscheint ein 🔒-Hinweis. Am besten die App dort schließen;
      „Hier weitermachen“ ist aber ungefährlich – beide Stände werden zusammengeführt, nichts geht verloren.
      Ein Gerät gibt die Sperre von selbst frei, sobald die App geschlossen oder in den Hintergrund geschickt wird
      oder 5 Minuten lang nicht benutzt wurde. Beim nächsten Antippen übernimmt es sie wieder, sofern kein anderes Gerät
      gerade lernt.</li>
    <li>Ohne Internet lernt man normal weiter; abgeglichen wird, sobald wieder Verbindung besteht.</li>
  </ul>
</details>

<details class="panel"><summary><b>6. Sicherung und Export</b></summary>
  <p><b>Automatische Sicherung:</b> Einmal täglich, aber nur wenn sich etwas geändert hat, sichert die App alles –
    alle Stapel, Karten und Lernstände. Die letzten 10 Sicherungen bleiben erhalten, ältere werden gelöscht.
    Mit Dropbox-Verbindung liegen sie in der Dropbox unter <i>Apps/Lernkarten-RAS1RMA/Sicherungen</i>, sonst auf diesem Gerät.</p>
  <p><b>Jetzt sichern</b> (Einstellungen → Sicherung) legt sofort eine Sicherung an, z. B. vor größeren Änderungen.</p>
  <p><b>Wiederherstellen:</b> Setzt den kompletten Stand auf den der gewählten Sicherung zurück – auf allen Geräten.
    Vorher wird automatisch noch eine Sicherung des aktuellen Stands angelegt („vor dem Wiederherstellen“), damit nichts verloren geht.</p>
  <p><b>Sicherung als Datei:</b> ⬇︎ lädt eine Sicherung als .json-Datei herunter. Unter „Sicherung als Datei“ lässt sich
    eine solche Datei auch wieder einlesen – sie wird dann mit dem aktuellen Stand zusammengeführt.</p>
  <p><b>Export als Tabelle</b> (Einstellungen oder Stapel-Einstellungen): speichert einen oder alle Stapel als Excel (.xlsx),
    LibreOffice (.ods) oder CSV – im selben Aufbau wie die Import-Vorlage, mit Farben und Schriftstilen, aber ohne Lernstand.</p>
  <ul>
    <li><b>Groß überarbeiten:</b> exportieren, in Excel/LibreOffice ändern, wieder importieren und „Karte aktualisieren“ wählen.
      Karten werden an der Vorderseite erkannt, der Lernstand bleibt erhalten. Wer die Vorderseite ändert, bekommt eine neue Karte
      (die alte dann im Stapel löschen).</li>
    <li><b>Weitergeben:</b> Die Datei einfach verschicken. Wer sie importiert, bekommt die Karten ohne deinen Lernfortschritt.</li>
  </ul>
</details>

<details class="panel"><summary><b>7. Datenschutz</b></summary>
  <p>Die App hat keinen eigenen Server und kein Konto. Karten und Lernstand liegen nur auf dem eigenen Gerät
    und – falls verbunden – in der eigenen Dropbox. Niemand sonst, auch nicht der Anbieter der App, hat darauf Zugriff.</p>
  <p class="muted small">Die App-Dateien werden über GitHub Pages ausgeliefert; dabei verarbeitet GitHub technisch bedingt die IP-Adresse.
    Beim Verbinden mit Dropbox gelten die Datenschutzbestimmungen von Dropbox.</p>
</details>
`;
