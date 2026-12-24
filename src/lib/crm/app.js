// ===========================================================================
// MALHAR REALTY — Presales CRM · application entry (router + shell)
// ===========================================================================
import { state, api, setSession, clearSession, restoreToken, can, isAdmin, loadMeta, buildQuery } from './js/api.js'
import { icon, toast, esc, openSheet, closeSheet, confirmSheet, avatarColor, playChime } from './js/ui.js'
import { ctx } from './js/context.js'
import { renderLogin } from './js/views/login.js'
import { renderLeads, markLeadsDirty } from './js/views/leads.js'
import { renderLeadDetail } from './js/views/leadDetail.js'
import { renderFollowups } from './js/views/followups.js'
import { renderReports } from './js/views/reports.js'
import { renderAdmin } from './js/views/admin.js'
import { renderMore } from './js/views/more.js'
import { renderNotifications } from './js/views/notifications.js'
import { renderMyReport } from './js/views/myReport.js'
import { renderVisits } from './js/views/visits.js'
import { renderProjects } from './js/views/projects.js'
import { renderBookings } from './js/views/bookings.js'
import { startPrivacyShield, stopPrivacyShield } from './js/privacy.js'
ctx.restartPrivacy = () => startPrivacyShield()
import { syncPushSilently, pushPermission, pushSupported, enablePush, disablePush } from './js/push.js'
import './js/views/leadForm.js'

const root = () => document.getElementById('root')

