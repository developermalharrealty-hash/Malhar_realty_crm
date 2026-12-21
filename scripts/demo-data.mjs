// ===========================================================================
// MALHAR REALTY CRM — demo data
//
//   DEMO_PASSWORD=xxxx node --env-file=.env.local scripts/demo-data.mjs seed    # add demo data
//   node --env-file=.env.local scripts/demo-data.mjs clear   # remove ALL demo data
//
// Every document created here carries `demo: true`, so `clear` removes exactly
// the demo records and never touches real leads or employees.
// ===========================================================================
import { MongoClient } from 'mongodb'
import bcrypt from 'bcryptjs'

const MODE = process.argv[2]
if (!['seed', 'clear'].includes(MODE)) {
  console.log('Usage: node --env-file=.env.local scripts/demo-data.mjs seed|clear')
  process.exit(1)
}
if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI missing — run with --env-file=.env.local')
  process.exit(1)
}

const client = new MongoClient(process.env.MONGODB_URI)
await client.connect()
const db = client.db(process.env.MONGODB_DB || 'malhar_crm')
const COLS = ['users', 'leads', 'followups', 'activities', 'sales', 'notifications', 'audit_logs', 'meta_events']

async function clear() {
  for (const c of COLS) {
    const r = await db.collection(c).deleteMany({ demo: true })
    console.log(`  removed ${String(r.deletedCount).padStart(4)} demo ${c}`)
  }
}

if (MODE === 'clear') {
  await clear()
  await client.close()
  console.log('Demo data removed.')
  process.exit(0)
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
let seed = 20261222
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = (a) => a[Math.floor(rand() * a.length)]
const int = (a, b) => a + Math.floor(rand() * (b - a + 1))
const chance = (p) => rand() < p
const IST = 330 * 60 * 1000
const toSql = (d) => d.toISOString().replace('T', ' ').slice(0, 19)
/** UTC sql for an IST day offset (negative = past) at a given IST hour/min */
function istAt(dayOffset, hh, mm = 0) {
  const nowIst = new Date(Date.now() + IST)
  const base = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) + dayOffset * 86400000
  return toSql(new Date(base + (hh * 60 + mm) * 60000 - IST))
}
const ms = (sql) => Date.parse(sql.replace(' ', 'T') + 'Z')
const plusMin = (sql, min) => toSql(new Date(ms(sql) + min * 60000))
const nowSql = toSql(new Date())
const NOW = Date.now()
/** Never later than a few minutes ago. */
const past = (sql, slackMin = 3) => (ms(sql) > NOW - slackMin * 60000 ? toSql(new Date(NOW - slackMin * 60000)) : sql)
/** Move forward by up to `min` minutes, but always stay between `sql` and now. */
const step = (sql, min) => toSql(new Date(ms(sql) + Math.min(min * 60000, Math.max(0, (NOW - ms(sql)) * 0.35))))

async function nextId(name) {
  const r = await db.collection('counters').findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
  return r.seq
}

const AVATARS = ['#157a6b', '#0f9d55', '#f07c1f', '#9333ea', '#0284c7', '#e11d48', '#0d9488', '#7c3aed']
const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Rohan', 'Sneha', 'Priya', 'Ananya', 'Kunal', 'Neha', 'Siddharth', 'Pooja', 'Rahul', 'Meera', 'Amit', 'Kavya', 'Nikhil', 'Isha', 'Varun', 'Tanvi', 'Harsh', 'Shruti', 'Omkar', 'Gauri', 'Yash', 'Ritika', 'Sachin', 'Aditi', 'Manish', 'Swati', 'Pranav', 'Rutuja', 'Akash', 'Divya', 'Tejas', 'Payal', 'Saurabh', 'Mrunal', 'Chinmay', 'Komal', 'Abhishek']
const LAST = ['Kulkarni', 'Deshpande', 'Patil', 'Joshi', 'Sharma', 'Mehta', 'Shinde', 'Pawar', 'Gupta', 'Jadhav', 'Bhosale', 'Agarwal', 'Iyer', 'Nair', 'Chavan', 'Gokhale', 'Kale', 'More', 'Rao', 'Singh', 'Verma', 'Thakur', 'Desai', 'Naik']
const REQS = ['2BHK, ready possession, budget 65–75L', '3BHK with balcony, east facing', '2BHK under construction, budget 55L', '3BHK premium, near school', '1BHK for investment, rental yield', '2.5BHK, parking x2', '4BHK duplex, budget 1.8Cr', '2BHK near IT park, loan required', '3BHK, high floor, club house']
const REMARKS = ['Interested, wants site visit on weekend', 'Asked for brochure and price sheet', 'Comparing with nearby project', 'Will discuss with family', 'Needs home loan assistance', 'Visited site, liked the sample flat', 'Budget slightly lower, negotiate', 'Call back after Diwali', 'Shared floor plans on WhatsApp', 'Wants corner flat only']
const FU_NOTES = ['Call to confirm site visit slot', 'Share revised cost sheet', 'Follow up on loan eligibility', 'Discuss payment plan', 'Remind about offer ending this week', 'Check feedback after site visit', 'Send brochure and video walkthrough', 'Negotiate final price']
const OUTCOMES = ['Spoke, visit fixed for Sunday', 'Not reachable, will retry', 'Shared cost sheet, positive', 'Customer asked for more time', 'Visited site, shortlisted 2 units', 'Discussed loan, documents pending']
const CAMPAIGNS = ['Tiara Launch Dec', 'Aqua 2BHK Offer', 'Millennium Ready Flats', 'Serene Festive Campaign']

