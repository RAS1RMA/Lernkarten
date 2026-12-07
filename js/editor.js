// Karten-Editor mit direkter Formatierung (fett, kursiv, Farben, Listen …).
// Gespeichert wird weiterhin als Text mit Markierungen ({rot:…}, **…**, „1. “ …) –
// so bleiben Import, Export und Abgleich unverändert. Furigana [ ] und Lücken {{c1::}} bleiben im Editor als Text sichtbar.
import { esc, renderFormat, OL_RE, UL_RE } from './text.js';
import { runsToMarkup, colorName } from './sheets.js';

// Farben, die der Editor beim Einfärben setzt (helle Fassung; die Darstellung passt CSS an hell/dunkel an)
export const EDIT_HEX = { rot: '#c0392b', orange: '#c25e00', gelb: '#a07800', grün: '#1e8449', blau: '#1f5fbf', lila: '#7d3c98', grau: '#707070' };
export const NO_COLOR = '#000001'; // „Farbe entfernen“
const HEX_NAME = Object.fromEntries(Object.entries(EDIT_HEX).map(([k, v]) => [v, k]));

// ---------- Text mit Markierungen → Editor-HTML ----------
export function markupToHtml(text) {
  const lines = renderFormat(esc(String(text || ''))).split(/\r?\n/);
  let out = '';
  for (let i = 0; i < lines.length;) {
    const ol = lines[i].match(OL_RE), ul = !ol && lines[i].match(UL_RE);
    if (!ol && !ul) { out += `<div>${lines[i] || '<br>'}</div>`; i++; continue; }
    const re = ol ? OL_RE : UL_RE, items = [];
    while (i < lines.length && re.test(lines[i]) && !(ol && UL_RE.test(lines[i]))) {
      const m = lines[i].match(re);
      items.push(ol ? m[2] : m[1]);
      i++;
    }
    const tag = ol ? 'ol' : 'ul';
    out += `<${tag}${ol && ol[1] !== '1' ? ` start="${ol[1]}"` : ''}>${items.map((x) => `<li>${x || '<br>'}</li>`).join('')}</${tag}>`;
  }
  return out;
}

// ---------- Editor-HTML → Text mit Markierungen ----------
function toHex(c) {
  if (!c) return null;
  c = c.trim().toLowerCase();
  if (c.startsWith('#')) return c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c;
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : null;
}
const colorOf = (hex) => (hex === NO_COLOR ? null : HEX_NAME[hex] || colorName(hex));
const BLOCKS = new Set(['DIV', 'P', 'LI', 'OL', 'UL', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'PRE']);

function styleFmt(el, fmt) {
  const f = { ...fmt };
  const tag = el.tagName;
  if (tag === 'B' || tag === 'STRONG') f.bold = true;
  if (tag === 'I' || tag === 'EM') f.italic = true;
  if (tag === 'U') f.underline = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') f.strike = true;
  if (tag === 'FONT' && el.getAttribute('color')) f.color = colorOf(toHex(el.getAttribute('color')));
  const cls = [...el.classList].find((c) => c.startsWith('fc-'));
  if (cls) f.color = cls.slice(3);
  const st = el.style;
  if (st) {
    if (st.fontWeight) f.bold = st.fontWeight === 'bold' || Number(st.fontWeight) >= 600;
    if (st.fontStyle) f.italic = st.fontStyle === 'italic' || st.fontStyle === 'oblique';
    const td = st.textDecorationLine || st.textDecoration;
    if (td) { f.underline = td.includes('underline'); f.strike = td.includes('line-through'); }
    if (st.color) f.color = colorOf(toHex(st.color));
  }
  return f;
}

export function htmlToMarkup(root) {
  const runs = [];
  const nl = () => runs.push({ text: '\n', fmt: {} });
  const endsWithNl = () => !runs.length || runs[runs.length - 1].text.endsWith('\n');
  const walk = (node, fmt, listInfo) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { runs.push({ text: n.nodeValue.replace(/ /g, ' '), fmt }); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === 'BR') {
        // abschließendes <br> in einem Block mit Inhalt ist nur Platzhalter
        const parent = n.parentNode;
        const isLast = !n.nextSibling && parent !== root && BLOCKS.has(parent.tagName);
        const blockHasText = isLast && parent.textContent.length > 0;
        if (!blockHasText) nl();
        continue;
      }
      const f = styleFmt(n, fmt);
      if (tag === 'OL' || tag === 'UL') {
        if (!endsWithNl()) nl();
        walk(n, f, { ordered: tag === 'OL', n: Number(n.getAttribute('start') || 1) });
        if (!endsWithNl()) nl();
        continue;
      }
      if (BLOCKS.has(tag)) {
        if (tag === 'LI' && !n.textContent.trim()) continue; // leerer Listenpunkt
        if (!endsWithNl()) nl();
        if (tag === 'LI' && listInfo) runs.push({ text: listInfo.ordered ? `${listInfo.n++}. ` : '- ', fmt: {} });
        walk(n, f, listInfo);
        if (!endsWithNl()) nl();
        continue;
      }
      walk(n, f, listInfo);
    }
  };
  walk(root, {}, null);
  return runsToMarkup(runs).replace(/[ \t]+\n/g, '\n').replace(/\n+$/, '').replace(/^\n+/, '');
}

// ---------- Editor einrichten ----------
export function setupEditor(el, onChange) {
  el.contentEditable = 'true';
  el.spellcheck = true;
  el.addEventListener('input', onChange);
  // Nur reinen Text einfügen (keine fremden Schriften/Farben aus Webseiten)
  el.addEventListener('paste', (e) => {
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, t);
  });
  el.addEventListener('drop', (e) => e.preventDefault());
}

export function applyFormat(el, f) {
  el.focus();
  try { document.execCommand('styleWithCSS', false, false); } catch { /* egal */ }
  const CMD = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough', ol: 'insertOrderedList', ul: 'insertUnorderedList' };
  if (CMD[f]) document.execCommand(CMD[f]);
  else if (f === 'none') document.execCommand('foreColor', false, NO_COLOR);
  else if (EDIT_HEX[f]) document.execCommand('foreColor', false, EDIT_HEX[f]);
}
