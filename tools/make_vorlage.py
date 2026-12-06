"""Erzeugt die Import-Vorlage vorlage/Lernkarten-Vorlage.xlsx und .ods: python3 tools/make_vorlage.py"""
import os
import subprocess

from openpyxl import Workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'vorlage')
NAME = 'Lernkarten-Vorlage'

ROT, BLAU, GRUEN, GRAU, ORANGE = 'C0392B', '1F5FBF', '1E8449', '808080', 'D35400'
SIZE = 12


def rich(*parts):
    """parts: 'Text' oder ('Text', farbe, fett)"""
    out = CellRichText()
    for p in parts:
        if isinstance(p, str):
            out.append(TextBlock(InlineFont(sz=SIZE), p))
        else:
            text, color, bold = (list(p) + [None, False])[:3]
            out.append(TextBlock(InlineFont(sz=SIZE, color=color, b=bold or None), text))
    return out


HEAD = ['Vorderseite', 'Rückseite', 'Stapel', 'Tags', 'Kartenart', 'Erstellt']
ROWS = [
    # Vokabeln: Verb rot, Nomen blau (Vorschlag)
    [rich(('迷[まよ]う', ROT)), 'sich verirren', 'Japanisch – Vokabeln', 'vokabel verb', 'Umkehr'],
    # Beispielsatz nach einer Leerzeile: erscheint erst mit der Antwort (Satz blau, Übersetzung grau)
    [rich(('時刻表[じこくひょう]', BLAU)), rich('Fahrplan (Bus, Zug)\n\n', ('バスの時刻表[じこくひょう]を見[み]ました。', BLAU), '\n',
                                            ('Ich habe mir den Busfahrplan angesehen.', GRAU)), 'Japanisch – Vokabeln', 'vokabel nomen', 'Umkehr'],
    [rich(('見頃[みごろ]', BLAU)), rich('beste Zeit zum Ansehen', (' (z. B. Kirschblüte)', GRAU)), 'Japanisch – Vokabeln', 'vokabel nomen', 'Umkehr'],
    [rich(('混[こ]む', ROT)), rich('voll sein\n', ('nur für Orte und Verkehrsmittel', GRAU)), 'Japanisch – Vokabeln', 'vokabel verb', 'Umkehr'],
    [rich(('寄[よ]って', ROT), 'くる'), rich('herbeikommen, ', ('sich nähern', None, True)), 'Japanisch – Vokabeln', 'vokabel verb', 'Umkehr'],
    ['日本語[にほんご]', 'japanische Sprache', 'Japanisch – Vokabeln', 'vokabel', 'Normal'],
    # Lückentext
    [rich('京都[きょうと]のバスはいつも', ('{{c1::混[こ]んで}}', GRUEN), 'います。'), 'Die Busse in Kyoto sind immer voll.', 'Japanisch – Sätze', 'satz', 'Lücke'],
    ['{{c1::Wien}} ist die Hauptstadt von {{c2::Österreich::Land}}.', 'Europa', 'Geografie', '', 'Lücke'],
    # andere Sprache
    ['the house', rich('das ', ('Haus', ORANGE, True)), 'Englisch', 'nomen', 'Umkehr'],
]

