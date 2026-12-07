// Dropbox-Zugriff: Anmeldung per OAuth 2 mit PKCE (ohne App-Secret), Dateien laden und speichern.
import { DROPBOX_APP_KEY } from './config.js';
import { kvGet, kvSet } from './store.js';

const AUTH_URL = 'https://www.dropbox.com/oauth2/authorize';
const TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const CONTENT = 'https://content.dropboxapi.com/2/files/';
const API = 'https://api.dropboxapi.com/2/';
const TOKEN_KEY = 'dropboxToken';
const VERIFIER_KEY = 'lernkarten.pkce';

export const configured = () => !!DROPBOX_APP_KEY;
const redirectUri = () => location.origin + location.pathname;

let token = null; // { access, exp, refresh, account }

export async function init() {
  token = (await kvGet(TOKEN_KEY)) || null;
  // Rückkehr von der Dropbox-Anmeldung?
  const params = new URLSearchParams(location.search);
  if (params.has('code') || params.has('error')) {
    const code = params.get('code');
    const verifier = localStorage.getItem(VERIFIER_KEY);
    history.replaceState(null, '', location.pathname + (location.hash || '#/settings'));
    localStorage.removeItem(VERIFIER_KEY);
    if (params.has('error')) throw new Error('Dropbox-Anmeldung abgebrochen');
    if (code && verifier) await exchangeCode(code, verifier);
    window.dispatchEvent(new HashChangeEvent('hashchange')); // Einstellungen neu anzeigen
  }
  return connected();
}
export const connected = () => !!(token && token.refresh);

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function login() {
  if (!configured()) throw new Error('Der Dropbox-App-Schlüssel fehlt noch.');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  localStorage.setItem(VERIFIER_KEY, verifier);
  const q = new URLSearchParams({
    client_id: DROPBOX_APP_KEY, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
    redirect_uri: redirectUri(), token_access_type: 'offline',
  });
  location.href = `${AUTH_URL}?${q}`;
}

export async function logout() {
  try { if (token) await api('auth/token/revoke', null); } catch { /* egal */ }
  token = null;
  await kvSet(TOKEN_KEY, null);
}

async function exchangeCode(code, verifier) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: DROPBOX_APP_KEY, code_verifier: verifier, redirect_uri: redirectUri() }),
  });
  if (!res.ok) throw new Error('Dropbox-Anmeldung fehlgeschlagen (' + res.status + ')');
  const j = await res.json();
  token = { access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000, refresh: j.refresh_token, account: j.account_id };
  await kvSet(TOKEN_KEY, token);
}

async function accessToken() {
  if (!connected()) throw new Error('Nicht mit Dropbox verbunden');
  if (token.access && Date.now() < token.exp) return token.access;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refresh, client_id: DROPBOX_APP_KEY }),
  });
  if (res.status === 400 || res.status === 401) {
    token = null; await kvSet(TOKEN_KEY, null);
    throw new Error('Dropbox-Anmeldung abgelaufen – bitte neu verbinden');
  }
  if (!res.ok) throw new Error('Dropbox nicht erreichbar (' + res.status + ')');
  const j = await res.json();
  token = { ...token, access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  await kvSet(TOKEN_KEY, token);
  return token.access;
}

// Dropbox-API-Arg muss reines ASCII sein
const apiArg = (obj) => JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

async function api(endpoint, body) {
  const res = await fetch(API + endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (await accessToken()), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error('Dropbox-Fehler ' + res.status);
  return res.status === 200 && res.headers.get('content-type')?.includes('json') ? res.json() : null;
}

// Datei laden → { text, rev } oder null, wenn sie nicht existiert
export async function download(path) {
  const res = await fetch(CONTENT + 'download', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (await accessToken()), 'Dropbox-API-Arg': apiArg({ path }) },
  });
  if (res.status === 409) {
    const err = await res.json().catch(() => ({}));
    if (JSON.stringify(err).includes('not_found')) return null;
    throw new Error('Dropbox: ' + (err.error_summary || 'Konflikt'));
  }
  if (!res.ok) throw new Error('Dropbox-Download fehlgeschlagen (' + res.status + ')');
  const meta = JSON.parse(res.headers.get('Dropbox-API-Result') || '{}');
  return { text: await res.text(), rev: meta.rev };
}

// Datei speichern. rev = erwartete Version (null = Datei darf noch nicht existieren, 'overwrite' = egal).
// Liefert die neue rev oder wirft {conflict:true}, wenn jemand anders zwischenzeitlich gespeichert hat.
// keepalive: Anfrage läuft weiter, auch wenn die Seite gerade geschlossen wird (nur für kleine Dateien).
export async function upload(path, text, rev, { keepalive = false } = {}) {
  const mode = rev === 'overwrite' ? 'overwrite' : rev ? { '.tag': 'update', update: rev } : 'add';
  const res = await fetch(CONTENT + 'upload', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (await accessToken()),
      'Dropbox-API-Arg': apiArg({ path, mode, autorename: false, mute: true, strict_conflict: true }),
      'Content-Type': 'application/octet-stream',
    },
    body: new Blob([text]),
    keepalive,
  });
  if (res.status === 409) {
    const err = await res.json().catch(() => ({}));
    if (JSON.stringify(err).includes('conflict')) { const e = new Error('Versionskonflikt'); e.conflict = true; throw e; }
    throw new Error('Dropbox: ' + (err.error_summary || 'Fehler beim Speichern'));
  }
  if (!res.ok) throw new Error('Dropbox-Upload fehlgeschlagen (' + res.status + ')');
  return (await res.json()).rev;
}

export async function accountName() {
  const j = await api('users/get_current_account', null);
  return j?.name?.display_name || '';
}

// Ordnerinhalt → [{ name, path }] (leer, wenn der Ordner noch nicht existiert)
export async function listFolder(path) {
  const out = [];
  let res = await fetch(API + 'files/list_folder', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (res.status === 409) return out; // Ordner gibt es noch nicht
  for (;;) {
    if (!res.ok) throw new Error('Dropbox-Ordner nicht lesbar (' + res.status + ')');
    const j = await res.json();
    for (const e of j.entries) if (e['.tag'] === 'file') out.push({ name: e.name, path: e.path_display });
    if (!j.has_more) return out;
    res = await fetch(API + 'files/list_folder/continue', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ cursor: j.cursor }),
    });
  }
}

export async function remove(path) {
  await api('files/delete_v2', { path });
}
