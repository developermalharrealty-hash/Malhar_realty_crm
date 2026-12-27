// ===========================================================================
// Leads domain service — the single place where leads are created, scoped,
// presented, distributed and logged. Used by manual entry, Meta Lead Ads and
// the website / bio forms so every path shares the same validation, duplicate
// protection and fair assignment.
// ===========================================================================
import 'server-only'
import { badRequest, conflict, forbidden, isValidEmail, normaliseMobile, notFound, str } from '../../core/http'
import { istDate, istRangeToUtc, nowSql } from '../../core/time'
import { bumpRevision, cols, nextId, nextIds } from '../../db/mongo'
import {
  BUDGETS, CHANNEL_LABELS, CLOSED_STATUSES, CONFIGURATIONS, LEAD_STATUSES,
  type ActivityDoc, type LeadChannel, type LeadDoc, type LeadMetaInfo, type LeadStatus, type UserDoc,
} from '../../db/types'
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

export const isClosed = (status: LeadStatus) => CLOSED_STATUSES.includes(status)

type Actor = Pick<UserDoc, 'id' | 'name'> | null

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------
export function presentLead(l: LeadDoc, lk: Lookups, opts: { withMobile?: boolean } = {}) {
  const src = l.source_id ? lk.sources.get(l.source_id) : null
  const out: Record<string, any> = {
    id: l.id,
    lead_code: l.lead_code,
    name: l.name,
    email: l.email || null,
    status: l.status,
    avatar_color: l.avatar_color,
    source_id: l.source_id,
    source_name: src?.name || null,
    source_icon: src?.icon || (l.channel !== 'manual' ? l.channel : null),
    project_id: l.project_id,
    project_name: l.project_id ? lk.projects.get(l.project_id)?.name || null : null,
    presales_owner_id: l.presales_owner_id,
    presales_owner_name: userName(lk, l.presales_owner_id),
    sales_owner_id: l.sales_owner_id,
    sales_owner_name: userName(lk, l.sales_owner_id),
    requirements: l.requirements || '',
    budget: l.budget || '',
    configuration: l.configuration || '',
    property_interest: l.property_interest || '',
    remarks: l.remarks || '',
    channel: l.channel,
    channel_label: CHANNEL_LABELS[l.channel] || 'Manual entry',
    visit_count: l.visit_count || 0,
    last_visit_at: l.last_visit_at || null,
    last_visit_category: l.last_visit_category || null,
    last_call_at: l.last_call_at || null,
    last_call_outcome: l.last_call_outcome || null,
    last_action_at: l.last_action_at || null,
    assigned_via: l.assigned_via || null,
    untouched: !isClosed(l.status) && l.status === 'New' && !l.last_action_at,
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
  if (l.form_info) out.form_info = l.form_info
  if (opts.withMobile) out.mobile = l.mobile
  return out
}

// ---------------------------------------------------------------------------
// Access scope
// ---------------------------------------------------------------------------
/** Mongo filter for the leads a user may list. */
export function leadScope(user: UserDoc): Record<string, any> {
  // One shared list: administrators and sales see every lead, presales their own.
  return user.role === 'presales' ? { presales_owner_id: user.id } : {}
}

export function canAccessLead(user: UserDoc, lead: LeadDoc): boolean {
  return user.role !== 'presales' || lead.presales_owner_id === user.id
}

/** The person expected to work the lead right now (not admins browsing). */
export function isWorkingOwner(user: UserDoc, lead: LeadDoc): boolean {
  if (user.role === 'admin') return false
  return lead.presales_owner_id === user.id || lead.sales_owner_id === user.id
}

export async function getAccessibleLead(user: UserDoc, id: number): Promise<LeadDoc> {
  const { leads } = await cols()
  const lead = await leads.findOne({ id }, { projection: { _id: 0 } })
  if (!lead) throw notFound('Lead not found')
  if (!canAccessLead(user, lead)) throw forbidden('This lead is not assigned to you.')
  return lead as LeadDoc
}

// ---------------------------------------------------------------------------
// Activity timeline + "someone worked this lead"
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

/** Record that the lead was actioned (clears "untouched" / action-required). */
export async function touchLead(leadId: number, set: Partial<LeadDoc> = {}, extra: Record<string, any> = {}) {
  const { leads } = await cols()
  const now = nowSql()
  await leads.updateOne({ id: leadId }, { $set: { ...set, last_action_at: now, updated_at: now }, ...extra })
  return now
}

/**
 * Complete every pending follow-up on the lead that is already due — used when
 * a call or site visit is logged, so "call the customer" reminders close
 * themselves with the real outcome.
 */
export async function completeDueFollowups(leadId: number, actor: Actor, outcome: string) {
  const c = await cols()
  const now = nowSql()
  const due = await c.followups.find({ lead_id: leadId, status: 'pending', due_at: { $lte: now } }, { projection: { _id: 0, id: 1 } }).toArray()
  if (!due.length) return 0
  await c.followups.updateMany({ id: { $in: due.map((d) => d.id) }, status: 'pending' }, { $set: { status: 'done', outcome: outcome.slice(0, 1000), completed_at: now } })
  await addActivity(leadId, actor, 'Followup', due.length === 1 ? 'Follow-up completed' : `${due.length} follow-ups completed`, outcome)
  return due.length
}

/** Is the owner required to act before leaving the lead? */
export async function actionRequired(user: UserDoc, lead: LeadDoc) {
  if (!isWorkingOwner(user, lead) || isClosed(lead.status)) return null
  const { followups } = await cols()
  const due = await followups.findOne({ lead_id: lead.id, status: 'pending', due_at: { $lte: nowSql() } }, { sort: { due_at: 1 }, projection: { _id: 0 } })
  if (due) return { reason: 'followup_due' as const, followup_id: due.id, due_at: due.due_at, note: due.note }
  if (lead.status === 'New' && !lead.last_action_at) return { reason: 'new_lead' as const }
  return null
}

/**
 * Closing rules (Win / Lost / Not Searching) for employees:
 *  1. someone must have actually worked the lead (a call, a visit or a completed follow-up);
 *  2. a follow-up that is already due must be updated first.
 * Administrators may override.
 */
export async function assertCanClose(user: UserDoc, lead: LeadDoc) {
  if (user.role === 'admin') return
  const c = await cols()
  const due = await c.followups.countDocuments({ lead_id: lead.id, status: 'pending', due_at: { $lte: nowSql() } })
  if (due) throw badRequest('A follow-up on this lead is due. Update the follow-up (mark it done with the outcome) before closing the lead.')
  if (lead.last_call_at || (lead.visit_count || 0) > 0) return
  const worked = await c.followups.countDocuments({ lead_id: lead.id, status: 'done' })
  if (!worked) throw badRequest('Log at least one call, site visit or completed follow-up before closing this lead.')
}

// ---------------------------------------------------------------------------
// Automatic distribution — every new lead goes to the eligible presales
// employee who has received the FEWEST auto-assigned leads today (IST), no
// matter which platform it came from. On a tie, whoever has waited longest since
// their last auto lead is next, so the split also stays equal across days.
// ---------------------------------------------------------------------------
export async function distributionPool() {
  const c = await cols()
  return c.users
    .find({ role: 'presales', active: true, receives_leads: { $ne: false } }, { projection: { _id: 0, id: 1, name: 1 } })
    .sort({ id: 1 })
    .toArray()
}

export async function autoAssignedToday(userIds: number[]): Promise<Map<number, number>> {
  const c = await cols()
  const t = istDate()
  const { start, end } = istRangeToUtc(t, t)
  const rows = await c.leads
    .aggregate<{ _id: number; n: number }>([
      { $match: { presales_owner_id: { $in: userIds }, assigned_via: 'auto', assigned_at: { $gte: start, $lt: end } } },
      { $group: { _id: '$presales_owner_id', n: { $sum: 1 } } },
    ])
    .toArray()
  return new Map(rows.map((r) => [r._id, r.n]))
}

export async function pickDistributedOwner(): Promise<number | null> {
  const c = await cols()
  const pool = await distributionPool()
  if (!pool.length) return null
  const counts = await autoAssignedToday(pool.map((u) => u.id))
  const min = Math.min(...pool.map((u) => counts.get(u.id) || 0))
  const tied = pool.filter((u) => (counts.get(u.id) || 0) === min)
  const last = await c.leads
    .aggregate<{ _id: number; id: number }>([
      { $match: { presales_owner_id: { $in: tied.map((u) => u.id) }, assigned_via: 'auto' } },
      { $group: { _id: '$presales_owner_id', id: { $max: '$id' } } },
    ])
    .toArray()
  const lastLead = new Map(last.map((r) => [r._id, r.id]))
  return tied.reduce((a, b) => ((lastLead.get(b.id) || 0) < (lastLead.get(a.id) || 0) ? b : a)).id
}

/**
 * Leads are saved one after another: leads arriving in the same second each see
 * the previous one, so nobody gets two in a row and a mobile is never added twice.
 * Kept on globalThis because Next.js loads this module once per route.
 */
const lock = globalThis as unknown as { __malharLeadQueue?: Promise<unknown> }
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = (lock.__malharLeadQueue || Promise.resolve()).then(job)
  lock.__malharLeadQueue = run.catch(() => {})
  return run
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
  project_id?: unknown
  presales_owner_id?: unknown
  sales_owner_id?: unknown
  requirements?: unknown
  budget?: unknown
  configuration?: unknown
  property_interest?: unknown
  remarks?: unknown
}

