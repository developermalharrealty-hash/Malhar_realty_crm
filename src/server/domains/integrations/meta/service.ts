// ===========================================================================
// Meta (Facebook / Instagram) Lead Ads integration.
//
// Flow:  Meta Lead Form submitted
//          → Meta calls POST /api/webhooks/meta  (leadgen change, signed)
//          → we fetch the full lead from the Graph API with the saved token
//          → createLead() (same validation / duplicate / assignment as manual)
//        A periodic + on-demand "sync" re-reads recent form leads so nothing
//        is lost if a webhook delivery fails. Ingestion is idempotent on the
//        Meta leadgen id (unique index), so re-processing is always safe.
// ===========================================================================
import 'server-only'
import crypto from 'node:crypto'
import { env } from '../../../config/env'
import { decryptSecret, encryptSecret, maskSecret, randomToken, timingSafeEqualStr } from '../../../core/crypto'
import { nowSql, toSql } from '../../../core/time'
import { cols } from '../../../db/mongo'
import type { LeadMetaInfo } from '../../../db/types'
import { addActivity, createLead } from '../../leads/service'
import { notifyAdmins, notifyUsers } from '../../notifications/service'

const SETTINGS_ID = 'meta'

export interface MetaStatus {
  ok: boolean
  checked_at: string
  error: string | null
  page_id: string | null
  page_name: string | null
  token_kind: 'page' | 'user' | 'unknown' | null
  webhook_subscribed: boolean
  forms_count: number | null
}

export interface MetaSettings {
  _id: string
  access_token_enc: string | null
  app_secret_enc: string | null
  page_id: string | null
  page_name: string | null
  verify_token: string
  default_pipeline_id: number | null
  default_project_id: number | null
  auto_assign: boolean
  enabled: boolean
  form_projects: Record<string, number | null>
  forms: { id: string; name: string; status: string }[]
  status: MetaStatus | null
  last_webhook_at: string | null
  last_lead_at: string | null
  last_sync_at: string | null
  updated_at: string
}

export async function getMetaSettings(): Promise<MetaSettings> {
  const { settings } = await cols()
  let doc = (await settings.findOne({ _id: SETTINGS_ID })) as MetaSettings | null
  if (!doc) {
    doc = {
      _id: SETTINGS_ID,
      access_token_enc: null,
      app_secret_enc: null,
      page_id: null,
      page_name: null,
      verify_token: randomToken(16),
      default_pipeline_id: null,
      default_project_id: null,
      auto_assign: true,
      enabled: false,
      form_projects: {},
      forms: [],
      status: null,
      last_webhook_at: null,
      last_lead_at: null,
      last_sync_at: null,
      updated_at: nowSql(),
    }
    await settings.updateOne({ _id: SETTINGS_ID }, { $setOnInsert: doc }, { upsert: true })
    doc = (await settings.findOne({ _id: SETTINGS_ID })) as MetaSettings
  }
  return doc
}

async function saveMetaSettings(set: Partial<MetaSettings>) {
  const { settings } = await cols()
  await settings.updateOne({ _id: SETTINGS_ID }, { $set: { ...set, updated_at: nowSql() } })
}

export function webhookUrl() {
  return `${env().appUrl}/api/webhooks/meta`
}

/** Safe view for the admin UI (secrets masked). */
export async function presentMetaSettings() {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  const secret = decryptSecret(s.app_secret_enc)
  const { metaEvents } = await cols()
  const events = await metaEvents.find({}, { projection: { _id: 0, createdAt: 0 } }).sort({ received_at: -1 }).limit(20).toArray()
  const since = toSql(new Date(Date.now() - 24 * 3600 * 1000))
  const [created24h, errors24h] = await Promise.all([
    metaEvents.countDocuments({ status: 'created', received_at: { $gte: since } }),
    metaEvents.countDocuments({ status: 'error', received_at: { $gte: since } }),
  ])
  return {
    configured: !!token,
    enabled: s.enabled,
    connected: !!(token && s.enabled && s.status?.ok),
    access_token_masked: maskSecret(token),
    app_secret_set: !!secret,
    page_id: s.page_id,
    page_name: s.page_name,
    verify_token: s.verify_token,
    webhook_url: webhookUrl(),
    default_pipeline_id: s.default_pipeline_id,
    default_project_id: s.default_project_id,
    auto_assign: s.auto_assign,
    form_projects: s.form_projects || {},
    forms: s.forms || [],
    status: s.status,
    last_webhook_at: s.last_webhook_at,
    last_lead_at: s.last_lead_at,
    last_sync_at: s.last_sync_at,
    stats_24h: { created: created24h, errors: errors24h },
    events,
  }
}

