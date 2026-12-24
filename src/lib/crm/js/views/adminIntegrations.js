// ===========================================================================
// MALHAR REALTY CRM — Admin › Integrations
//  • Website enquiry form, Instagram bio & Facebook bio forms (hosted links)
//  • Meta Lead Ads (Facebook & Instagram ads)
// ===========================================================================
import { state, api } from '../api.js'
import { ctx } from '../context.js'
import { icon, esc, toast, fmtWhen, errorState, formErrorHtml, confirmSheet, sourceLogo } from '../ui.js'

let S = null
let FORMS = []

const FORM_LOGO = { website: 'website', instagram_bio: 'instagram', facebook_bio: 'facebook' }
const FORM_HELP = {
  website: 'Embed on your website or link the “Enquire now” button. Every submission becomes a lead and is auto-assigned.',
  instagram_bio: 'Paste this link in your Instagram bio (Edit profile → Links). Leads arrive tagged “Instagram Bio”.',
  facebook_bio: 'Add this link to your Facebook Page (Edit → Website / action button). Leads arrive tagged “Facebook Bio”.'
}

export async function loadIntegrations(view, root) {
  root.innerHTML = `<div class="sk-card" style="height:120px"></div><div class="sk-card" style="height:260px"></div>`
  try {
    const [meta, forms] = await Promise.all([api('/admin/integrations/meta'), api('/admin/integrations/forms')])
    S = meta
    FORMS = forms.forms || []
    root.innerHTML = `<div class="form-sec">Lead forms</div><div id="forms-slot"></div><div class="form-sec" style="margin-top:16px">Meta Lead Ads</div><div id="meta-slot"></div>`
    drawForms(root.querySelector('#forms-slot'))
    const slot = root.querySelector('#meta-slot')
    draw(view, slot)
    // Show arriving Meta leads live, but never redraw over settings being edited.
    let edited = false
    slot.addEventListener('input', () => { edited = true })
    ctx.liveRefresh = async () => {
      if (edited || slot.contains(document.activeElement)) return
      const next = await api('/admin/integrations/meta')
      if (edited || !slot.isConnected || JSON.stringify(next) === JSON.stringify(S)) return
      S = next
      draw(view, slot)
    }
    return
  } catch (e) {
    const body = root
    body.innerHTML = errorState(e.message || 'Unable to load integrations')
    body.querySelector('[data-retry]')?.addEventListener('click', () => loadIntegrations(view, body))
  }
}

function statusBadge() {
  if (S.connected) return `<span class="int-badge ok">${icon('checkCircle', 13)} Connected</span>`
  if (S.configured && S.status && S.status.ok === false) return `<span class="int-badge err">${icon('alert', 13)} Connection error</span>`
  if (S.configured && !S.enabled) return `<span class="int-badge off">Disconnected</span>`
  return `<span class="int-badge off">Not connected</span>`
}

function copyBtn(value, label) {
  return `<button type="button" class="btn btn-ghost btn-sm" data-copy="${esc(value)}">${icon('note', 13)} Copy ${esc(label)}</button>`
}

