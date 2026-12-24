// ===========================================================================
// MALHAR REALTY CRM — Follow-ups view
// ===========================================================================
import { state, api, can, buildQuery } from '../api.js'
import {
  icon, esc, toast, initials, openSheet, closeSheet, confirmSheet, statusChip,
  fmtDate, fmtMobile, fmtWhen, fmtDateShort, dayMonth, dueBucket, avatarColor, skeletonCards,
  emptyState, errorState, formErrorHtml
} from '../ui.js'
import { ctx } from '../context.js'

const S = {
  bucket: 'today', // today | upcoming | overdue
  items: [],
  counts: { today: 0, upcoming: 0, overdue: 0 },
  loading: false,
  error: null,
  requestId: 0,
  loaded: false
}

export function renderFollowups(view) {
  view.innerHTML = `<section id="followups-view" aria-label="Follow-ups">
    <div class="page" style="padding-top:12px">
      <div class="segmented" id="fu-tabs">
        <button type="button" data-bucket="overdue" class=""><span class="seg-dot" style="width:6px;height:6px;border-radius:50%;background:#d72645;display:inline-block"></span>Overdue <span class="seg-count" id="fu-c-overdue">${S.counts.overdue}</span></button>
        <button type="button" data-bucket="today" class="active">Today <span class="seg-count" id="fu-c-today">${S.counts.today}</span></button>
        <button type="button" data-bucket="upcoming" class="">Upcoming <span class="seg-count" id="fu-c-upcoming">${S.counts.upcoming}</span></button>
      </div>
      <div id="fu-list-slot">${S.loading && !S.loaded ? `<div class="list-gap">${skeletonCards(3)}</div>` : ''}</div>
    </div>
  </section>`

  bindTabs(view)
  ctx.liveRefresh = () => fetchFollowups(view)
  fetchFollowups(view)
}

function bindTabs(view) {
  const tabs = view.querySelector('#fu-tabs')
  if (!tabs) return
  tabs.querySelectorAll('[data-bucket]').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.bucket = btn.dataset.bucket
      tabs.querySelectorAll('[data-bucket]').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      fetchFollowups(view, true)
    })
  })
}

async function fetchFollowups(view, showSkeleton = false) {
  const reqId = ++S.requestId
  S.loading = true
  S.error = null
  const slot = view.querySelector('#fu-list-slot')
  if (slot && showSkeleton) slot.innerHTML = `<div class="list-gap">${skeletonCards(3)}</div>`

  try {
    const data = await api('/followups' + buildQuery({ bucket: S.bucket, pipeline_id: ctx.pipelineParam() }))
    if (reqId !== S.requestId) return
    S.items = data.followups || []
    S.counts = data.counts || S.counts
    S.loading = false
    S.loaded = true
    // update counts
    const cToday = view.querySelector('#fu-c-today')
    const cUp = view.querySelector('#fu-c-upcoming')
    const cOver = view.querySelector('#fu-c-overdue')
    if (cToday) cToday.textContent = S.counts.today
    if (cUp) cUp.textContent = S.counts.upcoming
    if (cOver) cOver.textContent = S.counts.overdue
    if (ctx.refreshFollowupsBadge) ctx.refreshFollowupsBadge()
    renderList(view)
  } catch (err) {
    if (reqId !== S.requestId) return
    S.loading = false
    S.error = err.message || 'Unable to load follow-ups'
    if (slot) slot.innerHTML = errorState(S.error)
    decorate(view)
  }
}

