import fs from 'node:fs'
import path from 'node:path'
import seedData from './seed.json'

export interface UserRecord {
  id: number
  name: string
  username: string
  email: string
  phone: string
  role: 'admin' | 'presales' | 'sales'
  active: number
  pipeline_id: number
  pipeline_name: string
  pipeline_code?: string
  pipeline_color?: string
  last_login_at?: string | null
  created_at?: string
  presales_leads?: number
  sales_leads?: number
  password?: string
}

export interface LeadDetailRecord {
  lead: Record<string, any>
  followups: Record<string, any>[]
  activities: Record<string, any>[]
  can?: Record<string, boolean>
}

export interface DbState {
  meta: {
    pipelines: Record<string, any>[]
    employees: Record<string, any>[]
    sources: Record<string, any>[]
    sub_sources: Record<string, any>[]
    projects: Record<string, any>[]
    role_labels: Record<string, string>
  }
  employees: UserRecord[]
  sources: Record<string, any>[]
  pipelines: Record<string, any>[]
  leadDetails: LeadDetailRecord[]
  followups: Record<string, any>[]
  sales: Record<string, any>[]
  nextIds: {
    lead: number
    leadCode: number
    followup: number
    activity: number
    sale: number
    employee: number
    source: number
    subSource: number
    project: number
    pipeline: number
  }
}

const DATA_DIR = path.join(process.cwd(), '.data')
const DB_PATH = path.join(DATA_DIR, 'db.json')

const ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: [
    'employees.manage',
    'followups.manage',
    'leads.assign',
    'leads.create',
    'leads.edit',
    'leads.reveal_mobile',
    'leads.view_all',
    'pipelines.manage',
    'projects.manage',
    'remarks.add',
    'reports.view_all',
    'sales.record',
    'sources.manage',
    'status.update',
  ],
  presales: [
    'followups.manage',
    'leads.create',
    'leads.edit',
    'leads.reveal_mobile',
    'remarks.add',
    'status.update',
  ],
  sales: [
    'followups.manage',
    'leads.reveal_mobile',
    'leads.view_all',
    'remarks.add',
    'sales.record',
    'status.update',
  ],
}

const AVATAR_COLORS = ['#2f3fd4', '#0f9d55', '#f07c1f', '#9333ea', '#0284c7', '#e11d48', '#0d9488']

function createInitialDb(): DbState {
  const s = structuredClone(seedData) as any
  const maxLeadId = Math.max(25000, ...s.leadDetails.map((d: any) => Number(d.lead.id) || 0))
  const maxLeadCode = Math.max(25000, ...s.leadDetails.map((d: any) => Number(d.lead.lead_code) || 0))
  const maxFuId = Math.max(100, ...s.followups.map((f: any) => Number(f.id) || 0))
  const maxSaleId = Math.max(50, ...s.sales.map((x: any) => Number(x.id) || 0))
  const maxEmpId = Math.max(10, ...s.employees.map((e: any) => Number(e.id) || 0))
  const maxSrcId = Math.max(10, ...s.sources.map((x: any) => Number(x.id) || 0))
  const maxSubId = Math.max(20, ...s.meta.sub_sources.map((x: any) => Number(x.id) || 0))
  const maxProjId = Math.max(10, ...s.meta.projects.map((x: any) => Number(x.id) || 0))
  const maxPipeId = Math.max(5, ...s.pipelines.map((x: any) => Number(x.id) || 0))

  // Ensure every lead has pipeline_id = 1 if missing
  for (const d of s.leadDetails) {
    if (!d.lead.pipeline_id) d.lead.pipeline_id = 1
  }

  return {
    meta: s.meta,
    employees: s.employees,
    sources: s.sources,
    pipelines: s.pipelines,
    leadDetails: s.leadDetails,
    followups: s.followups,
    sales: s.sales,
    nextIds: {
      lead: maxLeadId + 1,
      leadCode: maxLeadCode + 1,
      followup: maxFuId + 1,
      activity: 1000,
      sale: maxSaleId + 1,
      employee: maxEmpId + 1,
      source: maxSrcId + 1,
      subSource: maxSubId + 1,
      project: maxProjId + 1,
      pipeline: maxPipeId + 1,
    },
  }
}

