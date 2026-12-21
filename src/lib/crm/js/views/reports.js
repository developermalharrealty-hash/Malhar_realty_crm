// ===========================================================================
// MALHAR REALTY CRM — Reports view (real DB-driven analytics)
// ===========================================================================
import { state, api, buildQuery } from '../api.js'
import {
  icon, esc, toast, fmtDate, fmtDateShort, errorState, emptyState, avatarColor, initials
} from '../ui.js'
import { ctx } from '../context.js'

const S = {
  period: 'all',
  summary: null,
  loading: false,
  error: null,
  requestId: 0
}

const DONUT_COLORS = {
  New: '#2f5fe0',
  Warm: '#e8a13a',
  Cold: '#5b8def',
  Win: '#12a150',
  Lost: '#d72645'
}

export function renderReports(view) {
  view.innerHTML = `<section id="reports-view" aria-label="Reports">
    <div class="page" style="padding-top:12px">
      <div class="segmented" id="reports-period">
        <button type="button" data-period="all" class="${S.period === 'all' ? 'active' : ''}">All time</button>
        <button type="button" data-period="30d" class="${S.period === '30d' ? 'active' : ''}">30 days</button>
        <button type="button" data-period="7d" class="${S.period === '7d' ? 'active' : ''}">7 days</button>
        <button type="button" data-period="today" class="${S.period === 'today' ? 'active' : ''}">Today</button>
      </div>
      <div id="reports-slot">${S.loading && !S.summary ? `<div class="sk-card" style="height:140px"></div><div class="sk-card" style="height:160px;margin-top:10px"></div>` : ''}</div>
    </div>
  </section>`

  view.querySelectorAll('#reports-period [data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.period = btn.dataset.period
      view.querySelectorAll('#reports-period [data-period]').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      fetchReports(view, true)
    })
  })

  fetchReports(view)
}

async function fetchReports(view, showSkeleton = false) {
  const reqId = ++S.requestId
  S.loading = true
  S.error = null
  const slot = view.querySelector('#reports-slot')
  if (slot && showSkeleton) {
    slot.innerHTML = `<div class="sk-card" style="height:140px"></div><div class="sk-card" style="height:160px;margin-top:10px"></div>`
  }
  try {
    const data = await api('/reports/summary' + buildQuery({ period: S.period, pipeline_id: ctx.pipelineParam() }))
    if (reqId !== S.requestId) return
    S.summary = data
    S.loading = false
    renderBody(view)
  } catch (err) {
    if (reqId !== S.requestId) return
    S.loading = false
    S.error = err.message || 'Unable to load reports'
    if (slot) slot.innerHTML = errorState(S.error, 'data-reports-retry')
  }
}

// ---------------------------------------------------------------------------
// Chart helpers (SVG, no external libs)
// ---------------------------------------------------------------------------
function donutGradient(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  if (!total) return 'conic-gradient(#e9ecf5 0% 100%)'
  const order = ['Win', 'Warm', 'Cold', 'New', 'Lost']
  let acc = 0
  const stops = []
  for (const k of order) {
    const v = counts[k] || 0
    if (!v) continue
    const from = (acc / total) * 360
    acc += v
    const to = (acc / total) * 360
    stops.push(`${DONUT_COLORS[k]} ${from.toFixed(2)}deg ${to.toFixed(2)}deg`)
  }
  return `conic-gradient(${stops.join(',')})`
}

