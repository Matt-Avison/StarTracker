const CACHE = 'celestial-nav-shell-v6-python-detection';
// Add new local modules, libraries and catalog files here before offline use.
const FILES = ['./', './index.html', './manifest.json', './style.css', './telemetry.css', './main.js', './icons.js', './views/home.js', './views/placeholder.js', './views/tool01.js', './views/tool02.js', './views/tool03.js', './views/tool04.js', './views/settings.js', './views/about.js', './components/sensor_readout.js', './modules/imu.js', './modules/pipeline.js', './modules/image_acquisition.js', './pipeline.css', './modules/python_runtime.js', './modules/python_worker.js', './modules/detection_bridge.py'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })))));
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
