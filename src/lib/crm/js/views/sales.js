// ===========================================================================
// MALHAR REALTY CRM — Sales overview
// ===========================================================================
import { state, api, can, buildQuery } from '../api.js'
import {
  icon, esc, toast, fmtDate, fmtDateShort, skeletonCards, errorState, emptyState,
  avatarColor, initials, openSheet, closeSheet, formErrorHtml
} from '../ui.js'
import { ctx } from '../context.js'

const S = {
  period: 'all',
  summary: null,
  outcomes: [],
  loading: false,
  error: null,
  requestId: 0
}

export function renderSales(view) {
  view.innerHTML = `<section id="sales-view" aria-label="Sales">
    <div class="page" style="padding-top:12px">
      <div class="segmented" id="sales-period">
        <button type="button" data-period="all" class="${S.period === 'all' ? 'active' : ''}">All time</button>
        <button type="button" data-period="30d" class="${S.period === '30d' ? 'active' : ''}">30 days</button>
        <button type="button" data-period="7d" class="${S.period === '7d' ? 'active' : ''}">7 days</button>
        <button type="button" data-period="today" class="${S.period === 'today' ? 'active' : ''}">Today</button>
      </div>
      <div id="sales-slot">${S.loading && !S.summary ? `<div class="list-gap">${skeletonCards(3)}</div>` : ''}</div>
    </div>
  </section>`

  view.querySelectorAll('#sales-period [data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.period = btn.dataset.period
      view.querySelectorAll('#sales-period [data-period]').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      fetchSales(view, true)
    })
  })

  ctx.liveRefresh = () => fetchSales(view)
  fetchSales(view)
}

async function fetchSales(view, showSkeleton = false) {
  const reqId = ++S.requestId
  S.loading = true
  S.error = null
  const slot = view.querySelector('#sales-slot')
  if (slot && showSkeleton) slot.innerHTML = `<div class="list-gap">${skeletonCards(3)}</div>`

  try {
    const q = buildQuery({ period: S.period, pipeline_id: ctx.pipelineParam() })
    const [summary, sales] = await Promise.all([api('/reports/summary' + q), api('/reports/sales' + q)])
    if (reqId !== S.requestId) return
    S.summary = summary
    S.outcomes = sales.sales || []
    S.loading = false
    renderBody(view)
  } catch (err) {
    if (reqId !== S.requestId) return
    S.loading = false
    S.error = err.message || 'Unable to load sales data'
    if (slot) slot.innerHTML = errorState(S.error, 'data-sales-retry')
  }
}

function statCard(label, value, sub, tone, ico) {
  return `<div class="stat-card ${tone ? 'tone-' + tone : ''}">
    <div class="sc-top">
      <span class="sc-label">${esc(label)}</span>
      <span class="sc-ico">${icon(ico, 15)}</span>
    </div>
    <div class="sc-value">${esc(value)}</div>
    <div class="sc-sub">${esc(sub)}</div>
  </div>`
}

