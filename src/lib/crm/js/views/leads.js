// ===========================================================================
// MALHAR REALTY CRM — Leads (main screen)
// ===========================================================================
import { state, api, can, loadMeta, buildQuery, defaultFilters, activeFilterCount } from '../api.js'
import {
  icon, esc, toast, initials, openSheet, statusChip, emptyState, errorState,
  skeletonCards, fmtDate, fmtMobile, debounce, avatarColor, STATUS_META, STATUS_ORDER, sourceLogo
} from '../ui.js'
import { ctx } from '../context.js'

const PAGE_SIZE = 15

const S = {
  filters: defaultFilters(),
  category: 'all', // 'all' | a status | 'visits'
  items: [],
  counts: { all: 0, visits: 0 },
  sources: [],
  total: 0,
  page: 1,
  hasMore: false,
  loading: false,
  loadingMore: false,
  error: null,
  requestId: 0,
  sourceFilterName: null, // when a source row is tapped
  initialized: false
}

let dirty = false
export function markLeadsDirty() {
  dirty = true
}

const isStatusTab = () => !['all', 'visits'].includes(S.category)

function currentQuery() {
  const f = S.filters
  return {
    search: f.search,
    // The open tab narrows the list; the filters narrow the tab counts as well.
    status: isStatusTab() ? S.category : null,
    status_filter: f.status,
    visit: S.category === 'visits' ? 1 : null,
    source_id: f.source_id,
    channel: f.channel,
    presales_owner_id: f.presales_owner_id,
    project_id: f.project_id,
    lead_code: f.lead_code,
    date_from: f.date_from,
    date_to: f.date_to,
    page: 1,
    limit: PAGE_SIZE
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function leadCardHtml(lead) {
  const color = avatarColor(lead.avatar_color, lead.name)
  return `<article class="lead-card" data-lead-id="${lead.id}">
    <div class="lc-top">
      <div class="lc-avatar" style="background:${esc(color)}">${esc(initials(lead.name))}</div>
      <div class="lc-headtext">
        <h3 class="lc-name">${esc(lead.name)}</h3>
        <div class="lc-id">Lead #${esc(lead.lead_code)}</div>
      </div>
      ${statusChip(lead.status)}
    </div>
    ${lead.followup_due ? `<div class="lc-flags">
      ${lead.followup_due ? `<span class="flag flag-due">${icon('bell', 11)} Follow-up due</span>` : ''}
      ${lead.visit_count ? `<span class="flag flag-visit">${icon('map', 11)} Visited</span>` : ''}
    </div>` : lead.visit_count ? `<div class="lc-flags"><span class="flag flag-visit">${icon('map', 11)} ${esc(lead.last_visit_category || 'Visited')}</span></div>` : ''}
    <div class="lc-grid">
      <div class="lc-col">
        <div class="lc-field">
          <span class="lc-label">Mobile</span>
          <span class="lc-value is-mobile">${esc(fmtMobile(lead.mobile) || '—')}</span>
        </div>
        <div class="lc-field">
          <span class="lc-label">Source</span>
          <span class="lc-value src-inline ${lead.source_name ? '' : 'is-empty'}">${sourceLogo(lead.source_icon || 'other', 16)} ${esc(lead.source_name || 'Not set')}</span>
        </div>
      </div>
      <div class="lc-col">
        <div class="lc-field">
          <span class="lc-label">Project</span>
          <span class="lc-value ${lead.project_name ? '' : 'is-empty'}">${esc(lead.project_name || '—')}</span>
        </div>
        <div class="lc-field">
          <span class="lc-label">Presales Owner</span>
          <span class="lc-value ${lead.presales_owner_name ? '' : 'is-empty'}">${esc(lead.presales_owner_name || 'Unassigned')}</span>
        </div>
      </div>
    </div>
    ${lead.remarks ? `<div class="lc-preview">${icon('note', 12)}<span>${esc(lead.remarks)}</span></div>` : ''}
    <div class="lc-bottom">
      <span class="lc-date">${icon('clock', 12)} ${esc(fmtDate(lead.created_at))}</span>
      <button class="btn-view" type="button" data-view-lead="${lead.id}">View Lead ${icon('chevronRight', 15, 2.6)}</button>
    </div>
  </article>`
}

function chipsHtml() {
  const c = S.counts
  const st = (k) => ({ key: k, label: k, count: c[k] || 0, color: STATUS_META[k].color })
  const items = [
    { key: 'all', label: 'All leads', count: c.all || 0, color: '#157a6b' },
    st('New'), st('Hot'), st('Warm'), st('Cold'), st('Ringing'), st('Out of Service'),
    { key: 'visits', label: 'Visit Done', count: c.visits || 0, color: '#0d9488' },
    st('Not Searching'), st('Win'), st('Lost')
  ]
  return items
    .map(
      (it) => `<button type="button" class="chip ${S.category === it.key ? 'active' : ''}" data-chip="${it.key}">
        ${it.key !== 'all' ? `<span class="chip-dot" style="background:${it.color}"></span>` : ''}
        ${esc(it.label)}
        <span class="chip-count">${it.count}</span>
      </button>`
    )
    .join('')
}

function activeFilterChipsHtml() {
  const f = S.filters
  const meta = state.meta || { sources: [], projects: [], employees: [] }
  const chips = []
  const add = (key, label) => chips.push(`<span class="af-chip">${esc(label)}<button type="button" data-clear-filter="${key}" aria-label="Remove filter">${icon('x', 12)}</button></span>`)
  if (f.source_id) add('source_id', 'Source: ' + (sourceById(f.source_id)?.name || f.source_id))
  if (f.channel) add('channel', 'Via: ' + (CHANNELS.find((x) => x.key === f.channel)?.label || f.channel))
  if (f.status.length) add('status', 'Status: ' + f.status.join(', '))
  if (f.presales_owner_id) add('presales_owner_id', 'Owner: ' + (meta.employees.find((e) => e.id === f.presales_owner_id)?.name || f.presales_owner_id))
  if (f.project_id) add('project_id', 'Project: ' + (meta.projects.find((p) => p.id === f.project_id)?.name || f.project_id))
  if (f.lead_code) add('lead_code', 'Lead #' + f.lead_code)
  if (f.date_from || f.date_to) add('date', `Date: ${f.date_from || '…'} → ${f.date_to || '…'}`)
  return chips.length ? `<div class="active-filters">${chips.join('')}</div>` : ''
}

const CHANNELS = [
  { key: 'manual', label: 'Manual entry', icon: 'manual' },
  { key: 'meta', label: 'Meta Lead Ads', icon: 'meta' },
  { key: 'website', label: 'Website form', icon: 'website' },
  { key: 'instagram_bio', label: 'Instagram bio form', icon: 'instagram' },
  { key: 'facebook_bio', label: 'Facebook bio form', icon: 'facebook' }
]

// Older leads can have a source that is switched off now: it is not in the form
// options, so remember every source seen on leads.
const seenSources = new Map()
function setSources(list) {
  S.sources = list || []
  for (const s of S.sources) seenSources.set(s.id, s)
}
const activeSources = () => (state.meta && state.meta.sources) || []
const sourceById = (id) => activeSources().find((s) => s.id === id) || seenSources.get(id)

/** `list` plus the chosen source, when it is not in there. */
function withChosenSource(list) {
  const chosen = S.filters.source_id
  const s = chosen && !list.some((x) => x.id === chosen) && sourceById(chosen)
  return s ? [...list, { ...s, count: 0 }] : list
}

/** Sources that have leads under the current filters; the chosen one stays, even at 0. */
const pickableSources = () => withChosenSource(S.sources.length ? S.sources : activeSources().map((s) => ({ ...s, count: 0 })))

function sourcesRowHtml() {
  const picked = S.filters.source_id
  const all = picked ? pickableSources().filter((s) => s.id === picked) : S.sources
  const top = all.slice(0, 5)
  const filtered = S.filters.search || activeFilterCount(S.filters) > 0 || S.category !== 'all'
  return `<div class="sources-row">
    <button class="sources-line" type="button" data-action="source-filter">
      <span class="src-stack">${top.length ? top.map((s) => sourceLogo(s.icon || 'other', 20)).join('') : icon('tag', 14)}</span>
      <span>${top.length ? `<span class="src-names">${esc(top.map((s) => s.name).join(', '))}</span>` : filtered ? 'All sources' : 'No sources yet'}</span>
    </button>
    <span class="sources-count">${S.total} lead${S.total === 1 ? '' : 's'}</span>
  </div>`
}

function listHtml() {
  if (S.error) return errorState(S.error)
  if (S.items.length === 0) {
    const filtered = S.filters.search || activeFilterCount(S.filters) > 0 || S.category !== 'all'
    return filtered
      ? emptyState({
          iconName: 'search',
          title: 'No leads found',
          text: 'Try a different search or clear the filters to see all your leads.',
          actionLabel: 'Clear filters',
          actionAttr: 'data-action="clear-all"'
        })
      : emptyState({
          iconName: 'inbox',
          title: 'No leads yet',
          text: can('leads.create')
            ? 'Create your first lead to start tracking enquiries.'
            : 'Leads assigned to you will appear here.',
          actionLabel: can('leads.create') ? 'Add New Lead' : '',
          actionAttr: 'data-action="new-lead"'
        })
  }
  return `<div class="lead-list">${S.items.map(leadCardHtml).join('')}</div>
    <div class="load-more">
      ${S.hasMore
        ? `<button class="btn btn-ghost btn-sm" type="button" data-action="load-more" ${S.loadingMore ? 'disabled' : ''}>
            ${S.loadingMore ? 'Loading…' : `Load more (${S.total - S.items.length} remaining)`}
          </button>`
        : `<span style="font-size:11.5px;color:#9aa1ba">Showing all ${S.items.length} lead${S.items.length === 1 ? '' : 's'}</span>`}
    </div>`
}

// ---------------------------------------------------------------------------
// View entry
// ---------------------------------------------------------------------------
export function renderLeads(view) {
  const wasDirty = dirty && S.initialized
  if (!S.initialized || dirty) {
    S.initialized = true
    dirty = false
    if (wasDirty) {
      // Keep the current filters but pull the latest records (e.g. after editing a lead)
      S.page = 1
    }
  }

  view.innerHTML = `<section id="leads-view" aria-label="Leads">
    <div class="search-row">
      <div class="search-box">
        ${icon('search', 17)}
        <input id="lead-search" type="search" inputmode="search" placeholder="Search customer, mobile, ID..." value="${esc(S.filters.search)}" autocomplete="off" aria-label="Search leads" />
        <button class="search-clear" type="button" data-action="clear-search" ${S.filters.search ? '' : 'hidden'} aria-label="Clear search">${icon('x', 14)}</button>
      </div>
      <button class="filter-btn ${activeFilterCount(S.filters) > 0 ? 'is-active' : ''}" type="button" data-action="open-filter" id="filter-btn">
        ${icon('filter', 15)} Filter${activeFilterCount(S.filters) > 0 ? `<span class="filter-dot"></span>` : ''}
      </button>
    </div>
    <div class="chips-scroll" id="lead-chips">${chipsHtml()}</div>
    ${sourcesRowHtml()}
    <div id="active-filters-slot">${activeFilterChipsHtml()}</div>
    <div id="lead-list-slot">${S.loading && S.items.length === 0 ? `<div class="lead-list">${skeletonCards(4)}</div>` : listHtml()}</div>
  </section>
  ${can('leads.create') ? `<button class="fab" type="button" data-action="new-lead" aria-label="Add new lead">${icon('plus', 18)} Add Lead</button>` : ''}
  `

  bindLeadsEvents(view)
  ctx.liveRefresh = () => refreshLeads(view)

  if (wasDirty || (!S.loading && S.items.length === 0 && !S.error)) {
    fetchLeads(view, wasDirty)
  } else if (S.loading) {
    // A fetch is in flight (re-render during load) — refresh after it resolves
  }
}

function bindLeadsEvents(view) {
  const searchInput = view.querySelector('#lead-search')
  if (searchInput) {
    const doSearch = debounce(() => {
      S.filters.search = searchInput.value.trim()
      const clearBtn = view.querySelector('[data-action="clear-search"]')
      if (clearBtn) clearBtn.hidden = !S.filters.search
      reload(view)
    }, 300)
    searchInput.addEventListener('input', doSearch)
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        S.filters.search = searchInput.value.trim()
        reload(view)
        searchInput.blur()
      }
    })
  }

  view.querySelectorAll('[data-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.category = btn.dataset.chip
      const chips = view.querySelector('#lead-chips')
      if (chips) chips.innerHTML = chipsHtml()
      bindChips(view)
      reload(view)
    })
  })
}