state.onUnauthorized = () => {
  clearSession()
  if (!location.hash.startsWith('#/login')) {
    location.hash = '#/login'
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseRoute() {
  const raw = (location.hash || '#/leads').replace(/^#/, '')
  const [path, qs] = raw.split('?')
  const params = new URLSearchParams(qs || '')
  const seg = path.split('/').filter(Boolean)
  return { path: '/' + seg.join('/'), seg, params }
}

function shellHtml() {
  return `<div class="app-shell">
    <div id="header-slot"></div>
    <main id="view" tabindex="-1"></main>
    <nav id="bottom-nav" class="bottom-nav" aria-label="Primary"></nav>
  </div>`
}

// ---------------------------------------------------------------------------
// Main blue header
// ---------------------------------------------------------------------------
function mainHeaderHtml() {
  const u = state.user
  const pipe = ctx.activePipeline()
  return `<header class="app-header" id="app-header">
    <div class="header-inner">
      <button class="hdr-btn hdr-menu" type="button" data-action="open-drawer" aria-label="Open menu">${icon('menu', 20)}</button>
      <div class="hdr-logo"><img src="/static/brand/logo-mark.png" alt="Malhar Realty" /></div>
      <div class="hdr-title">
        <div class="hdr-name">${esc(u.name)}</div>
        <div class="hdr-sub"><span class="hdr-pipe-dot"></span>${esc(pipe.name)} &bull; #${esc(pipe.code)}</div>
      </div>
      <button class="hdr-btn hdr-bell" type="button" data-action="open-notifications" aria-label="Notifications">${icon('bell', 19)}${ctx.unread ? `<span class="hdr-badge" id="hdr-badge">${ctx.unread > 99 ? '99+' : ctx.unread}</span>` : '<span class="hdr-badge" id="hdr-badge" hidden></span>'}</button>
      <button class="hdr-btn" type="button" data-action="open-pipeline" aria-label="Pipeline settings">${icon('settings', 19)}</button>
      <button class="hdr-btn" type="button" data-action="logout" aria-label="Logout">${icon('logout', 19)}</button>
    </div>
  </header>`
}

function subHeaderHtml(title, subtitle) {
  return `<header class="sub-header" id="app-header">
    <button class="back-btn" type="button" data-action="go-back" aria-label="Go back">${icon('chevronLeft', 20)}</button>
    <div class="sub-title">
      <h2>${esc(title)}</h2>
      ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
    </div>
    <span style="width:6px"></span>
  </header>`
}

// ---------------------------------------------------------------------------
// Bottom navigation
// ---------------------------------------------------------------------------
function bottomNavHtml(active) {
  const items = [
    { key: 'leads', label: 'Leads', ico: 'users', href: '#/leads' },
    { key: 'followups', label: 'Follow-ups', ico: 'bell', href: '#/followups' },
    { key: 'visits', label: 'Visit Done', ico: 'map', href: '#/visits' },
    { key: 'dashboard', label: 'Dashboard', ico: 'grid', href: '#/dashboard' },
    isAdmin()
      ? { key: 'bookings', label: 'Bookings', ico: 'receipt', href: '#/bookings' }
      : { key: 'my-report', label: 'My Report', ico: 'clipboard', href: '#/my-report' }
  ]
  // Side bar only (computers): the phone bottom bar has room for five tabs.
  if (isAdmin()) {
    items.push(
      { key: 'employees', label: 'Employees & distribution', ico: 'user', href: '#/admin/employees', side: true },
      { key: 'my-report', label: 'Team daily report', ico: 'clipboard', href: '#/my-report', side: true }
    )
  }
  const overdue = ctx.fuCounts.overdue || 0
  return items
    .map(
      (it) => `<a class="nav-item ${it.side ? 'nav-side' : ''} ${it.key === active ? 'active' : ''}" href="${it.href}" data-nav="${it.key}">
        <span class="nav-ico">${icon(it.ico, 21, it.key === active ? 2.3 : 2)}</span>
        <span>${esc(it.label)}</span>
        ${it.key === 'followups' && overdue > 0 ? `<span class="nav-badge">${overdue > 99 ? '99+' : overdue}</span>` : ''}
      </a>`
    )
    .join('')
}

// ---------------------------------------------------------------------------
// Drawer + sheets reachable from the header
// ---------------------------------------------------------------------------
function openDrawer() {
  closeSheet()
  const u = state.user
  const admin = isAdmin()
  const wrap = document.createElement('div')
  wrap.className = 'drawer-backdrop'
  wrap.innerHTML = `<aside class="drawer" role="dialog" aria-label="Menu">
    <div class="drawer-head">
      <div class="drawer-brand"><img src="/static/brand/logo-full.png" alt="Malhar Realty" /></div>
      <div class="dh-text">
        <div class="dh-name">${esc(u.name)}</div>
        <div class="dh-role">${esc(roleLabel(u.role))}</div>
        ${u.email ? `<div class="dh-role">${esc(u.email)}</div>` : ''}
      </div>
    </div>
    <div class="drawer-section">
      <div class="ds-title">Workspace</div>
      <a class="drawer-item" href="#/leads" data-drawer-link><span class="di-ico">${icon('users', 17)}</span>Leads<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/followups" data-drawer-link><span class="di-ico">${icon('bell', 17)}</span>Follow-ups${ctx.fuCounts.overdue ? `<span class="di-count" style="color:#c11f3e">${ctx.fuCounts.overdue} overdue</span>` : ''}</a>
      <a class="drawer-item" href="#/visits" data-drawer-link><span class="di-ico">${icon('map', 17)}</span>Visit Done</a>
      <a class="drawer-item" href="#/projects" data-drawer-link><span class="di-ico">${icon('building', 17)}</span>Projects</a>
      <a class="drawer-item" href="#/dashboard" data-drawer-link><span class="di-ico">${icon('grid', 17)}</span>${admin ? 'Dashboard' : 'My Dashboard'}</a>
      <a class="drawer-item" href="#/my-report" data-drawer-link><span class="di-ico">${icon('clipboard', 17)}</span>${admin ? 'Team daily report' : 'My Report (today)'}</a>
      <a class="drawer-item" href="#/notifications" data-drawer-link><span class="di-ico">${icon('bell', 17)}</span>Notifications${ctx.unread ? `<span class="di-count">${ctx.unread} new</span>` : ''}</a>
      <a class="drawer-item" href="#/more" data-drawer-link><span class="di-ico">${icon('info', 17)}</span>Account &amp; install</a>
    </div>
    ${
      admin
        ? `<div class="drawer-section">
      <div class="ds-title">Administration</div>
      <a class="drawer-item" href="#/bookings" data-drawer-link><span class="di-ico">${icon('receipt', 17)}</span>Bookings &amp; brokerage<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/admin/employees" data-drawer-link><span class="di-ico">${icon('user', 17)}</span>Employees &amp; distribution<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/admin/sources" data-drawer-link><span class="di-ico">${icon('layers', 17)}</span>Lead sources<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/admin/pipelines" data-drawer-link><span class="di-ico">${icon('settings', 17)}</span>Pipelines<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/admin/integrations" data-drawer-link><span class="di-ico">${icon('swap', 17)}</span>Integrations<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/admin/privacy" data-drawer-link><span class="di-ico">${icon('shield', 17)}</span>Privacy Shield<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
      <a class="drawer-item" href="#/admin/export" data-drawer-link><span class="di-ico">${icon('download', 17)}</span>Export data<span class="di-arrow">${icon('chevronRight', 15)}</span></a>
    </div>`
        : ''
    }
    <div class="drawer-section">
      <div class="ds-title">Account</div>
      <button class="drawer-item" type="button" data-action="open-pipeline"><span class="di-ico">${icon('swap', 17)}</span>Pipeline: ${esc(ctx.activePipeline().name)}</button>
      <button class="drawer-item" type="button" data-action="logout"><span class="di-ico">${icon('logout', 17)}</span>Logout</button>
    </div>
    <div class="drawer-foot" style="font-size:10.5px;color:#9aa1ba">MALHAR REALTY CRM · Let Us Guide You Home</div>
  </aside>`

  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) wrap.remove()
    const link = e.target.closest('[data-drawer-link]')
    if (link) wrap.remove()
    const act = e.target.closest('[data-action]')
    if (act) {
      wrap.remove()
      handleAction(act.dataset.action)
    }
  })
  document.body.appendChild(wrap)
}

