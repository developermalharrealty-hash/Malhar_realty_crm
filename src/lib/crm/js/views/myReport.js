// ===========================================================================
// MALHAR REALTY CRM — My Report (today's work) · Team daily report for admins
// ===========================================================================
import { api, isAdmin, buildQuery } from '../api.js'
import { icon, esc, errorState, fmtTime, avatarColor, initials, CALL_OUTCOMES, VISIT_CATEGORIES, STATUS_META } from '../ui.js'
import { ctx } from '../context.js'

const S = { date: null, userId: null, req: 0 }

function istToday() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
}
function shiftDay(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
function prettyDay(ymd) {
  const today = istToday()
  if (ymd === today) return 'Today'
  if (ymd === shiftDay(today, -1)) return 'Yesterday'
  const d = new Date(ymd + 'T00:00:00Z')
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function renderMyReport(view) {
  if (!S.date) S.date = istToday()
  const admin = isAdmin()
  view.innerHTML = `<section id="report-view" aria-label="Daily report">
    <div class="page" style="padding-top:12px">
      <div class="day-nav">
        <button type="button" class="icon-btn" data-day="-1" aria-label="Previous day">${icon('chevronLeft', 18)}</button>
        <label class="day-label">${icon('calendar', 15)}<span id="day-text">${esc(prettyDay(S.date))}</span>
          <input type="date" id="day-input" value="${S.date}" max="${istToday()}" aria-label="Choose date" /></label>
        <button type="button" class="icon-btn" data-day="1" aria-label="Next day" ${S.date >= istToday() ? 'disabled' : ''}>${icon('chevronRight', 18)}</button>
      </div>
      ${admin && S.userId ? `<button type="button" class="btn btn-ghost btn-sm" data-team-back style="margin-bottom:10px">${icon('chevronLeft', 14)} All employees</button>` : ''}
      <div id="report-slot"><div class="sk-card" style="height:120px"></div><div class="sk-card" style="height:200px;margin-top:10px"></div></div>
    </div>
  </section>`
  view.querySelectorAll('[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      const next = shiftDay(S.date, Number(b.dataset.day))
      if (next > istToday()) return
      S.date = next
      renderMyReport(view)
    })
  )
  view.querySelector('#day-input').addEventListener('change', (e) => {
    if (e.target.value) { S.date = e.target.value > istToday() ? istToday() : e.target.value; renderMyReport(view) }
  })
  view.querySelector('[data-team-back]')?.addEventListener('click', () => { S.userId = null; renderMyReport(view) })
  ctx.liveRefresh = () => load(view)
  load(view)
}

async function load(view) {
  const id = ++S.req
  const slot = view.querySelector('#report-slot')
  try {
    const data = await api('/reports/daily' + buildQuery({ date: S.date, user_id: S.userId }))
    if (id !== S.req || !slot.isConnected) return
    slot.innerHTML = data.mode === 'team' ? teamHtml(data) : singleHtml(data.report)
    slot.querySelectorAll('[data-user]').forEach((row) =>
      row.addEventListener('click', () => { S.userId = Number(row.dataset.user); renderMyReport(view) })
    )
  } catch (err) {
    if (id !== S.req) return
    slot.innerHTML = errorState(err.message || 'Could not load the report', 'data-report-retry')
    slot.querySelector('[data-report-retry]')?.addEventListener('click', () => load(view))
  }
}

function box(label, value, ico, color, sub = '') {
  return `<div class="rep-box" style="--bc:${color}"><span class="rb-ico">${icon(ico, 15)}</span><b>${value}</b><span>${esc(label)}</span>${sub ? `<em>${esc(sub)}</em>` : ''}</div>`
}