function bindChips(view) {
  view.querySelectorAll('[data-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.category = btn.dataset.chip
      const chips = view.querySelector('#lead-chips')
      if (chips) chips.innerHTML = chipsHtml()
      bindChips(view)
      reload(view)
    })
  })
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
async function reload(view) {
  S.page = 1
  await fetchLeads(view, true)
}

async function fetchLeads(view, replace = false) {
  const reqId = ++S.requestId
  S.loading = true
  S.error = null

  if (!state.meta) {
    await loadMeta().catch(() => {})
  }

  const slot = view.querySelector('#lead-list-slot')
  if (replace || S.items.length === 0) {
    if (slot) slot.innerHTML = `<div class="lead-list">${skeletonCards(4)}</div>`
  }

  try {
    const q = currentQuery()
    if (S.page > 1) q.page = S.page
    const data = await api('/leads' + buildQuery(q))
    if (reqId !== S.requestId) return // stale response

    S.items = data.leads || []
    S.counts = data.counts || S.counts
    setSources(data.sources)
    S.total = data.total || 0
    S.hasMore = !!data.has_more
    S.loading = false
    S.loadingMore = false

    // Update all dynamic fragments in place (keeps search focus)
    const chips = view.querySelector('#lead-chips')
    if (chips) chips.innerHTML = chipsHtml()
    bindChips(view)

    const srcRow = view.querySelector('.sources-row')
    if (srcRow) srcRow.outerHTML = sourcesRowHtml()
    const afSlot = view.querySelector('#active-filters-slot')
    if (afSlot) afSlot.innerHTML = activeFilterChipsHtml()
    const fbtn = view.querySelector('#filter-btn')
    if (fbtn) {
      fbtn.className = 'filter-btn ' + (activeFilterCount(S.filters) > 0 ? 'is-active' : '')
      fbtn.innerHTML = `${icon('filter', 15)} Filter${activeFilterCount(S.filters) > 0 ? `<span class="filter-dot"></span>` : ''}`
    }
    if (slot) slot.innerHTML = listHtml()
    decorate(view)
  } catch (err) {
    if (reqId !== S.requestId) return
    S.loading = false
    S.loadingMore = false
    S.error = err.message || 'Unable to load leads'
    if (slot) slot.innerHTML = errorState(S.error)
    decorate(view)
  }
}

