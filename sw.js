const CACHE = 'adhkar-v12';
const ASSETS = [
  './',
  'index.html',
  'styles.css?v=8',
  'app.js?v=8',
  'data.js?v=8',
  'manifest.json',
  'audio/salat.mp3',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];
const REM_CACHE = 'adhkar-reminders';
const REM_KEY = '/reminder-config';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE && k !== REM_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// الصفحة: من الشبكة الأول (عشان أي تحديث يوصل فوراً)، ولو مفيش نت نستخدم النسخة المحفوظة.
// الملفات: من الكاش الأول، وأي ملف جديد يتحفظ.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('index.html').then((hit) => hit || caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        return res;
      });
    })
  );
});

/* ---------- تذكير الصلاة على النبي ---------- */

const SALAT_TITLE = 'صلّ على النبي ﷺ';
const SALAT_BODY = 'اللهم صل على محمد عدد ما ذكره الذاكرون وغفل عن ذكره الغافلون';

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'reminder-config') return;
  event.waitUntil(
    caches.open(REM_CACHE)
      .then((cache) => cache.put(REM_KEY, new Response(JSON.stringify(data.config || {}), {
        headers: { 'Content-Type': 'application/json' }
      })))
  );
});

function pad(n) { return (n < 10 ? '0' : '') + n; }

function dayMatches(item, day) {
  if (item.days === 'daily') return true;
  if (item.days === 'friday') return day === 5;
  return String(day) === String(item.days);
}

async function checkAndNotify() {
  const cache = await caches.open(REM_CACHE);
  const res = await cache.match(REM_KEY);
  if (!res) return;
  let cfg;
  try { cfg = await res.json(); } catch (e) { return; }
  if (!cfg || !cfg.enabled || !Array.isArray(cfg.items)) return;

  const now = new Date();
  const hhmm = pad(now.getHours()) + ':' + pad(now.getMinutes());
  const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  cfg.fired = cfg.fired || {};
  let changed = false;

  for (const item of cfg.items) {
    if (!dayMatches(item, now.getDay())) continue;
    if (item.time !== hhmm) continue;
    const key = item.id + '@' + today;
    if (cfg.fired[key]) continue;
    cfg.fired[key] = true;
    changed = true;
    await self.registration.showNotification(SALAT_TITLE, {
      body: SALAT_BODY,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: 'adhkar-salat',
      renotify: true,
      dir: 'rtl',
      lang: 'ar'
    });
  }

  if (changed) {
    await cache.put(REM_KEY, new Response(JSON.stringify(cfg), {
      headers: { 'Content-Type': 'application/json' }
    }));
  }
}

// مش مضمون: كروم أندرويد بس، ومحتاج التطبيق متثبت ومستخدم كفاية.
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'adhkar-reminder') event.waitUntil(checkAndNotify());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.indexOf(self.registration.scope) === 0 && 'focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./?s=reminder');
    })
  );
});
