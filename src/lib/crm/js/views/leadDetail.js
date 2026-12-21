// ===========================================================================
// MALHAR REALTY CRM — Lead details screen
// ===========================================================================
import { state, api, can, isAdmin, buildQuery } from '../api.js'
import {
  icon, esc, toast, initials, openSheet, closeSheet, confirmSheet, statusChip,
  fmtDate, fmtWhen, fmtDateShort, fmtTime, dayMonth, toLocalInput, avatarColor,
  formErrorHtml, clearFormErrors, setFieldError, STATUS_META, dueBucket, emptyState
} from '../ui.js'
import { ctx } from '../context.js'

let currentId = null
let data = null
let showMobile = false
let loadError = null

export function renderLeadDetail(view, id) {
  if (String(id) !== String(currentId)) {
    currentId = id
    data = null
    showMobile = false
    loadError = null
  }

  if (!data) {
    view.innerHTML = `<header class="sub-header">
        <button class="back-btn" type="button" data-action="go-back" aria-label="Back">${icon('chevronLeft', 20)}</button>
        <div class="sub-title"><h2>Lead details</h2><p>Loading…</p></div>
      </header>
      <div class="page"><div class="sk-card" style="height:120px"></div><div class="sk-card" style="height:210px"></div><div class="sk-card" style="height:120px"></div></div>`
    load(view, id)
    return
  }

  if (loadError) {
    view.innerHTML = `<header class="sub-header">
        <button class="back-btn" type="button" data-action="go-back" aria-label="Back">${icon('chevronLeft', 20)}</button>
        <div class="sub-title"><h2>Lead details</h2></div>
      </header>
      <div class="page"><div class="panel">${emptyState({
        iconName: 'alert',
        title: 'Unable to load lead',
        text: loadError,
        actionLabel: 'Retry',
        actionAttr: 'data-action="reload-lead"'
      })}</div></div>`
    bindDetailActions(view, id)
    return
  }

  const lead = data.lead
  const c = data.can || {}
  const color = avatarColor(lead.avatar_color, lead.name)

  const mobileDisplay = showMobile && lead.mobile ? lead.mobile : lead.mobile_masked
  const pendingFu = (data.followups || []).filter((f) => f.status === 'pending')

  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-action="go-back" aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title">
        <h2>Lead #${esc(lead.lead_code)}</h2>
        <p>${esc(lead.status)} · ${esc(lead.source_name || 'No source')}</p>
      </div>
      ${c.edit ? `<button class="back-btn" type="button" data-action="edit-lead" aria-label="Edit lead">${icon('note', 18)}</button>` : '<span style="width:6px"></span>'}
    </header>
    <div class="page">
      <section class="lead-hero" aria-label="Lead summary">
        <div class="lh-top">
          <div class="lh-avatar" style="background:${esc(color)}">${esc(initials(lead.name))}</div>
          <div style="min-width:0;flex:1">
            <h1>${esc(lead.name)}</h1>
            <div class="lh-id">Lead #${esc(lead.lead_code)}</div>
          </div>
        </div>
        <div class="lh-status-row">
          <span class="lh-pill status-chip ${STATUS_META[lead.status] ? STATUS_META[lead.status].cls : 'status-new'}"><i></i>${esc(lead.status)}</span>
          ${lead.project_name ? `<span class="lh-pill">${icon('building', 13)} ${esc(lead.project_name)}</span>` : ''}
          <span class="lh-pill">${icon('clock', 13)} ${esc(fmtDateShort(lead.created_at))}</span>
        </div>
      </section>

      <section class="quick-actions" aria-label="Quick actions">
        <button class="qa-btn qa-green" type="button" data-action="call">
          <span class="qa-ico">${icon('phone', 17)}</span>Call
        </button>
        <button class="qa-btn" type="button" data-action="change-status">
          <span class="qa-ico">${icon('swap', 17)}</span>Status
        </button>
        <button class="qa-btn qa-amber" type="button" data-action="add-remark">
          <span class="qa-ico">${icon('note', 17)}</span>Remark
        </button>
        <button class="qa-btn" type="button" data-action="schedule-followup">
          <span class="qa-ico">${icon('calendar', 17)}</span>Follow-up
        </button>
      </section>

      <section class="panel" aria-label="Customer details">
        <div class="panel-title">${icon('user', 14)} Customer details</div>
        <div class="info-grid">
          <div class="info-cell">
            <div class="info-label">Mobile</div>
            <div class="mobile-row">
              <span class="info-value mono accent" id="lead-mobile-value">${esc(mobileDisplay)}</span>
              ${c.reveal_mobile
                ? `<button class="reveal-btn" type="button" data-action="toggle-mobile">${icon('eye', 12)} ${showMobile ? 'Hide' : 'Show'}</button>`
                : `<span class="pill grey" title="Restricted">${icon('info', 11)} Restricted</span>`}
            </div>
          </div>
          <div class="info-cell">
            <div class="info-label">Lead source</div>
            <div class="info-value">${esc(lead.source_name || '—')}</div>
          </div>
          <div class="info-cell">
            <div class="info-label">Sub source</div>
            <div class="info-value">${esc(lead.sub_source_name || '—')}</div>
          </div>
          <div class="info-cell">
            <div class="info-label">Email</div>
            <div class="info-value">${esc(lead.email || '—')}</div>
          </div>
          <div class="info-cell">
            <div class="info-label">Presales owner</div>
            <div class="info-value">${esc(lead.presales_owner_name || 'Unassigned')}</div>
          </div>
          <div class="info-cell">
            <div class="info-label">Sales owner</div>
            <div class="info-value">${esc(lead.sales_owner_name || 'Unassigned')}</div>
          </div>
          <div class="info-cell">
            <div class="info-label">Created on</div>
            <div class="info-value">${esc(fmtDate(lead.created_at))}</div>
          </div>
          <div class="info-cell">
            <div class="info-label">Project interest</div>
            <div class="info-value">${esc(lead.project_name || '—')}</div>
          </div>
        </div>
      </section>

      ${lead.meta ? `<section class="panel" aria-label="Meta lead details">
        <div class="panel-title">${icon('layers', 14)} Meta Lead Ads</div>
        <div class="info-grid">
          <div class="info-cell"><div class="info-label">Form</div><div class="info-value">${esc(lead.meta.form_name || '—')}</div></div>
          <div class="info-cell"><div class="info-label">Platform</div><div class="info-value">${esc(lead.meta.platform ? (lead.meta.platform === 'ig' ? 'Instagram' : lead.meta.platform === 'fb' ? 'Facebook' : lead.meta.platform) : '—')}</div></div>
          <div class="info-cell"><div class="info-label">Campaign</div><div class="info-value">${esc(lead.meta.campaign_name || '—')}</div></div>
          <div class="info-cell"><div class="info-label">Ad set</div><div class="info-value">${esc(lead.meta.adset_name || '—')}</div></div>
          <div class="info-cell wide"><div class="info-label">Ad</div><div class="info-value">${esc(lead.meta.ad_name || '—')}</div></div>
          ${(lead.meta.field_data || []).map((f) => `<div class="info-cell wide"><div class="info-label">${esc(String(f.name).replace(/_/g, ' '))}</div><div class="info-value multiline">${esc((f.values || []).join(', '))}</div></div>`).join('')}
        </div>
      </section>` : ''}

      <section class="panel" aria-label="Requirements">
        <div class="panel-title">${icon('building', 14)} Requirements &amp; interest</div>
        <div class="info-grid">
          <div class="info-cell wide">
            <div class="info-label">Customer requirements</div>
            <div class="info-value multiline ${lead.requirements ? '' : 'muted'}">${esc(lead.requirements || 'No requirements recorded yet.')}</div>
          </div>
          <div class="info-cell wide">
            <div class="info-label">Property / project interest</div>
            <div class="info-value multiline ${lead.property_interest ? '' : 'muted'}">${esc(lead.property_interest || 'No property interest recorded yet.')}</div>
          </div>
          <div class="info-cell wide">
            <div class="info-label">Internal remarks</div>
            <div class="info-value multiline ${lead.remarks ? '' : 'muted'}">${esc(lead.remarks || 'No remarks yet.')}</div>
            ${can('remarks.add') ? `<button class="btn btn-soft btn-sm" type="button" data-action="add-remark" style="margin-top:8px">${icon('plus', 14)} Add remark</button>` : ''}
          </div>
        </div>
      </section>

      <section class="panel" aria-label="Follow-ups">
        <div class="panel-title">${icon('calendar', 14)} Follow-ups <span class="panel-extra">${pendingFu.length} pending</span></div>
        ${pendingFu.length ? `<div class="fu-list">${pendingFu.map(followupItemHtml).join('')}</div>`
          : `<p style="margin:0;font-size:12.5px;color:#7e86a3">No pending follow-ups. Schedule one to keep this lead moving.</p>`}
        ${can('followups.manage') ? `<button class="btn btn-ghost btn-sm btn-block" type="button" data-action="schedule-followup" style="margin-top:10px">${icon('plus', 14)} Schedule follow-up</button>` : ''}
      </section>

      <section class="panel" aria-label="Activity history">
        <div class="panel-title">${icon('clock', 14)} Activity history <span class="panel-extra">${(data.activities || []).length} events</span></div>
        ${activityListHtml(data.activities || [])}
      </section>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:2px">
        ${c.assign ? `<button class="btn btn-ghost btn-sm" type="button" data-action="reassign" style="flex:1">${icon('swap', 15)} Reassign lead</button>` : ''}
        ${c.record_sale ? `<button class="btn btn-ghost btn-sm" type="button" data-action="record-outcome" style="flex:1">${icon('wallet', 15)} Record outcome</button>` : ''}
      </div>
    </div>`

  bindDetailActions(view, id)
}

function followupItemHtml(f) {
  const dm = dayMonth(f.due_at)
  const bucket = dueBucket(f.due_at)
  const cls = bucket === 'overdue' ? 'is-overdue' : bucket === 'today' ? 'is-today' : ''
  return `<div class="fu-item ${cls}" data-followup-id="${f.id}">
    <div class="fu-date-col"><div class="fu-day">${dm.d}</div><div class="fu-mon">${dm.m}</div></div>
    <div class="fu-body">
      <div class="fu-when">${bucket === 'overdue' ? 'Overdue · ' : bucket === 'today' ? 'Today · ' : ''}${esc(fmtDate(f.due_at))}</div>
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
  if (type === 'Remark') return 'note'
  if (type === 'Follow Up') return 'calendar'
  if (type === 'Assignment') return 'swap'
  return 'trend'
}

