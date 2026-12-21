// ===========================================================================
// Notifications: stored in MongoDB (in-app bell) + delivered as Chrome / Web
// Push notifications through VAPID. VAPID keys are generated on first use and
// kept in the `settings` collection, so no manual key setup is needed.
// ===========================================================================
import 'server-only'
import * as webpushNs from 'web-push'
const webpush: typeof import('web-push') = (webpushNs as any).default || webpushNs
import { env } from '../../config/env'
import { decryptSecret, encryptSecret } from '../../core/crypto'
import { nowSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import type { NotificationDoc } from '../../db/types'

interface VapidKeys {
  publicKey: string
  privateKey: string
}

let vapidCache: VapidKeys | null = null

export async function getVapidKeys(): Promise<VapidKeys> {
  if (vapidCache) return vapidCache
  const { settings } = await cols()
  let doc = await settings.findOne({ _id: 'vapid' })
  if (!doc) {
    const keys = webpush.generateVAPIDKeys()
    try {
      await settings.insertOne({ _id: 'vapid', public_key: keys.publicKey, private_key_enc: encryptSecret(keys.privateKey), created_at: nowSql() })
    } catch {
      // Another process created it first — fall through and read it.
    }
    doc = await settings.findOne({ _id: 'vapid' })
  }
  const privateKey = decryptSecret(doc!.private_key_enc)
  if (!privateKey) throw new Error('Unable to decrypt VAPID key (ENCRYPTION_KEY changed?)')
  vapidCache = { publicKey: doc!.public_key, privateKey }
  return vapidCache
}

export interface NotifyInput {
  type: NotificationDoc['type']
  title: string
  body: string
  url?: string
  lead_id?: number | null
}

/**
 * Store a notification for each user and push it to their subscribed browsers.
 * Never throws — a notification problem must not break lead handling.
 */
export async function notifyUsers(userIds: (number | null | undefined)[], input: NotifyInput) {
  const ids = Array.from(new Set(userIds.filter((x): x is number => typeof x === 'number' && x > 0)))
  if (!ids.length) return
  try {
    const c = await cols()
    const activeUsers = await c.users.find({ id: { $in: ids }, active: true }, { projection: { id: 1 } }).toArray()
    const targets = activeUsers.map((u) => u.id)
    if (!targets.length) return
    const now = nowSql()
    const url = input.url || (input.lead_id ? `/#/lead/${input.lead_id}` : '/#/leads')
    const docs: NotificationDoc[] = []
    for (const uid of targets) {
      docs.push({
        id: await nextId('notification'),
        user_id: uid,
        type: input.type,
        title: input.title.slice(0, 140),
        body: input.body.slice(0, 400),
        url,
        lead_id: input.lead_id || null,
        read_at: null,
        created_at: now,
        createdAt: new Date(),
      })
    }
    await c.notifications.insertMany(docs)
    await pushToUsers(targets, { type: input.type, title: input.title, body: input.body, url, tag: input.lead_id ? `lead-${input.lead_id}-${input.type}` : undefined })
  } catch (e) {
    console.error('[notify] failed', e)
  }
}

export async function notifyAdmins(input: NotifyInput, exceptUserId?: number | null) {
  try {
    const { users } = await cols()
    const admins = await users.find({ role: 'admin', active: true }, { projection: { id: 1 } }).toArray()
    await notifyUsers(admins.map((a) => a.id).filter((id) => id !== exceptUserId), input)
  } catch (e) {
    console.error('[notify] admins failed', e)
  }
}

async function pushToUsers(userIds: number[], payload: { type?: string; title: string; body: string; url: string; tag?: string }) {
  const c = await cols()
  const subs = await c.pushSubs.find({ user_id: { $in: userIds } }).toArray()
  if (!subs.length) return
  const keys = await getVapidKeys()
  const body = JSON.stringify({ ...payload, icon: '/static/icons/icon-192.png', badge: '/static/icons/favicon-32.png' })
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, {
          vapidDetails: { subject: env().vapidSubject, publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: 24 * 3600,
          urgency: 'high',
        })
        await c.pushSubs.updateOne({ endpoint: s.endpoint }, { $set: { last_success_at: nowSql(), failures: 0 } })
      } catch (e: any) {
        const code = e?.statusCode
        if (code === 404 || code === 410) {
          // Browser unsubscribed / expired.
          await c.pushSubs.deleteOne({ endpoint: s.endpoint })
        } else {
          const res = await c.pushSubs.findOneAndUpdate({ endpoint: s.endpoint }, { $inc: { failures: 1 } }, { returnDocument: 'after' })
          if (res && res.failures >= 10) await c.pushSubs.deleteOne({ endpoint: s.endpoint })
          console.warn('[push] send failed', code || e?.message)
        }
      }
    })
  )
}
