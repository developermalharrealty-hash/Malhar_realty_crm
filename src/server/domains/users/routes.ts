// ===========================================================================
// Users domain (admin only): employees, credentials, lead transfer.
// Admins create every login (username + password). No self sign-up.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import {
  Router, badRequest, conflict, intId, isValidEmail, json, notFound, requireIntId, str,
} from '../../core/http'
import { hashPassword, passwordProblem } from '../../core/password'
import { nowSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import { ROLES, type Role, type UserDoc } from '../../db/types'
import { addActivity } from '../leads/service'

const USERNAME_RE = /^[A-Za-z0-9._@-]{3,60}$/

async function presentEmployees(filter: Record<string, unknown> = {}) {
  const c = await cols()
  const [users, pipelines, presalesCounts, salesCounts] = await Promise.all([
    c.users.find(filter, { projection: { _id: 0, password_hash: 0 } }).sort({ active: -1, name: 1 }).toArray(),
    c.pipelines.find({}, { projection: { _id: 0 } }).toArray(),
    c.leads.aggregate<{ _id: number; n: number }>([{ $group: { _id: '$presales_owner_id', n: { $sum: 1 } } }]).toArray(),
    c.leads.aggregate<{ _id: number; n: number }>([{ $group: { _id: '$sales_owner_id', n: { $sum: 1 } } }]).toArray(),
  ])
  const pm = new Map(pipelines.map((p) => [p.id, p]))
  const pc = new Map(presalesCounts.map((x) => [x._id, x.n]))
  const sc = new Map(salesCounts.map((x) => [x._id, x.n]))
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    email: u.email,
    phone: u.phone,
    role: u.role,
    active: u.active ? 1 : 0,
    pipeline_id: u.pipeline_id,
    pipeline_name: pm.get(u.pipeline_id)?.name || '',
    receives_leads: u.role === 'presales' && u.receives_leads !== false ? 1 : 0,
    last_login_at: u.last_login_at,
    created_at: u.created_at,
    presales_leads: pc.get(u.id) || 0,
    sales_leads: sc.get(u.id) || 0,
  }))
}

async function activeAdminCount(excludeId?: number) {
  const { users } = await cols()
  return users.countDocuments({ role: 'admin', active: true, ...(excludeId ? { id: { $ne: excludeId } } : {}) })
}

function parseRole(v: unknown): Role {
  const r = String(v || '') as Role
  if (!ROLES.includes(r)) throw badRequest('Invalid role')
  return r
}

