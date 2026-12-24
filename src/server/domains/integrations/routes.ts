// ===========================================================================
// Integrations domain (admin): Meta Lead Ads + website / bio lead forms.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import { env } from '../../config/env'
import { HttpError, Router, badRequest, intId, json, str } from '../../core/http'
import { cols } from '../../db/mongo'
import {
  checkMetaConnection, connectMeta, disconnectMeta, finishOauth, presentMetaSettings, saveAppCredentials, selectOauthPage, setFormProjects,
  startOauth, subscribePage, syncRecentLeads,
} from './meta/service'
import { isFormChannel, presentForms, updateFormChannel } from './forms/service'

const OAUTH_COOKIE = 'mr_meta_oauth'
const OAUTH_PATH = '/api/admin/integrations/meta/oauth'

function oauthCookie(value: string, maxAge: number) {
  const secure = env().appUrl.startsWith('https://') ? '; Secure' : ''
  return `${OAUTH_COOKIE}=${value}; Path=${OAUTH_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`
}

function readAppId(v: unknown): string | null | undefined {
  if (v === undefined) return undefined
  const id = str(v, 40)
  if (id && !/^\d{5,25}$/.test(id)) throw badRequest('App ID must be numeric.')
  return id || null
}

function metaFail(e: any): never {
  throw new HttpError(400, e?.message || 'Meta request failed')
}

export function registerIntegrationRoutes(r: Router) {
  r.get('/admin/integrations', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const [meta, forms] = await Promise.all([presentMetaSettings(), presentForms(ctx.req)])
    return json({
      integrations: [
        {
          key: 'meta',
          name: 'Meta Lead Ads',
          description: 'Facebook & Instagram lead forms → CRM leads, in real time.',
          connected: meta.connected,
          configured: meta.configured,
          page_name: meta.page_name,
          error: meta.status?.ok === false ? meta.status.error : null,
        },
        ...forms.map((f) => ({ key: f.channel, name: f.label, connected: f.enabled, configured: true, leads: f.leads })),
      ],
    })
  })

  r.get('/admin/integrations/forms', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    return json({ forms: await presentForms(ctx.req) })
  })

  r.post('/admin/integrations/forms/:channel', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const ch = ctx.params.channel
    if (!isFormChannel(ch)) throw badRequest('Unknown form')
    const next = await updateFormChannel(ch, ctx.body)
    await audit(ctx, me, 'integration.form_updated', `form:${ch}`, `${next.enabled ? 'enabled' : 'disabled'}${ctx.body.regenerate ? ' · new link' : ''}`)
    const forms = await presentForms(ctx.req)
    return json({ form: forms.find((f) => f.channel === ch) })
  })

  r.get('/admin/integrations/meta', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    return json(await presentMetaSettings())
  })

  r.post('/admin/integrations/meta', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const b = ctx.body
    const token = str(b.access_token, 1000)
    const pageId = b.page_id === undefined ? undefined : str(b.page_id, 40) || null
    if (pageId && !/^\d{5,25}$/.test(pageId)) throw badRequest('Page ID must be numeric.')
    const c = await cols()
    const pipelineId = b.default_pipeline_id === undefined ? undefined : intId(b.default_pipeline_id)
    if (pipelineId && !(await c.pipelines.findOne({ id: pipelineId }))) throw badRequest('Pipeline not found')
    const projectId = b.default_project_id === undefined ? undefined : intId(b.default_project_id)
    if (projectId && !(await c.projects.findOne({ id: projectId }))) throw badRequest('Project not found')
    try {
      await connectMeta({
        access_token: token || undefined,
        page_id: pageId,
        app_id: readAppId(b.app_id),
        app_secret: b.app_secret === undefined ? undefined : str(b.app_secret, 200),
        default_pipeline_id: pipelineId,
        default_project_id: projectId,
        auto_assign: b.auto_assign === undefined ? undefined : !!b.auto_assign,
      })
    } catch (e) {
      metaFail(e)
    }
    await audit(ctx, me, 'integration.meta.saved', 'meta')
    return json(await presentMetaSettings())
  })

  // "Continue with Facebook" — returns the login URL; the browser then navigates there.
  r.post('/admin/integrations/meta/oauth/start', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    await saveAppCredentials(readAppId(ctx.body.app_id), str(ctx.body.app_secret, 200))
    try {
      const { url, state } = await startOauth(me.id)
      return json({ url }, 200, { 'Set-Cookie': oauthCookie(state, 900) })
    } catch (e) {
      metaFail(e)
    }
  })

  // Facebook redirects here. No bearer token on a page navigation: the one-time
  // state (database + HttpOnly cookie) proves an admin started this login.
  r.get('/admin/integrations/meta/oauth/callback', async (ctx) => {
    const cookie = (ctx.req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(`${OAUTH_COOKIE}=`))?.slice(OAUTH_COOKIE.length + 1) || ''
    const userId = await finishOauth({
      state: str(ctx.query.get('state'), 100),
      cookie,
      code: str(ctx.query.get('code'), 2000),
      error: str(ctx.query.get('error_description') || ctx.query.get('error_message') || ctx.query.get('error'), 300),
    })
    if (userId) {
      const user = await (await cols()).users.findOne({ id: userId })
      await audit(ctx, user, 'integration.meta.facebook_login', 'meta')
    }
    return new Response(null, {
      status: 302,
      headers: { Location: `${env().appUrl}/#/admin/integrations`, 'Set-Cookie': oauthCookie('', 0), 'Cache-Control': 'no-store' },
    })
  })

  r.post('/admin/integrations/meta/oauth/select', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    try {
      await selectOauthPage(str(ctx.body.page_id, 40))
    } catch (e) {
      metaFail(e)
    }
    await audit(ctx, me, 'integration.meta.saved', 'meta')
    return json(await presentMetaSettings())
  })

  r.post('/admin/integrations/meta/test', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    await checkMetaConnection()
    return json(await presentMetaSettings())
  })

  r.post('/admin/integrations/meta/subscribe', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    try {
      await subscribePage()
    } catch (e) {
      metaFail(e)
    }
    await checkMetaConnection()
    await audit(ctx, me, 'integration.meta.subscribed', 'meta')
    return json(await presentMetaSettings())
  })

  r.post('/admin/integrations/meta/sync', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const hours = Math.min(24 * 90, Math.max(1, Number(ctx.body.hours) || 48))
    let result
    try {
      result = await syncRecentLeads(hours)
    } catch (e) {
      metaFail(e)
    }
    await audit(ctx, me, 'integration.meta.sync', 'meta', JSON.stringify(result))
    return json({ result, settings: await presentMetaSettings() })
  })

  r.post('/admin/integrations/meta/forms', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const input = ctx.body.form_projects || {}
    const c = await cols()
    const map: Record<string, number | null> = {}
    for (const [formId, proj] of Object.entries(input)) {
      if (!/^\d{3,30}$/.test(formId)) continue
      const pid = intId(proj)
      if (pid && !(await c.projects.findOne({ id: pid }))) throw badRequest('Project not found')
      map[formId] = pid
    }
    await setFormProjects(map)
    await audit(ctx, me, 'integration.meta.forms_mapped', 'meta')
    return json(await presentMetaSettings())
  })

  r.post('/admin/integrations/meta/disconnect', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    await disconnectMeta()
    await audit(ctx, me, 'integration.meta.disconnected', 'meta')
    return json(await presentMetaSettings())
  })
}
