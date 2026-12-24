// ===========================================================================
// MALHAR REALTY CRM — Projects (everyone can view and add; admins edit)
// ===========================================================================
import { api, loadMeta, buildQuery } from '../api.js'
import { icon, esc, toast, openSheet, closeSheet, errorState, emptyState, formErrorHtml, STATUS_META } from '../ui.js'
import { ctx } from '../context.js'

let canEdit = false

export function renderProjects(view) {
  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-back aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title"><h2>Projects</h2><p>Leads, hot leads &amp; visits per project</p></div>
      <button class="back-btn" type="button" data-add aria-label="Add project">${icon('plus', 19)}</button>
    </header>
    <div class="page" id="proj-body"><div class="sk-card" style="height:80px"></div><div class="sk-card" style="height:80px"></div></div>`
  view.querySelector('[data-back]').addEventListener('click', () => (history.length > 1 ? history.back() : (location.hash = '#/leads')))
  view.querySelector('[data-add]').addEventListener('click', () => openProjectSheet(view, null))
  ctx.liveRefresh = () => load(view)
  load(view)
}

async function load(view) {
  const body = view.querySelector('#proj-body')
  try {
    const data = await api('/projects' + buildQuery({ pipeline_id: ctx.pipelineParam() }))
    canEdit = !!data.can_edit
    const list = data.projects || []
    if (!list.length) {
      body.innerHTML = `<div class="panel">${emptyState({ iconName: 'building', title: 'No projects yet', text: 'Add the projects your team shows to customers.', actionLabel: 'Add project', actionAttr: 'data-add-empty' })}</div>`
      body.querySelector('[data-add-empty]')?.addEventListener('click', () => openProjectSheet(view, null))
      return
    }
    body.innerHTML = `<div class="list-gap">${list.map((p) => `<div class="proj-card ${p.active ? '' : 'off'}">
        <div class="pc-top">
          <span class="rc-icon">${icon('building', 18)}</span>
          <div class="pc-head"><b>${esc(p.name)}${p.active ? '' : ' <span class="pill grey" style="font-size:9.5px">Off</span>'}</b><span>${icon('pin', 11)} ${esc(p.location || 'Location not set')}</span></div>
          ${canEdit ? `<button type="button" class="icon-btn" data-edit="${p.id}" aria-label="Edit project">${icon('note', 16)}</button>` : ''}
        </div>
        <div class="pc-stats">
          <span><b>${p.leads}</b>Leads</span>
          <span><b style="color:${STATUS_META.Hot.color}">${p.hot}</b>Hot</span>
          <span><b>${p.visits}</b>Visits</span>
          <span><b style="color:${STATUS_META.Win.color}">${p.won}</b>Won</span>
        </div>
      </div>`).join('')}</div>`
    const map = new Map(list.map((p) => [p.id, p]))
    body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openProjectSheet(view, map.get(Number(b.dataset.edit)))))
  } catch (err) {
    body.innerHTML = errorState(err.message, 'data-proj-retry')
    body.querySelector('[data-proj-retry]')?.addEventListener('click', () => load(view))
  }
}

function openProjectSheet(view, project) {
  const isEdit = !!project
  openSheet({
    title: isEdit ? 'Edit project' : 'Add project',
    bodyHtml: `<div id="proj-err"></div>
      <div class="field"><label for="proj-name">Project name</label><input class="input" id="proj-name" type="text" maxlength="80" placeholder="e.g. Malhar Tiara" value="${esc(project ? project.name : '')}" /></div>
      <div class="field"><label for="proj-location">Location</label><input class="input" id="proj-location" type="text" maxlength="120" placeholder="e.g. Punawale, Pune" value="${esc(project && project.location ? project.location : '')}" /></div>
      ${isEdit ? `<label class="switch-row"><span class="switch"><input type="checkbox" id="proj-active" ${project.active ? 'checked' : ''} /><span class="sw-track"></span></span>Active (shown in forms)</label>` : ''}`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="proj-save">${icon('check', 16)} ${isEdit ? 'Save' : 'Add project'}</button>`,
    onMount(wrap) {
      const err = wrap.querySelector('#proj-err')
      const save = wrap.querySelector('#proj-save')
      save.addEventListener('click', async () => {
        err.innerHTML = ''
        const name = wrap.querySelector('#proj-name').value.trim()
        if (name.length < 2) { err.innerHTML = formErrorHtml('Please enter the project name.'); return }
        save.disabled = true
        try {
          const body = { name, location: wrap.querySelector('#proj-location').value.trim() }
          if (isEdit) {
            body.active = wrap.querySelector('#proj-active').checked
            await api('/admin/projects/' + project.id, { method: 'PATCH', body })
          } else {
            const res = await api('/admin/projects', { method: 'POST', body })
            if (res.existing) toast('This project already exists', 'ok')
          }
          closeSheet()
          toast(isEdit ? 'Project updated' : 'Project added', 'ok')
          await loadMeta(true).catch(() => {})
          load(view)
        } catch (e2) {
          err.innerHTML = formErrorHtml(e2.message || 'Could not save project')
          save.disabled = false
        }
      })
    }
  })
}
