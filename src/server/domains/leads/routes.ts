// ===========================================================================
// Leads domain routes: list, create, detail, edit, status, remarks, calls,
// site visits, assignment and the automatic-distribution overview.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import {
  Router, badRequest, conflict, escapeRegex, forbidden, intId, isValidEmail, json, normaliseMobile,
  requireIntId, str,
} from '../../core/http'
import { isIsoDate, istDate, istRangeToUtc, normaliseClientDateTime, nowSql, parseSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import {
  BUDGETS, CALL_OUTCOMES, CLOSED_STATUSES, CONFIGURATIONS, CONNECTED_CALL_STATUSES, LEAD_STATUSES, NOTE_REQUIRED_STATUSES, VISIT_CATEGORIES,
  type CallOutcome, type FollowupDoc, type LeadDoc, type LeadStatus, type UserDoc, type VisitCategory,
} from '../../db/types'
import { loadLookups, userName } from '../catalog/lookups'
import { notifyAdmins, notifyUsers } from '../notifications/service'
import { presentFollowups } from '../followups/routes'
import {
  actionRequired, addActivity, assertCanClose, autoAssignedToday, completeDueFollowups, createLead,
  distributionPool, getAccessibleLead, isClosed, leadScope, pickOption, presentLead, touchLead,
} from './service'
import { registerLeadImport } from './import'

const EMPTY_COUNTS = () => {
  const c: Record<string, number> = { all: 0, visits: 0, untouched: 0 }
  for (const s of LEAD_STATUSES) c[s] = 0
  return c
}

/** Create a pending follow-up (shared by calls, visits and status changes). */
async function scheduleFollowup(lead: LeadDoc, user: UserDoc, dueRaw: unknown, note: string) {
  const dueAt = normaliseClientDateTime(dueRaw)
  if (!dueAt) throw badRequest('Please choose a valid follow-up date and time.')
  if (parseSql(dueAt)!.getTime() < Date.now() - 5 * 60 * 1000) throw badRequest('Follow-up time must be in the future.')
  const c = await cols()
  const doc: FollowupDoc = {
    id: await nextId('followup'),
    lead_id: lead.id,
    assigned_to: lead.presales_owner_id && user.role === 'admin' ? lead.presales_owner_id : user.id,
    due_at: dueAt,
    note: note.slice(0, 1000),
    status: 'pending',
    outcome: null,
    completed_at: null,
    reminded_at: null,
    created_by: user.id,
    created_at: nowSql(),
  }
  await c.followups.insertOne({ ...doc })
  await addActivity(lead.id, user, 'Followup', 'Follow-up scheduled', doc.note || null, { due_at: dueAt })
  return doc
}

/** Change status with every side effect (sale record, follow-up cleanup). */
async function applyStatus(lead: LeadDoc, user: UserDoc, to: LeadStatus, note: string | null, dealValue = 0) {
  const c = await cols()
  const now = nowSql()
  await c.leads.updateOne({ id: lead.id }, { $set: { status: to, updated_at: now, last_action_at: now } })
  await addActivity(lead.id, user, 'General', `Stage changed to ${to}`, note, { from: lead.status, to })
  if (to === 'Win' || to === 'Lost') {
    await c.sales.insertOne({
      id: await nextId('sale'),
      lead_id: lead.id,
      outcome: to === 'Win' ? 'Won' : 'Lost',
      // Deal values are confidential: only administrators record them.
      deal_value: to === 'Win' && user.role === 'admin' ? Math.max(0, Number(dealValue) || 0) : 0,
      notes: note || '',
      sales_owner_id: lead.sales_owner_id || (user.role === 'sales' ? user.id : null),
      recorded_by: user.id,
      recorded_at: now,
    })
  }
  if (CLOSED_STATUSES.includes(to)) {
    // Closed leads should not keep nagging with reminders.
    await c.followups.updateMany({ lead_id: lead.id, status: 'pending' }, { $set: { status: 'cancelled', outcome: `Lead closed as ${to}`, completed_at: now } })
  }
  return now
}

type Match = Record<string, any>

function allOf(parts: Match[]): Match {
  const used = parts.filter((x) => Object.keys(x).length)
  return used.length > 1 ? { $and: used } : used[0] || {}
}

/**
 * The lead list query, in the parts that are counted separately:
 * the filters, the chosen source, and the open tab (a status or "Visit Done").
 */
function leadFilters(user: UserDoc, q: URLSearchParams): { filters: Match[]; source: Match; tab: Match } {
  const statusList = (key: string) => (q.get(key) || '').split(',').map((s) => s.trim()).filter((s) => LEAD_STATUSES.includes(s as LeadStatus))
  const filters: Match[] = [leadScope(user)]

  const search = str(q.get('search'), 100)
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: 'i' }
    // Numbers are saved without +91, so a number copied from a card must lose it too.
    const digits = normaliseMobile(search.replace(/^\s*\+\s*91/, ''))
    const or: Match[] = [{ name: rx }, { lead_code: rx }, { email: rx }]
    if (digits.length >= 3) or.push({ mobile_norm: { $regex: escapeRegex(digits) } })
    filters.push({ $or: or })
  }
  const statusFilter = statusList('status_filter')
  if (statusFilter.length) filters.push({ status: { $in: statusFilter } })
  for (const key of ['presales_owner_id', 'sales_owner_id', 'project_id'] as const) {
    const v = intId(q.get(key))
    if (v) filters.push({ [key]: v })
  }
  const channel = q.get('channel')
  if (channel && ['manual', 'meta', 'website', 'instagram_bio', 'facebook_bio'].includes(channel)) filters.push({ channel })
  if (q.get('lead_code')) filters.push({ lead_code: str(q.get('lead_code'), 20) })
  const df = q.get('date_from')
  const dt = q.get('date_to')
  if (isIsoDate(df) || isIsoDate(dt)) {
    const range = istRangeToUtc(isIsoDate(df) ? df : '2000-01-01', isIsoDate(dt) ? dt : '2999-12-31')
    filters.push({ created_at: { $gte: range.start, $lt: range.end } })
  }

  const sourceId = intId(q.get('source_id'))
  const statuses = statusList('status')
  const tab = allOf([
    statuses.length ? { status: { $in: statuses } } : {},
    q.get('visit') === '1' ? { visit_count: { $gt: 0 } } : {},
    q.get('untouched') === '1' ? { status: 'New', last_action_at: { $in: [null] } } : {},
  ])
  return { filters, source: sourceId ? { source_id: sourceId } : {}, tab }
}

