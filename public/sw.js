const CACHE_VERSION = '2026-12-23-v3';
const SCOPE_URL = new URL(self.registration.scope);
const CACHE_PREFIX = `frame-editor-shell:${SCOPE_URL.pathname}:`;
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const INDEX_URL = new URL('index.html', SCOPE_URL).href;
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable.png',
].map((asset) => new URL(asset, SCOPE_URL).href);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function openCache() {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

async function matchCached(cache, key) {
  try {
    return await cache?.match(key);
  } catch {
    return undefined;
  }
}

function rememberResponse(event, cache, key, response) {
  if (cache && response.ok) {
    // Keep the worker alive until the cache write completes, but don't delay the
    // response or prevent online use if storage is full or unavailable.
    event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE_URL.origin || !url.pathname.startsWith(SCOPE_URL.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await openCache();
        try {
          const response = await fetch(request);
          if (response.headers.get('content-type')?.includes('text/html')) {
            return rememberResponse(event, cache, INDEX_URL, response);
          }
          return response;
        } catch {
          return (await matchCached(cache, request)) ?? (await matchCached(cache, INDEX_URL)) ??
            new Response('Frame is unavailable offline. Please reconnect and reload.', {
              status: 503,
              headers: { 'content-type': 'text/plain; charset=utf-8' },
            });
        }
      })()
    );
    return;
  }

  const relativePath = url.pathname.slice(SCOPE_URL.pathname.length);
  if (relativePath.startsWith('assets/') || relativePath.startsWith('ffmpeg/')) {
    event.respondWith(
      (async () => {
        const cache = await openCache();
        const cached = await matchCached(cache, request);
        if (cached) return cached;
        const response = await fetch(request);
        // A static host may return its SPA HTML fallback for a missing asset.
        // Never cache that as JavaScript, CSS, a worker, or a WASM binary.
        if (response.headers.get('content-type')?.includes('text/html')) return response;
        return rememberResponse(event, cache, request, response);
      })()
    );
  }
});
