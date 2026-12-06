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

// ---------- Formatierung → Markierungen {farbe:Text} und **fett** ----------
// Beliebige Farbe wird der nächsten App-Farbe zugeordnet; Schwarz/Weiß/automatisch = keine Farbe.
export function colorName(hex) {
  if (!hex) return null;
  hex = hex.replace('#', '').slice(-6);
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  const r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (sat < 0.2 || d < 0.12) return l > 0.25 && l < 0.8 ? 'grau' : null;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 330) return 'rot';
  if (h < 40) return 'orange';
  if (h < 70) return 'gelb';
  if (h < 170) return 'grün';
  if (h < 260) return 'blau';
  return 'lila';
}
const FLAGS = ['bold', 'italic', 'underline', 'strike'];
const sameFmt = (a, b) => FLAGS.every((f) => !!a?.[f] === !!b?.[f]) && (a?.color || null) === (b?.color || null);
// runs: [{ text, fmt: { bold, color } }] → Text mit Markierungen
export function runsToMarkup(runs) {
  const merged = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = merged[merged.length - 1];
    if (last && sameFmt(last.fmt, r.fmt)) last.text += r.text; else merged.push({ text: r.text, fmt: r.fmt || {} });
  }
  return merged.map(({ text, fmt }) => {
    if (!FLAGS.some((f) => fmt[f]) && !fmt.color) return text;
    return text.split('\n').map((line) => {
      const m = line.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!m[2]) return line;
      let core = m[2];
      if (fmt.bold) core = `**${core}**`;
      if (fmt.italic) core = `*${core}*`;
      if (fmt.underline) core = `__${core}__`;
      if (fmt.strike) core = `~~${core}~~`;
      if (fmt.color) core = `{${fmt.color}:${core}}`;
      return m[1] + core + m[3];
    }).join('\n');
  }).join('');
}

// ---------- XLSX ----------
// Standard-Office-Designfarben (theme-Index) und alte Farbtabelle (indexed)
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00',
  '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080'];
function xlsxFont(el) {
  // <font> bzw. <rPr>: <b/>, <color rgb|theme|indexed>
  if (!el) return {};
  const on = (name) => { const e = kids(el, name)[0]; return !!e && !['0', 'false', 'none'].includes(e.getAttribute('val')); };
  const bold = on('b'), italic = on('i'), underline = on('u'), strike = on('strike');
  const c = kids(el, 'color')[0];
  let hex = null;
  if (c) {
    if (c.getAttribute('rgb')) hex = c.getAttribute('rgb');
    else if (c.getAttribute('theme') != null) hex = THEME[Number(c.getAttribute('theme'))];
    else if (c.getAttribute('indexed') != null) hex = INDEXED[Number(c.getAttribute('indexed'))];
  }
  return { bold, italic, underline, strike, color: colorName(hex) };
}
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
// Zelltext als Abschnitte: <t> direkt oder <r><rPr/><t/></r>; Lautschrift <rPh> auslassen
function xlsxRuns(el) {
  const rs = kids(el, 'r');
  if (!rs.length) return [{ text: kids(el, 't').map((t) => t.textContent).join(''), fmt: null }];
  return rs.map((r) => ({ text: kids(r, 't').map((t) => t.textContent).join(''), fmt: kids(r, 'rPr')[0] ? xlsxFont(kids(r, 'rPr')[0]) : null }));
}
// fmt null = Zellformat übernehmen
const applyCellFmt = (runs, cellFmt) => runsToMarkup(runs.map((r) => ({ text: r.text, fmt: r.fmt || cellFmt })));