function activityListHtml(list) {
  if (!list.length) {
    return `<p style="margin:0;font-size:12.5px;color:#7e86a3">No activity recorded yet.</p>`
  }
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
// Loading
// ---------------------------------------------------------------------------
async function load(view, id) {
  try {
    const res = await api('/leads/' + encodeURIComponent(id))
    data = res
    loadError = null
  } catch (err) {
    loadError = err.message || 'Unable to load this lead.'
  }
  if (String(currentId) === String(id)) {
    renderLeadDetail(view, id)
  }
}

function refresh(view) {
  load(view, currentId)
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
function bindDetailActions(view, id) {
  // header back button and general actions
  view.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const action = btn.dataset.action
      if (action === 'go-back') {
        if (history.length > 1) history.back()
        else location.hash = '#/leads'
        return
      }
      if (view.contains(btn) && btn.closest('.sub-header')) e.stopPropagation()
      handleDetailAction(view, id, action, btn)
    })
  })
}

async function handleDetailAction(view, id, action, btn) {
  if (!data) return
  const lead = data.lead
  const c = data.can || {}

  if (action === 'reload-lead') {
    data = null
    loadError = null
    renderLeadDetail(view, id)
    return
  }

  if (action === 'toggle-mobile') {
    showMobile = !showMobile
    renderLeadDetail(view, id)
    return
  }

  if (action === 'call') {
    if (!lead.mobile) {
      toast('Only the assigned owner or an administrator can view the full number.', 'err')
      return
    }
    window.location.href = 'tel:' + lead.mobile
    return
  }

  if (action === 'change-status') {
    if (!can('status.update')) { toast('You cannot update lead status.', 'err'); return }
    openStatusSheet(view, id, lead)
    return
  }

  if (action === 'add-remark') {
    if (!can('remarks.add')) { toast('You cannot add remarks.', 'err'); return }
    openRemarkSheet(view, id)
    return
  }

  if (action === 'schedule-followup') {
    if (!can('followups.manage')) { toast('You cannot schedule follow-ups.', 'err'); return }
    openFollowupSheet(view, id, lead)
    return
  }

  if (action === 'reassign') {
    openReassignSheet(view, id, lead)
    return
  }

  if (action === 'edit-lead') {
    ctx.openLeadForm && ctx.openLeadForm({ lead, onSaved: () => refresh(view) })
    return
  }

  if (action === 'record-outcome') {
    openOutcomeSheet(view, id, lead)
    return
  }

  if (action === 'complete-followup') {
    openCompleteSheet(view, id, btn.dataset.id)
    return
  }

  if (action === 'cancel-followup') {
    confirmSheet({
      title: 'Cancel follow-up',
      message: 'Remove this follow-up reminder from the lead?',
      confirmLabel: 'Cancel follow-up',
      danger: true,
      onConfirm: async () => {
        try {
          await api(`/followups/${btn.dataset.id}/cancel`, { method: 'POST' })
          toast('Follow-up cancelled', 'ok')
          if (ctx.refreshFollowupsBadge) ctx.refreshFollowupsBadge()
          refresh(view)
        } catch (err) {
          toast(err.message || 'Could not cancel follow-up', 'err')
        }
      }
    })
    return
  }
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------
function openStatusSheet(view, id, lead) {
  const statuses = ['New', 'Warm', 'Cold', 'Win', 'Lost']
  const canClose = can('sales.record')
  const options = statuses
    .map(
      (st) => `<button type="button" class="status-opt ${lead.status === st ? 'selected' : ''}" data-status="${st}" ${(st === 'Win' || st === 'Lost') && !canClose ? 'disabled' : ''}>
        <span class="so-radio"></span>
        <span><span class="so-name">${st}</span><span class="so-hint" style="display:block">${st === 'New' ? 'Fresh enquiry' : st === 'Warm' ? 'Engaged prospect' : st === 'Cold' ? 'Needs nurturing' : st === 'Win' ? 'Closed – Won' : 'Closed – Lost'}</span></span>
      </button>`
    )
    .join('')

  openSheet({
    title: 'Update lead status',
    bodyHtml: `<div id="status-err"></div>
      <div class="status-picker">${options}</div>
      <div class="field" style="margin-top:12px">
        <label for="status-note">Note (optional)</label>
        <textarea class="textarea" id="status-note" placeholder="Why is the status changing?"></textarea>
      </div>
      <div class="field" id="deal-value-field" hidden>
        <label for="deal-value">Deal value (₹)</label>
        <input class="input" id="deal-value" type="number" inputmode="numeric" min="0" placeholder="e.g. 5500000" />
        <span class="hint">Recorded against the sales outcome.</span>
      </div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="status-save">${icon('check', 16)} Update status</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#status-err')
      let selected = lead.status
      const saveBtn = wrap.querySelector('#status-save')
      const dealField = wrap.querySelector('#deal-value-field')
      const picker = wrap.querySelector('.status-picker')

      picker.addEventListener('click', (e) => {
        const opt = e.target.closest('[data-status]')
        if (!opt || opt.disabled) return
        selected = opt.dataset.status
        picker.querySelectorAll('.status-opt').forEach((o) => o.classList.remove('selected'))
        opt.classList.add('selected')
        dealField.hidden = !(selected === 'Win' || selected === 'Lost')
      })

      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        if (selected === lead.status) {
          errBox.innerHTML = formErrorHtml(`Lead is already marked ${lead.status}.`)
          return
        }
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          const body = { status: selected, note: wrap.querySelector('#status-note').value.trim() }
          if (selected === 'Win' || selected === 'Lost') {
            const dv = wrap.querySelector('#deal-value').value
            if (dv) body.deal_value = Number(dv)
          }
          await api(`/leads/${id}/status`, { method: 'POST', body })
          closeSheet()
          toast(`Status updated to ${selected}`, 'ok')
          refresh(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not update status')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} Update status`
        }
      })
    }
  })
}

