// ===========================================================================
// Bookings & brokerage (administrators only). A booking is a GST tax invoice
// for the brokerage earned on a sale — Vyapar-style: the company profile is
// saved once and pre-filled on every invoice, the client comes from the lead,
// and brokerage, CGST/SGST or IGST and totals are calculated automatically.
// ===========================================================================
import 'server-only'
import { audit, authenticate, requireRole } from '../../core/auth'
import { Router, badRequest, conflict, intId, isValidEmail, json, notFound, requireIntId, str } from '../../core/http'
import { isIsoDate, istDate, nowSql } from '../../core/time'
import { cols, nextId } from '../../db/mongo'
import type { BookingDoc, LeadDoc } from '../../db/types'
import { addActivity } from '../leads/service'

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

export const COMPANY_DEFAULTS = {
  name: 'Malhar Realty',
  tagline: 'Let Us Guide You Home',
  address: '',
  city: 'Pune',
  state: 'Maharashtra',
  state_code: '27',
  pincode: '',
  gstin: '',
  pan: '',
  rera_no: '',
  phone: '',
  email: '',
  website: '',
  bank_name: '',
  bank_account_name: '',
  bank_account_no: '',
  bank_ifsc: '',
  bank_branch: '',
  upi_id: '',
  invoice_prefix: 'MR',
  sac_code: '997222',
  default_gst_rate: 18,
  default_brokerage_percent: 2,
  terms: 'Payment due within 15 days of the invoice date.\nBrokerage is payable on registration of the agreement.\nSubject to Pune jurisdiction.',
  signatory: 'Authorised Signatory',
}
export type Company = typeof COMPANY_DEFAULTS

export async function getCompany(): Promise<Company> {
  const { settings } = await cols()
  const doc = await settings.findOne({ _id: 'company' })
  const { _id, ...rest } = (doc || {}) as any
  return { ...COMPANY_DEFAULTS, ...rest }
}

