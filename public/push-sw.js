// Phone notifications (loaded into the service worker by vite.config.ts → workbox.importScripts).
// The browser has already decrypted the message; it's JSON: { title, body, url, tag }.
self.addEventListener('push', (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch {
    note = {};
  }
  const title = typeof note.title === 'string' && note.title ? note.title.slice(0, 120) : 'রুটিন';
  // Only links inside the app.
  const url = typeof note.url === 'string' && /^#\/[A-Za-z0-9/_-]*$/.test(note.url) ? '/' + note.url : '/#/today';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof note.body === 'string' ? note.body.slice(0, 240) : '',
      tag: typeof note.tag === 'string' ? note.tag.slice(0, 100) : undefined,
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      data: { url },
    }),
  );
});

// A tap opens রুটিন at the item: an open tab if there is one, else a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/#/today', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      for (const tab of tabs) {
        if (new URL(tab.url).origin === self.location.origin && 'focus' in tab) {
          return tab.focus().then((t) => (t && 'navigate' in t ? t.navigate(url) : t));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
