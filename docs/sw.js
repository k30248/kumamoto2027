// Keeps the site opening without a signal. Trip data is cached by app.js, not here.
const C = 'shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // Photos never change at the same address: keep them for days without a signal.
  if (u.hostname === 'upload.wikimedia.org' && e.request.mode === 'cors') {
    e.respondWith(caches.open('photos-v1').then(async (c) => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r;
    }));
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(C);
    try {
      // GitHub Pages lets browsers reuse files for 10 minutes; always ask for the newest.
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) await cache.put(u.pathname, r.clone());
      return r;
    } catch (err) {
      const hit = await cache.match(u.pathname);
      if (hit) return hit;
      throw err;
    }
  })());
});
