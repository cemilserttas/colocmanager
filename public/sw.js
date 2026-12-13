self.addEventListener('install', function(event) {
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(self.clients.claim());
});

function resolveNotificationTargetUrl(data) {
  if (!data || typeof data !== 'object') {
    return '/';
  }

  if (typeof data.url === 'string' && data.url.trim()) {
    const rawUrl = data.url.trim();
    if (rawUrl.startsWith('/')) {
      return rawUrl;
    }
    try {
      const parsed = new URL(rawUrl, self.location.origin);
      if (parsed.origin === self.location.origin) {
        return parsed.pathname + parsed.search + parsed.hash;
      }
    } catch (e) {
      // Ignore invalid URL and infer from type/referenceId below
    }
  }

  const type = typeof data.type === 'string' ? data.type.trim().toLowerCase() : '';
  const refId =
    typeof data.referenceId === 'string' && data.referenceId.trim()
      ? encodeURIComponent(data.referenceId.trim())
      : '';

  if (
    type === 'shopping' ||
    type === 'purchase_turn' ||
    type === 'product_added' ||
    type === 'restock' ||
    type === 'restock_request' ||
    type === 'shopping_reminder'
  ) {
    return refId ? '/shopping/' + refId : '/shopping';
  }

  if (type === 'inventory') {
    return '/inventory';
  }

  if (
    type === 'cleaning' ||
    type === 'cleaning_turn' ||
    type === 'cleaning_added' ||
    type === 'cleaning_reminder'
  ) {
    return refId ? '/cleaning/' + refId : '/cleaning';
  }

  if (
    type === 'group' ||
    type === 'member_joined' ||
    type === 'member_left' ||
    type === 'admin_transfer' ||
    type === 'admin'
  ) {
    return '/members';
  }

  return '/';
}

self.addEventListener('push', function(event) {
  let title = 'ColocManager';
  let body = 'Nouvelle alerte · New update';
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
  const targetUrl = resolveNotificationTargetUrl(
    event.notification ? event.notification.data : null
  );

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      if (clientList.length > 0) {
        let client = null;
        for (let i = 0; i < clientList.length; i++) {
          const candidate = clientList[i];
          if (candidate.focused) {
            client = candidate;
            break;
          }
          if (!client && candidate.url && candidate.url.indexOf(self.location.origin) === 0) {
            client = candidate;
          }
        }
        if (!client) {
          client = clientList[0];
        }

        return client
          .focus()
          .then(function(focusedClient) {
            const activeClient = focusedClient || client;
            if (activeClient && typeof activeClient.postMessage === 'function') {
              try {
                activeClient.postMessage({ type: 'NAVIGATE', url: targetUrl });
                return activeClient;
              } catch (e) {
                // Fall back to client.navigate below
              }
            }
            if (activeClient && typeof activeClient.navigate === 'function') {
              return activeClient.navigate(targetUrl);
            }
            return activeClient;
          })
          .catch(function() {
            if (typeof client.navigate === 'function') {
              return client.navigate(targetUrl);
            }
            return clients.openWindow(targetUrl);
          });
      }
      return clients.openWindow(targetUrl);
    })
  );
});