// ---------------------------------------------------------------------------
// Graph API
// ---------------------------------------------------------------------------
class GraphError extends Error {
  code?: number
  constructor(message: string, code?: number) {
    super(message)
    this.code = code
  }
}

async function graph<T = any>(path: string, token: string, params: Record<string, string> = {}, method: 'GET' | 'POST' | 'DELETE' = 'GET'): Promise<T> {
  const url = new URL(`${env().metaGraphBase}/${env().metaGraphVersion}/${path.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  url.searchParams.set('access_token', token)
  const secret = decryptSecret((await getMetaSettings()).app_secret_enc)
  if (secret) {
    url.searchParams.set('appsecret_proof', crypto.createHmac('sha256', secret).update(token).digest('hex'))
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15000)
  try {
    const res = await fetch(url, { method, signal: ctrl.signal, cache: 'no-store' })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || data.error) {
      const msg = data?.error?.message || `Meta API request failed (${res.status})`
      throw new GraphError(msg, data?.error?.code)
    }
    return data as T
  } catch (e: any) {
    if (e instanceof GraphError) throw e
    if (e?.name === 'AbortError') throw new GraphError('Meta API timed out')
    throw new GraphError(e?.message || 'Unable to reach Meta API')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Validate a token and resolve the Page + Page access token.
 * Accepts either a Page access token or a User token with access to the page.
 */
async function resolvePageToken(token: string, pageIdHint: string | null): Promise<{ pageId: string; pageName: string; pageToken: string; kind: 'page' | 'user' }> {
  const me = await graph<{ id: string; name: string }>('me', token, { fields: 'id,name' })
  // Page tokens return the page itself from /me.
  try {
    const asPage = await graph<{ id: string; name: string }>(me.id, token, { fields: 'id,name,category' })
    if ((asPage as any).category !== undefined) {
      if (pageIdHint && pageIdHint !== me.id) throw new GraphError(`This token belongs to page "${me.name}" (${me.id}), not ${pageIdHint}.`)
      return { pageId: me.id, pageName: me.name, pageToken: token, kind: 'page' }
    }
  } catch (e) {
    if (e instanceof GraphError && /belongs to page/.test(e.message)) throw e
  }
  // User token → list pages and pick the requested one.
  const accounts = await graph<{ data: { id: string; name: string; access_token: string }[] }>('me/accounts', token, { fields: 'id,name,access_token', limit: '100' })
  const pages = accounts.data || []
  if (!pages.length) throw new GraphError('This token has no Facebook Pages. Use a Page access token with leads_retrieval permission.')
  const page = pageIdHint ? pages.find((p) => p.id === pageIdHint) : pages.length === 1 ? pages[0] : null
  if (!page) {
    throw new GraphError(`Enter the Page ID. Pages on this token: ${pages.map((p) => `${p.name} (${p.id})`).join(', ')}`)
  }
  return { pageId: page.id, pageName: page.name, pageToken: page.access_token, kind: 'user' }
}

export async function checkMetaConnection(): Promise<MetaStatus> {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  const status: MetaStatus = {
    ok: false, checked_at: nowSql(), error: null, page_id: s.page_id, page_name: s.page_name,
    token_kind: null, webhook_subscribed: false, forms_count: null,
  }
  if (!token) {
    status.error = 'No access token saved.'
    await saveMetaSettings({ status })
    return status
  }
  try {
    if (!s.page_id) throw new GraphError('Page ID missing. Save the connection again.')
    const page = await graph<{ id: string; name: string }>(s.page_id, token, { fields: 'id,name' })
    status.page_id = page.id
    status.page_name = page.name
    status.token_kind = 'page'
    const subs = await graph<{ data: { subscribed_fields?: string[] }[] }>(`${s.page_id}/subscribed_apps`, token).catch(() => ({ data: [] }))
    status.webhook_subscribed = (subs.data || []).some((a) => (a.subscribed_fields || []).includes('leadgen'))
    const forms = await graph<{ data: { id: string; name: string; status: string }[] }>(`${s.page_id}/leadgen_forms`, token, { fields: 'id,name,status', limit: '100' })
    status.forms_count = (forms.data || []).length
    status.ok = true
    await saveMetaSettings({ status, page_name: page.name, forms: (forms.data || []).map((f) => ({ id: f.id, name: f.name, status: f.status })) })
  } catch (e: any) {
    status.error = e?.message || 'Connection check failed'
    await saveMetaSettings({ status })
  }
  return status
}

export async function connectMeta(input: {
  access_token?: string
  page_id?: string | null
  app_secret?: string | null
  default_pipeline_id?: number | null
  default_project_id?: number | null
  auto_assign?: boolean
}) {
  const current = await getMetaSettings()
  const set: Partial<MetaSettings> = {}
  if (input.app_secret !== undefined && input.app_secret !== null) {
    set.app_secret_enc = input.app_secret ? encryptSecret(input.app_secret) : null
  }
  if (set.app_secret_enc !== undefined) await saveMetaSettings({ app_secret_enc: set.app_secret_enc })

  const rawToken = input.access_token || decryptSecret(current.access_token_enc)
  if (!rawToken) throw new Error('Please paste the Meta access token.')
  if (input.access_token || input.page_id !== undefined) {
    const resolved = await resolvePageToken(rawToken, input.page_id || current.page_id || null)
    set.access_token_enc = encryptSecret(resolved.pageToken)
    set.page_id = resolved.pageId
    set.page_name = resolved.pageName
  }
  if (input.default_pipeline_id !== undefined) set.default_pipeline_id = input.default_pipeline_id
  if (input.default_project_id !== undefined) set.default_project_id = input.default_project_id
  if (input.auto_assign !== undefined) set.auto_assign = input.auto_assign
  set.enabled = true
  await saveMetaSettings(set)

  // Subscribe the page to leadgen webhooks (best effort; status shows result).
  await subscribePage().catch(() => {})
  return checkMetaConnection()
}

export async function subscribePage() {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  if (!token || !s.page_id) throw new Error('Meta is not connected.')
  await graph(`${s.page_id}/subscribed_apps`, token, { subscribed_fields: 'leadgen' }, 'POST')
}

export async function disconnectMeta() {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  if (token && s.page_id) {
    await graph(`${s.page_id}/subscribed_apps`, token, {}, 'DELETE').catch(() => {})
  }
  await saveMetaSettings({
    access_token_enc: null, enabled: false, status: null, forms: [],
  })
}

export async function setFormProjects(map: Record<string, number | null>) {
  await saveMetaSettings({ form_projects: map })
}

// ---------------------------------------------------------------------------
// Webhook signature
// ---------------------------------------------------------------------------
export async function verifyWebhookSignature(rawBody: string, header: string | null): Promise<'ok' | 'missing_secret' | 'invalid'> {
  const secret = decryptSecret((await getMetaSettings()).app_secret_enc)
  if (!secret) return 'missing_secret'
  if (!header || !header.startsWith('sha256=')) return 'invalid'
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  return timingSafeEqualStr(expected, header) ? 'ok' : 'invalid'
}

// ---------------------------------------------------------------------------
// Ingestion
// ---------------------------------------------------------------------------
interface GraphLead {
  id: string
  created_time?: string
  field_data?: { name: string; values: string[] }[]
  ad_id?: string
  ad_name?: string
  adset_name?: string
  campaign_name?: string
  form_id?: string
  platform?: string
  is_organic?: boolean
}

const LEAD_FIELDS = 'id,created_time,field_data,ad_id,ad_name,adset_name,campaign_name,form_id,platform,is_organic'

function fieldValue(fields: { name: string; values: string[] }[], ...keys: string[]): string {
  for (const k of keys) {
    const f = fields.find((x) => x.name.toLowerCase() === k)
    if (f && f.values && f.values[0]) return String(f.values[0]).trim()
  }
  return ''
}

const KNOWN_FIELDS = new Set(['full_name', 'first_name', 'last_name', 'name', 'phone_number', 'phone', 'mobile', 'mobile_number', 'email', 'email_address'])

async function logEvent(e: Omit<import('../../../db/types').MetaEventDoc, 'received_at' | 'createdAt'>) {
  const { metaEvents } = await cols()
  await metaEvents.insertOne({ ...e, received_at: nowSql(), createdAt: new Date() }).catch(() => {})
}

/** Fetch one lead from Meta and store it. Idempotent. */
export async function ingestLeadgen(leadgenId: string, kind: 'webhook' | 'sync', hint: { form_id?: string | null; page_id?: string | null; prefetched?: GraphLead } = {}) {
  const c = await cols()
  const already = await c.leads.findOne({ 'meta.leadgen_id': leadgenId }, { projection: { id: 1 } })
  if (already) {
    if (kind === 'webhook') await logEvent({ kind, leadgen_id: leadgenId, form_id: hint.form_id || null, page_id: hint.page_id || null, status: 'duplicate', lead_id: already.id, error: null })
    return { status: 'duplicate' as const, lead_id: already.id }
  }

  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  if (!token || !s.enabled) {
    await logEvent({ kind, leadgen_id: leadgenId, form_id: hint.form_id || null, page_id: hint.page_id || null, status: 'ignored', lead_id: null, error: 'Meta integration is not connected' })
    return { status: 'ignored' as const, lead_id: null }
  }

  try {
    const gl = hint.prefetched || (await graph<GraphLead>(leadgenId, token, { fields: LEAD_FIELDS }))
    const fields = gl.field_data || []
    const fullName =
      fieldValue(fields, 'full_name', 'name') ||
      [fieldValue(fields, 'first_name'), fieldValue(fields, 'last_name')].filter(Boolean).join(' ')
    const phone = fieldValue(fields, 'phone_number', 'phone', 'mobile', 'mobile_number')
    const email = fieldValue(fields, 'email', 'email_address')
    const extra = fields
      .filter((f) => !KNOWN_FIELDS.has(f.name.toLowerCase()))
      .map((f) => `${f.name.replace(/_/g, ' ')}: ${(f.values || []).join(', ')}`)
      .join('\n')

    const formId = gl.form_id || hint.form_id || null
    const formName = formId ? (s.forms || []).find((f) => f.id === formId)?.name || null : null
    const projectId = (formId && s.form_projects?.[formId]) || s.default_project_id || null

    const metaSource = await c.sources.findOne({ system_key: 'meta' })
    const metaSub = metaSource ? await c.subSources.findOne({ source_id: metaSource.id, system_key: 'meta_lead_form' }) : null

    const meta: LeadMetaInfo = {
      leadgen_id: gl.id || leadgenId,
      page_id: hint.page_id || s.page_id,
      form_id: formId,
      form_name: formName,
      ad_id: gl.ad_id || null,
      ad_name: gl.ad_name || null,
      adset_name: gl.adset_name || null,
      campaign_name: gl.campaign_name || null,
      platform: gl.platform || null,
      meta_created_time: gl.created_time || null,
      field_data: fields,
    }

    if (!phone) {
      throw new Error('Lead has no phone number field — add a phone question to the Meta form.')
    }

    const result = await createLead(
      {
        name: fullName || 'Facebook Lead',
        mobile: phone,
        email,
        status: 'New',
        source_id: metaSource?.id,
        sub_source_id: metaSub?.id,
        project_id: projectId,
        pipeline_id: s.default_pipeline_id,
        requirements: extra,
        remarks: [formName && `Form: ${formName}`, gl.campaign_name && `Campaign: ${gl.campaign_name}`].filter(Boolean).join(' · '),
      },
      null,
      { channel: 'meta', meta, autoAssign: s.auto_assign !== false, returnExistingOnDuplicate: true }
    )

    if (!result.created) {
      // Same person enquired again (same mobile in this pipeline).
      await addActivity(result.lead.id, null, 'Integration', 'Re-enquiry received from Meta Lead Ads', [formName && `Form: ${formName}`, gl.campaign_name && `Campaign: ${gl.campaign_name}`, extra].filter(Boolean).join('\n') || null, { leadgen_id: meta.leadgen_id })
      await c.leads.updateOne({ id: result.lead.id }, { $set: { updated_at: nowSql() } })
      const notifyIds = [result.lead.presales_owner_id, result.lead.sales_owner_id]
      await notifyUsers(notifyIds, { type: 'meta_lead', title: `Re-enquiry: ${result.lead.name}`, body: `#${result.lead.lead_code} submitted a Meta form again`, lead_id: result.lead.id })
      await logEvent({ kind, leadgen_id: leadgenId, form_id: formId, page_id: meta.page_id, status: 'duplicate', lead_id: result.lead.id, error: null })
      return { status: 'duplicate' as const, lead_id: result.lead.id }
    }

    await saveMetaSettings({ last_lead_at: nowSql() })
    await logEvent({ kind, leadgen_id: leadgenId, form_id: formId, page_id: meta.page_id, status: 'created', lead_id: result.lead.id, error: null })
    return { status: 'created' as const, lead_id: result.lead.id }
  } catch (e: any) {
    const msg = e?.message || 'Failed to import lead'
    await logEvent({ kind, leadgen_id: leadgenId, form_id: hint.form_id || null, page_id: hint.page_id || null, status: 'error', lead_id: null, error: msg })
    if (kind === 'webhook') {
      await notifyAdmins({ type: 'system', title: 'Meta lead import failed', body: `${msg} (lead ${leadgenId}). It will be retried by the automatic sync.`, url: '/#/admin/integrations' })
    }
    return { status: 'error' as const, lead_id: null, error: msg }
  }
}