/** Indian financial year label for a YYYY-MM-DD date, e.g. 2026-27. */
function financialYear(date: string) {
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

async function nextInvoiceNo(prefix: string, date: string) {
  const fy = financialYear(date)
  const seq = await nextId(`invoice:${fy}`)
  return `${prefix || 'MR'}/${fy}/${String(seq).padStart(4, '0')}`
}

async function previewInvoiceNo(prefix: string, date: string) {
  const fy = financialYear(date)
  const { counters } = await cols()
  const cur = await counters.findOne({ _id: `invoice:${fy}` })
  return `${prefix || 'MR'}/${fy}/${String((cur?.seq || 0) + 1).padStart(4, '0')}`
}

/** Intra-state supply (same state) → CGST + SGST; otherwise IGST. */
function gstType(company: Company, client: { state: string; gstin: string }): 'intra' | 'inter' {
  const cs = (company.gstin || '').slice(0, 2) || company.state_code
  if (client.gstin && cs) return client.gstin.slice(0, 2) === cs ? 'intra' : 'inter'
  if (client.state && company.state) return client.state.trim().toLowerCase() === company.state.trim().toLowerCase() ? 'intra' : 'inter'
  return 'intra'
}

function compute(input: { agreement_value: number; brokerage_percent: number; brokerage_amount?: number | null; gst_rate: number; gst_type: 'intra' | 'inter'; amount_received: number }) {
  const agreement = Math.max(0, round2(input.agreement_value))
  const pct = Math.max(0, Math.min(100, Number(input.brokerage_percent) || 0))
  const brokerage = input.brokerage_amount != null && input.brokerage_amount > 0 ? round2(input.brokerage_amount) : round2((agreement * pct) / 100)
  const rate = [0, 5, 12, 18, 28].includes(Number(input.gst_rate)) ? Number(input.gst_rate) : 18
  const taxable = brokerage
  let cgst = 0, sgst = 0, igst = 0
  if (input.gst_type === 'intra') {
    cgst = round2((taxable * rate) / 200)
    sgst = cgst
  } else {
    igst = round2((taxable * rate) / 100)
  }
  const total = round2(taxable + cgst + sgst + igst)
  const received = Math.max(0, round2(input.amount_received))
  return { agreement_value: agreement, brokerage_percent: pct, brokerage_amount: brokerage, gst_rate: rate, taxable_value: taxable, cgst, sgst, igst, total, amount_received: received, balance: round2(total - received) }
}

function readClient(b: any) {
  const client = {
    name: str(b?.name, 120),
    mobile: str(b?.mobile, 20).replace(/[^\d+]/g, ''),
    email: str(b?.email, 160),
    address: str(b?.address, 400),
    company_name: str(b?.company_name, 160),
    gstin: str(b?.gstin, 15).toUpperCase(),
    state: str(b?.state, 60),
  }
  if (client.name.length < 2) throw badRequest('Client name is required.')
  if (client.email && !isValidEmail(client.email)) throw badRequest('Client email is not valid.')
  if (client.gstin && !GSTIN_RE.test(client.gstin)) throw badRequest('Client GSTIN is not valid (15 characters, e.g. 27ABCDE1234F1Z5).')
  return client
}

export function registerBookingRoutes(r: Router) {
  // ----- Company profile (pre-fills every invoice) ---------------------------
  r.get('/admin/company', async (ctx) => {
    requireRole(await authenticate(ctx.req), 'admin')
    return json({ company: await getCompany() })
  })

  r.put('/admin/company', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const b = ctx.body || {}
    const cur = await getCompany()
    const next: Record<string, any> = { ...cur }
    for (const k of Object.keys(COMPANY_DEFAULTS) as (keyof Company)[]) {
      if (b[k] === undefined) continue
      if (k === 'default_gst_rate') next[k] = [0, 5, 12, 18, 28].includes(Number(b[k])) ? Number(b[k]) : 18
      else if (k === 'default_brokerage_percent') next[k] = Math.max(0, Math.min(100, Number(b[k]) || 0))
      else next[k] = str(b[k], k === 'terms' || k === 'address' ? 1200 : 160)
    }
    next.gstin = String(next.gstin || '').toUpperCase()
    if (next.gstin && !GSTIN_RE.test(next.gstin)) throw badRequest('Company GSTIN is not valid (15 characters, e.g. 27ABCDE1234F1Z5).')
    if (next.gstin) next.state_code = next.gstin.slice(0, 2)
    if (next.bank_ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(next.bank_ifsc)) throw badRequest('IFSC code is not valid (e.g. HDFC0001234).')
    next.bank_ifsc = String(next.bank_ifsc || '').toUpperCase()
    next.invoice_prefix = String(next.invoice_prefix || 'MR').replace(/[^A-Za-z0-9-]/g, '').slice(0, 10) || 'MR'
    const { settings } = await cols()
    await settings.updateOne({ _id: 'company' }, { $set: { ...next, updated_at: nowSql() } }, { upsert: true })
    await audit(ctx, me, 'company.updated', 'settings:company')
    return json({ company: await getCompany() })
  })

  // ----- List + totals ---------------------------------------------------------
  r.get('/admin/bookings', async (ctx) => {
    requireRole(await authenticate(ctx.req), 'admin')
    const q = ctx.query
    const f: Record<string, any> = {}
    const from = q.get('date_from')
    const to = q.get('date_to')
    if (isIsoDate(from) || isIsoDate(to)) f.invoice_date = { $gte: isIsoDate(from) ? from : '2000-01-01', $lte: isIsoDate(to) ? to : '2999-12-31' }
    const status = q.get('status')
    if (status && ['Issued', 'Paid', 'Cancelled'].includes(status)) f.status = status
    const c = await cols()
    const list = await c.bookings.find(f, { projection: { _id: 0 } }).sort({ invoice_date: -1, id: -1 }).limit(500).toArray()
    const live = list.filter((b) => b.status !== 'Cancelled')
    const sum = (k: keyof BookingDoc) => round2(live.reduce((a, b) => a + (Number(b[k]) || 0), 0))
    return json({
      bookings: list,
      totals: {
        count: live.length,
        agreement_value: sum('agreement_value'),
        brokerage: sum('brokerage_amount'),
        gst: round2(sum('cgst') + sum('sgst') + sum('igst')),
        total: sum('total'),
        received: sum('amount_received'),
        balance: sum('balance'),
      },
    })
  })

  // ----- Pre-filled form for a new booking -----------------------------------
  r.get('/admin/bookings/new', async (ctx) => {
    requireRole(await authenticate(ctx.req), 'admin')
    const company = await getCompany()
    const today = istDate()
    const leadId = intId(ctx.query.get('lead_id'))
    const c = await cols()
    let client = { name: '', mobile: '', email: '', address: '', company_name: '', gstin: '', state: company.state }
    let project_id: number | null = null
    let project_name = ''
    let lead: Pick<LeadDoc, 'id' | 'name' | 'lead_code' | 'status'> | null = null
    if (leadId) {
      const l = await c.leads.findOne({ id: leadId }, { projection: { _id: 0 } })
      if (!l) throw notFound('Lead not found')
      lead = { id: l.id, name: l.name, lead_code: l.lead_code, status: l.status }
      // Repeat customer → reuse the client details from their last invoice.
      const prev = await c.bookings.findOne({ lead_id: leadId }, { sort: { id: -1 }, projection: { _id: 0, client: 1 } })
      client = prev?.client ? { ...prev.client } : { ...client, name: l.name, mobile: l.mobile, email: l.email || '' }
      project_id = l.project_id
      if (l.project_id) project_name = (await c.projects.findOne({ id: l.project_id }))?.name || ''
    }
    return json({
      company,
      lead,
      draft: {
        invoice_no: await previewInvoiceNo(company.invoice_prefix, today),
        invoice_date: today,
        client,
        project_id,
        project_name,
        brokerage_percent: company.default_brokerage_percent,
        gst_rate: company.default_gst_rate,
        payment_mode: 'Bank transfer',
      },
    })
  })

  // ----- Create ----------------------------------------------------------------
  r.post('/admin/bookings', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const b = ctx.body || {}
    const company = await getCompany()
    const c = await cols()
    const client = readClient(b.client)
    const invoiceDate = isIsoDate(b.invoice_date) ? b.invoice_date : istDate()
    const agreement = Number(b.agreement_value)
    if (!(agreement > 0)) throw badRequest('Enter the agreement (deal) value.')
    const leadId = intId(b.lead_id)
    const lead = leadId ? await c.leads.findOne({ id: leadId }, { projection: { _id: 0 } }) : null
    if (leadId && !lead) throw notFound('Lead not found')
    const projectId = intId(b.project_id)
    const project = projectId ? await c.projects.findOne({ id: projectId }) : null
    const type = b.gst_type === 'inter' || b.gst_type === 'intra' ? b.gst_type : gstType(company, client)
    const money = compute({
      agreement_value: agreement,
      brokerage_percent: Number(b.brokerage_percent ?? company.default_brokerage_percent),
      brokerage_amount: b.brokerage_amount != null && b.brokerage_amount !== '' ? Number(b.brokerage_amount) : null,
      gst_rate: Number(b.gst_rate ?? company.default_gst_rate),
      gst_type: type,
      amount_received: Number(b.amount_received) || 0,
    })
    if (!(money.brokerage_amount > 0)) throw badRequest('Brokerage amount must be more than zero.')
    const now = nowSql()
    const doc: BookingDoc = {
      id: await nextId('booking'),
      invoice_no: await nextInvoiceNo(company.invoice_prefix, invoiceDate),
      invoice_date: invoiceDate,
      lead_id: lead ? lead.id : null,
      client,
      project_id: project ? project.id : null,
      project_name: project ? project.name : str(b.project_name, 120),
      unit_no: str(b.unit_no, 40),
      configuration: str(b.configuration, 40),
      carpet_area: str(b.carpet_area, 40),
      ...money,
      gst_type: type,
      payment_mode: str(b.payment_mode, 40) || 'Bank transfer',
      due_date: isIsoDate(b.due_date) ? b.due_date : '',
      notes: str(b.notes, 1000),
      status: money.balance <= 0 ? 'Paid' : 'Issued',
      created_by: me.id,
      created_at: now,
      updated_at: now,
    }
    try {
      await c.bookings.insertOne({ ...doc })
    } catch (e: any) {
      if (e?.code === 11000) throw conflict('Invoice number clash — please try again.')
      throw e
    }

    // A booking means the deal is won: close the lead and record the sale value.
    if (lead) {
      if (lead.status !== 'Win') {
        await c.leads.updateOne({ id: lead.id }, { $set: { status: 'Win', updated_at: now, last_action_at: now } })
        await addActivity(lead.id, me, 'General', 'Stage changed to Win', `Booking ${doc.invoice_no}`, { from: lead.status, to: 'Win' })
        await c.followups.updateMany({ lead_id: lead.id, status: 'pending' }, { $set: { status: 'cancelled', outcome: 'Lead booked', completed_at: now } })
      }
      const sale = await c.sales.findOne({ lead_id: lead.id, outcome: 'Won' }, { sort: { id: -1 } })
      if (sale) await c.sales.updateOne({ id: sale.id }, { $set: { deal_value: money.agreement_value } })
      else {
        await c.sales.insertOne({ id: await nextId('sale'), lead_id: lead.id, outcome: 'Won', deal_value: money.agreement_value, notes: `Booking ${doc.invoice_no}`, sales_owner_id: lead.sales_owner_id, recorded_by: me.id, recorded_at: now })
      }
      await addActivity(lead.id, me, 'Booking', `Booking created · ${doc.invoice_no}`, `${doc.project_name || 'Project'}${doc.unit_no ? ' · Unit ' + doc.unit_no : ''}`)
    }
    await audit(ctx, me, 'booking.created', `booking:${doc.id}`, doc.invoice_no)
    return json({ booking: doc, company }, 201)
  })

  r.get('/admin/bookings/:id', async (ctx) => {
    requireRole(await authenticate(ctx.req), 'admin')
    const c = await cols()
    const doc = await c.bookings.findOne({ id: requireIntId(ctx.params.id) }, { projection: { _id: 0 } })
    if (!doc) throw notFound('Booking not found')
    return json({ booking: doc, company: await getCompany() })
  })

  // ----- Update (payment received, status, corrections) ------------------------
  r.patch('/admin/bookings/:id', async (ctx) => {
    const me = await authenticate(ctx.req)
    requireRole(me, 'admin')
    const c = await cols()
    const id = requireIntId(ctx.params.id)
    const cur = await c.bookings.findOne({ id }, { projection: { _id: 0 } })
    if (!cur) throw notFound('Booking not found')
    const b = ctx.body || {}
    const company = await getCompany()
    const client = b.client ? readClient({ ...cur.client, ...b.client }) : cur.client
    const type = b.gst_type === 'inter' || b.gst_type === 'intra' ? b.gst_type : b.client ? gstType(company, client) : cur.gst_type
    const money = compute({
      agreement_value: b.agreement_value !== undefined ? Number(b.agreement_value) : cur.agreement_value,
      brokerage_percent: b.brokerage_percent !== undefined ? Number(b.brokerage_percent) : cur.brokerage_percent,
      brokerage_amount: b.brokerage_amount !== undefined ? (b.brokerage_amount === '' || b.brokerage_amount === null ? null : Number(b.brokerage_amount)) : b.agreement_value !== undefined || b.brokerage_percent !== undefined ? null : cur.brokerage_amount,
      gst_rate: b.gst_rate !== undefined ? Number(b.gst_rate) : cur.gst_rate,
      gst_type: type,
      amount_received: b.amount_received !== undefined ? Number(b.amount_received) : cur.amount_received,
    })
    const set: Partial<BookingDoc> = { ...money, client, gst_type: type, updated_at: nowSql() }
    for (const k of ['unit_no', 'configuration', 'carpet_area', 'payment_mode', 'notes', 'project_name'] as const) {
      if (b[k] !== undefined) (set as any)[k] = str(b[k], k === 'notes' ? 1000 : 120)
    }
    if (isIsoDate(b.invoice_date)) set.invoice_date = b.invoice_date
    if (b.due_date !== undefined) set.due_date = isIsoDate(b.due_date) ? b.due_date : ''
    if (b.status && ['Issued', 'Paid', 'Cancelled'].includes(b.status)) set.status = b.status
    else if (cur.status !== 'Cancelled') set.status = money.balance <= 0 ? 'Paid' : 'Issued'
    await c.bookings.updateOne({ id }, { $set: set })
    await audit(ctx, me, 'booking.updated', `booking:${id}`, cur.invoice_no)
    return json({ booking: { ...cur, ...set }, company })
  })
}

/** Bookings within an IST date range (used by exports). */
export async function bookingsBetween(from: string, to: string) {
  const c = await cols()
  return c.bookings.find({ invoice_date: { $gte: from, $lte: to } }, { projection: { _id: 0 } }).sort({ invoice_date: 1 }).toArray()
}