// ---------------------------------------------------------------------------
// seed
// ---------------------------------------------------------------------------
if (await db.collection('leads').countDocuments({ demo: true })) {
  console.log('Existing demo data found — replacing it.')
  await clear()
}

const admin = await db.collection('users').findOne({ role: 'admin' }, { sort: { id: 1 } })
if (!admin) {
  console.error('No admin user found. Start the app once so it creates the administrator.')
  process.exit(1)
}
const pipelines = await db.collection('pipelines').find({ active: true }).sort({ id: 1 }).toArray()
const sources = await db.collection('sources').find({ active: true }).toArray()
const subs = await db.collection('sub_sources').find({ active: true }).toArray()
const projects = await db.collection('projects').find({ active: true }).toArray()
const metaSource = sources.find((s) => s.system_key === 'meta')
const metaSub = subs.find((s) => s.system_key === 'meta_lead_form')
const P1 = pipelines[0].id
const P2 = (pipelines[1] || pipelines[0]).id

// ----- employees -------------------------------------------------------------
console.log('Creating demo employees…')
// Never hard-code: pass DEMO_PASSWORD, or a random one is generated and printed once.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo' + Math.random().toString(36).slice(2, 8) + Math.floor(Math.random() * 90 + 10)
if (!/[A-Za-z]/.test(DEMO_PASSWORD) || !/\d/.test(DEMO_PASSWORD) || DEMO_PASSWORD.length < 8) {
  console.error('DEMO_PASSWORD must be 8+ characters with letters and numbers')
  process.exit(1)
}
const hash = await bcrypt.hash(DEMO_PASSWORD, 10)
const staffDefs = [
  { name: 'Ayush Sharma', username: 'ayush', role: 'presales', pipeline_id: P1, phone: '9822011224' },
  { name: 'Karan Gujral', username: 'karan', role: 'presales', pipeline_id: P1, phone: '9822011226' },
  { name: 'Nidhi Naik', username: 'nidhi', role: 'presales', pipeline_id: P1, phone: '9822011227' },
  { name: 'Sakshi Pawar', username: 'sakshi', role: 'presales', pipeline_id: P2, phone: '9822011228' },
  { name: 'Rohan Mehta', username: 'rohan', role: 'sales', pipeline_id: P1, phone: '9822011225' },
  { name: 'Pratik Desai', username: 'pratik', role: 'sales', pipeline_id: P2, phone: '9822011229' },
  { name: 'Old Employee', username: 'former', role: 'presales', pipeline_id: P1, phone: '9822011230', active: false },
]
const staff = []
for (const s of staffDefs) {
  const existing = await db.collection('users').findOne({ username_lc: s.username })
  if (existing && !existing.demo) {
    console.log(`  skip ${s.username} (a real user already has this username)`)
    continue
  }
  const id = await nextId('user')
  const doc = {
    id, name: s.name, username: s.username, username_lc: s.username, email: `${s.username}@malharrealty.com`, phone: s.phone,
    role: s.role, active: s.active !== false, pipeline_id: s.pipeline_id, password_hash: hash, token_version: 0,
    last_login_at: s.active === false ? istAt(-40, 11) : past(istAt(-int(0, 3), int(9, 18), int(0, 59)), int(20, 300)),
    created_at: istAt(-int(90, 120), 10), updated_at: nowSql, created_by: admin.id, demo: true,
  }
  await db.collection('users').insertOne(doc)
  staff.push(doc)
}
const presales = staff.filter((s) => s.role === 'presales' && s.active)
const sales = staff.filter((s) => s.role === 'sales')
const byId = new Map([[admin.id, admin], ...staff.map((s) => [s.id, s])])

