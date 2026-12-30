// ===========================================================================
// MALHAR REALTY CRM — Lead details screen
//  • quick actions: call (with call log), status, visit done, follow-up, remark
//  • action lock: a new lead or a due follow-up must be actioned before leaving
//  • site visits, follow-ups, calls and the full activity timeline
// ===========================================================================
import { state, api, can, isAdmin, loadMeta } from '../api.js'
import {
  icon, esc, toast, initials, openSheet, closeSheet, confirmSheet, statusChip, sourceLogo,
  fmtDate, fmtMobile, fmtWhen, fmtDateShort, dayMonth, toLocalInput, avatarColor, formErrorHtml,
  STATUS_META, STATUS_ORDER, CLOSED_STATUSES, NOTE_REQUIRED, CALL_OUTCOMES, CONNECTED_CALL_STATUSES, VISIT_CATEGORIES, dueBucket, emptyState, telUrl, whatsappUrl
} from '../ui.js'
import { ctx } from '../context.js'

let currentId = null
let data = null
let showMobile = true
let loadError = null

export function renderLeadDetail(view, id) {
  if (String(id) !== String(currentId)) {
    currentId = id
    data = null
    showMobile = true
    loadError = null
  }
  ctx.liveRefresh = () => load(view, id)

  if (!data && !loadError) {
    view.innerHTML = `<header class="sub-header">
        <button class="back-btn" type="button" data-action="go-back" aria-label="Back">${icon('chevronLeft', 20)}</button>
        <div class="sub-title"><h2>Lead details</h2><p>Loading…</p></div>
      </header>
      <div class="page"><div class="sk-card" style="height:120px"></div><div class="sk-card" style="height:210px"></div><div class="sk-card" style="height:120px"></div></div>`
    bindDetailActions(view, id)
    load(view, id)
    return
  }

  if (loadError) {
    ctx.leaveGuard = null
    view.innerHTML = `<header class="sub-header">
        <button class="back-btn" type="button" data-action="go-back" aria-label="Back">${icon('chevronLeft', 20)}</button>
        <div class="sub-title"><h2>Lead details</h2></div>
      </header>
      <div class="page"><div class="panel">${emptyState({ iconName: 'alert', title: 'Unable to load lead', text: loadError, actionLabel: 'Retry', actionAttr: 'data-action="reload-lead"' })}</div></div>`
    bindDetailActions(view, id)
    return
  }

  const lead = data.lead
  const c = data.can || {}
  const color = avatarColor(lead.avatar_color, lead.name)
  const closed = CLOSED_STATUSES.includes(lead.status)
  const mobileDisplay = showMobile && lead.mobile ? fmtMobile(lead.mobile) : lead.mobile_masked
  const pendingFu = (data.followups || []).filter((f) => f.status === 'pending')
  const req = data.action_required
  const visits = data.visits || []
  const calls = data.calls || []

  const oldPage = view.querySelector('.lead-page')
  const sameLead = !!oldPage && oldPage.dataset.lead === String(lead.id)
  const scrolls = sameLead ? [...view.querySelectorAll('.lead-col, .lead-page .visit-list, .lead-page .fu-list, .lead-page .timeline')].map((el) => el.scrollTop) : []
  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-action="go-back" aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title">
        <h2>Lead #${esc(lead.lead_code)}</h2>
        <p>${esc(lead.status)} · ${esc(lead.source_name || 'No source')}</p>
      </div>
      ${c.edit ? `<button class="back-btn" type="button" data-action="edit-lead" aria-label="Edit lead">${icon('note', 18)}</button>` : '<span style="width:6px"></span>'}
    </header>
    <div class="page lead-page" data-lead="${lead.id}">
      ${req ? actionBannerHtml(req) : ''}
      <div class="lead-cols">
      <div class="lead-col">
      <section class="lead-hero" aria-label="Lead summary">
        <div class="lh-top">
          <div class="lh-avatar" style="background:${esc(color)}">${esc(initials(lead.name))}</div>
          <div style="min-width:0;flex:1">
            <h1>${esc(lead.name)}</h1>
            <div class="lh-id">Lead #${esc(lead.lead_code)} · ${esc(lead.channel_label || 'Manual entry')}</div>
          </div>
          <div class="lh-src" title="${esc(lead.source_name || '')}">${sourceLogo(lead.source_icon || 'other', 34)}</div>
        </div>
        <div class="lh-status-row">
          <span class="lh-pill status-chip ${STATUS_META[lead.status] ? STATUS_META[lead.status].cls : 'status-new'}"><i></i>${esc(lead.status)}</span>
          ${lead.project_name ? `<span class="lh-pill">${icon('building', 13)} ${esc(lead.project_name)}</span>` : ''}
          ${lead.visit_count ? `<span class="lh-pill">${icon('map', 13)} ${lead.visit_count} visit${lead.visit_count === 1 ? '' : 's'}</span>` : ''}
          <span class="lh-pill">${icon('clock', 13)} ${esc(fmtDateShort(lead.created_at))}</span>
        </div>
      </section>

      <section class="quick-actions qa-6" aria-label="Quick actions">
        <button class="qa-btn qa-green" type="button" data-action="call"><span class="qa-ico">${icon('phone', 17)}</span>Call</button>
        <button class="qa-btn" type="button" data-action="log-call"><span class="qa-ico">${icon('clipboard', 17)}</span>Log call</button>
        <button class="qa-btn" type="button" data-action="change-status"><span class="qa-ico">${icon('swap', 17)}</span>Status</button>
        <button class="qa-btn qa-hot" type="button" data-action="visit" ${closed ? 'disabled' : ''}><span class="qa-ico">${icon('map', 17)}</span>Visit done</button>
        <button class="qa-btn" type="button" data-action="schedule-followup" ${closed ? 'disabled' : ''}><span class="qa-ico">${icon('calendar', 17)}</span>Follow-up</button>
        <button class="qa-btn qa-amber" type="button" data-action="add-remark"><span class="qa-ico">${icon('note', 17)}</span>Remark</button>
      </section>

      <section class="panel" aria-label="Customer details">
        <div class="panel-title">${icon('user', 14)} Customer details</div>
        <div class="info-grid">
          <div class="info-cell">
            <div class="info-label">Mobile</div>
            <div class="mobile-row">
              <span class="info-value mono accent">${esc(mobileDisplay)}</span>
              ${whatsappUrl(lead.mobile) ? `<a class="wa-btn" href="${esc(whatsappUrl(lead.mobile))}" target="_blank" rel="noopener noreferrer" aria-label="Open WhatsApp chat with ${esc(lead.name)}">${sourceLogo('whatsapp', 22)} WhatsApp</a>` : ''}
              ${c.reveal_mobile ? `<button class="reveal-btn" type="button" data-action="toggle-mobile">${icon('eye', 12)} ${showMobile ? 'Hide' : 'Show'}</button>` : ''}
            </div>
          </div>
          <div class="info-cell">
            <div class="info-label">Lead source</div>
            <div class="info-value src-inline">${sourceLogo(lead.source_icon || 'other', 18)} ${esc(lead.source_name || '—')}</div>
          </div>
          <div class="info-cell" data-repeat><div class="info-label">Came via</div><div class="info-value">${esc(lead.channel_label || 'Manual entry')}</div></div>
          <div class="info-cell"><div class="info-label">Email</div><div class="info-value">${esc(lead.email || '—')}</div></div>
          <div class="info-cell"><div class="info-label">Presales owner</div><div class="info-value">${esc(lead.presales_owner_name || 'Unassigned')}${lead.assigned_via === 'auto' ? ' <span class="pill" style="font-size:9.5px">Auto</span>' : ''}</div></div>
          <div class="info-cell"><div class="info-label">Sales owner</div><div class="info-value">${esc(lead.sales_owner_name || 'Unassigned')}</div></div>
          <div class="info-cell"><div class="info-label">Last call</div><div class="info-value">${lead.last_call_at ? esc(lead.last_call_outcome) + ' · ' + esc(fmtWhen(lead.last_call_at)) : '—'}</div></div>
          <div class="info-cell"><div class="info-label">Created on</div><div class="info-value">${esc(fmtDate(lead.created_at))}</div></div>
        </div>
      </section>

      ${lead.form_info ? formInfoHtml(lead) : ''}
      ${lead.meta ? metaHtml(lead) : ''}

      <section class="panel" aria-label="Requirements">
        <div class="panel-title">${icon('building', 14)} Requirements &amp; remarks</div>
        <div class="info-grid">
          <div class="info-cell"><div class="info-label">Budget</div><div class="info-value">${esc(lead.budget || '—')}</div></div>
          <div class="info-cell"><div class="info-label">Configuration</div><div class="info-value">${esc(lead.configuration || '—')}</div></div>
          ${lead.requirements ? `<div class="info-cell wide"><div class="info-label">Other requirements</div><div class="info-value multiline">${esc(lead.requirements)}</div></div>` : ''}
          <div class="info-cell wide"><div class="info-label">Latest remark</div><div class="info-value multiline ${lead.remarks ? '' : 'muted'}">${esc(lead.remarks || 'No remarks yet.')}</div></div>
        </div>
      </section>
      </div>
      <div class="lead-col lead-col-work">
      <section class="panel" aria-label="Site visits">
        <div class="panel-title">${icon('map', 14)} Site visits <span class="panel-extra">${visits.length} done</span></div>
        ${visits.length ? `<div class="visit-list">${visits.map(visitItemHtml).join('')}</div>` : `<p class="muted-p">No site visit yet. After the customer visits, record which projects were shown and how it went.</p>`}
        ${closed ? '' : `<button class="btn btn-soft btn-sm btn-block" type="button" data-action="visit" data-repeat style="margin-top:10px">${icon('plus', 14)} Visit done</button>`}
      </section>

      <section class="panel" aria-label="Follow-ups">
        <div class="panel-title">${icon('calendar', 14)} Follow-ups <span class="panel-extra">${pendingFu.length} pending</span></div>
        ${pendingFu.length ? `<div class="fu-list">${pendingFu.map(followupItemHtml).join('')}</div>` : `<p class="muted-p">${closed ? 'This lead is closed.' : 'No pending follow-ups. Schedule one to keep this lead moving.'}</p>`}
        ${closed ? '' : `<button class="btn btn-ghost btn-sm btn-block" type="button" data-action="schedule-followup" data-repeat style="margin-top:10px">${icon('plus', 14)} Schedule follow-up</button>`}
      </section>


      </div>
      <div class="lead-col lead-col-history">
      <section class="panel lead-history" aria-label="Activity history">
        <div class="panel-title">${icon('clock', 14)} Activity history <span class="panel-extra">${calls.length} call${calls.length === 1 ? '' : 's'} · ${(data.activities || []).length} events</span></div>
        ${activityListHtml(data.activities || [])}
      </section>

      ${c.assign || c.booking ? `<div class="detail-foot">
        ${c.assign ? `<button class="btn btn-ghost btn-sm" type="button" data-action="reassign">${icon('swap', 15)} Reassign</button>` : ''}
        ${c.booking ? `<button class="btn btn-primary btn-sm" type="button" data-action="booking">${icon('receipt', 15)} Create booking</button>` : ''}
      </div>` : ''}
      </div>
      </div>
    </div>`
  // Desktop columns scroll on their own: a live refresh must not jump them to the top.
  if (sameLead) view.querySelectorAll('.lead-col, .lead-page .visit-list, .lead-page .fu-list, .lead-page .timeline').forEach((el, i) => { el.scrollTop = scrolls[i] || 0 })

  bindDetailActions(view, id)
  armGuard(view, id)
}

// ---------------------------------------------------------------------------
// Fragments
// ---------------------------------------------------------------------------
function actionBannerHtml(req) {
  if (req.reason === 'followup_due') {
    return `<div class="action-banner due" role="alert">
      <span class="ab-ico">${icon('bell', 18)}</span>
      <div><b>Follow-up due — update it before leaving</b><span>${esc(req.note || 'Scheduled follow-up')} · ${esc(fmtWhen(req.due_at))}. Log the call or mark the follow-up done.</span></div>
    </div>`
  }
  return `<div class="action-banner" role="alert">
    <span class="ab-ico">${icon('alert', 18)}</span>
    <div><b>New lead — take action first</b><span>Call the customer, update the status or add a remark before leaving this lead.</span></div>
  </div>`
}

function formInfoHtml(lead) {
  const f = lead.form_info
  const utm = f.utm ? Object.entries(f.utm).map(([k, v]) => `${k.replace('utm_', '')}: ${v}`).join(' · ') : ''
  return `<section class="panel" aria-label="Form details">
    <div class="panel-title">${sourceLogo(lead.source_icon || 'website', 16)} ${esc(lead.channel_label)}</div>
    <div class="info-grid">
      <div class="info-cell"><div class="info-label">Form</div><div class="info-value">${esc(f.form || '—')}</div></div>
      <div class="info-cell"><div class="info-label">Campaign</div><div class="info-value">${esc(utm || '—')}</div></div>
      ${f.message ? `<div class="info-cell wide"><div class="info-label">Customer message</div><div class="info-value multiline">${esc(f.message)}</div></div>` : ''}
      ${f.page_url ? `<div class="info-cell wide"><div class="info-label">Submitted from</div><div class="info-value multiline" style="font-size:12px">${esc(f.page_url)}</div></div>` : ''}
    </div>
  </section>`
}

function metaHtml(lead) {
  const m = lead.meta
  return `<section class="panel" aria-label="Meta lead details">
    <div class="panel-title">${sourceLogo('meta', 16)} Meta Lead Ads</div>
    <div class="info-grid">
      <div class="info-cell"><div class="info-label">Form</div><div class="info-value">${esc(m.form_name || '—')}</div></div>
      <div class="info-cell"><div class="info-label">Platform</div><div class="info-value src-inline">${m.platform === 'ig' ? sourceLogo('instagram', 16) + ' Instagram' : m.platform === 'fb' ? sourceLogo('facebook', 16) + ' Facebook' : esc(m.platform || '—')}</div></div>
      <div class="info-cell"><div class="info-label">Campaign</div><div class="info-value">${esc(m.campaign_name || '—')}</div></div>
      <div class="info-cell"><div class="info-label">Ad set</div><div class="info-value">${esc(m.adset_name || '—')}</div></div>
      <div class="info-cell wide"><div class="info-label">Ad</div><div class="info-value">${esc(m.ad_name || '—')}</div></div>
      ${(m.field_data || []).map((f) => `<div class="info-cell wide"><div class="info-label">${esc(String(f.name).replace(/_/g, ' '))}</div><div class="info-value multiline">${esc((f.values || []).join(', '))}</div></div>`).join('')}
    </div>
  </section>`
}

function visitCatColor(cat) {
  return (VISIT_CATEGORIES.find((v) => v.key === cat) || {}).color || '#157a6b'
}

function visitItemHtml(v) {
  const col = visitCatColor(v.category)
  return `<div class="visit-item">
    <div class="vi-top">
      <span class="visit-cat" style="--vc:${col}">${esc(v.category)}</span>
      <span class="vi-when">${esc(fmtWhen(v.visited_at))}</span>
    </div>
    <div class="vi-projects">${(v.projects || []).map((p) => `<span class="pill">${icon('building', 11)} ${esc(p)}</span>`).join('')}</div>
    ${v.remark ? `<div class="vi-remark">${esc(v.remark)}</div>` : ''}
    <div class="vi-meta">${icon('user', 11)} ${esc(v.created_by_name || '')}${v.next_followup_at ? ` · next follow-up ${esc(fmtWhen(v.next_followup_at))}` : ''}</div>
  </div>`
}

function followupItemHtml(f) {
  const dm = dayMonth(f.due_at)
  const bucket = dueBucket(f.due_at)
  const isDue = Date.parse(String(f.due_at).replace(' ', 'T') + 'Z') <= Date.now()
  const cls = bucket === 'overdue' || isDue ? 'is-overdue' : bucket === 'today' ? 'is-today' : ''
  return `<div class="fu-item ${cls}" data-followup-id="${f.id}">
    <div class="fu-date-col"><div class="fu-day">${dm.d}</div><div class="fu-mon">${dm.m}</div></div>
    <div class="fu-body">
      <div class="fu-when">${isDue ? 'Due now · ' : bucket === 'today' ? 'Today · ' : ''}${esc(fmtDate(f.due_at))}</div>
      ${f.note ? `<div class="fu-note">${esc(f.note)}</div>` : ''}
      <div class="fu-meta">${icon('user', 11)} ${esc(f.assigned_to_name || 'Unassigned')}</div>
      ${can('followups.manage') ? `<div class="fu-actions">
        <button class="btn btn-green btn-sm" type="button" data-action="complete-followup" data-id="${f.id}">${icon('check', 14)} Done</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="cancel-followup" data-id="${f.id}">Cancel</button>
      </div>` : ''}
    </div>
  </div>`
}

function activityIcon(type) {
  return { Remark: 'note', Followup: 'calendar', Call: 'phone', Visit: 'map', Booking: 'receipt', Integration: 'layers' }[type] || 'trend'
}

function activityListHtml(list) {
  if (!list.length) return `<p class="muted-p">No activity recorded yet.</p>`
  return `<div class="timeline">${list
    .map(
      (a) => `<div class="tl-item tl-${esc((a.type || '').toLowerCase().replace(/\s+/g, ''))}">
        <span class="tl-ico">${icon(activityIcon(a.type), 14)}</span>
        <div class="tl-body">
          <div class="tl-title">${esc(a.title)}</div>
          ${a.detail ? `<div class="tl-detail">${esc(a.detail)}</div>` : ''}
          <div class="tl-meta"><span>${esc(a.user_name || 'System')}</span><span>·</span><span>${esc(fmtWhen(a.created_at))}</span></div>
        </div>
      </div>`
    )
    .join('')}</div>`
}

// ---------------------------------------------------------------------------
// Action lock
// ---------------------------------------------------------------------------
function armGuard(view, id) {
  const req = data && data.action_required
  if (!req) {
    ctx.leaveGuard = null
    return
  }
  ctx.leaveGuard = {
    blocks: (hash) => !String(hash).startsWith('#/lead/' + id),
    onBlocked: () => openLockSheet(view, id)
  }
}

function openLockSheet(view, id) {
  const req = data && data.action_required
  if (!req) return
  const due = req.reason === 'followup_due'
  openSheet({
    title: due ? 'Update the follow-up first' : 'Take an action first',
    bodyHtml: `<div class="lock-head">${icon('lock', 22)}<p>${due
      ? 'This lead has a follow-up that is due. Log the call or mark the follow-up done (with the outcome) before leaving.'
      : 'This is a new lead. Call the customer, change the status or add a remark before leaving — every lead must be actioned.'}</p></div>
      <div class="lock-actions">
        <button type="button" class="btn btn-green" data-lock="log-call">${icon('phone', 16)} Log call</button>
        ${due ? `<button type="button" class="btn btn-primary" data-lock="complete">${icon('check', 16)} Mark follow-up done</button>` : `<button type="button" class="btn btn-primary" data-lock="change-status">${icon('swap', 16)} Change status</button>`}
        <button type="button" class="btn btn-soft" data-lock="visit">${icon('map', 16)} Visit done</button>
        ${due ? '' : `<button type="button" class="btn btn-ghost" data-lock="add-remark">${icon('note', 16)} Add remark</button>`}
      </div>`,
    onMount(wrap) {
      wrap.querySelectorAll('[data-lock]').forEach((b) =>
        b.addEventListener('click', () => {
          const a = b.dataset.lock
          closeSheet()
          if (a === 'complete') openCompleteSheet(view, id, req.followup_id)
          else handleDetailAction(view, id, a, b)
        })
      )
    }
  })
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
async function load(view, id) {
  try {
    data = await api('/leads/' + encodeURIComponent(id))
    loadError = null
  } catch (err) {
    data = null
    loadError = err.message || 'Unable to load this lead.'
  }
  if (String(currentId) === String(id) && location.hash.startsWith('#/lead/' + id)) renderLeadDetail(view, id)
}

function refresh(view) {
  if (ctx.appMarkLeadsDirty) ctx.appMarkLeadsDirty()
  if (ctx.refreshFollowupsBadge) ctx.refreshFollowupsBadge()
  load(view, currentId)
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
function bindDetailActions(view, id) {
  view.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const action = btn.dataset.action
      if (action === 'go-back') {
        if (ctx.leaveGuard) { openLockSheet(view, id); return }
        if (history.length > 1) history.back()
        else location.hash = '#/leads'
        return
      }
      if (btn.closest('.sub-header')) e.stopPropagation()
      handleDetailAction(view, id, action, btn)
    })
  })
}

async function handleDetailAction(view, id, action, btn) {
  if (action === 'reload-lead') {
    data = null
    loadError = null
    renderLeadDetail(view, id)
    return
  }
  if (!data) return
  const lead = data.lead

  if (action === 'toggle-mobile') {
    showMobile = !showMobile
    renderLeadDetail(view, id)
  } else if (action === 'call') {
    if (!lead.mobile) { toast('Mobile number not available.', 'err'); return }
    ctx.suppressUnload = true
    setTimeout(() => { ctx.suppressUnload = false }, 3000)
    window.location.href = telUrl(lead.mobile)
    setTimeout(() => openCallSheet(view, id, lead), 400)
  } else if (action === 'log-call') {
    openCallSheet(view, id, lead)
  } else if (action === 'change-status') {
    openStatusSheet(view, id, lead)
  } else if (action === 'visit') {
    openVisitSheet(view, id, lead)
  } else if (action === 'add-remark') {
    openRemarkSheet(view, id)
  } else if (action === 'schedule-followup') {
    openFollowupSheet(view, id)
  } else if (action === 'reassign') {
    openReassignSheet(view, id, lead)
  } else if (action === 'booking') {
    ctx.leaveGuard = null
    location.hash = '#/bookings/new?lead=' + lead.id
  } else if (action === 'edit-lead') {
    ctx.openLeadForm && ctx.openLeadForm({ lead, onSaved: () => refresh(view) })
  } else if (action === 'complete-followup') {
    openCompleteSheet(view, id, btn.dataset.id)
  } else if (action === 'cancel-followup') {
    confirmSheet({
      title: 'Cancel follow-up',
      message: 'Remove this follow-up reminder from the lead?',
      confirmLabel: 'Cancel follow-up',
      danger: true,
      onConfirm: async () => {
        try {
          await api(`/followups/${btn.dataset.id}/cancel`, { method: 'POST' })
          toast('Follow-up cancelled', 'ok')
          refresh(view)
        } catch (err) {
          toast(err.message || 'Could not cancel follow-up', 'err')
        }
      }
    })
  }
}

// ---------------------------------------------------------------------------
// Shared bits for sheets
// ---------------------------------------------------------------------------
function ymdIst(offsetDays, hh = 11, mm = 0) {
  const d = new Date(Date.now() + 330 * 60000 + offsetDays * 86400000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(hh)}:${pad(mm)}`
}

