const PREFIX = `penguin-island-three:${self.registration.scope}:`;
const VERSION = PREFIX + __BUILD_ID__;
const absolute = (path) => new URL(path, self.registration.scope).href;
const HOME = absolute('index.html');
const ASSETS = new Set(__BUILD_FILES__.map(absolute));

self.addEventListener('install', (event) => {
  // A new worker waits for old tabs; never evict assets they still use.
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(
    [...ASSETS].map((url) => new Request(url, { cache: 'reload' })),
  )));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== VERSION && name.startsWith(PREFIX)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const path = new URL(request.url);
  const isHome = request.mode === 'navigate' && (path.pathname === new URL(HOME).pathname
    || path.pathname === new URL(self.registration.scope).pathname);
  if (!isHome && !ASSETS.has(path.href)) return;
  event.respondWith(caches.open(VERSION).then(async (cache) => (
    (await cache.match(isHome ? HOME : path.href)) ?? fetch(request)
  )));
});