// ----- leads ----------------------------------------------------------------
console.log('Creating demo leads, follow-ups, activities, sales…')
const leads = []
const followups = []
const activities = []
const salesDocs = []
const usedMobiles = new Set()
const act = (lead, user, type, title, detail, at, meta = null) =>
  activities.push({ lead_id: lead.id, user_id: user ? user.id : null, user_name: user ? user.name : 'System', type, title, detail, meta: meta ? JSON.stringify(meta) : null, created_at: at, demo: true })

const N = 140
for (let i = 0; i < N; i++) {
  // more leads in recent days
  const daysAgo = Math.floor(Math.pow(rand(), 1.8) * 75)
  const created = past(istAt(-daysAgo, int(9, 20), int(0, 59)), int(15, 900))
  const isMeta = metaSource && chance(0.35)
  const pipelineId = chance(0.8) ? P1 : P2
  const poolPre = presales.filter((p) => p.pipeline_id === pipelineId)
  const owner = pick(poolPre.length ? poolPre : presales)
  const src = isMeta ? metaSource : pick(sources.filter((s) => s.system_key !== 'meta'))
  const srcSubs = subs.filter((s) => s.source_id === src.id)
  const sub = isMeta ? metaSub : srcSubs.length && chance(0.85) ? pick(srcSubs) : null
  const project = chance(0.9) ? pick(projects) : null
  const ageFactor = daysAgo / 75
  const status =
    daysAgo <= 1 ? (chance(0.8) ? 'New' : 'Warm')
      : pick(ageFactor > 0.4 ? ['Warm', 'Cold', 'Win', 'Lost', 'Win', 'Cold', 'Warm'] : ['New', 'Warm', 'Warm', 'Cold', 'New', 'Win', 'Lost'])
  let mobile
  do mobile = String(pick([98, 97, 96, 95, 93, 90, 88, 87, 70, 80])) + String(int(10000000, 99999999))
  while (usedMobiles.has(mobile))
  usedMobiles.add(mobile)
  const name = `${pick(FIRST)} ${pick(LAST)}`
  const id = await nextId('lead')
  const salesOwner = ['Warm', 'Win', 'Lost'].includes(status) && chance(0.75) ? pick(sales.filter((s) => s.pipeline_id === pipelineId).length ? sales.filter((s) => s.pipeline_id === pipelineId) : sales) : null
  const lead = {
    id, lead_code: String(id), name,
    email: chance(0.6) ? `${name.split(' ')[0].toLowerCase()}.${name.split(' ')[1].toLowerCase()}${int(1, 99)}@gmail.com` : '',
    mobile, mobile_norm: mobile, status, avatar_color: AVATARS[id % AVATARS.length],
    source_id: src.id, sub_source_id: sub ? sub.id : null, project_id: project ? project.id : null,
    presales_owner_id: owner.id, sales_owner_id: salesOwner ? salesOwner.id : null,
    requirements: pick(REQS), property_interest: project ? `${project.name}${project.location ? ', ' + project.location : ''}` : '',
    remarks: status === 'New' ? '' : pick(REMARKS), pipeline_id: pipelineId, channel: isMeta ? 'meta' : 'manual',
    meta: isMeta
      ? {
          leadgen_id: `demo-${id}`, page_id: 'demo-page', form_id: 'demo-form-1', form_name: pick(['Tiara Enquiry Form', 'Aqua Site Visit Form', 'Price List Request']),
          ad_id: null, ad_name: pick(['2BHK Carousel', 'Video Walkthrough', 'Festive Offer Static']), adset_name: pick(['Pune 25–45', 'Hinjewadi IT', 'Lookalike 1%']),
          campaign_name: pick(CAMPAIGNS), platform: pick(['fb', 'ig']), meta_created_time: created,
          field_data: [
            { name: 'full_name', values: [name] },
            { name: 'phone_number', values: ['+91' + mobile] },
            { name: 'budget', values: [pick(['50L – 70L', '70L – 1Cr', '1Cr+'])] },
            { name: 'preferred_configuration', values: [pick(['1BHK', '2BHK', '3BHK'])] },
          ],
        }
      : null,
    created_by: isMeta ? null : owner.id, created_at: created, updated_at: created, demo: true,
  }
  leads.push(lead)

  // timeline
  let t = created
  act(lead, isMeta ? null : owner, isMeta ? 'Integration' : 'General', isMeta ? 'Lead received from Meta Lead Ads' : 'Lead created', isMeta ? `Form: ${lead.meta.form_name}` : null, t)
  if (lead.sales_owner_id) {
    t = step(t, int(60, 2000))
    act(lead, admin, 'General', 'Lead assignment updated', `Sales: Unassigned → ${byId.get(lead.sales_owner_id).name}`, t)
  }
  if (status !== 'New') {
    t = step(t, int(30, 600))
    act(lead, owner, 'Call', 'Call logged', 'Outgoing call · connected', t)
    t = step(t, 2)
    act(lead, owner, 'Remark', 'Remark added', lead.remarks, t)
    // past completed follow-ups
    const doneCount = int(0, 2)
    for (let k = 0; k < doneCount; k++) {
      const due = plusMin(t, int(600, 3000))
      if (ms(due) > NOW - 3 * 3600000) break
      const outcome = pick(OUTCOMES)
      const doneAt = past(plusMin(due, int(5, 90)))
      followups.push({ lead_id: id, assigned_to: owner.id, due_at: due, note: pick(FU_NOTES), status: 'done', outcome, completed_at: doneAt, reminded_at: due, created_by: owner.id, created_at: t, demo: true })
      act(lead, owner, 'Followup', 'Follow-up scheduled', null, t)
      act(lead, owner, 'Followup', 'Follow-up completed', outcome, doneAt)
      t = doneAt
    }
    const stageAt = step(t, int(5, 120))
    act(lead, status === 'Win' || status === 'Lost' ? (salesOwner || owner) : owner, 'General', `Stage changed to ${status}`, pick([null, 'Updated after call', 'Customer feedback']), stageAt, { from: 'New', to: status })
    lead.updated_at = stageAt
  }
  if (status === 'Win' || status === 'Lost') {
    const at = lead.updated_at
    salesDocs.push({
      lead_id: id, outcome: status === 'Win' ? 'Won' : 'Lost',
      deal_value: status === 'Win' ? int(45, 180) * 100000 : 0,
      notes: status === 'Win' ? pick(['Booking amount received', 'Agreement signed', 'Token paid, loan in process']) : pick(['Bought elsewhere', 'Budget mismatch', 'Plan postponed']),
      sales_owner_id: lead.sales_owner_id, recorded_by: (lead.sales_owner_id && byId.get(lead.sales_owner_id).id) || admin.id, recorded_at: at, demo: true,
    })
  }
  // pending follow-up for open leads: overdue / today / upcoming
  if (['New', 'Warm', 'Cold'].includes(status) && chance(0.75)) {
    const bucket = pick(['overdue', 'today', 'today', 'upcoming', 'upcoming', 'upcoming'])
    const due = bucket === 'overdue' && daysAgo >= 2 ? istAt(-int(1, Math.min(4, daysAgo - 1)), int(10, 18), pick([0, 30]))
      : bucket === 'overdue' ? istAt(int(1, 3), int(10, 18), 0)
      : bucket === 'today' ? istAt(0, int(10, 19), pick([0, 15, 30, 45]))
      : istAt(int(1, 9), int(10, 18), pick([0, 30]))
    // an overdue follow-up must have been scheduled before it fell due
    const schedAt = bucket === 'overdue' && ms(lead.updated_at) > ms(due) ? plusMin(due, -int(120, 1440)) : step(lead.updated_at, int(1, 30))
    followups.push({ lead_id: id, assigned_to: owner.id, due_at: due, note: pick(FU_NOTES), status: 'pending', outcome: null, completed_at: null, reminded_at: bucket === 'overdue' ? due : null, created_by: owner.id, created_at: schedAt, demo: true })
    act(lead, owner, 'Followup', 'Follow-up scheduled', null, schedAt, { due_at: due })
  }
}

