const CACHE = 'celestial-nav-shell-v2';
// Add new local modules, libraries and catalog files here before offline use.
const FILES = ['./', './index.html', './manifest.json', './style.css', './main.js', './icons.js', './views/home.js', './views/placeholder.js', './views/tool01.js', './views/tool02.js', './views/tool03.js', './views/tool04.js', './views/settings.js', './views/about.js'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE && key.startsWith('celestial-nav-')) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    try { return await fetch(event.request); }
    catch (error) {
      if (event.request.mode === 'navigate') return await cache.match('./index.html');
      throw error;
    }
  })());
});
