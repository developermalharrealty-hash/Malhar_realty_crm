// ===========================================================================
// Export domain (admin): one-click export of CRM data for any date range —
// a day, week, month, year or custom range — as Excel (multi-sheet) or CSV.
// ===========================================================================
import 'server-only'
import ExcelJS from 'exceljs'
import { audit, authenticate, requireRole } from '../../core/auth'
import { Router, badRequest, intId, json } from '../../core/http'
import { IST_OFFSET_MS, isIsoDate, istRangeToUtc, parseSql } from '../../core/time'
import { cols } from '../../db/mongo'
import { ROLE_LABELS } from '../../db/types'
import { loadLookups, userName } from '../catalog/lookups'

const DATASETS = ['leads', 'followups', 'activities', 'sales', 'employees'] as const
type Dataset = (typeof DATASETS)[number]

function ist(sql: string | null | undefined): string {
  const d = parseSql(sql)
  if (!d) return ''
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ')
}

interface Sheet {
  name: string
  columns: { header: string; key: string; width: number }[]
  rows: Record<string, unknown>[]
}

function parseParams(q: URLSearchParams) {
  const from = q.get('from')
  const to = q.get('to')
  const all = q.get('all') === '1'
  if (!all && (!isIsoDate(from) || !isIsoDate(to))) throw badRequest('Choose a valid date range.')
  if (!all && from! > to!) throw badRequest('Start date must be before end date.')
  const range = all ? null : istRangeToUtc(from!, to!)
  const datasets = (q.get('datasets') || 'leads').split(',').filter((d): d is Dataset => (DATASETS as readonly string[]).includes(d))
  if (!datasets.length) throw badRequest('Choose at least one dataset.')
  const format = q.get('format') === 'csv' ? 'csv' : 'xlsx'
  if (format === 'csv' && datasets.length > 1) throw badRequest('CSV export supports one dataset at a time. Choose Excel for several.')
  return { from: all ? null : from!, to: all ? null : to!, range, datasets, format, pipelineId: intId(q.get('pipeline_id')) }
}

