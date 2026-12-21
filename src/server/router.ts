// ===========================================================================
// API composition root: every domain registers its routes here.
// ===========================================================================
import 'server-only'
import { authenticate, requireRole } from './core/auth'
import { Router, clientIp, errorResponse, json, type RequestCtx } from './core/http'
import { cols, getDb } from './db/mongo'
import { registerAuthRoutes } from './domains/auth/routes'
import { registerCatalogRoutes } from './domains/catalog/routes'
import { registerExportRoutes } from './domains/export/routes'
import { registerFollowupRoutes } from './domains/followups/routes'
import { registerIntegrationRoutes } from './domains/integrations/routes'
import { registerLeadRoutes } from './domains/leads/routes'
import { registerNotificationRoutes } from './domains/notifications/routes'
import { registerReportRoutes } from './domains/reports/routes'
import { registerUserRoutes } from './domains/users/routes'

const router = new Router()

router.get('/health', async () => {
  const db = await getDb()
  await db.command({ ping: 1 })
  return json({ ok: true, db: 'up', time: new Date().toISOString() })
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

router.get('/admin/audit', async (ctx) => {
  const me = await authenticate(ctx.req)
  requireRole(me, 'admin')
  const { audit } = await cols()
  const items = await audit.find({}, { projection: { _id: 0, createdAt: 0 } }).sort({ created_at: -1 }).limit(200).toArray()
  return json({ items })
})

const MAX_BODY = 1024 * 1024

export async function dispatch(req: Request, segments: string[]): Promise<Response> {
  try {
    const method = req.method.toUpperCase()
    const matched = router.match(method, segments)
    if (!matched) return json({ error: 'API route not found' }, 404)

    let body: any = {}
    if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
      const text = await req.text()
      if (text.length > MAX_BODY) return json({ error: 'Request too large' }, 413)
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
    return await matched.handler(ctx)
  } catch (e) {
    return errorResponse(e)
  }
}
