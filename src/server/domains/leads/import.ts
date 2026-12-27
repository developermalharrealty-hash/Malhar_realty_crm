// ===========================================================================
// Import leads from the client's own Excel (.xlsx) or CSV file.
// The same request is used twice: first as a check (nothing is saved), then
// with `commit: true`. Anything that does not fit a CRM field (unknown budget,
// extra columns…) is kept as a note on the lead, never dropped silently.
// ===========================================================================
import 'server-only'
import ExcelJS from 'exceljs'
import { audit, authenticate } from '../../core/auth'
import { Router, badRequest, forbidden, intId, isValidEmail, json, normaliseMobile, str } from '../../core/http'
import { normaliseClientDateTime, nowSql } from '../../core/time'
import { cols } from '../../db/mongo'
import { BUDGETS, CLOSED_STATUSES, CONFIGURATIONS, LEAD_STATUSES, type LeadStatus, type UserDoc } from '../../db/types'
import { loadLookups, userName, type Lookups } from '../catalog/lookups'
import { notifyAdmins, notifyUsers } from '../notifications/service'
import { saveImportedLeads, type ImportedLead } from './service'

const MAX_FILE = 8 * 1024 * 1024
const MAX_ROWS = 5000
const MAX_COLS = 60
const MAX_PROBLEMS = 500

// ---------------------------------------------------------------------------
// Reading the file
// ---------------------------------------------------------------------------
interface SheetRow { n: number; cells: string[] }
interface Sheet { name: string; rows: SheetRow[] }

function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return ''
    // Excel dates have no timezone: the UTC parts are what the user sees in the cell.
    const s = new Date(Math.round(v.getTime() / 1000) * 1000).toISOString()
    return s.slice(11, 19) === '00:00:00' ? s.slice(0, 10) : `${s.slice(0, 10)} ${s.slice(11, 16)}`
  }
  if (typeof v === 'object') {
    const o = v as any
    if (Array.isArray(o.richText)) return o.richText.map((r: any) => r.text || '').join('').trim()
    if ('result' in o) return cellText(o.result)
    if ('text' in o) return cellText(o.text)
    return ''
  }
  return String(v).replace(/\u00a0/g, ' ').trim()
}

function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

function parseDelimited(text: string): SheetRow[] {
  text = text.replace(/^\ufeff/, '')
  // Excel may write "sep=;" as the first line.
  const sep = /^sep=(.)\r?\n/i.exec(text)
  if (sep) text = text.slice(sep[0].length)
  let delim = sep ? sep[1] : ''
  if (!delim) {
    const head = text.split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 5).join('\n').replace(/"[^"]*"/g, '')
    const count = (d: string) => head.split(d).length
    delim = [',', ';', '\t', '|'].reduce((a, b) => (count(b) > count(a) ? b : a))
  }
  const rows: SheetRow[] = []
  let cells: string[] = []
  let cur = ''
  let quoted = false
  let n = 1
  const endCell = () => { cells.push(cur.replace(/\u00a0/g, ' ').trim()); cur = '' }
  const endRow = () => { endCell(); rows.push({ n: n++, cells }); cells = [] }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cur += ch
      else if (text[i + 1] === '"') { cur += '"'; i++ }
      else quoted = false
    } else if (ch === '"' && !cur.trim()) { quoted = true; cur = '' }
    else if (ch === delim) endCell()
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else cur += ch
  }
  if (cur || cells.length) endRow()
  return rows
}

