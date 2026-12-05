/*
 * Batch 9: Web Share Target handler, loaded into the Workbox service worker
 * with importScripts (vite.config.ts). Keep in sync with
 * src/features/import/shareTarget.ts.
 */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;

  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        const file = form.get('image');
        if (file && typeof file !== 'string' && file.size > 0 && /^image\//.test(file.type)) {
          const cache = await caches.open('nook-share-target');
          await cache.put('/share-target/image', new Response(file, { headers: { 'Content-Type': file.type } }));
          return Response.redirect('/share?image=1', 303);
        }
        const params = new URLSearchParams();
        for (const key of ['title', 'text', 'url']) {
          const value = form.get(key);
          if (typeof value === 'string' && value) params.set(key, value.slice(0, 2000));
        }
        return Response.redirect('/share?' + params.toString(), 303);
      } catch (e) {
        return Response.redirect('/share', 303);
      }
    })()
  );
});