function nowLocalIst(plusMinutes = 0) {
  const d = new Date(Date.now() + (330 + plusMinutes) * 60000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/** "In 2 hours" is worked out when it is tapped, not when the sheet opened. */
const inTwoHours = () => nowLocalIst(120)
const todaySixPmPassed = () => ymdIst(0, 18) <= nowLocalIst()

function followupPickerHtml(idPrefix, label = 'Next follow-up', required = false) {
  return `<div class="field">
    <label for="${idPrefix}-next">${esc(label)}${required ? ' *' : ' (optional)'}</label>
    <div class="quick-dates" data-qd="${idPrefix}">
      <button type="button" data-v="${inTwoHours()}" data-in2h>In 2 hours</button>
      ${todaySixPmPassed() ? '' : `<button type="button" data-v="${ymdIst(0, 18)}">Today 6 PM</button>`}
      <button type="button" data-v="${ymdIst(1, 11)}">Tomorrow 11 AM</button>
      <button type="button" data-v="${ymdIst(2, 11)}">In 2 days</button>
      <button type="button" data-v="${ymdIst(7, 11)}">Next week</button>
    </div>
    <input class="input" id="${idPrefix}-next" type="datetime-local" min="${nowLocalIst()}" />
  </div>`
}

function bindQuickDates(wrap, idPrefix) {
  const box = wrap.querySelector(`[data-qd="${idPrefix}"]`)
  const input = wrap.querySelector(`#${idPrefix}-next`)
  if (!box || !input) return
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]')
    if (!b) return
    const on = b.classList.contains('active')
    box.querySelectorAll('button').forEach((x) => x.classList.remove('active'))
    if (on) { input.value = ''; return }
    if (b.hasAttribute('data-in2h')) b.dataset.v = inTwoHours()
    b.classList.add('active')
    input.value = b.dataset.v
  })
  input.addEventListener('input', () => box.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x.dataset.v === input.value)))
}