async function readFile(data: unknown): Promise<Sheet[]> {
  if (typeof data !== 'string' || !data) throw badRequest('Please choose an Excel or CSV file.')
  const buf = Buffer.from(data, 'base64')
  if (!buf.length) throw badRequest('This file is empty.')
  if (buf.length > MAX_FILE) throw badRequest('This file is too big (limit 8 MB). Please split it into smaller files.')
  let sheets: Sheet[]
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const wb = new ExcelJS.Workbook()
    try {
      await wb.xlsx.load(buf as any, { ignoreNodes: ['dataValidations', 'conditionalFormatting', 'drawing', 'legacyDrawing', 'picture', 'tableParts', 'extLst', 'autoFilter'] } as any)
    } catch {
      throw badRequest('This Excel file could not be read. If it has a password, remove it, or save the file as CSV and try again.')
    }
    sheets = wb.worksheets.map((ws) => {
      const rows: SheetRow[] = []
      ws.eachRow((row, n) => {
        const cells: string[] = []
        const last = Math.min(row.cellCount, MAX_COLS)
        for (let i = 1; i <= last; i++) cells.push(cellText(row.getCell(i).value))
        rows.push({ n, cells })
      })
      return { name: ws.name, rows }
    })
  } else if (buf.subarray(0, 4).toString('hex') === 'd0cf11e0') {
    throw badRequest('This is an old Excel file (.xls) or has a password. Open it in Excel, choose "Save As" → "Excel Workbook (.xlsx)" and import that file.')
  } else {
    const text = decodeText(buf)
    if (text.includes('\u0000') || /^\s*(<|%PDF)/.test(text)) throw badRequest('This is not an Excel or CSV file. Please save it as .xlsx or .csv and try again.')
    sheets = [{ name: 'CSV', rows: parseDelimited(text) }]
  }
  sheets = sheets
    .map((s) => ({ ...s, rows: s.rows.filter((r) => r.cells.some(Boolean)).map((r) => ({ n: r.n, cells: r.cells.slice(0, MAX_COLS) })) }))
    .filter((s) => s.rows.length)
  if (!sheets.length) throw badRequest('There are no leads in this file.')
  return sheets
}

// ---------------------------------------------------------------------------
// Which column is what
// ---------------------------------------------------------------------------
const FIELDS = [
  'name', 'mobile', 'email', 'status', 'source', 'project', 'owner', 'sales_owner', 'budget', 'configuration',
  'property_interest', 'requirements', 'remarks', 'created', 'note', 'skip',
] as const
type Field = (typeof FIELDS)[number]
/** Fields that can be filled from more than one column. */
const MULTI: Field[] = ['name', 'mobile', 'requirements', 'remarks', 'note', 'skip']

const headerKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const EXACT: Partial<Record<Field, string[]>> = {
  skip: ['id', 'lead id', 'lead code', 'sr', 'sr no', 's no', 'sno', 'srno', 'sl no', 'serial no', 'serial number', 'no', 'site visits', 'updated', 'updated ist', 'updated at', 'ad id', 'adset id', 'ad set id', 'campaign id', 'form id', 'is organic'],
  name: ['name', 'full name', 'fullname', 'first name', 'last name', 'surname', 'customer', 'client', 'lead', 'lead name', 'customer name', 'client name', 'contact name', 'contact person', 'person name', 'buyer name', 'party name', 'naam'],
  created: ['date', 'created', 'created ist', 'created at', 'created on', 'created time', 'created date', 'date created', 'lead date', 'enquiry date', 'inquiry date', 'received date', 'entry date', 'date added', 'added on', 'timestamp', 'date time', 'lead created'],
  source: ['source', 'lead source', 'platform', 'enquiry source', 'source name', 'came from'],
  owner: ['owner', 'presales owner', 'pre sales owner', 'assigned to', 'assigned', 'lead owner', 'owner name', 'employee', 'employee name', 'executive', 'telecaller', 'caller', 'presales', 'handled by', 'agent'],
  sales_owner: ['sales owner', 'sales person', 'salesperson', 'sales executive', 'sales manager'],
  status: ['status', 'lead status', 'stage', 'lead stage', 'call status', 'current status'],
  project: ['project', 'project name', 'project interest', 'site', 'site name', 'interested project'],
  configuration: ['configuration', 'config', 'bhk', 'flat type', 'unit type', 'typology', 'type'],
  property_interest: ['property interest', 'property', 'property type', 'interest', 'interested in', 'property project interest'],
  requirements: ['requirements', 'requirement', 'need', 'looking for'],
  remarks: ['remarks', 'remark', 'comment', 'comments', 'note', 'notes', 'feedback', 'message', 'description', 'initial remark'],
  note: ['campaign name', 'ad name', 'adset name', 'ad set name', 'form name', 'company name', 'form', 'campaign', 'came via'],
}

function guessField(header: string): Field | null {
  const k = headerKey(header)
  if (!k) return null
  for (const f of Object.keys(EXACT) as Field[]) if (EXACT[f]!.includes(k)) return f
  if (/\be ?mail\b|gmail/.test(k)) return 'email'
  if (/\b(status|date|time|day|verified)\b/.test(k)) return 'note'
  if (/\b(mobile|mob|phone|contact|whatsapp|whats app|cell|telephone|tel)\b/.test(k)) return 'mobile'
  if (/\bbudget\b/.test(k)) return 'budget'
  if (/\bbhk\b|configuration/.test(k)) return 'configuration'
  if (/\b(remark|remarks|comment|comments)\b/.test(k)) return 'remarks'
  if (/\brequirements?\b/.test(k)) return 'requirements'
  return null
}

