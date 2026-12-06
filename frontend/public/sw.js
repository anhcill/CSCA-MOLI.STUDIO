// Service Worker - Safe caching strategy
// Version bump -> old caches purged on activate
const APP_VERSION = '4.4';
const CACHE_VERSION = `csca-moli-v${APP_VERSION}`;
const STATIC_CACHE = `static-${CACHE_VERSION}`;
const IMAGE_CACHE = `images-${CACHE_VERSION}`;

// Pre-cache: offline page + app shell essentials
const PRECACHE = [
  '/offline.html',
  '/manifest.webmanifest?v=4.0',
  '/icons/app-icon-v3-192x192.png',
  '/icons/app-icon-v3-512x512.png',
  '/icons/apple-touch-icon-v3.png',
  '/images/logo.svg',
  '/images/moly-logo.png',
];

// NEVER cache these API paths (auth, exam submissions, payments)
const API_BLACKLIST = [
  '/api/auth/',
  '/api/users/',
  '/api/exam',
  '/api/payment',
  '/api/admin',
  '/api/ai/',
];

// ─── Install: pre-cache offline page + icons ───
// Do NOT skipWaiting here — let the app control when to activate safely
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      Promise.all(
        PRECACHE.map((asset) =>
          cache.add(new Request(asset, { cache: 'reload' }))
        )
      )
    )
  );
  // New SW waits until all tabs close OR app sends SKIP_WAITING / SKIP_WAITING_IF_SAFE
});

// ─── Activate: purge old caches, enable navigation preload, and claim clients ───
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== IMAGE_CACHE)
            .map((k) => caches.delete(k))
        )
      ),
      self.registration.navigationPreload
        ? self.registration.navigationPreload.enable().catch(() => {})
        : Promise.resolve(),
      self.clients.claim(),
    ])
  );
});

// Message: controlled skip-waiting + version query.
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (event.data.type === 'SKIP_WAITING_IF_SAFE') {
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clients) => {
          const hasActiveExamClient = clients.some((client) => {
            try {
              const pathname = new URL(client.url).pathname;
              return pathname.startsWith('/exam/') && !pathname.includes('/result');
            } catch {
              return false;
            }
          });
          if (!hasActiveExamClient) {
            return self.skipWaiting();
          }
        })
    );
    return;
  }

  if (event.data.type === 'GET_VERSION') {
    event.ports?.[0]?.postMessage({ version: APP_VERSION, cacheVersion: CACHE_VERSION });
  }
});

// ─── Push notification handler ───
self.addEventListener('push', (event) => {
  if (!event.data) return;
  try {
    const data = event.data.json();
    const title = data.title || 'Moly – Luyện thi CSCA';
    const options = {
      body: data.body || '',
      icon: '/icons/app-icon-v3-192x192.png',
      badge: '/icons/app-icon-v3-192x192.png',
      data: { url: data.url || '/' },
      tag: data.tag || 'csca-notification',
    };
    event.waitUntil(self.registration.showNotification(title, options));
  } catch (e) {
    // Fallback for plain text
    event.waitUntil(
      self.registration.showNotification('Moly – Luyện thi CSCA', {
        body: event.data.text(),
        icon: '/icons/app-icon-v3-192x192.png',
      })
    );
  }
});

// ─── Notification click: open URL ───
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});

// ─── Fetch ───
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET
  if (request.method !== 'GET') return;

  // Chromium workaround: fetch() throws TypeError for 'only-if-cached' outside 'same-origin' mode
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  // Skip speculative browser prefetches/prerenders (e.g. from Google/Bing/Edge search)
  // so a cancelled or failed speculation can never cache /offline.html as HTTP 200
  const purpose = (
    request.headers.get('Sec-Purpose') ||
    request.headers.get('Purpose') ||
    ''
  ).toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('prerender')) return;

  // Skip non-http (chrome-extension, etc.)
  if (!url.protocol.startsWith('http')) return;

  // Skip cross-origin requests (analytics, CDNs handle own caching)
  if (url.origin !== self.location.origin) return;

  // ── NEVER cache sensitive API routes ──
  if (API_BLACKLIST.some((path) => url.pathname.startsWith(path))) return;

  // ── Navigation requests: preload → network → clean retries → offline fallback ──
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }

  // ── Static assets (JS, CSS, fonts): stale-while-revalidate ──
  if (
    request.destination === 'script' ||
    request.destination === 'style' ||
    request.destination === 'font' ||
    url.pathname.startsWith('/_next/static/')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fetchPromise = fetch(request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        }).catch(() => cached || Response.error());

        return cached || fetchPromise;
      })
    );
    return;
  }

  // ── Images: cache-first, cap cache size ──
  if (
    request.destination === 'image' ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;

        return fetch(request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(IMAGE_CACHE).then((cache) => {
              cache.put(request, clone);
              // Cap image cache at 100 entries
              trimCache(IMAGE_CACHE, 100);
            });
          }
          return response;
        }).catch(() => {
          // Could return a placeholder, but just fail gracefully
          return new Response('', { status: 408 });
        });
      })
    );
    return;
  }

  // ── Manifest: network-first so installed app names update faster ──
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error())
    );
    return;
  }

  // All other requests: network only (don't cache random stuff)
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isNavigatorOffline() {
  return typeof self.navigator !== 'undefined' && self.navigator.onLine === false;
}

function isAbortError(error, request) {
  return Boolean(
    (request && request.signal && request.signal.aborted) ||
    (error && error.name === 'AbortError')
  );
}

function createCleanNavigationRequest(rawUrl) {
  return new Request(rawUrl, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'manual',
  });
}

async function buildOfflineFallbackResponse() {
  const cached = await caches.match('/offline.html');
  if (!cached) {
    return Response.error();
  }

  const headers = new Headers(cached.headers);
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  headers.set('Pragma', 'no-cache');

  return new Response(await cached.arrayBuffer(), {
    status: 200,
    statusText: 'OK',
    headers,
  });
}

async function handleNavigation(event) {
  const { request } = event;

  // 1. Prefer the browser's Navigation Preload response if available
  try {
    const preloadResponse = await event.preloadResponse;
    if (preloadResponse) {
      return preloadResponse;
    }
  } catch {
    // Fall through to normal fetch + clean retries
  }

  // 2. Primary network fetch with the original navigation request
  try {
    return await fetch(request);
  } catch (firstError) {
    if (isAbortError(firstError, request)) {
      return Response.error();
    }
  }

  // 3. Fast-path to offline fallback when the browser already knows the device is offline
  if (isNavigatorOffline()) {
    return buildOfflineFallbackResponse();
  }

  // 4. Retry with a fresh clean Request (avoid reusing a potentially aborted/tainted navigate Request)
  const retryDelays = [350, 900];
  for (const delayMs of retryDelays) {
    await sleep(delayMs);

    if (request.signal && request.signal.aborted) {
      return Response.error();
    }

    try {
      return await fetch(createCleanNavigationRequest(request.url));
    } catch (retryError) {
      if (isAbortError(retryError, request)) {
        return Response.error();
      }
      if (isNavigatorOffline()) {
        return buildOfflineFallbackResponse();
      }
    }
  }

  // 5. All network attempts failed: serve cached offline fallback with no-store
  return buildOfflineFallbackResponse();
}

// ─── Helper: trim cache to max entries ───
function trimCache(cacheName, maxItems) {
  caches.open(cacheName).then((cache) => {
    cache.keys().then((keys) => {
      if (keys.length > maxItems) {
        cache.delete(keys[0]).then(() => trimCache(cacheName, maxItems));
      }
    });
  });
}