function busy(btn, on, label) {
  btn.disabled = on
  if (on) { btn.dataset.label = btn.innerHTML; btn.innerHTML = 'Saving…' } else if (btn.dataset.label) btn.innerHTML = label || btn.dataset.label
}

function statusOptionsHtml(current, list) {
  return list
    .map((st) => {
      const m = STATUS_META[st]
      return `<button type="button" class="status-opt ${current === st ? 'selected' : ''}" data-status="${esc(st)}">
        <span class="so-radio" style="--sc:${m.color}"></span>
        <span><span class="so-name">${esc(st)}</span><span class="so-hint" style="display:block">${esc(m.hint)}</span></span>
      </button>`
    })
    .join('')
}

// ---------------------------------------------------------------------------
// Log call
// ---------------------------------------------------------------------------
function openCallSheet(view, id, lead) {
  const leadClosed = CLOSED_STATUSES.includes(lead.status)
  const statusChips = (list, active) => list.map((s) => `<button type="button" class="mini-chip mini-chip-summary ${s === active ? 'active' : ''}" data-st="${esc(s)}" style="--sc:${STATUS_META[s].color}" title="${esc(STATUS_META[s].hint)}"><b>${esc(s)}</b><small>${esc(STATUS_META[s].hint)}</small></button>`).join('')
  openSheet({
    title: 'How did the call go?',
    bodyHtml: `<div id="call-err"></div>
      <div class="call-target">${sourceLogo(lead.source_icon || 'other', 22)}<b>${esc(lead.name)}</b><span>${esc(showMobile ? fmtMobile(lead.mobile) : lead.mobile_masked)}</span>
        <a class="btn btn-green btn-sm" href="${esc(telUrl(lead.mobile))}" id="call-dial">${icon('phone', 14)} Dial</a></div>
      <div class="field"><label>Call outcome *</label>
        <div class="outcome-grid" id="call-outcomes">${CALL_OUTCOMES.map((o) => `<button type="button" class="outcome-opt tone-${o.tone}" data-outcome="${esc(o.key)}">${icon(o.icon, 16)}<span>${esc(o.key)}</span></button>`).join('')}</div>
      </div>
      <div class="field" id="call-status-field" hidden><label id="call-status-label">Update status</label>
        <div class="chip-row" id="call-status"></div>
        <span class="hint" id="call-auto-hint"></span>
      </div>
      <div class="field"><label for="call-note">Note</label><textarea class="textarea" id="call-note" maxlength="1000" placeholder="What did the customer say?"></textarea></div>
      ${followupPickerHtml('call', 'Next follow-up / call back', !CLOSED_STATUSES.includes(lead.status))}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="call-save">${icon('check', 16)} Save call</button>`,
    onMount(wrap) {
      let outcome = null
      let status = null
      const err = wrap.querySelector('#call-err')
      const statusField = wrap.querySelector('#call-status-field')
      const hint = wrap.querySelector('#call-auto-hint')
      const syncHint = () => {
        const auto = leadClosed ? null
          : ['Ringing', 'Busy', 'Switched Off'].includes(outcome) && lead.status === 'New' ? 'Ringing'
            : ['Out of Service', 'Wrong Number'].includes(outcome) && ['New', 'Ringing'].includes(lead.status) ? 'Out of Service' : null
        hint.textContent = status ? (NOTE_REQUIRED.includes(status) ? 'Write the reason in the note.' : '') : auto ? `Status will change to “${auto}” automatically.` : ''
      }
      wrap.querySelector('#call-dial').addEventListener('click', () => {
        ctx.suppressUnload = true
        setTimeout(() => { ctx.suppressUnload = false }, 3000)
      })
      bindQuickDates(wrap, 'call')
      wrap.querySelector('#call-outcomes').addEventListener('click', (e) => {
        const b = e.target.closest('[data-outcome]')
        if (!b) return
        outcome = b.dataset.outcome
        wrap.querySelectorAll('.outcome-opt').forEach((x) => x.classList.toggle('selected', x === b))
        // Connected: every status. Nobody spoke: only Lost, and it is optional.
        const connected = outcome === 'Connected'
        const offered = connected ? CONNECTED_CALL_STATUSES : ['Lost']
        if (!offered.includes(status)) status = connected && !leadClosed && offered.includes(lead.status) ? lead.status : null
        wrap.querySelector('#call-status').innerHTML = statusChips(offered, status)
        wrap.querySelector('#call-status-label').textContent = `Update status ${connected && !leadClosed ? '*' : '(optional)'}`
        statusField.hidden = false
        syncHint()
        const next = wrap.querySelector('#call-next')
        if (['Ringing', 'Busy', 'Switched Off', 'Call Back Later'].includes(outcome) && !next.value) {
          const pick = outcome === 'Call Back Later' ? ymdIst(1, 11) : ymdIst(0, 18)
          const btn = wrap.querySelector(`[data-qd="call"] [data-v="${pick}"]`) || wrap.querySelector('[data-qd="call"] [data-in2h]')
          btn?.click()
        }
      })
      wrap.querySelector('#call-status').addEventListener('click', (e) => {
        const b = e.target.closest('[data-st]')
        if (!b) return
        const on = b.classList.contains('active')
        wrap.querySelectorAll('#call-status .mini-chip').forEach((x) => x.classList.remove('active'))
        status = on ? null : b.dataset.st
        if (!on) b.classList.add('active')
        syncHint()
      })
      const save = wrap.querySelector('#call-save')
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        if (!outcome) { err.innerHTML = formErrorHtml('Choose how the call went.'); return }
        if (outcome === 'Connected' && !leadClosed && !status) { err.innerHTML = formErrorHtml('Update the lead status.'); return }
        const note = wrap.querySelector('#call-note').value.trim()
        if (status && NOTE_REQUIRED.includes(status) && !note) { err.innerHTML = formErrorHtml(`Write the reason for marking this lead ${status}.`); return }
        const next = wrap.querySelector('#call-next').value
        if (!leadClosed && !CLOSED_STATUSES.includes(status) && !next) {
          err.innerHTML = formErrorHtml('Choose the next follow-up date.'); return
        }
        busy(save, true)
        try {
          const body = { outcome, note }
          if (status) body.status = status
          if (next && !(status && CLOSED_STATUSES.includes(status))) body.next_followup_at = next
          await api(`/leads/${id}/calls`, { method: 'POST', body })
          closeSheet()
          toast('Call logged', 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not save the call')
          busy(save, false)
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------
function openStatusSheet(view, id, lead) {
  const admin = isAdmin()
  const closedNow = CLOSED_STATUSES.includes(lead.status)
  if (closedNow && !admin) {
    toast('This lead is closed. Ask an administrator to reopen it.', 'err')
    return
  }
  openSheet({
    title: 'Update lead status',
    bodyHtml: `<div id="status-err"></div>
      <div class="status-picker two-col">${statusOptionsHtml(lead.status, STATUS_ORDER)}</div>
      <p class="rule-note" id="status-rule" hidden>${icon('lock', 12)} Closing a lead needs at least one logged call, site visit or completed follow-up, and any due follow-up must be updated first.</p>
      <div class="field" style="margin-top:12px">
        <label for="status-note" id="status-note-label">Note (optional)</label>
        <textarea class="textarea" id="status-note" placeholder="Why is the status changing?"></textarea>
      </div>
      <div id="status-fu">${followupPickerHtml('st', 'Schedule a follow-up')}</div>
      ${admin ? `<div class="field" id="deal-value-field" hidden>
        <label for="deal-value">Deal value (₹) — admin only</label>
        <input class="input" id="deal-value" type="number" inputmode="numeric" min="0" placeholder="e.g. 5500000" />
      </div>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="status-save">${icon('check', 16)} Update status</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#status-err')
      let selected = lead.status
      const save = wrap.querySelector('#status-save')
      bindQuickDates(wrap, 'st')
      const sync = () => {
        const closing = CLOSED_STATUSES.includes(selected)
        wrap.querySelector('#status-rule').hidden = !closing || admin
        wrap.querySelector('#status-fu').hidden = closing
        wrap.querySelector('#status-note-label').textContent = NOTE_REQUIRED.includes(selected) ? 'Reason *' : 'Note (optional)'
        const dv = wrap.querySelector('#deal-value-field')
        if (dv) dv.hidden = selected !== 'Win'
      }
      wrap.querySelector('.status-picker').addEventListener('click', (e) => {
        const opt = e.target.closest('[data-status]')
        if (!opt) return
        selected = opt.dataset.status
        wrap.querySelectorAll('.status-opt').forEach((o) => o.classList.toggle('selected', o === opt))
        sync()
      })
      sync()
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        if (selected === lead.status) { err.innerHTML = formErrorHtml(`Lead is already marked ${lead.status}.`); return }
        const note = wrap.querySelector('#status-note').value.trim()
        if (NOTE_REQUIRED.includes(selected) && !note) { err.innerHTML = formErrorHtml(`Write the reason for marking this lead ${selected}.`); return }
        busy(save, true)
        try {
          const body = { status: selected, note }
          const next = wrap.querySelector('#st-next').value
          if (next && !CLOSED_STATUSES.includes(selected)) body.next_followup_at = next
          const dv = wrap.querySelector('#deal-value')
          if (dv && dv.value && selected === 'Win') body.deal_value = Number(dv.value)
          await api(`/leads/${id}/status`, { method: 'POST', body })
          closeSheet()
          toast(`Status updated to ${selected}`, 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not update status')
          busy(save, false)
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Visit done
// ---------------------------------------------------------------------------
async function openVisitSheet(view, id, lead) {
  const meta = await loadMeta().catch(() => state.meta)
  const projects = ((meta && meta.projects) || []).filter((p) => p.active)
  const selected = new Set(lead.project_id ? [lead.project_id] : [])
  const optionsHtml = () => `<option value="">${selected.size ? 'Add another project' : 'Select project'}</option>` +
    projects.filter((p) => !selected.has(p.id)).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')
  const chipsHtml = () => projects.filter((p) => selected.has(p.id)).map((p) => `<button type="button" class="proj-chip active" data-pid="${p.id}" aria-label="Remove ${esc(p.name)}">${esc(p.name)} ${icon('x', 13)}</button>`).join('')
  openSheet({
    title: 'Visit done',
    bodyHtml: `<div id="visit-err"></div>
      <div class="field"><label for="visit-project-pick">Projects shown * <span class="hint" style="text-transform:none;letter-spacing:0">(you can add more than one)</span></label>
        <select class="select" id="visit-project-pick">${optionsHtml()}</select>
        <div class="proj-chips picked" id="visit-projects">${chipsHtml()}</div>
        <div class="add-proj" id="add-proj">
          <input class="input" id="new-proj" type="text" maxlength="80" placeholder="Project not listed? Type its name" />
          <button type="button" class="btn btn-soft btn-sm" id="new-proj-add">${icon('plus', 14)} Add</button>
        </div>
      </div>
      <div class="field"><label>Visit category *</label>
        <div class="visit-cats" id="visit-cats">${VISIT_CATEGORIES.map((v) => `<button type="button" class="visit-cat-opt" data-cat="${esc(v.key)}" style="--vc:${v.color}"><b>${esc(v.key)}</b><span>${esc(v.hint)}</span></button>`).join('')}</div>
      </div>
      <div class="field"><label for="visit-remark">Additional remark</label><textarea class="textarea" id="visit-remark" maxlength="2000" placeholder="What did the customer like? Budget, floor, family feedback…"></textarea></div>
      <div class="field"><label for="visit-at">Visit date &amp; time</label><input class="input" id="visit-at" type="datetime-local" value="${nowLocalIst()}" max="${nowLocalIst()}" /></div>
      <div id="visit-fu">${followupPickerHtml('visit', 'Next follow-up')}</div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="visit-save">${icon('check', 16)} Save visit</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#visit-err')
      let category = null
      bindQuickDates(wrap, 'visit')
      const box = wrap.querySelector('#visit-projects')
      const picker = wrap.querySelector('#visit-project-pick')
      const syncProjects = () => {
        box.innerHTML = chipsHtml()
        picker.innerHTML = optionsHtml()
      }
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pid]')
        if (!b) return
        selected.delete(Number(b.dataset.pid))
        syncProjects()
      })
      picker.addEventListener('change', () => {
        if (picker.value) selected.add(Number(picker.value))
        syncProjects()
      })
      wrap.querySelector('#new-proj-add').addEventListener('click', async () => {
        const input = wrap.querySelector('#new-proj')
        const name = input.value.trim()
        if (name.length < 2) { err.innerHTML = formErrorHtml('Type the project name to add it.'); return }
        try {
          const res = await api('/admin/projects', { method: 'POST', body: { name } })
          const p = res.project
          if (!projects.some((x) => x.id === p.id)) projects.push({ ...p, active: 1 })
          selected.add(p.id)
          syncProjects()
          input.value = ''
          err.innerHTML = ''
          loadMeta(true).catch(() => {})
          toast(res.existing ? `${p.name} selected` : `Project “${p.name}” added`, 'ok')
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not add project')
        }
      })
      wrap.querySelector('#visit-cats').addEventListener('click', (e) => {
        const b = e.target.closest('[data-cat]')
        if (!b) return
        category = b.dataset.cat
        wrap.querySelectorAll('.visit-cat-opt').forEach((x) => x.classList.toggle('selected', x === b))
        wrap.querySelector('#visit-fu label').textContent = category === 'Follow-up' ? 'Next follow-up *' : 'Next follow-up (optional)'
      })
      const save = wrap.querySelector('#visit-save')
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        if (!selected.size) { err.innerHTML = formErrorHtml('Select the projects shown to the customer.'); return }
        if (!category) { err.innerHTML = formErrorHtml('Choose the visit category.'); return }
        const next = wrap.querySelector('#visit-next').value
        if (category === 'Follow-up' && !next) { err.innerHTML = formErrorHtml('Choose the next follow-up date.'); return }
        busy(save, true)
        try {
          await api(`/leads/${id}/visits`, {
            method: 'POST',
            body: {
              project_ids: Array.from(selected),
              category,
              remark: wrap.querySelector('#visit-remark').value.trim(),
              visited_at: wrap.querySelector('#visit-at').value || undefined,
              next_followup_at: next || undefined
            }
          })
          closeSheet()
          toast('Site visit saved', 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not save the visit')
          busy(save, false)
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Remark / follow-up / complete / reassign
// ---------------------------------------------------------------------------
function openRemarkSheet(view, id) {
  openSheet({
    title: 'Add remark',
    bodyHtml: `<div id="remark-err"></div>
      <div class="field"><label for="remark-text">Internal remark</label>
        <textarea class="textarea" id="remark-text" placeholder="e.g. Customer wants 2BHK, ready to visit this weekend." maxlength="2000"></textarea>
        <span class="hint">Visible to the CRM team only.</span></div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="remark-save">${icon('check', 16)} Save remark</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#remark-err')
      const ta = wrap.querySelector('#remark-text')
      const save = wrap.querySelector('#remark-save')
      setTimeout(() => ta.focus(), 120)
      save.addEventListener('click', async () => {
        const text = ta.value.trim()
        err.innerHTML = ''
        if (!text) { err.innerHTML = formErrorHtml('Please write a remark before saving.'); return }
        busy(save, true)
        try {
          await api(`/leads/${id}/remarks`, { method: 'POST', body: { remark: text } })
          closeSheet()
          toast('Remark saved', 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not save remark')
          busy(save, false)
        }
      })
    }
  })
}

function openFollowupSheet(view, id) {
  openSheet({
    title: 'Schedule follow-up',
    bodyHtml: `<div id="fu-err"></div>
      ${followupPickerHtml('fu', 'Follow-up date & time', true)}
      <div class="field"><label for="fu-note-input">Note</label>
        <textarea class="textarea" id="fu-note-input" placeholder="What needs to happen on this follow-up?" maxlength="1000"></textarea></div>
      <p class="muted-p" style="font-size:11.5px">${icon('info', 12)} Assigned to ${esc(state.user.name)} · you'll get a reminder with sound when it is due.</p>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="fu-save">${icon('calendar', 16)} Schedule</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#fu-err')
      const save = wrap.querySelector('#fu-save')
      bindQuickDates(wrap, 'fu')
      wrap.querySelector(`[data-qd="fu"] [data-v="${ymdIst(1, 11)}"]`)?.click()
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        const val = wrap.querySelector('#fu-next').value
        if (!val) { err.innerHTML = formErrorHtml('Please choose a date and time.'); return }
        busy(save, true)
        try {
          await api('/followups', { method: 'POST', body: { lead_id: Number(id), due_at: val, note: wrap.querySelector('#fu-note-input').value.trim() } })
          closeSheet()
          toast('Follow-up scheduled', 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not schedule follow-up')
          busy(save, false)
        }
      })
    }
  })
}

function openCompleteSheet(view, leadId, followupId) {
  openSheet({
    title: 'Complete follow-up',
    bodyHtml: `<div id="comp-err"></div>
      <div class="field"><label for="comp-outcome">Outcome *</label>
        <textarea class="textarea" id="comp-outcome" placeholder="e.g. Spoke to customer, interested in 3BHK, wants a site visit on Sunday." maxlength="1000"></textarea></div>
      ${followupPickerHtml('comp', 'Schedule next follow-up')}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-green" id="comp-save">${icon('check', 16)} Mark completed</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#comp-err')
      const save = wrap.querySelector('#comp-save')
      bindQuickDates(wrap, 'comp')
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        const outcome = wrap.querySelector('#comp-outcome').value.trim()
        if (outcome.length < 3) { err.innerHTML = formErrorHtml('Write what happened on this follow-up.'); return }
        busy(save, true)
        try {
          const body = { outcome }
          const next = wrap.querySelector('#comp-next').value
          if (next) body.next_due_at = next
          await api(`/followups/${followupId}/complete`, { method: 'POST', body })
          closeSheet()
          toast('Follow-up completed', 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not complete follow-up')
          busy(save, false)
        }
      })
    }
  })
}

async function openReassignSheet(view, id, lead) {
  const meta = await loadMeta().catch(() => null)
  if (!meta) { toast('Could not load employees', 'err'); return }
  const presales = meta.employees.filter((e) => e.active && (e.role === 'presales' || e.role === 'admin'))
  const sales = meta.employees.filter((e) => e.active && (e.role === 'sales' || e.role === 'admin'))
  const opts = (list, current, noneLabel) =>
    `<option value="">${noneLabel}</option>` + list.map((e) => `<option value="${e.id}" ${e.id === current ? 'selected' : ''}>${esc(e.name)}${e.role === 'admin' ? ' (Admin)' : ''}</option>`).join('')
  openSheet({
    title: 'Reassign lead',
    bodyHtml: `<div id="reassign-err"></div>
      <div class="field"><label for="re-presales">Presales owner</label><select class="select" id="re-presales">${opts(presales, lead.presales_owner_id, 'Unassigned')}</select></div>
      <div class="field"><label for="re-sales">Sales owner</label><select class="select" id="re-sales">${opts(sales, lead.sales_owner_id, 'Unassigned')}</select></div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="re-save">${icon('swap', 16)} Reassign</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#reassign-err')
      const save = wrap.querySelector('#re-save')
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        busy(save, true)
        try {
          const v = (sel) => (wrap.querySelector(sel).value ? Number(wrap.querySelector(sel).value) : null)
          await api(`/leads/${id}/assign`, { method: 'POST', body: { presales_owner_id: v('#re-presales'), sales_owner_id: v('#re-sales') } })
          closeSheet()
          toast('Lead reassigned', 'ok')
          refresh(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not reassign lead')
          busy(save, false)
        }
      })
    }
  })
}

export { toLocalInput }
