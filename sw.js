const VERSION = '__GIT_COMMIT__';
const CACHE = 'celestial-nav-release-' + VERSION;
const FILES = [
    "./",
    "./index.html",
    "./manifest.json",
    "./style.css",
    "./telemetry.css",
    "./main.js",
    "./icons.js",
    "./views/home.js",
    "./views/placeholder.js",
    "./views/tool01.js",
    "./views/tool02.js",
    "./views/tool03.js",
    "./views/tool04.js",
    "./views/settings.js",
    "./views/about.js",
    "./components/sensor_readout.js",
    "./modules/imu.js",
    "./modules/pipeline.js",
    "./modules/image_acquisition.js",
    "./pipeline.css",
    "./data/hip_filtered.dat",
    "./data/star_names.json",
    "./modules/python_runtime.js",
    "./modules/python_worker.js",
    "./modules/detection_bridge.py",
    "./modules/calibration_bridge.py",
    "./modules/camera_metadata.js",
    "./modules/updater.js",
    "./lib/StellarNavTools/stellar_nav/__init__.py",
    "./lib/StellarNavTools/stellar_nav/star_detection.py",
    "./lib/StellarNavTools/stellar_nav/camera_corrections.py",
    "./lib/StellarNavTools/stellar_nav/star_catalog.py",
    "./lib/StellarNavTools/stellar_nav/star_matching.py",
    "./lib/StellarNavTools/stellar_nav/attitude_estimation.py",
    "./lib/StellarNavTools/stellar_nav/position_estimation.py",
    "./lib/StellarNavTools/stellar_nav/pipeline.py"
];
self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        try {
            await cache.addAll(FILES.map(url => new Request(url, {cache: 'reload'})));
        } catch (error) {
            await caches.delete(CACHE);
            throw error;
        }
    })());
});
self.addEventListener('activate', event => {
    event.waitUntil(self.clients.claim());
});
self.addEventListener('message', event => {
    if (event.data?.type === 'VERSION') event.ports[0]?.postMessage(VERSION);
    if (event.data?.type === 'ACTIVATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE);
        if (event.request.mode === 'navigate') return (await cache.match('./index.html')) || fetch(event.request);
        return (await cache.match(event.request)) || fetch(event.request);
    })());
});