function cardHtml(f) {
  const bucket = dueBucket(f.due_at)
  const color = avatarColor(f.avatar_color, f.lead_name)
  const badgeCls = bucket === 'overdue' ? 'overdue' : bucket === 'today' ? 'today' : 'upcoming'
  const badgeLabel = bucket === 'overdue' ? 'Overdue' : bucket === 'today' ? 'Today' : 'Upcoming'
  const canManage = can('followups.manage')
  return `<article class="fu-card" data-lead-open="${f.lead_id}">
    <div class="fu-avatar" style="background:${esc(color)}">${esc(initials(f.lead_name))}</div>
    <div class="fu-main">
      <div class="fu-name-row">
        <span class="fu-name">${esc(f.lead_name)}</span>
        ${statusChip(f.lead_status)}
      </div>
      <div class="fu-sub">
        <span>Lead #${esc(f.lead_code)}</span><span>·</span><span>${esc(fmtMobile(f.mobile) || '—')}</span>
      </div>
      ${f.note ? `<div class="fu-note-line">${esc(f.note)}</div>` : ''}
      <div class="fu-when-row">
        <span class="fu-when-badge ${badgeCls}">${icon('clock', 12)} ${badgeLabel} · ${esc(fmtDate(f.due_at))}</span>
        <span style="font-size:11px;color:#7e86a3;font-weight:600">${icon('user', 11)} ${esc(f.assigned_to_name || 'Unassigned')}</span>
      </div>
      ${canManage
        ? `<div class="fu-actions">
            <button class="btn btn-green btn-sm" type="button" data-fu-done="${f.id}">${icon('check', 14)} Mark done</button>
            <button class="btn btn-ghost btn-sm" type="button" data-fu-cancel="${f.id}">Cancel</button>
          </div>`
        : ''}
    </div>
  </article>`
}

function renderList(view) {
  const slot = view.querySelector('#fu-list-slot')
  if (!slot) return
  if (S.error) {
    slot.innerHTML = errorState(S.error)
  } else if (S.items.length === 0) {
    const texts = {
      today: { title: 'Nothing due today', text: 'You are all caught up — no follow-ups are due today.', ico: 'checkCircle' },
      upcoming: { title: 'No upcoming follow-ups', text: 'Schedule the next follow-up from a lead to see it here.', ico: 'calendar' },
      overdue: { title: 'No overdue follow-ups', text: 'Great work — every follow-up is on track.', ico: 'checkCircle' }
    }
    const t = texts[S.bucket] || texts.today
    slot.innerHTML = `<div class="panel" style="padding:0">${emptyState({ iconName: t.ico, title: t.title, text: t.text })}</div>`
  } else {
    slot.innerHTML = `<div class="list-gap">${S.items.map(cardHtml).join('')}</div>
      <p style="text-align:center;font-size:11px;color:#9aa1ba;margin:14px 0 0">Follow-ups are shown in IST (India Standard Time)</p>`
  }
  decorate(view)
}

function decorate(view) {
  const slot = view.querySelector('#fu-list-slot')
  if (!slot) return
  slot.querySelectorAll('.fu-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return
      location.hash = '#/lead/' + card.dataset.leadOpen
    })
  })
  slot.querySelectorAll('[data-fu-done]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      openCompleteSheet(view, btn.dataset.fuDone)
    })
  })
  slot.querySelectorAll('[data-fu-cancel]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      confirmSheet({
        title: 'Cancel follow-up',
        message: 'Remove this follow-up reminder? This cannot be undone.',
        confirmLabel: 'Cancel follow-up',
        danger: true,
        onConfirm: async () => {
          try {
            await api(`/followups/${btn.dataset.fuCancel}/cancel`, { method: 'POST' })
            toast('Follow-up cancelled', 'ok')
            fetchFollowups(view)
          } catch (err) {
            toast(err.message || 'Could not cancel follow-up', 'err')
          }
        }
      })
    })
  })
}

function openCompleteSheet(view, followupId) {
  openSheet({
    title: 'Complete follow-up',
    bodyHtml: `<div id="fu-comp-err"></div>
      <div class="field">
        <label for="fu-comp-outcome">Outcome / note</label>
        <textarea class="textarea" id="fu-comp-outcome" placeholder="e.g. Called customer — asked for brochure, follow up next week." maxlength="1000"></textarea>
      </div>
      <div class="field">
        <label for="fu-comp-next">Schedule next follow-up (optional)</label>
        <input class="input" id="fu-comp-next" type="datetime-local" />
      </div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-green" id="fu-comp-save">${icon('check', 16)} Mark completed</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#fu-comp-err')
      const saveBtn = wrap.querySelector('#fu-comp-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          const body = { outcome: wrap.querySelector('#fu-comp-outcome').value.trim() }
          const next = wrap.querySelector('#fu-comp-next').value
          if (next) body.next_due_at = next
          await api(`/followups/${followupId}/complete`, { method: 'POST', body })
          closeSheet()
          toast('Follow-up completed', 'ok')
          fetchFollowups(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not complete follow-up')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} Mark completed`
        }
      })
    }
  })
}
