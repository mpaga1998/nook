/*
 * Batch 11: web push, loaded into the Workbox service worker with
 * importScripts (vite.config.ts). The payload comes from api/lib/pushMessage.ts:
 * { title, body, url, tag }.
 */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'nook';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'You have a new notification.',
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/notifications' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : '/notifications', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target);
          return;
        }
      }
      await self.clients.openWindow(target);
    })()
  );
});
