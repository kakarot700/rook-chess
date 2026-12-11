// The installable-app bits that both the page and the tests can read: the
// cache name and version, the shell precache list, and the offline page text.
// The service worker in public/sw.js must use the same values; a test checks
// that the two files agree, so a version bump here without one there fails.
export const PWA_VERSION = 6
export const CACHE_NAME = `rook-shell-v${PWA_VERSION}`

/** The app shell: the page, its style and script, and the icons. */
export const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-180.png',
  '/icons/maskable-192.png',
  '/icons/maskable-512.png',
  '/offline.html',
] as const

/** A navigation that cannot be served goes here, so the user sees the app shell and a clear offline note. */
export const OFFLINE_URL = '/offline.html'

export const OFFLINE_ASSETS = [OFFLINE_URL] as const

/** True for an API call. The worker never caches API answers: chess needs the server. */
export function isApi(url: string) {
  try {
    return new URL(url).pathname.startsWith('/api/')
  } catch {
    return url.startsWith('/api/')
  }
}

/** True for a page load (top-level navigation), whatever the path. */
export function isNavigation(request: { mode?: string; url?: string }) {
  if (request.mode === 'navigate') return true
  try {
    const path = new URL(request.url ?? '').pathname
    return !path.includes('.')
  } catch {
    return false
  }
}

/** Pages and assets the worker may cache. Everything else goes to the network. */
export function cacheable(request: { url?: string; method?: string }) {
  if ((request.method ?? 'GET') !== 'GET') return false
  if (!request.url) return false
  if (isApi(request.url)) return false
  return true
}

/** The short line shown when the app opens with no network. */
export const OFFLINE_HEADING = 'You are offline'
export const OFFLINE_LINE =
  'The board and your saved pages still open. Anything that needs the server will say so.'
