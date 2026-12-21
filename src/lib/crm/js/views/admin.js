// ===========================================================================
// MALHAR REALTY CRM — Admin screens (employees, sources, projects, pipelines)
// ===========================================================================
import { state, api, loadMeta, isAdmin } from '../api.js'
import {
  icon, esc, toast, openSheet, closeSheet, confirmSheet, emptyState, errorState,
  formErrorHtml, clearFormErrors, setFieldError, avatarColor, initials
} from '../ui.js'
import { ctx } from '../context.js'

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
    employees: { title: 'Employees', sub: 'Team members & roles' },
    sources: { title: 'Lead Sources', sub: 'Sources & sub-sources' },
    projects: { title: 'Projects', sub: 'Property projects' },
    pipelines: { title: 'Pipelines', sub: 'Sales pipelines' }
  }
  const t = titles[currentTab] || titles.employees

  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-admin-back aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title"><h2>${esc(t.title)}</h2><p>${esc(t.sub)}</p></div>
      <button class="back-btn" type="button" data-admin-add aria-label="Add">${icon('plus', 19)}</button>
    </header>
    <div class="page" id="admin-body">
      <div class="sk-card" style="height:70px"></div>
      <div class="sk-card" style="height:70px"></div>
    </div>`

  bindBack(view)
  view.querySelector('[data-admin-add]').addEventListener('click', () => openAddSheet(view))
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
  } catch (err) {
    body.innerHTML = errorState(err.message || 'Unable to load data')
  }
}

// ---------------------------------------------------------------------------
// Employees
// ---------------------------------------------------------------------------
async function loadEmployees(view, body) {
  const data = await api('/admin/employees')
  const list = data.employees || []
  if (!list.length) {
    body.innerHTML = `<div class="panel">${emptyState({ iconName: 'users', title: 'No employees yet', text: 'Add your first team member.', actionLabel: 'Add employee', actionAttr: 'data-admin-add' })}</div>`
    view.querySelector('[data-admin-add]').addEventListener('click', () => openAddSheet(view))
    body.querySelector('[data-admin-add]')?.addEventListener('click', () => openAddSheet(view))
    return
  }
  body.innerHTML = `<div class="list-gap">${list
    .map(
      (e) => `<button type="button" class="row-card" data-emp="${e.id}">
        <span class="rc-icon" style="background:${esc(avatarColor(null, e.name))}20;color:${esc(avatarColor(null, e.name))}">${esc(initials(e.name))}</span>
        <span class="rc-main">
          <span class="rc-title">${esc(e.name)} ${!e.active ? '<span class="pill grey" style="margin-left:4px;font-size:9.5px">Inactive</span>' : ''}</span>
          <span class="rc-sub">${esc(ROLE_LABEL[e.role] || e.role)} · @${esc(e.username)} · ${e.presales_leads + e.sales_leads} leads</span>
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
      ${!isEdit ? `<div class="field"><label for="emp-username">Username</label><input class="input" id="emp-username" name="username" type="text" autocapitalize="none" spellcheck="false" placeholder="e.g. ayush" /></div>` : ''}
      <div class="field"><label for="emp-role">Role</label>
        <select class="select" id="emp-role" name="role">
          ${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${emp && emp.role === k ? 'selected' : (!emp && k === 'presales' ? 'selected' : '')}>${v}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label for="emp-email">Email (optional)</label><input class="input" id="emp-email" name="email" type="email" placeholder="name@malharrealty.com" value="${esc(emp && emp.email ? emp.email : '')}" /></div>
      <div class="field"><label for="emp-phone">Phone (optional)</label><input class="input" id="emp-phone" name="phone" type="tel" inputmode="numeric" placeholder="10-digit mobile" value="${esc(emp && emp.phone ? emp.phone : '')}" /></div>
      <div class="field"><label for="emp-pipeline">Pipeline</label><select class="select" id="emp-pipeline" name="pipeline_id">${pipelineOpts}</select></div>
      <div class="field"><label for="emp-password">${isEdit ? 'New password (leave blank to keep)' : 'Password'}</label><input class="input" id="emp-password" name="password" type="password" placeholder="${isEdit ? '••••••' : 'At least 6 characters'}" autocomplete="new-password" /></div>
      ${isEdit ? `<div class="field"><label>Account status</label>
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="emp-active" ${emp.active ? 'checked' : ''} /><span class="sw-track"></span></span>
          Active (can sign in)
        </label>
      </div>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="emp-save">${icon('check', 16)} ${isEdit ? 'Save changes' : 'Create employee'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#emp-err')
      const saveBtn = wrap.querySelector('#emp-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#emp-name').value.trim()
        const role = wrap.querySelector('#emp-role').value
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the employee name.'); return }
        const body = { name, role, email: wrap.querySelector('#emp-email').value.trim(), phone: wrap.querySelector('#emp-phone').value.trim(), pipeline_id: Number(wrap.querySelector('#emp-pipeline').value) || null }
        const password = wrap.querySelector('#emp-password').value
        if (!isEdit) {
          body.username = wrap.querySelector('#emp-username').value.trim().toLowerCase()
          body.password = password
          if (!body.username) { errBox.innerHTML = formErrorHtml('Please enter a username.'); return }
          if (password.length < 6) { errBox.innerHTML = formErrorHtml('Password must be at least 6 characters.'); return }
        } else {
          if (password) body.password = password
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

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------
async function loadSources(view, body) {
  const data = await api('/admin/sources')
  const list = data.sources || []
  if (!list.length) {
    body.innerHTML = `<div class="panel">${emptyState({ iconName: 'tag', title: 'No lead sources', text: 'Add sources like CP, Facebook Ads or Malhar Realty.', actionLabel: 'Add source', actionAttr: 'data-admin-add' })}</div>`
    body.querySelector('[data-admin-add]')?.addEventListener('click', () => openAddSheet(view))
    return
  }
  body.innerHTML = `<div class="list-gap">${list
    .map(
      (s) => `<div class="panel" style="padding:12px 13px">
        <div style="display:flex;align-items:center;gap:10px">
          <span class="rc-icon" style="width:36px;height:36px">${icon('tag', 17)}</span>
          <div style="flex:1;min-width:0">
            <div class="rc-title">${esc(s.name)} <span style="font-weight:600;color:#7e86a3;font-size:11px">· ${s.lead_count} leads</span></div>
            <div class="rc-sub">${s.active ? 'Active' : 'Inactive'} · ${s.sub_sources.length} sub-source${s.sub_sources.length === 1 ? '' : 's'}</div>
          </div>
          <button type="button" class="icon-btn" data-edit-source="${s.id}" aria-label="Edit source">${icon('note', 16)}</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">
          ${s.sub_sources.map((ss) => `<span class="pill ${ss.active ? '' : 'grey'}">${esc(ss.name)}${!ss.active ? ' (off)' : ''}</span>`).join('')}
          <button type="button" class="pill" style="background:#eef1f8;color:#2f3fd4" data-add-sub="${s.id}">${icon('plus', 11)} Sub-source</button>
        </div>
      </div>`
    )
    .join('')}</div>`

  const map = new Map(list.map((s) => [s.id, s]))
  body.querySelectorAll('[data-edit-source]').forEach((el) =>
    el.addEventListener('click', () => openSourceSheet(view, map.get(Number(el.dataset.editSource))))
  )
  body.querySelectorAll('[data-add-sub]').forEach((el) =>
    el.addEventListener('click', () => openSubSourceSheet(view, Number(el.dataset.addSub)))
  )
}

function openSourceSheet(view, source) {
  const isEdit = !!source
  openSheet({
    title: isEdit ? 'Edit source' : 'Add source',
    bodyHtml: `<div id="src-err"></div>
      <div class="field"><label for="src-name">Source name</label><input class="input" id="src-name" type="text" placeholder="e.g. Facebook Ads" value="${esc(source ? source.name : '')}" /></div>
      ${isEdit ? `<div class="field"><label>Status</label>
        <label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#2b3152;text-transform:none;letter-spacing:0">
          <span class="switch"><input type="checkbox" id="src-active" ${source.active ? 'checked' : ''} /><span class="sw-track"></span></span>Active
        </label>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="src-save">${icon('check', 16)} ${isEdit ? 'Save' : 'Create'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#src-err')
      const saveBtn = wrap.querySelector('#src-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#src-name').value.trim()
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the source name.'); return }
        saveBtn.disabled = true
        try {
          if (isEdit) await api('/admin/sources/' + source.id, { method: 'PATCH', body: { name, active: wrap.querySelector('#src-active').checked } })
          else await api('/admin/sources', { method: 'POST', body: { name } })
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

function openSubSourceSheet(view, sourceId) {
  openSheet({
    title: 'Add sub-source',
    bodyHtml: `<div id="sub-err"></div>
      <div class="field"><label for="sub-name">Sub-source name</label><input class="input" id="sub-name" type="text" placeholder="e.g. Lead Form, WhatsApp" /></div>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="sub-save">${icon('check', 16)} Create</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#sub-err')
      const saveBtn = wrap.querySelector('#sub-save')
      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#sub-name').value.trim()
        if (name.length < 2) { errBox.innerHTML = formErrorHtml('Please enter the sub-source name.'); return }
        saveBtn.disabled = true
        try {
          await api('/admin/sub-sources', { method: 'POST', body: { source_id: sourceId, name } })
          closeSheet()
          toast('Sub-source created', 'ok')
          await loadMeta(true)
          loadTab(view)
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save sub-source')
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
        <span class="rc-icon" style="background:${esc(p.color || '#2f3fd8')}1f;color:${esc(p.color || '#2f3fd8')}">${icon('layers', 18)}</span>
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
        <div class="field"><label for="pipe-color">Colour</label><input class="input" id="pipe-color" type="color" value="${esc(p ? p.color || '#2f3fd8' : '#2f3fd8')}" style="padding:4px;height:44px" /></div>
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
