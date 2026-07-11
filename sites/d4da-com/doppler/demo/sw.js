const CACHE_NAME = 'doppler-world-shell-472eadaf326c';
const APP_SHELL = [
  '/doppler/demo/index.html',
  '/doppler/demo/pwa-manifest.json',
  '/doppler/demo/favicon.svg',
  '/doppler/demo/styles/rd.css',
  '/doppler/demo/styles/rd-tokens.css',
  '/doppler/demo/styles/rd-primitives.css',
  '/doppler/demo/styles/rd-components.css',
  '/doppler/demo/ui/styles/app.css',
  '/doppler/demo/ui/token-press/styles.css',
  '/doppler/demo/ui/xray/styles.css',
  '/doppler/demo/demo.js',
  '/doppler/demo/boot.js',
  '/doppler/demo/core.js',
  '/doppler/demo/input.js',
  '/doppler/demo/models.js',
  '/doppler/demo/output.js',
  '/doppler/demo/pwa.js',
  '/doppler/demo/report.js',
  '/doppler/demo/settings.js',
  '/doppler/demo/ui/token-press/metrics.js',
  '/doppler/demo/examples.json',
  '/doppler/demo/assets/pwa/icon-192.png',
  '/doppler/demo/assets/pwa/icon-512.png',
  '/doppler/demo/assets/pwa/icon-maskable-512.png',
  '/doppler/demo/assets/pwa/shortcut-new-96.png',
  '/doppler/demo/assets/pwa/shortcut-xray-96.png',
  '/doppler/demo/assets/pwa/screenshot-desktop.png',
];

function isDemoAsset(url) {
  return url.origin === self.location.origin
    && (url.pathname.startsWith('/doppler/demo/') || url.pathname.startsWith('/doppler/src/'));
}

async function cacheShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(APP_SHELL);
}

const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);
const NETWORK_RETRY_DELAYS_MS = [150, 500];

function waitForRetry(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function fetchWithRetry(request) {
  let lastError = null;
  for (let attempt = 0; attempt <= NETWORK_RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) {
      await waitForRetry(NETWORK_RETRY_DELAYS_MS[attempt - 1]);
    }
    try {
      const response = await fetch(request, attempt > 0 ? { cache: 'reload' } : undefined);
      if (!RETRYABLE_STATUS_CODES.has(response.status) || attempt === NETWORK_RETRY_DELAYS_MS.length) {
        return response;
      }
    } catch (error) {
      lastError = error;
      if (attempt === NETWORK_RETRY_DELAYS_MS.length) {
        throw error;
      }
    }
  }
  throw lastError ?? new Error('Doppler module fetch failed');
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetchWithRetry(request);
    if (response.ok) {
      cache.put('/doppler/demo/index.html', response.clone());
    }
    return response;
  } catch {
    return (await cache.match('/doppler/demo/index.html')) ?? Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const networkFetch = fetchWithRetry(request)
    .then((response) => {
      if (response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);
  if (cached) {
    return cached;
  }
  return (await networkFetch) ?? Response.error();
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }
  const url = new URL(request.url);
  if (!isDemoAsset(url)) {
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