function roleLabel(role) {
  return role === 'admin' ? 'Administrator' : role === 'presales' ? 'Presales Employee' : 'Sales Employee'
}

function openPipelineSheet() {
  const u = state.user
  const pipelines = (state.meta && state.meta.pipelines) || []
  const admin = isAdmin()
  if (!admin) {
    openSheet({
      title: 'Pipeline',
      bodyHtml: `<div class="row-card" style="box-shadow:none">
          <div class="rc-icon">${icon('layers', 19)}</div>
          <div class="rc-main">
            <div class="rc-title">${esc(u.pipeline_name || 'Presales Pipeline')} &bull; #${esc(u.pipeline_code || '—')}</div>
            <div class="rc-sub">Your assigned pipeline — contact an administrator to change it.</div>
          </div>
        </div>`
    })
    return
  }
  const current = state.pipelineFilter === 'all' ? 'all' : state.pipelineFilter || u.pipeline_id
  const rows = [
    `<button class="pipeline-opt ${current === u.pipeline_id ? 'selected' : ''}" data-pipe="${u.pipeline_id}">
      <span class="po-dot" style="background:${esc(u.pipeline_color || '#157a6b')}"></span>${esc(u.pipeline_name || 'My Pipeline')} <span class="po-meta">#${esc(u.pipeline_code || '')}</span>
    </button>`,
    ...pipelines
      .filter((p) => p.id !== u.pipeline_id)
      .map(
        (p) => `<button class="pipeline-opt ${current === p.id ? 'selected' : ''}" data-pipe="${p.id}">
          <span class="po-dot" style="background:${esc(p.color || '#157a6b')}"></span>${esc(p.name)} <span class="po-meta">#${esc(p.code)}</span>
        </button>`
      ),
    `<button class="pipeline-opt ${current === 'all' ? 'selected' : ''}" data-pipe="all">
      <span class="po-dot" style="background:#5b6488"></span>All Pipelines <span class="po-meta">Admin view</span>
    </button>`
  ].join('')

  const wrap = openSheet({
    title: 'Switch Pipeline',
    bodyHtml: `<p style="margin:0 2px 12px;font-size:12.5px;color:#7e86a3">Choose which pipeline to work on. This changes the leads, follow-ups, sales and reports you see.</p>
      <div class="pipeline-list">${rows}</div>`,
    onMount(el, close) {
      el.querySelectorAll('[data-pipe]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const v = btn.dataset.pipe
          state.pipelineFilter = v === 'all' ? 'all' : Number(v)
          // "own pipeline" is equivalent to default → keep explicit value for clarity
          close()
          toast('Pipeline switched', 'ok')
          if (ctx.appMarkLeadsDirty) ctx.appMarkLeadsDirty()
          if (ctx.refreshFollowupsBadge) ctx.refreshFollowupsBadge()
          ctx.rerender()
        })
      })
    }
  })
  return wrap
}

