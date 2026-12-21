// ===========================================================================
// MALHAR REALTY CRM — About & install screen
// ===========================================================================
import { state, api } from '../api.js'
import { icon, esc, toast } from '../ui.js'
import { ctx } from '../context.js'

let deferredPrompt = null
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferredPrompt = e
})

export function renderMore(view) {
  const u = state.user
  const roleLabel = u.role === 'admin' ? 'Administrator' : u.role === 'presales' ? 'Presales Employee' : 'Sales Employee'

  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-more-back aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title"><h2>About &amp; install</h2><p>MALHAR REALTY CRM</p></div>
    </header>
    <div class="page">
      <img class="about-logo" src="/static/brand/logo-full.png" alt="Malhar Realty – Let Us Guide You Home" />
      <section class="lead-hero">
        <div class="lh-top">
          <div class="lh-avatar" style="background:#fff"><img src="/static/brand/logo-mark.png" alt="" style="width:70%;height:70%;object-fit:contain" /></div>
          <div style="min-width:0;flex:1">
            <h1 style="font-size:17px;letter-spacing:.06em">MALHAR REALTY</h1>
            <div class="lh-id">Presales Lead Management CRM · v1.0</div>
          </div>
        </div>
        <div class="lh-status-row">
          <span class="lh-pill">${icon('user', 13)} ${esc(u.name)}</span>
          <span class="lh-pill">${esc(roleLabel)}</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-title">${icon('info', 14)} About this app</div>
        <p style="margin:0;font-size:12.5px;color:#4a5273;line-height:1.6;font-weight:500">
          Malhar Realty CRM helps the presales and sales team capture enquiries, track every lead from
          first call to booking, schedule follow-ups and monitor performance — from your phone.
        </p>
        <div class="divider"></div>
        <div class="info-grid">
          <div class="info-cell"><div class="info-label">Version</div><div class="info-value">1.0.0</div></div>
          <div class="info-cell"><div class="info-label">Type</div><div class="info-value">Progressive Web App</div></div>
          <div class="info-cell"><div class="info-label">Pipeline</div><div class="info-value">${esc(ctx.activePipeline().name)}</div></div>
          <div class="info-cell"><div class="info-label">Database</div><div class="info-value">Cloudflare D1</div></div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-title">${icon('download', 14)} Install on your phone</div>
        <p style="margin:0 0 10px;font-size:12.5px;color:#7e86a3;line-height:1.55">
          Install Malhar CRM on your Android or iPhone home screen for a full-screen, app-like experience.
        </p>
        <button class="btn btn-primary btn-block" type="button" id="install-btn">${icon('download', 16)} Install app</button>
        <p style="margin:10px 2px 0;font-size:11px;color:#9aa1ba;line-height:1.5">
          Android (Chrome): tap the menu ⋮ and choose <b>Add to Home screen</b> / <b>Install app</b>.<br/>
          iPhone (Safari): tap Share and choose <b>Add to Home Screen</b>.
        </p>
      </section>

      <button class="btn btn-danger btn-block" type="button" id="more-logout">${icon('logout', 16)} Logout</button>
      <p style="text-align:center;font-size:10.5px;color:#9aa1ba;margin:2px 0 0">MALHAR REALTY · © ${new Date().getFullYear()}</p>
    </div>`

  view.querySelector('[data-more-back]').addEventListener('click', () => {
    if (history.length > 1) history.back()
    else location.hash = '#/leads'
  })

  view.querySelector('#install-btn').addEventListener('click', async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt()
      await deferredPrompt.userChoice.catch(() => {})
      deferredPrompt = null
      return
    }
    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
      toast('Malhar CRM is already installed', 'ok')
      return
    }
    toast('Use your browser menu to “Add to Home screen”.', '')
  })

  view.querySelector('#more-logout').addEventListener('click', async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch (e) {}
    const mod = await import('../api.js')
    mod.clearSession()
    location.hash = '#/login'
    location.reload()
  })
}
