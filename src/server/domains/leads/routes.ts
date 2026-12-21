// ===========================================================================
// Leads domain routes.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import {
  Router, badRequest, conflict, escapeRegex, forbidden, intId, isValidEmail, json, normaliseMobile,
  requireIntId, str,
} from '../../core/http'
import { isIsoDate, istRangeToUtc, nowSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import { LEAD_STATUSES, type LeadDoc, type LeadStatus } from '../../db/types'
import { loadLookups, userName } from '../catalog/lookups'
import { notifyUsers } from '../notifications/service'
import { presentFollowups } from '../followups/routes'
import { addActivity, createLead, getAccessibleLead, leadScope, presentLead } from './service'

export function registerLeadRoutes(r: Router) {
  // ----- List ----------------------------------------------------------------
  r.get('/leads', async (ctx) => {
    const user = await authenticate(ctx.req)
    const q = ctx.query
    const c = await cols()
    const base = leadScope(user, q.get('pipeline_id'))

    const [statusRows, sourceRows] = await Promise.all([
      c.leads.aggregate<{ _id: string; n: number }>([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]).toArray(),
      c.leads.aggregate<{ _id: number; n: number }>([{ $match: { ...base, source_id: { $ne: null } } }, { $group: { _id: '$source_id', n: { $sum: 1 } } }]).toArray(),
    ])
    const counts: Record<string, number> = { all: 0, New: 0, Warm: 0, Cold: 0, Win: 0, Lost: 0 }
    for (const row of statusRows) {
      counts[row._id] = row.n
      counts.all += row.n
    }

    const and: Record<string, any>[] = [base]
    const search = str(q.get('search'), 100)
    if (search) {
      const rx = { $regex: escapeRegex(search), $options: 'i' }
      const digits = search.replace(/\D/g, '')
      const or: Record<string, any>[] = [{ name: rx }, { lead_code: rx }, { email: rx }]
      if (digits.length >= 3) or.push({ mobile_norm: { $regex: escapeRegex(digits) } })
      and.push({ $or: or })
    }
    const statuses = (q.get('status') || '').split(',').map((s) => s.trim()).filter((s) => LEAD_STATUSES.includes(s as LeadStatus))
    if (statuses.length) and.push({ status: { $in: statuses } })
    for (const key of ['source_id', 'sub_source_id', 'presales_owner_id', 'sales_owner_id', 'project_id'] as const) {
      const v = intId(q.get(key))
      if (v) and.push({ [key]: v })
    }
    if (q.get('lead_code')) and.push({ lead_code: str(q.get('lead_code'), 20) })
    const df = q.get('date_from')
    const dt = q.get('date_to')
    if (isIsoDate(df) || isIsoDate(dt)) {
      const range = istRangeToUtc(isIsoDate(df) ? df : '2000-01-01', isIsoDate(dt) ? dt : '2999-12-31')
      and.push({ created_at: { $gte: range.start, $lt: range.end } })
    }
    const filter = and.length === 1 ? base : { $and: and }

    const page = Math.max(1, Number(q.get('page') || 1) || 1)
    const limit = Math.min(200, Math.max(1, Number(q.get('limit') || 30) || 30))
    const [total, docs, lk] = await Promise.all([
      c.leads.countDocuments(filter),
      c.leads.find(filter, { projection: { _id: 0 } }).sort({ created_at: -1, id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      loadLookups(),
    ])

    return json({
      leads: docs.map((d) => presentLead(d as LeadDoc, lk)),
      total,
      page,
      limit,
      has_more: page * limit < total,
      counts,
      sources: sourceRows
        .map((s) => ({ id: s._id, name: lk.sources.get(s._id)?.name || 'Other', count: s.n }))
        .sort((a, b) => b.count - a.count),
      pipeline_id: q.get('pipeline_id') === 'all' ? 'all' : Number(q.get('pipeline_id') || user.pipeline_id || 1),
    })
  })

  // ----- Duplicate check (used by the lead form while typing) -----------------
  r.get('/leads/check-duplicate', async (ctx) => {
    const user = await authenticate(ctx.req)
    const mobileNorm = normaliseMobile(ctx.query.get('mobile'))
    if (mobileNorm.length < 8) return json({ duplicate: null })
    const { leads } = await cols()
    const pid = intId(ctx.query.get('pipeline_id')) || user.pipeline_id
    const dup = await leads.findOne({ mobile_norm: mobileNorm, pipeline_id: pid }, { projection: { _id: 0, id: 1, lead_code: 1, name: 1, presales_owner_id: 1 } })
    if (!dup) return json({ duplicate: null })
    const lk = await loadLookups()
    return json({ duplicate: { id: dup.id, lead_code: dup.lead_code, name: dup.name, owner: userName(lk, dup.presales_owner_id) } })
  })

  // ----- Create --------------------------------------------------------------
  r.post('/leads', async (ctx) => {
    const user = await authenticate(ctx.req)
    if (user.role === 'sales') throw forbidden('Sales employees cannot create leads.')
    const b = ctx.body
    const input = { ...b }
    if (user.role === 'presales') {
      // Presales users always own the leads they create, inside their pipeline.
      input.presales_owner_id = user.id
      input.pipeline_id = user.pipeline_id
    } else if (!input.pipeline_id) {
      input.pipeline_id = user.pipeline_id
    }
    const { lead } = await createLead(input, user, { channel: 'manual', autoAssign: !input.presales_owner_id })
    const lk = await loadLookups()
    return json({ lead: presentLead(lead, lk, { withMobile: true }) }, 201)
  })

  // ----- Detail --------------------------------------------------------------
  r.get('/leads/:id', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const c = await cols()
    const [lk, fus, acts] = await Promise.all([
      loadLookups(),
      c.followups.find({ lead_id: lead.id }, { projection: { _id: 0 } }).sort({ due_at: -1 }).toArray(),
      c.activities.find({ lead_id: lead.id }, { projection: { _id: 0 } }).sort({ created_at: -1, id: -1 }).limit(300).toArray(),
    ])
    return json({
      lead: presentLead(lead, lk, { withMobile: true }),
      followups: presentFollowups(fus, new Map([[lead.id, lead]]), lk),
      activities: acts,
      can: {
        edit: user.role === 'admin' || (user.role === 'presales' && lead.presales_owner_id === user.id),
        assign: user.role === 'admin',
        update_status: true,
        reveal_mobile: true,
        record_sale: user.role === 'admin' || user.role === 'sales',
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
        const dup = await c.leads.findOne({ mobile_norm: norm, pipeline_id: lead.pipeline_id, id: { $ne: lead.id } })
        if (dup) throw conflict(`Another lead already has this mobile number (#${dup.lead_code} · ${dup.name}).`, { duplicate_lead_id: dup.id })
        set.mobile = mobile
        set.mobile_norm = norm
        changed.push('mobile')
      }
    }
    for (const [key, colName] of [['source_id', 'sources'], ['sub_source_id', 'subSources'], ['project_id', 'projects']] as const) {
      if (b[key] === undefined) continue
      const v = intId(b[key])
      if (v && !(await (c[colName] as any).findOne({ id: v }))) throw badRequest(`Invalid ${key.replace('_id', '').replace('_', '-')}`)
      if ((v || null) !== lead[key]) { (set as any)[key] = v || null; changed.push(key.replace('_id', '')) }
    }
    for (const [key, max] of [['requirements', 2000], ['property_interest', 500], ['remarks', 2000]] as const) {
      if (b[key] === undefined) continue
      const v = str(b[key], max)
      if (v !== (lead as any)[key]) { (set as any)[key] = v; changed.push(key.replace('_', ' ')) }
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
    const c = await cols()
    const now = nowSql()
    await c.leads.updateOne({ id: lead.id }, { $set: { status: to, updated_at: now } })
    await addActivity(lead.id, user, 'General', `Stage changed to ${to}`, note, { from: lead.status, to })

    if (to === 'Win' || to === 'Lost') {
      const dealValue = Math.max(0, Number(ctx.body.deal_value) || 0)
      await c.sales.insertOne({
        id: await nextId('sale'),
        lead_id: lead.id,
        outcome: to === 'Win' ? 'Won' : 'Lost',
        deal_value: to === 'Win' ? dealValue : 0,
        notes: note || '',
        sales_owner_id: lead.sales_owner_id || (user.role === 'sales' ? user.id : null),
        recorded_by: user.id,
        recorded_at: now,
      })
      // Closed leads should not keep nagging with reminders.
      await c.followups.updateMany({ lead_id: lead.id, status: 'pending' }, { $set: { status: 'cancelled', outcome: `Lead closed as ${to}`, completed_at: now } })
    }
    const lk = await loadLookups()
    return json({ lead: presentLead({ ...lead, status: to, updated_at: now }, lk, { withMobile: true }) })
  })

  // ----- Remarks -------------------------------------------------------------
  r.post('/leads/:id/remarks', async (ctx) => {
    const user = await authenticate(ctx.req)
    const lead = await getAccessibleLead(user, requireIntId(ctx.params.id, 'lead id'))
    const remark = str(ctx.body.remark, 2000)
    if (!remark) throw badRequest('Remark is required')
    const c = await cols()
    await c.leads.updateOne({ id: lead.id }, { $set: { remarks: remark, updated_at: nowSql() } })
    await addActivity(lead.id, user, 'Remark', 'Remark added', remark)
    return json({ ok: true })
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
