// ===========================================================================
// Privacy Shield: screen blackout when the CRM tab loses focus, a personal
// watermark, copy / print / screenshot-key blocking. Settings are managed by
// administrators; blocked attempts are recorded for review.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import { Router, json, str } from '../../core/http'
import { cols } from '../../db/mongo'
import { notifyAdmins } from '../notifications/service'

export const PRIVACY_DEFAULTS = {
  enabled: true,
  blackout_on_switch: true,
  watermark: true,
  block_copy: true,
  block_screenshot_keys: true,
  block_print: true,
  apply_to_admins: false,
  alert_admins: true,
}
type Privacy = typeof PRIVACY_DEFAULTS

async function getPrivacy(): Promise<Privacy> {
  const { settings } = await cols()
  const doc = await settings.findOne({ _id: 'privacy' })
  const { _id, ...rest } = (doc || {}) as any
  return { ...PRIVACY_DEFAULTS, ...rest }
}

// One admin alert per employee per 10 minutes at most.
const lastAlert = new Map<number, number>()

export function registerPrivacyRoutes(r: Router) {
  /** Effective shield for the signed-in user. */
  r.get('/privacy', async (ctx) => {
    const me = await authenticate(ctx.req)
    const p = await getPrivacy()
    const active = p.enabled && (me.role !== 'admin' || p.apply_to_admins)
    return json({ shield: { ...p, enabled: active } })
  })

  r.get('/admin/privacy', async (ctx) => {
    requireRole(await authenticate(ctx.req), 'admin')
    return json({ privacy: await getPrivacy() })
  })

  r.put('/admin/privacy', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const cur = await getPrivacy()
    const next: Record<string, boolean> = { ...cur }
    for (const k of Object.keys(PRIVACY_DEFAULTS)) if (ctx.body[k] !== undefined) next[k] = !!ctx.body[k]
    const { settings } = await cols()
    await settings.updateOne({ _id: 'privacy' }, { $set: next }, { upsert: true })
    await audit(ctx, me, 'privacy.updated', 'settings:privacy', Object.entries(next).filter(([, v]) => v).map(([k]) => k).join(', '))
    return json({ privacy: await getPrivacy() })
  })

  /** A blocked capture attempt (screenshot key, print, copy) from the browser. */
  r.post('/privacy/event', async (ctx) => {
    const me = await authenticate(ctx.req)
    const kind = ['screenshot_key', 'print', 'copy', 'devtools'].includes(String(ctx.body.kind)) ? String(ctx.body.kind) : 'other'
    const where = str(ctx.body.where, 80)
    await audit(ctx, me, `privacy.${kind}`, where || null, null)
    const p = await getPrivacy()
    const last = lastAlert.get(me.id) || 0
    if (p.alert_admins && me.role !== 'admin' && kind !== 'copy' && Date.now() - last > 10 * 60 * 1000) {
      lastAlert.set(me.id, Date.now())
      const label = kind === 'screenshot_key' ? 'tried to take a screenshot' : kind === 'print' ? 'tried to print a screen' : 'triggered the privacy shield'
      await notifyAdmins({ type: 'system', title: `Privacy Shield: ${me.name}`, body: `${me.name} ${label}${where ? ' on ' + where : ''}.`, url: '/#/admin/privacy' })
    }
    return json({ ok: true })
  })
}