async function doLogout() {
  try {
    await disablePush()
  } catch (e) {
    /* ignore */
  }
  try {
    await api('/auth/logout', { method: 'POST' })
  } catch (e) {
    /* ignore */
  }
  ctx.leaveGuard = null
  stopPrivacyShield()
  clearSession()
  state.pipelineFilter = null
  state.meta = null
  location.hash = '#/login'
}

function handleAction(action) {
  if (action === 'open-drawer') openDrawer()
  else if (action === 'open-notifications') ctx.navigate('/notifications')
  else if (action === 'open-pipeline') openPipelineSheet()
  else if (action === 'logout') {
    confirmSheet({
      title: 'Logout',
      message: 'Are you sure you want to logout of MALHAR REALTY CRM?',
      confirmLabel: 'Logout',
      danger: true,
      onConfirm: doLogout
    })
  } else if (action === 'go-back') {
    if (history.length > 1) history.back()
    else ctx.navigate('/leads')
  }
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
let lastRouteKey = ''

function renderRoute() {
  const route = parseRoute()

  // ---------- login (full-screen, no shell) ----------
  if (!state.token || !state.user) {
    const r = root()
    r.innerHTML = '<div id="login-root" style="height:100%"></div>'
    renderLogin(document.getElementById('login-root'))
    return
  }

  const view = document.getElementById('view')
  const headerSlot = document.getElementById('header-slot')
  const navSlot = document.getElementById('bottom-nav')
  if (!view || !headerSlot) {
    // The persisted session became valid after a cold start — build the shell.
    root().innerHTML = shellHtml()
    return renderRoute()
  }

  navSlot.hidden = false

  // ---------- special full-screen routes ----------
  if (route.seg[0] === 'login') {
    location.hash = '#/leads'
    return
  }

  const seg = route.seg
  let activeNav = ''
  let showNav = true
  let headerMode = 'main'

  if (seg[0] === 'lead' && seg[1]) {
    activeNav = 'leads'
    showNav = false
    headerMode = 'none'
  } else if (seg[0] === 'admin' && (seg[1] || 'employees') === 'employees' && isAdmin() && window.matchMedia('(min-width: 900px)').matches) {
    activeNav = 'employees' // opened from the side bar, so keep the side bar
  } else if (seg[0] === 'admin') {
    activeNav = 'leads'
    showNav = false
    headerMode = 'none'
  } else if (['more', 'notifications', 'projects'].includes(seg[0])) {
    activeNav = ''
    showNav = false
    headerMode = 'none'
  } else if (seg[0] === 'followups') activeNav = 'followups'
  else if (seg[0] === 'visits') activeNav = 'visits'
  else if (seg[0] === 'dashboard' || seg[0] === 'reports') activeNav = 'dashboard'
  else if (seg[0] === 'bookings' || seg[0] === 'sales') activeNav = isAdmin() ? 'bookings' : 'dashboard'
  else if (seg[0] === 'my-report') activeNav = 'my-report'
  else activeNav = 'leads'

  // The action lock belongs to one lead screen only.
  if (seg[0] !== 'lead') ctx.leaveGuard = null

  // header — sub-pages render their own sticky sub-header inside #view
  if (headerMode === 'main') headerSlot.innerHTML = mainHeaderHtml()
  else headerSlot.innerHTML = ''

  // bottom nav
  navSlot.innerHTML = showNav ? bottomNavHtml(activeNav) : ''
  navSlot.style.display = showNav ? '' : 'none'
  view.style.paddingBottom = showNav ? '' : '12px'

  // Remember scroll for the main list
  const routeKey = location.hash
  if (lastRouteKey !== routeKey) {
    view.scrollTop = 0
    lastRouteKey = routeKey
  }

  // ---------- view renderers ----------
  ctx.liveRefresh = null // each live screen sets its own
  try {
    switch (seg[0]) {
      case 'leads':
        renderLeads(view)
        break
      case 'lead':
        renderLeadDetail(view, seg[1])
        break
      case 'followups':
        renderFollowups(view)
        break
      case 'sales':
      case 'bookings':
        renderBookings(view, seg[0] === 'sales' ? 'sales' : seg[1] || 'list')
        break
      case 'reports':
      case 'dashboard':
        renderReports(view)
        break
      case 'my-report':
        renderMyReport(view)
        break
      case 'visits':
        renderVisits(view)
        break
      case 'projects':
        renderProjects(view)
        break
      case 'admin':
        renderAdmin(view, seg[1] || 'employees')
        break
      case 'more':
        renderMore(view)
        break
      case 'notifications':
        renderNotifications(view)
        break
      default:
        renderLeads(view)
    }
  } catch (err) {
    console.error(err)
    view.innerHTML = `<div class="page"><div class="panel"><h4 style="margin:0 0 6px">Unable to render screen</h4>
      <p style="font-size:12.5px;color:#7e86a3;margin:0 0 10px">${esc(err && err.message ? err.message : 'Unexpected error')}</p>
      <button class="btn btn-primary btn-sm" onclick="location.reload()">Reload app</button></div></div>`
  }
}

// Header delegation (open drawer / pipeline / logout / back)
document.addEventListener('click', (e) => {
  const btn = e.target.closest('#header-slot [data-action]')
  if (!btn) return
  handleAction(btn.dataset.action)
})

// Follow-up badge refresh
async function refreshFollowupsBadge() {
  if (!state.token) return
  try {
    const q = buildQuery({ bucket: 'today', pipeline_id: ctx.pipelineParam() })
    const data = await api('/followups' + q)
    // counts are scoped (not affected by bucket); fall back to list length when missing
    ctx.fuCounts = data.counts || { today: 0, upcoming: 0, overdue: 0 }
    const nav = document.getElementById('bottom-nav')
    if (nav && nav.innerHTML) {
      const active = nav.querySelector('.nav-item.active')?.dataset.nav || 'leads'
      nav.innerHTML = bottomNavHtml(active)
    }
  } catch (e) {
    /* non-fatal */
  }
}
ctx.refreshFollowupsBadge = refreshFollowupsBadge

// Unread notification badge (polled + refreshed on push)
ctx.unread = 0
let lastUnread = null
async function refreshUnread() {
  if (!state.token) return
  try {
    applyUnread((await api('/notifications/unread-count')).unread)
  } catch (e) {
    /* non-fatal */
  }
}
function applyUnread(unread) {
  if (lastUnread !== null && unread > lastUnread) {
    markLeadsDirty()
    announceNewNotifications(unread - lastUnread)
  }
  lastUnread = unread
  ctx.unread = unread
  const badge = document.getElementById('hdr-badge')
  if (badge) {
    badge.hidden = !unread
    badge.textContent = unread > 99 ? '99+' : String(unread)
  }
}
ctx.refreshUnread = refreshUnread

/** Chime + toast with the newest notification's title. */
async function announceNewNotifications(count) {
  let latest = null
  try {
    const res = await api('/notifications?limit=1')
    latest = (res.notifications || res.items || [])[0] || null
  } catch (e) {
    /* ignore */
  }
  const urgent = latest && latest.type === 'followup_due'
  playChime(urgent ? 'urgent' : 'lead')
  if (document.visibilityState === 'visible') {
    toast(latest ? latest.title : `${count} new notification${count === 1 ? '' : 's'}`, urgent ? 'err' : 'ok')
  }
}
// ---------------------------------------------------------------------------
// Live data: every 5 seconds ask the server whether anything changed, and
// reload the open screen in place only when it did.
// ---------------------------------------------------------------------------
const LIVE_MS = 5000
let liveKey = null // what the open screen shows; null = unknown, so the first tick refreshes once
let liveBusy = false
let liveBuild = null // server version this tab started with
async function liveTick() {
  if (liveBusy || !state.token || !state.user || document.visibilityState !== 'visible') return
  liveBusy = true
  try {
    const { rev, unread, build } = await api('/live', { timeout: 8000 })
    applyUnread(unread)
    // A new version was deployed: load it, but never while someone is typing or in a form.
    if (build && !liveBuild) liveBuild = build
    if (build && build !== liveBuild && !document.querySelector('.sheet-backdrop') && !document.activeElement?.matches('input, textarea, select')) {
      ctx.suppressUnload = true
      location.reload()
      return
    }
    const key = `${rev}:${unread}`
    // Wait while a form is open or text is being selected; the next tick tries again.
    if (key !== liveKey && !document.querySelector('.sheet-backdrop') && !String(window.getSelection())) {
      refreshFollowupsBadge()
      if (!ctx.liveRefresh) markLeadsDirty()
      // false or an error = not refreshed yet, so the next tick tries again
      else if ((await ctx.liveRefresh()) === false) return
      liveKey = key
    }
  } catch (e) {
    /* offline or restarting: try again on the next tick */
  } finally {
    liveBusy = false
  }
}
setInterval(liveTick, LIVE_MS)
// "Due today" and "overdue" also change with the clock alone.
setInterval(() => {
  if (document.visibilityState === 'visible') refreshFollowupsBadge()
}, 60000)
document.addEventListener('visibilitychange', liveTick)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data || {}
    if (d.type === 'push-received') refreshUnread()
    if (d.type === 'navigate' && d.url) {
      const u = new URL(d.url)
      if (u.hash) location.hash = u.hash
    }
  })
}