async function readXlsx(buf) {
  const zip = await readZip(buf);
  const wb = parseXml(await zip.text('xl/workbook.xml'));
  const relsXml = await zip.text('xl/_rels/workbook.xml.rels');
  const rels = {};
  if (relsXml) for (const r of all(parseXml(relsXml), 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');

  const shared = [];
  const ssXml = await zip.text('xl/sharedStrings.xml');
  if (ssXml) for (const si of kids(parseXml(ssXml).documentElement, 'si')) shared.push(xlsxRuns(si));

  // Zellformate: cellXfs[s] → fonts[fontId]
  const cellFmts = [];
  const stylesXml = await zip.text('xl/styles.xml');
  if (stylesXml) {
    const st = parseXml(stylesXml);
    const fontsEl = all(st, 'fonts')[0];
    const fonts = fontsEl ? kids(fontsEl, 'font').map(xlsxFont) : [];
    const xfsEl = all(st, 'cellXfs')[0];
    if (xfsEl) for (const xf of kids(xfsEl, 'xf')) cellFmts.push(fonts[Number(xf.getAttribute('fontId') || 0)] || {});
  }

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
        const cellFmt = cellFmts[Number(c.getAttribute('s') || 0)] || {};
        let runs;
        if (t === 's') runs = shared[Number(v)] || [];
        else if (t === 'inlineStr') runs = xlsxRuns(kids(c, 'is')[0] || c);
        else if (t === 'b') runs = [{ text: v === '1' ? 'WAHR' : 'FALSCH', fmt: null }];
        else if (t === 'str' || t === 'e') runs = [{ text: v, fmt: null }];
        else runs = [{ text: cleanNumber(v), fmt: null }];
        row[ci] = applyCellFmt(runs, cellFmt);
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

const STYLE_NS = 'urn:oasis:names:tc:opendocument:xmlns:style:1.0';
const FO_NS = 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0';

// Stile (automatisch + benannt) → { bold, color }, mit Vererbung über parent-style-name
function odsStyles(docs) {
  const raw = {};
  for (const doc of docs) for (const st of all(doc, 'style')) {
    if (st.namespaceURI !== STYLE_NS) continue;
    const tp = kids(st, 'text-properties')[0];
    const own = {};
    if (tp) {
      const w = tp.getAttributeNS(FO_NS, 'font-weight');
      if (w) own.bold = w === 'bold' || Number(w) >= 600;
      const fs = tp.getAttributeNS(FO_NS, 'font-style');
      if (fs) own.italic = fs === 'italic' || fs === 'oblique';
      const us = tp.getAttributeNS(STYLE_NS, 'text-underline-style');
      if (us) own.underline = us !== 'none';
      const ls = tp.getAttributeNS(STYLE_NS, 'text-line-through-style');
      if (ls) own.strike = ls !== 'none';
      const c = tp.getAttributeNS(FO_NS, 'color');
      if (c && tp.getAttributeNS(STYLE_NS, 'use-window-font-color') !== 'true') own.color = colorName(c);
    }
    raw[st.getAttributeNS(STYLE_NS, 'name')] = { own, parent: st.getAttributeNS(STYLE_NS, 'parent-style-name') };
  }
  const resolve = (name, depth = 0) => {
    const r = raw[name];
    if (!r || depth > 8) return {};
    return { ...(r.parent ? resolve(r.parent, depth + 1) : {}), ...r.own };
  };
  return resolve;
}

function odsRuns(node, fmt, style, out) {
  for (const n of node.childNodes) {
    if (n.nodeType === 3) out.push({ text: n.nodeValue, fmt });
    else if (n.nodeType === 1) {
      if (n.localName === 's') out.push({ text: ' '.repeat(Number(n.getAttributeNS(TEXT_NS, 'c') || 1)), fmt });
      else if (n.localName === 'tab') out.push({ text: '\t', fmt });
      else if (n.localName === 'line-break') out.push({ text: '\n', fmt });
      else if (n.localName === 'annotation') continue; // Kommentare überspringen
      else {
        const sn = n.getAttributeNS(TEXT_NS, 'style-name');
        odsRuns(n, sn ? { ...fmt, ...style(sn) } : fmt, style, out);
      }
    }
  }
  return out;
}
function odsCell(cell, style) {
  const cs = cell.getAttributeNS(TABLE_NS, 'style-name');
  const cellFmt = cs ? style(cs) : {};
  const ps = kids(cell, 'p').concat(kids(cell, 'h'));
  if (ps.length) {
    const runs = [];
    ps.forEach((p, i) => {
      if (i) runs.push({ text: '\n', fmt: cellFmt });
      const sn = p.getAttributeNS(TEXT_NS, 'style-name');
      odsRuns(p, sn ? { ...cellFmt, ...style(sn) } : cellFmt, style, runs);
    });
    return runsToMarkup(runs);
  }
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
  const stylesXml = await zip.text('styles.xml');
  const style = odsStyles(stylesXml ? [parseXml(stylesXml), doc] : [doc]);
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
        const val = c.localName === 'covered-table-cell' ? '' : odsCell(c, style);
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
