// Happy Warmi Spa – Service Worker (offline-first)
// Al cambiar cualquier archivo, sube el número de VERSION para que los clientes se actualicen.
const VERSION = 'v1';
const SHELL_CACHE = 'hw-shell-' + VERSION;
const FONT_CACHE = 'hw-fonts';
const SHELL = ['./', 'index.html', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('hw-shell-') && k !== SHELL_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache primero; si hay red, se actualiza en segundo plano (stale-while-revalidate)
function swr(req, cacheName, fallback) {
  return caches.open(cacheName).then(cache =>
    cache.match(req, { ignoreSearch: true }).then(hit => {
      const net = fetch(req).then(res => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return hit || net.then(res => res || fallback());
    })
  );
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(swr(req, SHELL_CACHE, () =>
      req.mode === 'navigate' ? caches.match('index.html') : Response.error()));
  } else if (/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(swr(req, FONT_CACHE, () => Response.error()));
  }
});
