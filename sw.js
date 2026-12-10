const VERSION = 'mp-v1';
const SHELL = ['./', 'index.html', 'app.js', 'app.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'tiles').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const isTile = u => /tile\.openstreetmap\.org|openseamap\.org|emodnet-bathymetry\.eu\/wms\?.*GetMap|fonts\.(googleapis|gstatic)\.com/i.test(u);
async function trimTiles() {
  const c = await caches.open('tiles'); const ks = await c.keys();
  if (ks.length > 1500) for (const k of ks.slice(0, ks.length - 1500)) await c.delete(k);
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = req.url;
  if (url.startsWith(self.location.origin)) {
    // Appli : réseau d'abord (mises à jour), cache si hors ligne
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(req, cp)); return r; }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
    return;
  }
  if (isTile(url)) {
    // Fonds de carte : cache d'abord, pour un usage hors réseau en mer
    e.respondWith(caches.open('tiles').then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      try { const r = await fetch(req); if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); trimTiles(); } return r; } catch (err) { return hit || Response.error(); }
    }));
  }
});
