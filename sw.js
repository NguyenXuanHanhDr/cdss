/* ============================================================
   Service Worker v2.0 — Trợ Lý Lâm Sàng & Dược Lý Y Khoa (CDSS)
   Phát triển bởi Dr Xuân Hạnh
   Chiến lược Network-First: luôn tải bản mới nhất khi có 4G/5G/Wi-Fi,
   tự động lấy từ bộ nhớ đệm khi mất mạng (Tab 3 chạy 100% Offline).
   ============================================================ */

const CACHE_NAME = 'cdss-dr-hanh-v2';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=2.0',
  './app.js?v=2.0',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Chỉ cache GET và KHÔNG BAO GIỜ chặn/cache lệnh gọi tới Google Gemini API
  if (request.method !== 'GET') return;
  if (url.hostname.includes('generativelanguage.googleapis.com')) return;

  // Chiến lược Network-First cho toàn bộ tài nguyên ứng dụng (tránh kẹt bản cũ trên điện thoại đồng nghiệp)
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return undefined;
        })
      )
  );
});
