/* eslint-disable no-restricted-globals */
/* Skedul.In Service Worker — Offline Caching & Background Push Notifications (FCM / Web Push) */

const CACHE_NAME = 'skedulin-shell-v2';
const DATA_CACHE = 'skedulin-runtime-v2';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([CACHE_NAME, DATA_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!validCaches.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Skip cross-origin API calls (Firebase / FCM endpoints, external schedulers, browser extensions)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // App-shell / HTML navigation: Network-first with offline index fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match('/index.html') || caches.match('/'))
        )
    );
    return;
  }

  // Static assets: Stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});

/* ============================================================
   BACKGROUND PUSH NOTIFICATION HANDLER (FCM & WEB PUSH)
   Mendukung notifikasi Jadwal Berlangsung & Pengingat Tugas
============================================================ */
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (_err) {
      payload = {
        notification: {
          title: 'Pengingat Skedul.In',
          body: event.data.text(),
        },
      };
    }
  }

  const notif = payload.notification || {};
  const data = payload.data || payload;

  const isSchedule = Boolean(data.scheduleId || data.tab === 'beranda' || data.tab === 'jadwal');
  const tab = data.tab || (isSchedule ? 'beranda' : 'pengingat');
  const reminderId = data.reminderId || '';
  const scheduleId = data.scheduleId || '';

  const title = notif.title || data.title || (isSchedule ? 'Jadwal Berlangsung — Skedul.In' : 'Pengingat Tugas — Skedul.In');
  const body =
    notif.body ||
    data.body ||
    'Ada jadwal atau tugas yang perlu Anda periksa sekarang.';

  const targetUrl =
    data.url ||
    (isSchedule
      ? `/?tab=${encodeURIComponent(tab)}`
      : reminderId
      ? `/?tab=pengingat&reminder=${encodeURIComponent(reminderId)}`
      : '/?tab=pengingat');

  const options = {
    body,
    icon: notif.icon || '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag:
      data.tag ||
      (scheduleId
        ? `skedulin-sched-${scheduleId}`
        : reminderId
        ? `skedulin-rem-${reminderId}`
        : 'skedulin-reminder'),
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200],
    timestamp: Date.now(),
    data: {
      url: targetUrl,
      tab,
      reminderId,
      scheduleId,
      priority: data.priority || 'sedang',
    },
    actions: [
      { action: 'open', title: isSchedule ? 'Buka Jadwal' : 'Buka Pengingat' },
      { action: 'dismiss', title: 'Tutup' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

/* ============================================================
   NOTIFICATION CLICK HANDLER
============================================================ */
self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const action = event.action;
  const data = notification.data || {};
  const tab = data.tab || (data.scheduleId ? 'beranda' : 'pengingat');
  const targetUrl = data.url || `/?tab=${encodeURIComponent(tab)}`;

  notification.close();

  if (action === 'dismiss') {
    return;
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
            client.postMessage({
              type: 'OPEN_TAB',
              tab,
              reminderId: data.reminderId || null,
              scheduleId: data.scheduleId || null,
              url: targetUrl,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (event.data.type === 'SHOW_LOCAL_NOTIFICATION') {
    const { title, body, reminderId, scheduleId, tab, url, tag } = event.data;
    const targetTab = tab || (scheduleId ? 'beranda' : 'pengingat');
    const isSchedule = targetTab === 'beranda' || targetTab === 'jadwal';
    const targetUrl = url || `/?tab=${encodeURIComponent(targetTab)}`;

    event.waitUntil(
      self.registration.showNotification(title || 'Skedul.In', {
        body: body || (isSchedule ? 'Jadwal sedang berlangsung.' : 'Pengingat tugas aktif.'),
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag:
          tag ||
          (scheduleId
            ? `skedulin-sched-${scheduleId}`
            : reminderId
            ? `skedulin-rem-${reminderId}`
            : 'skedulin-notif'),
        renotify: true,
        requireInteraction: true,
        vibrate: [200, 100, 200],
        data: {
          url: targetUrl,
          tab: targetTab,
          reminderId: reminderId || null,
          scheduleId: scheduleId || null,
        },
        actions: [
          { action: 'open', title: isSchedule ? 'Buka Jadwal' : 'Buka Pengingat' },
          { action: 'dismiss', title: 'Tutup' },
        ],
      })
    );
  }
});
