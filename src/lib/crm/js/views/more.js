// ===========================================================================
// MALHAR REALTY CRM — About & install screen
// ===========================================================================
import { state, api, setSession } from '../api.js'
import { icon, esc, toast, formErrorHtml } from '../ui.js'
import { disablePush } from '../push.js'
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
      <div class="sub-title"><h2>Account &amp; install</h2><p>MALHAR REALTY CRM</p></div>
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
          <div class="info-cell"><div class="info-label">Username</div><div class="info-value">${esc(u.username)}</div></div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-title">${icon('user', 14)} Change password</div>
        <div id="pw-err"></div>
        <div class="field"><label for="pw-current">Current password</label><input class="input" id="pw-current" type="password" autocomplete="current-password" /></div>
        <div class="field"><label for="pw-new">New password</label><input class="input" id="pw-new" type="password" autocomplete="new-password" placeholder="Min 8 characters, letters + numbers" /></div>
        <div class="field"><label for="pw-confirm">Confirm new password</label><input class="input" id="pw-confirm" type="password" autocomplete="new-password" /></div>
        <button class="btn btn-primary btn-block" type="button" id="pw-save">${icon('check', 16)} Update password</button>
        <p class="field-hint">Changing your password signs you out on every other device.</p>
      </section>

      <a class="row-card" href="#/notifications">
        <span class="rc-icon">${icon('bell', 18)}</span>
        <span class="rc-main"><span class="rc-title">Notifications</span><span class="rc-sub">Chrome alerts for leads &amp; follow-ups</span></span>
        <span class="rc-right">${icon('chevronRight', 16)}</span>
      </a>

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

  const pwBtn = view.querySelector('#pw-save')
  pwBtn.addEventListener('click', async () => {
    const err = view.querySelector('#pw-err')
    err.innerHTML = ''
    const current = view.querySelector('#pw-current').value
    const next = view.querySelector('#pw-new').value
    const confirm = view.querySelector('#pw-confirm').value
    if (!current || !next) { err.innerHTML = formErrorHtml('Enter your current and new password.'); return }
    if (next.length < 8 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) { err.innerHTML = formErrorHtml('New password must be at least 8 characters with letters and numbers.'); return }
    if (next !== confirm) { err.innerHTML = formErrorHtml('New passwords do not match.'); return }
    pwBtn.disabled = true
    try {
      const res = await api('/auth/change-password', { method: 'POST', body: { current_password: current, new_password: next } })
      setSession(res.token, state.user, state.permissions)
      view.querySelectorAll('#pw-current,#pw-new,#pw-confirm').forEach((i) => (i.value = ''))
      toast('Password updated', 'ok')
    } catch (e) {
      err.innerHTML = formErrorHtml(e.message || 'Could not update password')
    } finally {
      pwBtn.disabled = false
    }
  })

  view.querySelector('#more-logout').addEventListener('click', async () => {
    try {
      await disablePush()
    } catch (e) {}
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch (e) {}
    const mod = await import('../api.js')
    mod.clearSession()
    location.hash = '#/login'
    location.reload()
  })
}