function singleHtml(r) {
  const callMax = Math.max(1, ...CALL_OUTCOMES.map((o) => r.calls[o.key] || 0))
  const outcomeBars = r.calls.total
    ? `<div class="bar-list">${CALL_OUTCOMES.filter((o) => r.calls[o.key]).map((o) => `<div class="bar-row">
        <div class="br-head"><span class="br-name">${icon(o.icon, 13)} ${esc(o.key)}</span><span class="br-val">${r.calls[o.key]}</span></div>
        <div class="bar-track"><div class="bar-fill tone-${o.tone}" style="width:${Math.max(5, Math.round((r.calls[o.key] / callMax) * 100))}%"></div></div>
      </div>`).join('')}</div>`
    : `<p class="muted-p">No calls logged on this day.</p>`
  const visitChips = r.visits.total
    ? `<div class="chip-row">${VISIT_CATEGORIES.filter((v) => r.visits[v.key]).map((v) => `<span class="visit-cat" style="--vc:${v.color}">${esc(v.key)} · ${r.visits[v.key]}</span>`).join('')}</div>`
    : `<p class="muted-p">No site visits on this day.</p>`
  const changes = Object.entries(r.status_changes || {})
  const changeChips = changes.length
    ? `<div class="chip-row">${changes.map(([k, n]) => `<span class="mini-chip active" style="--sc:${(STATUS_META[k] || {}).color || '#157a6b'}">${esc(k)} · ${n}</span>`).join('')}</div>`
    : `<p class="muted-p">No status changes.</p>`
  const tl = (r.timeline || []).length
    ? `<div class="timeline">${r.timeline.map((a) => `<a class="tl-item tl-link tl-${esc((a.type || '').toLowerCase())}" href="#/lead/${a.lead_id}">
        <span class="tl-ico">${icon({ Remark: 'note', Followup: 'calendar', Call: 'phone', Visit: 'map', Booking: 'receipt' }[a.type] || 'trend', 14)}</span>
        <div class="tl-body"><div class="tl-title">${esc(a.title)} · <span style="color:#157a6b">${esc(a.lead_name)}</span></div>
          ${a.detail ? `<div class="tl-detail">${esc(a.detail)}</div>` : ''}
          <div class="tl-meta"><span>#${esc(a.lead_code)}</span><span>·</span><span>${esc(fmtTime(a.created_at))}</span></div></div>
      </a>`).join('')}</div>`
    : `<p class="muted-p">Nothing recorded yet on this day.</p>`

  return `
    <div class="rep-head">
      <span class="emp-avatar" style="background:${esc(avatarColor(null, r.user.name))}">${esc(initials(r.user.name))}</span>
      <div><b>${esc(r.user.name)}</b><span>Work report · ${esc(prettyDay(S.date))}</span></div>
    </div>
    <div class="rep-grid">
      ${box('Leads received', r.leads_received, 'inbox', '#1f4fd8')}
      ${box('Calls made', r.calls.total, 'phone', '#0f9d55', `${r.calls.connected} connected`)}
      ${box('Follow-ups done', r.followups.done, 'checkCircle', '#157a6b')}
      ${box('Site visits', r.visits.total, 'map', '#0d9488')}
      ${box('Marked Hot', r.hot_marked, 'fire', STATUS_META.Hot.color)}
      ${box('Remarks', r.remarks, 'note', '#c2740a')}
    </div>
    <div class="pending-strip">
      <a href="#/followups">${icon('calendar', 14)} <b>${r.followups.due_today}</b> follow-ups still due</a>
      <a href="#/followups" class="${r.followups.overdue ? 'bad' : ''}">${icon('alert', 14)} <b>${r.followups.overdue}</b> overdue</a>
    </div>
    <div class="panel"><div class="panel-title">${icon('phone', 14)} Calls by outcome <span class="panel-extra">${r.calls.total} calls</span></div>${outcomeBars}</div>
    <div class="panel"><div class="panel-title">${icon('map', 14)} Site visits</div>${visitChips}</div>
    <div class="panel"><div class="panel-title">${icon('swap', 14)} Status updates</div>${changeChips}</div>
    <div class="panel"><div class="panel-title">${icon('clock', 14)} Work timeline <span class="panel-extra">${(r.timeline || []).length} actions</span></div>${tl}</div>`
}

function teamHtml(d) {
  const t = d.totals
  const rows = d.rows.length
    ? d.rows.map((r) => `<button type="button" class="team-row" data-user="${r.user.id}">
        <span class="emp-avatar" style="background:${esc(avatarColor(null, r.user.name))}">${esc(initials(r.user.name))}</span>
        <span class="tr-main"><b>${esc(r.user.name)}</b><span>${r.user.role === 'sales' ? 'Sales' : 'Presales'}</span></span>
        <span class="tr-cells">
          <span><b>${r.leads_received}</b>Leads</span>
          <span><b>${r.calls.total}</b>Calls</span>
          <span><b>${r.followups.done}</b>F-ups</span>
          <span><b>${r.visits.total}</b>Visits</span>
          <span><b style="color:${STATUS_META.Hot.color}">${r.hot_marked}</b>Hot</span>
        </span>
        <span class="tr-go">${icon('chevronRight', 15)}</span>
      </button>`).join('')
    : `<p class="muted-p">No active employees.</p>`
  return `
    <div class="rep-grid">
      ${box('Leads received', t.leads_received, 'inbox', '#1f4fd8')}
      ${box('Calls made', t.calls, 'phone', '#0f9d55', `${t.connected} connected`)}
      ${box('Follow-ups done', t.followups_done, 'checkCircle', '#157a6b')}
      ${box('Site visits', t.visits, 'map', '#0d9488')}
      ${box('Marked Hot', t.hot_marked, 'fire', STATUS_META.Hot.color)}
      ${box('Remarks', t.remarks, 'note', '#c2740a')}
    </div>
    <div class="panel" style="padding:6px 8px">
      <div class="panel-title" style="padding:6px 6px 2px">${icon('users', 14)} Employee-wise report <span class="panel-extra">tap for details</span></div>
      ${rows}
    </div>`
}