async function buildSheets(p: ReturnType<typeof parseParams>): Promise<Sheet[]> {
  const c = await cols()
  const lk = await loadLookups()
  const inRange = (field: string) => (p.range ? { [field]: { $gte: p.range.start, $lt: p.range.end } } : {})
  const pipeFilter = p.pipelineId ? { pipeline_id: p.pipelineId } : {}
  let pipelineLeadIds: number[] | null = null
  if (p.pipelineId) pipelineLeadIds = await c.leads.find(pipeFilter, { projection: { id: 1 } }).map((l) => l.id).toArray()
  const leadIdFilter = pipelineLeadIds ? { lead_id: { $in: pipelineLeadIds } } : {}
  const sheets: Sheet[] = []

  // lead name lookup for child datasets
  const leadNames = new Map<number, { name: string; code: string; mobile: string }>()
  const ensureLeadNames = async (ids: number[]) => {
    const missing = ids.filter((id) => !leadNames.has(id))
    if (!missing.length) return
    const docs = await c.leads.find({ id: { $in: missing } }, { projection: { id: 1, name: 1, lead_code: 1, mobile: 1 } }).toArray()
    for (const d of docs) leadNames.set(d.id, { name: d.name, code: d.lead_code, mobile: d.mobile })
  }

  for (const ds of p.datasets) {
    if (ds === 'leads') {
      const docs = await c.leads.find({ ...inRange('created_at'), ...pipeFilter }).sort({ created_at: 1 }).toArray()
      sheets.push({
        name: 'Leads',
        columns: [
          { header: 'Lead ID', key: 'code', width: 10 }, { header: 'Name', key: 'name', width: 24 },
          { header: 'Mobile', key: 'mobile', width: 15 }, { header: 'Email', key: 'email', width: 26 },
          { header: 'Status', key: 'status', width: 9 }, { header: 'Pipeline', key: 'pipeline', width: 18 },
          { header: 'Source', key: 'source', width: 15 }, { header: 'Sub-source', key: 'sub', width: 16 },
          { header: 'Project', key: 'project', width: 18 }, { header: 'Presales owner', key: 'pre', width: 18 },
          { header: 'Sales owner', key: 'sales', width: 18 }, { header: 'Requirements', key: 'req', width: 30 },
          { header: 'Property interest', key: 'interest', width: 20 }, { header: 'Remarks', key: 'remarks', width: 30 },
          { header: 'Channel', key: 'channel', width: 9 }, { header: 'Meta form', key: 'form', width: 20 },
          { header: 'Campaign', key: 'campaign', width: 20 }, { header: 'Ad set', key: 'adset', width: 18 },
          { header: 'Ad', key: 'ad', width: 18 }, { header: 'Created (IST)', key: 'created', width: 17 },
          { header: 'Updated (IST)', key: 'updated', width: 17 },
        ],
        rows: docs.map((l) => ({
          code: l.lead_code, name: l.name, mobile: l.mobile, email: l.email, status: l.status,
          pipeline: lk.pipelines.get(l.pipeline_id)?.name || '',
          source: l.source_id ? lk.sources.get(l.source_id)?.name || '' : '',
          sub: l.sub_source_id ? lk.subSources.get(l.sub_source_id)?.name || '' : '',
          project: l.project_id ? lk.projects.get(l.project_id)?.name || '' : '',
          pre: userName(lk, l.presales_owner_id) || '', sales: userName(lk, l.sales_owner_id) || '',
          req: l.requirements, interest: l.property_interest, remarks: l.remarks,
          channel: l.channel === 'meta' ? 'Meta' : 'Manual',
          form: l.meta?.form_name || '', campaign: l.meta?.campaign_name || '', adset: l.meta?.adset_name || '', ad: l.meta?.ad_name || '',
          created: ist(l.created_at), updated: ist(l.updated_at),
        })),
      })
    } else if (ds === 'followups') {
      const docs = await c.followups.find({ ...inRange('due_at'), ...leadIdFilter }).sort({ due_at: 1 }).toArray()
      await ensureLeadNames(docs.map((d) => d.lead_id))
      sheets.push({
        name: 'Follow-ups',
        columns: [
          { header: 'Lead ID', key: 'code', width: 10 }, { header: 'Lead name', key: 'lead', width: 24 },
          { header: 'Due (IST)', key: 'due', width: 17 }, { header: 'Assigned to', key: 'to', width: 18 },
          { header: 'Status', key: 'status', width: 11 }, { header: 'Note', key: 'note', width: 34 },
          { header: 'Outcome', key: 'outcome', width: 30 }, { header: 'Completed (IST)', key: 'done', width: 17 },
          { header: 'Created (IST)', key: 'created', width: 17 },
        ],
        rows: docs.map((f) => ({
          code: leadNames.get(f.lead_id)?.code || f.lead_id, lead: leadNames.get(f.lead_id)?.name || '',
          due: ist(f.due_at), to: userName(lk, f.assigned_to) || '', status: f.status, note: f.note,
          outcome: f.outcome || '', done: ist(f.completed_at), created: ist(f.created_at),
        })),
      })
    } else if (ds === 'activities') {
      const docs = await c.activities.find({ ...inRange('created_at'), ...leadIdFilter }).sort({ created_at: 1 }).limit(100000).toArray()
      await ensureLeadNames(docs.map((d) => d.lead_id))
      sheets.push({
        name: 'Activity log',
        columns: [
          { header: 'When (IST)', key: 'at', width: 17 }, { header: 'Lead ID', key: 'code', width: 10 },
          { header: 'Lead name', key: 'lead', width: 24 }, { header: 'By', key: 'by', width: 18 },
          { header: 'Type', key: 'type', width: 11 }, { header: 'Action', key: 'title', width: 30 },
          { header: 'Detail', key: 'detail', width: 40 },
        ],
        rows: docs.map((a) => ({
          at: ist(a.created_at), code: leadNames.get(a.lead_id)?.code || a.lead_id, lead: leadNames.get(a.lead_id)?.name || '',
          by: a.user_name, type: a.type, title: a.title, detail: a.detail || '',
        })),
      })
    } else if (ds === 'sales') {
      const docs = await c.sales.find({ ...inRange('recorded_at'), ...leadIdFilter }).sort({ recorded_at: 1 }).toArray()
      await ensureLeadNames(docs.map((d) => d.lead_id))
      sheets.push({
        name: 'Sales',
        columns: [
          { header: 'Recorded (IST)', key: 'at', width: 17 }, { header: 'Lead ID', key: 'code', width: 10 },
          { header: 'Lead name', key: 'lead', width: 24 }, { header: 'Outcome', key: 'outcome', width: 9 },
          { header: 'Deal value (₹)', key: 'value', width: 15 }, { header: 'Sales owner', key: 'owner', width: 18 },
          { header: 'Recorded by', key: 'by', width: 18 }, { header: 'Notes', key: 'notes', width: 34 },
        ],
        rows: docs.map((s) => ({
          at: ist(s.recorded_at), code: leadNames.get(s.lead_id)?.code || s.lead_id, lead: leadNames.get(s.lead_id)?.name || '',
          outcome: s.outcome, value: s.deal_value, owner: userName(lk, s.sales_owner_id) || '', by: userName(lk, s.recorded_by) || '', notes: s.notes,
        })),
      })
    } else if (ds === 'employees') {
      const docs = await c.users.find({}, { projection: { password_hash: 0 } }).sort({ name: 1 }).toArray()
      sheets.push({
        name: 'Employees',
        columns: [
          { header: 'Name', key: 'name', width: 22 }, { header: 'Username', key: 'username', width: 26 },
          { header: 'Role', key: 'role', width: 18 }, { header: 'Pipeline', key: 'pipeline', width: 18 },
          { header: 'Email', key: 'email', width: 26 }, { header: 'Phone', key: 'phone', width: 14 },
          { header: 'Active', key: 'active', width: 8 }, { header: 'Last login (IST)', key: 'login', width: 17 },
          { header: 'Created (IST)', key: 'created', width: 17 },
        ],
        rows: docs.map((u) => ({
          name: u.name, username: u.username, role: ROLE_LABELS[u.role], pipeline: lk.pipelines.get(u.pipeline_id)?.name || '',
          email: u.email, phone: u.phone, active: u.active ? 'Yes' : 'No', login: ist(u.last_login_at), created: ist(u.created_at),
        })),
      })
    }
  }
  return sheets
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v)
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function registerExportRoutes(r: Router) {
  r.get('/admin/export/preview', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const q = new URLSearchParams(ctx.query)
    q.set('format', 'xlsx')
    q.set('datasets', DATASETS.join(','))
    const p = parseParams(q)
    const c = await cols()
    const inRange = (field: string) => (p.range ? { [field]: { $gte: p.range.start, $lt: p.range.end } } : {})
    const pipeFilter = p.pipelineId ? { pipeline_id: p.pipelineId } : {}
    const ids = p.pipelineId ? await c.leads.find(pipeFilter, { projection: { id: 1 } }).map((l) => l.id).toArray() : null
    const lf = ids ? { lead_id: { $in: ids } } : {}
    const [leads, followups, activities, sales, employees] = await Promise.all([
      c.leads.countDocuments({ ...inRange('created_at'), ...pipeFilter }),
      c.followups.countDocuments({ ...inRange('due_at'), ...lf }),
      c.activities.countDocuments({ ...inRange('created_at'), ...lf }),
      c.sales.countDocuments({ ...inRange('recorded_at'), ...lf }),
      c.users.countDocuments({}),
    ])
    return json({ counts: { leads, followups, activities, sales, employees } })
  })

  r.get('/admin/export', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const p = parseParams(ctx.query)
    const sheets = await buildSheets(p)
    const label = p.from ? (p.from === p.to ? p.from : `${p.from}_to_${p.to}`) : 'all-time'
    await audit(ctx, me, 'data.exported', null, `${p.datasets.join(',')} · ${label} · ${p.format}`)

    if (p.format === 'csv') {
      const s = sheets[0]
      const lines = [s.columns.map((col) => csvCell(col.header)).join(',')]
      for (const row of s.rows) lines.push(s.columns.map((col) => csvCell(row[col.key])).join(','))
      const body = '\uFEFF' + lines.join('\r\n')
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="malhar-crm-${s.name.toLowerCase().replace(/\s+/g, '-')}-${label}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }

    const wb = new ExcelJS.Workbook()
    wb.creator = 'MALHAR REALTY CRM'
    wb.created = new Date()
    const summary = wb.addWorksheet('Summary')
    summary.columns = [{ header: 'MALHAR REALTY CRM — Data export', key: 'a', width: 34 }, { header: '', key: 'b', width: 40 }]
    summary.getRow(1).font = { bold: true, size: 13, color: { argb: 'FF157A6B' } }
    summary.addRow({ a: 'Period', b: p.from ? `${p.from} to ${p.to} (IST)` : 'All time' })
    summary.addRow({ a: 'Exported by', b: me.name })
    summary.addRow({ a: 'Exported at (IST)', b: new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ') })
    for (const s of sheets) summary.addRow({ a: `${s.name} rows`, b: s.rows.length })

    for (const s of sheets) {
      const ws = wb.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: 1 }] })
      ws.columns = s.columns
      ws.addRows(s.rows)
      const header = ws.getRow(1)
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF157A6B' } }
      header.alignment = { vertical: 'middle' }
      if (s.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } }
    }
    const buf = await wb.xlsx.writeBuffer()
    return new Response(buf as ArrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="malhar-crm-export-${label}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    })
  })
}
