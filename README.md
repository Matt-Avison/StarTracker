# Celestial Nav
Dependency-free PWA skeleton. Copy these files into the existing GitHub Pages repository root and commit/push. No build step.

Local preview: `python -m http.server 8000`, then open http://localhost:8000.

The route registry in main.js defines tools and toolbar items. Each view exports render(container). Add sensor/algorithm modules in modules/, catalog files in data/, and local dependencies in lib/. Persistent sensor state should live outside the views; stop view-specific listeners when leaving a view as functionality is added.

Offline: sw.js precaches all current app files. Add new dependencies to FILES and change CACHE for every release. Close all app/browser windows for the site and reopen online to activate a waiting service worker; another reopen may be necessary. Verify in airplane mode. Browser storage is not guaranteed permanent. If an old proof-of-concept cache persists, clear site data and reinstall online.

No sensor or navigation functionality is implemented yet. No third-party dependencies. Icons are inline SVG. No custom home screen icon yet.