/** Ask once per device to turn on Chrome notifications. */
function maybePromptPush() {
  if (!pushSupported() || pushPermission() !== 'default' || !window.isSecureContext) return
  if (localStorage.getItem('mr_push_prompted')) return
  localStorage.setItem('mr_push_prompted', '1')
  setTimeout(() => {
    openSheet({
      title: 'Turn on notifications?',
      bodyHtml: `<p style="margin:0 2px 6px;font-size:13px;color:#4a5273;line-height:1.55">Get a Chrome alert the moment a new lead is assigned to you, a Meta lead arrives, or a follow-up is due — even when this tab is closed.</p>`,
      footerHtml: `<button type="button" class="btn btn-ghost" data-close>Not now</button>
        <button type="button" class="btn btn-primary" id="push-yes">${icon('bell', 16)} Turn on</button>`,
      onMount(wrap, close) {
        wrap.querySelector('#push-yes').addEventListener('click', async () => {
          try {
            await enablePush()
            toast('Notifications turned on', 'ok')
          } catch (err) {
            toast(err.message, 'err')
          }
          closeSheet()
        })
      }
    })
  }, 1500)
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  ctx._rerender = renderRoute

  // Register service worker (PWA)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js?v=5', { scope: '/' }).catch(() => {})
    })
  }

  restoreToken()
  if (!state.token) {
    renderRoute()
    return
  }

  try {
    const me = await api('/auth/me')
    state.user = me.user
    state.permissions = me.permissions || []
    await loadMeta()
    await Promise.all([refreshFollowupsBadge(), refreshUnread()])
    syncPushSilently()
    startPrivacyShield()
  } catch (e) {
    clearSession()
    renderRoute()
    return
  }

  root().innerHTML = shellHtml()
  renderRoute()
}