/** Background refresh: same filters, same number of loaded cards, no skeleton. */
async function refreshLeads(view) {
  if (S.loading || S.loadingMore) return false
  const reqId = ++S.requestId
  const limit = Math.min(200, Math.max(PAGE_SIZE, S.page * PAGE_SIZE))
  if (S.items.length > limit) { dirty = true; return } // very long list: reload on next visit
  const data = await api('/leads' + buildQuery({ ...currentQuery(), limit }))
  if (reqId !== S.requestId || S.loadingMore) return false
  S.items = data.leads || []
  S.counts = data.counts || S.counts
  setSources(data.sources)
  S.total = data.total || 0
  S.hasMore = !!data.has_more
  S.error = null
  dirty = false
  const chips = view.querySelector('#lead-chips')
  if (chips) chips.innerHTML = chipsHtml()
  bindChips(view)
  const srcRow = view.querySelector('.sources-row')
  if (srcRow) srcRow.outerHTML = sourcesRowHtml()
  const slot = view.querySelector('#lead-list-slot')
  if (slot) slot.innerHTML = listHtml()
  decorate(view)
}

async function loadMore(view) {
  if (S.loadingMore || !S.hasMore) return
  S.loadingMore = true
  const reqId = S.requestId
  const slot = view.querySelector('#lead-list-slot')
  if (slot) {
    const btn = slot.querySelector('[data-action="load-more"]')
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…' }
  }
  try {
    S.page += 1
    const q = currentQuery()
    q.page = S.page
    const data = await api('/leads' + buildQuery(q))
    if (reqId !== S.requestId) return // the filters changed meanwhile
    const seen = new Set(S.items.map((l) => l.id))
    S.items = S.items.concat((data.leads || []).filter((l) => !seen.has(l.id)))
    S.hasMore = !!data.has_more
    S.total = data.total || S.total
    S.counts = data.counts || S.counts
    S.loadingMore = false
    if (slot) slot.innerHTML = listHtml()
    decorate(view)
  } catch (err) {
    if (reqId !== S.requestId) return
    S.page -= 1
    S.loadingMore = false
    toast(err.message || 'Could not load more leads', 'err')
    if (slot) slot.innerHTML = listHtml()
    decorate(view)
  }
}

