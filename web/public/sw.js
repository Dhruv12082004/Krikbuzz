// Offline support: the app shell plus the last scorecard and feed the fan saw.
const CACHE = 'krikbuzz-v1';
const DATA = /^\/api\/matches(\/[^/]+(\/(scorecard|balls))?)?$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const html = await (await fetch('/')).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll(['/', ...assets]);
    // Best effort: have a score to show even if the first visit is the only one.
    await cache.addAll(['/api/matches/demo', '/api/matches/demo/scorecard']).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// Network first, so live data is never stale while online.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const isApi = url.pathname.startsWith('/api/');
  if (isApi && !DATA.test(url.pathname)) return;
  // One cache entry per endpoint, whatever "since" was.
  const key = isApi ? url.pathname : request.mode === 'navigate' ? '/' : request;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(key, response.clone());
      return response;
    } catch {
      return (await cache.match(key)) || Response.error();
    }
  })());
});

self.addEventListener('push', (event) => {
  const data = event.data?.json() || {};
  event.waitUntil(self.registration.showNotification(data.title || 'Krikbuzz Live', { body: data.body, icon: '/icon.svg', tag: 'wicket' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/'));
});
