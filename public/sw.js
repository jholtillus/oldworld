// Old World service worker: lets the installed app open and show recently viewed content without a connection.
// Always tries the network first, so readers see the newest version whenever they're online.
const CACHE = 'oldworld-v2';
const MAX_ENTRIES = 160;
const SHELL = ['/', '/offline.html', '/css/site.css', '/css/rich.css', '/css/dark.css', '/js/site.js',
  '/vendor/fonts/sorts-mill-goudy/400.css', '/vendor/fonts/sorts-mill-goudy/400-italic.css', '/img/icon-192.png', '/img/avatar-default.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// What may be saved for offline use: the site itself, feed data, pages, and web-sized images.
// Never the admin, email links, sign-in, comments being sent, or full-size originals.
function cacheable(url) {
  if (url.origin !== location.origin) return false;
  const p = url.pathname;
  if (p.startsWith('/admin') || p.startsWith('/email') || p === '/api/me') return false;
  if (p.startsWith('/uploads/')) return /-(640|1600)\.webp$/.test(p);
  return p === '/' || p.startsWith('/post/') || /^\/(css|js|vendor|img)\//.test(p) || /^\/api\/(posts|timeline|pages|gallery|community)/.test(p);
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!cacheable(url)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') { cache.put(req, res.clone()).then(() => trim(cache)); }
      return res;
    } catch {
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await cache.match('/')) || cache.match('/offline.html');
      return new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
});

// ---- App notifications ----
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Old World', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Old World', {
    body: d.body || '', icon: d.icon || '/img/icon-192.png', badge: '/img/favicon-48.png', image: d.image,
    tag: d.topic, renotify: !!d.topic, data: { url: d.url || '/' },
  }));
});
// Tapping a notification opens that page in the app (or brings an open window to it).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && 'focus' in w) { await w.focus(); if ('navigate' in w) return w.navigate(url); return; }
    }
    return self.clients.openWindow(url);
  })());
});
