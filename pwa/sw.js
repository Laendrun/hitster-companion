const CACHE_NAME = 'hitster-pwa-v2';
const urlsToCache = [
  '/',
  '/index.html',
  '/app.js',
  '/sources.js',
  '/styles.css',
  '/assets/songs.json'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
  );
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => response || fetch(event.request))
  );
});
