// ===========================================================================
// Integrations domain (admin): Meta Lead Ads + website / bio lead forms.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import { HttpError, Router, badRequest, intId, json, str } from '../../core/http'
import { cols } from '../../db/mongo'
import {
  checkMetaConnection, connectMeta, disconnectMeta, presentMetaSettings, setFormProjects, subscribePage, syncRecentLeads,
} from './meta/service'
import { isFormChannel, presentForms, updateFormChannel } from './forms/service'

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
