// ===========================================================================
// MALHAR REALTY CRM — Chrome / Web Push notifications (client side)
// ===========================================================================
import { api } from './api.js'

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function pushPermission() {
  return pushSupported() ? Notification.permission : 'unsupported'
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export function registerWorker() {
  return navigator.serviceWorker.register('/sw.js?v=6', { scope: '/', updateViaCache: 'none' })
}

/** Ask for permission (if needed) and register this browser with the server. */
let enabling = null
export function enablePush() {
  // Two calls at once would register the same device twice.
  enabling = enabling || subscribe().finally(() => { enabling = null })
  return enabling
}

async function subscribe() {
  if (!pushSupported()) throw new Error('This browser does not support notifications. Use Google Chrome.')
  if (!window.isSecureContext) throw new Error('Notifications need HTTPS. Open the CRM using its https:// address.')
  let perm = Notification.permission
  if (perm === 'default') perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them from the lock icon in the address bar.')
  const reg = await registerWorker()
  await navigator.serviceWorker.ready
  const { publicKey } = await api('/notifications/vapid-public-key')
  let sub = await reg.pushManager.getSubscription()
  if (sub) {
    // Re-subscribe if the server key changed.
    const current = sub.options && sub.options.applicationServerKey
    if (current) {
      const a = new Uint8Array(current)
      const b = urlBase64ToUint8Array(publicKey)
      if (a.length !== b.length || a.some((v, i) => v !== b[i])) {
        await sub.unsubscribe().catch(() => {})
        sub = null
      }
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })
  }
  await api('/notifications/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } })
  return true
}

export async function disablePush() {
  if (!pushSupported()) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = reg && (await reg.pushManager.getSubscription())
  if (sub) {
    await api('/notifications/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {})
    await sub.unsubscribe().catch(() => {})
  }
}

export async function isPushActive() {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = reg && (await reg.pushManager.getSubscription())
  return !!sub
}

/** Silently refresh the subscription after login when permission was already granted. */
export async function syncPushSilently() {
  try {
    if (pushPermission() === 'granted') await enablePush()
  } catch (e) {
    /* ignore */
  }
}
