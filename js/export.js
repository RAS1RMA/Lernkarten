// Karten als Tabelle speichern: .xlsx, .ods oder .csv – im selben Aufbau, den der Import liest.
// Farbe und Fettschrift werden in xlsx/ods als echte Formatierung geschrieben, Furigana [ ] und Lücken {{c1::}} bleiben Text.
import { runsToMarkup } from './sheets.js';

const HEAD = ['Vorderseite', 'Rückseite', 'Stapel', 'Tags', 'Kartenart', 'Erstellt'];
const TYPE_NAME = { basic: 'Normal', reverse: 'Umkehr', cloze: 'Lücke' };
// Farben so gewählt, dass der Import sie wieder derselben App-Farbe zuordnet
const HEX = { rot: 'FF0000', orange: 'ED7D31', gelb: 'BF9000', grün: '00B050', blau: '0070C0', lila: '7030A0', grau: '808080' };

const date = (t) => {
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

// cards: Karten, deckName(id) → Name. Ergebnis: Zeilen aus Zellen-Text (mit Markierungen)
export function cardRows(cards, deckName) {
  return cards.map((c) => [c.front, c.back || '', deckName(c.deckId), (c.tags || []).join(' '), TYPE_NAME[c.type] || 'Normal', date(c.created)]);
}

// ---------- Markierungen → Abschnitte { text, bold, color } ----------
const TOKEN = /\{(rot|orange|gelb|grün|gruen|blau|lila|grau):|\}|\*\*|\*|__|~~/g;
const FLAG_OF = { '**': 'bold', '*': 'italic', __: 'underline', '~~': 'strike' };
const FLAGS = ['bold', 'italic', 'underline', 'strike'];
function tokenize(text) {
  const runs = [];
  const stack = []; // offene Farben
  const on = { bold: false, italic: false, underline: false, strike: false };
  let last = 0, m;
  const push = (t) => { if (t) runs.push({ text: t, ...on, color: stack[stack.length - 1] || null }); };
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(text))) {
    push(text.slice(last, m.index));
    last = TOKEN.lastIndex;
    if (m[1]) stack.push(m[1] === 'gruen' ? 'grün' : m[1]);
    else if (m[0] === '}') { if (stack.length) stack.pop(); else push('}'); }
    else on[FLAG_OF[m[0]]] = !on[FLAG_OF[m[0]]];
  }
  push(text.slice(last));
  return { runs, ok: !stack.length && !FLAGS.some((f) => on[f]) };
}
const runsKey = (runs) => JSON.stringify(runs.reduce((out, r) => {
  const k = FLAGS.map((f) => (r[f] ? 1 : 0)).join('') + (r.color || '');
  if (out.length && out[out.length - 1][0] === k) out[out.length - 1][1] += r.text; else out.push([k, r.text]);
  return out;
}, []));
export function markupToRuns(text) {
  const { runs, ok } = tokenize(text);
  const plainRun = [{ text, bold: false, italic: false, underline: false, strike: false, color: null }];
  if (!ok) return plainRun;
  // Nur übernehmen, wenn der Import daraus wieder dieselbe Formatierung macht – sonst Markierungen als Text lassen
  const back = runsToMarkup(runs.map((r) => ({ text: r.text, fmt: r })));
  const again = tokenize(back);
  return again.ok && runsKey(again.runs) === runsKey(runs) ? runs : plainRun;
}
const styled = (r) => r.color || FLAGS.some((f) => r[f]);

// ---------- ZIP (ohne Kompression) ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c, name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e]);
}

const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

// ---------- XLSX ----------
function xlsx(rows) {
  const strings = [], ids = new Map();
  const sid = (text) => {
    if (!ids.has(text)) { ids.set(text, strings.length); strings.push(text); }
    return ids.get(text);
  };
  const colName = (i) => String.fromCharCode(65 + i);
  const sheetRows = [HEAD, ...rows].map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) =>
    v === '' ? '' : `<c r="${colName(ci)}${ri + 1}" t="s" s="${ri ? 2 : 1}"><v>${sid(v)}</v></c>`).join('')}</row>`).join('');
  const si = strings.map((s) => {
    const runs = markupToRuns(s);
    if (runs.length === 1 && !styled(runs[0])) return `<si><t xml:space="preserve">${x(s)}</t></si>`;
    return '<si>' + runs.map((r) => `<r><rPr>${r.bold ? '<b/>' : ''}${r.italic ? '<i/>' : ''}${r.strike ? '<strike/>' : ''}${r.underline ? '<u/>' : ''}<sz val="11"/>${r.color ? `<color rgb="FF${HEX[r.color]}"/>` : ''}<rFont val="Calibri"/></rPr><t xml:space="preserve">${x(r.text)}</t></r>`).join('') + '</si>';
  }).join('');
  const widths = [28, 45, 22, 16, 12, 12];
  return zip([
    { name: '[Content_Types].xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Karten" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>` },
    { name: 'xl/sharedStrings.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${si}</sst>` },
    { name: 'xl/worksheets/sheet1.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:F${rows.length + 1}"/></worksheet>` },
  ]);
}

