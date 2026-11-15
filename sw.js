// Bunny Player Offline Service Worker v5 - 100% Offline PWA Engine
const CACHE_NAME = 'bunny-player-v5';
const ASSETS_TO_CACHE = ['/', '/index.html', '/manifest.json', '/public/manifest.json', '/icon.svg', '/public/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => Promise.allSettled(ASSETS_TO_CACHE.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.map((n) => (n !== CACHE_NAME && n !== 'bunny-shared-media' ? caches.delete(n) : null)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.headers.get('range') || e.request.url.startsWith('blob:') || e.request.url.startsWith('data:') || e.request.url.includes('/api/')) return;

  if (e.request.method === 'POST') {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        let vf = fd.get('video') || fd.get('file') || fd.get('media');
        if (!vf) {
          for (const v of fd.values()) {
            if (v instanceof File && (v.type.startsWith('video/') || /\.(mp4|mkv|webm|mov|m4v|ts|avi|3gp|flv|wmv)$/i.test(v.name))) { vf = v; break; }
          }
        }
        if (vf) {
          const sc = await caches.open('bunny-shared-media'), hd = new Headers({ 'Content-Type': vf.type || 'video/mp4', 'X-File-Name': encodeURIComponent(vf.name || 'Shared Video'), 'X-Shared-Timestamp': Date.now().toString() });
          await sc.put('/__inbound_shared_video__', new Response(vf, { headers: hd }));
          const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          for (const cl of cls) cl.postMessage({ type: 'SHARED_VIDEO_FILE', file: vf });
        }
      } catch (err) {}
      return Response.redirect(new URL('/?shared=true&t=' + Date.now(), self.location.origin).href, 303);
    })());
    return;
  }

  const isHtml = e.request.mode === 'navigate' || e.request.destination === 'document' || (e.request.headers.get('accept') && e.request.headers.get('accept').includes('text/html'));
  if (isHtml) {
    e.respondWith(
      caches.match(e.request).then((m) => {
        if (m) return m;
        return caches.match('/index.html').then((idx) => {
          if (idx) return idx;
          return fetch(e.request).then((res) => {
            if (res && res.status === 200) {
              const cl = res.clone();
              caches.open(CACHE_NAME).then((c) => { c.put('/index.html', cl.clone()); c.put('/', cl); });
            }
            return res;
          }).catch(async () => (await caches.match('/index.html')) || (await caches.match('/')));
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then((res) => {
      if (res) return res;
      return fetch(e.request).then((netRes) => {
        if (netRes && netRes.status === 200 && e.request.method === 'GET' && e.request.url.startsWith(self.location.origin)) {
          const cl = netRes.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, cl));
        }
        return netRes;
      }).catch(async () => {
        if (isHtml) return (await caches.match('/index.html')) || (await caches.match('/'));
      });
    })
  );
});
