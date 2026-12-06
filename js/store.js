// Datenhaltung: eine Sammlung (Stapel, Karten, Lernstand, Protokoll) in IndexedDB.
import { clozeNumbers } from './text.js';

const DB_NAME = 'lernkarten';
const STORE = 'kv';
const KEY = 'collection';
export const SCHEMA = 1;

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export function newCollection() {
  return { schema: SCHEMA, created: Date.now(), mod: Date.now(), decks: {}, cards: {}, items: {}, log: {} };
}

let db;
function openDb() {
  if (db) return Promise.resolve(db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onerror = () => reject(req.error);
  });
}
async function idb(mode, fn) {
  const d = await openDb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  });
}
export const kvGet = (k) => idb('readonly', (s) => s.get(k));
export const kvSet = (k, v) => idb('readwrite', (s) => s.put(v, k));

export let col = newCollection();

export async function load() {
  const stored = await kvGet(KEY);
  if (stored && stored.schema) col = stored;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return col;
}

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);

let timer = null;
// fromSync: Änderung kam vom Abgleich selbst und muss nicht wieder hochgeladen werden
export function save({ fromSync = false } = {}) {
  if (!fromSync) col.mod = Date.now();
  clearTimeout(timer);
  timer = setTimeout(flush, 250);
  listeners.forEach((fn) => fn({ fromSync }));
}
export async function flush() {
  clearTimeout(timer);
  timer = null;
  await kvSet(KEY, col);
}
export function replaceCollection(c, opts) {
  col = c;
  save(opts);
}

// Inhaltlicher Fingerabdruck (ohne Zeitstempel der Sammlung), um „hat sich etwas geändert?“ zu prüfen
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function fingerprint(c) {
  let h = 0, n = 0;
  for (const key of ['decks', 'cards', 'items']) for (const [id, v] of Object.entries(c[key] || {})) { n++; h = (h + hashStr(id + ':' + (v.mod || 0))) >>> 0; }
  for (const [id, l] of Object.entries(c.log || {})) { n++; h = (h + hashStr(id + (l.del ? ':x' : ''))) >>> 0; }
  return n + ':' + h;
}

// ---------- Stapel ----------
export function createDeck(name) {
  const d = {
    id: uid(), name: name.trim() || 'Neuer Stapel', created: Date.now(), mod: Date.now(),
    newPerDay: 20, langFront: '', langBack: '', autoSpeak: false, furigana: 'always',
  };
  col.decks[d.id] = d;
  save();
  return d;
}
export function liveDecks() {
  return Object.values(col.decks).filter((d) => !d.del).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
export function deckByName(name) {
  const n = name.trim().toLocaleLowerCase('de');
  return liveDecks().find((d) => d.name.toLocaleLowerCase('de') === n);
}
export function updateDeck(d, patch) {
  Object.assign(d, patch, { mod: Date.now() });
  save();
}
export function deleteDeck(d) {
  const now = Date.now();
  d.del = true; d.mod = now;
  for (const c of Object.values(col.cards)) if (c.deckId === d.id && !c.del) { c.del = true; c.mod = now; }
  save();
}

// ---------- Karten ----------
// type: 'basic' | 'reverse' | 'cloze'
export function variantsOf(card) {
  if (card.type === 'reverse') return ['f', 'r'];
  if (card.type === 'cloze') {
    const nums = clozeNumbers(card.front);
    return nums.length ? nums.map((n) => 'c' + n) : ['c1'];
  }
  return ['f'];
}
export const itemId = (cardId, v) => cardId + '|' + v;

function syncItems(card) {
  const wanted = new Set(variantsOf(card));
  const now = Date.now();
  for (const v of wanted) {
    const id = itemId(card.id, v);
    if (!col.items[id]) col.items[id] = { id, cardId: card.id, v, state: 0, due: 0, s: 0, d: 0, reps: 0, lapses: 0, last: 0, mod: now };
    else if (col.items[id].del) { col.items[id].del = false; col.items[id].mod = now; }
  }
  for (const it of Object.values(col.items)) {
    if (it.cardId === card.id && !wanted.has(it.v) && !it.del) { it.del = true; it.mod = now; }
  }
}

export function createCard({ deckId, front, back = '', type = 'basic', tags = [], created }) {
  const now = Date.now();
  const c = { id: uid(), deckId, front, back, type, tags, created: created || now, mod: now };
  col.cards[c.id] = c;
  syncItems(c);
  save();
  return c;
}
export function updateCard(c, patch) {
  Object.assign(c, patch, { mod: Date.now() });
  syncItems(c);
  save();
}
export function deleteCard(c) {
  c.del = true; c.mod = Date.now();
  save();
}
export function resetCard(c) {
  const now = Date.now();
  for (const it of itemsOfCard(c)) Object.assign(it, { state: 0, due: 0, s: 0, d: 0, reps: 0, lapses: 0, last: 0, mod: now });
  save();
}
export function cardsOfDeck(deckId) {
  return Object.values(col.cards).filter((c) => c.deckId === deckId && !c.del).sort((a, b) => a.created - b.created);
}
export function itemsOfCard(c) {
  return variantsOf(c).map((v) => col.items[itemId(c.id, v)]).filter(Boolean);
}

// ---------- Tagesgrenze (4 Uhr) ----------
export function dayStart(now = Date.now()) {
  const d = new Date(now);
  d.setHours(4, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}
export const nextDayStart = (now = Date.now()) => {
  const d = new Date(dayStart(now)); d.setDate(d.getDate() + 1); return d.getTime();
};

// ---------- Protokoll ----------
export const liveLog = () => Object.values(col.log).filter((l) => !l.del);
export function undoLog(id) {
  if (col.log[id]) col.log[id] = { ...col.log[id], del: true };
}
export function logReview(item, grade, prevState, now) {
  const id = uid();
  col.log[id] = { id, item: item.id, cardId: item.cardId, g: grade, ps: prevState, t: now };
  return id;
}
export function newIntroducedToday(deckId, now = Date.now()) {
  const start = dayStart(now);
  const seen = new Set();
  for (const l of liveLog()) {
    if (l.t >= start && l.ps === 0) {
      const c = col.cards[l.cardId];
      if (c && c.deckId === deckId) seen.add(l.item);
    }
  }
  return seen.size;
}
export function reviewedToday(cardId, now = Date.now()) {
  const start = dayStart(now);
  return liveLog().some((l) => l.cardId === cardId && l.t >= start);
}

// ---------- Zusammenführen (Sicherung / Dropbox) ----------
// Je Eintrag gewinnt der zuletzt geänderte; Protokolle werden vereinigt.
export function mergeCollections(a, b) {
  const out = newCollection();
  out.created = Math.min(a.created || Date.now(), b.created || Date.now());
  for (const key of ['decks', 'cards', 'items']) {
    const all = { ...a[key] };
    for (const [id, v] of Object.entries(b[key] || {})) {
      const mine = all[id];
      if (!mine || (v.mod || 0) > (mine.mod || 0)) all[id] = v;
    }
    out[key] = all;
  }
  out.log = { ...a.log };
  for (const [id, l] of Object.entries(b.log || {})) if (!out.log[id] || l.del) out.log[id] = l; // gelöscht (rückgängig) gewinnt
  out.mod = Math.max(a.mod || 0, b.mod || 0);
  return out;
}