function draw(view, body) {
  const projects = ((state.meta && state.meta.projects) || []).filter((p) => p.active !== 0)
  const st = S.status || {}
  const events = S.events || []

  body.innerHTML = `
    <section class="panel int-card">
      <div class="int-head">
        ${sourceLogo('meta', 40)}
        <div style="flex:1;min-width:0">
          <div class="rc-title" style="font-size:15px">Meta Lead Ads</div>
          <div class="rc-sub">Facebook &amp; Instagram lead forms → CRM leads instantly</div>
        </div>
        ${statusBadge()}
      </div>
      ${st.error && !S.connected ? `<div class="form-error" style="margin-top:10px">${icon('alert', 16)}<span>${esc(st.error)}</span></div>` : ''}
      ${(st.warnings || []).map((w) => `<div class="form-error" style="margin-top:10px">${icon('alert', 16)}<span>${esc(w)}</span></div>`).join('')}
      <div class="info-grid" style="margin-top:12px">
        <div class="info-cell"><div class="info-label">Facebook Page</div><div class="info-value">${esc(S.page_name || '—')}${S.page_id ? `<div style="font-size:10.5px;color:#9aa1ba">${esc(S.page_id)}</div>` : ''}</div></div>
        <div class="info-cell"><div class="info-label">Webhook</div><div class="info-value">${st.webhook_subscribed && st.app_webhook !== false ? '<span style="color:#0a8a52">Subscribed</span>' : S.configured ? '<span style="color:#c11f3e">Not subscribed</span>' : '—'}</div></div>
        <div class="info-cell"><div class="info-label">Last Meta lead</div><div class="info-value">${S.last_lead_at ? esc(fmtWhen(S.last_lead_at)) : '—'}</div></div>
        <div class="info-cell"><div class="info-label">Last sync</div><div class="info-value">${S.last_sync_at ? esc(fmtWhen(S.last_sync_at)) : '—'}</div></div>
        <div class="info-cell"><div class="info-label">Lead forms</div><div class="info-value">${st.forms_count ?? (S.forms || []).length ?? '—'}</div></div>
        <div class="info-cell"><div class="info-label">Last 24 hours</div><div class="info-value">${S.stats_24h.created} imported${S.stats_24h.errors ? ` · <span style="color:#c11f3e">${S.stats_24h.errors} errors</span>` : ''}</div></div>
      </div>
      ${S.configured ? `<div class="int-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-act="test">${icon('refresh', 14)} Test connection</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="sync">${icon('download', 14)} Fetch leads now</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="sync-all">${icon('clock', 14)} Import last 90 days</button>
        ${!st.webhook_subscribed || st.app_webhook === false ? `<button type="button" class="btn btn-ghost btn-sm" data-act="subscribe">${icon('bell', 14)} Subscribe webhook</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-act="disconnect" style="color:#c11f3e">${icon('x', 14)} Disconnect</button>
      </div>` : ''}
    </section>

    <section class="panel">
      <div class="panel-title">${icon('link', 14)} ${S.configured ? 'Reconnect with Facebook' : 'Connect with Facebook'}</div>
      <div id="fb-err">${S.oauth_error ? formErrorHtml(S.oauth_error) : ''}</div>
      ${(S.oauth_pages || []).length ? `<div class="field">
        <label for="fb-page">Choose the Page that runs your lead ads</label>
        <select class="select" id="fb-page">${S.oauth_pages.map((p) => `<option value="${esc(p.id)}" ${p.id === S.page_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      </div>
      <button type="button" class="btn btn-primary btn-block" id="fb-select">${icon('check', 16)} Connect this Page</button>` : `<div class="field-row">
        <div class="field"><label for="meta-app">App ID</label><input class="input" id="meta-app" type="text" inputmode="numeric" autocomplete="off" value="${esc(S.app_id || '')}" /></div>
        <div class="field"><label for="meta-secret">App Secret</label><input class="input" id="meta-secret" type="password" autocomplete="off" placeholder="${S.app_secret_set ? '•••••••• saved — paste to replace' : 'From Meta App → Settings → Basic'}" /></div>
      </div>
      <button type="button" class="btn btn-primary btn-block" id="fb-connect">${icon('link', 16)} Continue with Facebook</button>
      <p class="field-hint" style="margin-top:10px">Sign in as an admin of the Facebook Page and allow every permission. First add <b>${esc(location.hostname)}</b> in Meta App → <b>Settings → Basic → App domains</b>, and this address in <b>Facebook Login → Settings → Valid OAuth Redirect URIs</b>:</p>
      <div class="int-copy"><code>${esc(S.oauth_redirect_url)}</code>${copyBtn(S.oauth_redirect_url, 'address')}</div>`}
    </section>

    <section class="panel">
      <div class="panel-title">${icon('settings', 14)} ${S.configured ? 'Lead settings' : 'Or connect with an access token'}</div>
      <div id="meta-err"></div>
      <div class="field">
        <label for="meta-token">Meta access token (API key)</label>
        <input class="input" id="meta-token" type="password" autocomplete="off" spellcheck="false" placeholder="${S.access_token_masked ? esc(S.access_token_masked) + ' — paste a new token to replace' : 'Paste Page or User access token'}" />
        <p class="field-hint">Needs <b>leads_retrieval</b>, <b>pages_manage_metadata</b>, <b>pages_manage_ads</b>, <b>pages_show_list</b> and <b>pages_read_engagement</b>. Use a long-lived token (System User token recommended).</p>
      </div>
      <div class="field">
        <label for="meta-page">Facebook Page ID</label>
        <input class="input" id="meta-page" type="text" inputmode="numeric" placeholder="e.g. 104523678912345" value="${esc(S.page_id || '')}" />
        <p class="field-hint">Optional for Page tokens — detected automatically.</p>
      </div>
      <div>
        <div class="field"><label for="meta-project">Default project</label>
          <select class="select" id="meta-project">
            <option value="">None</option>
            ${projects.map((p) => `<option value="${p.id}" ${S.default_project_id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="meta-auto" ${S.auto_assign !== false ? 'checked' : ''} /><span class="sw-track"></span></span>
          Auto-assign to presales team (round-robin)
        </label>
      </div>
      <button type="button" class="btn btn-primary btn-block" id="meta-save">${icon('check', 16)} ${S.configured ? 'Save settings' : 'Save &amp; connect'}</button>
    </section>

    <section class="panel">
      <div class="panel-title">${icon('info', 14)} Webhook details (set up automatically when you connect)</div>
      <ol class="int-steps">
        <li>Only needed if the Webhook box above says <b>Not subscribed</b>.</li>
        <li>Open <b>developers.facebook.com</b> → your App → <b>Webhooks</b> → choose <b>Page</b>.</li>
        <li>Click <b>Subscribe to this object</b> and paste the Callback URL and Verify token below.</li>
        <li>Subscribe to the <b>leadgen</b> field. Then press <b>Subscribe webhook</b> above.</li>
      </ol>
      <div class="field"><label>Callback URL</label><div class="int-copy"><code>${esc(S.webhook_url)}</code>${copyBtn(S.webhook_url, 'URL')}</div></div>
      <div class="field"><label>Verify token</label><div class="int-copy"><code>${esc(S.verify_token)}</code>${copyBtn(S.verify_token, 'token')}</div></div>
      ${S.webhook_url.startsWith('http://') ? `<p class="field-hint" style="color:#b45309">${icon('alert', 12)} Meta requires an <b>https://</b> URL. Set APP_URL to your live domain on the server.</p>` : ''}
    </section>

    ${(S.forms || []).length ? `<section class="panel">
      <div class="panel-title">${icon('building', 14)} Lead form → project</div>
      <p class="field-hint" style="margin:0 0 10px">Leads from each form are tagged with the chosen project.</p>
      ${(S.forms || []).map((f) => `<div class="field">
          <label>${esc(f.name)} <span style="font-weight:600;color:#9aa1ba;text-transform:none">· ${esc(f.status || '')}</span></label>
          <select class="select" data-form="${esc(f.id)}">
            <option value="">Use default project</option>
            ${projects.map((p) => `<option value="${p.id}" ${(S.form_projects || {})[f.id] === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </div>`).join('')}
      <button type="button" class="btn btn-ghost btn-block" id="forms-save">${icon('check', 15)} Save form mapping</button>
    </section>` : ''}

    <section class="panel">
      <div class="panel-title">${icon('clock', 14)} Recent Meta activity</div>
      ${events.length ? `<div class="int-events">${events.map((e) => `<div class="int-event">
          <span class="int-ev-dot ${e.status}"></span>
          <div style="flex:1;min-width:0">
            <div class="rc-title" style="font-size:12.5px">${esc(e.status === 'created' ? 'Lead imported' : e.status === 'test' ? 'Meta test lead received' : e.status === 'duplicate' ? 'Already in CRM' : e.status === 'ignored' ? 'Ignored (not connected)' : 'Import failed')} <span style="font-weight:600;color:#9aa1ba">· ${esc(e.kind)}</span></div>
            <div class="rc-sub" style="white-space:normal">${e.error ? esc(e.error) : e.status === 'test' ? 'Connection works. Test leads are not added to the CRM.' : e.leadgen_id ? 'Meta lead ' + esc(e.leadgen_id) : ''}</div>
          </div>
          <div style="text-align:right">
            <div class="rc-sub" style="font-size:10.5px">${esc(fmtWhen(e.received_at))}</div>
            ${e.lead_id ? `<a href="#/lead/${e.lead_id}" style="font-size:11.5px;font-weight:700;color:var(--brand)">Open</a>` : ''}
          </div>
        </div>`).join('')}</div>` : '<p class="field-hint" style="margin:0">No Meta events yet.</p>'}
    </section>`

  bind(view, body)
}

/** App ID / Secret, sent only when changed so server-side values stay in charge. */
function appFields(body) {
  const id = body.querySelector('#meta-app')?.value.trim()
  const secret = body.querySelector('#meta-secret')?.value.trim()
  const out = {}
  if (id !== undefined && id !== (S.app_id || '')) out.app_id = id
  if (secret) out.app_secret = secret
  return out
}

function bind(view, body) {
  body.querySelectorAll('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copy)
        toast('Copied', 'ok')
      } catch (e) {
        toast('Copy failed — select and copy manually', 'err')
      }
    })
  )

  const fb = body.querySelector('#fb-connect')
  fb?.addEventListener('click', async () => {
    const err = body.querySelector('#fb-err')
    err.innerHTML = ''
    const f = appFields(body)
    if (!f.app_id && !S.app_id) { err.innerHTML = formErrorHtml('Enter the Meta App ID.'); return }
    if (!f.app_secret && !S.app_secret_set) { err.innerHTML = formErrorHtml('Enter the Meta App Secret.'); return }
    const original = fb.innerHTML
    fb.disabled = true
    fb.innerHTML = '<span class="spinner"></span> Opening Facebook…'
    try {
      window.location.href = (await api('/admin/integrations/meta/oauth/start', { method: 'POST', body: f })).url
    } catch (e) {
      err.innerHTML = formErrorHtml(e.message || 'Could not open Facebook')
      fb.disabled = false
      fb.innerHTML = original
    }
  })
  const pick = body.querySelector('#fb-select')
  pick?.addEventListener('click', async () => {
    const original = pick.innerHTML
    pick.disabled = true
    pick.innerHTML = '<span class="spinner"></span> Connecting…'
    try {
      S = await api('/admin/integrations/meta/oauth/select', { method: 'POST', body: { page_id: body.querySelector('#fb-page').value } })
      toast(S.connected ? 'Meta connected' : 'Connection problem — see details', S.connected ? 'ok' : 'err')
      draw(view, body)
    } catch (e) {
      body.querySelector('#fb-err').innerHTML = formErrorHtml(e.message || 'Could not connect the Page')
      pick.disabled = false
      pick.innerHTML = original
    }
  })

  const save = body.querySelector('#meta-save')
  save.addEventListener('click', async () => {
    const err = body.querySelector('#meta-err')
    err.innerHTML = ''
    const token = body.querySelector('#meta-token').value.trim()
    const pageId = body.querySelector('#meta-page').value.trim()
    const { app_id, app_secret } = appFields(body)
    if (!S.configured && !token) {
      err.innerHTML = formErrorHtml('Paste your Meta access token.')
      return
    }
    if (pageId && !/^\d{5,25}$/.test(pageId)) {
      err.innerHTML = formErrorHtml('Page ID must contain only numbers.')
      return
    }
    const payload = {
      default_project_id: Number(body.querySelector('#meta-project').value) || null,
      auto_assign: body.querySelector('#meta-auto').checked
    }
    if (token) payload.access_token = token
    if (pageId !== (S.page_id || '')) payload.page_id = pageId || null
    if (app_id !== undefined) payload.app_id = app_id
    if (app_secret) payload.app_secret = app_secret
    save.disabled = true
    save.innerHTML = '<span class="spinner"></span> Connecting to Meta…'
    try {
      S = await api('/admin/integrations/meta', { method: 'POST', body: payload })
      toast(S.connected ? 'Meta connected' : 'Settings saved', S.connected ? 'ok' : '')
      draw(view, body)
    } catch (e) {
      err.innerHTML = formErrorHtml(e.message || 'Could not connect to Meta')
      save.disabled = false
      save.innerHTML = `${icon('check', 16)} ${S.configured ? 'Save settings' : 'Save &amp; connect'}`
    }
  })

  body.querySelectorAll('[data-act]').forEach((b) =>
    b.addEventListener('click', async () => {
      const act = b.dataset.act
      if (act === 'disconnect') {
        confirmSheet({
          title: 'Disconnect Meta?',
          message: 'New Facebook/Instagram leads will stop arriving in the CRM until you connect again. Existing leads are kept.',
          confirmLabel: 'Disconnect',
          danger: true,
          onConfirm: async () => {
            S = await api('/admin/integrations/meta/disconnect', { method: 'POST' })
            toast('Meta disconnected', 'ok')
            draw(view, body)
          }
        })
        return
      }
      if (act === 'sync-all') {
        confirmSheet({
          title: 'Import last 90 days?',
          message: 'Every Facebook/Instagram lead from the last 90 days that is not in the CRM yet will be added as a new lead and divided equally between the presales team. They will get a notification for each lead.',
          confirmLabel: 'Import',
          onConfirm: () => run(b, 'sync', 24 * 90)
        })
        return
      }
      await run(b, act, 48)
    })
  )

  async function run(b, act, hours) {
    const original = b.innerHTML
    b.disabled = true
    b.innerHTML = '<span class="spinner"></span> Working…'
    try {
      if (act === 'test') {
        S = await api('/admin/integrations/meta/test', { method: 'POST' })
        toast(S.connected ? 'Connection OK' : 'Connection problem — see details', S.connected ? 'ok' : 'err')
      } else if (act === 'subscribe') {
        S = await api('/admin/integrations/meta/subscribe', { method: 'POST' })
        toast('Page subscribed to lead webhooks', 'ok')
      } else if (act === 'sync') {
        const res = await api('/admin/integrations/meta/sync', { method: 'POST', body: { hours } })
        S = res.settings
        const r = res.result
        toast(`Sync done: ${r.created} new, ${r.duplicate} already in CRM${r.test ? `, ${r.test} test` : ''}${r.errors ? `, ${r.errors} errors` : ''}`, r.errors ? 'err' : 'ok')
      }
      draw(view, body)
    } catch (e) {
      toast(e.message || 'Request failed', 'err')
      b.disabled = false
      b.innerHTML = original
    }
  }

  body.querySelector('#forms-save')?.addEventListener('click', async () => {
    const map = {}
    body.querySelectorAll('[data-form]').forEach((sel) => {
      map[sel.dataset.form] = Number(sel.value) || null
    })
    try {
      S = await api('/admin/integrations/meta/forms', { method: 'POST', body: { form_projects: map } })
      toast('Form mapping saved', 'ok')
      draw(view, body)
    } catch (e) {
      toast(e.message, 'err')
    }
  })
}

// ---------------------------------------------------------------------------
// Website / Instagram bio / Facebook bio forms
// ---------------------------------------------------------------------------
function drawForms(slot) {
  const projects = ((state.meta && state.meta.projects) || []).filter((p) => p.active !== 0)
  slot.innerHTML = `<div class="list-gap">${FORMS.map((f) => `<section class="panel int-card form-card ${f.enabled ? '' : 'off'}" data-ch="${f.channel}">
      <div class="int-head">
        ${sourceLogo(FORM_LOGO[f.channel], 40)}
        <div style="flex:1;min-width:0">
          <div class="rc-title" style="font-size:15px">${esc(f.label)}</div>
          <div class="rc-sub">${f.leads} lead${f.leads === 1 ? '' : 's'}${f.last_at ? ' · last ' + esc(fmtWhen(f.last_at)) : ''}</div>
        </div>
        <label class="switch" title="${f.enabled ? 'Accepting enquiries' : 'Turned off'}"><input type="checkbox" data-f="enabled" ${f.enabled ? 'checked' : ''} /><span class="sw-track"></span></label>
      </div>
      <p class="muted-p" style="margin:10px 0 8px">${esc(FORM_HELP[f.channel] || '')}</p>
      <div class="link-box"><span class="mono">${esc(f.link)}</span></div>
      <div class="int-actions">
        <button type="button" class="btn btn-soft btn-sm" data-copy="${esc(f.link)}">${icon('copy', 13)} Copy link</button>
        <a class="btn btn-ghost btn-sm" href="${esc(f.link)}" target="_blank" rel="noopener">${icon('link', 13)} Open form</a>
        ${f.channel === 'website' ? `<button type="button" class="btn btn-ghost btn-sm" data-copy="${esc(f.embed)}">${icon('globe', 13)} Copy embed code</button>
        <button type="button" class="btn btn-ghost btn-sm" data-copy="${esc(f.endpoint)}">${icon('copy', 13)} Copy API endpoint</button>` : ''}
      </div>
      <div class="field-row" style="margin-top:10px">
        <div class="field"><label>Heading</label><input class="input" data-f="title" maxlength="60" value="${esc(f.title || '')}" /></div>
        <div class="field"><label>Default project</label><select class="select" data-f="project_id"><option value="">Customer chooses</option>${projects.map((p) => `<option value="${p.id}" ${p.id === f.project_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-regen style="color:#b42318">${icon('refresh', 13)} New link (old link stops working)</button>
    </section>`).join('')}</div>
    <p class="muted-p" style="font-size:11.5px">${icon('info', 11)} Forms are spam-protected (hidden honeypot + rate limit) and duplicates are merged into the existing lead as a re-enquiry.</p>`

  slot.querySelectorAll('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied', 'ok') } catch (e) { toast('Copy failed — select and copy manually', 'err') }
    })
  )
  const save = async (ch, patch, msg) => {
    try {
      const res = await api('/admin/integrations/forms/' + ch, { method: 'POST', body: patch })
      FORMS = FORMS.map((f) => (f.channel === ch ? res.form : f))
      drawForms(slot)
      toast(msg || 'Saved', 'ok')
    } catch (e) { toast(e.message || 'Could not save', 'err') }
  }
  slot.querySelectorAll('[data-ch]').forEach((card) => {
    const ch = card.dataset.ch
    card.querySelector('[data-f="enabled"]').addEventListener('change', (e) => save(ch, { enabled: e.target.checked }, e.target.checked ? 'Form is live' : 'Form turned off'))
    card.querySelector('[data-f="project_id"]').addEventListener('change', (e) => save(ch, { project_id: e.target.value ? Number(e.target.value) : null }))
    card.querySelector('[data-f="title"]').addEventListener('change', (e) => save(ch, { title: e.target.value.trim() }))
    card.querySelector('[data-regen]').addEventListener('click', () =>
      confirmSheet({
        title: 'Create a new link?',
        message: 'The current link and embed code will stop working. Update your bio / website with the new link.',
        confirmLabel: 'New link',
        danger: true,
        onConfirm: () => save(ch, { regenerate: true }, 'New link created')
      })
    )
  })
}
