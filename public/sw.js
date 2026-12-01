// Offline support for The Chop Shop. Network first, so you always get the newest version when online;
// the cached copy is only used when the network fails. Only this site's own files are cached.
const CACHE = 'chopshop-v1';
const SHELL = ['./', 'index.html', 'clear.html', 'find.html', 'tracker.html', 'library.html', 'beats.html', 'offline.html', 'logo.svg', 'favicon.svg', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(async () => (await caches.match(req)) || (req.mode === 'navigate' ? caches.match('offline.html') : Response.error()))
  );
});