/** Pull recent leads from every form on the page (safety net for webhooks). */
export async function syncRecentLeads(hours = 48) {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  if (!token || !s.page_id || !s.enabled) throw new Error('Meta is not connected.')
  const since = Math.floor((Date.now() - hours * 3600 * 1000) / 1000)
  const forms = await graph<{ data: { id: string; name: string; status: string }[] }>(`${s.page_id}/leadgen_forms`, token, { fields: 'id,name,status', limit: '100' })
  const formList = forms.data || []
  await saveMetaSettings({ forms: formList.map((f) => ({ id: f.id, name: f.name, status: f.status })) })
  const totals = { forms: formList.length, fetched: 0, created: 0, duplicate: 0, errors: 0 }
  for (const form of formList) {
    let after: string | null = null
    for (let page = 0; page < 20; page++) {
      const params: Record<string, string> = {
        fields: LEAD_FIELDS,
        limit: '100',
        filtering: JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: since }]),
      }
      if (after) params.after = after
      let res: { data: GraphLead[]; paging?: { cursors?: { after?: string }; next?: string } }
      try {
        res = await graph(`${form.id}/leads`, token, params)
      } catch (e: any) {
        totals.errors++
        await logEvent({ kind: 'sync', leadgen_id: null, form_id: form.id, page_id: s.page_id, status: 'error', lead_id: null, error: e?.message || 'Form read failed' })
        break
      }
      for (const gl of res.data || []) {
        totals.fetched++
        const r = await ingestLeadgen(gl.id, 'sync', { form_id: form.id, page_id: s.page_id, prefetched: { ...gl, form_id: gl.form_id || form.id } })
        if (r.status === 'created') totals.created++
        else if (r.status === 'duplicate') totals.duplicate++
        else if (r.status === 'error') totals.errors++
      }
      after = res.paging?.next ? res.paging?.cursors?.after || null : null
      if (!after) break
    }
  }
  await saveMetaSettings({ last_sync_at: nowSql() })
  return totals
}

export async function markWebhookReceived() {
  await saveMetaSettings({ last_webhook_at: nowSql() })
}
