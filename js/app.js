import * as S from './store.js';
import { render, speechText, plain, esc, hasCloze, clozeNumbers, stripFormat, COLORS, splitExtra, sortKey } from './text.js';
import { preview, formatIvl, DAY } from './fsrs.js';
import { readSpreadsheet } from './sheets.js';
import * as Sync from './sync.js';
import { HELP_HTML } from './help.js';
import { exportCards } from './export.js';
import * as Backup from './backup.js';
import { markupToHtml, htmlToMarkup, setupEditor, applyFormat } from './editor.js';

export const APP_VERSION = '0.9.5';
const view = document.getElementById('view');
const $ = (sel, root = view) => root.querySelector(sel);
const $$ = (sel, root = view) => [...root.querySelectorAll(sel)];

// ---------- Hilfen ----------
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
const go = (hash) => { location.hash = hash; };

const LANGS = [
  ['', '– keine –'], ['de-DE', 'Deutsch'], ['de-AT', 'Deutsch (Österreich)'], ['en-GB', 'Englisch (UK)'],
  ['en-US', 'Englisch (US)'], ['fr-FR', 'Französisch'], ['it-IT', 'Italienisch'], ['es-ES', 'Spanisch'],
  ['ja-JP', 'Japanisch'], ['zh-CN', 'Chinesisch'], ['ko-KR', 'Koreanisch'], ['nl-NL', 'Niederländisch'],
  ['pt-PT', 'Portugiesisch'], ['ru-RU', 'Russisch'], ['sv-SE', 'Schwedisch'],
];
const langOptions = (sel) => LANGS.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');

function speak(text, lang) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (lang) {
    u.lang = lang;
    const voices = speechSynthesis.getVoices();
    const norm = (l) => l.replace('_', '-').toLowerCase();
    const v = voices.find((x) => norm(x.lang) === lang.toLowerCase()) || voices.find((x) => norm(x.lang).startsWith(lang.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
  }
  speechSynthesis.speak(u);
}
if ('speechSynthesis' in window) speechSynthesis.getVoices();

// ---------- Export als Tabelle ----------
const fmtOptions = () => {
  const cur = localStorage.getItem('exportFmt') || 'xlsx';
  return [['xlsx', 'Excel (.xlsx)'], ['ods', 'LibreOffice (.ods)'], ['csv', 'CSV (.csv)']]
    .map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`).join('');
};
function doExport(deckId, format) {
  localStorage.setItem('exportFmt', format);
  const decks = deckId ? [S.col.decks[deckId]] : S.liveDecks();
  const cards = decks.flatMap((d) => S.cardsOfDeck(d.id));
  if (!cards.length) { toast('Keine Karten zum Exportieren'); return; }
  const name = (id) => S.col.decks[id]?.name || '';
  const today = new Date().toISOString().slice(0, 10);
  const file = exportCards(cards, name, format, `${deckId ? decks[0].name : 'Lernkarten'} ${today}`);
  toast(`${cards.length} Karten exportiert: ${file}`);
}

const TYPE_LABEL = { basic: 'Normal', reverse: 'Normal + Umkehrkarte', cloze: 'Lückentext' };

// ---------- Lern-Warteschlange ----------
// revDir: 'both' | 'f' (nur Vorderseite → Rückseite) | 'r' (nur Rückseite → Vorderseite)
function deckItems(deck) {
  const deckId = deck.id, dir = deck.revDir || 'both';
  const out = [];
  for (const it of Object.values(S.col.items)) {
    if (it.del) continue;
    const c = S.col.cards[it.cardId];
    if (!c || c.del || c.deckId !== deckId) continue;
    if (c.type === 'reverse' && dir !== 'both' && it.v !== dir) continue;
    out.push(it);
  }
  return out;
}
// Lernstand einer Karte (nur die Richtungen, die der Stapel abfragt)
const MATURE_DAYS = 21;
const STATUS_LABEL = { new: 'Neu', learn: 'Lernphase', due: 'Fällig', young: 'Gelernt', mature: 'Gefestigt' };
function cardItems(card, deck) {
  const dir = deck.revDir || 'both';
  return S.itemsOfCard(card).filter((it) => !it.del && !(card.type === 'reverse' && dir !== 'both' && it.v !== dir));
}
function cardStatus(card, deck, now = Date.now()) {
  const its = cardItems(card, deck);
  const end = S.nextDayStart(now);
  const st = { items: its, hard: its.some((i) => (i.lapses || 0) >= 2 || (i.state !== 0 && i.d >= 8)) };
  if (!its.length || its.every((i) => i.state === 0)) st.key = 'new';
  else if (its.some((i) => i.state === 1 || i.state === 3)) st.key = 'learn';
  else if (its.some((i) => i.state === 2 && i.due < end)) st.key = 'due';
  else if (its.every((i) => i.state === 0 || i.s >= MATURE_DAYS)) st.key = 'mature';
  else st.key = 'young';
  const pending = its.filter((i) => i.state !== 0).map((i) => i.due);
  st.next = pending.length ? Math.min(...pending) : 0;
  return st;
}
const FILTERS = {
  all: ['Alle Karten', () => true],
  new: ['Neu (nicht gelernt)', (st) => st.key === 'new'],
  learn: ['In Lernphase', (st) => st.key === 'learn'],
  due: ['Heute fällig', (st) => st.key === 'due' || st.key === 'learn'],
  hard: ['Schwierig', (st) => st.hard],
  young: ['Gelernt (noch jung)', (st) => st.key === 'young'],
  mature: ['Gefestigt (≥ 3 Wochen)', (st) => st.key === 'mature'],
  started: ['Schon gelernt (alle)', (st) => st.key !== 'new'],
};
const nextText = (st, now = Date.now()) => {
  if (!st.next) return '';
  const ms = st.next - now;
  return ms <= 0 ? 'jetzt' : 'in ' + formatIvl(ms);
};
// Gezielt lernen: Warteschlange aus Element-IDs
let custom = null;
function startCustom(deck, cards) {
  const ids = cards.flatMap((c) => cardItems(c, deck)).map((i) => i.id);
  if (!ids.length) { toast('Keine Karten ausgewählt'); return; }
  custom = { deckId: deck.id, queue: ids, total: ids.length };
  go(`#/learn/${deck.id}/gezielt`);
}

function counts(deck, now = Date.now()) {
  const end = S.nextDayStart(now);
  let learn = 0, due = 0, nw = 0;
  for (const it of deckItems(deck)) {
    if ((it.state === 1 || it.state === 3) && it.due < end) learn++;
    else if (it.state === 2 && it.due < end) due++;
    else if (it.state === 0) nw++;
  }
  const newLeft = Math.max(0, (deck.newPerDay ?? 20) - S.newIntroducedToday(deck.id, now));
  return { learn, due, new: Math.min(nw, newLeft), total: nw };
}
function nextItem(deck, lastId, now = Date.now()) {
  const items = deckItems(deck);
  const end = S.nextDayStart(now);
  const pick = (list) => list.find((it) => it.id !== lastId) || null;

  const learning = items.filter((it) => it.state === 1 || it.state === 3).sort((a, b) => a.due - b.due);
  const learnNow = learning.filter((it) => it.due <= now);
  const reviews = items.filter((it) => it.state === 2 && it.due < end).sort((a, b) => a.due - b.due);

  let next = pick(learnNow) || pick(reviews);
  if (next) return next;

  const newLeft = (deck.newPerDay ?? 20) - S.newIntroducedToday(deck.id, now);
  if (newLeft > 0) {
    const start = S.dayStart(now);
    const touched = new Set(S.liveLog().filter((l) => l.t >= start).map((l) => l.cardId));
    const fresh = items.filter((it) => it.state === 0 && !touched.has(it.cardId))
      .sort((a, b) => (S.col.cards[a.cardId].created - S.col.cards[b.cardId].created) || a.v.localeCompare(b.v));
    if (fresh.length) return fresh[0];
  }
  // Nichts mehr fällig: Lernkarten vorziehen, die heute noch kommen
  const later = learning.filter((it) => it.due < end);
  return pick(later) || later[0] || learnNow[0] || reviews[0] || null;
}

// ---------- Router ----------
let cleanup = null;
function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  const [, page, id, sub] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  try {
    if (page === 'deck') viewDeck(id);
    else if (page === 'learn') viewLearn(id, sub === 'gezielt' && custom?.deckId === id ? custom : null);
    else if (page === 'card') viewCard(id);
    else if (page === 'new') viewCard(null, id);
    else if (page === 'import') viewImport();
    else if (page === 'settings') viewSettings();
    else if (page === 'help') view.innerHTML = `<div class="help">${HELP_HTML}</div>`;
    else viewHome();
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="panel"><b>Fehler:</b> ${esc(e.message)}</div><a class="btn" href="#/">Zur Startseite</a>`;
  }
}

// ---------- Startseite ----------
function viewHome() {
  const decks = S.liveDecks();
  const n = (v, cls) => `<span class="${cls}${v ? '' : ' zero'}" title="">${v}</span>`;
  view.innerHTML = `
    <div class="row"><h1>Stapel</h1><span class="spacer"></span>
      <button id="addDeck">+ Neuer Stapel</button>
    </div>
    ${decks.length ? `<ul class="decks">${decks.map((d) => {
      const c = counts(d);
      return `<li class="deck">
        <a class="name" href="#/learn/${d.id}">${esc(d.name)}</a>
        <span class="counts" title="Neu · Lernen · Fällig">${n(c.new, 'c-new')}${n(c.learn, 'c-learn')}${n(c.due, 'c-due')}</span>
        <a class="btn icon" href="#/deck/${d.id}" aria-label="Stapel bearbeiten">⋯</a>
      </li>`;
    }).join('')}</ul>
    <p class="muted small"><span class="c-new">Neu</span> · <span class="c-learn">Lernen</span> · <span class="c-due">Fällig</span></p>`
    : `<div class="panel empty"><p>Noch keine Stapel.</p>
       <p class="muted">Lege einen Stapel an oder importiere eine Tabelle (.xlsx, .ods, .csv).</p>
       <div class="row" style="justify-content:center"><a class="btn primary" href="#/import">Tabelle importieren</a><a class="btn" href="#/help">Hilfe</a></div></div>`}
  `;
  $('#addDeck').onclick = () => {
    const name = prompt('Name des neuen Stapels:');
    if (name && name.trim()) { const d = S.createDeck(name); go(`#/deck/${d.id}`); }
  };
}

