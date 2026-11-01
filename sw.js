// Bunny Player Offline Service Worker
const CACHE_NAME = 'bunny-player-v3';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/public/manifest.json',
  '/icon.svg',
  '/public/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        ASSETS_TO_CACHE.map((url) => cache.add(url).catch(() => {}))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Pass through media streams, blob URLs, data URLs, and range requests
  if (event.request.headers.get('range') || event.request.url.startsWith('blob:') || event.request.url.startsWith('data:')) {
    return;
  }

  // Handle inbound Web Share Target POST requests
  if (event.request.method === 'POST') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const videoFile = formData.get('video');
          if (videoFile) {
            const clients = await self.clients.matchAll({ type: 'window' });
            for (const client of clients) {
              client.postMessage({ type: 'SHARED_VIDEO_FILE', file: videoFile });
            }
          }
        } catch (err) {
          console.warn('Share target POST handler error:', err);
        }
        return Response.redirect('/', 303);
      })()
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then((networkResponse) => {
        // Cache same-origin successful GET requests dynamically
        if (networkResponse && networkResponse.status === 200 && event.request.method === 'GET' && event.request.url.startsWith(self.location.origin)) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      }).catch(() => {
        // Return offline cached index if HTML navigation
        if (event.request.mode === 'navigate') {
          return caches.match('/index.html') || caches.match('/');
        }
      });
    })
  );
});
