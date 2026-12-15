const CACHE_NAME = 'my-daily-tasks-offline-v6';

let swTasks = [];
let swDuhaData = null;
let swIcon = '';
const swNotifiedKeys = new Set();

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      try {
        const resIndex = await fetch('./index.html', { cache: 'reload' });
        if (resIndex && resIndex.ok) {
          await cache.put('./index.html', resIndex.clone());
          await cache.put('./', resIndex.clone());
        }
      } catch (e) {}
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, copy.clone());
              cache.put('./index.html', copy.clone());
              cache.put('./', copy);
            });
          }
          return networkResponse;
        })
        .catch(async () => {
          const cachedExact = await caches.match(event.request, { ignoreSearch: true });
          if (cachedExact) return cachedExact;
          const cachedIndex = await caches.match('./index.html');
          if (cachedIndex) return cachedIndex;
          const cachedRoot = await caches.match('./');
          if (cachedRoot) return cachedRoot;
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'SYNC_SCHEDULES') {
    swTasks = Array.isArray(data.tasks) ? data.tasks : [];
    swDuhaData = data.duhaData || null;
    if (data.icon) swIcon = data.icon;
  }
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const action = event.action;
  const data = notif.data || {};
  notif.close();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (action) {
            client.postMessage({
              type: 'NOTIF_ACTION',
              action: action,
              kind: data.kind,
              taskId: data.taskId
            });
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('./');
      }
    })
  );
});

// Background check while Service Worker remains active
setInterval(() => {
  if (!swTasks.length && !swDuhaData) return;
  const now = new Date();
  const nowMs = now.getTime();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayKey = `${y}-${m}-${d}`;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const currentHHMM = `${hh}:${mm}`;

  // Check timed tasks
  swTasks.forEach((task) => {
    const tDate = task.targetDate || todayKey;
    const key = `task_${task.id}_${todayKey}_${currentHHMM}`;
    if (!task.done && !task.isFlexible && tDate === todayKey && task.time === currentHHMM && !swNotifiedKeys.has(key)) {
      swNotifiedKeys.add(key);
      const titleLine = (task.title || '').split(/\r?\n/)[0] || 'مهمة';
      self.registration.showNotification('🔔 تذكير: ' + titleLine, {
        body: 'حان الآن موعد المهمة',
        icon: swIcon || undefined,
        badge: swIcon || undefined,
        tag: 'task-alert-' + task.id,
        renotify: true,
        requireInteraction: true,
        vibrate: [500, 200, 500, 200, 500],
        data: { kind: 'task', taskId: task.id },
        actions: [
          { action: 'task_done', title: '✅ تم التنفيذ' },
          { action: 'task_snooze', title: '⏳ تأجيل 30 د' }
        ]
      }).catch(() => {});
    }
  });
}, 15000);
