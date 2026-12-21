// ===========================================================================
// Catalog domain: pipelines, sources (with logos), projects (+ the /admin/meta
// bundle every signed-in user loads for dropdowns).
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import { Router, badRequest, conflict, escapeRegex, json, notFound, requireIntId, str } from '../../core/http'
import { nowSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import { ROLE_LABELS, SOURCE_ICONS } from '../../db/types'
import { leadScope } from '../leads/service'

const HEX_RE = /^#[0-9a-fA-F]{6}$/
const iconOf = (v: unknown, fallback = 'other') => ((SOURCE_ICONS as readonly string[]).includes(String(v)) ? String(v) : fallback)

async function leadCountsBy(field: string): Promise<Map<number, number>> {
  const { leads } = await cols()
  const rows = await leads.aggregate<{ _id: number; n: number }>([{ $group: { _id: `$${field}`, n: { $sum: 1 } } }]).toArray()
  return new Map(rows.map((r) => [r._id, r.n]))
}

export function registerCatalogRoutes(r: Router) {
  // Dropdown data for every signed-in user.
  r.get('/admin/meta', async (ctx) => {
    const me = await authenticate(ctx.req)
    const isAdmin = me.role === 'admin'
    const c = await cols()
    const p = { projection: { _id: 0 } }
    const [pipelines, users, sources, projects] = await Promise.all([
      c.pipelines.find({ active: true }, p).sort({ id: 1 }).toArray(),
      c.users.find({}, { projection: { _id: 0, id: 1, name: 1, role: 1, active: 1, username: 1, email: 1, phone: 1, pipeline_id: 1 } }).sort({ name: 1 }).toArray(),
      c.sources.find({ active: true }, p).sort({ name: 1 }).toArray(),
      c.projects.find(isAdmin ? {} : { active: true }, p).sort({ name: 1 }).toArray(),
    ])
    return json({
      pipelines: pipelines.map(({ id, name, code, color }) => ({ id, name, code, color })),
      employees: users.map((u) => ({
        id: u.id,
        name: u.name,
        role: u.role,
        active: u.active ? 1 : 0,
        username: u.username,
        pipeline_id: u.pipeline_id,
        ...(isAdmin ? { email: u.email, phone: u.phone } : {}),
      })),
      sources: sources.map(({ id, name, icon, kind, system_key }) => ({ id, name, icon: icon || 'other', kind: kind || 'manual', system_key: system_key || null })),
      projects: projects.map(({ id, name, location, active }) => ({ id, name, location, active: active ? 1 : 0 })),
      role_labels: ROLE_LABELS,
    })
  })

  // ----- Sources -------------------------------------------------------------
  r.get('/admin/sources', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const c = await cols()
    const [sources, srcCounts] = await Promise.all([
      c.sources.find({}, { projection: { _id: 0 } }).sort({ name: 1 }).toArray(),
      leadCountsBy('source_id'),
    ])
    return json({
      icons: SOURCE_ICONS,
      sources: sources.map((s) => ({
        id: s.id,
        name: s.name,
        active: s.active ? 1 : 0,
        system_key: s.system_key || null,
        kind: s.kind || 'manual',
        icon: s.icon || 'other',
        lead_count: srcCounts.get(s.id) || 0,
      })),
    })
  })

  r.post('/admin/sources', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const name = str(ctx.body.name, 60)
    if (name.length < 2) throw badRequest('Please enter the source name.')
    const c = await cols()
    if (await c.sources.findOne({ name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } })) {
      throw conflict('A source with this name already exists.')
    }
    const doc = { id: await nextId('source'), name, active: true, system_key: null, kind: 'manual' as const, icon: iconOf(ctx.body.icon), created_at: nowSql() }
    await c.sources.insertOne(doc)
    await audit(ctx, me, 'source.created', `source:${doc.id}`, name)
    return json({ source: { id: doc.id, name, active: 1, kind: doc.kind, icon: doc.icon, system_key: null, lead_count: 0 } }, 201)
  })

  r.patch('/admin/sources/:id', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const id = requireIntId(ctx.params.id)
    const c = await cols()
    const set: Record<string, unknown> = {}
    if (ctx.body.name !== undefined) {
      const name = str(ctx.body.name, 60)
      if (name.length < 2) throw badRequest('Please enter the source name.')
      if (await c.sources.findOne({ id: { $ne: id }, name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } })) throw conflict('A source with this name already exists.')
      set.name = name
    }
    if (ctx.body.icon !== undefined) set.icon = iconOf(ctx.body.icon)
    if (ctx.body.active !== undefined) set.active = !!ctx.body.active
    const res = await c.sources.findOneAndUpdate({ id }, { $set: set }, { returnDocument: 'after', projection: { _id: 0 } })
    if (!res) throw notFound('Source not found')
    await audit(ctx, me, 'source.updated', `source:${id}`)
    return json({ source: { ...res, active: res.active ? 1 : 0 } })
  })

  // ----- Projects (any signed-in user can browse and add; admins edit) ---------
  r.get('/projects', async (ctx) => {
    const me = await authenticate(ctx.req)
    const c = await cols()
    const scope = leadScope(me, ctx.query.get('pipeline_id'))
    const [projects, leadRows, visitRows] = await Promise.all([
      c.projects.find(me.role === 'admin' ? {} : { active: true }, { projection: { _id: 0 } }).sort({ name: 1 }).toArray(),
      c.leads.aggregate<{ _id: number; n: number; hot: number; won: number }>([
        { $match: { ...scope, project_id: { $ne: null } } },
        { $group: { _id: '$project_id', n: { $sum: 1 }, hot: { $sum: { $cond: [{ $eq: ['$status', 'Hot'] }, 1, 0] } }, won: { $sum: { $cond: [{ $eq: ['$status', 'Win'] }, 1, 0] } } } },
      ]).toArray(),
      c.visits.aggregate<{ _id: number; n: number }>([{ $unwind: '$project_ids' }, { $group: { _id: '$project_ids', n: { $sum: 1 } } }]).toArray(),
    ])
    const lm = new Map(leadRows.map((r) => [r._id, r]))
    const vm = new Map(visitRows.map((r) => [r._id, r.n]))
    return json({
      projects: projects.map((p) => ({
        id: p.id, name: p.name, location: p.location, active: p.active ? 1 : 0,
        leads: lm.get(p.id)?.n || 0, hot: lm.get(p.id)?.hot || 0, won: lm.get(p.id)?.won || 0, visits: vm.get(p.id) || 0,
      })),
      can_edit: me.role === 'admin',
    })
  })

  r.post('/admin/projects', async (ctx) => {
    const me = await authenticate(ctx.req)
    const name = str(ctx.body.name, 80)
    if (name.length < 2) throw badRequest('Please enter the project name.')
    const c = await cols()
    const same = await c.projects.findOne({ name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } }, { projection: { _id: 0 } })
    if (same) {
      if (!same.active && me.role === 'admin') await c.projects.updateOne({ id: same.id }, { $set: { active: true } })
      else if (!same.active) throw conflict('This project exists but is switched off. Ask an administrator to turn it back on.')
      return json({ project: { id: same.id, name: same.name, location: same.location, active: 1 }, existing: true })
    }
    const doc = { id: await nextId('project'), name, location: str(ctx.body.location, 120), active: true, created_at: nowSql() }
    await c.projects.insertOne(doc)
    await audit(ctx, me, 'project.created', `project:${doc.id}`, name)
    const { created_at, ...rest } = doc
    return json({ project: { ...rest, active: 1 } }, 201)
  })

  r.patch('/admin/projects/:id', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const id = requireIntId(ctx.params.id)
    const set: Record<string, unknown> = {}
    if (ctx.body.name !== undefined) {
      const name = str(ctx.body.name, 80)
      if (name.length < 2) throw badRequest('Please enter the project name.')
      set.name = name
    }
    if (ctx.body.location !== undefined) set.location = str(ctx.body.location, 120)
    if (ctx.body.active !== undefined) set.active = !!ctx.body.active
    const c = await cols()
    const res = await c.projects.findOneAndUpdate({ id }, { $set: set }, { returnDocument: 'after', projection: { _id: 0 } })
    if (!res) throw notFound('Project not found')
    await audit(ctx, me, 'project.updated', `project:${id}`)
    return json({ project: { ...res, active: res.active ? 1 : 0 } })
  })

  // ----- Pipelines -----------------------------------------------------------
  r.get('/admin/pipelines', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const c = await cols()
    const [list, counts] = await Promise.all([
      c.pipelines.find({}, { projection: { _id: 0 } }).sort({ id: 1 }).toArray(),
      leadCountsBy('pipeline_id'),
    ])
    return json({ pipelines: list.map((p) => ({ ...p, active: p.active ? 1 : 0, lead_count: counts.get(p.id) || 0 })) })
  })

  r.post('/admin/pipelines', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const name = str(ctx.body.name, 60)
    const code = str(ctx.body.code, 20).replace(/^#/, '')
    const color = HEX_RE.test(String(ctx.body.color)) ? String(ctx.body.color) : '#157a6b'
    if (name.length < 2 || !code) throw badRequest('Name and identifier are required.')
    const c = await cols()
    if (await c.pipelines.findOne({ code })) throw conflict('Another pipeline already uses this identifier.')
    const doc = { id: await nextId('pipeline'), name, code, color, active: true, created_at: nowSql() }
    await c.pipelines.insertOne(doc)
    await audit(ctx, me, 'pipeline.created', `pipeline:${doc.id}`, name)
    const { _id, ...rest } = doc as any
    return json({ pipeline: { ...rest, active: 1, lead_count: 0 } }, 201)
  })

  r.patch('/admin/pipelines/:id', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const id = requireIntId(ctx.params.id)
    const c = await cols()
    const set: Record<string, unknown> = {}
    if (ctx.body.name !== undefined) {
      const name = str(ctx.body.name, 60)
      if (name.length < 2) throw badRequest('Please enter the pipeline name.')
      set.name = name
    }
    if (ctx.body.code !== undefined) {
      const code = str(ctx.body.code, 20).replace(/^#/, '')
      if (!code) throw badRequest('Please enter the pipeline identifier.')
      if (await c.pipelines.findOne({ code, id: { $ne: id } })) throw conflict('Another pipeline already uses this identifier.')
      set.code = code
    }
    if (ctx.body.color !== undefined && HEX_RE.test(String(ctx.body.color))) set.color = String(ctx.body.color)
    if (ctx.body.active !== undefined) {
      if (!ctx.body.active && (await c.pipelines.countDocuments({ active: true, id: { $ne: id } })) === 0) {
        throw badRequest('At least one active pipeline is required.')
      }
      set.active = !!ctx.body.active
    }
    const res = await c.pipelines.findOneAndUpdate({ id }, { $set: set }, { returnDocument: 'after', projection: { _id: 0 } })
    if (!res) throw notFound('Pipeline not found')
    await audit(ctx, me, 'pipeline.updated', `pipeline:${id}`)
    return json({ pipeline: { ...res, active: res.active ? 1 : 0 } })
  })
}