let memoryDb: DbState | null = null

export function getDb(): DbState {
  if (memoryDb) return memoryDb
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8')
      memoryDb = JSON.parse(raw) as DbState
      return memoryDb
    }
  } catch {
    // fallback to seed
  }
  memoryDb = createInitialDb()
  saveDb()
  return memoryDb
}

export function saveDb() {
  if (!memoryDb) return
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(DB_PATH, JSON.stringify(memoryDb))
  } catch {
    // ignore read-only fs
  }
}

export function nowSql(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19)
}

export function maskMobile(mobile: string): string {
  const digits = String(mobile || '').replace(/\D/g, '')
  if (digits.length <= 2) return 'XXXXXXXX' + digits
  return 'X'.repeat(Math.max(0, digits.length - 2)) + digits.slice(-2)
}

export function getPermissions(role: string): string[] {
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.presales
}

export function makeToken(user: UserRecord): string {
  return Buffer.from(JSON.stringify({ id: user.id, username: user.username, role: user.role })).toString('base64url')
}

export function getUserFromRequest(req: Request): UserRecord | null {
  const auth = req.headers.get('authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) return null
  const db = getDb()
  try {
    const decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
    const emp = db.employees.find((e) => e.id === decoded.id && e.active !== 0)
    if (emp) return emp
  } catch {
    // fallback for legacy token
  }
  return null
}

export function formatSessionUser(emp: UserRecord, db: DbState) {
  const pipe = db.pipelines.find((p) => p.id === (emp.pipeline_id || 1)) || db.pipelines[0]
  return {
    id: emp.id,
    name: emp.name,
    username: emp.username,
    email: emp.email,
    phone: emp.phone,
    role: emp.role,
    pipeline_id: pipe ? pipe.id : 1,
    pipeline_name: pipe ? pipe.name : 'Presales Pipeline',
    pipeline_code: pipe ? pipe.code : '55',
    pipeline_color: pipe ? pipe.color : '#2f3fd4',
  }
}

export function syncLeadCounts(db: DbState) {
  for (const emp of db.employees) {
    emp.presales_leads = db.leadDetails.filter((d) => d.lead.presales_owner_id === emp.id).length
    emp.sales_leads = db.leadDetails.filter((d) => d.lead.sales_owner_id === emp.id).length
  }
  for (const pipe of db.pipelines) {
    pipe.lead_count = db.leadDetails.filter((d) => (d.lead.pipeline_id || 1) === pipe.id).length
  }
  for (const src of db.sources) {
    src.lead_count = db.leadDetails.filter((d) => d.lead.source_id === src.id).length
    if (Array.isArray(src.sub_sources)) {
      for (const sub of src.sub_sources) {
        sub.lead_count = db.leadDetails.filter((d) => d.lead.sub_source_id === sub.id).length
      }
    }
  }
}

export function pickAvatarColor(seed: string | number): string {
  const n = String(seed).split('').reduce((a, c) => a + c.charCodeAt(0), 0)
  return AVATAR_COLORS[n % AVATAR_COLORS.length]
}

export function computeFollowupBuckets(followups: Record<string, any>[]) {
  const todayStr = new Date().toISOString().slice(0, 10)
  let today = 0
  let upcoming = 0
  let overdue = 0

  const enriched: Record<string, any>[] = followups.map((f) => {
    const dueDate = String(f.due_at || '').slice(0, 10)
    const isPending = f.status === 'pending'
    const isToday = isPending && dueDate === todayStr
    const isOverdue = isPending && dueDate < todayStr
    const isUpcoming = isPending && dueDate > todayStr
    if (isToday) today++
    else if (isOverdue) overdue++
    else if (isUpcoming) upcoming++

    return {
      ...f,
      due_local: String(f.due_at || '').replace(' ', 'T').slice(0, 16),
      is_overdue: isOverdue,
      is_today: isToday,
    }
  })

  return {
    enriched,
    counts: { today, upcoming, overdue },
    today: todayStr,
  }
}
