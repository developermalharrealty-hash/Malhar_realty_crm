// MALHAR REALTY CRM — service worker
//  • app-shell cache for offline start
//  • API is always network-only (private CRM data is never cached)
//  • Chrome push notifications (new leads, assignments, follow-up reminders)
const VERSION = 'malhar-crm-v6'
const SHELL_CACHE = `${VERSION}-shell`
const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/static/icons/icon-192.png',
  '/static/icons/icon-512.png',
  '/static/brand/logo-mark.png',
  '/static/brand/logo-full.png'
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
      .then(async (keys) => {
        const old = keys.filter((k) => k.startsWith('malhar-crm-') && k !== SHELL_CACHE)
        await Promise.all(old.map((k) => caches.delete(k)))
        await self.clients.claim()
        // Upgrading from an older worker: reload its open pages so nobody stays on an old CRM.
        if (old.length) {
          const pages = await self.clients.matchAll({ type: 'window' })
          await Promise.all(pages.map((c) => c.navigate(c.url).catch(() => {})))
        }
      })
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req).catch(
        () => new Response(JSON.stringify({ error: 'You are offline. Please check your connection.' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
      )
    )
    return
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Only the CRM itself is the offline screen, not public pages like /privacy.
          if (url.pathname === '/') {
            const copy = res.clone()
            caches.open(SHELL_CACHE).then((c) => c.put('/', copy)).catch(() => {})
          }
          return res
        })
        .catch(() => caches.match('/'))
    )
    return
  }

  if (url.pathname.startsWith('/static/') || url.pathname.startsWith('/_next/static/') || url.pathname === '/manifest.webmanifest') {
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

// ---------------------------------------------------------------------------
// Push notifications
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: 'MALHAR REALTY CRM', body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'MALHAR REALTY CRM'
  const options = {
    body: data.body || '',
    icon: data.icon || '/static/icons/icon-192.png',
    badge: data.badge || '/static/icons/favicon-32.png',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    silent: false,
    vibrate: data.type === 'followup_due' ? [260, 120, 260, 120, 420] : [180, 90, 180],
    requireInteraction: data.type === 'followup_due' || data.type === 'lead_assigned',
    data: { url: data.url || '/#/leads' }
  }
  event.waitUntil(
    self.registration.showNotification(title, options).then(() =>
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
        list.forEach((c) => c.postMessage({ type: 'push-received' }))
      })
    )
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || '/#/leads', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          c.postMessage({ type: 'navigate', url: target })
          return c.focus()
        }
      }
      return self.clients.openWindow(target)
    })
  )
})