const columnLetter = (i: number) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26))

interface Column { index: number; label: string; named: boolean; field: Field; sample: string }

function readColumns(sheet: Sheet): { columns: Column[]; rows: SheetRow[] } {
  // The heading is the row (near the top) where most columns are recognised.
  let head = -1
  let best = 0
  sheet.rows.slice(0, 15).forEach((r, i) => {
    if (r.cells.some((c) => readMobile(c).mobile)) return
    const found = new Set(r.cells.map(guessField).filter((f) => f && f !== 'skip' && f !== 'note'))
    const score = found.size + (found.has('mobile') ? 2 : 0)
    if (score > best) { best = score; head = i }
  })
  if (best < 2) head = -1
  const rows = sheet.rows.slice(head + 1)
  const headers = head >= 0 ? sheet.rows[head].cells : []
  const width = Math.max(headers.length, ...rows.slice(0, MAX_ROWS).map((r) => r.cells.length), 0)
  const probe = rows.slice(0, 100)
  const used = new Set<Field>()
  const columns: Column[] = []
  for (let i = 0; i < width; i++) {
    const label = str(headers[i], 80)
    let field: Field = guessField(label) || 'note'
    if (used.has(field) && !MULTI.includes(field)) field = 'note'
    used.add(field)
    columns.push({ index: i, label: label || `Column ${columnLetter(i)}`, named: !!label, field, sample: str(rows.find((r) => r.cells[i])?.cells[i], 60) })
  }
  // No usable heading: recognise the columns from what is inside them.
  if (!used.has('mobile')) {
    const hits = columns.map((c) => probe.filter((r) => readMobile(r.cells[c.index] || '').mobile).length)
    const max = Math.max(0, ...hits)
    if (max) columns[hits.indexOf(max)].field = 'mobile'
  }
  if (!used.has('name')) {
    const hits = columns.map((c) => (c.named || c.field !== 'note' ? 0 : probe.filter((r) => /^[\p{L}\p{M}][\p{L}\p{M} .']+$/u.test(r.cells[c.index] || '')).length))
    const max = Math.max(0, ...hits)
    if (max > probe.length / 2) columns[hits.indexOf(max)].field = 'name'
  }
  return { columns: columns.filter((c) => c.sample), rows }
}

// ---------------------------------------------------------------------------
// Reading single values
// ---------------------------------------------------------------------------
function readMobile(raw: string): { mobile: string; others: string[]; reason: string } {
  const text = String(raw || '').trim()
  if (!text) return { mobile: '', others: [], reason: 'No mobile number' }
  if (/^\d(\.\d+)?e\+?\d+$/i.test(text)) return { mobile: '', others: [], reason: 'Excel shortened this number. Format the column as Number and save again' }
  const good: string[] = []
  for (const part of text.split(/[\/,;|&\n]|\bor\b/i)) {
    const plus = /\+/.test(part)
    let d = part.replace(/\.0+$/, '').replace(/\D/g, '').replace(/^00/, '')
    if (/^0?910?[6-9]\d{9}$/.test(d)) d = d.slice(-10)
    d = normaliseMobile(d)
    // Indian mobiles, or a foreign number written with its + code.
    if (/^[6-9]\d{9}$/.test(d) || (plus && !part.includes('+91') && /^[1-9]\d{7,14}$/.test(d))) {
      if (!good.includes(d)) good.push(d)
    }
  }
  return good.length ? { mobile: good[0], others: good.slice(1), reason: '' } : { mobile: '', others: [], reason: 'Mobile number is not correct' }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** The lead's own date (India time, day first) as UTC, or null when unclear. */
function readDate(raw: string): string | null {
  const s = raw.trim()
  let out: string | null = null
  if (/^\d{4}-\d{2}-\d{2}T.*([zZ]|[+-]\d{2}:?\d{2})$/.test(s)) out = normaliseClientDateTime(s)
  else {
    let y = 0, m = 0, d = 0
    let x = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(s)
    if (x) [y, m, d] = [+x[1], +x[2], +x[3]]
    else if ((x = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})(?!\d)/.exec(s))) {
      ;[d, m, y] = [+x[1], +x[2], +x[3]]
      if (m > 12 && d <= 12) [d, m] = [m, d]
    } else if ((x = /^(\d{1,2})(?:st|nd|rd|th)?[-\/ ]+([a-z]{3})[a-z]*[-\/, ]+(\d{4}|\d{2})(?!\d)/i.exec(s))) {
      ;[d, m, y] = [+x[1], MONTHS.indexOf(x[2].toLowerCase()) + 1, +x[3]]
    } else if ((x = /^([a-z]{3})[a-z]*[ -]+(\d{1,2})(?:st|nd|rd|th)?[, -]+(\d{4})/i.exec(s))) {
      ;[m, d, y] = [MONTHS.indexOf(x[1].toLowerCase()) + 1, +x[2], +x[3]]
    }
    if (!x) return null
    if (y < 100) y += 2000
    const t = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?m?/i.exec(s.slice(x[0].length))
    let hh = t ? +t[1] : 0
    const mm = t ? +t[2] : 0
    if (t && t[3]) hh = (hh % 12) + (t[3].toLowerCase() === 'p' ? 12 : 0)
    const day = new Date(Date.UTC(y, m - 1, d))
    if (day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d || hh > 23 || mm > 59) return null
    const p = (n: number) => String(n).padStart(2, '0')
    out = normaliseClientDateTime(`${y}-${p(m)}-${p(d)}T${p(hh)}:${p(mm)}`)
  }
  return out && out > '2000-01-01' && out <= nowSql() ? out : null
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]/g, '')

const STATUS_WORDS: Record<string, LeadStatus> = {
  fresh: 'New', newlead: 'New', open: 'New', interested: 'Warm', hotlead: 'Hot', warmlead: 'Warm', coldlead: 'Cold',
  notpicked: 'Ringing', notanswered: 'Ringing', noanswer: 'Ringing', rnr: 'Ringing', switchedoff: 'Out of Service', switchoff: 'Out of Service',
  outofservice: 'Out of Service', notreachable: 'Out of Service', won: 'Win', booked: 'Win', notinterested: 'Not Searching',
}
const readStatus = (v: string) => LEAD_STATUSES.find((s) => squash(s) === squash(v)) || STATUS_WORDS[squash(v)] || null

function readBudget(v: string): string {
  const k = (s: string) => squash(s).replace(/(lakhs|lakh|lacs|lac|l)(?=\+|$|\d)/g, '').replace(/above|onwards|plus/g, '+')
  return BUDGETS.find((b) => k(b) === k(v.replace(/\bto\b|–|—/gi, '-'))) || ''
}

function readConfiguration(v: string): string {
  const k = squash(v).replace(/(flat|apartment|bedroom)s?$/, '')
  return CONFIGURATIONS.find((c) => squash(c).replace(/flat$/, '') === k || (/^\d$/.test(k) && squash(c) === k + 'bhk')) || ''
}

const SOURCE_WORDS: Record<string, string> = {
  fb: 'meta', facebook: 'meta', facebookads: 'meta', meta: 'meta', ig: 'instagram', insta: 'instagram', instagram: 'instagram', google: 'google',
  website: 'website', web: 'website', call: 'phone', phone: 'phone', incomingcall: 'phone', whatsapp: 'whatsapp', wa: 'whatsapp', youtube: 'youtube',
  reference: 'referral', referral: 'referral', referred: 'referral', walkin: 'walkin', broker: 'broker', cp: 'broker', channelpartner: 'broker',
  hoarding: 'hoarding', banner: 'hoarding', newspaper: 'newspaper', paper: 'newspaper',
}

function readers(lk: Lookups) {
  const byName = <T extends { name: string }>(list: T[], v: string) => list.find((x) => squash(x.name) === squash(v) && squash(v))
  const sources = [...lk.sources.values()].sort((a, b) => Number(b.active) - Number(a.active))
  const projects = [...lk.projects.values()]
  const users = [...lk.users.values()].filter((u) => u.active)
  return {
    source: (v: string) => (byName(sources, v) || sources.find((s) => s.active && s.icon === SOURCE_WORDS[squash(v)]))?.id || null,
    project: (v: string) => byName(projects, v)?.id || null,
    /** Full name, or a first name only one employee has. */
    user: (v: string, role: 'presales' | 'sales') => {
      const list = users.filter((u) => u.role === role || u.role === 'admin')
      const hit = byName(list, v)
      if (hit) return hit.id
      const first = list.filter((u) => squash(u.name.split(' ')[0]) === squash(v) && squash(v))
      return first.length === 1 ? first[0].id : null
    },
  }
}

// ---------------------------------------------------------------------------
// Rows → leads
// ---------------------------------------------------------------------------
interface Problem { row: number; name: string; mobile: string; kind: 'invalid' | 'repeated' | 'existing'; reason: string }

function buildLeads(rows: SheetRow[], columns: Column[], lk: Lookups, user: UserDoc) {
  const read = readers(lk)
  const admin = user.role === 'admin'
  const leads: ImportedLead[] = []
  const problems: Problem[] = []
  const seen = new Map<string, number>()
  /** Values the CRM has no match for, e.g. { Budget: 12 }. They become notes. */
  const kept: Record<string, number> = {}

  for (const r of rows) {
    const get = (f: Field) => columns.filter((c) => c.field === f).map((c) => r.cells[c.index] || '').filter(Boolean)
    const one = (f: Field) => get(f)[0] || ''
    const notes: string[] = []
    const keep = (label: string, value: string) => { notes.push(`${label}: ${value}`); kept[label] = (kept[label] || 0) + 1 }

    const name = str(get('name').join(' ').replace(/\s+/g, ' '), 120)
    const phones = get('mobile').map(readMobile)
    const phone = phones.find((p) => p.mobile)
    if (!phone) {
      problems.push({ row: r.n, name, mobile: str(one('mobile'), 40), kind: 'invalid', reason: phones[0]?.reason || 'No mobile number' })
      continue
    }
    const { mobile } = phone
    if (seen.has(mobile)) {
      problems.push({ row: r.n, name, mobile, kind: 'repeated', reason: `Same number as row ${seen.get(mobile)}` })
      continue
    }
    seen.set(mobile, r.n)
    const others = new Set(phones.flatMap((p) => [p.mobile, ...p.others]).filter((m) => m && m !== mobile))
    if (others.size) notes.push(`Other number: ${[...others].join(', ')}`)

    /** Use the matched value, or keep the original text as a note. */
    const match = <T>(f: Field, fallback: string, fn: (v: string) => T | null | ''): T | null => {
      const col = columns.find((c) => c.field === f)
      const v = one(f)
      if (!v) return null
      const label = col?.named ? col.label : fallback
      const hit = fn(v)
      if (!hit) keep(label, v)
      return hit || null
    }
    const status = match('status', 'Status', (v) => {
      const s = readStatus(v)
      return s === 'Win' && !admin ? null : s
    })
    // "RNR" becomes Ringing: keep the client's own word too.
    if (status && squash(status) !== squash(one('status'))) notes.push(`Status in file: ${one('status')}`)
    const owner = match('owner', 'Presales owner', (v) => (admin ? read.user(v, 'presales') : null))
    const salesOwner = match('sales_owner', 'Sales owner', (v) => (admin ? read.user(v, 'sales') : null))
    const created = match('created', 'Date', readDate)
    const email = match('email', 'Email', (v) => (isValidEmail(v) && v.length <= 160 ? v : null))
    const source = match('source', 'Source', read.source)
    const project = match('project', 'Project', read.project)
    const budget = match('budget', 'Budget', readBudget)
    const configuration = match('configuration', 'Configuration', readConfiguration)
    for (const c of columns) if (c.field === 'note' && r.cells[c.index]) notes.push(c.named ? `${c.label}: ${r.cells[c.index]}` : r.cells[c.index])

    leads.push({
      row: r.n,
      name: name.length >= 2 ? name : 'Name not given',
      mobile,
      email: email || '',
      status: status || 'New',
      source_id: source,
      project_id: project,
      presales_owner_id: admin ? owner : user.id,
      sales_owner_id: salesOwner,
      budget: budget || '',
      configuration: configuration || '',
      property_interest: str(one('property_interest'), 500),
      requirements: str([...get('requirements'), ...notes].join('\n'), 2000),
      remarks: str(get('remarks').join('\n'), 2000),
      created_at: created,
    })
  }
  return { leads, problems, kept }
}

// ---------------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------------
export function registerLeadImport(r: Router) {
  r.post('/leads/import', async (ctx) => {
    const user = await authenticate(ctx.req)
    if (user.role === 'sales') throw forbidden('Sales employees cannot import leads.')
    const b = ctx.body
    const admin = user.role === 'admin'
    const c = await cols()
    const lk = await loadLookups()

    const sheets = await readFile(b.data)
    const parsed = sheets.map((s) => ({ name: s.name, ...readColumns(s) }))
    const sheet = parsed.find((s) => s.name === b.sheet) || parsed.reduce((a, x) => (x.rows.length > a.rows.length ? x : a))
    if (sheet.rows.length > MAX_ROWS) throw badRequest(`This sheet has ${sheet.rows.length} rows. Please import up to ${MAX_ROWS} leads at a time.`)
    if (!sheet.rows.length) throw badRequest('There are no leads in this file.')

    // The user may correct which column is what: { "3": "remarks" }.
    const mapping = b.mapping && typeof b.mapping === 'object' ? b.mapping : {}
    for (const col of sheet.columns) if (FIELDS.includes(mapping[col.index])) col.field = mapping[col.index]

    const { leads, problems, kept } = buildLeads(sheet.rows, sheet.columns, lk, user)
    const existing = await c.leads
      .find({ mobile_norm: { $in: leads.map((l) => l.mobile) } }, { projection: { _id: 0, mobile_norm: 1, lead_code: 1 } })
      .toArray()
    const inCrm = new Map(existing.map((l) => [l.mobile_norm, l.lead_code]))
    const already = (l: ImportedLead, code?: string): Problem => ({ row: l.row, name: l.name, mobile: l.mobile, kind: 'existing', reason: `Already in CRM${code ? ` (#${code})` : ''}` })
    const ready = leads.filter((l) => !inCrm.has(l.mobile))
    for (const l of leads) if (inCrm.has(l.mobile)) problems.push(already(l, inCrm.get(l.mobile)))

    const report = () => {
      problems.sort((x, y) => x.row - y.row)
      const count = (k: Problem['kind']) => problems.filter((p) => p.kind === k).length
      return {
        rows: sheet.rows.length,
        counts: { invalid: count('invalid'), repeated: count('repeated'), existing: count('existing') },
        problems: problems.slice(0, MAX_PROBLEMS),
      }
    }
    const withoutSource = ready.filter((l) => !l.source_id).length

    if (!b.commit) {
      return json({
        ...report(),
        ready: ready.length,
        sheets: parsed.map((s) => ({ name: s.name, rows: s.rows.length })),
        sheet: sheet.name,
        columns: sheet.columns.map(({ index, label, field, sample }) => ({ index, label, field, sample })),
        kept,
        without_source: withoutSource,
        without_owner: ready.filter((l) => !l.presales_owner_id).length,
        sample: ready.slice(0, 5).map((l) => ({
          name: l.name, mobile: l.mobile, status: l.status, created_at: l.created_at,
          source: l.source_id ? lk.sources.get(l.source_id)?.name : null,
          project: l.project_id ? lk.projects.get(l.project_id)?.name : null,
        })),
      })
    }

    if (!ready.length) throw badRequest('There are no new leads to import in this file.')
    const sourceId = intId(b.source_id)
    if (withoutSource && !(sourceId && lk.sources.has(sourceId))) throw badRequest('Please choose where these leads came from.')
    const ownerId = admin ? intId(b.owner_id) : null
    if (ownerId) {
      const o = lk.users.get(ownerId)
      if (!o || !o.active || o.role === 'sales') throw badRequest('Please choose an active presales employee.')
    }
    for (const l of ready) {
      if (!l.source_id) l.source_id = sourceId
      if (!l.presales_owner_id && ownerId) l.presales_owner_id = ownerId
    }

    const fileName = str(b.file_name, 120) || 'file'
    const { created, skipped } = await saveImportedLeads(ready, user, fileName)
    for (const l of skipped) problems.push(already(l))

    const perOwner = new Map<number | null, number>()
    for (const l of created) perOwner.set(l.presales_owner_id, (perOwner.get(l.presales_owner_id) || 0) + 1)
    await audit(ctx, user, 'leads.import', fileName, `${created.length} imported, ${problems.length} skipped`)

    // One message per person, not one per lead. Never blocks the result.
    const s = (n: number) => `${n} lead${n === 1 ? '' : 's'}`
    void (async () => {
      const open = new Map<number, number>()
      for (const l of created) if (l.presales_owner_id && !CLOSED_STATUSES.includes(l.status)) open.set(l.presales_owner_id, (open.get(l.presales_owner_id) || 0) + 1)
      for (const [id, n] of open) if (id !== user.id) await notifyUsers([id], { type: 'lead_assigned', title: `${s(n)} assigned to you`, body: `Imported by ${user.name} · open Leads to start calling`, url: '/#/leads' })
      if (created.length) await notifyAdmins({ type: 'lead_new', title: `${s(created.length)} imported`, body: `${user.name} · ${fileName}`, url: '/#/leads' }, user.id)
    })()

    return json({
      ...report(),
      created: created.length,
      owners: [...perOwner].map(([id, n]) => ({ name: userName(lk, id) || 'Unassigned', count: n })),
    }, 201)
  })
}