export function registerLeadRoutes(r: Router) {
  // ----- List ----------------------------------------------------------------
  r.get('/leads', async (ctx) => {
    const user = await authenticate(ctx.req)
    const c = await cols()
    const { filters, source, tab } = leadFilters(user, ctx.query)
    const filter = allOf([...filters, source, tab])
    const q = ctx.query

    const page = Math.max(1, Number(q.get('page') || 1) || 1)
    const limit = Math.min(200, Math.max(1, Number(q.get('limit') || 30) || 30))
    const [statusRows, sourceRows, total, docs, lk] = await Promise.all([
      // Each number shows what choosing it would list: a tab is counted under the
      // filters but not the open tab, a source under everything but the chosen source.
      c.leads.aggregate<{ _id: string; n: number; visits: number; untouched: number }>([
        { $match: allOf([...filters, source]) },
        {
          $group: {
            _id: '$status',
            n: { $sum: 1 },
            visits: { $sum: { $cond: [{ $gt: ['$visit_count', 0] }, 1, 0] } },
            untouched: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$last_action_at', null] }, null] }, 1, 0] } },
          },
        },
      ]).toArray(),
      c.leads.aggregate<{ _id: number; n: number }>([
        { $match: allOf([...filters, tab, { source_id: { $ne: null } }]) },
        { $group: { _id: '$source_id', n: { $sum: 1 } } },
      ]).toArray(),
      c.leads.countDocuments(filter),
      c.leads.find(filter, { projection: { _id: 0 } }).sort({ created_at: -1, id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      loadLookups(),
    ])
    const counts = EMPTY_COUNTS()
    for (const row of statusRows) {
      counts[row._id] = row.n
      counts.all += row.n
      counts.visits += row.visits
      if (row._id === 'New') counts.untouched = row.untouched
    }
    const dueIds = new Set(
      await c.followups.distinct('lead_id', { lead_id: { $in: docs.map((d) => d.id) }, status: 'pending', due_at: { $lte: nowSql() } })
    )

    return json({
      leads: docs.map((d) => ({ ...presentLead(d as LeadDoc, lk, { withMobile: true }), followup_due: dueIds.has(d.id) })),
      total,
      page,
      limit,
      has_more: page * limit < total,
      counts,
      sources: sourceRows
        .map((s) => ({ id: s._id, name: lk.sources.get(s._id)?.name || 'Other', icon: lk.sources.get(s._id)?.icon || 'other', count: s.n }))
        .sort((a, b) => b.count - a.count),
    })
  })

  // ----- Duplicate check (used by the lead form while typing) -----------------
  r.get('/leads/check-duplicate', async (ctx) => {
    const user = await authenticate(ctx.req)
    const mobileNorm = normaliseMobile(ctx.query.get('mobile'))
    if (mobileNorm.length < 8) return json({ duplicate: null })
    const { leads } = await cols()
    const dup = await leads.findOne({ mobile_norm: mobileNorm }, { projection: { _id: 0, id: 1, lead_code: 1, name: 1, presales_owner_id: 1 } })
    if (!dup) return json({ duplicate: null })
    const lk = await loadLookups()
    return json({ duplicate: { id: dup.id, lead_code: dup.lead_code, name: dup.name, owner: userName(lk, dup.presales_owner_id) } })
  })

  // ----- Distribution overview (admin) ---------------------------------------
  r.get('/leads/distribution', async (ctx) => {
    const user = await authenticate(ctx.req)
    requireRole(user, 'admin')
    const c = await cols()
    const pool = await distributionPool()
    const counts = await autoAssignedToday(pool.map((u) => u.id))
    const members = pool.map((u) => ({ id: u.id, name: u.name, today: counts.get(u.id) || 0 }))
    const excluded = await c.users.find({ role: 'presales', active: true, receives_leads: false }, { projection: { _id: 0, id: 1, name: 1 } }).toArray()
    return json({ date: istDate(), members, excluded })
  })

  registerLeadImport(r)

  // ----- Create --------------------------------------------------------------
  r.post('/leads', async (ctx) => {
    const user = await authenticate(ctx.req)
    if (user.role === 'sales') throw forbidden('Sales employees cannot create leads.')
    const b = ctx.body
    const input = { ...b }
    if (!intId(input.source_id)) throw badRequest('Please choose where this lead came from.')
    if (user.role === 'presales') {
      // Presales users always own the leads they create.
      input.presales_owner_id = user.id
    }
    if (!(user.role === 'admin' && input.status === 'Win')) input.status = LEAD_STATUSES.includes(input.status) && !CLOSED_STATUSES.includes(input.status) ? input.status : 'New'
    const { lead } = await createLead(input, user, { channel: 'manual', autoAssign: !input.presales_owner_id })
    const lk = await loadLookups()
    return json({ lead: presentLead(lead, lk, { withMobile: true }) }, 201)
  })

  // ----- Detail --------------------------------------------------------------
  r.get('/leads/:id', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const c = await cols()
    const [lk, fus, acts, visits, calls, required] = await Promise.all([
      loadLookups(),
      c.followups.find({ lead_id: lead.id }, { projection: { _id: 0 } }).sort({ due_at: -1 }).toArray(),
      c.activities.find({ lead_id: lead.id }, { projection: { _id: 0 } }).sort({ created_at: -1, id: -1 }).limit(300).toArray(),
      c.visits.find({ lead_id: lead.id }, { projection: { _id: 0 } }).sort({ visited_at: -1 }).toArray(),
      c.calls.find({ lead_id: lead.id }, { projection: { _id: 0 } }).sort({ created_at: -1 }).limit(50).toArray(),
      actionRequired(user, lead),
    ])
    return json({
      lead: presentLead(lead, lk, { withMobile: true }),
      followups: presentFollowups(fus, new Map([[lead.id, lead]]), lk),
      activities: acts,
      visits: visits.map((v) => ({
        ...v,
        projects: v.project_ids.map((pid) => lk.projects.get(pid)?.name || 'Project'),
        created_by_name: userName(lk, v.created_by),
      })),
      calls: calls.map((x) => ({ ...x, user_name: userName(lk, x.user_id) })),
      action_required: required,
      can: {
        edit: user.role === 'admin' || (user.role === 'presales' && lead.presales_owner_id === user.id),
        assign: user.role === 'admin',
        update_status: true,
        reveal_mobile: true,
        record_sale: user.role === 'admin',
        booking: user.role === 'admin',
        close_without_work: user.role === 'admin',
      },
    })
  })

  // ----- Update details ------------------------------------------------------
  r.patch('/leads/:id', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    if (!(user.role === 'admin' || (user.role === 'presales' && lead.presales_owner_id === user.id))) {
      throw forbidden('You cannot edit this lead.')
    }
    const b = ctx.body
    const c = await cols()
    const set: Partial<LeadDoc> = {}
    const changed: string[] = []
    if (b.name !== undefined) {
      const name = str(b.name, 120)
      if (name.length < 2) throw badRequest('Please enter the customer name.')
      if (name !== lead.name) { set.name = name; changed.push('name') }
    }
    if (b.email !== undefined) {
      const email = str(b.email, 160)
      if (email && !isValidEmail(email)) throw badRequest('Please enter a valid email address.')
      if (email !== lead.email) { set.email = email; changed.push('email') }
    }
    if (b.mobile !== undefined) {
      const mobile = str(b.mobile, 30)
      const norm = normaliseMobile(mobile)
      if (norm.length < 8 || norm.length > 15) throw badRequest('Please enter a valid mobile number.')
      if (norm !== lead.mobile_norm) {
        const dup = await c.leads.findOne({ mobile_norm: norm, id: { $ne: lead.id } })
        if (dup) throw conflict(`Another lead already has this mobile number (#${dup.lead_code} · ${dup.name}).`, { duplicate_lead_id: dup.id })
        set.mobile = mobile
        set.mobile_norm = norm
        changed.push('mobile')
      }
    }
    for (const [key, colName] of [['source_id', 'sources'], ['project_id', 'projects']] as const) {
      if (b[key] === undefined) continue
      const v = intId(b[key])
      if (v && !(await (c[colName] as any).findOne({ id: v }))) throw badRequest(`Invalid ${key.replace('_id', '')}`)
      if (key === 'source_id' && !v) throw badRequest('Please choose where this lead came from.')
      if ((v || null) !== lead[key]) { (set as any)[key] = v || null; changed.push(key.replace('_id', '')) }
    }
    for (const [key, max] of [['requirements', 2000], ['property_interest', 500], ['remarks', 2000]] as const) {
      if (b[key] === undefined) continue
      const v = str(b[key], max)
      if (v !== (lead as any)[key]) { (set as any)[key] = v; changed.push(key.replace('_', ' ')) }
    }
    for (const [key, options] of [['budget', BUDGETS], ['configuration', CONFIGURATIONS]] as const) {
      if (b[key] === undefined) continue
      const v = pickOption(b[key], options, key)
      if (v !== (lead[key] || '')) { set[key] = v; changed.push(key) }
    }
    if (!changed.length) {
      const lk = await loadLookups()
      return json({ lead: presentLead(lead, lk, { withMobile: true }) })
    }
    set.updated_at = nowSql()
    await c.leads.updateOne({ id: lead.id }, { $set: set })
    await addActivity(lead.id, user, 'General', 'Lead details updated', `Changed: ${changed.join(', ')}`)
    const lk = await loadLookups()
    return json({ lead: presentLead({ ...lead, ...set } as LeadDoc, lk, { withMobile: true }) })
  })

  // ----- Status --------------------------------------------------------------
  r.post('/leads/:id/status', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const to = String(ctx.body.status || '') as LeadStatus
    if (!LEAD_STATUSES.includes(to)) throw badRequest('Invalid status')
    if (to === lead.status) throw badRequest(`Lead is already marked ${to}.`)
    const note = str(ctx.body.note || ctx.body.notes, 2000) || null
    if (NOTE_REQUIRED_STATUSES.includes(to) && !note) throw badRequest(`Please write the reason for marking this lead ${to}.`)
    if (CLOSED_STATUSES.includes(to)) await assertCanClose(user, lead)
    if (isClosed(lead.status) && user.role !== 'admin') throw forbidden('This lead is closed. Ask an administrator to reopen it.')
    const now = await applyStatus(lead, user, to, note, Number(ctx.body.deal_value) || 0)
    if (ctx.body.next_followup_at && !CLOSED_STATUSES.includes(to)) {
      await scheduleFollowup({ ...lead, status: to }, user, ctx.body.next_followup_at, str(ctx.body.followup_note, 1000) || `Follow up (${to})`)
    }
    const lk = await loadLookups()
    return json({ lead: presentLead({ ...lead, status: to, updated_at: now, last_action_at: now }, lk, { withMobile: true }) })
  })

  // ----- Remarks -------------------------------------------------------------
  r.post('/leads/:id/remarks', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const remark = str(ctx.body.remark, 2000)
    if (!remark) throw badRequest('Remark is required')
    await touchLead(lead.id, { remarks: remark })
    await addActivity(lead.id, user, 'Remark', 'Remark added', remark)
    return json({ ok: true })
  })

  // ----- Call log --------------------------------------------------------------
  r.post('/leads/:id/calls', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const outcome = String(ctx.body.outcome || '') as CallOutcome
    if (!CALL_OUTCOMES.includes(outcome)) throw badRequest('Choose how the call went.')
    const note = str(ctx.body.note, 1000)
    if (isClosed(lead.status) && user.role !== 'admin') throw badRequest(`This lead is closed (${lead.status}).`)

    // A connected call on an open lead needs a status (the current one may be kept).
    // When nobody spoke, only Lost can be chosen; otherwise the status follows the call.
    const connected = outcome === 'Connected'
    let to = String(ctx.body.status || '') as LeadStatus
    if (to && !(connected ? CONNECTED_CALL_STATUSES : ['Lost']).includes(to)) {
      throw badRequest(connected ? 'Choose a valid lead status.' : `After “${outcome}” the lead can only be marked Lost.`)
    }
    if (!to && !isClosed(lead.status)) {
      if (connected) throw badRequest('Update the lead status.')
      if (['Ringing', 'Busy', 'Switched Off'].includes(outcome) && lead.status === 'New') to = 'Ringing'
      if (['Out of Service', 'Wrong Number'].includes(outcome) && ['New', 'Ringing'].includes(lead.status)) to = 'Out of Service'
    }
    if (to === lead.status) to = '' as LeadStatus
    if (to && NOTE_REQUIRED_STATUSES.includes(to) && !note) throw badRequest(`Please write the reason for marking this lead ${to}.`)
    if (!isClosed(lead.status) && !CLOSED_STATUSES.includes(to) && !ctx.body.next_followup_at) {
      throw badRequest('Choose the next follow-up date.')
    }
    if (ctx.body.next_followup_at && !(to && CLOSED_STATUSES.includes(to))) {
      const due = normaliseClientDateTime(ctx.body.next_followup_at)
      if (!due || parseSql(due)!.getTime() < Date.now() - 5 * 60 * 1000) throw badRequest('Follow-up time must be in the future.')
    }

    const c = await cols()
    const now = nowSql()
    await c.calls.insertOne({ id: await nextId('call'), lead_id: lead.id, user_id: user.id, outcome, note, created_at: now })
    await addActivity(lead.id, user, 'Call', `Call · ${outcome}`, note || null, { outcome })
    await completeDueFollowups(lead.id, user, `Call · ${outcome}${note ? ' — ' + note : ''}`)
    await touchLead(lead.id, { last_call_at: now, last_call_outcome: outcome })
    const fresh = { ...lead, last_call_at: now, last_call_outcome: outcome, last_action_at: now }
    if (to) {
      // The call itself counts as work, so closing right after a call is allowed.
      if (CLOSED_STATUSES.includes(to)) await assertCanClose(user, fresh)
      await applyStatus(fresh, user, to, note || null)
      fresh.status = to
    }
    if (ctx.body.next_followup_at && !isClosed(fresh.status)) {
      await scheduleFollowup(fresh, user, ctx.body.next_followup_at, str(ctx.body.followup_note, 1000) || `Call back (${outcome})`)
    }
    const lk = await loadLookups()
    return json({ lead: presentLead(fresh, lk, { withMobile: true }) }, 201)
  })

  // ----- Site visit ("Visit Done") ---------------------------------------------
  r.post('/leads/:id/visits', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    if (isClosed(lead.status)) throw badRequest(`This lead is closed (${lead.status}).`)
    const category = String(ctx.body.category || '') as VisitCategory
    if (!VISIT_CATEGORIES.includes(category)) throw badRequest('Choose the visit category (Hot, Warm, Cold or Follow-up).')
    const c = await cols()
    const rawIds: unknown[] = Array.isArray(ctx.body.project_ids) ? ctx.body.project_ids : []
    const projectIds = Array.from(new Set(rawIds.map((x) => intId(x)).filter((x): x is number => !!x)))
    if (!projectIds.length) throw badRequest('Select at least one project shown to the customer.')
    const found = await c.projects.countDocuments({ id: { $in: projectIds } })
    if (found !== projectIds.length) throw badRequest('One of the selected projects no longer exists.')
    const remark = str(ctx.body.remark, 2000)
    let visitedAt = nowSql()
    if (ctx.body.visited_at) {
      const v = normaliseClientDateTime(ctx.body.visited_at)
      if (!v) throw badRequest('Invalid visit date.')
      if (parseSql(v)!.getTime() > Date.now() + 5 * 60 * 1000) throw badRequest('Visit time cannot be in the future.')
      visitedAt = v
    }
    if (category === 'Follow-up' && !ctx.body.next_followup_at) throw badRequest('Choose the next follow-up date for a Follow-up visit.')

    const now = nowSql()
    const visit = {
      id: await nextId('visit'),
      lead_id: lead.id,
      visited_at: visitedAt,
      project_ids: projectIds,
      category,
      remark,
      next_followup_at: null as string | null,
      created_by: user.id,
      created_at: now,
    }
    const lk = await loadLookups()
    const projectNames = projectIds.map((pid) => lk.projects.get(pid)?.name || 'Project')
    await addActivity(lead.id, user, 'Visit', `Site visit · ${category}`, [`Projects shown: ${projectNames.join(', ')}`, remark].filter(Boolean).join('\n'), { category, project_ids: projectIds })
    await completeDueFollowups(lead.id, user, `Site visit done · ${category}`)

    const mapped: Partial<Record<VisitCategory, LeadStatus>> = { 'Hot Visit': 'Hot', 'Warm Visit': 'Warm', 'Cold Visit': 'Cold' }
    const to = mapped[category]
    const set: Partial<LeadDoc> = { last_visit_at: visitedAt, last_visit_category: category }
    if (!lead.project_id) set.project_id = projectIds[0]
    await touchLead(lead.id, set, { $inc: { visit_count: 1 } })
    const fresh: LeadDoc = { ...lead, ...set, visit_count: (lead.visit_count || 0) + 1, last_action_at: now }
    if (to && to !== lead.status) {
      await applyStatus(fresh, user, to, `After site visit (${category})`)
      fresh.status = to
    }
    if (ctx.body.next_followup_at) {
      const fu = await scheduleFollowup(fresh, user, ctx.body.next_followup_at, str(ctx.body.followup_note, 1000) || `Follow up after site visit (${category})`)
      visit.next_followup_at = fu.due_at
    }
    await c.visits.insertOne({ ...visit })

    const body = `#${lead.lead_code} · ${category} · ${projectNames.join(', ')} · by ${user.name}`
    await notifyAdmins({ type: 'visit', title: `Site visit done: ${lead.name}`, body, lead_id: lead.id }, user.id)
    if (lead.sales_owner_id && lead.sales_owner_id !== user.id) {
      await notifyUsers([lead.sales_owner_id], { type: 'visit', title: `Site visit done: ${lead.name}`, body, lead_id: lead.id })
    }
    return json({ visit: { ...visit, projects: projectNames }, lead: presentLead(fresh, lk, { withMobile: true }) }, 201)
  })

  // ----- Visits list ("Visit Done" section) -------------------------------------
  r.get('/visits', async (ctx) => {
    const user = await authenticate(ctx.req)
    const q = ctx.query
    const c = await cols()
    const scope = leadScope(user)
    const filter: Record<string, any> = {}
    if (Object.keys(scope).length) {
      const ids = await c.leads.find(scope, { projection: { _id: 0, id: 1 } }).map((l) => l.id).toArray()
      filter.lead_id = { $in: ids }
    }
    const cat = q.get('category')
    const pid = intId(q.get('project_id'))
    if (pid) filter.project_ids = pid
    const df = q.get('date_from')
    const dt = q.get('date_to')
    if (isIsoDate(df) || isIsoDate(dt)) {
      const range = istRangeToUtc(isIsoDate(df) ? df : '2000-01-01', isIsoDate(dt) ? dt : '2999-12-31')
      filter.visited_at = { $gte: range.start, $lt: range.end }
    }
    const listFilter = cat && VISIT_CATEGORIES.includes(cat as VisitCategory) ? { ...filter, category: cat } : filter
    const [list, catRows, lk] = await Promise.all([
      c.visits.find(listFilter, { projection: { _id: 0 } }).sort({ visited_at: -1 }).limit(300).toArray(),
      c.visits.aggregate<{ _id: string; n: number }>([{ $match: filter }, { $group: { _id: '$category', n: { $sum: 1 } } }]).toArray(),
      loadLookups(),
    ])
    const leads = await c.leads.find({ id: { $in: list.map((v) => v.lead_id) } }, { projection: { _id: 0 } }).toArray()
    const lm = new Map(leads.map((l) => [l.id, l as LeadDoc]))
    const counts: Record<string, number> = { all: 0 }
    for (const k of VISIT_CATEGORIES) counts[k] = 0
    for (const row of catRows) { counts[row._id] = row.n; counts.all += row.n }
    return json({
      counts,
      visits: list.map((v) => {
        const l = lm.get(v.lead_id)
        return {
          ...v,
          projects: v.project_ids.map((x) => lk.projects.get(x)?.name || 'Project'),
          created_by_name: userName(lk, v.created_by),
          lead: l ? { id: l.id, name: l.name, lead_code: l.lead_code, status: l.status, avatar_color: l.avatar_color, owner: userName(lk, l.presales_owner_id) } : null,
        }
      }),
    })
  })

  // ----- Assignment (admin) --------------------------------------------------
  r.post('/leads/:id/assign', async (ctx) => {
    const user = await authenticate(ctx.req)
    requireRole(user, 'admin')
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const c = await cols()
    const lk = await loadLookups()
    const set: Partial<LeadDoc> = {}
    const notes: string[] = []
    const notify: { uid: number; kind: string }[] = []

    for (const key of ['presales_owner_id', 'sales_owner_id'] as const) {
      if (ctx.body[key] === undefined) continue
      const raw = ctx.body[key]
      const v = raw === null || raw === '' ? null : intId(raw)
      if (raw !== null && raw !== '' && !v) throw badRequest('Invalid employee')
      if (v) {
        const emp = await c.users.findOne({ id: v })
        if (!emp || !emp.active) throw badRequest('Employee not found or inactive')
      }
      if (v !== lead[key]) {
        set[key] = v
        const label = key === 'presales_owner_id' ? 'Presales' : 'Sales'
        notes.push(`${label}: ${userName(lk, lead[key]) || 'Unassigned'} → ${userName(lk, v) || 'Unassigned'}`)
        if (v) notify.push({ uid: v, kind: label })
      }
    }
    if (!notes.length) return json({ lead: presentLead(lead, lk, { withMobile: true }) })
    set.updated_at = nowSql()
    if (set.presales_owner_id !== undefined) {
      set.assigned_via = set.presales_owner_id ? 'manual' : null
      set.assigned_at = set.presales_owner_id ? set.updated_at : null
    }
    await c.leads.updateOne({ id: lead.id }, { $set: set })
    // Move pending follow-ups owned by the previous presales owner.
    if (set.presales_owner_id && lead.presales_owner_id) {
      await c.followups.updateMany(
        { lead_id: lead.id, status: 'pending', assigned_to: lead.presales_owner_id },
        { $set: { assigned_to: set.presales_owner_id } }
      )
    }
    await addActivity(lead.id, user, 'General', 'Lead assignment updated', notes.join(' · '))
    await audit(ctx, user, 'lead.assigned', `lead:${lead.id}`, notes.join(' · '))
    for (const n of notify) {
      if (n.uid === user.id) continue
      await notifyUsers([n.uid], {
        type: 'lead_assigned',
        title: `Lead assigned to you: ${lead.name}`,
        body: `#${lead.lead_code} · ${n.kind} owner · by ${user.name}`,
        lead_id: lead.id,
      })
    }
    return json({ lead: presentLead({ ...lead, ...set } as LeadDoc, lk, { withMobile: true }) })
  })
}
