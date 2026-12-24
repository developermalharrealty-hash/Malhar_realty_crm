// ===========================================================================
// MALHAR REALTY CRM — Visit Done (all site visits, by category)
// ===========================================================================
import { api, buildQuery } from '../api.js'
import { icon, esc, errorState, emptyState, fmtWhen, avatarColor, initials, statusChip, VISIT_CATEGORIES } from '../ui.js'
import { ctx } from '../context.js'

const S = { cat: 'all', req: 0 }

export function renderVisits(view) {
  view.innerHTML = `<header class="sub-header">
      <button class="back-btn" type="button" data-back aria-label="Back">${icon('chevronLeft', 20)}</button>
      <div class="sub-title"><h2>Visit Done</h2><p>Site visits · projects shown · outcome</p></div>
      <span style="width:6px"></span>
    </header>
    <div class="page">
      <div class="chips-scroll" id="visit-tabs"></div>
      <div id="visit-slot"><div class="sk-card" style="height:110px"></div><div class="sk-card" style="height:110px"></div></div>
    </div>`
  view.querySelector('[data-back]').addEventListener('click', () => (history.length > 1 ? history.back() : (location.hash = '#/leads')))
  ctx.liveRefresh = () => load(view)
  load(view)
}

function tabsHtml(counts) {
  const items = [{ key: 'all', color: '#157a6b', label: 'All visits' }, ...VISIT_CATEGORIES.map((v) => ({ key: v.key, color: v.color, label: v.key }))]
  return items.map((it) => `<button type="button" class="chip ${S.cat === it.key ? 'active' : ''}" data-cat="${esc(it.key)}">
      ${it.key !== 'all' ? `<span class="chip-dot" style="background:${it.color}"></span>` : ''}${esc(it.label)}<span class="chip-count">${counts[it.key] || 0}</span>
    </button>`).join('')
}

async function load(view) {
  const id = ++S.req
  const slot = view.querySelector('#visit-slot')
  try {
    const data = await api('/visits' + buildQuery({ category: S.cat === 'all' ? null : S.cat, pipeline_id: ctx.pipelineParam() }))
    if (id !== S.req || !slot.isConnected) return
    const tabs = view.querySelector('#visit-tabs')
    tabs.innerHTML = tabsHtml(data.counts || {})
    tabs.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { S.cat = b.dataset.cat; load(view) }))
    const list = data.visits || []
    if (!list.length) {
      slot.innerHTML = `<div class="panel">${emptyState({ iconName: 'map', title: 'No site visits yet', text: 'Open a lead and tap “Visit done” after the customer visits a project.' })}</div>`
      return
    }
    slot.innerHTML = `<div class="list-gap">${list.map((v) => {
      const cat = VISIT_CATEGORIES.find((c) => c.key === v.category) || { color: '#157a6b' }
      const l = v.lead || { name: 'Lead', lead_code: v.lead_id }
      return `<a class="visit-card" href="#/lead/${v.lead_id}">
        <div class="vc-top">
          <span class="lc-avatar" style="width:36px;height:36px;font-size:12.5px;background:${esc(avatarColor(l.avatar_color, l.name))}">${esc(initials(l.name))}</span>
          <div class="vc-head"><b>${esc(l.name)}</b><span>#${esc(l.lead_code)}${l.owner ? ' · ' + esc(l.owner) : ''}</span></div>
          <span class="visit-cat" style="--vc:${cat.color}">${esc(v.category)}</span>
        </div>
        <div class="vi-projects">${(v.projects || []).map((p) => `<span class="pill">${icon('building', 11)} ${esc(p)}</span>`).join('')}</div>
        ${v.remark ? `<div class="vi-remark">${esc(v.remark)}</div>` : ''}
        <div class="vc-foot"><span>${icon('clock', 11)} ${esc(fmtWhen(v.visited_at))} · ${esc(v.created_by_name || '')}</span>${l.status ? statusChip(l.status) : ''}</div>
      </a>`
    }).join('')}</div>`
  } catch (err) {
    if (id !== S.req) return
    slot.innerHTML = errorState(err.message, 'data-visit-retry')
    slot.querySelector('[data-visit-retry]')?.addEventListener('click', () => load(view))
  }
}
