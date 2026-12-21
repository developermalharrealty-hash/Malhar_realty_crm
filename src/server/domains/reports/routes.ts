// ===========================================================================
// Reports domain: dashboard summary + recorded sales outcomes.
// ===========================================================================
import 'server-only'
import { authenticate } from '../../core/auth'
import { Router, json } from '../../core/http'
import { isIsoDate, istRangeToUtc, periodRange } from '../../core/time'
import { cols } from '../../db/mongo'
import { loadLookups, userName } from '../catalog/lookups'
import { leadScope } from '../leads/service'

const PERIOD_LABELS: Record<string, string> = {
  all: 'All time', today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', month: 'This month', year: 'This year',
}

function rangeFromQuery(q: URLSearchParams) {
  const from = q.get('date_from')
  const to = q.get('date_to')
  if (isIsoDate(from) || isIsoDate(to)) return istRangeToUtc(isIsoDate(from) ? from : '2000-01-01', isIsoDate(to) ? to : '2999-12-31')
  return periodRange(q.get('period') || 'all')
}

export function registerReportRoutes(r: Router) {
  r.get('/reports/summary', async (ctx) => {
    const user = await authenticate(ctx.req)
    const period = ctx.query.get('period') || 'all'
    const range = rangeFromQuery(ctx.query)
    const match: Record<string, any> = { ...leadScope(user, ctx.query.get('pipeline_id')) }
    if (range) match.created_at = { $gte: range.start, $lt: range.end }
    const c = await cols()
    const lk = await loadLookups()

    const [facet] = await c.leads
      .aggregate<any>([
        { $match: match },
        {
          $facet: {
            status: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
            source: [{ $match: { source_id: { $ne: null } } }, { $group: { _id: '$source_id', n: { $sum: 1 } } }],
            sub: [{ $match: { sub_source_id: { $ne: null } } }, { $group: { _id: '$sub_source_id', n: { $sum: 1 } } }],
            project: [{ $match: { project_id: { $ne: null } } }, { $group: { _id: '$project_id', n: { $sum: 1 } } }],
            day: [{ $group: { _id: { $dateToString: { date: { $dateFromString: { dateString: '$created_at', format: '%Y-%m-%d %H:%M:%S', timezone: 'UTC' } }, format: '%Y-%m-%d', timezone: '+05:30' } }, n: { $sum: 1 } } }, { $sort: { _id: -1 } }, { $limit: 14 }],
            owner: [
              { $match: { presales_owner_id: { $ne: null } } },
              {
                $group: {
                  _id: '$presales_owner_id',
                  total: { $sum: 1 },
                  warm: { $sum: { $cond: [{ $eq: ['$status', 'Warm'] }, 1, 0] } },
                  cold: { $sum: { $cond: [{ $eq: ['$status', 'Cold'] }, 1, 0] } },
                  won: { $sum: { $cond: [{ $eq: ['$status', 'Win'] }, 1, 0] } },
                  lost: { $sum: { $cond: [{ $eq: ['$status', 'Lost'] }, 1, 0] } },
                },
              },
            ],
            ids: [{ $match: { status: 'Win' } }, { $group: { _id: null, ids: { $push: '$id' } } }],
          },
        },
      ])
      .toArray()

    const status_counts: Record<string, number> = { New: 0, Warm: 0, Cold: 0, Win: 0, Lost: 0 }
    let total = 0
    for (const s of facet.status) { status_counts[s._id] = s.n; total += s.n }
    const wonIds: number[] = facet.ids[0]?.ids || []
    const valueAgg = wonIds.length
      ? await c.sales.aggregate<{ v: number }>([{ $match: { lead_id: { $in: wonIds }, outcome: 'Won' } }, { $group: { _id: null, v: { $sum: '$deal_value' } } }]).toArray()
      : []

    const named = (rows: { _id: number; n: number }[], map: Map<number, { name: string }>) =>
      rows.map((x) => ({ name: map.get(x._id)?.name || 'Other', c: x.n })).sort((a, b) => b.c - a.c)

    const ownerMap = new Map<number, any>(facet.owner.map((o: any) => [o._id, o]))
    const presalesUsers = Array.from(lk.users.values()).filter((u) => u.role === 'presales' && (u.active || ownerMap.has(u.id)))
    const by_employee = presalesUsers
      .map((u) => {
        const o = ownerMap.get(u.id) || { total: 0, warm: 0, cold: 0, won: 0, lost: 0 }
        return {
          id: u.id, name: u.name, role: u.role, total: o.total, warm: o.warm, cold: o.cold, won: o.won, lost: o.lost,
          conversion_rate: o.total ? Number(((o.won / o.total) * 100).toFixed(1)) : 0,
        }
      })
      .filter((e) => user.role === 'admin' || user.role === 'sales' || e.id === user.id)
      .sort((a, b) => b.total - a.total)

    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const trend = (facet.day as { _id: string; n: number }[])
      .reverse()
      .map((d) => ({ day: d._id, label: `${Number(d._id.slice(8, 10))} ${MONTHS[Number(d._id.slice(5, 7)) - 1]}`, count: d.n }))

    return json({
      period,
      period_label: PERIOD_LABELS[period] || 'Custom range',
      total,
      status_counts,
      conversion_rate: total ? Number(((status_counts.Win / total) * 100).toFixed(1)) : 0,
      closed_count: status_counts.Win + status_counts.Lost,
      pipeline_value: valueAgg[0]?.v || 0,
      by_source: named(facet.source, lk.sources),
      by_sub_source: named(facet.sub, lk.subSources),
      by_project: named(facet.project, lk.projects),
      by_employee,
      trend,
      can_view_all: user.role === 'admin' || user.role === 'sales',
    })
  })

  r.get('/reports/sales', async (ctx) => {
    const user = await authenticate(ctx.req)
    const c = await cols()
    const scope = leadScope(user, ctx.query.get('pipeline_id'))
    const range = rangeFromQuery(ctx.query)
    const leadIds = await c.leads.find(scope, { projection: { _id: 0, id: 1 } }).map((l) => l.id).toArray()
    const sf: Record<string, any> = { lead_id: { $in: leadIds } }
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