// ---------- Stapel ansehen / einstellen ----------
function viewDeck(id) {
  const d = S.col.decks[id];
  if (!d || d.del) return go('#/');
  const c = counts(d);
  view.innerHTML = `
    <div class="row"><h1>${esc(d.name)}</h1><span class="spacer"></span>
      <a class="btn primary" id="learnBtn" href="#/learn/${d.id}">Lernen</a>
    </div>
    <p class="muted"><span class="c-new">${c.new} neu</span> · <span class="c-learn">${c.learn} lernen</span> · <span class="c-due">${c.due} fällig</span> · ${S.cardsOfDeck(d.id).length} Karten</p>
    <div id="progress"></div>

    <details class="panel"><summary><b>Stapel-Einstellungen</b></summary>
      <label for="dName">Name</label><input type="text" id="dName" value="${esc(d.name)}">
      <div class="grid2">
        <div><label for="dNew">Neue Karten pro Tag</label><input type="number" id="dNew" min="0" max="9999" value="${d.newPerDay ?? 20}"></div>
        <div><label for="dFuri">Furigana</label><select id="dFuri">
          <option value="always"${d.furigana === 'always' ? ' selected' : ''}>immer anzeigen</option>
          <option value="answer"${d.furigana === 'answer' ? ' selected' : ''}>erst mit der Antwort</option>
          <option value="never"${d.furigana === 'never' ? ' selected' : ''}>nie anzeigen</option>
        </select></div>
        <div><label for="dDir">Umkehrkarten abfragen</label><select id="dDir">
          <option value="both"${(d.revDir || 'both') === 'both' ? ' selected' : ''}>in beide Richtungen</option>
          <option value="f"${d.revDir === 'f' ? ' selected' : ''}>nur Vorderseite → Rückseite</option>
          <option value="r"${d.revDir === 'r' ? ' selected' : ''}>nur Rückseite → Vorderseite</option>
        </select></div>
        <div></div>
        <div><label for="dLF">Sprache Vorderseite (Vorlesen)</label><select id="dLF">${langOptions(d.langFront)}</select></div>
        <div><label for="dLB">Sprache Rückseite (Vorlesen)</label><select id="dLB">${langOptions(d.langBack)}</select></div>
      </div>
      <label class="check"><input type="checkbox" id="dAuto"${d.autoSpeak ? ' checked' : ''}> Automatisch vorlesen</label>
      <label for="dFmt">Stapel als Tabelle exportieren</label>
      <div class="row" style="flex-wrap:nowrap"><select id="dFmt" style="flex:1">${fmtOptions()}</select><button id="dExp">Exportieren</button></div>
      <div class="row" style="margin-top:1rem"><button class="primary" id="dSave">Speichern</button><span class="spacer"></span><button class="danger" id="dDel">Stapel löschen</button></div>
    </details>

    <div class="list-head" id="listHead">
    <div class="row"><h2>Karten</h2><span class="spacer"></span>
      <button id="selToggle">Auswählen</button><a class="btn" href="#/new/${d.id}">+ Karte</a></div>
    <div class="row" style="margin-bottom:.6rem;flex-wrap:nowrap">
      <input type="search" id="q" placeholder="Suchen …" style="flex:1;min-width:0">
      <select id="filter" aria-label="Filter" style="width:auto;max-width:35%">
        ${Object.entries(FILTERS).map(([k, [label]]) => `<option value="${k}"${k === (sessionStorage.getItem('filter:' + d.id) || 'all') ? ' selected' : ''}>${label}</option>`).join('')}
      </select>
      <select id="sort" aria-label="Sortierung" style="width:auto;max-width:35%">
        ${Object.entries(SORTS).map(([k, [label]]) => `<option value="${k}"${k === sortOf(d.id) ? ' selected' : ''}>${label}</option>`).join('')}
      </select>
    </div>
    <div class="row custom-bar" id="customBar" hidden><span id="customInfo" class="small muted"></span></div>
    <div class="panel sel-bar" id="selBar" hidden>
      <div class="row">
        <b id="selCount">0 ausgewählt</b><span class="spacer"></span>
        <button id="selAll">Alle angezeigten</button><button id="selNone">Keine</button>
      </div>
      <div class="row" style="margin-top:.6rem">
        <select id="selMoveTo" style="flex:1;min-width:10rem"><option value="">In Stapel verschieben …</option>
          ${S.liveDecks().filter((x) => x.id !== d.id).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <button id="selMove">Verschieben</button>
        <button id="selLearn">Lernen</button>
        <button class="danger" id="selDel">Löschen</button>
      </div>
    </div>
    <ul class="cards cards-head" id="cardsHead"></ul>
    </div>
    <ul class="cards" id="cardList"></ul>
  `;
  const list = $('#cardList');
  const all = S.cardsOfDeck(d.id);
  let selecting = false;
  const selected = new Set();
  let shown = [];
  const now0 = Date.now();
  const status = new Map(all.map((k) => [k.id, cardStatus(k, d, now0)]));
  {
    const n = { new: 0, learn: 0, due: 0, young: 0, mature: 0 };
    for (const st of status.values()) n[st.key]++;
    const tot = all.length || 1;
    $('#progress').innerHTML = all.length ? `<div class="prog-bar">${['mature', 'young', 'due', 'learn', 'new'].map((k) =>
      n[k] ? `<span class="st-${k}" style="width:${(n[k] / tot) * 100}%" title="${STATUS_LABEL[k]}: ${n[k]}"></span>` : '').join('')}</div>
      <p class="small prog-legend">${['new', 'learn', 'due', 'young', 'mature'].map((k) => `<span><i class="dot st-${k}"></i>${STATUS_LABEL[k]} ${n[k]}</span>`).join('')}</p>` : '';
  }
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const flt = FILTERS[$('#filter').value][1];
    shown = all.filter((k) => flt(status.get(k.id)) && (!q || (k.front + ' ' + k.back + ' ' + (k.tags || []).join(' ')).toLowerCase().includes(q)));
    shown = SORTS[$('#sort').value][1](shown);
    list.classList.toggle('selecting', selecting);
    const sk = $('#sort').value;
    const arrow = (k1, k2) => (sk === k1 ? ' ▲' : sk === k2 ? ' ▼' : '');
    const head = $('#cardsHead');
    head.classList.toggle('selecting', selecting);
    head.innerHTML = `<li>${selecting ? '<span></span>' : ''}
      <button type="button" data-sort="front">Vorderseite${arrow('front', 'frontDesc')}</button>
      <button type="button" data-sort="back">Rückseite${arrow('back', '')}</button>
      <button type="button" data-sort="due">Lernstand${arrow('due', '')}</button></li>`;
    list.innerHTML = shown.slice(0, 500).map((k) => `<li data-id="${k.id}">
        ${selecting ? `<input type="checkbox" aria-label="Karte auswählen"${selected.has(k.id) ? ' checked' : ''}>` : ''}
        ${selecting ? `<span class="clip">${render(k.front)}</span>` : `<a href="#/card/${k.id}" class="clip">${render(k.front)}</a>`}
        <span class="clip muted">${render(splitExtra(k.back)[0])}</span>
        <span class="small muted">${(() => { const st = status.get(k.id); return `<span class="st-label st-${st.key}">${STATUS_LABEL[st.key]}${st.hard ? ' · schwierig' : ''}</span>${st.next ? ` <span title="nächste Wiederholung">${nextText(st)}</span>` : ''}<br>`; })()}${k.type !== 'basic' ? TYPE_LABEL[k.type] + ' · ' : ''}${fmtDate(k.created)}</span>
      </li>`).join('') + (shown.length > 500 ? `<li class="muted small">… ${shown.length - 500} weitere – Suche eingrenzen</li>` : '')
      + (!shown.length ? `<li class="muted">Keine Karten.</li>` : '');
    $('#selBar').hidden = !selecting;
    $('#selToggle').textContent = selecting ? 'Fertig' : 'Auswählen';
    $('#selCount').textContent = `${selected.size} ausgewählt`;
    $('#selDel').disabled = $('#selMove').disabled = $('#selLearn').disabled = !selected.size;
    // Filter oder Suche aktiv: „Lernen“ fragt nur die angezeigten Karten ab
    const filtered = !!($('#filter').value !== 'all' || q);
    const lb = $('#learnBtn');
    lb.textContent = filtered ? `${shown.length} ${shown.length === 1 ? 'Karte' : 'Karten'} lernen` : 'Lernen';
    lb.classList.toggle('disabled', filtered && !shown.length);
    lb.onclick = filtered ? (e) => { e.preventDefault(); if (shown.length) startCustom(d, shown); } : null;
    $('#customBar').hidden = selecting || !filtered;
    $('#customInfo').textContent = shown.length
      ? `Filter aktiv: „Lernen“ fragt nur diese ${shown.length} ${shown.length === 1 ? 'Karte' : 'Karten'} ab – sofort, unabhängig vom Tageslimit.`
      : 'Keine Karten im Filter.';
  };
  list.onclick = (e) => {
    if (!selecting) return;
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const id = li.dataset.id;
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    draw();
  };
  $('#cardsHead').onclick = (e) => {
    const b = e.target.closest('button[data-sort]');
    if (!b) return;
    const cur = $('#sort').value;
    $('#sort').value = b.dataset.sort === 'front' && cur === 'front' ? 'frontDesc' : b.dataset.sort;
    $('#sort').onchange();
  };
  $('#filter').onchange = () => { sessionStorage.setItem('filter:' + d.id, $('#filter').value); draw(); };
  $('#selLearn').onclick = () => startCustom(d, shown.filter((k) => selected.has(k.id)));
  $('#selToggle').onclick = () => { selecting = !selecting; selected.clear(); draw(); };
  $('#selAll').onclick = () => { shown.slice(0, 500).forEach((k) => selected.add(k.id)); draw(); };
  $('#selNone').onclick = () => { selected.clear(); draw(); };
  $('#selDel').onclick = () => {
    const n = selected.size;
    if (!n || !confirm(`${n} ${n === 1 ? 'Karte' : 'Karten'} samt Lernstand löschen?`)) return;
    for (const id of selected) S.deleteCard(S.col.cards[id]);
    selected.clear();
    toast(`${n} ${n === 1 ? 'Karte' : 'Karten'} gelöscht`);
    viewDeck(id);
  };
  $('#selMove').onclick = () => {
    const target = $('#selMoveTo').value;
    const n = selected.size;
    if (!n) return;
    if (!target) { toast('Bitte zuerst den Ziel-Stapel wählen'); return; }
    for (const id of selected) S.updateCard(S.col.cards[id], { deckId: target });
    selected.clear();
    toast(`${n} ${n === 1 ? 'Karte' : 'Karten'} verschoben nach „${S.col.decks[target].name}“`);
    viewDeck(id);
  };
  $('#q').oninput = draw;
  $('#sort').onchange = () => { localStorage.setItem('sort:' + d.id, $('#sort').value); draw(); };
  draw();
  $('#dSave').onclick = () => {
    S.updateDeck(d, {
      name: $('#dName').value.trim() || d.name,
      newPerDay: Math.max(0, Number($('#dNew').value) || 0),
      furigana: $('#dFuri').value, langFront: $('#dLF').value, langBack: $('#dLB').value,
      autoSpeak: $('#dAuto').checked, revDir: $('#dDir').value,
    });
    toast('Gespeichert');
    viewDeck(id);
  };
  $('#dExp').onclick = () => doExport(d.id, $('#dFmt').value);
  $('#dDel').onclick = () => {
    if (confirm(`Stapel „${d.name}“ mit ${all.length} Karten löschen?`)) { S.deleteDeck(d); toast('Stapel gelöscht'); go('#/'); }
  };
}

