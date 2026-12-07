// Text-Darstellung: HTML-Schutz, Lückentext, Furigana, Zeilenumbrüche.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Lückentext: {{c1::Antwort}} oder {{c1::Antwort::Hinweis}} ----------
const CLOZE_RE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;

export function clozeNumbers(text) {
  const nums = new Set();
  for (const m of String(text || '').matchAll(CLOZE_RE)) nums.add(Number(m[1]));
  return [...nums].sort((a, b) => a - b);
}
export const hasCloze = (text) => clozeNumbers(text).length > 0;

function renderCloze(html, n, reveal) {
  return html.replace(CLOZE_RE, (_, num, answer, hint) => {
    if (Number(num) !== n) return answer;
    if (reveal) return `<span class="cloze">${answer}</span>`;
    return `<span class="cloze">[${hint || '…'}]</span>`;
  });
}

// ---------- Furigana ----------
// 日本語[にほんご] → Lesung über den Kanji direkt vor der Klammer.
// Mit Leerzeichen davor: "… お茶[おちゃ]" → ganzes Wort bis zum Leerzeichen (nur nach echtem Leerzeichen,
// nicht am Textanfang – dort gilt die Lesung nur für die Kanji: お辞儀[じぎ]).
const KANJI = '\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF々〆ヶ';
const HAS_KANJI = new RegExp(`[${KANJI}]`);
const FURI_SPACE_RE = /([ 　])([^\s<>\[\]]+)\[([^\[\]<>\n]+)\]/g;
const FURI_KANJI_RE = new RegExp(`([${KANJI}]+)\\[([^\\[\\]<>\\n]+)\\]`, 'g');

// Kanji gefärbt/fett, Lesung danach: <span …>日本</span>[にほん] → Lesung trotzdem über die Kanji
const FURI_TAG_RE = new RegExp(`([${KANJI}]+)((?:</span>|</b>|</i>|</u>|</s>)+)\\[([^\\[\\]<>\\n]+)\\]`, 'g');

function renderFurigana(html) {
  html = html.replace(FURI_TAG_RE, (_, base, tags, reading) => `<ruby>${base}<rt>${reading}</rt></ruby>${tags}`);
  html = html.replace(FURI_SPACE_RE, (m, pre, base, reading) =>
    HAS_KANJI.test(base) ? `<ruby>${base}<rt>${reading}</rt></ruby>` : m);
  return html.replace(FURI_KANJI_RE, (_, base, reading) => `<ruby>${base}<rt>${reading}</rt></ruby>`);
}

// ---------- Farbe und Fettschrift ----------
// {rot:Text} · {blau:Text} · … · **fett** · *kursiv* · __unterstrichen__ · ~~durchgestrichen~~
export const COLORS = ['rot', 'orange', 'gelb', 'grün', 'blau', 'lila', 'grau'];
const COLOR_RE = /\{(rot|orange|gelb|grün|gruen|blau|lila|grau):([^{}]*?)\}/g;
const BOLD_RE = /\*\*([^*\n][^*]*?)\*\*/g;
const ITALIC_RE = /\*([^*\n]+?)\*/g;
const UNDER_RE = /__([^_\n][^_]*?)__/g;
const STRIKE_RE = /~~([^~\n][^~]*?)~~/g;
export function renderFormat(html) {
  let prev;
  do { prev = html; html = html.replace(COLOR_RE, (_, c, t) => `<span class="fc-${c === 'gruen' ? 'grün' : c}">${t}</span>`); } while (html !== prev);
  return html.replace(BOLD_RE, '<b>$1</b>').replace(ITALIC_RE, '<i>$1</i>').replace(UNDER_RE, '<u>$1</u>').replace(STRIKE_RE, '<s>$1</s>');
}
export function stripFormat(t) {
  let prev;
  do { prev = t; t = t.replace(COLOR_RE, '$2'); } while (t !== prev);
  return t.replace(BOLD_RE, '$1').replace(ITALIC_RE, '$1').replace(UNDER_RE, '$1').replace(STRIKE_RE, '$1');
}

// Text → sicheres HTML. opts.cloze = Nummer der abgefragten Lücke, opts.reveal = Lösung zeigen.
export function render(text, opts = {}) {
  let html = renderFormat(esc(text)); // Farbe innerhalb von Lücken
  if (opts.cloze) html = renderCloze(html, opts.cloze, opts.reveal);
  else html = html.replace(CLOZE_RE, (_, n, answer) => answer);
  html = renderFormat(html); // Lücken innerhalb von Farbe
  html = renderFurigana(html);
  return renderLines(html);
}

// ---------- Zeilen und Aufzählungen ----------
// Zeilen, die mit „1. “ bzw. „1) “ beginnen → nummerierte Liste; mit „- “ oder „• “ → Punkt-Liste
export const OL_RE = /^(\d+)[.)][ \u00a0]+(.*)$/;
export const UL_RE = /^[-•][ \u00a0]+(.*)$/;
export function renderLines(html) {
  const lines = html.split(/\r?\n/);
  const parts = []; // { list: true, html } oder { html }
  for (let i = 0; i < lines.length;) {
    const ol = lines[i].match(OL_RE), ul = !ol && lines[i].match(UL_RE);
    if (!ol && !ul) { parts.push({ html: lines[i] }); i++; continue; }
    const re = ol ? OL_RE : UL_RE, items = [];
    while (i < lines.length && re.test(lines[i]) && !(ol && UL_RE.test(lines[i]))) {
      const m = lines[i].match(re);
      items.push(ol ? m[2] : m[1]);
      i++;
    }
    const start = ol ? Number(ol[1]) : 1;
    parts.push({ list: true, html: ol
      ? `<ol class="list"${start !== 1 ? ` start="${start}"` : ''}>${items.map((x) => `<li>${x}</li>`).join('')}</ol>`
      : `<ul class="list">${items.map((x) => `<li>${x}</li>`).join('')}</ul>` });
  }
  let out = '';
  parts.forEach((p, i) => {
    if (i && !p.list && !parts[i - 1].list) out += '<br>';
    out += p.html;
  });
  return out;
}

// Text zum Vorlesen: ohne Lesungen und Markierungen.
export function speechText(text, opts = {}) {
  let t = stripFormat(String(text || ''));
  t = t.replace(CLOZE_RE, (_, num, answer) => (opts.cloze && Number(num) === opts.cloze && !opts.reveal ? ' … ' : answer));
  t = t.replace(/\[[぀-ヿー・ ]+\]/g, ''); // nur Kana-Lesungen entfernen
  return t.replace(/\s+/g, ' ').trim();
}

// Rückseite: alles nach der ersten Leerzeile ist Zusatzinfo (erscheint nur mit der Antwort)
export function splitExtra(text) {
  const parts = String(text || '').split(/\n[ \t]*\n/);
  return [parts[0].trim(), parts.slice(1).join('\n\n').trim()];
}

// Sortierschlüssel: Furigana-Lesung statt Kanji (迷[まよ]う → まよう), ohne Markierungen
export function sortKey(text) {
  let t = stripFormat(String(text || '')).split('\n')[0];
  t = t.replace(CLOZE_RE, (_, n, answer) => answer);
  t = t.replace(FURI_SPACE_RE, (m, pre, base, reading) => (HAS_KANJI.test(base) ? pre + reading : m));
  t = t.replace(FURI_KANJI_RE, (_, base, reading) => reading);
  return t.trim().toLocaleLowerCase();
}

// Klartext für Listen und Duplikatsuche
export function plain(text) {
  return speechText(text).replace(/\s+/g, ' ').trim();
}