function openRemarkSheet(view, id) {
  openSheet({
    title: 'Add remark',
    bodyHtml: `<div id="remark-err"></div>
      <div class="field">
        <label for="remark-text">Internal remark</label>
        <textarea class="textarea" id="remark-text" placeholder="e.g. Customer wants 2BHK, ready to visit this weekend." maxlength="2000"></textarea>
        <span class="hint">Visible to the CRM team only.</span>
      </div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="remark-save">${icon('check', 16)} Save remark</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#remark-err')
      const ta = wrap.querySelector('#remark-text')
      const saveBtn = wrap.querySelector('#remark-save')
      setTimeout(() => ta.focus(), 120)
      saveBtn.addEventListener('click', async () => {
        const text = ta.value.trim()
        errBox.innerHTML = ''
        if (!text) {
          errBox.innerHTML = formErrorHtml('Please write a remark before saving.')
          return
        }
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          await api(`/leads/${id}/remarks`, { method: 'POST', body: { remark: text } })
          closeSheet()
          toast('Remark saved', 'ok')
          refresh(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save remark')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} Save remark`
        }
      })
    }
  })
}

function defaultFollowupValue() {
  // tomorrow 10:00 IST
  const now = new Date(Date.now() + 330 * 60000 + 24 * 3600 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}T10:00`
}

function openFollowupSheet(view, id, lead) {
  openSheet({
    title: 'Schedule follow-up',
    bodyHtml: `<div id="fu-err"></div>
      <div class="field">
        <label for="fu-when-input">Follow-up date &amp; time</label>
        <input class="input" id="fu-when-input" type="datetime-local" value="${defaultFollowupValue()}" />
      </div>
      <div class="field">
        <label for="fu-note-input">Note</label>
        <textarea class="textarea" id="fu-note-input" placeholder="What needs to happen on this follow-up?" maxlength="1000"></textarea>
      </div>
      <p style="margin:0 2px;font-size:11.5px;color:#9aa1ba">${icon('info', 12)} Assigned to ${esc(state.user.name)}</p>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="fu-save">${icon('calendar', 16)} Schedule</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#fu-err')
      const saveBtn = wrap.querySelector('#fu-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const val = wrap.querySelector('#fu-when-input').value
        if (!val) {
          errBox.innerHTML = formErrorHtml('Please choose a date and time.')
          return
        }
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Scheduling…'
        try {
          await api('/followups', {
            method: 'POST',
            body: { lead_id: Number(id), due_at: val, note: wrap.querySelector('#fu-note-input').value.trim() }
          })
          closeSheet()
          toast('Follow-up scheduled', 'ok')
          if (ctx.refreshFollowupsBadge) ctx.refreshFollowupsBadge()
          refresh(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not schedule follow-up')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('calendar', 16)} Schedule`
        }
      })
    }
  })
}

