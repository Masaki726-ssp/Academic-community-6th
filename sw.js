/* Service Worker: OMR สังคมวิชาการครั้งที่ 6 (SA6 OMR) */
const CACHE_NAME = 'sa6-omr-cache-v1.0.0';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './assets/logo.png',
  './css/styles.css',
  './js/config.js',
  './js/auth.js',
  './js/db.js',
  './js/exams.js',
  './js/designer.js',
  './js/omr-engine.js',
  './js/scanner.js',
  './js/students.js',
  './js/reports.js',
  './js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => Promise.resolve())
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // ข้ามคำขอ Firestore / Firebase API เพื่อไม่ให้แคชข้อมูลเรียลไทม์ผิดพลาด
  if (url.hostname.includes('firestore.googleapis.com') || url.hostname.includes('firebase')) {
    return;
  }

  // กลยุทธ์ Network First สำหรับไฟล์โค้ดของแอป และ Cache First สำหรับไลบรารี/ภาพ
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
    );
  } else {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
      })
    );
  }
});