// Re-render on hash change (unless the open lead still needs an action).
let currentHash = location.hash
window.addEventListener('hashchange', () => {
  if (!state.user) {
    currentHash = location.hash
    renderRoute()
    return
  }
  if (ctx.leaveGuard && location.hash !== currentHash && ctx.leaveGuard.blocks(location.hash)) {
    history.pushState(null, '', currentHash)
    ctx.leaveGuard.onBlocked()
    return
  }
  currentHash = location.hash
  // Returning to the lead list from a detail page must reflect any mutations
  if (parseRoute().seg[0] !== 'lead') markLeadsDirty()
  renderRoute()
  refreshFollowupsBadge()
})

// Called by views after mutations so badges stay current
export function appRefreshBadge() {
  refreshFollowupsBadge()
}
export function appRerender() {
  renderRoute()
}
export function appMarkLeadsDirty() {
  markLeadsDirty()
}
ctx.appRefreshBadge = appRefreshBadge
ctx.appMarkLeadsDirty = appMarkLeadsDirty

// Expose for views that need login transition
ctx._showShell = () => {
  root().innerHTML = shellHtml()
  renderRoute()
}

// Warn before closing the tab while a lead still needs an action.
window.addEventListener('beforeunload', (e) => {
  if (ctx.leaveGuard && !ctx.suppressUnload) {
    e.preventDefault()
    e.returnValue = ''
  }
})

window.__crmBoot = boot
boot()

// login view will call this after success
ctx.onLoggedIn = async () => {
  root().innerHTML = shellHtml()
  lastRouteKey = ''
  lastUnread = null
  liveKey = null
  currentHash = location.hash
  renderRoute()
  refreshFollowupsBadge()
  refreshUnread()
  syncPushSilently()
  maybePromptPush()
  startPrivacyShield()
}
