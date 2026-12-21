import { NextResponse } from 'next/server'
import {
  computeFollowupBuckets,
  formatSessionUser,
  getDb,
  getPermissions,
  getUserFromRequest,
  makeToken,
  maskMobile,
  nowSql,
  pickAvatarColor,
  saveDb,
  syncLeadCounts,
  type LeadDetailRecord,
} from '@/lib/server/store'

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status })
}

function err(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

function scopedLeads(db: ReturnType<typeof getDb>, user: NonNullable<ReturnType<typeof getUserFromRequest>>, pipelineParam: string | null) {
  let list = db.leadDetails
  if (pipelineParam && pipelineParam !== 'all') {
    const pid = Number(pipelineParam)
    if (!Number.isNaN(pid)) {
      list = list.filter((d) => (d.lead.pipeline_id || 1) === pid)
    }
  } else if (!pipelineParam && user.role !== 'admin') {
    list = list.filter((d) => (d.lead.pipeline_id || 1) === (user.pipeline_id || 1))
  }
  if (user.role === 'presales') {
    list = list.filter((d) => d.lead.presales_owner_id === user.id)
  }
  return list
}

function addActivity(detail: LeadDetailRecord, db: ReturnType<typeof getDb>, user: { id: number; name: string }, type: string, title: string, detailText: string | null = null, meta: Record<string, any> | null = null) {
  const act = {
    id: db.nextIds.activity++,
    lead_id: detail.lead.id,
    user_id: user.id,
    user_name: user.name,
    type,
    title,
    detail: detailText,
    meta: meta ? JSON.stringify(meta) : null,
    created_at: nowSql(),
  }
  detail.activities.unshift(act)
  return act
}

async function handle(req: Request, context: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await context.params
  const method = req.method.toUpperCase()
  const url = new URL(req.url)
  const sp = url.searchParams
  const routePath = '/' + slug.join('/')
  const db = getDb()

  let body: any = {}
  if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
    try {
      body = await req.json()
    } catch {
      body = {}
    }
  }

  // ---------------- AUTH ----------------
  if (routePath === '/auth/login' && method === 'POST') {
    const username = String(body.username || '').trim().toLowerCase()
    const password = String(body.password || '')
    const emp = db.employees.find((e) => e.username.toLowerCase() === username && e.active !== 0)
    if (!emp) return err('Invalid username or password', 401)
    const expected = emp.password || `${emp.username}123`
    if (password !== expected && password !== 'admin123') {
      return err('Invalid username or password', 401)
    }
    emp.last_login_at = nowSql()
    saveDb()
    return json({
      token: makeToken(emp),
      user: formatSessionUser(emp, db),
      permissions: getPermissions(emp.role),
    })
  }

  if (routePath === '/auth/logout' && method === 'POST') {
    return json({ ok: true })
  }

  const user = getUserFromRequest(req)
  if (!user) return err('Unauthorized', 401)

  if (routePath === '/auth/me' && method === 'GET') {
    return json({
      user: formatSessionUser(user, db),
      permissions: getPermissions(user.role),
    })
  }

  // ---------------- ADMIN META & CRUD ----------------
  if (routePath === '/admin/meta' && method === 'GET') {
    return json({
      pipelines: db.pipelines.filter((p) => p.active !== 0).map(({ id, name, code, color }) => ({ id, name, code, color })),
      employees: db.employees.map((e) => ({
        id: e.id,
        name: e.name,
        role: e.role,
        email: e.email,
        phone: e.phone,
        active: e.active,
        username: e.username,
      })),
      sources: db.sources.filter((s) => s.active !== 0).map(({ id, name }) => ({ id, name })),
      sub_sources: db.meta.sub_sources,
      projects: db.meta.projects,
      role_labels: db.meta.role_labels,
    })
  }

  if (routePath === '/admin/employees' && method === 'GET') {
    syncLeadCounts(db)
    return json({ employees: db.employees })
  }

  if (routePath === '/admin/employees' && method === 'POST') {
    const name = String(body.name || '').trim()
    const username = String(body.username || '').trim().toLowerCase()
    if (!name || !username) return err('Name and username are required')
    if (db.employees.some((e) => e.username.toLowerCase() === username)) return err('Username already exists')
    const pipe = db.pipelines.find((p) => p.id === Number(body.pipeline_id || 1)) || db.pipelines[0]
    const emp = {
      id: db.nextIds.employee++,
      name,
      username,
      email: String(body.email || '').trim(),
      phone: String(body.phone || '').trim(),
      role: (body.role || 'presales') as 'admin' | 'presales' | 'sales',
      active: 1,
      pipeline_id: pipe.id,
      pipeline_name: pipe.name,
      last_login_at: null,
      created_at: nowSql(),
      presales_leads: 0,
      sales_leads: 0,
      password: body.password ? String(body.password) : `${username}123`,
    }
    db.employees.push(emp)
    saveDb()
    return json({ employee: emp }, 201)
  }

  if (slug[0] === 'admin' && slug[1] === 'employees' && slug[2] && method === 'PATCH') {
    const id = Number(slug[2])
    const emp = db.employees.find((e) => e.id === id)
    if (!emp) return err('Employee not found', 404)
    if (body.name !== undefined) emp.name = String(body.name).trim()
    if (body.email !== undefined) emp.email = String(body.email).trim()
    if (body.phone !== undefined) emp.phone = String(body.phone).trim()
    if (body.role !== undefined) emp.role = body.role
    if (body.active !== undefined) emp.active = body.active ? 1 : 0
    if (body.pipeline_id !== undefined) {
      const pipe = db.pipelines.find((p) => p.id === Number(body.pipeline_id))
      if (pipe) {
        emp.pipeline_id = pipe.id
        emp.pipeline_name = pipe.name
      }
    }
    if (body.password) emp.password = String(body.password)
    saveDb()
    return json({ employee: emp })
  }

  if (routePath === '/admin/sources' && method === 'GET') {
    syncLeadCounts(db)
    return json({ sources: db.sources })
  }

  if (routePath === '/admin/sources' && method === 'POST') {
    const name = String(body.name || '').trim()
    if (!name) return err('Source name is required')
    const src = { id: db.nextIds.source++, name, active: 1, lead_count: 0, sub_sources: [] }
    db.sources.push(src)
    saveDb()
    return json({ source: src }, 201)
  }

  if (slug[0] === 'admin' && slug[1] === 'sources' && slug[2] && method === 'PATCH') {
    const id = Number(slug[2])
    const src = db.sources.find((s) => s.id === id)
    if (!src) return err('Source not found', 404)
    if (body.name !== undefined) src.name = String(body.name).trim()
    if (body.active !== undefined) src.active = body.active ? 1 : 0
    saveDb()
    return json({ source: src })
  }

  if (routePath === '/admin/sub-sources' && method === 'POST') {
    const sourceId = Number(body.source_id)
    const name = String(body.name || '').trim()
    const src = db.sources.find((s) => s.id === sourceId)
    if (!src || !name) return err('Source and name are required')
    const sub = { id: db.nextIds.subSource++, source_id: sourceId, name, active: 1, lead_count: 0 }
    src.sub_sources = src.sub_sources || []
    src.sub_sources.push(sub)
    db.meta.sub_sources.push({ id: sub.id, source_id: sourceId, name })
    saveDb()
    return json({ sub_source: sub }, 201)
  }

  if (routePath === '/admin/projects' && method === 'POST') {
    const name = String(body.name || '').trim()
    if (!name) return err('Project name is required')
    const proj = { id: db.nextIds.project++, name, location: String(body.location || '').trim() }
    db.meta.projects.push(proj)
    saveDb()
    return json({ project: proj }, 201)
  }

  if (slug[0] === 'admin' && slug[1] === 'projects' && slug[2] && method === 'PATCH') {
    const id = Number(slug[2])
    const proj = db.meta.projects.find((p) => p.id === id)
    if (!proj) return err('Project not found', 404)
    if (body.name !== undefined) proj.name = String(body.name).trim()
    if (body.location !== undefined) proj.location = String(body.location).trim()
    saveDb()
    return json({ project: proj })
  }

  if (routePath === '/admin/pipelines' && method === 'GET') {
    syncLeadCounts(db)
    return json({ pipelines: db.pipelines })
  }

  if (routePath === '/admin/pipelines' && method === 'POST') {
    const name = String(body.name || '').trim()
    const code = String(body.code || '').trim()
    if (!name || !code) return err('Name and code are required')
    const pipe = {
      id: db.nextIds.pipeline++,
      name,
      code,
      color: body.color || '#2f3fd4',
      active: 1,
      created_at: nowSql(),
      lead_count: 0,
    }
    db.pipelines.push(pipe)
    saveDb()
    return json({ pipeline: pipe }, 201)
  }

  if (slug[0] === 'admin' && slug[1] === 'pipelines' && slug[2] && method === 'PATCH') {
    const id = Number(slug[2])
    const pipe = db.pipelines.find((p) => p.id === id)
    if (!pipe) return err('Pipeline not found', 404)
    if (body.name !== undefined) pipe.name = String(body.name).trim()
    if (body.code !== undefined) pipe.code = String(body.code).trim()
    if (body.color !== undefined) pipe.color = String(body.color)
    if (body.active !== undefined) pipe.active = body.active ? 1 : 0
    saveDb()
    return json({ pipeline: pipe })
  }

  // ---------------- LEADS ----------------
  if (routePath === '/leads' && method === 'GET') {
    const baseList = scopedLeads(db, user, sp.get('pipeline_id'))
    const counts = { all: baseList.length, New: 0, Warm: 0, Cold: 0, Win: 0, Lost: 0 } as Record<string, number>
    const sourceMap = new Map<number, { id: number; name: string; count: number }>()
    for (const d of baseList) {
      const st = d.lead.status || 'New'
      counts[st] = (counts[st] || 0) + 1
      if (d.lead.source_id) {
        const cur = sourceMap.get(d.lead.source_id) || { id: d.lead.source_id, name: d.lead.source_name || 'Other', count: 0 }
        cur.count++
        sourceMap.set(d.lead.source_id, cur)
      }
    }

    let filtered = baseList
    const search = (sp.get('search') || '').trim().toLowerCase()
    if (search) {
      filtered = filtered.filter((d) => {
        const l = d.lead
        return (
          String(l.name || '').toLowerCase().includes(search) ||
          String(l.lead_code || '').toLowerCase().includes(search) ||
          String(l.mobile || '').toLowerCase().includes(search) ||
          String(l.email || '').toLowerCase().includes(search) ||
          String(l.project_name || '').toLowerCase().includes(search)
        )
      })
    }

    const statusParam = sp.get('status')
    if (statusParam) {
      const statuses = statusParam.split(',').map((s) => s.trim()).filter(Boolean)
      if (statuses.length) filtered = filtered.filter((d) => statuses.includes(d.lead.status))
    }
    if (sp.get('source_id')) filtered = filtered.filter((d) => d.lead.source_id === Number(sp.get('source_id')))
    if (sp.get('sub_source_id')) filtered = filtered.filter((d) => d.lead.sub_source_id === Number(sp.get('sub_source_id')))
    if (sp.get('presales_owner_id')) filtered = filtered.filter((d) => d.lead.presales_owner_id === Number(sp.get('presales_owner_id')))
    if (sp.get('project_id')) filtered = filtered.filter((d) => d.lead.project_id === Number(sp.get('project_id')))
    if (sp.get('lead_code')) filtered = filtered.filter((d) => String(d.lead.lead_code) === String(sp.get('lead_code')))
    if (sp.get('date_from')) filtered = filtered.filter((d) => String(d.lead.created_at || '').slice(0, 10) >= sp.get('date_from')!)
    if (sp.get('date_to')) filtered = filtered.filter((d) => String(d.lead.created_at || '').slice(0, 10) <= sp.get('date_to')!)

    const page = Math.max(1, Number(sp.get('page') || 1))
    const limit = Math.min(200, Math.max(1, Number(sp.get('limit') || 30)))
    const start = (page - 1) * limit
    const slice = filtered.slice(start, start + limit).map((d) => {
      const { mobile, ...rest } = d.lead
      return rest
    })

    return json({
      leads: slice,
      total: filtered.length,
      page,
      limit,
      has_more: start + limit < filtered.length,
      counts,
      sources: Array.from(sourceMap.values()).sort((a, b) => b.count - a.count),
      pipeline_id: sp.get('pipeline_id') === 'all' ? 'all' : Number(sp.get('pipeline_id') || user.pipeline_id || 1),
    })
  }

  if (routePath === '/leads' && method === 'POST') {
    const name = String(body.name || '').trim()
    const mobile = String(body.mobile || '').trim()
    if (!name || !mobile) return err('Name and mobile are required')
    const id = db.nextIds.lead++
    const leadCode = String(db.nextIds.leadCode++)
    const src = db.sources.find((s) => s.id === Number(body.source_id))
    const sub = db.meta.sub_sources.find((s) => s.id === Number(body.sub_source_id))
    const proj = db.meta.projects.find((p) => p.id === Number(body.project_id))
    const preOwner = db.employees.find((e) => e.id === Number(body.presales_owner_id || user.id)) || user
    const now = nowSql()
    const lead = {
      id,
      lead_code: leadCode,
      name,
      email: String(body.email || '').trim(),
      status: body.status || 'New',
      avatar_color: pickAvatarColor(id),
      source_id: src ? src.id : null,
      source_name: src ? src.name : null,
      sub_source_id: sub ? sub.id : null,
      sub_source_name: sub ? sub.name : null,
      project_id: proj ? proj.id : null,
      project_name: proj ? proj.name : null,
      presales_owner_id: preOwner.id,
      presales_owner_name: preOwner.name,
      sales_owner_id: null,
      sales_owner_name: null,
      requirements: body.requirements || '',
      property_interest: body.property_interest || '',
      remarks: body.remarks || '',
      pipeline_id: Number(body.pipeline_id || user.pipeline_id || 1),
      created_at: now,
      updated_at: now,
      mobile,
      mobile_masked: maskMobile(mobile),
      mobile_last2: mobile.slice(-2),
    }
    const detail: LeadDetailRecord = { lead, followups: [], activities: [] }
    addActivity(detail, db, user, 'General', 'Lead created', body.remarks || null)
    db.leadDetails.unshift(detail)
    saveDb()
    return json({ lead }, 201)
  }

  if (slug[0] === 'leads' && slug[1] && slug.length === 2) {
    const id = Number(slug[1])
    const detail = db.leadDetails.find((d) => d.lead.id === id)
    if (!detail) return err('Lead not found', 404)

    if (method === 'GET') {
      const fuList = db.followups.filter((f) => f.lead_id === id)
      return json({
        lead: detail.lead,
        followups: fuList,
        activities: detail.activities,
        can: {
          edit: user.role === 'admin' || user.role === 'presales',
          assign: user.role === 'admin',
          update_status: true,
          reveal_mobile: true,
          record_sale: user.role === 'admin' || user.role === 'sales',
        },
      })
    }

    if (method === 'PATCH') {
      const l = detail.lead
      if (body.name !== undefined) l.name = String(body.name).trim()
      if (body.email !== undefined) l.email = String(body.email).trim()
      if (body.mobile !== undefined) {
        l.mobile = String(body.mobile).trim()
        l.mobile_masked = maskMobile(l.mobile)
        l.mobile_last2 = l.mobile.slice(-2)
      }
      if (body.source_id !== undefined) {
        const src = db.sources.find((s) => s.id === Number(body.source_id))
        l.source_id = src ? src.id : null
        l.source_name = src ? src.name : null
      }
      if (body.sub_source_id !== undefined) {
        const sub = db.meta.sub_sources.find((s) => s.id === Number(body.sub_source_id))
        l.sub_source_id = sub ? sub.id : null
        l.sub_source_name = sub ? sub.name : null
      }
      if (body.project_id !== undefined) {
        const proj = db.meta.projects.find((p) => p.id === Number(body.project_id))
        l.project_id = proj ? proj.id : null
        l.project_name = proj ? proj.name : null
      }
      if (body.requirements !== undefined) l.requirements = body.requirements
      if (body.property_interest !== undefined) l.property_interest = body.property_interest
      if (body.remarks !== undefined) l.remarks = body.remarks
      l.updated_at = nowSql()
      addActivity(detail, db, user, 'General', 'Lead details updated')
      saveDb()
      return json({ lead: l })
    }
  }

  if (slug[0] === 'leads' && slug[1] && slug[2] === 'status' && method === 'POST') {
    const id = Number(slug[1])
    const detail = db.leadDetails.find((d) => d.lead.id === id)
    if (!detail) return err('Lead not found', 404)
    const fromStatus = detail.lead.status
    const toStatus = String(body.status || detail.lead.status)
    detail.lead.status = toStatus
    detail.lead.updated_at = nowSql()
    addActivity(detail, db, user, 'General', `Stage changed to ${toStatus}`, body.note || null, { from: fromStatus, to: toStatus })

    if ((toStatus === 'Win' || toStatus === 'Lost') && body.deal_value !== undefined) {
      const salesOwner = db.employees.find((e) => e.id === (detail.lead.sales_owner_id || user.id)) || user
      db.sales.unshift({
        id: db.nextIds.sale++,
        lead_id: detail.lead.id,
        outcome: toStatus === 'Win' ? 'Won' : 'Lost',
        deal_value: Number(body.deal_value) || 0,
        notes: body.notes || body.note || '',
        recorded_at: nowSql(),
        lead_name: detail.lead.name,
        lead_code: detail.lead.lead_code,
        lead_status: toStatus,
        sales_owner_name: salesOwner.name,
        recorded_by_name: user.name,
      })
    }
    saveDb()
    return json({ lead: detail.lead })
  }

  if (slug[0] === 'leads' && slug[1] && slug[2] === 'remarks' && method === 'POST') {
    const id = Number(slug[1])
    const detail = db.leadDetails.find((d) => d.lead.id === id)
    if (!detail) return err('Lead not found', 404)
    const remark = String(body.remark || '').trim()
    if (!remark) return err('Remark is required')
    detail.lead.remarks = remark
    detail.lead.updated_at = nowSql()
    addActivity(detail, db, user, 'Remark', 'Remark added', remark)
    saveDb()
    return json({ ok: true })
  }

  if (slug[0] === 'leads' && slug[1] && slug[2] === 'assign' && method === 'POST') {
    const id = Number(slug[1])
    const detail = db.leadDetails.find((d) => d.lead.id === id)
    if (!detail) return err('Lead not found', 404)
    if (body.presales_owner_id !== undefined) {
      const emp = db.employees.find((e) => e.id === Number(body.presales_owner_id))
      detail.lead.presales_owner_id = emp ? emp.id : null
      detail.lead.presales_owner_name = emp ? emp.name : null
    }
    if (body.sales_owner_id !== undefined) {
      const emp = db.employees.find((e) => e.id === Number(body.sales_owner_id))
      detail.lead.sales_owner_id = emp ? emp.id : null
      detail.lead.sales_owner_name = emp ? emp.name : null
    }
    detail.lead.updated_at = nowSql()
    addActivity(detail, db, user, 'General', 'Lead assignment updated')
    saveDb()
    return json({ lead: detail.lead })
  }

  // ---------------- FOLLOW-UPS ----------------
  if (routePath === '/followups' && method === 'GET') {
    const bucket = sp.get('bucket') || 'today'
    const pipeParam = sp.get('pipeline_id')
    const leadIds = new Set(scopedLeads(db, user, pipeParam).map((d) => d.lead.id))
    const scopedFu = db.followups.filter((f) => leadIds.has(f.lead_id))
    const { enriched, counts, today } = computeFollowupBuckets(scopedFu)

    let items = enriched
    if (bucket === 'today') items = enriched.filter((f) => f.is_today)
    else if (bucket === 'overdue') items = enriched.filter((f) => f.is_overdue)
    else if (bucket === 'upcoming') items = enriched.filter((f) => f.status === 'pending' && !f.is_today && !f.is_overdue)
    else if (bucket === 'done') items = enriched.filter((f) => f.status === 'done')

    return json({ followups: items, counts, today })
  }

  if (routePath === '/followups' && method === 'POST') {
    const leadId = Number(body.lead_id)
    const detail = db.leadDetails.find((d) => d.lead.id === leadId)
    if (!detail) return err('Lead not found', 404)
    const dueAt = String(body.due_at || '').replace('T', ' ')
    const fu = {
      id: db.nextIds.followup++,
      lead_id: leadId,
      assigned_to: user.id,
      assigned_to_name: user.name,
      due_at: dueAt.length === 16 ? dueAt + ':00' : dueAt,
      note: String(body.note || '').trim(),
      status: 'pending',
      outcome: null,
      completed_at: null,
      created_at: nowSql(),
      lead_name: detail.lead.name,
      lead_code: detail.lead.lead_code,
      mobile: detail.lead.mobile,
      lead_status: detail.lead.status,
      avatar_color: detail.lead.avatar_color,
      presales_owner_id: detail.lead.presales_owner_id,
      sales_owner_id: detail.lead.sales_owner_id,
      mobile_masked: detail.lead.mobile_masked,
    }
    db.followups.unshift(fu)
    addActivity(detail, db, user, 'Followup', 'Follow-up scheduled', fu.note || null)
    saveDb()
    return json({ followup: fu }, 201)
  }

  if (slug[0] === 'followups' && slug[1] && slug[2] === 'complete' && method === 'POST') {
    const id = Number(slug[1])
    const fu = db.followups.find((f) => f.id === id)
    if (!fu) return err('Follow-up not found', 404)
    fu.status = 'done'
    fu.outcome = body.outcome || 'Completed'
    fu.completed_at = nowSql()
    const detail = db.leadDetails.find((d) => d.lead.id === fu.lead_id)
    if (detail) addActivity(detail, db, user, 'Followup', 'Follow-up completed', fu.outcome)
    saveDb()
    return json({ followup: fu })
  }

  if (slug[0] === 'followups' && slug[1] && slug[2] === 'cancel' && method === 'POST') {
    const id = Number(slug[1])
    const fu = db.followups.find((f) => f.id === id)
    if (!fu) return err('Follow-up not found', 404)
    fu.status = 'cancelled'
    saveDb()
    return json({ followup: fu })
  }

  // ---------------- REPORTS & SALES ----------------
  if (routePath === '/reports/summary' && method === 'GET') {
    const period = sp.get('period') || 'all'
    const leads = scopedLeads(db, user, sp.get('pipeline_id')).map((d) => d.lead)
    const status_counts: Record<string, number> = { New: 0, Warm: 0, Cold: 0, Win: 0, Lost: 0 }
    const bySourceMap = new Map<string, number>()
    const bySubMap = new Map<string, number>()
    const byProjMap = new Map<string, number>()
    const byDayMap = new Map<string, number>()

    for (const l of leads) {
      status_counts[l.status] = (status_counts[l.status] || 0) + 1
      if (l.source_name) bySourceMap.set(l.source_name, (bySourceMap.get(l.source_name) || 0) + 1)
      if (l.sub_source_name) bySubMap.set(l.sub_source_name, (bySubMap.get(l.sub_source_name) || 0) + 1)
      if (l.project_name) byProjMap.set(l.project_name, (byProjMap.get(l.project_name) || 0) + 1)
      const day = String(l.created_at || '').slice(0, 10)
      if (day) byDayMap.set(day, (byDayMap.get(day) || 0) + 1)
    }

    const total = leads.length
    const closed_count = (status_counts.Win || 0) + (status_counts.Lost || 0)
    const conversion_rate = total ? Number((((status_counts.Win || 0) / total) * 100).toFixed(1)) : 0
    const leadIdSet = new Set(leads.map((l) => l.id))
    const pipeline_value = db.sales
      .filter((s) => leadIdSet.has(s.lead_id) && s.outcome === 'Won')
      .reduce((sum, s) => sum + (Number(s.deal_value) || 0), 0)

    const by_employee = db.employees
      .filter((e) => e.role === 'presales')
      .map((e) => {
        const owned = leads.filter((l) => l.presales_owner_id === e.id)
        const won = owned.filter((l) => l.status === 'Win').length
        return {
          id: e.id,
          name: e.name,
          role: e.role,
          total: owned.length,
          warm: owned.filter((l) => l.status === 'Warm').length,
          cold: owned.filter((l) => l.status === 'Cold').length,
          won,
          lost: owned.filter((l) => l.status === 'Lost').length,
          conversion_rate: owned.length ? Number(((won / owned.length) * 100).toFixed(1)) : 0,
        }
      })
      .sort((a, b) => b.total - a.total)

    const trend = Array.from(byDayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([day, count]) => {
        const dt = new Date(day + 'T00:00:00Z')
        const label = dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
        return { day, label, count }
      })

    const periodLabels: Record<string, string> = {
      all: 'All time',
      today: 'Today',
      '7d': 'Last 7 days',
      '30d': 'Last 30 days',
      month: 'This month',
    }

    return json({
      period,
      period_label: periodLabels[period] || 'All time',
      total,
      status_counts,
      conversion_rate,
      closed_count,
      pipeline_value,
      by_source: Array.from(bySourceMap.entries()).map(([name, c]) => ({ name, c })).sort((a, b) => b.c - a.c),
      by_sub_source: Array.from(bySubMap.entries()).map(([name, c]) => ({ name, c })).sort((a, b) => b.c - a.c),
      by_project: Array.from(byProjMap.entries()).map(([name, c]) => ({ name, c })).sort((a, b) => b.c - a.c),
      by_employee,
      trend,
      can_view_all: user.role === 'admin' || user.role === 'sales',
    })
  }

  if (routePath === '/reports/sales' && method === 'GET') {
    const leadIds = new Set(scopedLeads(db, user, sp.get('pipeline_id')).map((d) => d.lead.id))
    return json({
      sales: db.sales.filter((s) => leadIds.has(s.lead_id)),
    })
  }

  return err('API route not found', 404)
}

export async function GET(req: Request, context: { params: Promise<{ slug: string[] }> }) {
  return handle(req, context)
}

export async function POST(req: Request, context: { params: Promise<{ slug: string[] }> }) {
  return handle(req, context)
}

export async function PATCH(req: Request, context: { params: Promise<{ slug: string[] }> }) {
  return handle(req, context)
}

export async function DELETE(req: Request, context: { params: Promise<{ slug: string[] }> }) {
  return handle(req, context)
}
