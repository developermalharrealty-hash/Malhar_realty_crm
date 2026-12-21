// ===========================================================================
// Notifications routes: in-app list, read state, Chrome push subscriptions.
// ===========================================================================
import 'server-only'
import { authenticate } from '../../core/auth'
import { Router, badRequest, json, str } from '../../core/http'
import { nowSql } from '../../core/time'
import { cols } from '../../db/mongo'
import { getVapidKeys, notifyUsers } from './service'

export function registerNotificationRoutes(r: Router) {
  r.get('/notifications', async (ctx) => {
    const user = await authenticate(ctx.req)
    const limit = Math.min(100, Math.max(1, Number(ctx.query.get('limit') || 40) || 40))
    const { notifications, pushSubs } = await cols()
    const [items, unread, subs] = await Promise.all([
      notifications.find({ user_id: user.id }, { projection: { _id: 0, createdAt: 0 } }).sort({ created_at: -1, id: -1 }).limit(limit).toArray(),
      notifications.countDocuments({ user_id: user.id, read_at: null }),
      pushSubs.countDocuments({ user_id: user.id }),
    ])
    return json({ notifications: items, unread, push_devices: subs })
  })

  r.get('/notifications/unread-count', async (ctx) => {
    const user = await authenticate(ctx.req)
    const { notifications } = await cols()
    return json({ unread: await notifications.countDocuments({ user_id: user.id, read_at: null }) })
  })

  r.post('/notifications/read', async (ctx) => {
    const user = await authenticate(ctx.req)
    const { notifications } = await cols()
    const now = nowSql()
    if (ctx.body.all) {
      await notifications.updateMany({ user_id: user.id, read_at: null }, { $set: { read_at: now } })
    } else {
      const ids = (Array.isArray(ctx.body.ids) ? ctx.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 200)
      if (!ids.length) throw badRequest('No notifications selected')
      await notifications.updateMany({ user_id: user.id, id: { $in: ids }, read_at: null }, { $set: { read_at: now } })
    }
    return json({ ok: true })
  })

  r.get('/notifications/vapid-public-key', async (ctx) => {
    await authenticate(ctx.req)
    const { publicKey } = await getVapidKeys()
    return json({ publicKey })
  })

  r.post('/notifications/subscribe', async (ctx) => {
    const user = await authenticate(ctx.req)
    const sub = ctx.body.subscription || {}
    const endpoint = str(sub.endpoint, 1000)
    const p256dh = str(sub.keys?.p256dh, 200)
    const auth = str(sub.keys?.auth, 100)
    if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) throw badRequest('Invalid push subscription')
    const { pushSubs } = await cols()
    await pushSubs.updateOne(
      { endpoint },
      {
        $set: { endpoint, keys: { p256dh, auth }, user_id: user.id, user_agent: str(ctx.req.headers.get('user-agent'), 300), failures: 0 },
        $setOnInsert: { created_at: nowSql(), last_success_at: null },
      },
      { upsert: true }
    )
    return json({ ok: true })
  })

  r.post('/notifications/unsubscribe', async (ctx) => {
    const user = await authenticate(ctx.req)
    const endpoint = str(ctx.body.endpoint, 1000)
    const { pushSubs } = await cols()
    if (endpoint) await pushSubs.deleteOne({ endpoint, user_id: user.id })
    return json({ ok: true })
  })

  r.post('/notifications/test', async (ctx) => {
    const user = await authenticate(ctx.req)
    await notifyUsers([user.id], {
      type: 'system',
      title: 'MALHAR REALTY CRM',
      body: 'Chrome notifications are working on this device.',
      url: '/#/leads',
    })
    return json({ ok: true })
  })
}
