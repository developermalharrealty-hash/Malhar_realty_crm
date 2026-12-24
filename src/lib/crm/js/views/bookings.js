// ===========================================================================
// MALHAR REALTY CRM — Bookings & brokerage (administrators only)
//  • Vyapar-style billing: company profile saved once, pre-filled every time
//  • short form: pick the lead → client details fill in → enter deal value
//    and brokerage → GST (CGST+SGST or IGST) and totals calculate live
//  • printable A4 tax invoice, payment tracking, Won / Lost sales overview
// ===========================================================================
import { api, isAdmin, buildQuery } from '../api.js'
import {
  icon, esc, toast, openSheet, closeSheet, errorState, emptyState, formErrorHtml,
  inr, amountInWords, debounce, fmtDateShort, statusChip
} from '../ui.js'
import { ctx } from '../context.js'
import { renderSales } from './sales.js'

const S = { period: 'fy', status: '', req: 0 }
const GST_RATES = [0, 5, 12, 18, 28]
const PAY_MODES = ['Bank transfer', 'UPI', 'Cheque', 'Cash', 'Card']

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

function istToday() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
}
function periodRange(p) {
  const t = istToday()
  const y = Number(t.slice(0, 4))
  const m = Number(t.slice(5, 7))
  if (p === 'month') return { date_from: t.slice(0, 8) + '01', date_to: t }
  if (p === 'fy') { const s = m >= 4 ? y : y - 1; return { date_from: `${s}-04-01`, date_to: `${s + 1}-03-31` } }
  return {}
}
function prettyDate(ymd) {
  if (!ymd) return ''
  const d = new Date(ymd + 'T00:00:00Z')
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function renderBookings(view, mode = 'list') {
  if (!isAdmin()) {
    view.innerHTML = `<div class="page"><div class="panel">${emptyState({ iconName: 'lock', title: 'Administrators only', text: 'Bookings, sales and brokerage are visible to administrators only.' })}</div></div>`
    return
  }
  const tab = mode === 'sales' ? 'sales' : 'list'
  view.innerHTML = `<section aria-label="Bookings">
    <div class="page" style="padding-top:12px;padding-bottom:0">
      <div class="segmented" id="bk-tabs">
        <button type="button" data-tab="list" class="${tab === 'list' ? 'active' : ''}">${icon('receipt', 14)} Bookings</button>
        <button type="button" data-tab="sales" class="${tab === 'sales' ? 'active' : ''}">${icon('trend', 14)} Won / Lost</button>
      </div>
    </div>
    <div id="bk-slot"></div>
  </section>`
  view.querySelectorAll('#bk-tabs [data-tab]').forEach((b) =>
    b.addEventListener('click', () => { location.hash = b.dataset.tab === 'sales' ? '#/sales' : '#/bookings' })
  )
  const slot = view.querySelector('#bk-slot')
  if (tab === 'sales') { renderSales(slot); return }
  renderList(slot)
  if (mode === 'new') {
    const params = new URLSearchParams((location.hash.split('?')[1]) || '')
    openBookingForm(slot, params.get('lead') ? Number(params.get('lead')) : null)
    history.replaceState(null, '', '#/bookings')
  }
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
function renderList(slot) {
  slot.innerHTML = `<div class="page" style="padding-top:10px">
    <div class="bk-actions">
      <button type="button" class="btn btn-primary" data-new>${icon('plus', 16)} New booking</button>
      <button type="button" class="btn btn-ghost" data-company>${icon('building', 16)} Company &amp; bank</button>
    </div>
    <div class="chips-scroll" id="bk-period">
      ${[['fy', 'This FY'], ['month', 'This month'], ['all', 'All time']].map(([k, l]) => `<button type="button" class="chip ${S.period === k ? 'active' : ''}" data-p="${k}">${l}</button>`).join('')}
      <span class="chip-sep"></span>
      ${[['', 'All'], ['Issued', 'Unpaid'], ['Paid', 'Paid'], ['Cancelled', 'Cancelled']].map(([k, l]) => `<button type="button" class="chip ${S.status === k ? 'active' : ''}" data-s="${k}">${l}</button>`).join('')}
    </div>
    <div id="bk-body"><div class="sk-card" style="height:120px"></div><div class="sk-card" style="height:90px"></div></div>
  </div>`
  slot.querySelector('[data-new]').addEventListener('click', () => openBookingForm(slot, null))
  slot.querySelector('[data-company]').addEventListener('click', () => openCompanySheet())
  slot.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { S.period = b.dataset.p; renderList(slot) }))
  slot.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { S.status = b.dataset.s; renderList(slot) }))
  ctx.liveRefresh = () => loadList(slot)
  loadList(slot)
}

