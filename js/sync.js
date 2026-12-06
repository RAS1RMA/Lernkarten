// Abgleich mit Dropbox: eine Datei lernkarten.json im App-Ordner.
// - Beim Start und beim Zurückkehren in die App: laden, zusammenführen, ggf. hochladen
// - Nach Änderungen: kurz warten, dann hochladen
// - Hochladen nur, wenn die Datei seit dem letzten Laden unverändert ist (Dropbox-rev); sonst erneut zusammenführen
// - Sperrvermerk sperre.json mit Lebenszeichen warnt, wenn ein anderes Gerät die App gerade offen hat
import * as S from './store.js';
import * as DB from './dropbox.js';
import { DATA_PATH, LOCK_PATH, LOCK_TIMEOUT_MS, HEARTBEAT_MS, IDLE_MS } from './config.js';

const STATE_KEY = 'syncState';
const DEVICE_KEY = 'device';

let state = { rev: null, fp: null, last: 0 };
export let device = { id: '', name: '' };
export const status = { phase: 'off', message: '', last: 0, lock: null };

const statusListeners = new Set();
const dataListeners = new Set();
export const onStatus = (fn) => statusListeners.add(fn);
export const onRemoteData = (fn) => dataListeners.add(fn);
function setStatus(phase, extra = {}) {
  Object.assign(status, { phase, message: '', lock: null }, extra);
  statusListeners.forEach((fn) => fn(status));
}

function guessDeviceName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'Computer';
}

export async function setDeviceName(name) {
  device.name = name.trim() || guessDeviceName();
  await S.kvSet(DEVICE_KEY, device);
}

let started = false;
export async function init() {
  device = (await S.kvGet(DEVICE_KEY)) || { id: S.uid(), name: guessDeviceName() };
  await S.kvSet(DEVICE_KEY, device);
  state = (await S.kvGet(STATE_KEY)) || state;
  status.last = state.last || 0;
  try {
    await DB.init();
  } catch (e) {
    setStatus('error', { message: e.message });
  }
  if (!DB.configured()) return setStatus('off', { message: 'App-Schlüssel fehlt' });
  if (!DB.connected()) return setStatus('off');
  if (!started) {
    started = true;
    S.onChange(({ fromSync }) => { if (!fromSync) scheduleUpload(); });
    document.addEventListener('visibilitychange', () => {
      if (!DB.connected()) return;
      if (document.visibilityState === 'visible') { lastActivity = Date.now(); idleReleased = false; start(); }
      else { stopHeartbeat(); flushAndRelease(); }
    });
    // Safari feuert beim Schließen manchmal nur pagehide
    window.addEventListener('pagehide', () => { if (DB.connected()) { stopHeartbeat(); flushAndRelease(); } });
    // Benutzung merken; nach Freigabe wegen Untätigkeit beim nächsten Antippen wieder übernehmen
    const onActivity = () => {
      lastActivity = Date.now();
      if (idleReleased && DB.connected() && document.visibilityState === 'visible') { idleReleased = false; start(); }
    };
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) window.addEventListener(ev, onActivity, { passive: true, capture: true });
    window.addEventListener('online', () => DB.connected() && start());
  }
  await start();
}

// ---------- Sperrvermerk ----------
let lockOverride = false;
let holdLock = false;
let lastActivity = Date.now();
let idleReleased = false; // Sperre wegen Untätigkeit freigegeben

async function readLock() {
  const f = await DB.download(LOCK_PATH);
  if (!f) return null;
  try { return JSON.parse(f.text); } catch { return null; }
}
const lockIsForeign = (lock) => lock && lock.id !== device.id && !lock.released && Date.now() - lock.t < LOCK_TIMEOUT_MS;

async function writeLock(released = false, opts) {
  await DB.upload(LOCK_PATH, JSON.stringify({ id: device.id, name: device.name, t: Date.now(), released }), 'overwrite', opts);
  holdLock = !released;
}

async function start() {
  try {
    const lock = await readLock();
    if (lockIsForeign(lock) && !lockOverride) {
      holdLock = false;
      return setStatus('locked', { lock });
    }
    await writeLock();
    await sync();
    startHeartbeat();
  } catch (e) {
    handleError(e);
  }
}

