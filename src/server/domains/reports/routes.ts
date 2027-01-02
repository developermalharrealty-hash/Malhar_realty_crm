// ===========================================================================
// Reports domain: personal / team dashboard, the daily "My Report", the team
// daily report (admin) and recorded sales outcomes (admin only — money stays
// private to administrators).
// ===========================================================================
import 'server-only'
import { authenticate, requireRole } from '../../core/auth'
import { Router, intId, json } from '../../core/http'
import { isIsoDate, istDate, istRangeToUtc, nowSql, parseSql, periodRange } from '../../core/time'
import { cols } from '../../db/mongo'
import { CALL_OUTCOMES, LEAD_STATUSES, VISIT_CATEGORIES, type LeadDoc, type UserDoc } from '../../db/types'
import { loadLookups, userName, type Lookups } from '../catalog/lookups'
import { leadScope, presentLead } from '../leads/service'

const PERIOD_LABELS: Record<string, string> = {
  all: 'All time', today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', year: 'This year',
}

function rangeFromQuery(q: URLSearchParams) {
  const from = q.get('date_from')
  const to = q.get('date_to')
  if (isIsoDate(from) || isIsoDate(to)) return istRangeToUtc(isIsoDate(from) ? from : '2000-01-01', isIsoDate(to) ? to : '2999-12-31')
  return periodRange(q.get('period') || 'all')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const CONNECTED = ['Connected', 'Call Back Later']

/** Everything one employee did on one IST day. */
async function dailyFor(u: Pick<UserDoc, 'id' | 'name' | 'role'>, start: string, end: string, lk: Lookups, withTimeline: boolean) {
  const c = await cols()
  const inDay = { $gte: start, $lt: end }
  const [received, callRows, fuDone, fuDueToday, overdue, visitRows, stageRows, remarks, timeline] = await Promise.all([
    c.leads.countDocuments({ presales_owner_id: u.id, $or: [{ assigned_at: inDay }, { assigned_at: { $exists: false }, created_at: inDay }] }),
    c.calls.aggregate<{ _id: string; n: number }>([{ $match: { user_id: u.id, created_at: inDay } }, { $group: { _id: '$outcome', n: { $sum: 1 } } }]).toArray(),
    c.followups.countDocuments({ assigned_to: u.id, status: 'done', completed_at: inDay }),
    c.followups.countDocuments({ assigned_to: u.id, status: 'pending', due_at: inDay }),
    c.followups.countDocuments({ assigned_to: u.id, status: 'pending', due_at: { $lt: start < nowSql() ? start : nowSql() } }),
    c.visits.aggregate<{ _id: string; n: number }>([{ $match: { created_by: u.id, visited_at: inDay } }, { $group: { _id: '$category', n: { $sum: 1 } } }]).toArray(),
    c.activities.aggregate<{ _id: string; n: number }>([{ $match: { user_id: u.id, created_at: inDay, title: { $regex: '^Stage changed to ' } } }, { $group: { _id: '$title', n: { $sum: 1 } } }]).toArray(),
    c.activities.countDocuments({ user_id: u.id, created_at: inDay, type: 'Remark' }),
    withTimeline
      ? c.activities.find({ user_id: u.id, created_at: inDay }, { projection: { _id: 0 } }).sort({ created_at: -1 }).limit(80).toArray()
      : Promise.resolve([]),
  ])
  const calls: Record<string, number> = { total: 0, connected: 0 }
  for (const o of CALL_OUTCOMES) calls[o] = 0
  for (const r of callRows) {
    calls[r._id] = r.n
    calls.total += r.n
    if (CONNECTED.includes(r._id)) calls.connected += r.n
  }
  const visits: Record<string, number> = { total: 0 }
  for (const v of VISIT_CATEGORIES) visits[v] = 0
  for (const r of visitRows) { visits[r._id] = r.n; visits.total += r.n }
  const status_changes: Record<string, number> = {}
  for (const r of stageRows) status_changes[r._id.replace('Stage changed to ', '')] = r.n

  let items: any[] = []
  if (withTimeline && timeline.length) {
    const leads = await c.leads.find({ id: { $in: Array.from(new Set(timeline.map((a) => a.lead_id))) } }, { projection: { _id: 0, id: 1, name: 1, lead_code: 1 } }).toArray()
    const lm = new Map(leads.map((l) => [l.id, l]))
    items = timeline.map((a) => ({ ...a, lead_name: lm.get(a.lead_id)?.name || 'Lead', lead_code: lm.get(a.lead_id)?.lead_code || String(a.lead_id) }))
  }
  return {
    user: { id: u.id, name: u.name, role: u.role },
    leads_received: received,
    calls,
    followups: { done: fuDone, due_today: fuDueToday, overdue },
    visits,
    status_changes,
    hot_marked: status_changes.Hot || 0,
    remarks,
    timeline: items,
  }
}

export function registerReportRoutes(r: Router) {
  // ----- Dashboard (personal for staff, team-wide for admin) -------------------
  r.get('/reports/summary', async (ctx) => {
    const user = await authenticate(ctx.req)
    const isAdmin = user.role === 'admin'
    const period = ctx.query.get('period') || 'all'
    const range = rangeFromQuery(ctx.query)
    const scope = leadScope(user)
    const match: Record<string, any> = { ...scope }
    if (range) match.created_at = { $gte: range.start, $lt: range.end }
    const c = await cols()
    const lk = await loadLookups()
    const today = istDate()
    const todayRange = istRangeToUtc(today, today)
    const now = nowSql()

    const [facet] = await c.leads
      .aggregate<any>([
        { $match: match },
        {
          $facet: {
            status: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
            source: [{ $match: { source_id: { $ne: null } } }, { $group: { _id: '$source_id', n: { $sum: 1 } } }],
            channel: [{ $group: { _id: '$channel', n: { $sum: 1 } } }],
            project: [{ $match: { project_id: { $ne: null } } }, { $group: { _id: '$project_id', n: { $sum: 1 } } }],
            visited: [{ $match: { visit_count: { $gt: 0 } } }, { $count: 'n' }],
            untouched: [{ $match: { status: 'New', last_action_at: { $in: [null] } } }, { $count: 'n' }],
            day: [{ $group: { _id: { $dateToString: { date: { $dateFromString: { dateString: '$created_at', format: '%Y-%m-%d %H:%M:%S', timezone: 'UTC' } }, format: '%Y-%m-%d', timezone: '+05:30' } }, n: { $sum: 1 } } }, { $sort: { _id: -1 } }, { $limit: 14 }],
            owner: [
              { $match: { presales_owner_id: { $ne: null } } },
              {
                $group: {
                  _id: '$presales_owner_id',
                  total: { $sum: 1 },
                  hot: { $sum: { $cond: [{ $eq: ['$status', 'Hot'] }, 1, 0] } },
                  warm: { $sum: { $cond: [{ $eq: ['$status', 'Warm'] }, 1, 0] } },
                  cold: { $sum: { $cond: [{ $eq: ['$status', 'Cold'] }, 1, 0] } },
                  won: { $sum: { $cond: [{ $eq: ['$status', 'Win'] }, 1, 0] } },
                  lost: { $sum: { $cond: [{ $eq: ['$status', 'Lost'] }, 1, 0] } },
                  visited: { $sum: { $cond: [{ $gt: ['$visit_count', 0] }, 1, 0] } },
                },
              },
            ],
            ids: [{ $match: { status: 'Win' } }, { $group: { _id: null, ids: { $push: '$id' } } }],
          },
        },
      ])
      .toArray()

    const status_counts: Record<string, number> = {}
    for (const s of LEAD_STATUSES) status_counts[s] = 0
    let total = 0
    for (const s of facet.status) { status_counts[s._id] = s.n; total += s.n }

    // Today's personal numbers (or the whole team's for admins).
    const leadIds = Object.keys(scope).length ? await c.leads.find(scope, { projection: { _id: 0, id: 1 } }).map((l) => l.id).toArray() : null
    const byLead = leadIds ? { lead_id: { $in: leadIds } } : {}
    const mine = isAdmin ? {} : { user_id: user.id }
    const [callsToday, visitsToday, fuToday, fuOverdue, hotLeads, visitsInRange] = await Promise.all([
      c.calls.countDocuments({ ...byLead, ...mine, created_at: { $gte: todayRange.start, $lt: todayRange.end } }),
      c.visits.countDocuments({ ...byLead, ...(isAdmin ? {} : { created_by: user.id }), visited_at: { $gte: todayRange.start, $lt: todayRange.end } }),
      c.followups.countDocuments({ ...byLead, status: 'pending', due_at: { $gte: todayRange.start, $lt: todayRange.end } }),
      c.followups.countDocuments({ ...byLead, status: 'pending', due_at: { $lt: now } }),
      c.leads.find({ ...match, status: 'Hot' }, { projection: { _id: 0 } }).sort({ updated_at: -1 }).limit(8).toArray(),
      c.visits.countDocuments({ ...byLead, ...(range ? { visited_at: { $gte: range.start, $lt: range.end } } : {}) }),
    ])

    const named = (rows: { _id: number; n: number }[], map: Map<number, { name: string; icon?: string }>) =>
      rows.map((x) => ({ id: x._id, name: map.get(x._id)?.name || 'Other', icon: (map.get(x._id) as any)?.icon || null, c: x.n })).sort((a, b) => b.c - a.c)

    const ownerMap = new Map<number, any>(facet.owner.map((o: any) => [o._id, o]))
    const presalesUsers = Array.from(lk.users.values()).filter((u) => u.role === 'presales' && (u.active || ownerMap.has(u.id)))
    const by_employee = presalesUsers
      .map((u) => {
        const o = ownerMap.get(u.id) || { total: 0, hot: 0, warm: 0, cold: 0, won: 0, lost: 0, visited: 0 }
        return {
          id: u.id, name: u.name, role: u.role, total: o.total, hot: o.hot, warm: o.warm, cold: o.cold, won: o.won, lost: o.lost, visited: o.visited,
          conversion_rate: o.total ? Number(((o.won / o.total) * 100).toFixed(1)) : 0,
        }
      })
      .filter((e) => isAdmin || e.id === user.id)
      .sort((a, b) => b.total - a.total)

    const trend = (facet.day as { _id: string; n: number }[])
      .reverse()
      .map((d) => ({ day: d._id, label: `${Number(d._id.slice(8, 10))} ${MONTHS[Number(d._id.slice(5, 7)) - 1]}`, count: d.n }))

    const out: Record<string, any> = {
      scope: isAdmin ? 'team' : 'mine',
      period,
      period_label: PERIOD_LABELS[period] || 'Custom range',
      // The same period as dates, so a box opens exactly the leads it counted.
      date_from: range ? istDate(parseSql(range.start)!) : null,
      date_to: range ? istDate(new Date(parseSql(range.end)!.getTime() - 1000)) : null,
      total,
      status_counts,
      visited_leads: facet.visited[0]?.n || 0,
      visits: visitsInRange,
      untouched: facet.untouched[0]?.n || 0,
      conversion_rate: total ? Number(((status_counts.Win / total) * 100).toFixed(1)) : 0,
      closed_count: status_counts.Win + status_counts.Lost + status_counts['Not Searching'],
      today: { date: today, calls: callsToday, visits: visitsToday, followups_due: fuToday, overdue: fuOverdue },
      hot_leads: hotLeads.map((l) => presentLead(l as LeadDoc, lk)),
      by_source: named(facet.source, lk.sources as any),
      by_channel: (facet.channel as { _id: string; n: number }[]).map((x) => ({ channel: x._id, c: x.n })).sort((a, b) => b.c - a.c),
      by_project: named(facet.project, lk.projects as any),
      by_employee,
      trend,
      can_view_all: isAdmin,
    }
    if (isAdmin) {
      const wonIds: number[] = facet.ids[0]?.ids || []
      const valueAgg = wonIds.length
        ? await c.sales.aggregate<{ v: number }>([{ $match: { lead_id: { $in: wonIds }, outcome: 'Won' } }, { $group: { _id: null, v: { $sum: '$deal_value' } } }]).toArray()
        : []
      out.booked_value = valueAgg[0]?.v || 0
    }
    return json(out)
  })

  // ----- Daily report: "My Report" for staff, any employee / whole team for admin
  r.get('/reports/daily', async (ctx) => {
    const user = await authenticate(ctx.req)
    const dateParam = ctx.query.get('date')
    const day = isIsoDate(dateParam) ? dateParam : istDate()
    const { start, end } = istRangeToUtc(day, day)
    const lk = await loadLookups()

    if (user.role !== 'admin') {
      return json({ date: day, mode: 'single', report: await dailyFor(user, start, end, lk, true) })
    }
    const uid = intId(ctx.query.get('user_id'))
    if (uid) {
      const u = lk.users.get(uid)
      if (!u) return json({ error: 'Employee not found' }, 404)
      return json({ date: day, mode: 'single', report: await dailyFor(u, start, end, lk, true) })
    }
    const staff = Array.from(lk.users.values()).filter((u) => u.role !== 'admin' && u.active).sort((a, b) => a.name.localeCompare(b.name))
    const rows = await Promise.all(staff.map((u) => dailyFor(u, start, end, lk, false)))
    const totals = rows.reduce(
      (t, r) => ({
        leads_received: t.leads_received + r.leads_received,
        calls: t.calls + r.calls.total,
        connected: t.connected + r.calls.connected,
        followups_done: t.followups_done + r.followups.done,
        visits: t.visits + r.visits.total,
        hot_marked: t.hot_marked + r.hot_marked,
        remarks: t.remarks + r.remarks,
      }),
      { leads_received: 0, calls: 0, connected: 0, followups_done: 0, visits: 0, hot_marked: 0, remarks: 0 }
    )
    return json({ date: day, mode: 'team', totals, rows })
  })

  // ----- Sales outcomes (admin only) -----------------------------------------
  r.get('/reports/sales', async (ctx) => {
    const user = await authenticate(ctx.req)
    requireRole(user, 'admin')
    const c = await cols()
    const scope = leadScope(user)
    const range = rangeFromQuery(ctx.query)
    const sf: Record<string, any> = {}
    if (Object.keys(scope).length) sf.lead_id = { $in: await c.leads.find(scope, { projection: { _id: 0, id: 1 } }).map((l) => l.id).toArray() }
    if (range) sf.recorded_at = { $gte: range.start, $lt: range.end }
    const sales = await c.sales.find(sf, { projection: { _id: 0 } }).sort({ recorded_at: -1 }).limit(500).toArray()
    const leads = await c.leads.find({ id: { $in: sales.map((s) => s.lead_id) } }, { projection: { _id: 0, id: 1, name: 1, lead_code: 1, status: 1, sales_owner_id: 1 } }).toArray()
    const lm = new Map(leads.map((l) => [l.id, l]))
    const lk = await loadLookups()
    return json({
      sales: sales.map((s) => {
        const l = lm.get(s.lead_id)
        return {
          ...s,
          lead_name: l?.name || 'Lead',
          lead_code: l?.lead_code || String(s.lead_id),
          lead_status: l?.status || null,
          sales_owner_name: userName(lk, s.sales_owner_id || l?.sales_owner_id || null),
          recorded_by_name: userName(lk, s.recorded_by),
        }
      }),
    })
  })
}