for (const f of followups) f.id = await nextId('followup')
for (const a of activities) a.id = await nextId('activity')
for (const s of salesDocs) s.id = await nextId('sale')
await db.collection('leads').insertMany(leads)
await db.collection('followups').insertMany(followups)
await db.collection('activities').insertMany(activities)
if (salesDocs.length) await db.collection('sales').insertMany(salesDocs)

// ----- notifications ----------------------------------------------------------
console.log('Creating demo notifications, audit log, Meta events…')
const recentLeads = [...leads].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 12)
const notifs = []
for (const [i, l] of recentLeads.entries()) {
  const src = sources.find((s) => s.id === l.source_id)
  notifs.push({
    user_id: admin.id, type: l.channel === 'meta' ? 'meta_lead' : 'lead_new',
    title: `${l.channel === 'meta' ? 'Meta lead' : 'New lead'}: ${l.name}`,
    body: `#${l.lead_code} · ${src ? src.name : ''} · ${byId.get(l.presales_owner_id).name}`,
    url: `/#/lead/${l.id}`, lead_id: l.id, read_at: i > 4 ? l.created_at : null, created_at: l.created_at, createdAt: new Date(), demo: true,
  })
  notifs.push({
    user_id: l.presales_owner_id, type: 'lead_assigned', title: `New lead assigned: ${l.name}`, body: `#${l.lead_code} · ${src ? src.name : ''}`,
    url: `/#/lead/${l.id}`, lead_id: l.id, read_at: null, created_at: l.created_at, createdAt: new Date(), demo: true,
  })
}
const dueToday = followups.filter((f) => f.status === 'pending' && f.reminded_at).slice(0, 4)
for (const f of dueToday) {
  const l = leads.find((x) => x.id === f.lead_id)
  notifs.push({ user_id: f.assigned_to, type: 'followup_due', title: `Follow-up due: ${l.name}`, body: `#${l.lead_code} · ${f.note}`, url: `/#/lead/${l.id}`, lead_id: l.id, read_at: null, created_at: past(f.due_at), createdAt: new Date(), demo: true })
}
for (const n of notifs) n.id = await nextId('notification')
await db.collection('notifications').insertMany(notifs)