// ---------- Datum ----------
const fmtDate = (t) => (t ? new Date(t).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
function cardInfo(card) {
  const its = S.itemsOfCard(card);
  const reps = its.reduce((n, i) => n + (i.reps || 0), 0);
  const learned = its.filter((i) => i.state !== 0);
  const next = learned.length ? Math.min(...learned.map((i) => i.due)) : 0;
  return `<p class="small muted" style="margin-top:1rem">Erstellt: ${fmtDate(card.created)} · Geändert: ${fmtDate(card.mod)} ·
    Wiederholungen: ${reps} · ${next ? 'Nächste: ' + fmtDate(next) : 'noch nicht gelernt'}</p>`;
}
// Datum aus Tabelle: 26.11.2026, 26.11.26, 2026-11-26 oder Excel-Seriennummer
function parseDate(v) {
  const s = stripFormat(String(v || '')).trim();
  let m = s.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return new Date(y, m[2] - 1, m[1], 12).getTime(); }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(m[1], m[2] - 1, m[3], 12).getTime();
  const n = Number(s.replace(',', '.'));
  if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000 + 12 * 3600000).getTime();
  return null;
}

// ---------- Sortierung der Kartenliste (pro Stapel auf diesem Gerät gemerkt) ----------
const collator = new Intl.Collator(['ja', 'de'], { sensitivity: 'base', numeric: true });
const byKey = (fn) => (list) => list.map((c) => [fn(c), c]).sort((a, b) => collator.compare(a[0], b[0])).map((x) => x[1]);
const nextDue = (c) => {
  const its = S.itemsOfCard(c).filter((i) => i.state !== 0);
  return its.length ? Math.min(...its.map((i) => i.due)) : Infinity;
};
const SORTS = {
  old: ['Älteste zuerst', (l) => [...l].sort((a, b) => a.created - b.created)],
  new: ['Neueste zuerst', (l) => [...l].sort((a, b) => b.created - a.created)],
  front: ['Vorderseite A–Z', byKey((c) => sortKey(c.front))],
  frontDesc: ['Vorderseite Z–A', (l) => byKey((c) => sortKey(c.front))(l).reverse()],
  back: ['Rückseite A–Z', byKey((c) => sortKey(c.back))],
  due: ['Nächste Wiederholung', (l) => [...l].sort((a, b) => nextDue(a) - nextDue(b))],
  hard: ['Schwierigste zuerst', (l) => [...l].sort((a, b) => {
    const score = (c) => S.itemsOfCard(c).reduce((s, i) => s + (i.lapses || 0) * 10 + (i.d || 0), 0);
    return score(b) - score(a);
  })],
};
const sortOf = (deckId) => (SORTS[localStorage.getItem('sort:' + deckId)] ? localStorage.getItem('sort:' + deckId) : 'old');

