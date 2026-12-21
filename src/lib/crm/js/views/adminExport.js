// ===========================================================================
// MALHAR REALTY CRM — Admin › Export data (calendar-based, one click)
// ===========================================================================
import { state, api, downloadFile } from '../api.js'
import { icon, esc, toast, debounce } from '../ui.js'

const IST = 330 * 60 * 1000
const pad = (n) => String(n).padStart(2, '0')
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function istNow() {
  const d = new Date(Date.now() + IST)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), iso: d.toISOString().slice(0, 10), dow: d.getUTCDay() }
}
function shift(iso, days) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
}
function lastDay(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}
function prettyDate(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`
}

const DATASETS = [
  { key: 'leads', label: 'Leads', hint: 'All lead details, owners, source, visits, Meta campaign' },
  { key: 'calls', label: 'Call log', hint: 'Every logged call with outcome & note' },
  { key: 'visits', label: 'Site visits', hint: 'Projects shown, category & remark' },
  { key: 'followups', label: 'Follow-ups', hint: 'Due date in range, status & outcome' },
  { key: 'activities', label: 'Activity log', hint: 'Every call, remark, stage change' },
  { key: 'sales', label: 'Sales outcomes', hint: 'Won / lost with deal value' },
  { key: 'bookings', label: 'Bookings & brokerage', hint: 'Invoices with GST, received & balance' },
  { key: 'employees', label: 'Employees', hint: 'Team list (not date filtered)' }
]

const S = {
  mode: 'month',
  day: null,
  month: null,
  year: null,
  from: null,
  to: null,
  datasets: new Set(['leads', 'followups', 'activities', 'sales']),
  format: 'xlsx',
  pipeline: ''
}

function initDefaults() {
  const n = istNow()
  if (!S.day) S.day = n.iso
  if (!S.month) S.month = `${n.y}-${pad(n.m)}`
  if (!S.year) S.year = n.y
  if (!S.from) S.from = `${n.y}-${pad(n.m)}-01`
  if (!S.to) S.to = n.iso
}

/** Current selection → { from, to } (ISO dates) or { all: true } */
function range() {
  if (S.mode === 'all') return { all: true, label: 'All time' }
  if (S.mode === 'day') return { from: S.day, to: S.day, label: prettyDate(S.day) }
  if (S.mode === 'month') {
    const [y, m] = S.month.split('-').map(Number)
    return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}`, label: `${MONTHS[m - 1]} ${y}` }
  }
  if (S.mode === 'year') return { from: `${S.year}-01-01`, to: `${S.year}-12-31`, label: `Year ${S.year}` }
  return { from: S.from, to: S.to, label: `${prettyDate(S.from)} – ${prettyDate(S.to)}` }
}

function query(extra = {}) {
  const r = range()
  const p = new URLSearchParams()
  if (r.all) p.set('all', '1')
  else {
    p.set('from', r.from)
    p.set('to', r.to)
  }
  if (S.pipeline) p.set('pipeline_id', S.pipeline)
  for (const [k, v] of Object.entries(extra)) p.set(k, v)
  return p.toString()
}

