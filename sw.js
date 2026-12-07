/* ============================================================
   Service Worker — Trợ Lý Lâm Sàng & Dược Lý Y Khoa (CDSS)
   Hỗ trợ cài đặt PWA & chạy ngoại tuyến Tab 3 (Tính toán Lâm sàng)
   ============================================================ */

const CACHE_NAME = 'cdss-troly-lamsang-v12';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=12',
  './app.js?v=12',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Chỉ xử lý GET và bỏ qua mọi lệnh gọi tới Google Gemini API
  if (request.method !== 'GET') return;
  if (url.hostname.includes('generativelanguage.googleapis.com')) return;

  // Cùng origin (app shell): Network-first để luôn lấy bản mới nhất khi có mạng, fallback cache khi offline
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Tài nguyên CDN (Tailwind, Marked, Fonts): Cache-first, cập nhật nền
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