// ---------- ODS ----------
const odsText = (t) => x(t).replace(/^ /, '<text:s/>').replace(/ {2,}/g, (s) => ` <text:s text:c="${s.length - 1}"/>`).replace(/\t/g, '<text:tab/>');
function ods(rows) {
  const tStyles = new Map();
  const tStyle = (r) => {
    const k = FLAGS.map((f) => (r[f] ? 1 : 0)).join('') + (r.color || '');
    if (!tStyles.has(k)) tStyles.set(k, { name: 'T' + (tStyles.size + 1), ...r });
    return tStyles.get(k).name;
  };
  const cell = (v, head) => {
    if (v === '') return '<table:table-cell/>';
    // Abschnitte zeilenweise in Absätze aufteilen
    const paras = [[]];
    for (const r of markupToRuns(v)) {
      r.text.split('\n').forEach((part, i) => {
        if (i) paras.push([]);
        if (part) paras[paras.length - 1].push({ ...r, text: part });
      });
    }
    const body = paras.map((p) => '<text:p>' + p.map((r) => styled(r)
      ? `<text:span text:style-name="${tStyle(r)}">${odsText(r.text)}</text:span>` : odsText(r.text)).join('') + '</text:p>').join('');
    return `<table:table-cell table:style-name="${head ? 'ceH' : 'ceW'}" office:value-type="string">${body}</table:table-cell>`;
  };
  const body = [HEAD, ...rows].map((r, ri) => `<table:table-row>${r.map((v) => cell(v, ri === 0)).join('')}</table:table-row>`).join('');
  const widths = ['5cm', '8cm', '4cm', '3cm', '2.2cm', '2.2cm'];
  const auto = widths.map((w, i) => `<style:style style:name="co${i + 1}" style:family="table-column"><style:table-column-properties style:column-width="${w}"/></style:style>`).join('')
    + '<style:style style:name="ceH" style:family="table-cell"><style:text-properties fo:font-weight="bold"/></style:style>'
    + '<style:style style:name="ceW" style:family="table-cell"><style:table-cell-properties fo:wrap-option="wrap" style:vertical-align="top"/></style:style>'
    + [...tStyles.values()].map((s) => `<style:style style:name="${s.name}" style:family="text"><style:text-properties${s.bold ? ' fo:font-weight="bold"' : ''}${s.italic ? ' fo:font-style="italic"' : ''}${s.underline ? ' style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"' : ''}${s.strike ? ' style:text-line-through-style="solid"' : ''}${s.color ? ` fo:color="#${HEX[s.color]}"` : ''}/></style:style>`).join('');
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2"';
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Karten">${widths.map((_, i) => `<table:table-column table:style-name="co${i + 1}"/>`).join('')}${body}</table:table></office:spreadsheet></office:body></office:document-content>`;
  return zip([
    { name: 'mimetype', text: 'application/vnd.oasis.opendocument.spreadsheet' },
    { name: 'META-INF/manifest.xml', text: `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet" manifest:version="1.2"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>` },
    { name: 'content.xml', text: content },
    { name: 'styles.xml', text: `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles/></office:document-styles>` },
  ]);
}

// ---------- CSV (Semikolon, UTF-8 mit BOM – öffnet in Excel direkt richtig) ----------
function csv(rows) {
  const q = (v) => (/[";\n\r]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return new Blob(['﻿' + [HEAD, ...rows].map((r) => r.map(q).join(';')).join('\r\n') + '\r\n'], { type: 'text/csv' });
}

export function exportCards(cards, deckName, format, baseName) {
  const rows = cardRows(cards, deckName);
  const blob = format === 'ods' ? ods(rows) : format === 'csv' ? csv(rows) : xlsx(rows);
  const type = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ods: 'application/vnd.oasis.opendocument.spreadsheet', csv: 'text/csv' }[format];
  const file = new Blob([blob], { type });
  const name = `${baseName.replace(/[\\/:*?"<>|]+/g, '-')}.${format}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return name;
}
