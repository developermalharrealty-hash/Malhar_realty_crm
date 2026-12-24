// ===========================================================================
// Follow-ups domain. "Today / overdue / upcoming" are computed on IST days.
// ===========================================================================
import 'server-only'
import { authenticate } from '../../core/auth'
import { Router, badRequest, forbidden, intId, json, notFound, requireIntId, str } from '../../core/http'
import { istDate, istRangeToUtc, normaliseClientDateTime, nowSql, parseSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import type { FollowupDoc, LeadDoc, UserDoc } from '../../db/types'
import { loadLookups, userName, type Lookups } from '../catalog/lookups'
import { addActivity, canAccessLead, getAccessibleLead, isClosed, leadScope, maskMobile, touchLead } from '../leads/service'
import { notifyUsers } from '../notifications/service'

function todayBounds() {
  const t = istDate()
  return istRangeToUtc(t, t)
}

export function presentFollowups(list: FollowupDoc[], leads: Map<number, Pick<LeadDoc, 'id' | 'name' | 'lead_code' | 'status' | 'avatar_color' | 'presales_owner_id' | 'sales_owner_id' | 'mobile'>>, lk: Lookups) {
  const { start, end } = todayBounds()
  return list.map((f) => {
    const l = leads.get(f.lead_id)
    const pending = f.status === 'pending'
    return {
      id: f.id,
      lead_id: f.lead_id,
      assigned_to: f.assigned_to,
      assigned_to_name: userName(lk, f.assigned_to),
      due_at: f.due_at,
      note: f.note,
      status: f.status,
      outcome: f.outcome,
      completed_at: f.completed_at,
      created_at: f.created_at,
      lead_name: l?.name || 'Lead',
      lead_code: l?.lead_code || String(f.lead_id),
      lead_status: l?.status || null,
      avatar_color: l?.avatar_color || '#157a6b',
      presales_owner_id: l?.presales_owner_id ?? null,
      sales_owner_id: l?.sales_owner_id ?? null,
      mobile_masked: l ? maskMobile(l.mobile) : '—',
      mobile: l ? l.mobile : '',
      is_today: pending && f.due_at >= start && f.due_at < end,
      is_overdue: pending && f.due_at < start,
    }
  })
}

/** Follow-up filter limited to the leads (or assignments) a user can see. */
async function followupScope(user: UserDoc, pipelineParam: string | null): Promise<Record<string, any>> {
  if (user.role === 'admin' && (!pipelineParam || pipelineParam === 'all')) return {}
  const { leads } = await cols()
  const ids = await leads.find(leadScope(user, pipelineParam), { projection: { _id: 0, id: 1 } }).map((l) => l.id).toArray()
  if (user.role === 'admin') return { lead_id: { $in: ids } }
  return { $or: [{ lead_id: { $in: ids } }, { assigned_to: user.id }] }
}

export function registerFollowupRoutes(r: Router) {
  r.get('/followups', async (ctx) => {
    const user = await authenticate(ctx.req)
    const bucket = ctx.query.get('bucket') || 'today'
    const scope = await followupScope(user, ctx.query.get('pipeline_id'))
    const { start, end } = todayBounds()
    const c = await cols()
    const pending: Record<string, any> = { ...scope, status: 'pending' }

    const [today, overdue, upcoming] = await Promise.all([
      c.followups.countDocuments({ ...pending, due_at: { $gte: start, $lt: end } }),
      c.followups.countDocuments({ ...pending, due_at: { $lt: start } }),
      c.followups.countDocuments({ ...pending, due_at: { $gte: end } }),
    ])

    let filter: Record<string, any>
    let sort: Record<string, 1 | -1> = { due_at: 1 }
    if (bucket === 'overdue') filter = { ...pending, due_at: { $lt: start } }
    else if (bucket === 'upcoming') filter = { ...pending, due_at: { $gte: end } }
    else if (bucket === 'done') { filter = { ...scope, status: 'done' }; sort = { completed_at: -1 } }
    else if (bucket === 'all') { filter = { ...pending } }
    else filter = { ...pending, due_at: { $gte: start, $lt: end } }

    const list = await c.followups.find(filter, { projection: { _id: 0 } }).sort(sort).limit(300).toArray()
    const leadIds = Array.from(new Set(list.map((f) => f.lead_id)))
    const [leadDocs, lk] = await Promise.all([
      c.leads.find({ id: { $in: leadIds } }, { projection: { _id: 0, id: 1, name: 1, lead_code: 1, status: 1, avatar_color: 1, presales_owner_id: 1, sales_owner_id: 1, mobile: 1 } }).toArray(),
      loadLookups(),
    ])
    const leadMap = new Map(leadDocs.map((l) => [l.id, l as any]))
    return json({ followups: presentFollowups(list as FollowupDoc[], leadMap, lk), counts: { today, upcoming, overdue }, today: istDate() })
  })

  r.post('/followups', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.body.lead_id, 'lead'))
    const dueAt = normaliseClientDateTime(ctx.body.due_at)
    if (!dueAt) throw badRequest('Please choose a valid date and time.')
    const due = parseSql(dueAt)!
    if (due.getTime() < Date.now() - 5 * 60 * 1000) throw badRequest('Follow-up time must be in the future.')
    if (isClosed(lead.status)) throw badRequest(`This lead is closed (${lead.status}).`)
    const c = await cols()
    let assignee = user.id
    const requested = intId(ctx.body.assigned_to)
    if (requested && requested !== user.id) {
      if (user.role !== 'admin') throw forbidden('Only administrators can assign follow-ups to others.')
      const emp = await c.users.findOne({ id: requested, active: true })
      if (!emp) throw badRequest('Employee not found or inactive')
      assignee = requested
    }
    const doc: FollowupDoc = {
      id: await nextId('followup'),
      lead_id: lead.id,
      assigned_to: assignee,
      due_at: dueAt,
      note: str(ctx.body.note, 1000),
      status: 'pending',
      outcome: null,
      completed_at: null,
      reminded_at: null,
      created_by: user.id,
      created_at: nowSql(),
    }
    await c.followups.insertOne({ ...doc })
    await addActivity(lead.id, user, 'Followup', 'Follow-up scheduled', doc.note || null, { due_at: dueAt })
    await touchLead(lead.id)
    if (assignee !== user.id) {
      await notifyUsers([assignee], { type: 'system', title: `Follow-up assigned: ${lead.name}`, body: `#${lead.lead_code} · by ${user.name}`, lead_id: lead.id })
    }
    const lk = await loadLookups()
    return json({ followup: presentFollowups([doc], new Map([[lead.id, lead]]), lk)[0] }, 201)
  })

  async function loadOwnFollowup(user: UserDoc, id: number) {
    const c = await cols()
    const fu = await c.followups.findOne({ id }, { projection: { _id: 0 } })
    if (!fu) throw notFound('Follow-up not found')
    const lead = await c.leads.findOne({ id: fu.lead_id }, { projection: { _id: 0 } })
    if (!lead) throw notFound('Lead not found')
    if (fu.assigned_to !== user.id && !canAccessLead(user, lead as LeadDoc)) throw forbidden()
    return { fu: fu as FollowupDoc, lead: lead as LeadDoc }
  }

  r.post('/followups/:id/complete', async (ctx) => {
    const user = await authenticate(ctx.req)
    const { fu, lead } = await loadOwnFollowup(user, requireIntId(ctx.params.id))
    if (fu.status !== 'pending') throw badRequest('This follow-up is already closed.')
    const outcome = str(ctx.body.outcome, 1000)
    if (outcome.length < 3) throw badRequest('Write what happened on this follow-up (the outcome) before marking it done.')
    const nextCheck = normaliseClientDateTime(ctx.body.next_due_at)
    if (ctx.body.next_due_at && (!nextCheck || parseSql(nextCheck)!.getTime() < Date.now() - 5 * 60 * 1000)) throw badRequest('Next follow-up time must be in the future.')
    const now = nowSql()
    const c = await cols()
    await c.followups.updateOne({ id: fu.id, status: 'pending' }, { $set: { status: 'done', outcome, completed_at: now } })
    await addActivity(lead.id, user, 'Followup', 'Follow-up completed', outcome)
    await touchLead(lead.id)

    let next = null
    const nextDue = normaliseClientDateTime(ctx.body.next_due_at)
    if (nextDue && !isClosed(lead.status)) {
      const doc: FollowupDoc = {
        id: await nextId('followup'),
        lead_id: lead.id,
        assigned_to: fu.assigned_to,
        due_at: nextDue,
        note: str(ctx.body.next_note, 1000) || `Next follow-up after: ${outcome}`.slice(0, 1000),
        status: 'pending',
        outcome: null,
        completed_at: null,
        reminded_at: null,
        created_by: user.id,
        created_at: now,
      }
      await c.followups.insertOne({ ...doc })
      await addActivity(lead.id, user, 'Followup', 'Follow-up scheduled', doc.note, { due_at: nextDue })
      next = doc
    }
    return json({ followup: { ...fu, status: 'done', outcome, completed_at: now }, next })
  })

  r.post('/followups/:id/cancel', async (ctx) => {
    const user = await authenticate(ctx.req)
    const { fu, lead } = await loadOwnFollowup(user, requireIntId(ctx.params.id))
    if (fu.status !== 'pending') throw badRequest('This follow-up is already closed.')
    const c = await cols()
    const now = nowSql()
    await c.followups.updateOne({ id: fu.id }, { $set: { status: 'cancelled', completed_at: now, outcome: str(ctx.body.reason, 500) || 'Cancelled' } })
    await addActivity(lead.id, user, 'Followup', 'Follow-up cancelled', fu.note || null)
    return json({ followup: { ...fu, status: 'cancelled' } })
  })
}
