// sw.js — lets CharteX install and open offline. Prices are never cached.
const CACHE = 'chartex-v54';
const LIBRARY = 'https://unpkg.com/lightweight-charts@4.1.3/dist/lightweight-charts.standalone.production.js';
const SHELL = [
  './', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'favicon.ico',
  'img/wordmark.png', 'img/favicon-32.png', 'img/apple-touch-icon.png', 'img/icon-192.png', 'img/icon-512.png',
  'js/cache.js', 'js/api.js', 'js/money.js', 'js/export.js', 'js/ind-settings.js', 'js/indicators.js', 'js/intervals.js', 'js/charts.js', 'js/toolbar.js', 'js/draw.js', 'js/harmonics.js', 'js/elliott.js', 'js/fvg.js', 'js/levels.js', 'js/push.js', 'js/extras.js', 'js/menu.js', 'js/amount.js', 'js/markets.js', 'js/suggest.js', 'js/portfolio.js', 'js/app.js', 'js/panel-layout.js', 'js/install.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    // The chart library is on another site, so a failure there mustn't block installing.
    .then((c) => c.addAll(SHELL).then(() => c.add(LIBRARY).catch(() => {})))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chartex-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The app's own files: network first so updates show straight away, but when the network is
// slow (common after the phone has been idle) the saved copy is used after a short wait.
// The chart library has a fixed version, so the saved copy is used straight away.
const SLOW = 2500;
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const own = url.origin === self.location.origin && !url.pathname.includes('/api/');
  if (e.request.method !== 'GET' || !(own || url.href === LIBRARY)) return;
  const save = (res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
    }
    return res;
  };
  const saved = () => caches.match(e.request, { ignoreSearch: true });
  if (url.href === LIBRARY) {
    e.respondWith(saved().then((hit) => hit || fetch(e.request.url).then(save)));
    return;
  }
  // 'no-cache' checks with the server rather than trusting the browser's saved copy.
  const network = fetch(e.request.url, { cache: 'no-cache' }).then(save);
  const slow = new Promise((resolve) => setTimeout(async () => resolve((await saved()) || network), SLOW));
  e.respondWith(Promise.race([network, slow]).catch(async () => (await saved()) || Response.error()));
  e.waitUntil(network.catch(() => {}));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' })
    .then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});

// A push means a price alert was reached. What it says is fetched from the Worker.
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let messages = [];
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        const res = await fetch('https://chartex.virogifts.workers.dev/push/pending', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        messages = (await res.json()).messages || [];
      }
    } catch { /* show the general message below */ }
    // Also notify the user when CharteX is open. Keep the in-app banner,
    // but do not suppress the native iOS notification in the foreground.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visibleClient = windows.find((client) => client.visibilityState === 'visible');
    if (visibleClient) visibleClient.postMessage({ type: 'CHARTEX_PRICE_ALERT', messages });
    if (!messages.length) messages = ['A price alert was reached. Open CharteX to see it.'];
    await Promise.all(messages.map((m) => self.registration.showNotification('CharteX price alert', { body: m, icon: 'img/icon-192.png', tag: m })));
  })());
});