function renderBody(view) {
  const slot = view.querySelector('#sales-slot')
  if (!slot) return
  const s = S.summary
  if (!s) return

  const total = s.total || 0
  const sc = s.status_counts || {}
  const conv = s.conversion_rate || 0
  const pct = Math.max(0, Math.min(100, Math.round(conv)))

  const sourceMax = Math.max(1, ...(s.by_source || []).map((x) => x.c))
  const sourcesHtml = (s.by_source || []).length
    ? `<div class="bar-list">${s.by_source
        .map(
          (x) => `<div class="bar-row">
            <div class="br-head"><span class="br-name">${esc(x.name)}</span><span class="br-val">${x.c} · ${total ? Math.round((x.c / total) * 100) : 0}%</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round((x.c / sourceMax) * 100))}%"></div></div>
          </div>`
        )
        .join('')}</div>`
    : `<p style="margin:0;font-size:12.5px;color:#7e86a3">No source data yet.</p>`

  const empHtml = (s.by_employee || []).length
    ? s.by_employee
        .map(
          (e) => `<div class="emp-row">
            <div class="emp-avatar" style="background:${esc(avatarColor(null, e.name))}">${esc(initials(e.name))}</div>
            <div class="emp-main">
              <div class="emp-name">${esc(e.name)}</div>
              <div class="emp-sub">${esc(e.role === 'admin' ? 'Admin' : e.role === 'sales' ? 'Sales' : 'Presales')} · ${e.total} leads</div>
            </div>
            <div class="emp-stats">
              <div class="emp-stat"><b>${e.warm}</b><span>Warm</span></div>
              <div class="emp-stat"><b>${e.won}</b><span>Won</span></div>
              <div class="emp-stat"><b>${e.conversion_rate}%</b><span>Conv</span></div>
            </div>
          </div>`
        )
        .join('')
    : ``

  const outcomesHtml = S.outcomes.length
    ? `<div class="list-gap">${S.outcomes
        .slice(0, 25)
        .map(
          (o) => `<div class="sale-card" data-sale-lead="${o.lead_id}">
            <div class="sale-ico ${o.outcome === 'Won' ? 'win' : 'lost'}">${icon(o.outcome === 'Won' ? 'checkCircle' : 'xCircle', 18)}</div>
            <div class="sale-main">
              <div class="sale-name">${esc(o.lead_name)} <span style="font-weight:600;color:#7e86a3">#${esc(o.lead_code)}</span></div>
              <div class="sale-sub">${esc(o.sales_owner_name || 'Unassigned')} · ${esc(fmtDateShort(o.recorded_at))}</div>
            </div>
            <div class="sale-val">${o.outcome === 'Won' ? 'Won' : 'Lost'}${o.deal_value ? `<span>₹${Number(o.deal_value).toLocaleString('en-IN')}</span>` : ''}</div>
          </div>`
        )
        .join('')}</div>`
    : emptyState({
        iconName: 'wallet',
        title: 'No sales outcomes yet',
        text: 'Mark a lead as Won or Lost from its detail page to record an outcome here.'
      })

  slot.innerHTML = `
    <div class="hero-stat" style="--pct:${pct}%">
      <div class="hs-ring"><span>${conv}%</span></div>
      <div>
        <div class="hs-label">Conversion rate</div>
        <div class="hs-value">${sc.Win || 0} <span style="font-size:14px;font-weight:600;opacity:.8">won</span></div>
        <div class="hs-sub">${esc(s.period_label)} · ${total} total leads · ${s.closed_count || 0} closed</div>
      </div>
    </div>

    <div class="stat-grid" style="margin-top:10px">
      ${statCard('Total leads', total, 'All statuses', '', 'users')}
      ${statCard('Warm', sc.Warm || 0, 'Engaged', 'warm', 'trend')}
      ${statCard('Cold', sc.Cold || 0, 'Nurture', 'cold', 'clock')}
      ${statCard('Won', sc.Win || 0, 'Converted', 'win', 'checkCircle')}
      ${statCard('Lost', sc.Lost || 0, 'Dropped', 'lost', 'xCircle')}
      ${statCard('New', sc.New || 0, 'Fresh', 'new', 'star')}
      ${statCard('Pipeline value', '₹' + Number(s.pipeline_value || 0).toLocaleString('en-IN'), 'Won deals', 'win', 'wallet')}
      ${statCard('Conversion', conv + '%', 'Won ÷ total', '', 'chart')}
    </div>

    <div class="panel" style="margin-top:10px">
      <div class="panel-title">${icon('layers', 14)} Source-wise lead distribution</div>
      ${sourcesHtml}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('users', 14)} Employee-wise performance</div>
      ${empHtml || `<p style="margin:0;font-size:12.5px;color:#7e86a3">No employee data yet.</p>`}
    </div>

    <div class="panel">
      <div class="panel-title">${icon('wallet', 14)} Recorded sales outcomes <span class="panel-extra">${S.outcomes.length}</span></div>
      ${outcomesHtml}
    </div>
  `

  slot.querySelectorAll('[data-sale-lead]').forEach((el) => {
    el.addEventListener('click', () => { location.hash = '#/lead/' + el.dataset.saleLead })
  })
}
