// App-shell cache only. Private API responses and credentials are NEVER cached here.
// Bump VERSION on every release; the old cache is deleted on activate.
const VERSION = 'mscc-shell-0.3.0';

const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/editor.css',
  'js/app.js', 'js/config.js', 'js/store.js', 'js/icons.js', 'js/ui.js', 'js/zip.js', 'js/api.js',
  'js/editor/session.js', 'js/editor/editor.js', 'js/editor/theme.js', 'js/vendor/codemirror.js',
  'js/pages/home.js', 'js/pages/files.js', 'js/pages/env.js', 'js/pages/logs.js', 'js/pages/more.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  // No skipWaiting here: the page decides when to apply an update, so unsaved work is never lost.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mscc-shell-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // Anything under /api/ is private: always network, never cached.
  if (url.pathname.includes('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }
  // Static shell: cache first, refresh in background.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
