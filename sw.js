// Service Worker: App-Dateien zwischenspeichern, damit die App offline startet.
// Bei jeder neuen Version VERSION erhöhen.
const VERSION = 'lernkarten-v0.9.6';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/store.js', 'js/text.js', 'js/fsrs.js', 'js/sheets.js', 'js/zip.js',
  'js/config.js', 'js/dropbox.js', 'js/sync.js', 'js/help.js', 'js/export.js', 'js/editor.js', 'js/backup.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
// Nur eigene alte Zwischenspeicher löschen: Unter derselben Adresse liegen auch andere Programme (PhotoPairs).
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lernkarten-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Eigene Dateien: erst Netz (frische Version), sonst Zwischenspeicher. Fremde Adressen (Dropbox) nicht anfassen.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // beim Server nachfragen (304 wenn unverändert)
      .then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./')))
  );
});
