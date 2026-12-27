// ===========================================================================
// API composition root: every domain registers its routes here.
// ===========================================================================
import 'server-only'
import { authenticate, requireRole } from './core/auth'
import { currentBuild } from './core/build'
import { Router, clientIp, errorResponse, json, type RequestCtx } from './core/http'
import { env } from './config/env'
import { bumpRevision, cols, getDb } from './db/mongo'
import { registerAuthRoutes } from './domains/auth/routes'
import { registerBookingRoutes } from './domains/bookings/routes'
import { registerCatalogRoutes } from './domains/catalog/routes'
import { registerExportRoutes } from './domains/export/routes'
import { registerFollowupRoutes } from './domains/followups/routes'
import { registerIntegrationRoutes } from './domains/integrations/routes'
import { registerLeadRoutes } from './domains/leads/routes'
import { registerNotificationRoutes } from './domains/notifications/routes'
import { registerPrivacyRoutes } from './domains/privacy/routes'
import { registerReportRoutes } from './domains/reports/routes'
import { registerUserRoutes } from './domains/users/routes'

const router = new Router()

// Health check with a precise (secret-free) reason when something is wrong,
// so hosting problems can be diagnosed without server logs.
router.get('/health', async () => {
  const required = ['MONGODB_URI', 'JWT_SECRET', 'ENCRYPTION_KEY']
  const missing = required.filter((k) => !process.env[k] || !String(process.env[k]).trim())
  if (missing.length) {
    return json({ ok: false, stage: 'config', error: `Missing environment variables: ${missing.join(', ')}. Add them in your hosting settings and redeploy.` }, 503)
  }
  try {
    env()
  } catch (e) {
    return json({ ok: false, stage: 'config', error: (e as Error).message }, 503)
  }
  try {
    const db = await getDb()
    await db.command({ ping: 1 })
  } catch (e: any) {
    const msg = String(e?.message || e)
    let hint = 'Check MONGODB_URI.'
    if (/Server selection timed out|ETIMEDOUT|ECONNREFUSED|whitelist|SSL alert number 80|tlsv1 alert internal error|IP/i.test(msg)) {
      hint = 'MongoDB Atlas is refusing the connection. In Atlas → Network Access add 0.0.0.0/0 (Allow access from anywhere).'
    } else if (/auth|Authentication failed|bad auth/i.test(msg)) {
      hint = 'MongoDB username or password in MONGODB_URI is wrong.'
    } else if (/querySrv|ENOTFOUND|EAI_AGAIN/i.test(msg)) {
      hint = 'MongoDB host in MONGODB_URI cannot be resolved — check the cluster address.'
    }
    return json({ ok: false, stage: 'database', error: hint, detail: msg.replace(/mongodb(\+srv)?:\/\/[^@\s]+@/gi, 'mongodb$1://***@').slice(0, 300) }, 503)
  }
  return json({ ok: true, db: 'up', app_url: env().appUrl, time: new Date().toISOString() })
})

registerAuthRoutes(router)
registerUserRoutes(router)
registerCatalogRoutes(router)
registerLeadRoutes(router)
registerFollowupRoutes(router)
registerReportRoutes(router)
registerNotificationRoutes(router)
registerIntegrationRoutes(router)
registerExportRoutes(router)
registerBookingRoutes(router)
registerPrivacyRoutes(router)

// Lightweight poll used by every open screen (see startLive in app.js).
router.get('/live', async (ctx) => {
  const me = await authenticate(ctx.req)
  const { counters, notifications } = await cols()
  const [rev, unread] = await Promise.all([
    counters.findOne({ _id: 'revision' }),
    notifications.countDocuments({ user_id: me.id, read_at: null }),
  ])
  return json({ rev: rev?.seq || 0, unread, build: currentBuild() })
})

/** Writes that change nothing other people can see. */
const SILENT_WRITES = new Set(['auth', 'notifications', 'privacy'])

router.get('/admin/audit', async (ctx) => {
  const me = await authenticate(ctx.req)
  requireRole(me, 'admin')
  const { audit } = await cols()
  const items = await audit.find({}, { projection: { _id: 0, createdAt: 0 } }).sort({ created_at: -1 }).limit(200).toArray()
  return json({ items })
})

const MAX_BODY = 1024 * 1024
/** Lead import carries a whole Excel / CSV file (8 MB, base64). */
const MAX_IMPORT_BODY = 12 * 1024 * 1024

export async function dispatch(req: Request, segments: string[]): Promise<Response> {
  try {
    const method = req.method.toUpperCase()
    const matched = router.match(method, segments)
    if (!matched) return json({ error: 'API route not found' }, 404)

    let body: any = {}
    if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
      const isImport = segments.join('/') === 'leads/import'
      // Only signed-in users may send a large body.
      if (isImport) await authenticate(req)
      const text = await req.text()
      if (text.length > (isImport ? MAX_IMPORT_BODY : MAX_BODY)) return json({ error: 'Request too large' }, 413)
      if (text) {
        try {
          body = JSON.parse(text)
        } catch {
          return json({ error: 'Invalid JSON body' }, 400)
        }
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) body = {}
    }
    const url = new URL(req.url)
    const ctx: RequestCtx = { req, method, url, query: url.searchParams, params: matched.params, body, ip: clientIp(req) }
    const res = await matched.handler(ctx)
    // Checking an import file (status 200) saves nothing, so nobody needs a refresh.
    const onlyChecked = segments.join('/') === 'leads/import' && res.status === 200
    if (method !== 'GET' && res.status < 400 && !onlyChecked && !SILENT_WRITES.has(segments[0])) await bumpRevision()
    return res
  } catch (e) {
    return errorResponse(e)
  }
}