/** Wire list-level delegated handlers after slot HTML replacement */
function decorate(view) {
  const slot = view.querySelector('#lead-list-slot')
  if (!slot) return
  // card navigation (whole card except inner buttons)
  slot.querySelectorAll('[data-view-lead]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      location.hash = '#/lead/' + btn.dataset.viewLead
    })
  })
  slot.querySelectorAll('.lead-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button') || e.target.closest('a')) return
      location.hash = '#/lead/' + card.dataset.leadId
    })
  })
}

// ---------------------------------------------------------------------------
// Filters panel (sheet)
// ---------------------------------------------------------------------------
async function openFilterSheet(view) {
  if (!state.meta) await loadMeta().catch(() => {})
  const meta = state.meta || { sources: [], employees: [], projects: [] }
  const f = { ...S.filters, status: [...S.filters.status] }
  // A status opened from the tabs counts as chosen here too.
  const openedWith = f.status.length ? f.status : isStatusTab() ? [S.category] : []
  const selectedStatuses = new Set(openedWith)

  const statusOptions = STATUS_ORDER
    .map(
      (st) => `<button type="button" class="status-opt ${selectedStatuses.has(st) ? 'selected' : ''}" data-fstatus="${esc(st)}">
        <span class="so-radio" style="--sc:${STATUS_META[st].color}"></span>
        <span><span class="so-name">${esc(st)}</span><span class="so-hint" style="display:block">${esc(STATUS_META[st].hint)}</span></span>
      </button>`
    )
    .join('')

  const opt = (list, selected, placeholder, valueKey = 'id', labelKey = 'name') =>
    `<option value="">${esc(placeholder)}</option>` +
    list
      .map((x) => `<option value="${esc(x[valueKey])}" ${String(selected ?? '') === String(x[valueKey]) ? 'selected' : ''}>${esc(x[labelKey])}</option>`)
      .join('')

  const bodyHtml = `
    <div class="field">
      <label>Lead status</label>
      <div class="status-picker two-col" id="f-status-picker">${statusOptions}</div>
      <span class="hint">Select one or more. Leave empty for all statuses.</span>
    </div>
    <div class="field">
      <label for="f-source">Lead source</label>
      <select class="select" id="f-source" name="source_id">${opt(withChosenSource(meta.sources), f.source_id, 'All sources')}</select>
    </div>
    <div class="field">
      <label for="f-channel">Came via</label>
      <select class="select" id="f-channel" name="channel">${opt(CHANNELS, f.channel, 'All channels', 'key', 'label')}</select>
    </div>
    <div class="field">
      <label for="f-owner">Presales owner</label>
      <select class="select" id="f-owner" name="presales_owner_id">${opt(
        meta.employees.filter((e) => e.role !== 'sales'),
        f.presales_owner_id,
        'All owners'
      )}</select>
    </div>
    <div class="field">
      <label for="f-project">Project</label>
      <select class="select" id="f-project" name="project_id">${opt(meta.projects, f.project_id, 'All projects')}</select>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="f-from">Created from</label>
        <input class="input" id="f-from" name="date_from" type="date" value="${esc(f.date_from || '')}" />
      </div>
      <div class="field">
        <label for="f-to">Created to</label>
        <input class="input" id="f-to" name="date_to" type="date" value="${esc(f.date_to || '')}" />
      </div>
    </div>
    <div class="field">
      <label for="f-leadcode">Lead ID</label>
      <input class="input" id="f-leadcode" name="lead_code" type="text" inputmode="numeric" placeholder="e.g. 24707" value="${esc(f.lead_code || '')}" />
    </div>`

  openSheet({
    title: 'Filter leads',
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-ghost" id="filter-reset">Reset</button>
      <button type="button" class="btn btn-primary" id="filter-apply">${icon('check', 16)} Apply Filters</button>`,
    onMount(wrap, close) {
      const picker = wrap.querySelector('#f-status-picker')
      picker.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-fstatus]')
        if (!btn) return
        const st = btn.dataset.fstatus
        if (selectedStatuses.has(st)) {
          selectedStatuses.delete(st)
          btn.classList.remove('selected')
        } else {
          selectedStatuses.add(st)
          btn.classList.add('selected')
        }
      })
      const sourceSel = wrap.querySelector('#f-source')

      wrap.querySelector('#filter-reset').addEventListener('click', () => {
        S.filters = defaultFilters()
        S.category = 'all'
        close()
        reloadAndRender(view)
      })
      wrap.querySelector('#filter-apply').addEventListener('click', () => {
        const from = wrap.querySelector('#f-from').value || null
        const to = wrap.querySelector('#f-to').value || null
        if (from && to && from > to) {
          toast('“Created from” must be before “Created to”.', 'err')
          return
        }
        S.filters = {
          ...S.filters,
          source_id: Number(sourceSel.value) || null,
          channel: wrap.querySelector('#f-channel').value || null,
          presales_owner_id: Number(wrap.querySelector('#f-owner').value) || null,
          project_id: Number(wrap.querySelector('#f-project').value) || null,
          date_from: from,
          date_to: to,
          lead_code: wrap.querySelector('#f-leadcode').value.trim().replace(/^#/, '') || null
        }
        const picked = Array.from(selectedStatuses)
        if (picked.length !== openedWith.length || picked.some((st) => !openedWith.includes(st))) {
          // One status is simply its tab; several are a filter. "Visit Done" stays open with either.
          const asTab = picked.length === 1 && S.category !== 'visits'
          S.filters.status = asTab ? [] : picked
          if (S.category !== 'visits') S.category = asTab ? picked[0] : 'all'
        }
        close()
        reloadAndRender(view)
      })
    }
  })
}

function reloadAndRender(view) {
  // Re-render the static parts (chips filter etc.) then reload data
  const searchInput = view.querySelector('#lead-search')
  if (searchInput) searchInput.value = S.filters.search
  const clearBtn = view.querySelector('[data-action="clear-search"]')
  if (clearBtn) clearBtn.hidden = !S.filters.search
  reload(view)
}

function openSourceSheet(view) {
  const rows = pickableSources()
    .map(
      (s) => `<button type="button" class="opt-row ${S.filters.source_id === s.id ? 'selected' : ''}" data-src="${s.id}">
        ${sourceLogo(s.icon || 'other', 24)}${esc(s.name)}
        <span class="po-meta">${s.count} lead${s.count === 1 ? '' : 's'}</span>
      </button>`
    )
    .join('')
  openSheet({
    title: 'Filter by source',
    bodyHtml: `<p style="margin:0 2px 12px;font-size:12.5px;color:#7e86a3">Choose a source to narrow down the lead list.</p>
      <div class="opt-list">
        <button type="button" class="opt-row ${!S.filters.source_id ? 'selected' : ''}" data-src=""><span class="po-dot" style="background:#5b6488"></span>All sources</button>
        ${rows}
      </div>`,
    onMount(wrap, close) {
      wrap.querySelectorAll('[data-src]').forEach((btn) => {
        btn.addEventListener('click', () => {
          S.filters.source_id = btn.dataset.src ? Number(btn.dataset.src) : null
          close()
          reloadAndRender(view)
        })
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Global click delegation for leads screen actions
// ---------------------------------------------------------------------------
document.addEventListener('click', (e) => {
  const view = document.getElementById('leads-view')
  if (!view) return

  const clearFilter = e.target.closest('[data-clear-filter]')
  if (clearFilter) {
    const key = clearFilter.dataset.clearFilter
    if (key === 'date') { S.filters.date_from = null; S.filters.date_to = null }
    else if (key === 'status') S.filters.status = []
    else S.filters[key] = null
    clearFilter.closest('.af-chip').remove()
    reload(view)
    return
  }

  const btn = e.target.closest('[data-action]')
  if (!btn) return
  // only handle actions inside the leads screen (FAB is a sibling of #leads-view)
  if (btn.classList.contains('fab') && !view.parentElement.contains(btn)) return
  if (btn.closest('#header-slot')) return
  const action = btn.dataset.action

  if (action === 'clear-search') {
    S.filters.search = ''
    const input = view.querySelector('#lead-search')
    if (input) { input.value = ''; input.blur() }
    btn.hidden = true
    reload(view)
  } else if (action === 'open-filter') {
    openFilterSheet(view)
  } else if (action === 'source-filter') {
    openSourceSheet(view)
  } else if (action === 'load-more') {
    loadMore(view)
  } else if (action === 'clear-all') {
    S.filters = defaultFilters()
    S.category = 'all'
    const input = view.querySelector('#lead-search')
    if (input) input.value = ''
    reloadAndRender(view)
  } else if (action === 'new-lead') {
    ctx.openNewLead && ctx.openNewLead(view)
  }
})

/** Open the lead list on one status / box, for the dashboard's period. */
export function openLeadsWith(category, { date_from = null, date_to = null } = {}) {
  S.filters = { ...defaultFilters(), date_from, date_to }
  S.category = category || 'all'
  S.items = []
  dirty = true
  location.hash = '#/leads'
}