async function loadList(slot) {
  const id = ++S.req
  const body = slot.querySelector('#bk-body')
  try {
    const data = await api('/admin/bookings' + buildQuery({ ...periodRange(S.period), status: S.status || null }))
    if (id !== S.req || !body.isConnected) return
    const t = data.totals
    const list = data.bookings || []
    body.innerHTML = `
      <div class="bk-totals">
        <div class="bkt main"><span>Brokerage earned</span><b>${inr(t.brokerage)}</b><em>${t.count} booking${t.count === 1 ? '' : 's'} · ${inr(t.agreement_value)} deal value</em></div>
        <div class="bkt"><span>GST</span><b>${inr(t.gst)}</b></div>
        <div class="bkt"><span>Invoiced</span><b>${inr(t.total)}</b></div>
        <div class="bkt good"><span>Received</span><b>${inr(t.received)}</b></div>
        <div class="bkt ${t.balance > 0 ? 'bad' : ''}"><span>Outstanding</span><b>${inr(t.balance)}</b></div>
      </div>
      ${list.length ? `<div class="list-gap">${list.map(bookingCard).join('')}</div>` : `<div class="panel">${emptyState({ iconName: 'receipt', title: 'No bookings here', text: 'Create a booking when a deal closes — the brokerage invoice is generated automatically.' })}</div>`}`
    const map = new Map(list.map((b) => [b.id, b]))
    body.querySelectorAll('[data-bk]').forEach((el) => el.addEventListener('click', () => openBookingSheet(slot, map.get(Number(el.dataset.bk)))))
  } catch (err) {
    if (id !== S.req) return
    body.innerHTML = errorState(err.message, 'data-bk-retry')
    body.querySelector('[data-bk-retry]')?.addEventListener('click', () => loadList(slot))
  }
}

function payPill(b) {
  if (b.status === 'Cancelled') return `<span class="pill grey">Cancelled</span>`
  if (b.status === 'Paid') return `<span class="pill green">Paid</span>`
  return `<span class="pill amber">Due ${inr(b.balance)}</span>`
}

function bookingCard(b) {
  return `<button type="button" class="bk-card ${b.status === 'Cancelled' ? 'off' : ''}" data-bk="${b.id}">
    <div class="bk-top">
      <span class="rc-icon">${icon('receipt', 17)}</span>
      <div class="bk-head"><b>${esc(b.client.name)}</b><span>${esc(b.invoice_no)} · ${esc(prettyDate(b.invoice_date))}</span></div>
      ${payPill(b)}
    </div>
    <div class="bk-mid">${icon('building', 12)} ${esc(b.project_name || 'Project')}${b.unit_no ? ' · Unit ' + esc(b.unit_no) : ''}${b.configuration ? ' · ' + esc(b.configuration) : ''}</div>
    <div class="bk-nums">
      <span><em>Deal</em>${inr(b.agreement_value)}</span>
      <span><em>Brokerage ${b.brokerage_percent ? round2(b.brokerage_percent) + '%' : ''}</em>${inr(b.brokerage_amount)}</span>
      <span><em>Invoice total</em><b>${inr(b.total)}</b></span>
    </div>
  </button>`
}

// ---------------------------------------------------------------------------
// Booking details sheet
// ---------------------------------------------------------------------------
function openBookingSheet(slot, b) {
  if (!b) return
  const gstLines = b.gst_type === 'intra'
    ? `<div class="sum-row"><span>CGST ${b.gst_rate / 2}%</span><b>${inr(b.cgst, 2)}</b></div><div class="sum-row"><span>SGST ${b.gst_rate / 2}%</span><b>${inr(b.sgst, 2)}</b></div>`
    : `<div class="sum-row"><span>IGST ${b.gst_rate}%</span><b>${inr(b.igst, 2)}</b></div>`
  openSheet({
    title: b.invoice_no,
    bodyHtml: `<div id="bks-err"></div>
      <div class="info-grid">
        <div class="info-cell"><div class="info-label">Client</div><div class="info-value">${esc(b.client.name)}</div></div>
        <div class="info-cell"><div class="info-label">Mobile</div><div class="info-value mono">${esc(b.client.mobile || '—')}</div></div>
        <div class="info-cell"><div class="info-label">Project</div><div class="info-value">${esc(b.project_name || '—')}${b.unit_no ? ' · ' + esc(b.unit_no) : ''}</div></div>
        <div class="info-cell"><div class="info-label">Invoice date</div><div class="info-value">${esc(prettyDate(b.invoice_date))}</div></div>
      </div>
      <div class="bk-summary">
        <div class="sum-row"><span>Agreement value</span><b>${inr(b.agreement_value)}</b></div>
        <div class="sum-row"><span>Brokerage (${round2(b.brokerage_percent)}%)</span><b>${inr(b.brokerage_amount, 2)}</b></div>
        ${gstLines}
        <div class="sum-row total"><span>Invoice total</span><b>${inr(b.total, 2)}</b></div>
        <div class="sum-row"><span>Received</span><b>${inr(b.amount_received, 2)}</b></div>
        <div class="sum-row ${b.balance > 0 ? 'bad' : ''}"><span>Balance</span><b>${inr(b.balance, 2)}</b></div>
      </div>
      ${b.status !== 'Cancelled' ? `<div class="field" style="margin-top:12px">
        <label for="bks-recv">Total amount received (₹)</label>
        <div class="inline-field"><input class="input" id="bks-recv" type="number" min="0" step="0.01" value="${round2(b.amount_received)}" />
        <button type="button" class="btn btn-soft btn-sm" id="bks-full">Full</button></div>
      </div>
      <div class="field"><label for="bks-due">Payment due date</label><input class="input" id="bks-due" type="date" value="${esc(b.due_date || '')}" /></div>` : ''}
      ${b.lead_id ? `<a class="btn btn-ghost btn-sm btn-block" href="#/lead/${b.lead_id}" data-close style="margin-top:6px">${icon('user', 14)} Open lead</a>` : ''}`,
    footerHtml: `${b.status !== 'Cancelled' ? `<button type="button" class="btn btn-danger btn-sm" id="bks-cancel">Cancel</button>` : ''}
      <button type="button" class="btn btn-ghost" id="bks-print">${icon('printer', 16)} Invoice</button>
      ${b.status !== 'Cancelled' ? `<button type="button" class="btn btn-primary" id="bks-save">${icon('check', 16)} Save</button>` : ''}`,
    onMount(wrap) {
      const err = wrap.querySelector('#bks-err')
      wrap.querySelector('#bks-print').addEventListener('click', async () => {
        try {
          const res = await api('/admin/bookings/' + b.id)
          printInvoice(res.booking, res.company)
        } catch (e2) { err.innerHTML = formErrorHtml(e2.message) }
      })
      wrap.querySelector('#bks-full')?.addEventListener('click', () => { wrap.querySelector('#bks-recv').value = round2(b.total) })
      const patch = async (body, msg) => {
        try {
          await api('/admin/bookings/' + b.id, { method: 'PATCH', body })
          closeSheet()
          toast(msg, 'ok')
          loadList(slot)
        } catch (e2) { err.innerHTML = formErrorHtml(e2.message || 'Could not update booking') }
      }
      wrap.querySelector('#bks-save')?.addEventListener('click', () => patch({ amount_received: Number(wrap.querySelector('#bks-recv').value) || 0, due_date: wrap.querySelector('#bks-due').value }, 'Booking updated'))
      wrap.querySelector('#bks-cancel')?.addEventListener('click', () => {
        if (confirm(`Cancel invoice ${b.invoice_no}? It will be excluded from totals.`)) patch({ status: 'Cancelled' }, 'Booking cancelled')
      })
    }
  })
}