function trendChart(trend) {
  if (!trend || trend.length === 0) return ''
  const W = 320
  const H = 112
  const padL = 4
  const padR = 4
  const padT = 10
  const padB = 20
  const max = Math.max(1, ...trend.map((t) => t.count))
  const n = trend.length
  const stepX = (W - padL - padR) / Math.max(1, n - 1)
  const x = (i) => padL + i * stepX
  const y = (v) => padT + (1 - v / max) * (H - padT - padB)

  const pts = trend.map((t, i) => [x(i), y(t.count)])
  // smooth path using catmull-rom-ish quadratic
  let line = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i - 1]
    const [cx, cy] = pts[i]
    const mx = (px + cx) / 2
    line += ` Q ${mx.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${((py + cy) / 2).toFixed(1)}`
    line += ` Q ${mx.toFixed(1)} ${cy.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)}`
  }
  const area = `${line} L ${pts[pts.length - 1][0].toFixed(1)} ${H - padB} L ${pts[0][0].toFixed(1)} ${H - padB} Z`

  const gridLines = [0.25, 0.5, 0.75, 1].map((f) => {
    const gy = padT + (1 - f) * (H - padT - padB)
    return `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="#edf0f8" stroke-width="1"/>`
  })

  const labels = trend
    .map((t, i) =>
      i % 3 === 0 || i === n - 1
        ? `<text x="${x(i).toFixed(1)}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}" font-size="8.5" fill="#9aa1ba" font-weight="600">${esc(t.label.split(' ')[0])}</text>`
        : ''
    )
    .join('')

  const dots = trend
    .map((t, i) => (t.count > 0 ? `<circle cx="${x(i).toFixed(1)}" cy="${y(t.count).toFixed(1)}" r="2.6" fill="#fff" stroke="#3b52e4" stroke-width="1.8"/>` : ''))
    .join('')

  return `<div class="trend-wrap">
    <svg class="trend-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Leads created in the last 14 days">
      <defs>
        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3b52e4" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#3b52e4" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${gridLines.join('')}
      <path d="${area}" fill="url(#trendFill)"/>
      <path d="${line}" fill="none" stroke="#3b52e4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${dots}
      ${labels}
    </svg>
  </div>`
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------
function renderBody(view) {
  const slot = view.querySelector('#reports-slot')
  if (!slot) return
  const s = S.summary
  if (!s) return

  const total = s.total || 0
  const sc = s.status_counts || {}
  const conv = s.conversion_rate || 0

  const legend = ['New', 'Warm', 'Cold', 'Win', 'Lost']
    .map(
      (k) => `<div class="dl-row"><i style="background:${DONUT_COLORS[k]}"></i>${k}<b>${sc[k] || 0}</b></div>`
    )
    .join('')

  const projectMax = Math.max(1, ...(s.by_project || []).map((x) => x.c))
  const projectsHtml = (s.by_project || []).length
    ? `<div class="bar-list">${s.by_project
        .map(
          (x) => `<div class="bar-row">
            <div class="br-head"><span class="br-name">${esc(x.name)}</span><span class="br-val">${x.c} · ${total ? Math.round((x.c / total) * 100) : 0}%</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round((x.c / projectMax) * 100))}%"></div></div>
          </div>`
        )
        .join('')}</div>`
    : `<p style="margin:0;font-size:12.5px;color:#7e86a3">No project data yet.</p>`

  const subMax = Math.max(1, ...(s.by_sub_source || []).map((x) => x.c))
  const subHtml = (s.by_sub_source || []).length
    ? `<div class="bar-list">${s.by_sub_source
        .map(
          (x) => `<div class="bar-row">
            <div class="br-head"><span class="br-name">${esc(x.name)}</span><span class="br-val">${x.c}</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round((x.c / subMax) * 100))}%;background:linear-gradient(90deg,#8b5cf6,#a78bfa)"></div></div>
          </div>`
        )
        .join('')}</div>`
    : `<p style="margin:0;font-size:12.5px;color:#7e86a3">No sub-source data yet.</p>`

  const empHtml = (s.by_employee || []).length
    ? s.by_employee
        .map(
          (e) => `<div class="emp-row">
            <div class="emp-avatar" style="background:${esc(avatarColor(null, e.name))}">${esc(initials(e.name))}</div>
            <div class="emp-main">
              <div class="emp-name">${esc(e.name)}</div>
              <div class="emp-sub">${e.total} leads · ${e.won} won · ${e.conversion_rate}% conversion</div>
            </div>
            <div class="emp-stats">
              <div class="emp-stat"><b>${e.warm}</b><span>Warm</span></div>
              <div class="emp-stat"><b>${e.cold}</b><span>Cold</span></div>
              <div class="emp-stat"><b>${e.won}</b><span>Won</span></div>
            </div>
          </div>`
        )
        .join('')
    : `<p style="margin:0;font-size:12.5px;color:#7e86a3">No employee performance data yet.</p>`

  const recent = (s.trend || []).slice(-14)
  const trendTotal = recent.reduce((a, b) => a + b.count, 0)

  slot.innerHTML = `
    <div class="hero-stat" style="--pct:${Math.max(0, Math.min(100, Math.round(conv)))}%">
      <div class="hs-ring"><span>${conv}%</span></div>
      <div>
        <div class="hs-label">Conversion rate</div>
        <div class="hs-value">${sc.Win || 0} <span style="font-size:14px;font-weight:600;opacity:.8">won</span></div>
        <div class="hs-sub">${esc(s.period_label)} · ${total} leads · ${s.closed_count || 0} closed</div>
      </div>
    </div>

    <div class="stat-grid" style="margin-top:10px">
      <div class="stat-card"><div class="sc-top"><span class="sc-label">Total leads</span><span class="sc-ico">${icon('users', 15)}</span></div><div class="sc-value">${total}</div><div class="sc-sub">${esc(s.period_label)}</div></div>
      <div class="stat-card tone-warm"><div class="sc-top"><span class="sc-label">Warm</span><span class="sc-ico">${icon('trend', 15)}</span></div><div class="sc-value">${sc.Warm || 0}</div><div class="sc-sub">${total ? Math.round(((sc.Warm || 0) / total) * 100) : 0}% of leads</div></div>
      <div class="stat-card tone-cold"><div class="sc-top"><span class="sc-label">Cold</span><span class="sc-ico">${icon('clock', 15)}</span></div><div class="sc-value">${sc.Cold || 0}</div><div class="sc-sub">${total ? Math.round(((sc.Cold || 0) / total) * 100) : 0}% of leads</div></div>
      <div class="stat-card tone-win"><div class="sc-top"><span class="sc-label">Won</span><span class="sc-ico">${icon('checkCircle', 15)}</span></div><div class="sc-value">${sc.Win || 0}</div><div class="sc-sub">₹${Number(s.pipeline_value || 0).toLocaleString('en-IN')}</div></div>
    </div>

    <div class="stat-grid" style="margin-top:9px">
      <div class="stat-card tone-lost"><div class="sc-top"><span class="sc-label">Lost</span><span class="sc-ico">${icon('xCircle', 15)}</span></div><div class="sc-value">${sc.Lost || 0}</div><div class="sc-sub">${total ? Math.round(((sc.Lost || 0) / total) * 100) : 0}% of leads</div></div>
      <div class="stat-card tone-new"><div class="sc-top"><span class="sc-label">New</span><span class="sc-ico">${icon('star', 15)}</span></div><div class="sc-value">${sc.New || 0}</div><div class="sc-sub">Fresh enquiries</div></div>
      <div class="stat-card"><div class="sc-top"><span class="sc-label">Closed</span><span class="sc-ico">${icon('check', 15)}</span></div><div class="sc-value">${s.closed_count || 0}</div><div class="sc-sub">Win + Lost</div></div>
      <div class="stat-card"><div class="sc-top"><span class="sc-label">Conversion</span><span class="sc-ico">${icon('chart', 15)}</span></div><div class="sc-value">${conv}%</div><div class="sc-sub">Won ÷ total</div></div>
    </div>

    <div class="panel" style="margin-top:10px">
      <div class="panel-title">${icon('trend', 14)} Lead trend <span class="panel-extra">last 14 days · ${trendTotal} leads</span></div>
      ${trendChart(recent)}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('chart', 14)} Lead status breakdown</div>
      <div class="donut-wrap">
        <div class="donut" style="background:${donutGradient(sc)}">
          <div class="donut-center"><div><b>${total}</b><span>Total</span></div></div>
        </div>
        <div class="donut-legend">${legend}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">${icon('building', 14)} Project-wise interest</div>
      ${projectsHtml}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('tag', 14)} Sub-source distribution</div>
      ${subHtml}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('users', 14)} Employee-wise performance</div>
      ${empHtml}
    </div>
  `
}

// Delegated retry handlers
document.addEventListener('click', (e) => {
  const view = document.getElementById('reports-view')
  if (!view) return
  if (e.target.closest('[data-reports-retry]')) {
    fetchReports(view, true)
  }
  const sv = document.getElementById('sales-view')
  if (sv && e.target.closest('[data-sales-retry]')) {
    // re-trigger via hash change is overkill; click the active period again
    const active = sv.querySelector('#sales-period .active')
    if (active) active.click()
  }
})
