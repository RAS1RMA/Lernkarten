// Tabellen einlesen: .xlsx, .ods, .csv, .tsv, .txt → { sheets: [{ name, rows: string[][] }] }
import { readZip } from './zip.js';

export async function readSpreadsheet(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const buf = await file.arrayBuffer();
  if (ext === 'xlsx' || ext === 'xlsm') return { sheets: await readXlsx(buf) };
  if (ext === 'ods') return { sheets: await readOds(buf) };
  if (['csv', 'tsv', 'txt', 'tab'].includes(ext)) {
    const text = decodeText(buf);
    return { sheets: [{ name: file.name, rows: parseDelimited(text) }] };
  }
  if (ext === 'xls') throw new Error('Das alte Excel-Format .xls wird nicht unterstützt. Bitte in Excel als .xlsx speichern.');
  throw new Error(`Dateityp .${ext} wird nicht unterstützt.`);
}

// ---------- CSV / TSV ----------
function decodeText(buf) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { text = new TextDecoder('windows-1252').decode(buf); }
  return text.replace(/^﻿/, '');
}

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10).join('\n');
  let best = '\t', bestCount = 0;
  for (const d of ['\t', ';', ',', '|']) {
    let count = 0, inQ = false;
    for (const ch of sample) {
      if (ch === '"') inQ = !inQ;
      else if (ch === d && !inQ) count++;
    }
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

export function parseDelimited(text, delim = detectDelimiter(text)) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += ch;
    } else if (ch === '"' && field === '') inQ = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return tidy(rows);
}

// ---------- XML-Hilfen ----------
const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const kids = (el, local) => [...el.children].filter((c) => c.localName === local);
const all = (el, local) => [...el.getElementsByTagNameNS('*', local)];