// ---------- Karte bearbeiten ----------
function viewCard(cardId, deckIdForNew) {
  const card = cardId ? S.col.cards[cardId] : null;
  if (cardId && (!card || card.del)) return go('#/');
  const deckId = card ? card.deckId : deckIdForNew;
  const decks = S.liveDecks();
  const type = card ? card.type : 'basic';
  view.innerHTML = `
    <h1>${card ? 'Karte bearbeiten' : 'Neue Karte'}</h1>
    <div class="panel">
      <div class="grid2">
        <div><label for="cDeck">Stapel</label><select id="cDeck">${decks.map((d) => `<option value="${d.id}"${d.id === deckId ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
        <div><label for="cType">Kartenart</label><select id="cType">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}"${k === type ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <div class="fmt-bar" id="fmtBar" aria-label="Formatierung für Vorder- und Rückseite">
        <button type="button" data-fmt="bold" title="Fett (⌘B)"><b>F</b></button>
        <button type="button" data-fmt="italic" title="Kursiv (⌘I)"><i style="font-family:Georgia,serif">K</i></button>
        <button type="button" data-fmt="underline" title="Unterstrichen (⌘U)"><u>U</u></button>
        <button type="button" data-fmt="strike" title="Durchgestrichen"><s>S</s></button>
        <button type="button" data-fmt="ol" title="Nummerierte Aufzählung" aria-label="Nummerierte Aufzählung">1.</button>
        <button type="button" data-fmt="ul" title="Punkt-Aufzählung" aria-label="Punkt-Aufzählung">•</button>
        <span class="fmt-sep"></span>
        ${COLORS.map((c) => `<button type="button" class="swatch fc-${c}" data-fmt="${c}" title="${c}" aria-label="Farbe ${c}"></button>`).join('')}
        <button type="button" class="swatch none" data-fmt="none" title="Farbe entfernen" aria-label="Farbe entfernen"></button>
      </div>
      <div class="row" style="align-items:end"><label id="lFront" style="flex:1">Vorderseite</label>
        <button class="icon" id="clozeBtn" type="button" title="Markierten Text zur Lücke machen">[…] Lücke</button></div>
      <div class="editor" id="cFront" role="textbox" aria-multiline="true" aria-labelledby="lFront">${markupToHtml(card ? card.front : '')}</div>
      <label id="lBack">Rückseite</label>
      <div class="editor" id="cBack" role="textbox" aria-multiline="true" aria-labelledby="lBack">${markupToHtml(card ? card.back : '')}</div>
      <label for="cTags">Tags (durch Leerzeichen getrennt)</label>
      <input type="text" id="cTags" value="${esc(card ? (card.tags || []).join(' ') : '')}">
      <p class="small muted">Furigana: Lesung in eckigen Klammern hinter die Kanji, z. B. <code>日本語[にほんご]</code> – erscheint in der Vorschau über den Kanji. Lückentext: <code>{{c1::Antwort}}</code> oder <code>{{c1::Antwort::Hinweis}}</code>.</p>
      <h2>Vorschau</h2>
      <div class="study-card" id="prev" style="font-size:1.2rem;min-height:6rem"></div>
      ${card ? cardInfo(card) : ''}
      <div class="row" style="margin-top:1rem">
        <button class="primary" id="cSave">${card ? 'Speichern' : 'Hinzufügen'}</button>
        ${card ? '' : '<button id="cSaveNext">Hinzufügen + nächste</button>'}
        <span class="spacer"></span>
        ${card ? '<button id="cReset">Lernstand zurücksetzen</button><button class="danger" id="cDel">Löschen</button>' : ''}
      </div>
    </div>`;
  if (!decks.length) { view.innerHTML = '<p>Bitte zuerst einen Stapel anlegen.</p><a class="btn" href="#/">Zurück</a>'; return; }

  const updateLabels = () => {
    const t = $('#cType').value;
    $('#lFront').textContent = t === 'cloze' ? 'Text mit Lücken' : 'Vorderseite';
    $('#lBack').textContent = t === 'cloze' ? 'Zusatzinfo (erscheint mit der Lösung)' : 'Rückseite – nach einer Leerzeile: Zusatzinfo, erscheint nur mit der Antwort';
    $('#clozeBtn').style.visibility = t === 'cloze' ? 'visible' : 'hidden';
    drawPreview();
  };
  const drawPreview = () => {
    const t = $('#cType').value, f = htmlToMarkup($('#cFront')), b = htmlToMarkup($('#cBack'));
    if (t === 'cloze') {
      const n = clozeNumbers(f)[0] || 1;
      $('#prev').innerHTML = `<div>${render(f, { cloze: n, reveal: true })}</div>${b ? `<div class="extra">${render(b)}</div>` : ''}`;
    } else {
      const [main, extra] = splitExtra(b);
      $('#prev').innerHTML = `<div>${render(f)}</div><hr><div>${render(main)}</div>${extra ? `<div class="extra">${render(extra)}</div>` : ''}`;
    }
  };
  $('#cType').onchange = updateLabels;
  setupEditor($('#cFront'), drawPreview);
  setupEditor($('#cBack'), drawPreview);
  updateLabels();

  // Formatierung auf die Markierung im zuletzt benutzten Feld anwenden
  let lastEd = $('#cFront');
  $('#cFront').addEventListener('focus', () => { lastEd = $('#cFront'); });
  $('#cBack').addEventListener('focus', () => { lastEd = $('#cBack'); });
  $$('#fmtBar button').forEach((b) => {
    b.onmousedown = (e) => e.preventDefault(); // Markierung nicht verlieren
    b.onclick = () => {
      // Feld mit der aktuellen Markierung, sonst das zuletzt benutzte
      const anchor = window.getSelection().anchorNode;
      const target = [$('#cFront'), $('#cBack')].find((ed) => anchor && ed.contains(anchor)) || lastEd;
      applyFormat(target, b.dataset.fmt);
      drawPreview();
    };
  });

  $('#clozeBtn').onmousedown = (e) => e.preventDefault();
  $('#clozeBtn').onclick = () => {
    const ed = $('#cFront');
    const selObj = window.getSelection();
    const inside = selObj.rangeCount && ed.contains(selObj.getRangeAt(0).commonAncestorContainer);
    if (!inside) ed.focus();
    const n = (Math.max(0, ...clozeNumbers(htmlToMarkup(ed))) || 0) + 1;
    const sel = (inside && selObj.toString()) || '…';
    document.execCommand('insertText', false, `{{c${n}::${sel}}}`);
    drawPreview();
  };

  const collect = () => {
    let t = $('#cType').value;
    const front = htmlToMarkup($('#cFront')).trim();
    if (!front) { toast('Die Vorderseite ist leer.'); return null; }
    if (t === 'cloze' && !hasCloze(front)) { toast('Lückentext braucht mindestens eine Lücke {{c1::…}}'); return null; }
    return { deckId: $('#cDeck').value, type: t, front, back: htmlToMarkup($('#cBack')).trim(), tags: $('#cTags').value.split(/[\s,;]+/).filter(Boolean) };
  };
  $('#cSave').onclick = () => {
    const data = collect(); if (!data) return;
    if (card) S.updateCard(card, data); else S.createCard(data);
    toast(card ? 'Gespeichert' : 'Karte hinzugefügt');
    go(`#/deck/${data.deckId}`);
  };
  if (!card) $('#cSaveNext').onclick = () => {
    const data = collect(); if (!data) return;
    S.createCard(data);
    toast('Karte hinzugefügt');
    $('#cFront').innerHTML = ''; $('#cBack').innerHTML = ''; $('#cFront').focus(); drawPreview();
  };
  if (card) {
    $('#cDel').onclick = () => { if (confirm('Karte löschen?')) { S.deleteCard(card); toast('Karte gelöscht'); go(`#/deck/${card.deckId}`); } };
    $('#cReset').onclick = () => { if (confirm('Lernstand dieser Karte zurücksetzen? Sie gilt dann wieder als neu.')) { S.resetCard(card); toast('Zurückgesetzt'); } };
  }
}