// ----- audit log ----------------------------------------------------------------
const audits = []
for (const s of staff) audits.push({ user_id: admin.id, user_name: admin.name, action: 'employee.created', target: `user:${s.id}`, detail: `${s.username} (${s.role})`, ip: '103.21.58.10', created_at: s.created_at, createdAt: new Date(), demo: true })
for (const s of staff.filter((x) => x.active)) audits.push({ user_id: s.id, user_name: s.name, action: 'auth.login', target: null, detail: null, ip: `49.36.${int(1, 250)}.${int(1, 250)}`, created_at: s.last_login_at, createdAt: new Date(), demo: true })
audits.push({ user_id: null, user_name: 'system', action: 'auth.login_failed', target: 'karan', detail: null, ip: '49.36.88.12', created_at: istAt(-1, 9, 12), createdAt: new Date(), demo: true })
audits.push({ user_id: admin.id, user_name: admin.name, action: 'data.exported', target: null, detail: 'leads,followups · 2026-11-01_to_2026-11-30 · xlsx', ip: '103.21.58.10', created_at: istAt(-2, 17, 40), createdAt: new Date(), demo: true })
await db.collection('audit_logs').insertMany(audits)

// ----- meta events (activity feed on Integrations) -----------------------------
const metaLeads = leads.filter((l) => l.channel === 'meta').sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10)
const events = metaLeads.map((l) => ({ received_at: l.created_at, createdAt: new Date(), kind: 'webhook', leadgen_id: l.meta.leadgen_id, form_id: l.meta.form_id, page_id: 'demo-page', status: 'created', lead_id: l.id, error: null, demo: true }))
if (events.length) await db.collection('meta_events').insertMany(events)

await client.close()
const count = (s) => leads.filter((l) => l.status === s).length
console.log(`
Demo data added:
  employees      ${staff.length}  (password for all: ${DEMO_PASSWORD})
  leads          ${leads.length}  (New ${count('New')} · Warm ${count('Warm')} · Cold ${count('Cold')} · Win ${count('Win')} · Lost ${count('Lost')}; ${leads.filter((l) => l.channel === 'meta').length} from Meta)
  follow-ups     ${followups.length}  (${followups.filter((f) => f.status === 'pending').length} pending)
  activities     ${activities.length}
  sales          ${salesDocs.length}
  notifications  ${notifs.length}
Remove later with: node --env-file=.env.local scripts/demo-data.mjs clear`)