function openCompleteSheet(view, leadId, followupId) {
  openSheet({
    title: 'Complete follow-up',
    bodyHtml: `<div id="comp-err"></div>
      <div class="field">
        <label for="comp-outcome">Outcome / note</label>
        <textarea class="textarea" id="comp-outcome" placeholder="e.g. Called customer, interested in 3BHK, wants site visit." maxlength="1000"></textarea>
      </div>
      <div class="field">
        <label for="comp-next">Schedule next follow-up (optional)</label>
        <input class="input" id="comp-next" type="datetime-local" />
        <span class="hint">Leave empty to close without a next follow-up.</span>
      </div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-green" id="comp-save">${icon('check', 16)} Mark completed</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#comp-err')
      const saveBtn = wrap.querySelector('#comp-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          const body = { outcome: wrap.querySelector('#comp-outcome').value.trim() }
          const next = wrap.querySelector('#comp-next').value
          if (next) body.next_due_at = next
          await api(`/followups/${followupId}/complete`, { method: 'POST', body })
          closeSheet()
          toast('Follow-up completed', 'ok')
          if (ctx.refreshFollowupsBadge) ctx.refreshFollowupsBadge()
          refresh(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not complete follow-up')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} Mark completed`
        }
      })
    }
  })
}

async function openReassignSheet(view, id, lead) {
  let meta = state.meta
  if (!meta) meta = await api('/admin/meta').catch(() => null)
  if (!meta) { toast('Could not load employees', 'err'); return }

  const presales = meta.employees.filter((e) => e.active && (e.role === 'presales' || e.role === 'admin'))
  const sales = meta.employees.filter((e) => e.active && (e.role === 'sales' || e.role === 'admin'))

  const opts = (list, current, noneLabel) =>
    `<option value="">${noneLabel}</option>` +
    list
      .map((e) => `<option value="${e.id}" ${e.id === current ? 'selected' : ''}>${esc(e.name)}${e.role === 'admin' ? ' (Admin)' : ''}</option>`)
      .join('')

  openSheet({
    title: 'Reassign lead',
    bodyHtml: `<div id="reassign-err"></div>
      <div class="field">
        <label for="re-presales">Presales owner</label>
        <select class="select" id="re-presales">${opts(presales, lead.presales_owner_id, 'Unassigned')}</select>
      </div>
      <div class="field">
        <label for="re-sales">Sales owner</label>
        <select class="select" id="re-sales">${opts(sales, lead.sales_owner_id, 'Unassigned')}</select>
        <span class="hint">Sales owners only see leads assigned to them.</span>
      </div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="re-save">${icon('swap', 16)} Reassign</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#reassign-err')
      const saveBtn = wrap.querySelector('#re-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          await api(`/leads/${id}/assign`, {
            method: 'POST',
            body: {
              presales_owner_id: wrap.querySelector('#re-presales').value ? Number(wrap.querySelector('#re-presales').value) : null,
              sales_owner_id: wrap.querySelector('#re-sales').value ? Number(wrap.querySelector('#re-sales').value) : null
            }
          })
          closeSheet()
          toast('Lead reassigned', 'ok')
          refresh(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not reassign lead')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('swap', 16)} Reassign`
        }
      })
    }
  })
}

