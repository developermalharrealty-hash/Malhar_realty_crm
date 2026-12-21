// ===========================================================================
// Leads domain service — the single place where leads are created, scoped,
// presented and logged. Used by manual entry AND the Meta integration so both
// paths share the same validation, duplicate protection and assignment.
// ===========================================================================
import 'server-only'
import { badRequest, conflict, forbidden, isValidEmail, normaliseMobile, notFound, str } from '../../core/http'
import { nowSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import { LEAD_STATUSES, type ActivityDoc, type LeadDoc, type LeadMetaInfo, type LeadStatus, type UserDoc } from '../../db/types'
import { loadLookups, userName, type Lookups } from '../catalog/lookups'
import { notifyAdmins, notifyUsers } from '../notifications/service'

const AVATAR_COLORS = ['#157a6b', '#0f9d55', '#f07c1f', '#9333ea', '#0284c7', '#e11d48', '#0d9488', '#7c3aed']

export function pickAvatarColor(seed: string | number): string {
  const n = String(seed).split('').reduce((a, ch) => a + ch.charCodeAt(0), 0)
  return AVATAR_COLORS[n % AVATAR_COLORS.length]
}

export function maskMobile(mobile: string): string {
  const d = String(mobile || '').replace(/\D/g, '')
  if (!d) return '—'
  if (d.length <= 2) return 'XXXXXXXX' + d
  return 'X'.repeat(Math.max(0, d.length - 2)) + d.slice(-2)
}

type Actor = Pick<UserDoc, 'id' | 'name'> | null

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------
export function presentLead(l: LeadDoc, lk: Lookups, opts: { withMobile?: boolean } = {}) {
  const out: Record<string, any> = {
    id: l.id,
    lead_code: l.lead_code,
    name: l.name,
    email: l.email || null,
    status: l.status,
    avatar_color: l.avatar_color,
    source_id: l.source_id,
    source_name: l.source_id ? lk.sources.get(l.source_id)?.name || null : null,
    sub_source_id: l.sub_source_id,
    sub_source_name: l.sub_source_id ? lk.subSources.get(l.sub_source_id)?.name || null : null,
    project_id: l.project_id,
    project_name: l.project_id ? lk.projects.get(l.project_id)?.name || null : null,
    presales_owner_id: l.presales_owner_id,
    presales_owner_name: userName(lk, l.presales_owner_id),
    sales_owner_id: l.sales_owner_id,
    sales_owner_name: userName(lk, l.sales_owner_id),
    requirements: l.requirements || '',
    property_interest: l.property_interest || '',
    remarks: l.remarks || '',
    pipeline_id: l.pipeline_id,
    pipeline_name: lk.pipelines.get(l.pipeline_id)?.name || null,
    channel: l.channel,
    created_at: l.created_at,
    updated_at: l.updated_at,
    mobile_masked: maskMobile(l.mobile),
    mobile_last2: String(l.mobile || '').slice(-2),
  }
  if (l.meta) {
    out.meta = {
      form_name: l.meta.form_name,
      campaign_name: l.meta.campaign_name,
      adset_name: l.meta.adset_name,
      ad_name: l.meta.ad_name,
      platform: l.meta.platform,
      field_data: l.meta.field_data,
    }
  }
  if (opts.withMobile) out.mobile = l.mobile
  return out
}

// ---------------------------------------------------------------------------
// Access scope
// ---------------------------------------------------------------------------
/** Mongo filter for the leads a user may list. */
export function leadScope(user: UserDoc, pipelineParam: string | null): Record<string, any> {
  const f: Record<string, any> = {}
  if (user.role === 'admin') {
    if (pipelineParam && pipelineParam !== 'all') {
      const pid = Number(pipelineParam)
      if (Number.isInteger(pid) && pid > 0) f.pipeline_id = pid
    }
    return f
  }
  if (user.role === 'presales') {
    f.presales_owner_id = user.id
    return f
  }
  // sales: their pipeline, plus anything explicitly assigned to them
  f.$or = [{ pipeline_id: user.pipeline_id }, { sales_owner_id: user.id }]
  return f
}

export function canAccessLead(user: UserDoc, lead: LeadDoc): boolean {
  if (user.role === 'admin') return true
  if (user.role === 'presales') return lead.presales_owner_id === user.id
  return lead.pipeline_id === user.pipeline_id || lead.sales_owner_id === user.id
}

export async function getAccessibleLead(user: UserDoc, id: number): Promise<LeadDoc> {
  const { leads } = await cols()
  const lead = await leads.findOne({ id }, { projection: { _id: 0 } })
  if (!lead) throw notFound('Lead not found')
  if (!canAccessLead(user, lead)) throw forbidden('This lead is not assigned to you.')
  return lead as LeadDoc
}

// ---------------------------------------------------------------------------
// Activity timeline
// ---------------------------------------------------------------------------
export async function addActivity(
  leadId: number,
  actor: Actor,
  type: ActivityDoc['type'],
  title: string,
  detail: string | null = null,
  meta: Record<string, unknown> | null = null
) {
  const { activities } = await cols()
  const doc: ActivityDoc = {
    id: await nextId('activity'),
    lead_id: leadId,
    user_id: actor ? actor.id : null,
    user_name: actor ? actor.name : 'System',
    type,
    title,
    detail,
    meta: meta ? JSON.stringify(meta) : null,
    created_at: nowSql(),
  }
  await activities.insertOne(doc)
  return doc
}

// ---------------------------------------------------------------------------
// Assignment — round-robin across active presales employees of a pipeline.
// ---------------------------------------------------------------------------
export async function pickRoundRobinOwner(pipelineId: number): Promise<number | null> {
  const c = await cols()
  let pool = await c.users.find({ role: 'presales', active: true, pipeline_id: pipelineId }, { projection: { id: 1 } }).sort({ id: 1 }).toArray()
  if (!pool.length) pool = await c.users.find({ role: 'presales', active: true }, { projection: { id: 1 } }).sort({ id: 1 }).toArray()
  if (!pool.length) return null
  const res = await c.counters.findOneAndUpdate({ _id: `rr:${pipelineId}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
  return pool[(res!.seq - 1) % pool.length].id
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------
export interface CreateLeadInput {
  name: unknown
  mobile: unknown
  email?: unknown
  status?: unknown
  source_id?: unknown
  sub_source_id?: unknown
  project_id?: unknown
  presales_owner_id?: unknown
  sales_owner_id?: unknown
  requirements?: unknown
  property_interest?: unknown
  remarks?: unknown
  pipeline_id?: unknown
}

export interface CreateLeadOptions {
  channel: LeadDoc['channel']
  meta?: LeadMetaInfo | null
  /** When true, auto-assign a presales owner if none given (Meta leads). */
  autoAssign?: boolean
  /** On a duplicate mobile, return the existing lead instead of throwing. */
  returnExistingOnDuplicate?: boolean
}

export interface CreateLeadResult {
  lead: LeadDoc
  created: boolean
}

async function resolveRef(colName: 'sources' | 'subSources' | 'projects', v: unknown): Promise<number | null> {
  if (v === null || v === undefined || v === '') return null
  const id = Number(v)
  if (!Number.isInteger(id) || id <= 0) return null
  const c = await cols()
  const doc = await (c[colName] as any).findOne({ id }, { projection: { id: 1 } })
  return doc ? id : null
}

async function resolveUser(v: unknown): Promise<number | null> {
  if (v === null || v === undefined || v === '') return null
  const id = Number(v)
  if (!Number.isInteger(id) || id <= 0) return null
  const { users } = await cols()
  const u = await users.findOne({ id, active: true }, { projection: { id: 1 } })
  return u ? id : null
}

export async function createLead(input: CreateLeadInput, actor: Actor, opts: CreateLeadOptions): Promise<CreateLeadResult> {
  const c = await cols()
  const name = str(input.name, 120) || (opts.channel === 'meta' ? 'Facebook Lead' : '')
  const mobile = str(input.mobile, 30)
  const mobileNorm = normaliseMobile(mobile)
  const email = str(input.email, 160)
  if (name.length < 2) throw badRequest('Please enter the customer name.')
  if (!mobileNorm || mobileNorm.length < 8 || mobileNorm.length > 15) throw badRequest('Please enter a valid mobile number.')
  if (email && !isValidEmail(email)) throw badRequest('Please enter a valid email address.')

  const status = (LEAD_STATUSES.includes(input.status as LeadStatus) ? input.status : 'New') as LeadStatus

  let pipelineId = Number(input.pipeline_id) || 0
  if (!pipelineId || !(await c.pipelines.findOne({ id: pipelineId }))) {
    const first = await c.pipelines.findOne({ active: true }, { sort: { id: 1 } })
    pipelineId = first ? first.id : 1
  }

  // Duplicate protection: one lead per mobile number per pipeline.
  const existing = await c.leads.findOne({ mobile_norm: mobileNorm, pipeline_id: pipelineId }, { projection: { _id: 0 } })
  if (existing) {
    if (opts.returnExistingOnDuplicate) return { lead: existing as LeadDoc, created: false }
    throw conflict(`A lead with this mobile number already exists (#${existing.lead_code} · ${existing.name}).`, {
      duplicate_lead_id: existing.id,
      duplicate_lead_code: existing.lead_code,
    })
  }

  let presalesOwner = await resolveUser(input.presales_owner_id)
  if (!presalesOwner && opts.autoAssign) presalesOwner = await pickRoundRobinOwner(pipelineId)
  const salesOwner = await resolveUser(input.sales_owner_id)

  const id = await nextId('lead')
  const now = nowSql()
  const lead: LeadDoc = {
    id,
    lead_code: String(id),
    name,
    email,
    mobile,
    mobile_norm: mobileNorm,
    status,
    avatar_color: pickAvatarColor(id),
    source_id: await resolveRef('sources', input.source_id),
    sub_source_id: await resolveRef('subSources', input.sub_source_id),
    project_id: await resolveRef('projects', input.project_id),
    presales_owner_id: presalesOwner,
    sales_owner_id: salesOwner,
    requirements: str(input.requirements, 2000),
    property_interest: str(input.property_interest, 500),
    remarks: str(input.remarks, 2000),
    pipeline_id: pipelineId,
    channel: opts.channel,
    meta: opts.meta || null,
    created_by: actor ? actor.id : null,
    created_at: now,
    updated_at: now,
  }

  try {
    await c.leads.insertOne({ ...lead })
  } catch (e: any) {
    if (e?.code === 11000) {
      // Concurrent insert of the same Meta lead id — treat as duplicate.
      if (opts.meta?.leadgen_id) {
        const dup = await c.leads.findOne({ 'meta.leadgen_id': opts.meta.leadgen_id }, { projection: { _id: 0 } })
        if (dup) return { lead: dup as LeadDoc, created: false }
      }
      throw conflict('This lead was just created by someone else. Please refresh.')
    }
    throw e
  }

  await addActivity(
    id,
    actor,
    opts.channel === 'meta' ? 'Integration' : 'General',
    opts.channel === 'meta' ? 'Lead received from Meta Lead Ads' : 'Lead created',
    lead.remarks || (opts.meta?.form_name ? `Form: ${opts.meta.form_name}` : null)
  )

  // Notifications (never block lead creation)
  const lk = await loadLookups()
  const srcName = lead.source_id ? lk.sources.get(lead.source_id)?.name : null
  const projName = lead.project_id ? lk.projects.get(lead.project_id)?.name : null
  const desc = [srcName, projName].filter(Boolean).join(' · ') || 'New enquiry'
  const actorId = actor ? actor.id : null
  if (lead.presales_owner_id && lead.presales_owner_id !== actorId) {
    await notifyUsers([lead.presales_owner_id], {
      type: opts.channel === 'meta' ? 'meta_lead' : 'lead_assigned',
      title: `New lead assigned: ${lead.name}`,
      body: `#${lead.lead_code} · ${desc}`,
      lead_id: id,
    })
  }
  await notifyAdmins(
    {
      type: opts.channel === 'meta' ? 'meta_lead' : 'lead_new',
      title: opts.channel === 'meta' ? `Meta lead: ${lead.name}` : `New lead: ${lead.name}`,
      body: `#${lead.lead_code} · ${desc}${lead.presales_owner_id ? ' · ' + (userName(lk, lead.presales_owner_id) || '') : ' · Unassigned'}`,
      lead_id: id,
    },
    actorId
  )

  return { lead, created: true }
}