// ---------- Lernen ----------
function viewLearn(deckId, cust = null) {
  const deck = S.col.decks[deckId];
  if (!deck || deck.del) return go('#/');
  let item = null, revealed = false, lastId = null;
  const undoStack = [];

  const sides = (it) => {
    const card = S.col.cards[it.cardId];
    const lf = deck.langFront, lb = deck.langBack;
    if (it.v.startsWith('c')) {
      const n = Number(it.v.slice(1));
      return {
        q: render(card.front, { cloze: n }), qSpeak: speechText(card.front, { cloze: n }), qLang: lf,
        a: render(card.front, { cloze: n, reveal: true }) + (card.back ? `<div class="extra">${render(card.back)}</div>` : ''),
        aSpeak: speechText(card.front), aLang: lf, cloze: true,
      };
    }
    const rev = it.v === 'r';
    const [main, extra] = splitExtra(card.back);
    const extraHtml = extra ? `<div class="extra">${render(extra)}</div>` : '';
    const qT = rev ? main : card.front, aT = rev ? card.front : main;
    return { q: render(qT), qSpeak: speechText(qT), qLang: rev ? lb : lf, a: render(aT) + extraHtml, aSpeak: speechText(aT), aLang: rev ? lf : lb };
  };

  const draw = () => {
    const c = counts(deck);
    if (!item) {
      view.innerHTML = `<div class="panel empty"><h1>Geschafft! 🎉</h1>
        <p class="muted">${cust ? `Alle ${cust.total} ausgewählten Karten in „${esc(deck.name)}“ gelernt.` : `Für heute ist in „${esc(deck.name)}“ nichts mehr fällig.`}</p>
        <div class="row" style="justify-content:center"><a class="btn" href="#/">Zur Übersicht</a>
        ${undoStack.length ? '<button id="undo">Letzte Bewertung rückgängig</button>' : ''}</div></div>`;
      if (undoStack.length) $('#undo').onclick = undo;
      return;
    }
    const s = sides(item);
    const now = Date.now();
    const furiClass = deck.furigana === 'never' || (deck.furigana === 'answer' && !revealed) ? 'hide-rt' : '';
    const next = revealed ? preview(item, now) : null;
    const card = S.col.cards[item.cardId];
    view.innerHTML = `
      <div class="study">
        <div class="study-head">
          <a href="${cust ? '#/deck/' + deck.id : '#/'}" class="btn icon" aria-label="Zurück">←</a>
          <b style="flex:1">${esc(deck.name)}${cust ? ' <span class="small muted">· gezielt</span>' : ''}</b>
          ${cust ? `<span class="counts"><span title="noch offen">${cust.queue.length}</span></span>`
            : `<span class="counts"><span class="c-new">${c.new}</span><span class="c-learn">${c.learn}</span><span class="c-due">${c.due}</span></span>`}
          <button class="icon" id="undo" ${undoStack.length ? '' : 'disabled'} title="Rückgängig (Z)">↶</button>
          <a class="btn icon" href="#/card/${card.id}" title="Karte bearbeiten">✎</a>
        </div>
        <div class="study-card ${furiClass}${revealed ? '' : ' frage'}">
          <div>${revealed && s.cloze ? s.a : s.q} ${s.qSpeak ? `<button class="speak" id="sayQ" aria-label="Vorlesen">🔊</button>` : ''}</div>
          ${revealed && !s.cloze ? `<hr><div>${s.a} ${s.aSpeak ? `<button class="speak" id="sayA" aria-label="Vorlesen">🔊</button>` : ''}</div>` : ''}
        </div>
        ${revealed ? `<div class="answer-bar">
            ${[[1, 'again', 'Nochmal'], [2, 'hard', 'Schwer'], [3, 'good', 'Gut'], [4, 'easy', 'Leicht']].map(([g, cls, l]) =>
              `<button class="${cls}" data-g="${g}"><span>${l} <kbd>${g}</kbd></span><span class="ivl">${formatIvl(next[g].due - now)}</span></button>`).join('')}
          </div>`
        : `<div class="show-bar"><button class="primary" id="show">Antwort zeigen <kbd>Leertaste</kbd></button></div>`}
      </div>`;
    $('#undo').onclick = undo;
    const sq = $('#sayQ'); if (sq) sq.onclick = () => speak(revealed && s.cloze ? s.aSpeak : s.qSpeak, s.qLang);
    const sa = $('#sayA'); if (sa) sa.onclick = () => speak(s.aSpeak, s.aLang);
    if (revealed) $$('.answer-bar button').forEach((b) => (b.onclick = () => answer(Number(b.dataset.g))));
    else $('#show').onclick = reveal;
  };

  const showNext = () => {
    if (cust) {
      // gelöschte Karten überspringen
      cust.queue = cust.queue.filter((id) => S.col.items[id] && !S.col.items[id].del && !S.col.cards[S.col.items[id].cardId]?.del);
      const id = cust.queue.find((x) => x !== lastId) || cust.queue[0];
      item = id ? S.col.items[id] : null;
    } else item = nextItem(deck, lastId);
    revealed = false;
    draw();
    if (item && deck.autoSpeak) { const s = sides(item); speak(s.qSpeak, s.qLang); }
  };
  const reveal = () => {
    if (!item || revealed) return;
    revealed = true;
    draw();
    if (deck.autoSpeak) { const s = sides(item); speak(s.aSpeak, s.aLang); }
  };
  const answer = (g) => {
    if (!item || !revealed) return;
    const now = Date.now();
    const before = { ...item };
    const res = preview(item, now)[g];
    Object.assign(S.col.items[item.id], res);
    const logId = S.logReview(item, g, before.state, now);
    undoStack.push({ before, logId, queue: cust ? cust.queue.slice() : null });
    if (cust) {
      // „Nochmal“: nach ein paar anderen Karten wiederholen, sonst fertig
      cust.queue = cust.queue.filter((x) => x !== item.id);
      if (g === 1) cust.queue.splice(Math.min(3, cust.queue.length), 0, item.id);
    }
    if (undoStack.length > 30) undoStack.shift();
    S.save();
    lastId = item.id;
    showNext();
  };
  const undo = () => {
    const u = undoStack.pop();
    if (!u) return;
    S.col.items[u.before.id] = { ...u.before, mod: Date.now() };
    if (cust && u.queue) cust.queue = u.queue;
    if (u.logId) S.undoLog(u.logId);
    S.save();
    item = S.col.items[u.before.id];
    lastId = null;
    revealed = true;
    draw();
    toast('Rückgängig gemacht');
  };

  const onKey = (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!revealed) reveal(); else answer(3);
    } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) answer(Number(e.key));
    else if (e.key === 'z' || e.key === 'Z') undo();
    else if (e.key === 'v' || e.key === 'V') { const s = item && sides(item); if (s) speak(revealed ? s.aSpeak : s.qSpeak, revealed ? s.aLang : s.qLang); }
  };
  // Wischen nach links oder oben = Antwort zeigen.
  // Die Karte folgt dem Finger; nach dem Loslassen gleitet sie hinaus und die Antwort gleitet von der
  // Gegenseite herein. Zu kurz gewischt: Karte federt zurück.
  let t0 = null;
  const SCHWELLE = 60;
  const cardEl = () => document.querySelector('.study-card');
  const lage = (el, x, y) => {
    el.style.transform = `translate(${x}px, ${y}px)`;
    el.style.opacity = String(Math.max(0.35, 1 - (Math.abs(x) + Math.abs(y)) / 450));
  };
  const onTouchStart = (e) => {
    t0 = null;
    if (revealed || e.touches.length !== 1 || e.target.closest('button, a, input, textarea, select')) return;
    if (!e.target.closest('.study-card, .show-bar')) return;
    const el = cardEl(); if (!el) return;
    el.getAnimations?.().forEach((an) => an.cancel());
    el.style.transition = 'none';
    t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, achse: null, dx: 0, dy: 0 };
  };
  const onTouchMove = (e) => {
    if (!t0) return;
    const t = e.touches[0];
    t0.dx = t.clientX - t0.x; t0.dy = t.clientY - t0.y;
    if (!t0.achse && Math.hypot(t0.dx, t0.dy) > 8) t0.achse = Math.abs(t0.dx) > Math.abs(t0.dy) ? 'x' : 'y';
    if (!t0.achse) return;
    e.preventDefault(); // kein Scrollen/Zurückfedern der Seite während der Geste
    const el = cardEl(); if (!el) return;
    // nur in Richtung links bzw. oben mitgehen, in die Gegenrichtung stark gebremst
    const d = t0.achse === 'x' ? t0.dx : t0.dy;
    const v = d < 0 ? d : d * 0.15;
    lage(el, t0.achse === 'x' ? v : 0, t0.achse === 'y' ? v : 0);
  };
  const onTouchEnd = () => {
    if (!t0) return;
    const g = t0; t0 = null;
    const el = cardEl(); if (!el) return;
    const d = g.achse === 'x' ? g.dx : g.achse === 'y' ? g.dy : 0;
    if (revealed || d > -SCHWELLE) {
      el.style.transition = 'transform .3s cubic-bezier(.2,.8,.3,1.2), opacity .3s';
      el.style.transform = ''; el.style.opacity = '';
      return;
    }
    const ax = g.achse;
    const raus = ax === 'x' ? 'translate(-120px, 0)' : 'translate(0, -120px)';
    const an = el.animate([{ transform: el.style.transform, opacity: el.style.opacity }, { transform: raus, opacity: 0 }],
      { duration: 180, easing: 'ease-in', fill: 'forwards' });
    an.onfinish = () => {
      reveal();
      const neu = cardEl(); if (!neu) return;
      const rein = ax === 'x' ? 'translate(70px, 0)' : 'translate(0, 70px)';
      neu.animate([{ transform: rein, opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)' });
    };
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onTouchEnd);
  document.addEventListener('touchcancel', onTouchEnd);
  cleanup = () => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchmove', onTouchMove);
    document.removeEventListener('touchend', onTouchEnd);
    document.removeEventListener('touchcancel', onTouchEnd);
  };
  showNext();
}

// ---------- Import ----------
const ROLES = [['', '– ignorieren –'], ['front', 'Vorderseite'], ['back', 'Rückseite'], ['deck', 'Stapel'], ['tags', 'Tags'], ['type', 'Kartenart'], ['created', 'Erstellt am']];
const GUESS = [
  ['front', /^(vorder|front|frage|question|begriff|wort|kanji|ausdruck|term|text)/i],
  ['back', /^(rück|ruck|back|antwort|answer|bedeutung|übersetzung|uebersetzung|meaning|definition|lösung|zusatz)/i],
  ['deck', /^(stapel|deck|kategorie|lektion|thema)/i],
  ['tags', /^(tag|schlagw|stichw)/i],
  ['type', /^(typ|type|kartenart|art)$/i],
  ['created', /^(erstellt|erstmals|aufgenommen|datum|created|date)/i],
];
function parseType(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return null;
  if (/^(umkehr|beide|reverse|both|r|2|hin.*rück)/.test(s)) return 'reverse';
  if (/^(lücke|luecke|lückentext|cloze|l|c)/.test(s)) return 'cloze';
  return 'basic';
}