function openOutcomeSheet(view, id, lead) {
  const current = lead.status === 'Win' || lead.status === 'Lost' ? lead.status : 'Win'
  openSheet({
    title: 'Record sales outcome',
    bodyHtml: `<div id="outcome-err"></div>
      <div class="segmented" id="outcome-seg">
        <button type="button" data-outcome="Win" class="${current === 'Win' ? 'active' : ''}">${icon('checkCircle', 15)} Won</button>
        <button type="button" data-outcome="Lost" class="${current === 'Lost' ? 'active' : ''}">${icon('xCircle', 15)} Lost</button>
      </div>
      <div class="field">
        <label for="outcome-value">Deal value (₹)</label>
        <input class="input" id="outcome-value" type="number" inputmode="numeric" min="0" placeholder="e.g. 5500000" />
      </div>
      <div class="field">
        <label for="outcome-notes">Notes</label>
        <textarea class="textarea" id="outcome-notes" placeholder="Booking details, reason for loss, etc."></textarea>
      </div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="outcome-save">${icon('check', 16)} Save outcome</button>`,
    onMount(wrap) {
      let outcome = current
      const seg = wrap.querySelector('#outcome-seg')
      const errBox = wrap.querySelector('#outcome-err')
      const saveBtn = wrap.querySelector('#outcome-save')
      seg.addEventListener('click', (e) => {
        const b = e.target.closest('[data-outcome]')
        if (!b) return
        outcome = b.dataset.outcome
        seg.querySelectorAll('button').forEach((x) => x.classList.remove('active'))
        b.classList.add('active')
      })
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          const body = { status: outcome, note: wrap.querySelector('#outcome-notes').value.trim() }
          const dv = wrap.querySelector('#outcome-value').value
          if (dv) body.deal_value = Number(dv)
          await api(`/leads/${id}/status`, { method: 'POST', body })
          closeSheet()
          toast(outcome === 'Win' ? 'Lead marked as Won' : 'Lead marked as Lost', 'ok')
          refresh(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save outcome')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} Save outcome`
        }
      })
    }
  })
}
