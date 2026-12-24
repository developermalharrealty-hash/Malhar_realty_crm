// ===========================================================================
// MALHAR REALTY CRM — Admin screens (employees & distribution, sources,
// projects, pipelines, privacy shield, integrations, export)
// ===========================================================================
import { state, api, loadMeta, isAdmin } from '../api.js'
import {
  icon, esc, toast, openSheet, closeSheet, confirmSheet, emptyState, errorState,
  formErrorHtml, clearFormErrors, setFieldError, avatarColor, initials, fmtWhen, fmtDate,
  sourceLogo, SOURCE_ICON_LABELS
} from '../ui.js'
import { ctx } from '../context.js'
import { loadIntegrations } from './adminIntegrations.js'
import { loadExport } from './adminExport.js'

let currentTab = 'employees'

const ROLE_LABEL = { admin: 'Administrator', presales: 'Presales Employee', sales: 'Sales Employee' }

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------
export function renderAdmin(view, tab) {
  currentTab = tab || 'employees'
  if (!isAdmin()) {
    view.innerHTML = `<header class="sub-header">
        <button class="back-btn" type="button" data-admin-back aria-label="Back">${icon('chevronLeft', 20)}</button>
        <div class="sub-title"><h2>Administration</h2></div>
      </header>
      <div class="page"><div class="panel">${emptyState({
        iconName: 'alert',
        title: 'Administrator access required',
        text: 'This section is only available to administrators.',
        actionLabel: 'Back to leads',
        actionAttr: 'data-admin-back'
      })}</div></div>`
    bindBack(view)
    return
  }

  const titles = {
    employees: { title: 'Employees', sub: 'Team, roles & lead distribution' },
    sources: { title: 'Lead Sources', sub: 'Where leads come from' },
    projects: { title: 'Projects', sub: 'Property projects' },
    pipelines: { title: 'Pipelines', sub: 'Sales pipelines' },
    integrations: { title: 'Integrations', sub: 'Meta, website & bio forms' },
    export: { title: 'Export data', sub: 'Download CRM data by date' },
    privacy: { title: 'Privacy Shield', sub: 'Protect customer data on screen' }
  }
  if (currentTab === 'audit') currentTab = 'privacy'
  const noAdd = ['integrations', 'export', 'privacy'].includes(currentTab)
  const t = titles[currentTab] || titles.employees

  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-admin-back aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title"><h2>${esc(t.title)}</h2><p>${esc(t.sub)}</p></div>
      ${noAdd ? '' : `<button class="back-btn" type="button" data-admin-add aria-label="Add">${icon('plus', 19)}</button>`}
    </header>
    <div class="page" id="admin-body">
      <div class="sk-card" style="height:70px"></div>
      <div class="sk-card" style="height:70px"></div>
    </div>`

  bindBack(view)
  view.querySelector('[data-admin-add]')?.addEventListener('click', () => openAddSheet(view))
  if (['employees', 'sources', 'projects', 'pipelines'].includes(currentTab)) ctx.liveRefresh = () => loadTab(view)
  loadTab(view)
}

function bindBack(view) {
  view.querySelectorAll('[data-admin-back]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (history.length > 1) history.back()
      else location.hash = '#/leads'
    })
  })
}

async function loadTab(view) {
  const body = view.querySelector('#admin-body')
  if (!body) return
  try {
    if (currentTab === 'employees') await loadEmployees(view, body)
    else if (currentTab === 'sources') await loadSources(view, body)
    else if (currentTab === 'projects') await loadProjects(view, body)
    else if (currentTab === 'pipelines') await loadPipelines(view, body)
    else if (currentTab === 'integrations') await loadIntegrations(view, body)
    else if (currentTab === 'export') loadExport(view, body)
    else if (currentTab === 'privacy') await loadPrivacy(view, body)
  } catch (err) {
    body.innerHTML = errorState(err.message || 'Unable to load data')
  }
}

// ---------------------------------------------------------------------------
// Employees
// ---------------------------------------------------------------------------
async function loadEmployees(view, body) {
  const [data, dist] = await Promise.all([api('/admin/employees'), api('/leads/distribution').catch(() => null)])
  const list = data.employees || []
  if (!list.length) {
    body.innerHTML = `<div class="panel">${emptyState({ iconName: 'users', title: 'No employees yet', text: 'Add your first team member.', actionLabel: 'Add employee', actionAttr: 'data-admin-add' })}</div>`
    body.querySelector('[data-admin-add]')?.addEventListener('click', () => openAddSheet(view))
    return
  }
  body.innerHTML = `${distributionHtml(dist)}<div class="list-gap">${list
    .map(
      (e) => `<button type="button" class="row-card" data-emp="${e.id}">
        <span class="rc-icon" style="background:${esc(avatarColor(null, e.name))}20;color:${esc(avatarColor(null, e.name))}">${esc(initials(e.name))}</span>
        <span class="rc-main">
          <span class="rc-title">${esc(e.name)} ${!e.active ? '<span class="pill grey" style="margin-left:4px;font-size:9.5px">Inactive</span>' : ''}</span>
          <span class="rc-sub">${esc(ROLE_LABEL[e.role] || e.role)} · ${esc(e.username)} · ${e.presales_leads + e.sales_leads} leads</span>
          <span class="rc-sub" style="font-size:10.5px">${e.last_login_at ? 'Last login ' + esc(fmtWhen(e.last_login_at)) : 'Never logged in'}${e.pipeline_name ? ' · ' + esc(e.pipeline_name) : ''}${e.role === 'presales' && e.active ? (e.receives_leads === false ? ' · <b style="color:#b42318">Auto leads off</b>' : ' · <b style="color:#0f8a4b">Gets auto leads</b>') : ''}</span>
        </span>
        <span class="rc-right">${icon('chevronRight', 16)}</span>
      </button>`
    )
    .join('')}</div>`
  const map = new Map(list.map((e) => [e.id, e]))
  body.querySelectorAll('[data-emp]').forEach((el) => {
    el.addEventListener('click', () => openEmployeeSheet(view, map.get(Number(el.dataset.emp))))
  })
}

function distributionHtml(d) {
  if (!d) return ''
  const groups = (d.pipelines || []).filter((p) => p.members.length)
  return `<section class="panel dist-panel">
    <div class="panel-title">${icon('swap', 14)} Auto lead distribution <span class="panel-extra">today</span></div>
    <p class="muted-p" style="margin:0 0 8px">Every new lead from Meta, website, bio forms or manual entry (when no owner is chosen) is given to the presales person with the fewest auto-assigned leads today — so 3 leads for 3 people means 1 each.</p>
    ${groups.length ? groups.map((g) => {
      const max = Math.max(1, ...g.members.map((m) => m.today))
      return `${groups.length > 1 ? `<div class="dist-pipe">${esc(g.pipeline_name)}</div>` : ''}
        ${g.members.map((m) => `<div class="dist-row"><span class="dist-name">${esc(m.name)}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${Math.max(4, Math.round((m.today / max) * 100))}%"></span></span><b>${m.today}</b></div>`).join('')}`
    }).join('') : `<p class="muted-p">No presales employees are receiving leads. Turn on “Receives auto-distributed leads” for at least one presales employee.</p>`}
    ${(d.excluded || []).length ? `<p class="muted-p" style="margin:8px 0 0;font-size:11.5px">${icon('info', 11)} Not receiving: ${d.excluded.map((u) => esc(u.name)).join(', ')}</p>` : ''}
  </section>`
}

function openAddSheet(view) {
  if (currentTab === 'employees') openEmployeeSheet(view, null)
  else if (currentTab === 'sources') openSourceSheet(view, null)
  else if (currentTab === 'projects') openProjectSheet(view, null)
  else if (currentTab === 'pipelines') openPipelineEditSheet(view, null)
}

function openEmployeeSheet(view, emp) {
  const isEdit = !!emp
  const pipelines = (state.meta && state.meta.pipelines) || []
  const pipelineOpts = pipelines
    .map((p) => `<option value="${p.id}" ${emp && emp.pipeline_id === p.id ? 'selected' : ''}>${esc(p.name)} (#${esc(p.code)})</option>`)
    .join('')

  openSheet({
    title: isEdit ? 'Edit employee' : 'Add employee',
    bodyHtml: `<div id="emp-err"></div>
      <div class="field"><label for="emp-name">Full name</label><input class="input" id="emp-name" name="name" type="text" placeholder="e.g. Ayush Sharma" value="${esc(emp ? emp.name : '')}" /></div>
      <div class="field"><label for="emp-username">Login username</label><input class="input" id="emp-username" name="username" type="text" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="e.g. ayush.sharma" value="${esc(emp ? emp.username : '')}" /><p class="field-hint">Letters, numbers, dot, underscore, hyphen or @. Not case-sensitive.</p></div>
      <div class="field"><label for="emp-role">Role</label>
        <select class="select" id="emp-role" name="role">
          ${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${emp && emp.role === k ? 'selected' : (!emp && k === 'presales' ? 'selected' : '')}>${v}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label for="emp-email">Email (optional)</label><input class="input" id="emp-email" name="email" type="email" placeholder="name@malharrealty.com" value="${esc(emp && emp.email ? emp.email : '')}" /></div>
      <div class="field"><label for="emp-phone">Phone (optional)</label><input class="input" id="emp-phone" name="phone" type="tel" inputmode="numeric" placeholder="10-digit mobile" value="${esc(emp && emp.phone ? emp.phone : '')}" /></div>
      <div class="field"><label for="emp-pipeline">Pipeline</label><select class="select" id="emp-pipeline" name="pipeline_id">${pipelineOpts}</select></div>
      <div class="field" id="emp-rl-field"><label>Lead distribution</label>
        <label class="switch-row"><span class="switch"><input type="checkbox" id="emp-receives" ${!emp || emp.receives_leads !== false ? 'checked' : ''} /><span class="sw-track"></span></span>Receives auto-distributed leads</label>
        <p class="field-hint">Presales only. Turn off for someone on leave — new leads go to the rest of the team equally.</p>
      </div>
      <div class="field"><label for="emp-password">${isEdit ? 'New password (leave blank to keep)' : 'Password'}</label><input class="input" id="emp-password" name="password" type="password" placeholder="${isEdit ? '••••••••' : 'Min 8 characters, letters + numbers'}" autocomplete="new-password" /><p class="field-hint">${isEdit ? 'Setting a new password signs this employee out of all devices.' : 'Share this password with the employee securely.'}</p></div>
      ${isEdit ? `<div class="field"><label>Account status</label>
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="emp-active" ${emp.active ? 'checked' : ''} /><span class="sw-track"></span></span>
          Active (can sign in)
        </label>
      </div>
      <div class="divider"></div>
      <div style="display:flex;flex-wrap:wrap;gap:8px">
        <button type="button" class="btn btn-ghost btn-sm" id="emp-transfer">${icon('swap', 14)} Transfer leads</button>
        <button type="button" class="btn btn-ghost btn-sm" id="emp-revoke">${icon('logout', 14)} Sign out all devices</button>
      </div>
      <p class="field-hint">${emp.last_login_at ? 'Last login ' + esc(fmtDate(emp.last_login_at)) : 'Never logged in'} · Created ${esc(fmtDate(emp.created_at))}</p>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="emp-save">${icon('check', 16)} ${isEdit ? 'Save changes' : 'Create employee'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#emp-err')
      const saveBtn = wrap.querySelector('#emp-save')
      const roleSel = wrap.querySelector('#emp-role')
      const syncRl = () => { wrap.querySelector('#emp-rl-field').hidden = roleSel.value !== 'presales' }
      roleSel.addEventListener('change', syncRl)
      syncRl()
      wrap.querySelector('#emp-transfer')?.addEventListener('click', () => openTransferSheet(view, emp))
      wrap.querySelector('#emp-revoke')?.addEventListener('click', async () => {
        try {
          await api('/admin/employees/' + emp.id + '/revoke-sessions', { method: 'POST' })
          toast(emp.name + ' signed out of all devices', 'ok')
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message)
        }
      })
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#emp-name').value.trim()
        const role = wrap.querySelector('#emp-role').value
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the employee name.'); return }
        const body = { name, role, email: wrap.querySelector('#emp-email').value.trim(), phone: wrap.querySelector('#emp-phone').value.trim(), pipeline_id: Number(wrap.querySelector('#emp-pipeline').value) || null, receives_leads: wrap.querySelector('#emp-receives').checked }
        const password = wrap.querySelector('#emp-password').value
        const pwBad = (pw) => pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)
        body.username = wrap.querySelector('#emp-username').value.trim()
        if (!/^[A-Za-z0-9._@-]{3,60}$/.test(body.username)) { errBox.innerHTML = formErrorHtml('Username must be 3–60 characters: letters, numbers, dot, underscore, hyphen or @.'); return }
        if (!isEdit) {
          body.password = password
          if (pwBad(password)) { errBox.innerHTML = formErrorHtml('Password must be at least 8 characters with letters and numbers.'); return }
        } else {
          if (body.username === emp.username) delete body.username
          if (password) {
            if (pwBad(password)) { errBox.innerHTML = formErrorHtml('Password must be at least 8 characters with letters and numbers.'); return }
            body.password = password
          }
          body.active = wrap.querySelector('#emp-active').checked
        }
        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          if (isEdit) await api('/admin/employees/' + emp.id, { method: 'PATCH', body })
          else await api('/admin/employees', { method: 'POST', body })
          closeSheet()
          toast(isEdit ? 'Employee updated' : 'Employee created', 'ok')
          await loadMeta(true)
          loadTab(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save employee')
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} ${isEdit ? 'Save changes' : 'Create employee'}`
        }
      })
    }
  })
}

function openTransferSheet(view, emp) {
  const others = ((state.meta && state.meta.employees) || []).filter((e) => e.id !== emp.id && e.active && e.role !== 'admin')
  openSheet({
    title: 'Transfer leads',
    bodyHtml: `<div id="tr-err"></div>
      <p style="margin:0 2px 12px;font-size:12.5px;color:#7e86a3">Move <b>${esc(emp.name)}</b>'s leads and pending follow-ups to another employee. Use this before deactivating someone so no lead is left unattended.</p>
      <div class="field"><label for="tr-to">Transfer to</label>
        <select class="select" id="tr-to"><option value="">Select employee</option>${others.map((e) => `<option value="${e.id}">${esc(e.name)} · ${esc(ROLE_LABEL[e.role] || e.role)}</option>`).join('')}</select>
      </div>
      <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152">
        <span class="switch"><input type="checkbox" id="tr-open" checked /><span class="sw-track"></span></span>Only open leads (skip closed leads)
      </label>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="tr-save">${icon('swap', 16)} Transfer</button>`,
    onMount(wrap) {
      const btn = wrap.querySelector('#tr-save')
      btn.addEventListener('click', async () => {
        const to = Number(wrap.querySelector('#tr-to').value)
        if (!to) { wrap.querySelector('#tr-err').innerHTML = formErrorHtml('Choose who should receive the leads.'); return }
        btn.disabled = true
        try {
          const res = await api('/admin/employees/' + emp.id + '/transfer-leads', { method: 'POST', body: { to_user_id: to, only_open: wrap.querySelector('#tr-open').checked } })
          closeSheet()
          toast(`${res.transferred} lead${res.transferred === 1 ? '' : 's'} transferred`, 'ok')
          if (ctx.appMarkLeadsDirty) ctx.appMarkLeadsDirty()
          loadTab(view)
        } catch (err) {
          wrap.querySelector('#tr-err').innerHTML = formErrorHtml(err.message)
          btn.disabled = false
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Privacy Shield
// ---------------------------------------------------------------------------
const PRIVACY_OPTIONS = [
  ['enabled', 'Privacy Shield on', 'Master switch for all protections below.'],
  ['blackout_on_switch', 'Blackout on tab / app switch', 'Screen goes black the moment the CRM loses focus — app switcher previews and most screen-capture tools see nothing.'],
  ['watermark', 'Personal watermark', 'Faint name · username · date across the screen, so any photo of the screen is traceable.'],
  ['block_copy', 'Block copy & right-click', 'Text cannot be selected or copied (typing in forms still works).'],
  ['block_screenshot_keys', 'Block screenshot keys', 'PrintScreen / Cmd+Shift / Win+Shift black out the screen and the attempt is reported.'],
  ['block_print', 'Block printing', 'Ctrl/Cmd+P and browser print show a blank page.'],
  ['alert_admins', 'Alert admins on attempts', 'You get a notification when an employee tries to copy, print or screenshot.'],
  ['apply_to_admins', 'Apply to administrators too', 'Off by default so admins can print invoices and reports.']
]

async function loadPrivacy(view, body) {
  const { privacy } = await api('/admin/privacy')
  body.innerHTML = `<section class="panel shield-hero">
      <span class="sh-ico">${icon('shield', 26)}</span>
      <div><b>${privacy.enabled ? 'Shield is active' : 'Shield is off'}</b><span>Protects customer numbers and data on employees' screens. Changes apply when employees next open or refresh the CRM.</span></div>
    </section>
    <section class="panel" style="padding:4px 14px">
      ${PRIVACY_OPTIONS.map(([k, label, hint]) => `<label class="set-row ${k !== 'enabled' && !privacy.enabled ? 'dim' : ''}">
        <span class="set-text"><b>${esc(label)}</b><span>${esc(hint)}</span></span>
        <span class="switch"><input type="checkbox" data-pk="${k}" ${privacy[k] ? 'checked' : ''} /><span class="sw-track"></span></span>
      </label>`).join('')}
    </section>
    <p class="muted-p" style="font-size:11.5px">${icon('info', 11)} No website can fully stop a phone camera or every OS screenshot. The shield blocks common capture methods, hides the screen when focus is lost, and makes every capture traceable to the employee.</p>`
  body.querySelectorAll('[data-pk]').forEach((el) =>
    el.addEventListener('change', async () => {
      try {
        await api('/admin/privacy', { method: 'PUT', body: { [el.dataset.pk]: el.checked } })
        toast('Privacy settings saved', 'ok')
        if (el.dataset.pk === 'enabled' || el.dataset.pk === 'apply_to_admins') loadTab(view)
        if (ctx.restartPrivacy) ctx.restartPrivacy()
      } catch (err) {
        el.checked = !el.checked
        toast(err.message || 'Could not save', 'err')
      }
    })
  )
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------
async function loadSources(view, body) {
  const data = await api('/admin/sources')
  const list = data.sources || []
  if (!list.length) {
    body.innerHTML = `<div class="panel">${emptyState({ iconName: 'tag', title: 'No lead sources', text: 'Add sources like Channel Partner, Walk-in or Referral.', actionLabel: 'Add source', actionAttr: 'data-admin-add' })}</div>`
    body.querySelector('[data-admin-add]')?.addEventListener('click', () => openAddSheet(view))
    return
  }
  const row = (s) => `<button type="button" class="row-card" data-edit-source="${s.id}">
      ${sourceLogo(s.icon, 36)}
      <span class="rc-main">
        <span class="rc-title">${esc(s.name)} ${!s.active ? '<span class="pill grey" style="margin-left:4px;font-size:9.5px">Off</span>' : ''}</span>
        <span class="rc-sub">${s.lead_count} lead${s.lead_count === 1 ? '' : 's'}${s.system_key ? ' · connected automatically' : ''}</span>
      </span>
      <span class="rc-right">${icon('chevronRight', 16)}</span>
    </button>`
  const manual = list.filter((s) => s.kind !== 'digital')
  const digital = list.filter((s) => s.kind === 'digital')
  body.innerHTML = `<p class="muted-p" style="margin:0 2px 10px">Employees pick one of these when adding a lead manually. Integration sources (Meta, website, bio forms) are set automatically.</p>
    <div class="form-sec">Manual entry options</div><div class="list-gap">${manual.map(row).join('')}</div>
    <div class="form-sec" style="margin-top:14px">Digital &amp; integrations</div><div class="list-gap">${digital.map(row).join('')}</div>`
  state.sourceIcons = data.icons || Object.keys(SOURCE_ICON_LABELS)
  const map = new Map(list.map((s) => [s.id, s]))
  body.querySelectorAll('[data-edit-source]').forEach((el) =>
    el.addEventListener('click', () => openSourceSheet(view, map.get(Number(el.dataset.editSource))))
  )
}

function openSourceSheet(view, source) {
  const isEdit = !!source
  openSheet({
    title: isEdit ? 'Edit source' : 'Add source',
    bodyHtml: `<div id="src-err"></div>
      <div class="field"><label for="src-name">Source name</label><input class="input" id="src-name" type="text" placeholder="e.g. Channel Partner" value="${esc(source ? source.name : '')}" /></div>
      <div class="field"><label>Logo</label><div class="icon-pick" id="src-icons">${(state.sourceIcons || Object.keys(SOURCE_ICON_LABELS)).map((k) => `<button type="button" class="icon-opt ${(source ? source.icon : 'other') === k ? 'active' : ''}" data-icon="${k}" title="${esc(SOURCE_ICON_LABELS[k] || k)}">${sourceLogo(k, 30)}<span>${esc(SOURCE_ICON_LABELS[k] || k)}</span></button>`).join('')}</div></div>
      ${isEdit ? `<div class="field"><label>Status</label>
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="src-active" ${source.active ? 'checked' : ''} /><span class="sw-track"></span></span>Active
        </label>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="src-save">${icon('check', 16)} ${isEdit ? 'Save' : 'Create'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#src-err')
      const saveBtn = wrap.querySelector('#src-save')
      let iconKey = source ? source.icon : 'other'
      wrap.querySelector('#src-icons').addEventListener('click', (e) => {
        const b = e.target.closest('[data-icon]')
        if (!b) return
        iconKey = b.dataset.icon
        wrap.querySelectorAll('.icon-opt').forEach((x) => x.classList.toggle('active', x === b))
      })
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#src-name').value.trim()
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the source name.'); return }
        saveBtn.disabled = true
        try {
          if (isEdit) await api('/admin/sources/' + source.id, { method: 'PATCH', body: { name, icon: iconKey, active: wrap.querySelector('#src-active').checked } })
          else await api('/admin/sources', { method: 'POST', body: { name, icon: iconKey } })
          closeSheet()
          toast(isEdit ? 'Source updated' : 'Source created', 'ok')
          await loadMeta(true)
          loadTab(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save source')
          saveBtn.disabled = false
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------
async function loadProjects(view, body) {
  const meta = await loadMeta(true)
  const list = meta.projects || []
  if (!list.length) {
    body.innerHTML = `<div class="panel">${emptyState({ iconName: 'building', title: 'No projects yet', text: 'Add the property projects your team sells.', actionLabel: 'Add project', actionAttr: 'data-admin-add' })}</div>`
    body.querySelector('[data-admin-add]')?.addEventListener('click', () => openAddSheet(view))
    return
  }
  body.innerHTML = `<div class="list-gap">${list
    .map(
      (p) => `<div class="row-card">
        <span class="rc-icon">${icon('building', 18)}</span>
        <span class="rc-main">
          <span class="rc-title">${esc(p.name)}</span>
          <span class="rc-sub">${esc(p.location || 'Location not set')}</span>
        </span>
        <button type="button" class="icon-btn" data-edit-project="${p.id}" aria-label="Edit project">${icon('note', 16)}</button>
      </div>`
    )
    .join('')}</div>`
  const map = new Map(list.map((p) => [p.id, p]))
  body.querySelectorAll('[data-edit-project]').forEach((el) =>
    el.addEventListener('click', () => openProjectSheet(view, map.get(Number(el.dataset.editProject))))
  )
}

function openProjectSheet(view, project) {
  const isEdit = !!project
  openSheet({
    title: isEdit ? 'Edit project' : 'Add project',
    bodyHtml: `<div id="proj-err"></div>
      <div class="field"><label for="proj-name">Project name</label><input class="input" id="proj-name" type="text" placeholder="e.g. Malhar Tiara" value="${esc(project ? project.name : '')}" /></div>
      <div class="field"><label for="proj-location">Location</label><input class="input" id="proj-location" type="text" placeholder="e.g. Punawale, Pune" value="${esc(project && project.location ? project.location : '')}" /></div>
      ${isEdit ? `<div class="field"><label>Status</label>
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="proj-active" ${project.active ? 'checked' : ''} /><span class="sw-track"></span></span>Active
        </label>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="proj-save">${icon('check', 16)} ${isEdit ? 'Save' : 'Create'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#proj-err')
      const saveBtn = wrap.querySelector('#proj-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#proj-name').value.trim()
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the project name.'); return }
        saveBtn.disabled = true
        try {
          const body = { name, location: wrap.querySelector('#proj-location').value.trim() }
          if (isEdit) body.active = wrap.querySelector('#proj-active').checked
          if (isEdit) await api('/admin/projects/' + project.id, { method: 'PATCH', body })
          else await api('/admin/projects', { method: 'POST', body })
          closeSheet()
          toast(isEdit ? 'Project updated' : 'Project created', 'ok')
          loadTab(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save project')
          saveBtn.disabled = false
        }
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Pipelines
// ---------------------------------------------------------------------------
async function loadPipelines(view, body) {
  const data = await api('/admin/pipelines')
  const list = data.pipelines || []
  body.innerHTML = `<div class="list-gap">${list
    .map(
      (p) => `<button type="button" class="row-card" data-edit-pipeline="${p.id}">
        <span class="rc-icon" style="background:${esc(p.color || '#157a6b')}1f;color:${esc(p.color || '#157a6b')}">${icon('layers', 18)}</span>
        <span class="rc-main">
          <span class="rc-title">${esc(p.name)} <span style="font-weight:600;color:#7e86a3;font-size:11px">#${esc(p.code)}</span></span>
          <span class="rc-sub">${p.lead_count} leads · ${p.active ? 'Active' : 'Inactive'}</span>
        </span>
        <span class="rc-right">${icon('chevronRight', 16)}</span>
      </button>`
    )
    .join('')}</div>`
  const map = new Map(list.map((p) => [p.id, p]))
  body.querySelectorAll('[data-edit-pipeline]').forEach((el) =>
    el.addEventListener('click', () => openPipelineEditSheet(view, map.get(Number(el.dataset.editPipeline))))
  )
}

function openPipelineEditSheet(view, p) {
  const isEdit = !!p
  openSheet({
    title: isEdit ? 'Edit pipeline' : 'Add pipeline',
    bodyHtml: `<div id="pipe-err"></div>
      <div class="field"><label for="pipe-name">Pipeline name</label><input class="input" id="pipe-name" type="text" placeholder="e.g. Presales Pipeline" value="${esc(p ? p.name : '')}" /></div>
      <div class="field-row">
        <div class="field"><label for="pipe-code">Identifier</label><input class="input" id="pipe-code" type="text" placeholder="e.g. 55" value="${esc(p ? p.code : '')}" /></div>
        <div class="field"><label for="pipe-color">Colour</label><input class="input" id="pipe-color" type="color" value="${esc(p ? p.color || '#157a6b' : '#157a6b')}" style="padding:4px;height:44px" /></div>
      </div>
      ${isEdit ? `<div class="field"><label>Status</label>
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="pipe-active" ${p.active ? 'checked' : ''} /><span class="sw-track"></span></span>Active
        </label>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="pipe-save">${icon('check', 16)} ${isEdit ? 'Save' : 'Create'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#pipe-err')
      const saveBtn = wrap.querySelector('#pipe-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#pipe-name').value.trim()
        const code = wrap.querySelector('#pipe-code').value.trim().replace(/^#/, '')
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the pipeline name.'); return }
        if (!code) { errBox.innerHTML = formErrorHtml('Please enter the pipeline identifier.'); return }
        saveBtn.disabled = true
        try {
          const body = { name, code, color: wrap.querySelector('#pipe-color').value }
          if (isEdit) { body.active = wrap.querySelector('#pipe-active').checked; await api('/admin/pipelines/' + p.id, { method: 'PATCH', body }) }
          else await api('/admin/pipelines', { method: 'POST', body })
          closeSheet()
          toast(isEdit ? 'Pipeline updated' : 'Pipeline created', 'ok')
          await loadMeta(true)
          loadTab(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save pipeline')
          saveBtn.disabled = false
        }
      })
    }
  })
}