// ---------------------------------------------------------------------------
// New booking (short, pre-filled form)
// ---------------------------------------------------------------------------
async function openBookingForm(slot, leadId) {
  let pre
  try {
    pre = await api('/admin/bookings/new' + buildQuery({ lead_id: leadId }))
  } catch (err) {
    toast(err.message || 'Could not open the booking form', 'err')
    return
  }
  const company = pre.company
  const d = pre.draft
  let lead = pre.lead
  let gstManual = null // null → automatic intra/inter

  openSheet({
    title: 'New booking',
    bodyHtml: `<div id="bk-err"></div>
      <div class="bk-from">${icon('building', 14)} <b>${esc(company.name)}</b>${company.gstin ? ` · GSTIN ${esc(company.gstin)}` : ' · <a href="#" data-company-link>add GSTIN &amp; bank details</a>'}</div>
      <div class="field"><label>Lead / customer</label>
        <div class="lead-pick" id="bk-lead">${lead ? leadPickedHtml(lead) : ''}</div>
        <input class="input" id="bk-lead-search" type="search" placeholder="Search lead by name, mobile or ID" ${lead ? 'hidden' : ''} autocomplete="off" />
        <div class="lead-results" id="bk-lead-results"></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="bk-name">Client name *</label><input class="input" id="bk-name" maxlength="120" value="${esc(d.client.name)}" /></div>
        <div class="field"><label for="bk-mobile">Mobile</label><input class="input" id="bk-mobile" inputmode="tel" maxlength="15" value="${esc(d.client.mobile)}" /></div>
      </div>
      <details class="bk-more" ${d.client.gstin || d.client.company_name ? 'open' : ''}>
        <summary>${icon('chevronRight', 14)} Billing details (company, GSTIN, address)</summary>
        <div class="field-row">
          <div class="field"><label for="bk-company">Company name</label><input class="input" id="bk-company" maxlength="160" value="${esc(d.client.company_name)}" /></div>
          <div class="field"><label for="bk-gstin">Client GSTIN</label><input class="input mono" id="bk-gstin" maxlength="15" value="${esc(d.client.gstin)}" placeholder="27ABCDE1234F1Z5" style="text-transform:uppercase" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label for="bk-email">Email</label><input class="input" id="bk-email" type="email" maxlength="160" value="${esc(d.client.email)}" /></div>
          <div class="field"><label for="bk-state">State</label><input class="input" id="bk-state" maxlength="60" value="${esc(d.client.state)}" /></div>
        </div>
        <div class="field"><label for="bk-address">Billing address</label><textarea class="textarea" id="bk-address" rows="2" maxlength="400">${esc(d.client.address)}</textarea></div>
      </details>
      <div class="field-row">
        <div class="field"><label for="bk-project">Project</label><input class="input" id="bk-project" maxlength="120" value="${esc(d.project_name)}" /></div>
        <div class="field"><label for="bk-unit">Unit / Flat no.</label><input class="input" id="bk-unit" maxlength="40" placeholder="e.g. B-1203" /></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="bk-config">Configuration</label><input class="input" id="bk-config" maxlength="40" placeholder="2 BHK" /></div>
        <div class="field"><label for="bk-area">Carpet area</label><input class="input" id="bk-area" maxlength="40" placeholder="760 sq.ft" /></div>
      </div>
      <div class="bk-money">
        <div class="field"><label for="bk-agreement">Agreement value (₹) *</label><input class="input big" id="bk-agreement" type="number" inputmode="decimal" min="0" placeholder="e.g. 7500000" /></div>
        <div class="field-row">
          <div class="field"><label for="bk-pct">Brokerage %</label><input class="input" id="bk-pct" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${round2(d.brokerage_percent)}" /></div>
          <div class="field"><label for="bk-amt">Brokerage ₹ <span class="hint" style="text-transform:none;letter-spacing:0">(or type amount)</span></label><input class="input" id="bk-amt" type="number" inputmode="decimal" min="0" step="0.01" placeholder="auto" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label for="bk-rate">GST rate</label><select class="select" id="bk-rate">${GST_RATES.map((r) => `<option value="${r}" ${r === Number(d.gst_rate) ? 'selected' : ''}>${r}%</option>`).join('')}</select></div>
          <div class="field"><label>Tax type</label><div class="segmented small" id="bk-type"><button type="button" data-t="intra">CGST+SGST</button><button type="button" data-t="inter">IGST</button></div></div>
        </div>
        <div class="bk-summary" id="bk-summary"></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="bk-recv">Received now (₹)</label><input class="input" id="bk-recv" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" /></div>
        <div class="field"><label for="bk-mode">Payment mode</label><select class="select" id="bk-mode">${PAY_MODES.map((m) => `<option ${m === d.payment_mode ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="bk-date">Invoice date</label><input class="input" id="bk-date" type="date" value="${d.invoice_date}" max="${istToday()}" /></div>
        <div class="field"><label for="bk-due">Payment due date</label><input class="input" id="bk-due" type="date" value="${d.due_date || ''}" /></div>
      </div>
      <div class="field"><label>Invoice no.</label><input class="input mono" value="${esc(d.invoice_no)}" disabled /></div>
      <div class="field"><label for="bk-notes">Notes</label><textarea class="textarea" id="bk-notes" rows="2" maxlength="1000" placeholder="Optional — printed on the invoice"></textarea></div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="bk-save">${icon('receipt', 16)} Create &amp; print</button>`,
    onMount(wrap) {
      const $ = (s) => wrap.querySelector(s)
      const err = $('#bk-err')
      wrap.querySelector('[data-company-link]')?.addEventListener('click', (e) => { e.preventDefault(); closeSheet(); openCompanySheet() })

      const autoType = () => {
        const gst = $('#bk-gstin').value.trim().toUpperCase()
        const cs = (company.gstin || '').slice(0, 2) || company.state_code
        if (gst.length >= 2 && cs) return gst.slice(0, 2) === cs ? 'intra' : 'inter'
        const st = $('#bk-state').value.trim().toLowerCase()
        if (st && company.state) return st === company.state.trim().toLowerCase() ? 'intra' : 'inter'
        return 'intra'
      }
      const recalc = () => {
        const agreement = Number($('#bk-agreement').value) || 0
        const pct = Number($('#bk-pct').value) || 0
        const typed = Number($('#bk-amt').value)
        const brokerage = typed > 0 ? round2(typed) : round2((agreement * pct) / 100)
        const rate = Number($('#bk-rate').value)
        const type = gstManual || autoType()
        wrap.querySelectorAll('#bk-type [data-t]').forEach((b) => b.classList.toggle('active', b.dataset.t === type))
        const half = type === 'intra' ? round2((brokerage * rate) / 200) : 0
        const igst = type === 'inter' ? round2((brokerage * rate) / 100) : 0
        const total = round2(brokerage + half * 2 + igst)
        const recv = Number($('#bk-recv').value) || 0
        $('#bk-amt').placeholder = brokerage ? String(brokerage) : 'auto'
        $('#bk-summary').innerHTML = `
          <div class="sum-row"><span>Brokerage (taxable)</span><b>${inr(brokerage, 2)}</b></div>
          ${type === 'intra' ? `<div class="sum-row"><span>CGST ${rate / 2}%</span><b>${inr(half, 2)}</b></div><div class="sum-row"><span>SGST ${rate / 2}%</span><b>${inr(half, 2)}</b></div>` : `<div class="sum-row"><span>IGST ${rate}%</span><b>${inr(igst, 2)}</b></div>`}
          <div class="sum-row total"><span>Invoice total</span><b>${inr(total, 2)}</b></div>
          ${recv ? `<div class="sum-row ${total - recv > 0 ? 'bad' : ''}"><span>Balance</span><b>${inr(round2(total - recv), 2)}</b></div>` : ''}
          ${total ? `<div class="sum-words">${esc(amountInWords(total))}</div>` : ''}`
        return { type }
      }
      ;['#bk-agreement', '#bk-pct', '#bk-amt', '#bk-rate', '#bk-gstin', '#bk-state', '#bk-recv'].forEach((s) => $(s).addEventListener('input', recalc))
      $('#bk-pct').addEventListener('input', () => { $('#bk-amt').value = '' ; recalc() })
      wrap.querySelectorAll('#bk-type [data-t]').forEach((b) => b.addEventListener('click', () => { gstManual = b.dataset.t; recalc() }))
      recalc()

      // Lead search / pick
      const results = $('#bk-lead-results')
      const search = $('#bk-lead-search')
      const pickBox = $('#bk-lead')
      const bindChange = () => pickBox.querySelector('[data-change]')?.addEventListener('click', () => {
        lead = null
        pickBox.innerHTML = ''
        search.hidden = false
        search.focus()
      })
      bindChange()
      search.addEventListener('input', debounce(async () => {
        const q = search.value.trim()
        if (q.length < 2) { results.innerHTML = ''; return }
        try {
          const res = await api('/leads' + buildQuery({ search: q, limit: 6 }))
          results.innerHTML = (res.leads || []).map((l) => `<button type="button" class="lr-item" data-lid="${l.id}">${esc(l.name)} <span>#${esc(l.lead_code)} · ${esc(l.mobile_masked || '')}</span>${statusChip(l.status)}</button>`).join('') || `<div class="lr-empty">No matching lead</div>`
        } catch (e2) { results.innerHTML = '' }
      }, 250))
      results.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-lid]')
        if (!b) return
        try {
          const res = await api('/admin/bookings/new' + buildQuery({ lead_id: Number(b.dataset.lid) }))
          lead = res.lead
          const c = res.draft.client
          $('#bk-name').value = c.name || ''
          $('#bk-mobile').value = c.mobile || ''
          $('#bk-email').value = c.email || ''
          $('#bk-company').value = c.company_name || ''
          $('#bk-gstin').value = c.gstin || ''
          $('#bk-state').value = c.state || company.state || ''
          $('#bk-address').value = c.address || ''
          if (res.draft.project_name) $('#bk-project').value = res.draft.project_name
          d.project_id = res.draft.project_id
          pickBox.innerHTML = leadPickedHtml(lead)
          bindChange()
          search.hidden = true
          search.value = ''
          results.innerHTML = ''
          recalc()
        } catch (e2) { err.innerHTML = formErrorHtml(e2.message) }
      })

      const save = $('#bk-save')
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        const agreement = Number($('#bk-agreement').value)
        if ($('#bk-name').value.trim().length < 2) { err.innerHTML = formErrorHtml('Enter the client name.'); return }
        if (!(agreement > 0)) { err.innerHTML = formErrorHtml('Enter the agreement (deal) value.'); $('#bk-agreement').focus(); return }
        const { type } = recalc()
        save.disabled = true
        save.textContent = 'Creating…'
        try {
          const res = await api('/admin/bookings', {
            method: 'POST',
            body: {
              lead_id: lead ? lead.id : null,
              client: {
                name: $('#bk-name').value.trim(),
                mobile: $('#bk-mobile').value.trim(),
                email: $('#bk-email').value.trim(),
                company_name: $('#bk-company').value.trim(),
                gstin: $('#bk-gstin').value.trim().toUpperCase(),
                state: $('#bk-state').value.trim(),
                address: $('#bk-address').value.trim()
              },
              project_id: d.project_id && $('#bk-project').value.trim() === d.project_name ? d.project_id : null,
              project_name: $('#bk-project').value.trim(),
              unit_no: $('#bk-unit').value.trim(),
              configuration: $('#bk-config').value.trim(),
              carpet_area: $('#bk-area').value.trim(),
              agreement_value: agreement,
              brokerage_percent: Number($('#bk-pct').value) || 0,
              brokerage_amount: Number($('#bk-amt').value) > 0 ? Number($('#bk-amt').value) : null,
              gst_rate: Number($('#bk-rate').value),
              gst_type: type,
              amount_received: Number($('#bk-recv').value) || 0,
              payment_mode: $('#bk-mode').value,
              invoice_date: $('#bk-date').value,
              due_date: $('#bk-due').value,
              notes: $('#bk-notes').value.trim()
            }
          })
          closeSheet()
          toast(`Booking ${res.booking.invoice_no} created`, 'ok')
          printInvoice(res.booking, res.company)
          loadList(slot)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not create booking')
          err.scrollIntoView({ block: 'nearest' })
          save.disabled = false
          save.innerHTML = `${icon('receipt', 16)} Create &amp; print`
        }
      })
    }
  })
}