ANLEITUNG = [
    (('So funktioniert der Import', None, True),),
    ('Eine Zeile im Blatt „Karten“ = eine Karte. Die erste Zeile enthält die Überschriften – nicht löschen.',),
    ('In der App: Import → Datei wählen → Spalten werden automatisch erkannt → „… Karten importieren“.',),
    ('',),
    (('Spalten', None, True),),
    (('Vorderseite', None, True), ' (Pflicht): Frage, Wort oder Lückentext.'),
    (('Rückseite', None, True), ': Antwort. Bei Lückentext: Zusatzinfo, die mit der Lösung erscheint.'),
    (('Stapel', None, True), ': Name des Stapels. Gibt es ihn noch nicht, wird er angelegt. Leer = Stapel wird beim Import gewählt.'),
    (('Tags', None, True), ': Stichwörter, durch Leerzeichen getrennt (z. B. „vokabel verb“). Zum Suchen in der App.'),
    (('Kartenart', None, True), ': „Normal“ = nur Vorderseite → Rückseite. „Umkehr“ = beide Richtungen. „Lücke“ = Lückentext.'),
    (('Erstellt', None, True), ': Datum (z. B. 26.11.2026), wann die Vokabel dazukam. Leer = Importtag. Für die Sortierung „Neueste zuerst“.'),
    ('',),
    (('Beispielsätze und Zusatzinfo – erst in der Antwort', None, True),),
    ('In der Rückseiten-Zelle zuerst die Bedeutung, dann eine ', ('Leerzeile', None, True),
     ', dann Beispielsätze oder Notizen. Alles nach der Leerzeile wird beim Lernen erst mit der Antwort angezeigt – '
     'in beiden Richtungen. So verrät ein japanischer Satz bei Deutsch → Japanisch nicht die Lösung.'),
    ('Beispiel (siehe Zeile 時刻表 im Blatt „Karten“):',),
    ('    Fahrplan (Bus, Zug)',),
    ('    ← Leerzeile',),
    ('    ', ('バスの時刻表[じこくひょう]を見[み]ました。', BLAU), '   ← Satz blau'),
    ('    ', ('Ich habe mir den Busfahrplan angesehen.', GRAU), '   ← Übersetzung grau'),
    ('Mehrere Sätze: jeweils wieder durch eine Leerzeile trennen. Vorschlag: Sätze ', ('blau', BLAU), ', Übersetzung ', ('grau', GRAU), '.'),
    ('',),
    (('Furigana', None, True),),
    ('Lesung in eckigen Klammern direkt hinter die Kanji: 日本語[にほんご]. Bei Wörtern mit Kana-Endung nur hinter die Kanji: 迷[まよ]う, 独[ひと]り言[ごと].',),
    ('Gehören Ziffern oder Kana zum Wort, ein Leerzeichen davor setzen:  7時[しちじ],  お茶[おちゃ].',),
    ('',),
    (('Lückentext', None, True),),
    ('Den abgefragten Teil so markieren: {{c1::Antwort}}. Mit Hinweis: {{c1::Antwort::Hinweis}}. Jede Nummer (c1, c2 …) wird eine eigene Abfrage.',),
    ('',),
    (('Farben und Schriftstil', None, True),),
    ('Einfach die Schriftfarbe ändern – für die ganze Zelle oder nur einzelne Wörter. Fett, kursiv, unterstrichen und durchgestrichen werden ebenfalls übernommen.',),
    ('Jede Farbe wird der ähnlichsten App-Farbe zugeordnet: ', ('rot', ROT), ', ', ('orange', ORANGE), ', ', ('gelb', 'B7950B'), ', ', ('grün', GRUEN),
     ', ', ('blau', BLAU), ', ', ('lila', '7D3C98'), ', ', ('grau', GRAU), '. Schwarze Schrift bleibt normal, Hintergrundfarben werden nicht übernommen.'),
    ('Vorschlag für Vokabeln: ', ('Verben rot', ROT), ', ', ('Nomen blau', BLAU), ', ', ('Adjektive grün', GRUEN), ', Zusatzinfos ', ('grau', GRAU), '.'),
    ('',),
    (('Tipps', None, True),),
    ('Mehrere Zeilen in einer Zelle: Excel ⌥ + Eingabe (Mac) bzw. Alt + Eingabe (Windows), LibreOffice Strg + Eingabe.',),
    ('Schon importierte Karten (gleiche Vorderseite im gleichen Stapel) werden beim nächsten Import übersprungen oder aktualisiert – der Lernstand bleibt.',),
    ('Speichern als .xlsx oder .ods. Das alte Format .xls wird nicht unterstützt.',),
    ('Die Beispielzeilen im Blatt „Karten“ vor dem eigenen Import löschen.',),
]


def main():
    wb = Workbook()
    ws = wb.active
    ws.title = 'Karten'
    ws.append(HEAD)
    for row in ROWS:
        ws.append(row + ['07.12.2026'])
    head_fill = PatternFill('solid', fgColor='2F6F5E')
    for c in ws[1]:
        c.font = Font(bold=True, color='FFFFFF', size=SIZE)
        c.fill = head_fill
        c.alignment = Alignment(vertical='center')
    for row in ws.iter_rows(min_row=2, max_row=500, max_col=6):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical='top')
            if not isinstance(c.value, CellRichText):
                c.font = Font(size=SIZE)
    for col, width in zip('ABCDEF', (34, 38, 24, 20, 12, 12)):
        ws.column_dimensions[col].width = width
    ws.row_dimensions[1].height = 22
    ws.freeze_panes = 'A2'
    dv = DataValidation(type='list', formula1='"Normal,Umkehr,Lücke"', allow_blank=True,
                        promptTitle='Kartenart', prompt='Normal, Umkehr (beide Richtungen) oder Lücke (Lückentext)')
    dv.showInputMessage = True
    ws.add_data_validation(dv)
    dv.add('E2:E500')

    an = wb.create_sheet('Anleitung')
    an.column_dimensions['A'].width = 120
    for i, parts in enumerate(ANLEITUNG, start=1):
        cell = an.cell(row=i, column=1)
        cell.value = rich(*parts) if any(not isinstance(p, str) for p in parts) else (parts[0] if parts else '')
        if isinstance(cell.value, str):
            cell.font = Font(size=SIZE)
        cell.alignment = Alignment(wrap_text=True, vertical='top')

    os.makedirs(OUT, exist_ok=True)
    xlsx = os.path.join(OUT, NAME + '.xlsx')
    wb.save(xlsx)
    soffice = '/Applications/LibreOffice.app/Contents/MacOS/soffice'
    subprocess.run([soffice, '--headless', '--convert-to', 'ods', '--outdir', OUT, xlsx], check=True, capture_output=True)
    print('→', xlsx, 'und .ods')


if __name__ == '__main__':
    main()