// ---------- XLSX ----------
function colIndex(ref) {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function cleanNumber(v) {
  const n = Number(v);
  if (!isFinite(n) || v.trim() === '') return v;
  return Number.isInteger(n) ? String(n) : String(parseFloat(n.toPrecision(15)));
}
function richText(el) {
  // <t> direkt oder in <r>, Lautschrift <rPh> auslassen
  return all(el, 't').filter((t) => !t.closest('rPh')).map((t) => t.textContent).join('');
}

async function readXlsx(buf) {
  const zip = await readZip(buf);
  const wb = parseXml(await zip.text('xl/workbook.xml'));
  const relsXml = await zip.text('xl/_rels/workbook.xml.rels');
  const rels = {};
  if (relsXml) for (const r of all(parseXml(relsXml), 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');

  const shared = [];
  const ssXml = await zip.text('xl/sharedStrings.xml');
  if (ssXml) for (const si of kids(parseXml(ssXml).documentElement, 'si')) shared.push(richText(si));

  const sheets = [];
  const sheetEls = all(wb, 'sheet');
  for (let i = 0; i < sheetEls.length; i++) {
    const s = sheetEls[i];
    const rid = s.getAttribute('r:id') || [...s.attributes].find((a) => a.localName === 'id')?.value;
    let target = rels[rid] || `worksheets/sheet${i + 1}.xml`;
    let path = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const xml = await zip.text(path);
    if (!xml) continue;
    const rows = [];
    let nextRow = 0;
    for (const r of all(parseXml(xml), 'row')) {
      const ri = r.getAttribute('r') ? Number(r.getAttribute('r')) - 1 : nextRow;
      nextRow = ri + 1;
      const row = [];
      let nextCol = 0;
      for (const c of kids(r, 'c')) {
        const ci = c.getAttribute('r') ? colIndex(c.getAttribute('r')) : nextCol;
        nextCol = ci + 1;
        const t = c.getAttribute('t');
        const v = kids(c, 'v')[0]?.textContent ?? '';
        let val;
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = richText(kids(c, 'is')[0] || c);
        else if (t === 'b') val = v === '1' ? 'WAHR' : 'FALSCH';
        else if (t === 'str' || t === 'e') val = v;
        else val = cleanNumber(v);
        row[ci] = val;
      }
      rows[ri] = Array.from(row, (x) => x ?? '');
    }
    sheets.push({ name: s.getAttribute('name') || `Blatt ${i + 1}`, rows: tidy(Array.from(rows, (x) => x ?? [])) });
  }
  if (!sheets.length) throw new Error('Keine Tabellenblätter gefunden.');
  return sheets;
}

// ---------- ODS ----------
const TABLE_NS = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const OFFICE_NS = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const TEXT_NS = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';

function odsText(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) out += n.nodeValue;
    else if (n.nodeType === 1) {
      if (n.localName === 's') out += ' '.repeat(Number(n.getAttributeNS(TEXT_NS, 'c') || 1));
      else if (n.localName === 'tab') out += '\t';
      else if (n.localName === 'line-break') out += '\n';
      else if (n.localName === 'annotation') continue; // Kommentare überspringen
      else out += odsText(n);
    }
  }
  return out;
}
function odsCell(cell) {
  const ps = kids(cell, 'p').concat(kids(cell, 'h'));
  if (ps.length) return ps.map(odsText).join('\n');
  const v = cell.getAttributeNS(OFFICE_NS, 'value') ?? cell.getAttributeNS(OFFICE_NS, 'string-value');
  return v ?? '';
}
function odsRows(table) {
  // Zeilen können in Gruppen/Kopfzeilen verschachtelt sein
  const out = [];
  const walk = (el) => {
    for (const ch of el.children) {
      if (ch.localName === 'table-row') out.push(ch);
      else if (['table-row-group', 'table-header-rows', 'table-rows'].includes(ch.localName)) walk(ch);
    }
  };
  walk(table);
  return out;
}

async function readOds(buf) {
  const zip = await readZip(buf);
  const xml = await zip.text('content.xml');
  if (!xml) throw new Error('content.xml fehlt – ist das wirklich eine .ods-Datei?');
  const doc = parseXml(xml);
  const sheets = [];
  for (const table of all(doc, 'table')) {
    if (table.namespaceURI !== TABLE_NS || table.parentElement?.localName !== 'spreadsheet') continue;
    const rows = [];
    let pendingEmptyRows = 0;
    for (const r of odsRows(table)) {
      const repRows = Number(r.getAttributeNS(TABLE_NS, 'number-rows-repeated') || 1);
      const row = [];
      let pendingEmptyCells = 0;
      for (const c of r.children) {
        if (c.localName !== 'table-cell' && c.localName !== 'covered-table-cell') continue;
        const rep = Number(c.getAttributeNS(TABLE_NS, 'number-columns-repeated') || 1);
        const val = c.localName === 'covered-table-cell' ? '' : odsCell(c);
        if (val === '') { pendingEmptyCells += rep; continue; }
        for (let k = 0; k < pendingEmptyCells; k++) row.push('');
        pendingEmptyCells = 0;
        for (let k = 0; k < Math.min(rep, 1000); k++) row.push(val);
      }
      if (!row.length) { pendingEmptyRows += repRows; continue; }
      for (let k = 0; k < pendingEmptyRows; k++) rows.push([]);
      pendingEmptyRows = 0;
      for (let k = 0; k < Math.min(repRows, 10000); k++) rows.push(row.slice());
    }
    sheets.push({ name: table.getAttributeNS(TABLE_NS, 'name') || `Blatt ${sheets.length + 1}`, rows: tidy(rows) });
  }
  if (!sheets.length) throw new Error('Keine Tabellenblätter gefunden.');
  return sheets;
}

// ---------- Aufräumen: leere Zeilen am Ende, gleiche Spaltenzahl ----------
function tidy(rows) {
  rows = rows.map((r) => (r || []).map((c) => String(c ?? '')));
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  let width = 0;
  for (const r of rows) {
    let w = r.length;
    while (w > 0 && r[w - 1].trim() === '') w--;
    width = Math.max(width, w);
  }
  return rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}
