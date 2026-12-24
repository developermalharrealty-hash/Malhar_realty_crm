// ===========================================================================
// MALHAR REALTY CRM — Notifications screen (+ Chrome notification switch)
// ===========================================================================
import { api } from '../api.js'
import { icon, esc, toast, fmtWhen, emptyState, errorState, skeletonCards, soundEnabled, setSoundEnabled, playChime } from '../ui.js'
import { ctx } from '../context.js'
import { enablePush, disablePush, isPushActive, pushPermission, pushSupported } from '../push.js'

const TYPE_ICON = { lead_new: 'users', lead_assigned: 'user', meta_lead: 'layers', form_lead: 'globe', followup_due: 'clock', visit: 'map', booking: 'receipt', system: 'info' }

export function renderNotifications(view) {
  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-nt-back aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title"><h2>Notifications</h2><p>Leads, assignments &amp; reminders</p></div>
      <button class="back-btn" type="button" data-nt-readall aria-label="Mark all read">${icon('check', 19)}</button>
    </header>
    <div class="page">
      <section class="panel" id="push-panel"><div class="sk-card" style="height:60px;margin:0"></div></section>
      <section class="panel" id="sound-panel">
        <div style="display:flex;align-items:center;gap:12px">
          <span class="rc-icon">${icon(soundEnabled() ? 'volume' : 'volumeOff', 18)}</span>
          <div style="flex:1;min-width:0">
            <div class="rc-title">Notification sound</div>
            <div class="rc-sub" style="white-space:normal">Chime for new leads, a stronger alert for due follow-ups while the CRM is open.</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-sound-test>${icon('volume', 14)} Test</button>
          <label class="switch" aria-label="Notification sound"><input type="checkbox" id="sound-toggle" ${soundEnabled() ? 'checked' : ''} /><span class="sw-track"></span></label>
        </div>
      </section>
      <div id="nt-list">${skeletonCards(4)}</div>
    </div>`

  view.querySelector('[data-nt-back]').addEventListener('click', () => {
    if (history.length > 1) history.back()
    else location.hash = '#/leads'
  })
  view.querySelector('[data-nt-readall]').addEventListener('click', async () => {
    try {
      await api('/notifications/read', { method: 'POST', body: { all: true } })
      toast('All notifications marked as read', 'ok')
      load(view)
      if (ctx.refreshUnread) ctx.refreshUnread()
    } catch (e) {
      toast(e.message, 'err')
    }
  })
  view.querySelector('#sound-toggle').addEventListener('change', (e) => {
    setSoundEnabled(e.target.checked)
    view.querySelector('#sound-panel .rc-icon').innerHTML = icon(e.target.checked ? 'volume' : 'volumeOff', 18)
    if (e.target.checked) playChime('lead', true)
    toast(e.target.checked ? 'Sound on' : 'Sound off', 'ok')
  })
  view.querySelector('[data-sound-test]').addEventListener('click', () => {
    playChime('lead', true)
    setTimeout(() => playChime('urgent', true), 1100)
  })
  renderPushPanel(view)
  ctx.liveRefresh = () => load(view)
  load(view)
}

async function renderPushPanel(view) {
  const panel = view.querySelector('#push-panel')
  if (!panel) return
  const supported = pushSupported()
  const active = supported ? await isPushActive() : false
  const perm = pushPermission()
  let status
  if (!supported) status = 'This browser does not support notifications. Use Google Chrome.'
  else if (!window.isSecureContext) status = 'Notifications need the secure https:// address of the CRM.'
  else if (perm === 'denied') status = 'Blocked in Chrome. Click the lock icon in the address bar → Notifications → Allow.'
  else if (active) status = 'On for this device. You will get alerts for new leads, assignments and follow-up reminders.'
  else status = 'Off on this device. Turn on to get instant alerts even when the CRM tab is closed.'

  panel.innerHTML = `<div style="display:flex;align-items:center;gap:12px">
      <span class="rc-icon">${icon('bell', 18)}</span>
      <div style="flex:1;min-width:0">
        <div class="rc-title">Chrome notifications</div>
        <div class="rc-sub" style="white-space:normal">${esc(status)}</div>
      </div>
      ${supported && perm !== 'denied' ? `<label class="switch" aria-label="Chrome notifications"><input type="checkbox" id="push-toggle" ${active ? 'checked' : ''} /><span class="sw-track"></span></label>` : ''}
    </div>
    ${active ? `<button type="button" class="btn btn-ghost btn-sm" id="push-test" style="margin-top:10px">${icon('bell', 14)} Send test notification</button>` : ''}`

  const toggle = panel.querySelector('#push-toggle')
  if (toggle) {
    toggle.addEventListener('change', async () => {
      toggle.disabled = true
      try {
        if (toggle.checked) {
          await enablePush()
          toast('Chrome notifications turned on', 'ok')
        } else {
          await disablePush()
          toast('Chrome notifications turned off', 'ok')
        }
      } catch (e) {
        toast(e.message || 'Could not change notifications', 'err')
      }
      renderPushPanel(view)
    })
  }
  panel.querySelector('#push-test')?.addEventListener('click', async () => {
    try {
      await api('/notifications/test', { method: 'POST' })
      toast('Test sent — it should appear in a few seconds', 'ok')
    } catch (e) {
      toast(e.message, 'err')
    }
  })
}

async function load(view) {
  const box = view.querySelector('#nt-list')
  if (!box) return
  try {
    const data = await api('/notifications?limit=60')
    const list = data.notifications || []
    if (!list.length) {
      box.innerHTML = `<div class="panel">${emptyState({ iconName: 'bell', title: 'No notifications yet', text: 'New leads, assignments and follow-up reminders will appear here.' })}</div>`
      return
    }
    box.innerHTML = `<div class="list-gap">${list
      .map(
        (n) => `<button type="button" class="row-card nt-item ${n.read_at ? '' : 'unread'}" data-nt="${n.id}" data-url="${esc(n.url || '')}">
          <span class="rc-icon">${icon(TYPE_ICON[n.type] || 'bell', 17)}</span>
          <span class="rc-main">
            <span class="rc-title">${esc(n.title)}</span>
            <span class="rc-sub" style="white-space:normal">${esc(n.body)}</span>
            <span class="rc-sub" style="font-size:10.5px;margin-top:2px">${esc(fmtWhen(n.created_at))}</span>
          </span>
          ${n.read_at ? '' : '<span class="nt-dot" aria-label="Unread"></span>'}
        </button>`
      )
      .join('')}</div>`
    box.querySelectorAll('[data-nt]').forEach((el) => {
      el.addEventListener('click', async () => {
        if (el.classList.contains('unread')) {
          api('/notifications/read', { method: 'POST', body: { ids: [Number(el.dataset.nt)] } })
            .then(() => ctx.refreshUnread && ctx.refreshUnread())
            .catch(() => {})
        }
        const url = el.dataset.url || ''
        const hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''
        if (hash) location.hash = hash
      })
    })
  } catch (e) {
    box.innerHTML = errorState(e.message || 'Unable to load notifications')
    box.querySelector('[data-retry]')?.addEventListener('click', () => load(view))
  }
}
