/* Rook service worker. Versioned cache: bump VERSION on every build that
   changes the shell, and old caches are deleted on activate. API calls are
   never cached. Keep CACHE_NAME and the shell list in step with
   src/shared/pwa.ts; tests check both files agree. */
const VERSION = 6
const CACHE_NAME = `rook-shell-v${VERSION}`

const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/offline.html',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-180.png',
  '/icons/maskable-192.png',
  '/icons/maskable-512.png',
]

const OFFLINE_URL = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => undefined),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('rook-shell-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

function isApi(url) {
  try {
    return new URL(url).pathname.startsWith('/api/')
  } catch {
    return String(url).indexOf('/api/') !== -1
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = request.url

  // API calls always go to the network. Chess needs the server.
  if (isApi(url)) return

  // Page loads: network first so a new build is never stale, then the cached
  // shell, then the offline page.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put('/', copy))
          return response
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME)
          const shell = await cache.match('/')
          if (shell) return shell
          const offline = await cache.match(OFFLINE_URL)
          if (offline) return offline
          return new Response('You are offline.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        }),
    )
    return
  }

  // Static files (scripts, styles, icons; the engine caches on first use, never precached): cache first, then network.
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
          }
          return response
        }),
    ),
  )
})
