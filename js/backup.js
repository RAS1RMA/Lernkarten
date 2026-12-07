// Sicherungen: einmal täglich automatisch (nur wenn sich seit der letzten Sicherung etwas geändert hat),
// zusätzlich per Knopf. Die letzten 10 bleiben erhalten.
// Mit Dropbox-Verbindung im App-Ordner unter /Sicherungen (für alle Geräte sichtbar), sonst auf dem Gerät.
// Der Dateiname trägt Zeitpunkt, Art, Anzahl Stapel/Karten und Fingerabdruck – die Liste braucht so keine Downloads.
import * as S from './store.js';
import * as DB from './dropbox.js';

const DIR = '/Sicherungen';
export const KEEP = 10;
const LOCAL_KEY = 'localBackups';
const DAY_KEY = 'backupCheckedDay';
export const KIND_LABEL = { auto: 'automatisch', manuell: 'manuell', vor: 'vor dem Wiederherstellen' };

const pad = (n) => String(n).padStart(2, '0');
function stamp(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${String(d.getMilliseconds()).padStart(3, '0')}`;
}
const dayKey = (t) => stamp(t).slice(0, 10);
const fpTag = (c) => S.fingerprint(c).replace(/[^0-9a-z]+/gi, '-');
function counts(c) {
  const decks = Object.values(c.decks || {}).filter((d) => !d.del).length;
  const cards = Object.values(c.cards || {}).filter((k) => !k.del).length;
  return { decks, cards };
}
const NAME_RE = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)(\d\d)(\d{3})?_(auto|manuell|vor)_(\d+)S_(\d+)K_([\w-]+)\.json$/;
function parse(name) {
  const m = name.match(NAME_RE);
  if (!m) return null;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +(m[7] || 0)).getTime();
  return { name, t, kind: m[8], decks: +m[9], cards: +m[10], fp: m[11] };
}

export const where = () => (DB.connected() ? 'dropbox' : 'local');

// Neueste zuerst
export async function list() {
  let names;
  if (DB.connected()) names = (await DB.listFolder(DIR)).map((e) => e.name);
  else names = ((await S.kvGet(LOCAL_KEY)) || []).map((b) => b.name);
  return names.map(parse).filter(Boolean).sort((a, b) => b.t - a.t);
}

async function remove(name) {
  if (DB.connected()) await DB.remove(`${DIR}/${name}`);
  else await S.kvSet(LOCAL_KEY, ((await S.kvGet(LOCAL_KEY)) || []).filter((b) => b.name !== name));
}

export async function create(kind = 'manuell') {
  await S.flush();
  const c = S.col;
  const t = Date.now();
  const { decks, cards } = counts(c);
  const name = `${stamp(t)}_${kind}_${decks}S_${cards}K_${fpTag(c)}.json`;
  const body = JSON.stringify({ app: 'lernkarten-sicherung', t, kind, col: c });
  if (DB.connected()) await DB.upload(`${DIR}/${name}`, body, null);
  else {
    const all = (await S.kvGet(LOCAL_KEY)) || [];
    all.push({ name, body });
    await S.kvSet(LOCAL_KEY, all);
  }
  // Nur die letzten 10 behalten
  const l = await list();
  for (const b of l.slice(KEEP)) await remove(b.name).catch(() => {});
  return parse(name);
}

export async function read(name) {
  let text;
  if (DB.connected()) text = (await DB.download(`${DIR}/${name}`))?.text;
  else text = ((await S.kvGet(LOCAL_KEY)) || []).find((b) => b.name === name)?.body;
  if (!text) throw new Error('Sicherung nicht gefunden');
  return text;
}

// Einmal pro Tag: sichern, falls sich seit der letzten Sicherung etwas geändert hat
let running = false;
export async function maybeAuto() {
  if (running) return;
  running = true;
  try {
    const today = dayKey(Date.now());
    if ((await S.kvGet(DAY_KEY)) === today) return;
    const { decks, cards } = counts(S.col);
    if (!decks && !cards) return; // leere Sammlung (z. B. neues Gerät vor dem ersten Abgleich) nicht sichern
    const l = await list();
    const latest = l[0];
    const doneToday = l.some((b) => b.kind === 'auto' && dayKey(b.t) === today); // anderes Gerät war schneller
    let made = false;
    if (!doneToday && (!latest || latest.fp !== fpTag(S.col))) { await create('auto'); made = true; }
    await S.kvSet(DAY_KEY, today);
    return made;
  } catch (e) {
    console.warn('Sicherung:', e);
  } finally {
    running = false;
  }
}

// Stand aus der Sicherung übernehmen – auf allen Geräten. Vorher wird der jetzige Stand gesichert.
export async function restore(name) {
  const data = JSON.parse(await read(name));
  const snap = data.col || data;
  if (!snap.schema || !snap.cards) throw new Error('Die Datei ist keine Lernkarten-Sicherung.');
  await create('vor');
  const now = Date.now();
  const cur = S.col;
  const out = JSON.parse(JSON.stringify(snap));
  // Alles aus der Sicherung bekommt einen neuen Zeitstempel, damit es beim Abgleich gewinnt;
  // was es damals noch nicht gab, wird gelöscht.
  for (const key of ['decks', 'cards', 'items']) {
    out[key] = out[key] || {};
    for (const v of Object.values(out[key])) v.mod = now;
    for (const [id, v] of Object.entries(cur[key] || {})) if (!out[key][id]) out[key][id] = { ...v, del: true, mod: now };
  }
  out.log = out.log || {};
  for (const [id, l] of Object.entries(cur.log || {})) if (!out.log[id]) out.log[id] = { ...l, del: true };
  out.mod = now;
  S.replaceCollection(out);
  await S.flush();
  return counts(out);
}
