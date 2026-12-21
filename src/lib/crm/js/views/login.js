// ===========================================================================
// MALHAR REALTY CRM — Login screen
// ===========================================================================
import { api, setSession, buildQuery } from '../api.js'
import { icon, esc, toast } from '../ui.js'
import { ctx } from '../context.js'

export function renderLogin(view) {
  view.innerHTML = `<div class="login-screen">
    <div class="login-top">
      <div class="login-logo" role="img" aria-label="Malhar Realty logo">M</div>
      <div class="login-brand">MALHAR REALTY</div>
      <div class="login-tag">Let Us Guide You Home · CRM</div>
    </div>
    <div class="login-card">
      <h2>Welcome back</h2>
      <p class="login-sub">Sign in to manage your leads and follow-ups.</p>
      <form class="login-form" id="login-form" novalidate>
        <div id="login-error"></div>
        <div class="field">
          <label for="login-username">Username</label>
          <input class="input" id="login-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Your username" />
        </div>
        <div class="field">
          <label for="login-password">Password</label>
          <input class="input" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" />
        </div>
        <button class="btn btn-primary btn-block" type="submit" id="login-submit">
          ${icon('logout', 17)} Sign in
        </button>
      </form>
      <p class="login-help">${icon('info', 13)} Accounts are created by your administrator. Forgot your password? Ask your admin to reset it.</p>
      <div class="login-foot">MALHAR REALTY CRM · Secure sign-in</div>
    </div>
  </div>`

  const form = view.querySelector('#login-form')
  const errBox = view.querySelector('#login-error')
  const submitBtn = view.querySelector('#login-submit')

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    errBox.innerHTML = ''
    const username = form.username.value.trim()
    const password = form.password.value
    if (!username || !password) {
      errBox.innerHTML = `<div class="form-error">${icon('alert', 16)}<span>Please enter your username and password.</span></div>`
      return
    }
    submitBtn.disabled = true
    submitBtn.innerHTML = `<span class="spinner"></span> Signing in…`
    try {
      const data = await api('/auth/login', { method: 'POST', body: { username, password } })
      setSession(data.token, data.user, data.permissions)
      const meta = await api('/admin/meta').catch(() => null)
      if (meta) {
        // store meta in shared state
        const mod = await import('../api.js')
        mod.state.meta = meta
      }
      if (ctx.onLoggedIn) ctx.onLoggedIn()
      toast('Welcome, ' + data.user.name.split(' ')[0] + '!', 'ok')
    } catch (err) {
      errBox.innerHTML = `<div class="form-error">${icon('alert', 16)}<span>${esc(err.message || 'Login failed')}</span></div>`
      submitBtn.disabled = false
      submitBtn.innerHTML = `${icon('logout', 17)} Sign in`
    }
  })
}
