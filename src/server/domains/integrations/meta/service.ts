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
import { nowSql, parseSql, toSql } from '../../../core/time'
import { bumpRevision, cols } from '../../../db/mongo'
import type { LeadMetaInfo } from '../../../db/types'
import { createLead, recordReEnquiry } from '../../leads/service'
import { notifyAdmins } from '../../notifications/service'

const SETTINGS_ID = 'meta'

export interface MetaStatus {
  ok: boolean
  checked_at: string
  error: string | null
  page_id: string | null
  page_name: string | null
  token_kind: 'page' | 'user' | 'unknown' | null
  webhook_subscribed: boolean
  /** App-level webhook points at this CRM (null = App ID / Secret not known). */
  app_webhook: boolean | null
  warnings: string[]
  forms_count: number | null
}

/** One in-progress "Continue with Facebook" login. */
interface MetaOauth {
  state: string | null
  user_id: number
  expires: number
  /** Long-lived user token, kept only while the admin picks a Page. */
  token_enc: string | null
  pages: { id: string; name: string }[]
  error: string | null
}

export interface MetaSettings {
  _id: string
  access_token_enc: string | null
  app_id?: string | null
  app_secret_enc: string | null
  oauth?: MetaOauth | null
  page_id: string | null
  page_name: string | null
  verify_token: string
  default_project_id: number | null
  auto_assign: boolean
  enabled: boolean
  form_projects: Record<string, number | null>
  forms: { id: string; name: string; status: string }[]
  status: MetaStatus | null
  last_webhook_at: string | null
  last_lead_at: string | null
  last_sync_at: string | null
  /** Leads submitted before this UTC time are never imported (null = no limit). */
  leads_from?: string | null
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

/** App ID + Secret: values saved in the CRM win over the server environment. */
function appCredentials(s: MetaSettings): { id: string | null; secret: string | null } {
  return { id: s.app_id || env().metaAppId || null, secret: decryptSecret(s.app_secret_enc) || env().metaAppSecret || null }
}

export function webhookUrl() {
  return `${env().appUrl}/api/webhooks/meta`
}

/** Safe view for the admin UI (secrets masked). */
export async function presentMetaSettings() {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  const app = appCredentials(s)
  const oauth = s.oauth && s.oauth.expires > Date.now() ? s.oauth : null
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
    app_id: app.id,
    app_secret_set: !!app.secret,
    oauth_ready: !!(app.id && app.secret),
    oauth_redirect_url: oauthRedirectUrl(),
    oauth_pages: oauth?.token_enc ? oauth.pages : [],
    oauth_error: oauth?.error || null,
    page_id: s.page_id,
    page_name: s.page_name,
    verify_token: s.verify_token,
    webhook_url: webhookUrl(),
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
  if (token) url.searchParams.set('access_token', token)
  const { secret } = appCredentials(await getMetaSettings())
  if (secret && token) {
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
    token_kind: null, webhook_subscribed: false, app_webhook: null, warnings: [], forms_count: null,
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
    const app = appCredentials(s)
    const subs = await graph<{ data: { id?: string; subscribed_fields?: string[] }[] }>(`${s.page_id}/subscribed_apps`, token).catch(() => ({ data: [] }))
    status.webhook_subscribed = (subs.data || []).some((a) => (!app.id || !a.id || a.id === app.id) && (a.subscribed_fields || []).includes('leadgen'))
    if (app.id && app.secret) {
      status.app_webhook = await appWebhookActive(app.id, app.secret).catch(() => null)
      const missing = await missingScopes(token, app.id, app.secret).catch(() => [])
      if (missing.length) status.warnings.push(`Permission missing on the token: ${missing.join(', ')}. Connect with Facebook again and allow every permission.`)
    }
    if (status.app_webhook === false) status.warnings.push('Meta is not sending leads to this CRM yet. Press “Subscribe webhook”.')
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
  app_id?: string | null
  app_secret?: string | null
  default_project_id?: number | null
  auto_assign?: boolean
}) {
  const current = await getMetaSettings()
  const set: Partial<MetaSettings> = {}
  if (input.app_secret !== undefined && input.app_secret !== null) {
    set.app_secret_enc = input.app_secret ? encryptSecret(input.app_secret) : null
  }
  if (input.app_id !== undefined) set.app_id = input.app_id || null
  // Saved first: every Graph call below is signed with the App Secret.
  if (set.app_secret_enc !== undefined || set.app_id !== undefined) await saveMetaSettings({ ...set })

  const rawToken = input.access_token || decryptSecret(current.access_token_enc)
  if (!rawToken) throw new Error('Please paste the Meta access token.')
  if (input.access_token || input.page_id !== undefined) {
    const resolved = await resolvePageToken(rawToken, input.page_id || current.page_id || null)
    set.access_token_enc = encryptSecret(resolved.pageToken)
    set.page_id = resolved.pageId
    set.page_name = resolved.pageName
  }
  if (input.default_project_id !== undefined) set.default_project_id = input.default_project_id
  if (input.auto_assign !== undefined) set.auto_assign = input.auto_assign
  set.enabled = true
  await saveMetaSettings(set)

  // Subscribe the page to leadgen webhooks (best effort; status shows result).
  await subscribePage().catch(() => {})
  const status = await checkMetaConnection()
  // Just connected: fetch recent leads now instead of waiting for the next sync.
  if (input.access_token && status.ok) void catchUpSync().catch((e) => console.warn('[meta] first sync failed:', e?.message))
  return status
}

/** Save App ID / Secret without connecting a Page yet. */
export async function saveAppCredentials(appId: string | null | undefined, appSecret: string | null | undefined) {
  const set: Partial<MetaSettings> = {}
  if (appId !== undefined) set.app_id = appId || null
  if (appSecret) set.app_secret_enc = encryptSecret(appSecret)
  if (Object.keys(set).length) await saveMetaSettings(set)
}

const appToken = (id: string, secret: string) => `${id}|${secret}`

async function appWebhookActive(id: string, secret: string): Promise<boolean> {
  const res = await graph<{ data: { object: string; callback_url?: string; active?: boolean; fields?: { name: string }[] }[] }>(`${id}/subscriptions`, appToken(id, secret))
  return (res.data || []).some((x) => x.object === 'page' && x.active !== false && x.callback_url === webhookUrl() && (x.fields || []).some((f) => f.name === 'leadgen'))
}

/** Point the Meta app's Page webhook at this CRM. Meta calls our GET endpoint back before accepting. */
async function subscribeApp(s: MetaSettings) {
  const { id, secret } = appCredentials(s)
  if (!id || !secret) return
  if (!webhookUrl().startsWith('https://')) throw new Error('APP_URL must be an https:// address before Meta can send leads.')
  if (await appWebhookActive(id, secret).catch(() => false)) return
  await graph(`${id}/subscriptions`, appToken(id, secret), {
    object: 'page', callback_url: webhookUrl(), verify_token: s.verify_token, fields: 'leadgen', include_values: 'true',
  }, 'POST')
}

async function missingScopes(token: string, id: string, secret: string): Promise<string[]> {
  const res = await graph<{ data: { scopes?: string[] } }>('debug_token', appToken(id, secret), { input_token: token })
  const have = res.data?.scopes
  return have ? OAUTH_SCOPES.filter((x) => !have.includes(x)) : []
}

export async function subscribePage() {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  if (!token || !s.page_id) throw new Error('Meta is not connected.')
  await subscribeApp(s)
  await graph(`${s.page_id}/subscribed_apps`, token, { subscribed_fields: 'leadgen' }, 'POST')
}

// ---------------------------------------------------------------------------
// "Continue with Facebook": login → long-lived user token → Page token.
// Page tokens issued from a long-lived user token have no expiry date.
// ---------------------------------------------------------------------------
const OAUTH_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_metadata', 'pages_manage_ads', 'leads_retrieval']
const OAUTH_TTL_MS = 15 * 60 * 1000

export function oauthRedirectUrl() {
  return `${env().appUrl}/api/admin/integrations/meta/oauth/callback`
}

export async function startOauth(userId: number): Promise<{ url: string; state: string }> {
  const { id, secret } = appCredentials(await getMetaSettings())
  if (!id || !secret) throw new Error('Save the Meta App ID and App Secret first.')
  const state = randomToken(24)
  await saveMetaSettings({ oauth: { state, user_id: userId, expires: Date.now() + OAUTH_TTL_MS, token_enc: null, pages: [], error: null } })
  const url = new URL(`${env().metaDialogBase}/${env().metaGraphVersion}/dialog/oauth`)
  url.search = new URLSearchParams({
    client_id: id, redirect_uri: oauthRedirectUrl(), state, response_type: 'code', scope: OAUTH_SCOPES.join(','), auth_type: 'rerequest',
  }).toString()
  return { url: url.toString(), state }
}

/**
 * Handle Facebook's redirect. The state must match both the stored login and the
 * browser cookie, and works once. Returns the admin's user id, or null if rejected.
 */
export async function finishOauth(q: { state: string; cookie: string; code: string; error: string }): Promise<number | null> {
  const { settings } = await cols()
  if (!q.state || !timingSafeEqualStr(q.state, q.cookie)) return null
  const claimed = (await settings.findOneAndUpdate(
    { _id: SETTINGS_ID, 'oauth.state': q.state, 'oauth.expires': { $gt: Date.now() } } as any,
    { $set: { 'oauth.state': null } } as any,
    { returnDocument: 'after' }
  )) as unknown as MetaSettings | null
  if (!claimed?.oauth) return null
  const oauth = claimed.oauth
  try {
    if (q.error || !q.code) throw new Error(q.error || 'Facebook login was cancelled.')
    const { id, secret } = appCredentials(claimed)
    if (!id || !secret) throw new Error('Save the Meta App ID and App Secret first.')
    const short = await graph<{ access_token: string }>('oauth/access_token', '', { client_id: id, client_secret: secret, redirect_uri: oauthRedirectUrl(), code: q.code })
    const long = await graph<{ access_token: string }>('oauth/access_token', '', { grant_type: 'fb_exchange_token', client_id: id, client_secret: secret, fb_exchange_token: short.access_token })
    const accounts = await graph<{ data: { id: string; name: string }[] }>('me/accounts', long.access_token, { fields: 'id,name', limit: '100' })
    const pages = (accounts.data || []).map((p) => ({ id: p.id, name: p.name }))
    if (!pages.length) throw new Error('No Facebook Page was shared. Connect again and select your Page in the Facebook window.')
    await saveMetaSettings({ oauth: { ...oauth, state: null, token_enc: encryptSecret(long.access_token), pages } })
    if (pages.length === 1) await selectOauthPage(pages[0].id)
  } catch (e: any) {
    await saveMetaSettings({ oauth: { ...oauth, state: null, token_enc: null, pages: [], error: e?.message || 'Facebook login failed' } })
  }
  return oauth.user_id
}

export async function selectOauthPage(pageId: string) {
  const { oauth } = await getMetaSettings()
  const token = oauth && oauth.expires > Date.now() ? decryptSecret(oauth.token_enc) : null
  if (!token) throw new Error('The Facebook login expired. Connect with Facebook again.')
  if (!oauth!.pages.some((p) => p.id === pageId)) throw new Error('That Page was not shared with the CRM.')
  await connectMeta({ access_token: token, page_id: pageId })
  await saveMetaSettings({ oauth: null })
}

export async function disconnectMeta() {
  const s = await getMetaSettings()
  const token = decryptSecret(s.access_token_enc)
  if (token && s.page_id) {
    await graph(`${s.page_id}/subscribed_apps`, token, {}, 'DELETE').catch(() => {})
  }
  await saveMetaSettings({
    access_token_enc: null, enabled: false, status: null, forms: [], oauth: null,
  })
}

export async function setFormProjects(map: Record<string, number | null>) {
  await saveMetaSettings({ form_projects: map })
}

// ---------------------------------------------------------------------------
// Webhook signature
// ---------------------------------------------------------------------------
export async function verifyWebhookSignature(rawBody: string, header: string | null): Promise<'ok' | 'missing_secret' | 'invalid'> {
  const { secret } = appCredentials(await getMetaSettings())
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
  await bumpRevision()
}

/** Fetch one lead from Meta and store it. Idempotent. */
export async function ingestLeadgen(leadgenId: string, kind: 'webhook' | 'sync', hint: { form_id?: string | null; page_id?: string | null; prefetched?: GraphLead } = {}) {
  const c = await cols()
  const already = await c.leads.findOne({ $or: [{ 'meta.leadgen_id': leadgenId }, { meta_repeat_ids: leadgenId }] }, { projection: { id: 1 } })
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

    // Meta's Lead Ads Testing Tool fills every field with "<test lead: dummy data for …>".
    // Report it as a successful test instead of adding a fake customer.
    if (/^<test lead:/i.test(phone) || (!phone && /^<test lead:/i.test(fullName))) {
      if (!(await c.metaEvents.findOne({ leadgen_id: leadgenId, status: 'test' }))) {
        await logEvent({ kind, leadgen_id: leadgenId, form_id: gl.form_id || hint.form_id || null, page_id: hint.page_id || s.page_id, status: 'test', lead_id: null, error: null })
      }
      return { status: 'test' as const, lead_id: null }
    }

    const extra = fields
      .filter((f) => !KNOWN_FIELDS.has(f.name.toLowerCase()))
      .map((f) => `${f.name.replace(/_/g, ' ')}: ${(f.values || []).join(', ')}`)
      .join('\n')

    const formId = gl.form_id || hint.form_id || null
    const formName = formId ? (s.forms || []).find((f) => f.id === formId)?.name || null : null
    const projectId = (formId && s.form_projects?.[formId]) || s.default_project_id || null

    const metaSource = await c.sources.findOne({ system_key: 'meta' })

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
        project_id: projectId,
        requirements: extra,
        remarks: [formName && `Form: ${formName}`, gl.campaign_name && `Campaign: ${gl.campaign_name}`].filter(Boolean).join(' · '),
      },
      null,
      { channel: 'meta', meta, autoAssign: s.auto_assign !== false, returnExistingOnDuplicate: true }
    )

    if (!result.created) {
      // Same person enquired again (same mobile). Claiming the Meta id
      // first means webhook retries and later syncs never repeat the alert.
      const claim = result.lead.meta?.leadgen_id === leadgenId
        ? null
        : await c.leads.updateOne({ id: result.lead.id, meta_repeat_ids: { $ne: leadgenId } }, { $addToSet: { meta_repeat_ids: leadgenId } })
      if (!claim?.modifiedCount) return { status: 'duplicate' as const, lead_id: result.lead.id }
      await recordReEnquiry(result.lead, 'meta', [formName && `Form: ${formName}`, gl.campaign_name && `Campaign: ${gl.campaign_name}`, extra].filter(Boolean).join('\n') || null)
      await logEvent({ kind, leadgen_id: leadgenId, form_id: formId, page_id: meta.page_id, status: 'duplicate', lead_id: result.lead.id, error: null })
      return { status: 'duplicate' as const, lead_id: result.lead.id }
    }

    await saveMetaSettings({ last_lead_at: nowSql() })
    await logEvent({ kind, leadgen_id: leadgenId, form_id: formId, page_id: meta.page_id, status: 'created', lead_id: result.lead.id, error: null })
    return { status: 'created' as const, lead_id: result.lead.id }
  } catch (e: any) {
    const msg = e?.message || 'Failed to import lead'
    // The sync retries a failing lead every minute: log the same problem only once.
    const known = kind === 'sync' && (await c.metaEvents.findOne({ leadgen_id: leadgenId, status: 'error', error: msg }))
    if (!known) await logEvent({ kind, leadgen_id: leadgenId, form_id: hint.form_id || null, page_id: hint.page_id || null, status: 'error', lead_id: null, error: msg })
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
  const since = Math.floor(Math.max(Date.now() - hours * 3600 * 1000, parseSql(s.leads_from)?.getTime() || 0) / 1000)
  const filtering = JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: since }])
  type LeadPage = { data: GraphLead[]; paging?: { cursors?: { after?: string }; next?: string } }
  type Form = { id: string; name: string; status: string; leads?: LeadPage }
  // One request returns every form with its new leads, so this can run every minute
  // without reaching Meta's limits. If Meta refuses it, each form is read on its own.
  let nested = true
  const forms = await graph<{ data: Form[] }>(`${s.page_id}/leadgen_forms`, token, {
    fields: `id,name,status,leads.limit(100).filtering(${filtering}){${LEAD_FIELDS}}`, limit: '100',
  }).catch(() => {
    nested = false
    return graph<{ data: Form[] }>(`${s.page_id}/leadgen_forms`, token, { fields: 'id,name,status', limit: '100' })
  })
  const formList = forms.data || []
  await saveMetaSettings({ forms: formList.map((f) => ({ id: f.id, name: f.name, status: f.status })) })
  const totals = { forms: formList.length, fetched: 0, created: 0, duplicate: 0, test: 0, errors: 0 }
  for (const form of formList) {
    let after: string | null = null
    for (let page = 0; page < 20; page++) {
      const params: Record<string, string> = {
        fields: LEAD_FIELDS,
        limit: '100',
        filtering,
      }
      if (after) params.after = after
      let res: LeadPage
      try {
        res = nested && page === 0 ? form.leads || { data: [] } : await graph<LeadPage>(`${form.id}/leads`, token, params)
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
        else if (r.status === 'test') totals.test++
        else if (r.status === 'error') totals.errors++
      }
      after = res.paging?.next ? res.paging?.cursors?.after || null : null
      if (!after) break
    }
  }
  await saveMetaSettings({ last_sync_at: nowSql() })
  return totals
}

/** Sync everything since the last sync (at least 6 hours, 48 the first time), so downtime never loses a lead. */
export async function catchUpSync() {
  const { last_sync_at } = await getMetaSettings()
  const gap = last_sync_at ? (Date.now() - Date.parse(last_sync_at.replace(' ', 'T') + 'Z')) / 3600_000 + 1 : 48
  return syncRecentLeads(Math.min(24 * 90, Math.max(6, Math.ceil(gap))))
}

export async function markWebhookReceived() {
  await saveMetaSettings({ last_webhook_at: nowSql() })
}