// Trotz Sperre hier weitermachen
export async function takeOver() {
  lockOverride = true;
  await start();
  lockOverride = false;
}
export const retry = () => start();

let hbTimer = null;
function startHeartbeat() {
  stopHeartbeat();
  hbTimer = setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastActivity >= IDLE_MS) {
      // Niemand benutzt die App gerade: Stand hochladen und Sperre freigeben, damit andere Geräte nicht warten müssen
      stopHeartbeat();
      await flushAndRelease();
      idleReleased = true;
      return;
    }
    try {
      const lock = await readLock();
      if (lockIsForeign(lock) && lock.t > Date.now() - LOCK_TIMEOUT_MS && holdLock && lock.id !== device.id) {
        // Ein anderes Gerät hat übernommen
        await sync();
        holdLock = false;
        stopHeartbeat();
        return setStatus('locked', { lock, takenOver: true });
      }
      await writeLock();
    } catch (e) { handleError(e); }
  }, HEARTBEAT_MS);
}
function stopHeartbeat() { clearInterval(hbTimer); hbTimer = null; }

// Sperre freigeben (zuerst, mit keepalive – kommt auch an, wenn die Seite gerade geschlossen wird),
// danach noch nicht hochgeladene Änderungen abgleichen
async function flushAndRelease() {
  clearTimeout(upTimer);
  try {
    if (holdLock) { holdLock = false; await writeLock(true, { keepalive: true }); }
  } catch { /* App wird gerade geschlossen */ }
  try {
    if (S.fingerprint(S.col) !== state.fp) await sync();
  } catch { /* wird beim nächsten Start nachgeholt */ }
}

// ---------- Abgleich ----------
let upTimer = null;
function scheduleUpload() {
  if (!DB.connected() || status.phase === 'locked') return;
  clearTimeout(upTimer);
  upTimer = setTimeout(() => sync(), 2000);
}

let running = null, again = false;
export function sync() {
  if (!DB.connected()) return Promise.resolve();
  if (status.phase === 'locked' && !lockOverride) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    setStatus('syncing');
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await DB.download(DATA_PATH);
        let remoteFp = null;
        if (remote) {
          if (remote.rev === state.rev) remoteFp = state.fp;
          else {
            const other = JSON.parse(remote.text);
            if (!other.schema || !other.cards) throw new Error('Die Datei in der Dropbox ist keine Lernkarten-Sammlung.');
            remoteFp = S.fingerprint(other);
            const merged = S.mergeCollections(S.col, other);
            if (S.fingerprint(merged) !== S.fingerprint(S.col)) {
              S.replaceCollection(merged, { fromSync: true });
              dataListeners.forEach((fn) => fn());
            }
          }
        }
        const localFp = S.fingerprint(S.col);
        if (remote && localFp === remoteFp) {
          state = { rev: remote.rev, fp: localFp, last: Date.now() };
          break;
        }
        try {
          const rev = await DB.upload(DATA_PATH, JSON.stringify(S.col), remote ? remote.rev : null);
          state = { rev, fp: localFp, last: Date.now() };
          break;
        } catch (e) {
          if (!e.conflict) throw e; // sonst: jemand war schneller → neu laden und zusammenführen
        }
      }
      await S.kvSet(STATE_KEY, state);
      setStatus('idle', { last: state.last });
    } catch (e) {
      handleError(e);
    } finally {
      running = null;
      if (again) { again = false; sync(); }
    }
  })();
  return running;
}

function handleError(e) {
  console.warn('Abgleich:', e);
  if (!navigator.onLine || e instanceof TypeError) setStatus('offline', { message: 'Keine Verbindung – Änderungen werden später abgeglichen' });
  else setStatus('error', { message: e.message });
}

// ---------- Verbinden / Trennen ----------
export const login = () => DB.login();
export async function logout() {
  stopHeartbeat();
  try { if (holdLock) await writeLock(true); } catch { /* egal */ }
  await DB.logout();
  state = { rev: null, fp: null, last: 0 };
  await S.kvSet(STATE_KEY, state);
  setStatus('off');
}
export const isConnected = () => DB.connected();
export const isConfigured = () => DB.configured();
export const accountName = () => DB.accountName();