let imp = null;
function viewImport() {
  view.innerHTML = `
    <h1>Tabelle importieren</h1>
    <div class="panel">
      <p>Excel (<b>.xlsx</b>), LibreOffice (<b>.ods</b>) oder Text (<b>.csv</b>, <b>.tsv</b>). Eine Zeile = eine Karte.</p>
      <input type="file" id="file" accept=".xlsx,.xlsm,.ods,.csv,.tsv,.txt">
    </div>
    <div id="impBody"></div>`;
  $('#file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('#impBody').innerHTML = '<p class="muted">Lese Datei …</p>';
    try {
      const { sheets } = await readSpreadsheet(file);
      imp = { name: file.name, sheets, sheet: 0, header: true, roles: [], deck: '', newDeck: file.name.replace(/\.[^.]+$/, ''), defType: 'auto', dup: 'skip', deckMode: 'col', deckMap: {} };
      imp.deck = '__new';
      guessRoles();
      drawImport();
    } catch (err) {
      console.error(err);
      $('#impBody').innerHTML = `<div class="panel"><b>Fehler:</b> ${esc(err.message)}</div>`;
    }
  };
}
function guessRoles() {
  const rows = imp.sheets[imp.sheet].rows;
  const width = rows[0]?.length || 0;
  const head = (rows[0] || []).map(stripFormat);
  const roles = Array(width).fill('');
  let anyHeader = false;
  head.forEach((h, i) => {
    for (const [role, re] of GUESS) if (re.test(String(h).trim()) && !roles.includes(role)) { roles[i] = role; anyHeader = true; break; }
  });
  imp.header = anyHeader;
  if (!roles.includes('front') && width > 0) { const i = roles.findIndex((r) => !r); if (i >= 0) roles[i] = 'front'; }
  if (!roles.includes('back') && width > 1) { const i = roles.findIndex((r) => !r); if (i >= 0) roles[i] = 'back'; }
  imp.roles = roles;
}
function importRows() {
  const rows = imp.sheets[imp.sheet].rows;
  return (imp.header ? rows.slice(1) : rows).filter((r) => r.some((c) => c.trim()));
}
function drawImport() {
  const sheet = imp.sheets[imp.sheet];
  const rows = importRows();
  const width = sheet.rows[0]?.length || 0;
  const head = imp.header ? sheet.rows[0].map(stripFormat) : Array.from({ length: width }, (_, i) => `Spalte ${i + 1}`);
  const decks = S.liveDecks();
  const hasDeckCol = imp.roles.includes('deck');
  const hasTypeCol = imp.roles.includes('type');
  const useCol = hasDeckCol && imp.deckMode !== 'one';
  const unknown = useCol ? unknownDeckNames() : [];
  const deckOpts = (sel) => decks.map((d) => `<option value="${d.id}"${d.id === sel ? ' selected' : ''}>${esc(d.name)}</option>`).join('');
  $('#impBody').innerHTML = `
    <div class="panel">
      ${imp.sheets.length > 1 ? `<label for="iSheet">Tabellenblatt</label><select id="iSheet">${imp.sheets.map((s, i) => `<option value="${i}"${i === imp.sheet ? ' selected' : ''}>${esc(s.name)} (${s.rows.length} Zeilen)</option>`).join('')}</select>` : ''}
      <label class="check"><input type="checkbox" id="iHead"${imp.header ? ' checked' : ''}> Erste Zeile ist Überschrift</label>
      ${hasDeckCol ? `<div class="deck-mode">
        <label class="check"><input type="radio" name="iMode" value="col"${useCol ? ' checked' : ''}> Stapel aus der Spalte „Stapel“ übernehmen</label>
        <label class="check"><input type="radio" name="iMode" value="one"${useCol ? '' : ' checked'}> Alles in einen Stapel (Spalte nicht beachten)</label>
      </div>` : ''}
      ${unknown.length ? `<div class="deck-map"><p class="small muted">Diese Stapel aus der Datei gibt es noch nicht – neu anlegen oder einem vorhandenen zuordnen:</p>
        ${unknown.map(([n, k], i) => `<div class="deck-map-row"><label for="iMap${i}">„${esc(n)}“ <span class="muted small">(${k} Karten)</span></label>
          <select id="iMap${i}" data-map="${esc(n)}"><option value="__new">neu anlegen</option>${deckOpts(imp.deckMap[n])}</select></div>`).join('')}
      </div>` : ''}
      <div class="grid2">
        <div><label for="iDeck">${useCol ? 'Stapel, wenn die Stapel-Spalte leer ist' : 'In Stapel'}</label>
          <select id="iDeck"><option value="__new"${imp.deck === '__new' ? ' selected' : ''}>Neuer Stapel …</option>
          ${decks.map((d) => `<option value="${d.id}"${d.id === imp.deck ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
        <div ${imp.deck === '__new' ? '' : 'hidden'}><label for="iNew">Name des neuen Stapels</label><input type="text" id="iNew" value="${esc(imp.newDeck)}"></div>
        <div><label for="iType">Kartenart${hasTypeCol ? ', wenn die Spalte leer ist' : ''}</label><select id="iType">
          <option value="auto"${imp.defType === 'auto' ? ' selected' : ''}>automatisch (Lückentext wenn {{c1::…}})</option>
          <option value="basic"${imp.defType === 'basic' ? ' selected' : ''}>Normal</option>
          <option value="reverse"${imp.defType === 'reverse' ? ' selected' : ''}>Normal + Umkehrkarte</option>
        </select></div>
        <div><label for="iDup">Gleiche Vorderseite schon vorhanden</label><select id="iDup">
          <option value="skip"${imp.dup === 'skip' ? ' selected' : ''}>überspringen</option>
          <option value="update"${imp.dup === 'update' ? ' selected' : ''}>Karte aktualisieren (Lernstand bleibt)</option>
          <option value="add"${imp.dup === 'add' ? ' selected' : ''}>trotzdem neu anlegen</option>
        </select></div>
      </div>
    </div>
    <h2>Spalten zuordnen</h2>
    <div class="table-wrap"><table class="preview">
      <thead><tr>${head.map((h, i) => `<th><div class="small muted">${esc(h)}</div>
        <select data-col="${i}">${ROLES.map(([v, l]) => `<option value="${v}"${imp.roles[i] === v ? ' selected' : ''}>${l}</option>`).join('')}</select></th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0, 8).map((r) => `<tr>${r.map((c) => `<td>${render(c)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">${rows.length} Zeilen${rows.length > 8 ? ', Vorschau zeigt die ersten 8' : ''}.</p>
    <p class="import-sum" id="iSum"></p>
    <div class="row"><button class="primary" id="iGo" ${imp.roles.includes('front') ? '' : 'disabled'}>Importieren</button>
      ${imp.roles.includes('front') ? '' : '<span class="muted">Bitte eine Spalte als „Vorderseite“ wählen.</span>'}</div>`;

  const sh = $('#iSheet'); if (sh) sh.onchange = () => { imp.sheet = Number(sh.value); guessRoles(); drawImport(); };
  $('#iHead').onchange = (e) => { imp.header = e.target.checked; drawImport(); };
  $('#iDeck').onchange = (e) => { imp.deck = e.target.value; drawImport(); };
  const nw = $('#iNew'); if (nw) nw.oninput = () => { imp.newDeck = nw.value; drawImportSum(); };
  $('#iType').onchange = (e) => { imp.defType = e.target.value; };
  $('#iDup').onchange = (e) => { imp.dup = e.target.value; drawImportSum(); };
  $$('input[name="iMode"]').forEach((r) => (r.onchange = () => { imp.deckMode = r.value; drawImport(); }));
  $$('select[data-map]').forEach((m) => (m.onchange = () => { imp.deckMap[m.dataset.map] = m.value; drawImportSum(); }));
  $$('select[data-col]').forEach((s) => (s.onchange = () => {
    const i = Number(s.dataset.col);
    if (s.value) imp.roles = imp.roles.map((r, j) => (r === s.value && j !== i ? '' : r));
    imp.roles[i] = s.value;
    drawImport();
  }));
  $('#iGo').onclick = runImport;
  drawImportSum();
}
// Stapelnamen aus der Datei, die es noch nicht gibt – mit Anzahl Zeilen
function unknownDeckNames() {
  const iD = imp.roles.indexOf('deck');
  const seen = new Map();
  for (const r of importRows()) {
    const n = stripFormat(r[iD] || '').trim();
    if (!n || S.deckByName(n) || !(r[imp.roles.indexOf('front')] || '').trim()) continue;
    const k = n.toLocaleLowerCase('de');
    const e = seen.get(k) || [n, 0]; e[1]++; seen.set(k, e);
  }
  return [...seen.values()];
}
function drawImportSum() {
  const el = $('#iSum'); if (!el) return;
  if (!imp.roles.includes('front')) { el.textContent = ''; return; }
  const p = processImport(true);
  const nd = [...p.newDecks];
  el.innerHTML = `Vorschau: <b>${p.added}</b> neu · <b>${p.updated}</b> aktualisiert · <b>${p.skipped}</b> übersprungen · `
    + (nd.length ? `<b>neuer Stapel: ${nd.map((n) => '„' + esc(n) + '“').join(', ')}</b>` : 'kein neuer Stapel');
}
// dry = true: nur zählen, nichts anlegen (für die Vorschau)
function processImport(dry) {
  const rows = importRows();
  const col = (role) => imp.roles.indexOf(role);
  const iF = col('front'), iB = col('back'), iD = col('deck'), iT = col('tags'), iK = col('type'), iC = col('created');
  const useCol = iD >= 0 && imp.deckMode !== 'one';
  const newDecks = new Set();
  const deckFor = (name) => {
    const ex = S.deckByName(name);
    if (ex) return ex;
    if (dry) { newDecks.add(name.trim()); return { id: 'new:' + name.trim().toLocaleLowerCase('de') }; }
    return S.createDeck(name.trim());
  };
  const fallback = () => (imp.deck !== '__new' && S.col.decks[imp.deck]) || deckFor(imp.newDeck.trim() || 'Import');
  // Vorhandene Vorderseiten je Stapel
  const index = new Map();
  for (const c of Object.values(S.col.cards)) if (!c.del) index.set(c.deckId + '|' + plain(c.front).toLowerCase(), c);

  let added = 0, updated = 0, skipped = 0;
  const touchedDecks = new Set();
  for (const r of rows) {
    const front = (r[iF] || '').trim();
    if (!front) { skipped++; continue; }
    const back = iB >= 0 ? (r[iB] || '').trim() : '';
    const deckName = useCol ? stripFormat(r[iD] || '').trim() : '';
    let deck;
    if (!deckName) deck = fallback();
    else {
      const mapped = S.deckByName(deckName) ? null : imp.deckMap[deckName];
      deck = mapped && mapped !== '__new' && S.col.decks[mapped] ? S.col.decks[mapped] : deckFor(deckName);
    }
    touchedDecks.add(deck.id);
    let type = iK >= 0 ? parseType(stripFormat(r[iK] || '')) : null;
    if (!type) type = imp.defType === 'auto' ? (hasCloze(front) ? 'cloze' : 'basic') : imp.defType;
    if (type === 'cloze' && !hasCloze(front)) type = 'basic';
    const tags = iT >= 0 ? stripFormat(r[iT] || '').split(/[\s,;]+/).filter(Boolean) : [];
    const key = deck.id + '|' + plain(front).toLowerCase();
    // Gleiche Vorderseite – oder die vorhandene Karte entspricht der ersten Zeile (z. B. später Beispielsätze ergänzt)
    const firstLine = front.split('\n')[0];
    const existing = index.get(key) || (firstLine !== front ? index.get(deck.id + '|' + plain(firstLine).toLowerCase()) : null);
    if (existing && imp.dup === 'skip') { skipped++; continue; }
    const created = iC >= 0 ? parseDate(r[iC]) : null;
    if (existing && imp.dup === 'update') {
      if (!dry) S.updateCard(existing, { front, back, type, tags: tags.length ? tags : existing.tags, ...(created ? { created } : {}) });
      index.set(key, existing); updated++; continue;
    }
    const c = dry ? { tags } : S.createCard({ deckId: deck.id, front, back, type, tags, created });
    index.set(key, c);
    added++;
  }
  return { added, updated, skipped, newDecks, touchedDecks };
}
function runImport() {
  const { added, updated, skipped, touchedDecks } = processImport(false);
  S.flush();
  toast(`${added} neu, ${updated} aktualisiert, ${skipped} übersprungen`);
  imp = null;
  go(touchedDecks.size === 1 ? `#/deck/${[...touchedDecks][0]}` : '#/');
}


// ---------- Einstellungen ----------
function viewSettings() {
  const cards = Object.values(S.col.cards).filter((c) => !c.del).length;
  const decks = S.liveDecks().length;
  view.innerHTML = `
    <h1>Einstellungen</h1>
    <div class="panel">
      <h2 style="margin-top:0">Sicherung</h2>
      <p class="muted">${decks} Stapel · ${cards} Karten · Lernverlauf: ${S.liveLog().length} Wiederholungen</p>
      <p class="small muted">Gesichert wird immer alles (alle Stapel, Karten und Lernstände) – automatisch einmal täglich, wenn sich etwas geändert hat.
        Die letzten ${Backup.KEEP} Sicherungen bleiben erhalten, <span id="bkWhere"></span>.</p>
      <div class="row"><button id="bkNow">Jetzt sichern</button></div>
      <ul class="backups" id="bkList"><li class="muted small">Sicherungen werden geladen …</li></ul>
      <details class="bk-more"><summary class="small">Sicherung als Datei</summary>
        <div class="row" style="margin-top:.6rem">
          <button id="exp">Aktuellen Stand herunterladen (.json)</button>
          <label class="btn" style="margin:0">Datei einlesen<input type="file" id="imp" accept=".json,application/json" hidden></label>
        </div>
        <p class="small muted">„Datei einlesen“ führt die Datei mit dem aktuellen Stand zusammen: Je Karte gilt die zuletzt geänderte Fassung, kein Lernfortschritt geht verloren.
          Um zu einem früheren Stand zurückzukehren, oben eine Sicherung wiederherstellen.</p>
      </details>
    </div>
    <div class="panel">
      <h2 style="margin-top:0">Export als Tabelle</h2>
      <p class="small muted">Zum Bearbeiten in Excel/LibreOffice oder zum Weitergeben. Gleicher Aufbau wie beim Import, ohne Lernstand.
        Nach dem Bearbeiten wieder importieren und „Karte aktualisieren“ wählen – der Lernstand bleibt erhalten.</p>
      <div class="grid2">
        <div><label for="xDeck">Stapel</label><select id="xDeck"><option value="">Alle Stapel</option>${S.liveDecks().map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></div>
        <div><label for="xFmt">Format</label><select id="xFmt">${fmtOptions()}</select></div>
      </div>
      <div class="row" style="margin-top:.8rem"><button id="xGo">Exportieren</button></div>
    </div>
    <div class="panel">
      <h2 style="margin-top:0">Dropbox-Abgleich</h2>
      <div id="dbx"></div>
    </div>
    <p class="small muted">Lernkarten ${APP_VERSION} · Lernverfahren FSRS-5</p>`;
  drawDropbox();
  drawBackups();
  $('#bkNow').onclick = async () => {
    $('#bkNow').disabled = true;
    try { await Backup.create('manuell'); toast('Gesichert'); } catch (e) { toast('Sicherung fehlgeschlagen: ' + e.message); }
    $('#bkNow').disabled = false;
    drawBackups();
  };
  $('#xGo').onclick = () => doExport($('#xDeck').value, $('#xFmt').value);
  $('#exp').onclick = () => {
    const blob = new Blob([JSON.stringify(S.col)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Lernkarten-Sicherung-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('#imp').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const other = parsed.col || parsed;
      if (!other.schema || !other.cards) throw new Error('Das ist keine Lernkarten-Sicherung.');
      S.replaceCollection(S.mergeCollections(S.col, other));
      await S.flush();
      toast('Sicherung eingelesen');
      viewSettings();
    } catch (err) { toast('Fehler: ' + err.message); }
  };
}


// ---------- Sicherungen in den Einstellungen ----------
const fmtStamp = (t) => new Date(t).toLocaleString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
async function drawBackups() {
  const ul = document.getElementById('bkList');
  if (!ul) return;
  const w = document.getElementById('bkWhere');
  if (w) w.textContent = Backup.where() === 'dropbox' ? 'in der Dropbox (Ordner „Sicherungen“, für alle Geräte)' : 'auf diesem Gerät (mit Dropbox-Verbindung: in der Dropbox)';
  let list;
  try { list = await Backup.list(); } catch (e) { ul.innerHTML = `<li class="small" style="color:var(--again)">Sicherungen nicht lesbar: ${esc(e.message)}</li>`; return; }
  if (!document.body.contains(ul)) return;
  ul.innerHTML = list.length ? list.map((b) => `<li data-name="${esc(b.name)}">
      <span><b>${fmtStamp(b.t)}</b><br><span class="small muted">${Backup.KIND_LABEL[b.kind]} · ${b.decks} Stapel · ${b.cards} Karten</span></span>
      <span class="row" style="gap:.4rem;flex-wrap:nowrap">
        <button class="icon" data-act="dl" title="Als Datei herunterladen" aria-label="Herunterladen">⬇︎</button>
        <button data-act="restore">Wiederherstellen</button>
      </span></li>`).join('')
    : '<li class="muted small">Noch keine Sicherung vorhanden.</li>';
  ul.onclick = async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const b = list.find((x) => x.name === btn.closest('li').dataset.name);
    if (btn.dataset.act === 'dl') {
      try {
        const blob = new Blob([await Backup.read(b.name)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'Lernkarten-Sicherung-' + b.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (err) { toast('Fehler: ' + err.message); }
      return;
    }
    if (!confirm(`Stand vom ${fmtStamp(b.t)} wiederherstellen (${b.decks} Stapel, ${b.cards} Karten)?\n\n`
      + 'Alles, was seitdem dazugekommen oder geändert wurde – Karten und Lernfortschritt –, wird auf allen Geräten auf diesen Stand zurückgesetzt.\n\n'
      + 'Der jetzige Stand wird vorher automatisch gesichert, du kannst also wieder zurück.')) return;
    btn.disabled = true;
    try {
      const n = await Backup.restore(b.name);
      toast(`Wiederhergestellt: ${n.decks} Stapel, ${n.cards} Karten`);
      viewSettings();
    } catch (err) { toast('Wiederherstellen fehlgeschlagen: ' + err.message); btn.disabled = false; }
  };
}

// ---------- Dropbox in den Einstellungen ----------
const fmtTime = (t) => t ? new Date(t).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' }) : '–';
function drawDropbox() {
  const box = document.getElementById('dbx');
  if (!box) return;
  if (!Sync.isConfigured()) {
    box.innerHTML = '<p class="muted">Der Dropbox-App-Schlüssel ist noch nicht eingetragen.</p>';
    return;
  }
  if (!Sync.isConnected()) {
    box.innerHTML = `<p>Verbinde die App mit deiner Dropbox, damit alle Geräte dieselben Karten und denselben Lernstand haben.
      Die App sieht nur ihren eigenen Ordner <b>Apps/…/</b> in deiner Dropbox.</p>
      <p class="small muted">Wichtig: Karten nur auf <b>einem</b> Gerät importieren. Die anderen Geräte bekommen sie über den Abgleich.</p>
      <button class="primary" id="dbxLogin">Mit Dropbox verbinden</button>`;
    $('#dbxLogin').onclick = () => Sync.login().catch((e) => toast(e.message));
    return;
  }
  const st = Sync.status;
  const phase = { idle: 'abgeglichen', syncing: 'gleiche ab …', offline: 'offline', error: 'Fehler', locked: 'auf anderem Gerät geöffnet', off: 'aus' }[st.phase] || st.phase;
  box.innerHTML = `
    <p>Status: <b>${phase}</b>${st.message ? ` – ${esc(st.message)}` : ''}<br>
    <span class="muted small">Letzter Abgleich: ${fmtTime(st.last)} · Konto: <span id="dbxAcc">…</span></span></p>
    <label for="devName">Name dieses Geräts (erscheint im Sperrhinweis auf anderen Geräten)</label>
    <div class="row"><input type="text" id="devName" value="${esc(Sync.device.name)}" style="flex:1"><button id="devSave">Speichern</button></div>
    <div class="row" style="margin-top:1rem"><button class="primary" id="dbxSync">Jetzt abgleichen</button><span class="spacer"></span><button class="danger" id="dbxOut">Trennen</button></div>`;
  Sync.accountName().then((n) => { const el = document.getElementById('dbxAcc'); if (el) el.textContent = n || '–'; }).catch(() => {});
  $('#devSave').onclick = async () => { await Sync.setDeviceName($('#devName').value); toast('Gerätename gespeichert'); };
  $('#dbxSync').onclick = () => Sync.sync();
  $('#dbxOut').onclick = async () => {
    if (!confirm('Verbindung zur Dropbox trennen? Die Karten bleiben auf diesem Gerät erhalten.')) return;
    await Sync.logout(); drawDropbox();
  };
}

// ---------- Statusanzeige und Sperrhinweis ----------
function drawSyncBadge(st) {
  const el = document.getElementById('syncBadge');
  if (!el) return;
  const map = { idle: ['☁︎', 'Abgeglichen'], syncing: ['⟳', 'Gleiche ab …'], offline: ['☁︎̸', 'Offline'], error: ['⚠︎', 'Abgleich-Fehler'], locked: ['🔒', 'Auf anderem Gerät geöffnet'] };
  const [sym, title] = map[st.phase] || ['', ''];
  el.textContent = sym;
  el.title = title + (st.message ? ': ' + st.message : '');
  el.dataset.phase = st.phase;
  el.hidden = !sym;
}
function drawLockOverlay(st) {
  let ov = document.getElementById('lockOverlay');
  if (st.phase !== 'locked') { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'lockOverlay'; document.body.appendChild(ov); }
  const l = st.lock || {};
  ov.innerHTML = `<div class="panel lock-box" role="dialog" aria-modal="true">
    <h2 style="margin-top:0">🔒 Gerade auf „${esc(l.name || 'anderem Gerät')}“ geöffnet</h2>
    <p>${st.takenOver ? 'Ein anderes Gerät hat übernommen.' : 'Lernkarten ist dort noch aktiv.'} Zuletzt aktiv: ${fmtTime(l.t)}.</p>
    <p class="muted small">Schließ die App am besten dort. Wenn du hier trotzdem weitermachst, werden beide Stände zusammengeführt – es geht nichts verloren.</p>
    <div class="row"><button class="primary" id="lockTake">Hier weitermachen</button><button id="lockRetry">Erneut prüfen</button></div>
  </div>`;
  ov.querySelector('#lockTake').onclick = () => Sync.takeOver();
  ov.querySelector('#lockRetry').onclick = () => Sync.retry();
}

// ---------- Start ----------
await S.load();
window.addEventListener('hashchange', route);
// Höhe der oberen Leiste für fixierte Bereiche darunter
const setTopbarH = () => {
  const h = document.querySelector('.topbar')?.offsetHeight;
  if (h) document.documentElement.style.setProperty('--topbar-h', h + 'px');
};
// iPad als App in einem Fenster (nicht Vollbild): iPadOS legt links oben die Fensterknöpfe (●●●)
// über die Seite. Dann bekommt die Kopfzeile links mehr Platz.
const istIPadApp = navigator.maxTouchPoints > 1 && /iPad|Macintosh/.test(navigator.userAgent)
  && (navigator.standalone || matchMedia('(display-mode: standalone)').matches);
const setWindowed = () => {
  if (!istIPadApp) return;
  const sw = screen.width, sh = screen.height, w = innerWidth, h = innerHeight;
  const voll = (Math.abs(w - sw) <= 2 && Math.abs(h - sh) <= 2) || (Math.abs(w - sh) <= 2 && Math.abs(h - sw) <= 2);
  document.documentElement.classList.toggle('ipad-fenster', !voll);
};
const onResize = () => { setWindowed(); setTopbarH(); };
onResize();
window.addEventListener('resize', onResize);
window.addEventListener('pagehide', () => S.flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') S.flush(); });
route();

Sync.onStatus((st) => {
  drawSyncBadge(st);
  if (st.phase === 'idle') Backup.maybeAuto().then((made) => made && drawBackups()); // nach dem Abgleich: tägliche Sicherung
  drawLockOverlay(st);
  if ((location.hash || '').startsWith('#/settings')) drawDropbox();
});
// Neue Daten von einem anderen Gerät: Ansicht neu zeichnen (nicht beim Bearbeiten oder Importieren)
Sync.onRemoteData(() => {
  const h = location.hash || '#/';
  if (!/^#\/(card|new|import)/.test(h)) route();
});
Sync.init().catch((e) => console.warn(e)).finally(() => { if (!Sync.isConnected()) Backup.maybeAuto().then((made) => made && drawBackups()); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    // Beim Zurückkehren in die App nach Updates schauen
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch((e) => console.warn('Service Worker:', e));
  // Neue Version wurde installiert → Hinweis zum Neuladen
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || document.getElementById('updateBar')) return;
    const bar = document.createElement('button');
    bar.id = 'updateBar';
    bar.className = 'update-bar primary';
    bar.textContent = 'Neue Version verfügbar – tippen zum Aktualisieren';
    bar.onclick = async () => { await S.flush(); location.reload(); };
    document.body.appendChild(bar);
  });
}
