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
// Anki-Form mit Leerzeichen davor: " お茶[おちゃ]" → ganzes Wort bis zum Leerzeichen.
const KANJI = '\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF々〆ヶ';
const HAS_KANJI = new RegExp(`[${KANJI}]`);
const FURI_SPACE_RE = /(^|[ 　\n])([^\s<>\[\]]+)\[([^\[\]<>\n]+)\]/g;
const FURI_KANJI_RE = new RegExp(`([${KANJI}]+)\\[([^\\[\\]<>\\n]+)\\]`, 'g');

function renderFurigana(html) {
  html = html.replace(FURI_SPACE_RE, (m, pre, base, reading) =>
    HAS_KANJI.test(base) ? `${pre === ' ' ? '' : pre}<ruby>${base}<rt>${reading}</rt></ruby>` : m);
  return html.replace(FURI_KANJI_RE, (_, base, reading) => `<ruby>${base}<rt>${reading}</rt></ruby>`);
}

// Text → sicheres HTML. opts.cloze = Nummer der abgefragten Lücke, opts.reveal = Lösung zeigen.
export function render(text, opts = {}) {
  let html = esc(text);
  if (opts.cloze) html = renderCloze(html, opts.cloze, opts.reveal);
  else html = html.replace(CLOZE_RE, (_, n, answer) => answer);
  html = renderFurigana(html);
  return html.replace(/\r?\n/g, '<br>');
}

// Text zum Vorlesen: ohne Lesungen und Markierungen.
export function speechText(text, opts = {}) {
  let t = String(text || '');
  t = t.replace(CLOZE_RE, (_, num, answer) => (opts.cloze && Number(num) === opts.cloze && !opts.reveal ? ' … ' : answer));
  t = t.replace(/\[[぀-ヿー・ ]+\]/g, ''); // nur Kana-Lesungen entfernen
  return t.replace(/\s+/g, ' ').trim();
}

// Klartext für Listen und Duplikatsuche
export function plain(text) {
  return speechText(text).replace(/\s+/g, ' ').trim();
}