export function registerUserRoutes(r: Router) {
  r.get('/admin/employees', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    return json({ employees: await presentEmployees() })
  })

  r.post('/admin/employees', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const b = ctx.body
    const name = str(b.name, 80)
    const username = str(b.username, 60)
    const password = String(b.password || '')
    const email = str(b.email, 120)
    const phone = str(b.phone, 20)
    if (name.length < 2) throw badRequest('Please enter the employee name.')
    if (!USERNAME_RE.test(username)) {
      throw badRequest('Username must be 3–60 characters: letters, numbers, dot, underscore, hyphen or @.')
    }
    const pwProblem = passwordProblem(password)
    if (pwProblem) throw badRequest(pwProblem)
    if (email && !isValidEmail(email)) throw badRequest('Please enter a valid email address.')
    const role = parseRole(b.role || 'presales')
    const c = await cols()
    const pipelineId = intId(b.pipeline_id) || 1
    if (!(await c.pipelines.findOne({ id: pipelineId }))) throw badRequest('Pipeline not found')
    if (await c.users.findOne({ username_lc: username.toLowerCase() })) throw conflict('This username is already taken.')

    const now = nowSql()
    const doc: UserDoc = {
      id: await nextId('user'),
      name,
      username,
      username_lc: username.toLowerCase(),
      email,
      phone,
      role,
      active: true,
      pipeline_id: pipelineId,
      receives_leads: b.receives_leads === undefined ? true : !!b.receives_leads,
      password_hash: await hashPassword(password),
      token_version: 0,
      last_login_at: null,
      created_at: now,
      updated_at: now,
      created_by: me.id,
    }
    try {
      await c.users.insertOne(doc)
    } catch (e: any) {
      if (e?.code === 11000) throw conflict('This username is already taken.')
      throw e
    }
    await audit(ctx, me, 'employee.created', `user:${doc.id}`, `${username} (${role})`)
    const [employee] = await presentEmployees({ id: doc.id })
    return json({ employee }, 201)
  })

  r.patch('/admin/employees/:id', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const id = requireIntId(ctx.params.id, 'employee id')
    const c = await cols()
    const emp = await c.users.findOne({ id })
    if (!emp) throw notFound('Employee not found')
    const b = ctx.body
    const set: Partial<UserDoc> = { updated_at: nowSql() }
    let revoke = false

    if (b.name !== undefined) {
      const name = str(b.name, 80)
      if (name.length < 2) throw badRequest('Please enter the employee name.')
      set.name = name
    }
    if (b.username !== undefined && str(b.username, 60) !== emp.username) {
      const username = str(b.username, 60)
      if (!USERNAME_RE.test(username)) throw badRequest('Invalid username.')
      const taken = await c.users.findOne({ username_lc: username.toLowerCase(), id: { $ne: id } })
      if (taken) throw conflict('This username is already taken.')
      set.username = username
      set.username_lc = username.toLowerCase()
    }
    if (b.email !== undefined) {
      const email = str(b.email, 120)
      if (email && !isValidEmail(email)) throw badRequest('Please enter a valid email address.')
      set.email = email
    }
    if (b.phone !== undefined) set.phone = str(b.phone, 20)
    if (b.role !== undefined) {
      const role = parseRole(b.role)
      if (emp.role === 'admin' && role !== 'admin') {
        if (id === me.id) throw badRequest('You cannot remove your own administrator role.')
        if ((await activeAdminCount(id)) === 0) throw badRequest('At least one active administrator is required.')
      }
      if (role !== emp.role) revoke = true
      set.role = role
    }
    if (b.active !== undefined) {
      const active = !!b.active
      if (!active && id === me.id) throw badRequest('You cannot deactivate your own account.')
      if (!active && emp.role === 'admin' && (await activeAdminCount(id)) === 0) {
        throw badRequest('At least one active administrator is required.')
      }
      if (!active && emp.active) revoke = true
      set.active = active
    }
    if (b.receives_leads !== undefined) set.receives_leads = !!b.receives_leads
    if (b.pipeline_id !== undefined && b.pipeline_id !== null) {
      const pid = requireIntId(b.pipeline_id, 'pipeline')
      if (!(await c.pipelines.findOne({ id: pid }))) throw badRequest('Pipeline not found')
      set.pipeline_id = pid
    }
    if (b.password) {
      const problem = passwordProblem(String(b.password))
      if (problem) throw badRequest(problem)
      set.password_hash = await hashPassword(String(b.password))
      revoke = true
    }
    const update: any = { $set: set }
    if (revoke) update.$inc = { token_version: 1 }
    await c.users.updateOne({ id }, update)
    await audit(ctx, me, 'employee.updated', `user:${id}`, Object.keys(set).filter((k) => k !== 'password_hash' && k !== 'updated_at').concat(b.password ? ['password'] : []).join(','))
    const [employee] = await presentEmployees({ id })
    return json({ employee })
  })

  /** Move an employee's leads (and their pending follow-ups) to someone else. */
  r.post('/admin/employees/:id/transfer-leads', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const fromId = requireIntId(ctx.params.id, 'employee id')
    const toId = requireIntId(ctx.body.to_user_id, 'target employee')
    if (fromId === toId) throw badRequest('Choose a different employee to transfer to.')
    const onlyOpen = ctx.body.only_open !== false
    const c = await cols()
    const [from, to] = await Promise.all([c.users.findOne({ id: fromId }), c.users.findOne({ id: toId })])
    if (!from || !to) throw notFound('Employee not found')
    if (!to.active) throw badRequest('Target employee is inactive.')

    const statusFilter: Record<string, any> = onlyOpen ? { status: { $nin: ['Win', 'Lost'] } } : {}
    const now = nowSql()
    const presalesLeads = await c.leads.find({ presales_owner_id: fromId, ...statusFilter }, { projection: { id: 1 } }).toArray()
    const salesLeads = await c.leads.find({ sales_owner_id: fromId, ...statusFilter }, { projection: { id: 1 } }).toArray()
    const preIds = presalesLeads.map((l) => l.id)
    const salesIds = salesLeads.map((l) => l.id)
    if (preIds.length) await c.leads.updateMany({ id: { $in: preIds } }, { $set: { presales_owner_id: toId, updated_at: now } })
    if (salesIds.length) await c.leads.updateMany({ id: { $in: salesIds } }, { $set: { sales_owner_id: toId, updated_at: now } })
    const allIds = Array.from(new Set([...preIds, ...salesIds]))
    if (allIds.length) {
      await c.followups.updateMany(
        { lead_id: { $in: allIds }, assigned_to: fromId, status: 'pending' },
        { $set: { assigned_to: toId } }
      )
      for (const leadId of allIds) {
        await addActivity(leadId, me, 'General', `Lead transferred from ${from.name} to ${to.name}`)
      }
    }
    await audit(ctx, me, 'employee.leads_transferred', `user:${fromId}`, `to user:${toId}, ${allIds.length} leads`)
    return json({ ok: true, transferred: allIds.length })
  })

  r.post('/admin/employees/:id/revoke-sessions', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const id = requireIntId(ctx.params.id, 'employee id')
    const { users } = await cols()
    const res = await users.updateOne({ id }, { $inc: { token_version: 1 } })
    if (!res.matchedCount) throw notFound('Employee not found')
    await audit(ctx, me, 'employee.sessions_revoked', `user:${id}`)
    return json({ ok: true })
  })
}
