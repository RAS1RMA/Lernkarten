// Öffentliche Einstellungen der App. Der Dropbox-App-Schlüssel ist kein Geheimnis
// (Anmeldung per PKCE ohne App-Secret); er legt nur fest, welche Dropbox-App sich anmeldet.
export const DROPBOX_APP_KEY = 'ogmcsen0hki2rzm';

// Dateien im App-Ordner der Dropbox
export const DATA_PATH = '/lernkarten.json';
export const LOCK_PATH = '/sperre.json';

// Ein Gerät gilt als aktiv, wenn sein Lebenszeichen jünger ist als:
export const LOCK_TIMEOUT_MS = 10 * 60 * 1000;
export const HEARTBEAT_MS = 2 * 60 * 1000;
// Nach so langer Untätigkeit gibt die App die Sperre frei
export const IDLE_MS = 5 * 60 * 1000;
