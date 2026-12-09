// King of Clubs service worker.
// Lets the game open instantly from the home screen and show "Waking up the server…"
// while a sleeping free server starts. Always tries the network first, so updates are
// picked up straight away; the saved copy is only used when the network is slow or down.
const CACHE = 'koc-shell-v1';
const NETWORK_TIMEOUT_MS = 3500;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((r) => { clearTimeout(t); resolve(r); }, (err) => { clearTimeout(t); reject(err); });
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && (url.pathname.startsWith('/api/') || url.pathname === '/healthz')) return; // live game data: never cached

  const isPage = req.mode === 'navigate';
  const sameOrigin = url.origin === location.origin;
  const isLibrary = /cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com/.test(url.host);
  if (!isPage && !sameOrigin && !isLibrary) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = isPage ? '/' : req; // every page of the app is the same shell
    try {
      const res = await withTimeout(fetch(req), NETWORK_TIMEOUT_MS);
      if (res && (res.ok || res.type === 'opaque')) cache.put(key, res.clone());
      return res;
    } catch (err) {
      const cached = await cache.match(key, { ignoreSearch: !isPage && sameOrigin });
      if (cached) return cached;
      throw err;
    }
  })());
});
