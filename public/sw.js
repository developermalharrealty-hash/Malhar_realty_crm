// MALHAR REALTY CRM — service worker (app-shell cache + network-first API)
const VERSION = 'malhar-crm-v2'
const SHELL_CACHE = `${VERSION}-shell`
const SHELL_ASSETS = [
  '/',
  '/static/app.css',
  '/static/app.js',
  '/static/js/api.js',
  '/static/js/ui.js',
  '/static/js/context.js',
  '/static/js/views/login.js',
  '/static/js/views/leads.js',
  '/static/js/views/leadDetail.js',
  '/static/js/views/leadForm.js',
  '/static/js/views/followups.js',
  '/static/js/views/sales.js',
  '/static/js/views/reports.js',
  '/static/js/views/admin.js',
  '/static/js/views/more.js',
  '/manifest.webmanifest',
  '/static/icons/icon-192.png',
  '/static/icons/icon-512.png'
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('malhar-crm-') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // API: network-first, never cache responses (contains private CRM data)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(req).catch(() => new Response(JSON.stringify({ error: 'You are offline. Please check your connection.' }), { status: 503, headers: { 'Content-Type': 'application/json' } })))
    return
  }

  // Navigations: network-first, fall back to cached shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(SHELL_CACHE).then((c) => c.put('/', copy)).catch(() => {})
          return res
        })
        .catch(() => caches.match('/'))
    )
    return
  }

  // Static assets: cache-first with background refresh
  if (url.pathname.startsWith('/static/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(req).then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone()
              caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {})
            }
            return res
          })
          .catch(() => cached)
        return cached || network
      })
    )
  }
})