export function loadExport(view, body) {
  initDefaults()
  const n = istNow()
  const years = []
  for (let y = n.y; y >= n.y - 6; y--) years.push(y)
  const pipelines = (state.meta && state.meta.pipelines) || []

  body.innerHTML = `
    <section class="panel">
      <div class="panel-title">${icon('calendar', 14)} Choose period</div>
      <div class="segmented ex-modes" id="ex-mode">
        ${[['day', 'Day'], ['month', 'Month'], ['year', 'Year'], ['custom', 'Custom'], ['all', 'All time']]
          .map(([k, l]) => `<button type="button" data-mode="${k}" class="${S.mode === k ? 'active' : ''}">${l}</button>`)
          .join('')}
      </div>
      <div id="ex-picker" style="margin-top:12px"></div>
      <div class="ex-presets" id="ex-presets">
        <button type="button" class="chip" data-preset="today">Today</button>
        <button type="button" class="chip" data-preset="yesterday">Yesterday</button>
        <button type="button" class="chip" data-preset="week">This week</button>
        <button type="button" class="chip" data-preset="7d">Last 7 days</button>
        <button type="button" class="chip" data-preset="30d">Last 30 days</button>
        <button type="button" class="chip" data-preset="month">This month</button>
        <button type="button" class="chip" data-preset="lastmonth">Last month</button>
        <button type="button" class="chip" data-preset="year">This year</button>
        <button type="button" class="chip" data-preset="lastyear">Last year</button>
      </div>
      <div class="ex-range" id="ex-range"></div>
    </section>

    <section class="panel">
      <div class="panel-title">${icon('layers', 14)} What to export</div>
      <div class="ex-datasets">
        ${DATASETS.map((d) => `<label class="ex-ds">
            <input type="checkbox" data-ds="${d.key}" ${S.datasets.has(d.key) ? 'checked' : ''} />
            <span class="ex-ds-main"><b>${esc(d.label)}</b><span>${esc(d.hint)}</span></span>
            <span class="ex-count" data-count="${d.key}">—</span>
          </label>`).join('')}
      </div>
      <div class="field-row" style="margin-top:12px">
        <div class="field"><label for="ex-pipeline">Pipeline</label>
          <select class="select" id="ex-pipeline">
            <option value="">All pipelines</option>
            ${pipelines.map((p) => `<option value="${p.id}" ${String(S.pipeline) === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Format</label>
          <div class="segmented" id="ex-format">
            <button type="button" data-format="xlsx" class="${S.format === 'xlsx' ? 'active' : ''}">Excel</button>
            <button type="button" data-format="csv" class="${S.format === 'csv' ? 'active' : ''}">CSV</button>
          </div>
        </div>
      </div>
      <p class="field-hint" id="ex-format-hint"></p>
    </section>

    <button type="button" class="btn btn-primary btn-block" id="ex-download">${icon('download', 17)} Export now</button>
    <p class="field-hint" style="text-align:center;margin-top:8px">Dates are in India time (IST). Every export is recorded in the audit log.</p>`

  const redraw = () => {
    drawPicker(body, years)
    body.querySelector('#ex-range').innerHTML = `${icon('calendar', 13)} <b>${esc(range().label)}</b>`
    const hint = body.querySelector('#ex-format-hint')
    hint.textContent = S.format === 'csv' ? 'CSV exports one dataset at a time (the first one ticked). Choose Excel to get every dataset as separate sheets.' : 'Excel file with a Summary sheet plus one sheet per dataset.'
    refreshCounts()
  }
  const refreshCounts = debounce(async () => {
    body.querySelectorAll('[data-count]').forEach((el) => (el.textContent = '…'))
    try {
      const data = await api('/admin/export/preview?' + query())
      for (const [k, v] of Object.entries(data.counts || {})) {
        const el = body.querySelector(`[data-count="${k}"]`)
        if (el) el.textContent = Number(v).toLocaleString('en-IN')
      }
    } catch (e) {
      body.querySelectorAll('[data-count]').forEach((el) => (el.textContent = '—'))
    }
  }, 250)

  body.querySelector('#ex-mode').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]')
    if (!b) return
    S.mode = b.dataset.mode
    body.querySelectorAll('#ex-mode button').forEach((x) => x.classList.toggle('active', x === b))
    redraw()
  })
  body.querySelector('#ex-presets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]')
    if (!b) return
    applyPreset(b.dataset.preset)
    body.querySelectorAll('#ex-mode button').forEach((x) => x.classList.toggle('active', x.dataset.mode === S.mode))
    redraw()
  })
  body.querySelectorAll('[data-ds]').forEach((cb) =>
    cb.addEventListener('change', () => {
      if (cb.checked) S.datasets.add(cb.dataset.ds)
      else S.datasets.delete(cb.dataset.ds)
    })
  )
  body.querySelector('#ex-pipeline').addEventListener('change', (e) => {
    S.pipeline = e.target.value
    refreshCounts()
  })
  body.querySelector('#ex-format').addEventListener('click', (e) => {
    const b = e.target.closest('[data-format]')
    if (!b) return
    S.format = b.dataset.format
    body.querySelectorAll('#ex-format button').forEach((x) => x.classList.toggle('active', x === b))
    redraw()
  })

  const dl = body.querySelector('#ex-download')
  dl.addEventListener('click', async () => {
    const r = range()
    if (!r.all && r.from > r.to) return toast('Start date must be before end date', 'err')
    let list = DATASETS.map((d) => d.key).filter((k) => S.datasets.has(k))
    if (!list.length) return toast('Tick at least one dataset to export', 'err')
    if (S.format === 'csv') list = list.slice(0, 1)
    dl.disabled = true
    dl.innerHTML = '<span class="spinner"></span> Preparing file…'
    try {
      const name = await downloadFile('/admin/export?' + query({ datasets: list.join(','), format: S.format }), 'malhar-crm-export')
      toast('Downloaded ' + name, 'ok')
    } catch (e) {
      toast(e.message || 'Export failed', 'err')
    } finally {
      dl.disabled = false
      dl.innerHTML = `${icon('download', 17)} Export now`
    }
  })

  redraw()
}

function drawPicker(body, years) {
  const el = body.querySelector('#ex-picker')
  const n = istNow()
  if (S.mode === 'day') {
    el.innerHTML = `<div class="field"><label for="ex-day">Date</label><input class="input" type="date" id="ex-day" max="${n.iso}" value="${S.day}" /></div>`
    el.querySelector('#ex-day').addEventListener('change', (e) => { if (e.target.value) { S.day = e.target.value; body.querySelector('#ex-range').innerHTML = `${icon('calendar', 13)} <b>${esc(range().label)}</b>`; body.dispatchEvent(new Event('ex-change')) } })
  } else if (S.mode === 'month') {
    const [sy, sm] = S.month.split('-').map(Number)
    el.innerHTML = `<div class="field-row">
        <div class="field"><label for="ex-m">Month</label><select class="select" id="ex-m">${MONTHS.map((m, i) => `<option value="${i + 1}" ${sm === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        <div class="field"><label for="ex-my">Year</label><select class="select" id="ex-my">${years.map((y) => `<option ${sy === y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      </div>`
    const upd = () => { S.month = `${el.querySelector('#ex-my').value}-${pad(el.querySelector('#ex-m').value)}`; body.dispatchEvent(new Event('ex-change')) }
    el.querySelector('#ex-m').addEventListener('change', upd)
    el.querySelector('#ex-my').addEventListener('change', upd)
  } else if (S.mode === 'year') {
    el.innerHTML = `<div class="field"><label for="ex-y">Year</label><select class="select" id="ex-y">${years.map((y) => `<option ${Number(S.year) === y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>`
    el.querySelector('#ex-y').addEventListener('change', (e) => { S.year = Number(e.target.value); body.dispatchEvent(new Event('ex-change')) })
  } else if (S.mode === 'custom') {
    el.innerHTML = `<div class="field-row">
        <div class="field"><label for="ex-from">From</label><input class="input" type="date" id="ex-from" max="${n.iso}" value="${S.from}" /></div>
        <div class="field"><label for="ex-to">To</label><input class="input" type="date" id="ex-to" max="${n.iso}" value="${S.to}" /></div>
      </div>`
    el.querySelector('#ex-from').addEventListener('change', (e) => { if (e.target.value) { S.from = e.target.value; body.dispatchEvent(new Event('ex-change')) } })
    el.querySelector('#ex-to').addEventListener('change', (e) => { if (e.target.value) { S.to = e.target.value; body.dispatchEvent(new Event('ex-change')) } })
  } else {
    el.innerHTML = `<p class="field-hint" style="margin:0">Exports everything in the CRM since the beginning.</p>`
  }
  if (!body.__exBound) {
    body.__exBound = true
    body.addEventListener('ex-change', () => {
      body.querySelector('#ex-range').innerHTML = `${icon('calendar', 13)} <b>${esc(range().label)}</b>`
      body.querySelectorAll('[data-count]').forEach((x) => (x.textContent = '…'))
      api('/admin/export/preview?' + query())
        .then((data) => {
          for (const [k, v] of Object.entries(data.counts || {})) {
            const c = body.querySelector(`[data-count="${k}"]`)
            if (c) c.textContent = Number(v).toLocaleString('en-IN')
          }
        })
        .catch(() => body.querySelectorAll('[data-count]').forEach((x) => (x.textContent = '—')))
    })
  }
}

function applyPreset(p) {
  const n = istNow()
  const set = (from, to) => { S.mode = 'custom'; S.from = from; S.to = to }
  if (p === 'today') { S.mode = 'day'; S.day = n.iso }
  else if (p === 'yesterday') { S.mode = 'day'; S.day = shift(n.iso, -1) }
  else if (p === 'week') set(shift(n.iso, -((n.dow + 6) % 7)), n.iso)
  else if (p === '7d') set(shift(n.iso, -6), n.iso)
  else if (p === '30d') set(shift(n.iso, -29), n.iso)
  else if (p === 'month') { S.mode = 'month'; S.month = `${n.y}-${pad(n.m)}` }
  else if (p === 'lastmonth') { const y = n.m === 1 ? n.y - 1 : n.y; const m = n.m === 1 ? 12 : n.m - 1; S.mode = 'month'; S.month = `${y}-${pad(m)}` }
  else if (p === 'year') { S.mode = 'year'; S.year = n.y }
  else if (p === 'lastyear') { S.mode = 'year'; S.year = n.y - 1 }
}
