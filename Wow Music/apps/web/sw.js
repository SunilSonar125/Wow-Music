const SHELL_CACHE = 'wow-music-shell-v13';
const AUDIO_CACHE = 'wow-music-audio-v1';

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/assets/wow-music-logo.png',
  '/js/app.js',
  '/js/api.js',
  '/js/artwork.js',
  '/js/theme.js',
  '/js/audioEngine.js',
  '/js/store.js',
  '/js/ui.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((k) => k !== SHELL_CACHE && k !== AUDIO_CACHE)
        .map((k) => caches.delete(k)),
    )),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Serve cached offline audio first when available
  if (url.pathname.startsWith('/api/tracks/') && url.pathname.endsWith('/stream')) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request.url.split('?')[0]) || await cache.match(event.request);
        if (cached) return cached;
        return fetch(event.request);
      }),
    );
    return;
  }

  // Network-first for API data
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for app shell so fresh JS/HTML/CSS/logo always load cleanly
  // (prevents mixed stale module crashes while still supporting offline fallback)
  event.respondWith(
    fetch(event.request).then((res) => {
      if (res && res.ok) {
        caches.open(SHELL_CACHE).then((c) => c.put(event.request, res.clone())).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(event.request)),
  );
});
