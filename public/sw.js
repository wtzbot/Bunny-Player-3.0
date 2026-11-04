// Bunny Player Offline Service Worker
const CACHE_NAME = 'bunny-player-v5';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/peerjs.min.js',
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
          if (key !== CACHE_NAME && key !== 'bunny-shared-media') {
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

  // Handle inbound native File Manager "Open with" / Web Share Target POST requests
  if (event.request.method === 'POST') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          let videoFile = formData.get('video') || formData.get('file') || formData.get('media');
          if (!videoFile) {
            for (const value of formData.values()) {
              if (value instanceof File && (value.type.startsWith('video/') || /\.(mp4|mkv|webm|mov|m4v|ts|avi|3gp|flv|wmv)$/i.test(value.name))) {
                videoFile = value;
                break;
              }
            }
          }

          if (videoFile) {
            // Store the inbound shared file into Cache Storage for cold-boot retrieval
            const sharedCache = await caches.open('bunny-shared-media');
            const headers = new Headers();
            headers.set('Content-Type', videoFile.type || 'video/mp4');
            headers.set('X-File-Name', encodeURIComponent(videoFile.name || 'Shared Video'));
            headers.set('X-Shared-Timestamp', Date.now().toString());

            const responseToCache = new Response(videoFile, { headers });
            await sharedCache.put('/__inbound_shared_video__', responseToCache);

            // Also broadcast to any already open window clients
            const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            for (const client of clients) {
              client.postMessage({ type: 'SHARED_VIDEO_FILE', file: videoFile });
            }
          }
        } catch (err) {
          console.warn('Share target POST handler error:', err);
        }
        const redirectUrl = new URL('/?shared=true&t=' + Date.now(), self.location.origin).href;
        return Response.redirect(redirectUrl, 303);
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
