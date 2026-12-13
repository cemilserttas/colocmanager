self.addEventListener('install', function(event) {
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function(event) {
  let title = 'ColocManager';
  let body = 'Nouvelle notification de votre colocation.';
  let data = {};
  let icon = '/icon.png';
  let badge = '/icon.png';
  let parsedTag;

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        title = parsed.title || title;
        body = parsed.body || body;
        data = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};
        icon = parsed.icon || icon;
        badge = parsed.badge || badge;
        if (typeof parsed.tag === 'string' && parsed.tag.trim()) {
          parsedTag = parsed.tag.trim();
        }
      }
    } catch (e) {
      body = event.data.text() || body;
    }
  }

  const tag =
    parsedTag ||
    (data && typeof data.notifId === 'string' && data.notifId.trim()
      ? 'colocmanager-' + data.notifId.trim()
      : 'colocmanager-' + Date.now());

  const options = {
    body: body,
    icon: icon,
    badge: badge,
    data: data,
    vibrate: [200, 100, 200],
    tag: tag,
    renotify: false
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      if (clientList.length > 0) {
        let client = clientList[0];
        for (let i = 0; i < clientList.length; i++) {
          if (clientList[i].focused) {
            client = clientList[i];
            break;
          }
        }
        return client.focus();
      }
      return clients.openWindow('/');
    })
  );
});