function leadPickedHtml(l) {
  return `<div class="lead-picked">${icon('user', 14)} <b>${esc(l.name)}</b> <span>#${esc(l.lead_code)}</span>${statusChip(l.status)}<button type="button" class="btn btn-ghost btn-sm" data-change>Change</button></div>`
}

// ---------------------------------------------------------------------------
// Company profile (saved once, printed on every invoice)
// ---------------------------------------------------------------------------
async function openCompanySheet() {
  let company
  try {
    company = (await api('/admin/company')).company
  } catch (err) { toast(err.message, 'err'); return }
  const f = (k, label, opts = {}) => `<div class="field"><label for="co-${k}">${esc(label)}</label>${opts.area
    ? `<textarea class="textarea" id="co-${k}" rows="${opts.rows || 2}">${esc(company[k] ?? '')}</textarea>`
    : `<input class="input ${opts.mono ? 'mono' : ''}" id="co-${k}" type="${opts.type || 'text'}" value="${esc(company[k] ?? '')}" ${opts.ph ? `placeholder="${esc(opts.ph)}"` : ''} ${opts.upper ? 'style="text-transform:uppercase"' : ''} />`}</div>`
  const keys = ['name', 'tagline', 'address', 'city', 'state', 'pincode', 'gstin', 'pan', 'rera_no', 'phone', 'email', 'website', 'bank_name', 'bank_account_name', 'bank_account_no', 'bank_ifsc', 'bank_branch', 'upi_id', 'invoice_prefix', 'sac_code', 'default_gst_rate', 'default_brokerage_percent', 'terms', 'signatory']
  openSheet({
    title: 'Company & bank details',
    bodyHtml: `<div id="co-err"></div>
      <p class="muted-p" style="margin-top:0">Saved once — pre-filled on every booking invoice.</p>
      <div class="form-sec">Business</div>
      ${f('name', 'Business name')}${f('tagline', 'Tagline')}
      ${f('address', 'Address', { area: true })}
      <div class="field-row">${f('city', 'City')}${f('state', 'State')}</div>
      <div class="field-row">${f('pincode', 'PIN code')}${f('phone', 'Phone')}</div>
      <div class="field-row">${f('email', 'Email', { type: 'email' })}${f('website', 'Website')}</div>
      <div class="form-sec">Tax &amp; registration</div>
      <div class="field-row">${f('gstin', 'GSTIN', { mono: true, upper: true, ph: '27ABCDE1234F1Z5' })}${f('pan', 'PAN', { mono: true, upper: true })}</div>
      <div class="field-row">${f('rera_no', 'RERA agent no.')}${f('sac_code', 'SAC code', { mono: true })}</div>
      <div class="field-row">
        <div class="field"><label for="co-default_gst_rate">Default GST</label><select class="select" id="co-default_gst_rate">${GST_RATES.map((r) => `<option value="${r}" ${r === Number(company.default_gst_rate) ? 'selected' : ''}>${r}%</option>`).join('')}</select></div>
        ${f('default_brokerage_percent', 'Default brokerage %', { type: 'number' })}
      </div>
      <div class="field-row">${f('invoice_prefix', 'Invoice prefix', { mono: true })}${f('signatory', 'Signatory')}</div>
      <div class="form-sec">Bank (printed for payment)</div>
      <div class="field-row">${f('bank_name', 'Bank name')}${f('bank_branch', 'Branch')}</div>
      ${f('bank_account_name', 'Account holder name')}
      <div class="field-row">${f('bank_account_no', 'Account number', { mono: true })}${f('bank_ifsc', 'IFSC', { mono: true, upper: true })}</div>
      ${f('upi_id', 'UPI ID')}
      ${f('terms', 'Terms & conditions', { area: true, rows: 4 })}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" id="co-save">${icon('check', 16)} Save</button>`,
    onMount(wrap) {
      const save = wrap.querySelector('#co-save')
      save.addEventListener('click', async () => {
        const body = {}
        keys.forEach((k) => { const el = wrap.querySelector('#co-' + k); if (el) body[k] = el.value.trim() })
        save.disabled = true
        try {
          await api('/admin/company', { method: 'PUT', body })
          closeSheet()
          toast('Company details saved', 'ok')
        } catch (e2) {
          wrap.querySelector('#co-err').innerHTML = formErrorHtml(e2.message || 'Could not save')
          wrap.querySelector('#co-err').scrollIntoView({ block: 'nearest' })
          save.disabled = false
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Printable A4 tax invoice
// ---------------------------------------------------------------------------
export function printInvoice(b, co) {
  const w = window.open('', '_blank')
  if (!w) { toast('Allow pop-ups to print the invoice', 'err'); return }
  // Laid out like the office's sample tax invoice: navy title bar, business block
  // with logo, Bill To / payment panel, item table, CGST/SGST, grand total,
  // balance, amount in words and the authorised signatory.
  const money = (n) => inr(n, 2).replace('₹', '')
  const lines = (s) => esc(s || '').replace(/\n/g, '<br>')
  const c = b.client || {}
  const coName = co.name || 'Malhar Realty'
  const half = round2(b.gst_rate / 2)
  const dmy = (ymd) => (ymd ? ymd.split('-').reverse().join('-') : '')
  const taxRows = b.gst_type === 'intra'
    ? `<tr><th>Add : CGST @</th><td class="c">${half}%</td><td class="r">${money(b.cgst)}</td></tr>
       <tr><th>Add : SGST @</th><td class="c">${half}%</td><td class="r">${money(b.sgst)}</td></tr>`
    : `<tr><th>Add : IGST @</th><td class="c">${round2(b.gst_rate)}%</td><td class="r">${money(b.igst)}</td></tr>`
  const property = [b.project_name, b.unit_no && 'Unit ' + b.unit_no, b.configuration, b.carpet_area].filter(Boolean).map(esc).join(' · ')
  const desc = `<b>Brokerage / professional fees</b>
    <div>${property || 'Property'}</div>
    <div class="sub">@ ${round2(b.brokerage_percent)}% on agreement value ₹${money(b.agreement_value)}</div>
    ${b.notes ? `<div class="sub">${lines(b.notes)}</div>` : ''}`
  const terms = String(co.terms || '').split('\n').map((t) => t.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean)
  const termsHtml = (terms.length ? terms : ['', '', '']).map((t, i) => `<div>${i + 1}. ${esc(t)}</div>`).join('')
  const bank = [
    co.bank_account_name && ['A/c name', co.bank_account_name], co.bank_name && ['Bank', co.bank_name + (co.bank_branch ? ', ' + co.bank_branch : '')],
    co.bank_account_no && ['A/c no.', co.bank_account_no], co.bank_ifsc && ['IFSC', co.bank_ifsc], co.upi_id && ['UPI', co.upi_id]
  ].filter(Boolean)
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(b.invoice_no)} — ${esc(c.name)}</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#e9edf2;font:13px/1.4 Arial,Helvetica,sans-serif;color:#000}
  .sheet{width:210mm;min-height:297mm;margin:12px auto;background:#fff;padding:10mm;box-shadow:0 4px 24px rgba(0,0,0,.15);position:relative}
  .inv{border:3px solid #000;display:flex;flex-direction:column;min-height:274mm}
  .bar{background:#1f3557;color:#fff;display:flex;align-items:center;padding:8px 14px;border-bottom:3px solid #000}
  .bar h1{flex:1;margin:0;text-align:center;font-size:30px;letter-spacing:.02em;padding-left:150px}
  .bar .meta{font-weight:700;font-size:13.5px;line-height:1.3;min-width:150px}
  .biz{display:flex;align-items:center;padding:10px 16px 14px;border-bottom:3px solid #000;gap:16px}
  .biz .info{flex:1;text-align:center} .biz h2{margin:0 0 4px;font-size:34px;font-weight:900;letter-spacing:.01em}
  .biz .tag{font-style:italic;color:#333;margin-bottom:3px} .biz .line{font-size:14px}
  .biz img{height:92px;width:auto}
  .party{display:flex;background:#deebf0;border-bottom:3px solid #000}
  .party>div{flex:1;padding:12px 8px} .party .bill{border-right:3px solid #000;font-weight:700;font-size:14px;line-height:1.5}
  .party .bill .h{font-size:17px} .party .pay{font-size:14px;line-height:1.6;display:flex;flex-direction:column;justify-content:center}
  .party .pay b{font-weight:700}
  table{border-collapse:collapse;width:100%}
  .items{flex:1;position:relative;min-height:150px}
  .items table{position:absolute;inset:0;height:100%;table-layout:fixed}
  .items th{font-size:14px;text-align:center;padding:8px 6px;border-bottom:1px solid #000;border-left:1px solid #000}
  .items th:first-child{text-align:left;border-left:0;border-right:2px solid #000} .items th:nth-child(2){border-left:0}
  .items td{vertical-align:top;padding:10px 6px;border-left:1px solid #000}
  .items td:first-child{border-left:0;border-right:2px solid #000} .items td:nth-child(2){border-left:0}
  .items .sub{font-size:12px;color:#333;margin-top:3px}
  .items tr.fill td{height:100%;padding:0} .items tr.tot td{border-top:1px solid #000;padding:3px 6px;font-weight:700;vertical-align:middle}
  .r{text-align:right} .c{text-align:center}
  .sumrow{display:flex;border-top:3px solid #000}
  .terms{flex:1;background:#deebf0;padding:12px 8px;font-weight:700;font-size:14px;border-right:3px solid #000;line-height:1.45}
  .terms .bank{margin-top:10px;font-weight:400;font-size:12px} .terms .bank b{display:inline-block;min-width:60px}
  .sum{flex:1;display:flex;flex-direction:column}
  .sum table th{text-align:left;padding:6px 6px;font-size:14.5px} .sum table td{padding:6px 6px;font-weight:700;font-size:14.5px}
  .sum .grand{background:#1f3557;color:#fff;display:flex;justify-content:space-between;padding:6px;font-size:19px;font-weight:700;border-bottom:3px solid #000}
  .sum .bal{flex:1;display:flex;flex-direction:column;justify-content:space-around;padding:6px;font-weight:700;font-size:14.5px}
  .sum .bal div{display:flex;justify-content:space-between;padding:6px 0}
  .words{border-top:3px solid #000;border-bottom:3px solid #000;padding:14px 8px 18px;font-size:14px}
  .words u{font-weight:700;font-style:italic}
  .sign{padding:28px 8px 10px;font-weight:700;font-style:italic;font-size:17px;line-height:2.3}
  .stamp{position:absolute;top:122px;left:44px;padding:3px 10px;border:2px solid;border-radius:4px;font-weight:700;font-size:12px;letter-spacing:.08em;transform:rotate(-6deg);${b.status === 'Paid' ? 'color:#0f8a4b' : b.status === 'Cancelled' ? 'color:#b42318' : 'color:#a15c07'}}
  .toolbar{position:sticky;top:0;display:flex;justify-content:center;gap:10px;padding:10px;background:#1f3557;z-index:2}
  .toolbar button{font:600 13px system-ui;padding:8px 18px;border-radius:8px;border:0;cursor:pointer;background:#fff;color:#1f3557} .toolbar button.alt{background:#34496d;color:#fff}
  ${b.status === 'Cancelled' ? '.sheet::after{content:"CANCELLED";position:absolute;top:45%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:96px;font-weight:900;color:rgba(180,35,24,.13);letter-spacing:.1em}' : ''}
  @media print{body{background:#fff}.toolbar{display:none}.sheet{margin:0;box-shadow:none;width:auto;min-height:auto;padding:8mm}.inv{min-height:279mm}
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:0}}
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><button class="alt" onclick="window.close()">Close</button></div>
<div class="sheet"><div class="inv">
  <div class="bar"><h1>TAX INVOICE</h1><div class="meta">INVOICE NO : ${esc(b.invoice_no)}<br>DATE : ${esc(dmy(b.invoice_date))}</div></div>
  <div class="biz">
    <div class="info">
      <h2>${esc(coName.toUpperCase())}</h2>
      ${co.tagline ? `<div class="tag">${esc(co.tagline)}</div>` : ''}
      <div class="line">${esc([co.address, co.city, co.state].filter(Boolean).join(', '))}${co.pincode ? ', ' + esc(co.pincode) : ''}</div>
      ${co.gstin ? `<div class="line">GSTIN: ${esc(co.gstin)}</div>` : ''}
      ${co.email || co.phone ? `<div class="line">${[co.email && 'Email ID: ' + esc(co.email), co.phone && 'Ph: ' + esc(co.phone)].filter(Boolean).join(' &nbsp;|&nbsp; ')}</div>` : ''}
      ${co.pan || co.rera_no ? `<div class="line">${[co.pan && 'PAN NO. ' + esc(co.pan), co.rera_no && 'RERA: ' + esc(co.rera_no)].filter(Boolean).join(' &nbsp;|&nbsp; ')}</div>` : ''}
    </div>
    <img src="${location.origin}/static/brand/logo-mark.png" alt="" onerror="this.style.display='none'">
  </div>
  ${b.status !== 'Issued' ? `<div class="stamp">${esc(b.status.toUpperCase())}</div>` : ''}
  <div class="party">
    <div class="bill">
      <div class="h">Bill To:</div>
      <div>PARTY'S NAME - ${esc((c.company_name || c.name || '').toUpperCase())}</div>
      ${c.company_name && c.name ? `<div>ATTN: ${esc(c.name.toUpperCase())}</div>` : ''}
      <div>ADDRESS:</div>
      <div>${lines((c.address || '').toUpperCase())}</div>
      ${c.mobile ? `<div>Mobile: ${esc(c.mobile)}</div>` : ''}
      ${c.email ? `<div>Email ID: ${esc(c.email)}</div>` : ''}
      ${c.gstin ? `<div>GSTIN: ${esc(c.gstin)}</div>` : ''}
    </div>
    <div class="pay">
      <div>Payment Due Date: <b>${esc(dmy(b.due_date))}</b></div>
      <div>Payment Mode: <b>${esc(b.payment_mode || '')}</b></div>
      <div>Place of Supply: <b>${esc(c.state || co.state || '')}</b></div>
      ${b.project_name ? `<div>Project: <b>${esc(b.project_name)}</b></div>` : ''}
    </div>
  </div>
  <div class="items"><table>
    <colgroup><col><col style="width:13%"><col style="width:12%"><col style="width:15%"><col style="width:17%"></colgroup>
    <thead><tr><th>Description</th><th>${co.sac_code ? 'SAC Code' : 'HSN/SAC'}</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
    <tbody>
      <tr><td>${desc}</td><td class="c">${esc(co.sac_code || '997222')}</td><td class="c">1</td><td class="r">${money(b.taxable_value)}</td><td class="r"><b>${money(b.taxable_value)}</b></td></tr>
      <tr class="fill"><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="tot"><td></td><td></td><td>Total</td><td></td><td class="r">${money(b.taxable_value)}</td></tr>
    </tbody></table></div>
  <div class="sumrow">
    <div class="terms">Terms &amp; conditions${termsHtml}
      ${bank.length ? `<div class="bank"><div style="font-weight:700;margin-bottom:2px">Bank details</div>${bank.map(([k, v]) => `<div><b>${k}</b> ${esc(v)}</div>`).join('')}</div>` : ''}</div>
    <div class="sum">
      <table>${taxRows}</table>
      <div class="grand"><span>Grand Total</span><span>${money(b.total)}</span></div>
      <div class="bal"><div><span>Balance Received :</span><span>${money(b.amount_received)}</span></div><div><span>Balance Due :</span><span>${money(b.balance)}</span></div></div>
    </div>
  </div>
  <div class="words"><u>Total Amount (₹ - In Words):</u> &nbsp;${esc(amountInWords(b.total))}</div>
  <div class="sign">For : ${esc(coName)}<br>${esc(co.signatory || 'Authorised Signatory')}</div>
</div></div></body></html>`
  w.document.open()
  w.document.write(html)
  w.document.close()
}

export { fmtDateShort }