export interface CreateLeadOptions {
  channel: LeadChannel
  meta?: LeadMetaInfo | null
  form_info?: LeadDoc['form_info']
  /** When true, distribute to a presales owner if none given. */
  autoAssign?: boolean
  /** On a duplicate mobile, return the existing lead instead of throwing. */
  returnExistingOnDuplicate?: boolean
}

export interface CreateLeadResult {
  lead: LeadDoc
  created: boolean
}

/** Empty, or one of the fixed dropdown choices. */
export function pickOption(v: unknown, options: string[], label: string): string {
  const s = str(v, 40)
  if (s && !options.includes(s)) throw badRequest(`Please choose a valid ${label}.`)
  return s
}

async function resolveRef(colName: 'sources' | 'projects', v: unknown): Promise<number | null> {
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

const CHANNEL_NOTIFY: Record<LeadChannel, { type: 'lead_new' | 'meta_lead' | 'form_lead'; label: string }> = {
  manual: { type: 'lead_new', label: 'New lead' },
  meta: { type: 'meta_lead', label: 'Meta lead' },
  website: { type: 'form_lead', label: 'Website lead' },
  instagram_bio: { type: 'form_lead', label: 'Instagram lead' },
  facebook_bio: { type: 'form_lead', label: 'Facebook lead' },
}

export async function createLead(input: CreateLeadInput, actor: Actor, opts: CreateLeadOptions): Promise<CreateLeadResult> {
  const res = await oneAtATime(() => saveLead(input, actor, opts))
  if (res.created) await announceLead(res.lead, actor, opts)
  return res
}

async function saveLead(input: CreateLeadInput, actor: Actor, opts: CreateLeadOptions): Promise<CreateLeadResult> {
  const c = await cols()
  const fallbackName = opts.channel === 'manual' ? '' : `${CHANNEL_LABELS[opts.channel]} lead`
  const name = str(input.name, 120) || fallbackName
  const mobile = str(input.mobile, 30)
  const mobileNorm = normaliseMobile(mobile)
  const email = str(input.email, 160)
  if (name.length < 2) throw badRequest('Please enter the customer name.')
  if (!mobileNorm || mobileNorm.length < 8 || mobileNorm.length > 15) throw badRequest('Please enter a valid mobile number.')
  if (email && !isValidEmail(email)) throw badRequest('Please enter a valid email address.')

  const status = (LEAD_STATUSES.includes(input.status as LeadStatus) ? input.status : 'New') as LeadStatus

  // Duplicate protection: one lead per mobile number.
  const existing = await c.leads.findOne({ mobile_norm: mobileNorm }, { projection: { _id: 0 } })
  if (existing) {
    if (opts.returnExistingOnDuplicate) return { lead: existing as LeadDoc, created: false }
    throw conflict(`A lead with this mobile number already exists (#${existing.lead_code} · ${existing.name}).`, {
      duplicate_lead_id: existing.id,
      duplicate_lead_code: existing.lead_code,
    })
  }

  let presalesOwner = await resolveUser(input.presales_owner_id)
  let assignedVia: LeadDoc['assigned_via'] = presalesOwner ? (actor && presalesOwner === actor.id ? 'self' : 'manual') : null
  if (!presalesOwner && opts.autoAssign) {
    presalesOwner = await pickDistributedOwner()
    if (presalesOwner) assignedVia = 'auto'
  }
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
    sub_source_id: null,
    project_id: await resolveRef('projects', input.project_id),
    presales_owner_id: presalesOwner,
    sales_owner_id: salesOwner,
    requirements: str(input.requirements, 2000),
    budget: pickOption(input.budget, BUDGETS, 'budget'),
    configuration: pickOption(input.configuration, CONFIGURATIONS, 'configuration'),
    property_interest: str(input.property_interest, 500),
    remarks: str(input.remarks, 2000),
    channel: opts.channel,
    meta: opts.meta || null,
    form_info: opts.form_info || null,
    visit_count: 0,
    last_action_at: null,
    assigned_via: assignedVia,
    assigned_at: presalesOwner ? now : null,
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
  return { lead, created: true }
}

export interface ImportedLead {
  /** Row number in the user's file. */
  row: number
  name: string
  mobile: string
  email: string
  status: LeadStatus
  source_id: number | null
  project_id: number | null
  presales_owner_id: number | null
  sales_owner_id: number | null
  budget: string
  configuration: string
  property_interest: string
  requirements: string
  remarks: string
  /** The lead's own date from the file (UTC), if it had one. */
  created_at: string | null
}

/**
 * Save checked leads from a file in one go. Leads without an owner are divided
 * by the same rule as pickDistributedOwner; numbers added meanwhile are skipped.
 */
export async function saveImportedLeads(rows: ImportedLead[], actor: UserDoc, fileName: string) {
  return oneAtATime(async () => {
    const c = await cols()
    const taken = new Set((await c.leads.find({ mobile_norm: { $in: rows.map((r) => r.mobile) } }, { projection: { mobile_norm: 1 } }).toArray()).map((l) => l.mobile_norm))
    const fresh = rows.filter((r) => !taken.has(r.mobile))
    const skipped = rows.filter((r) => taken.has(r.mobile))
    if (!fresh.length) return { created: [] as LeadDoc[], skipped }

    const pool = (await distributionPool()).map((u) => u.id)
    const today = await autoAssignedToday(pool)
    const lastRows = await c.leads
      .aggregate<{ _id: number; id: number }>([
        { $match: { presales_owner_id: { $in: pool }, assigned_via: 'auto' } },
        { $group: { _id: '$presales_owner_id', id: { $max: '$id' } } },
      ])
      .toArray()
    const last = new Map(lastRows.map((r) => [r._id, r.id]))
    const n = (m: Map<number, number>, id: number) => m.get(id) || 0

    const firstId = await nextIds('lead', fresh.length)
    const firstActivity = await nextIds('activity', fresh.length)
    const now = nowSql()
    const created = fresh.map((r, i): LeadDoc => {
      const id = firstId + i
      let owner = r.presales_owner_id
      let via: LeadDoc['assigned_via'] = owner ? (owner === actor.id ? 'self' : 'manual') : null
      if (!owner && pool.length) {
        owner = pool.reduce((a, b) => (n(today, b) - n(today, a) || n(last, b) - n(last, a)) < 0 ? b : a)
        via = 'auto'
        today.set(owner, n(today, owner) + 1)
        last.set(owner, id)
      }
      const { row: _row, ...fields } = r
      return {
        ...fields,
        id,
        lead_code: String(id),
        mobile_norm: r.mobile,
        avatar_color: pickAvatarColor(id),
        sub_source_id: null,
        presales_owner_id: owner,
        channel: 'manual',
        meta: null,
        form_info: null,
        visit_count: 0,
        last_action_at: null,
        assigned_via: via,
        assigned_at: owner ? now : null,
        created_by: actor.id,
        created_at: r.created_at || now,
        updated_at: now,
      }
    })
    await c.leads.insertMany(created.map((l) => ({ ...l })))
    await c.activities.insertMany(created.map((l, i): ActivityDoc => ({
      id: firstActivity + i,
      lead_id: l.id,
      user_id: actor.id,
      user_name: actor.name,
      type: 'General',
      title: 'Lead imported',
      detail: [`File: ${fileName} (row ${fresh[i].row})`, l.remarks].filter(Boolean).join('\n'),
      meta: null,
      created_at: now,
    })))
    return { created, skipped }
  })
}

/** Activity entry + notifications for a lead that was just saved. */
async function announceLead(lead: LeadDoc, actor: Actor, opts: CreateLeadOptions) {
  const { id, assigned_via: assignedVia } = lead
  const lk = await loadLookups()
  const srcName = lead.source_id ? lk.sources.get(lead.source_id)?.name : null
  const ownerName = userName(lk, lead.presales_owner_id)
  await addActivity(
    id,
    actor,
    opts.channel === 'manual' ? 'General' : 'Integration',
    opts.channel === 'manual' ? 'Lead created' : `Lead received from ${CHANNEL_LABELS[opts.channel]}`,
    [
      srcName && `Source: ${srcName}`,
      opts.meta?.form_name && `Form: ${opts.meta.form_name}`,
      opts.form_info?.message && `Message: ${opts.form_info.message}`,
      lead.remarks && opts.channel === 'manual' ? lead.remarks : null,
      assignedVia === 'auto' && ownerName ? `Auto-assigned to ${ownerName} (equal distribution)` : null,
    ].filter(Boolean).join('\n') || null
  )

  // Notifications (never block lead creation)
  const projName = lead.project_id ? lk.projects.get(lead.project_id)?.name : null
  const desc = [srcName, projName].filter(Boolean).join(' · ') || 'New enquiry'
  const actorId = actor ? actor.id : null
  const n = CHANNEL_NOTIFY[opts.channel]
  if (lead.presales_owner_id && lead.presales_owner_id !== actorId) {
    await notifyUsers([lead.presales_owner_id], {
      type: opts.channel === 'manual' ? 'lead_assigned' : n.type,
      title: `New lead assigned: ${lead.name}`,
      body: `#${lead.lead_code} · ${desc} · call now`,
      lead_id: id,
    })
  }
  await notifyAdmins(
    {
      type: n.type,
      title: `${n.label}: ${lead.name}`,
      body: `#${lead.lead_code} · ${desc} · ${ownerName ? (assignedVia === 'auto' ? 'auto → ' : '') + ownerName : 'Unassigned'}`,
      lead_id: id,
    },
    actorId
  )

  await bumpRevision()
}

/** Same person enquired again through a form / ad: log it and alert the owners. */
export async function recordReEnquiry(lead: LeadDoc, channel: LeadChannel, detail: string | null) {
  const c = await cols()
  await addActivity(lead.id, null, 'Integration', `Re-enquiry received from ${CHANNEL_LABELS[channel]}`, detail)
  await c.leads.updateOne({ id: lead.id }, { $set: { updated_at: nowSql() } })
  await notifyUsers([lead.presales_owner_id, lead.sales_owner_id], {
    type: channel === 'meta' ? 'meta_lead' : 'form_lead',
    title: `Re-enquiry: ${lead.name}`,
    body: `#${lead.lead_code} enquired again via ${CHANNEL_LABELS[channel]}`,
    lead_id: lead.id,
  })
  await bumpRevision()
}
