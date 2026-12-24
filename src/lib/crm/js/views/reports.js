// ===========================================================================
// MALHAR REALTY CRM — Dashboard (personal for employees, team-wide for admin)
// ===========================================================================
import { state, api, buildQuery } from '../api.js'
import {
  icon, esc, errorState, avatarColor, initials, sourceLogo, inr, STATUS_META
} from '../ui.js'
import { openLeadsWith } from './leads.js'
import { ctx } from '../context.js'

const S = {
  period: 'all',
  summary: null,
  loading: false,
  error: null,
  requestId: 0
}

export function renderReports(view) {
  view.innerHTML = `<section id="reports-view" aria-label="Reports">
    <div class="page" style="padding-top:12px">
      <div class="segmented" id="reports-period">
        <button type="button" data-period="all" class="${S.period === 'all' ? 'active' : ''}">All time</button>
        <button type="button" data-period="30d" class="${S.period === '30d' ? 'active' : ''}">30 days</button>
        <button type="button" data-period="7d" class="${S.period === '7d' ? 'active' : ''}">7 days</button>
        <button type="button" data-period="month" class="${S.period === 'month' ? 'active' : ''}">Month</button>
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

  ctx.liveRefresh = () => fetchReports(view)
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
    .map((t, i) => (t.count > 0 ? `<circle cx="${x(i).toFixed(1)}" cy="${y(t.count).toFixed(1)}" r="2.6" fill="#fff" stroke="#157a6b" stroke-width="1.8"/>` : ''))
    .join('')

  return `<div class="trend-wrap">
    <svg class="trend-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Leads created in the last 14 days">
      <defs>
        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#157a6b" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#157a6b" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${gridLines.join('')}
      <path d="${area}" fill="url(#trendFill)"/>
      <path d="${line}" fill="none" stroke="#157a6b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${dots}
      ${labels}
    </svg>
  </div>`
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------
const BOXES = [
  { key: 'all', label: 'Total leads', ico: 'users', color: '#157a6b' },
  { key: 'New', label: 'New', ico: 'star' },
  { key: 'Hot', label: 'Hot', ico: 'fire' },
  { key: 'Warm', label: 'Warm', ico: 'trend' },
  { key: 'Cold', label: 'Cold', ico: 'clock' },
  { key: 'Ringing', label: 'Ringing', ico: 'bell' },
  { key: 'Out of Service', label: 'Out of Service', ico: 'phoneOff' },
  { key: 'visits', label: 'Visit Done', ico: 'map', color: '#0d9488' },
  { key: 'Not Searching', label: 'Not Searching', ico: 'xCircle' },
  { key: 'Win', label: 'Won', ico: 'checkCircle' },
  { key: 'Lost', label: 'Lost', ico: 'alert' },
  { key: 'untouched', label: 'Action needed', ico: 'lock', color: '#d72645' }
]

function renderBody(view) {
  const slot = view.querySelector('#reports-slot')
  if (!slot) return
  const s = S.summary
  if (!s) return
  const admin = s.scope === 'team'
  const total = s.total || 0
  const sc = s.status_counts || {}
  const conv = s.conversion_rate || 0
  const t = s.today || {}

  const boxVal = (k) => (k === 'all' ? total : k === 'visits' ? s.visited_leads || 0 : k === 'untouched' ? s.untouched || 0 : sc[k] || 0)
  const boxes = BOXES.map((b) => {
    const color = b.color || (STATUS_META[b.key] ? STATUS_META[b.key].color : '#157a6b')
    const v = boxVal(b.key)
    return `<button type="button" class="dash-box" data-box="${esc(b.key)}" style="--bc:${color}">
      <span class="db-ico">${icon(b.ico, 15)}</span>
      <span class="db-val">${v}</span>
      <span class="db-label">${esc(b.label)}</span>
      ${total && b.key !== 'all' ? `<span class="db-pct">${Math.round((v / total) * 100)}%</span>` : ''}
    </button>`
  }).join('')

  const hot = (s.hot_leads || []).length
    ? `<div class="hot-list">${s.hot_leads.map((l) => `<a class="hot-row" href="#/lead/${l.id}">
        <span class="hr-avatar" style="background:${esc(avatarColor(l.avatar_color, l.name))}">${esc(initials(l.name))}</span>
        <span class="hr-main"><b>${esc(l.name)}</b><span>#${esc(l.lead_code)} · ${esc(l.project_name || 'No project')}${admin && l.presales_owner_name ? ' · ' + esc(l.presales_owner_name) : ''}</span></span>
        ${sourceLogo(l.source_icon || 'other', 22)}
        <span class="hr-go">${icon('chevronRight', 15)}</span>
      </a>`).join('')}</div>`
    : `<p class="muted-p">No hot leads right now. Mark interested customers as Hot (or log a Hot visit) to see them here.</p>`

  const barList = (rows, withLogo, color) => {
    if (!rows.length) return `<p class="muted-p">No data yet.</p>`
    const max = Math.max(1, ...rows.map((x) => x.c))
    return `<div class="bar-list">${rows.map((x) => `<div class="bar-row">
      <div class="br-head"><span class="br-name">${withLogo ? sourceLogo(x.icon || 'other', 16) + ' ' : ''}${esc(x.name)}</span><span class="br-val">${x.c} · ${total ? Math.round((x.c / total) * 100) : 0}%</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round((x.c / max) * 100))}%${color ? ';background:' + color : ''}"></div></div>
    </div>`).join('')}</div>`
  }

  const CH = { manual: ['Manual entry', 'manual'], meta: ['Meta Lead Ads', 'meta'], website: ['Website form', 'website'], instagram_bio: ['Instagram bio', 'instagram'], facebook_bio: ['Facebook bio', 'facebook'] }
  const channels = (s.by_channel || []).map((x) => ({ name: (CH[x.channel] || [x.channel])[0], icon: (CH[x.channel] || [])[1], c: x.c }))

  const empHtml = (s.by_employee || []).length
    ? s.by_employee.map((e) => `<div class="emp-row">
        <div class="emp-avatar" style="background:${esc(avatarColor(null, e.name))}">${esc(initials(e.name))}</div>
        <div class="emp-main"><div class="emp-name">${esc(e.name)}</div><div class="emp-sub">${e.total} leads · ${e.visited} visited · ${e.conversion_rate}% won</div></div>
        <div class="emp-stats">
          <div class="emp-stat"><b style="color:${STATUS_META.Hot.color}">${e.hot}</b><span>Hot</span></div>
          <div class="emp-stat"><b>${e.warm}</b><span>Warm</span></div>
          <div class="emp-stat"><b>${e.won}</b><span>Won</span></div>
        </div>
      </div>`).join('')
    : `<p class="muted-p">No employee data yet.</p>`

  const recent = (s.trend || []).slice(-14)
  const trendTotal = recent.reduce((a, b) => a + b.count, 0)

  slot.innerHTML = `
    <div class="dash-hello">
      <div><b>${admin ? 'Team dashboard' : 'My Dashboard'}</b><span>${esc(s.period_label)} · ${admin ? 'all employees' : 'your leads only'}</span></div>
      ${admin ? '' : `<a class="btn btn-soft btn-sm" href="#/my-report">${icon('clipboard', 14)} My Report</a>`}
    </div>

    <div class="today-strip">
      <a class="ts-item" href="#/my-report"><b>${t.calls || 0}</b><span>Calls today</span></a>
      <a class="ts-item" href="#/visits"><b>${t.visits || 0}</b><span>Visits today</span></a>
      <a class="ts-item" href="#/followups"><b>${t.followups_due || 0}</b><span>Follow-ups today</span></a>
      <a class="ts-item ${t.overdue ? 'bad' : ''}" href="#/followups"><b>${t.overdue || 0}</b><span>Overdue</span></a>
    </div>

    <div class="dash-grid">${boxes}</div>

    <div class="panel" style="margin-top:12px">
      <div class="panel-title">${icon('fire', 14)} Hot leads <span class="panel-extra">${sc.Hot || 0} total</span></div>
      ${hot}
    </div>

    ${admin ? `<div class="hero-stat" style="--pct:${Math.max(0, Math.min(100, Math.round(conv)))}%">
      <div class="hs-ring"><span>${conv}%</span></div>
      <div>
        <div class="hs-label">Conversion rate</div>
        <div class="hs-value">${sc.Win || 0} <span style="font-size:14px;font-weight:600;opacity:.8">won</span></div>
        <div class="hs-sub">${total} leads · ${inr(s.pipeline_value || 0)} booked value</div>
      </div>
    </div>` : ''}

    <div class="panel" style="margin-top:10px">
      <div class="panel-title">${icon('trend', 14)} Lead trend <span class="panel-extra">last 14 days · ${trendTotal} leads</span></div>
      ${trendChart(recent)}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('tag', 14)} Leads by source</div>
      ${barList(s.by_source || [], true)}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('swap', 14)} Came via</div>
      ${barList(channels, true, 'linear-gradient(90deg,#0d9488,#2dd4bf)')}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('building', 14)} Project-wise interest</div>
      ${barList(s.by_project || [], false)}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('users', 14)} ${admin ? 'Employee performance' : 'My performance'}</div>
      ${empHtml}
    </div>
  `
  slot.querySelectorAll('[data-box]').forEach((b) => b.addEventListener('click', () => openLeadsWith(b.dataset.box)))
}

// Delegated retry handlers
document.addEventListener('click', (e) => {
  const view = document.getElementById('reports-view')
  if (!view) return
  if (e.target.closest('[data-reports-retry]')) {
    fetchReports(view, true)
  }
})
