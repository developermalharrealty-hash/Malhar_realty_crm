// ===========================================================================
// MALHAR REALTY CRM — Import leads from Excel / CSV (opened from Add Lead)
// Choose file → check what was found → import → result
// ===========================================================================
import { state, api, loadMeta } from '../api.js'
import { icon, esc, toast, openSheet, formErrorHtml, fmtDateShort } from '../ui.js'

const FIELD_LABELS = [
  ['name', 'Customer name'], ['mobile', 'Mobile'], ['email', 'Email'], ['status', 'Status'], ['source', 'Source'],
  ['project', 'Project'], ['owner', 'Presales owner'], ['sales_owner', 'Sales owner'], ['budget', 'Budget'],
  ['configuration', 'Configuration'], ['property_interest', 'Property interest'], ['requirements', 'Requirements'],
  ['remarks', 'Remarks'], ['created', 'Lead date'], ['note', 'Keep as a note'], ['skip', 'Do not import']
]
const ADMIN_ONLY = ['owner', 'sales_owner']
const MAX_FILE = 8 * 1024 * 1024
const leadsWord = (n) => `${n} lead${n === 1 ? '' : 's'}`

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('This file could not be opened. Please choose it again.'))
    r.readAsDataURL(file)
  })
}

function downloadSample() {
  const csv = '\ufeffName,Mobile,Email,Status,Source,Project,Budget,Configuration,Remarks,Date\r\n' +
    'Sample Customer,9876543210,sample@email.com,New,Referral,,50 Lakh+,2 BHK,Wants a site visit on Sunday,25/12/2026\r\n'
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'malhar-leads-sample.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function problemsHtml(res, title) {
  const total = res.counts.invalid + res.counts.repeated + res.counts.existing
  if (!total) return ''
  return `<details class="imp-box"><summary>${esc(title)} (${total})</summary><div class="imp-list">${res.problems
    .map((p) => `<div class="imp-row"><div><b>Row ${p.row}</b> · ${esc(p.name || 'No name')}${p.mobile ? ' · ' + esc(p.mobile) : ''}<small>${esc(p.reason)}</small></div></div>`)
    .join('')}${total > res.problems.length ? `<div class="imp-row"><div>…and ${total - res.problems.length} more</div></div>` : ''}</div></details>`
}

export async function openImportLeads({ onSaved } = {}) {
  const meta = state.meta || (await loadMeta().catch(() => null))
  if (!meta) {
    toast('Could not load form options', 'err')
    return
  }
  const admin = state.user.role === 'admin'
  const presales = meta.employees.filter((e) => e.role === 'presales' || e.role === 'admin')
  let file = null
  let data = ''
  let sheet = ''
  let mapping = {}
  let sourceId = ''
  let ownerId = ''
  let busy = false

  openSheet({
    title: 'Import leads',
    bodyHtml: '<div id="imp-err"></div><div id="imp-main"></div>',
    footerHtml: '<button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" id="imp-go" disabled>Import leads</button>',
    onMount(wrap) {
      const main = wrap.querySelector('#imp-main')
      const err = wrap.querySelector('#imp-err')
      const go = wrap.querySelector('#imp-go')
      const fail = (message) => {
        err.innerHTML = formErrorHtml(message)
        err.scrollIntoView({ block: 'nearest' })
      }

      function chooseView() {
        file = null
        data = ''
        sheet = ''
        mapping = {}
        go.disabled = true
        go.textContent = 'Import leads'
        main.innerHTML = `<button type="button" class="imp-drop" id="imp-drop">${icon('upload', 28)}Choose Excel or CSV file<small>.xlsx or .csv, up to 5000 leads</small></button>
          <input type="file" id="imp-input" hidden accept=".xlsx,.csv,.xls,.txt,text/csv,text/plain,text/comma-separated-values,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
          <ul class="imp-tips"><li>Use your own file. The columns are matched for you.</li><li>Only the mobile number is a must.</li><li>Numbers already in the CRM are not added again.</li><li>You see everything before it is saved.</li></ul>
          <button type="button" class="btn btn-ghost btn-block" id="imp-sample">${icon('download', 16)} Download sample file</button>`
        const input = main.querySelector('#imp-input')
        const drop = main.querySelector('#imp-drop')
        drop.addEventListener('click', () => input.click())
        input.addEventListener('change', () => pick(input.files[0]))
        drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over') })
        drop.addEventListener('dragleave', () => drop.classList.remove('over'))
        drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]) })
        main.querySelector('#imp-sample').addEventListener('click', downloadSample)
      }

      async function pick(f) {
        if (!f || busy) return
        err.innerHTML = ''
        if (f.size > MAX_FILE) return fail('This file is too big (limit 8 MB). Please split it into smaller files.')
        main.querySelector('#imp-drop').innerHTML = `${icon('refresh', 28)}Reading your file…<small>${esc(f.name)}</small>`
        try {
          data = await readBase64(f)
          file = f
        } catch (e) {
          chooseView()
          return fail(e.message)
        }
        await check()
      }

      const send = (commit) => api('/leads/import', {
        method: 'POST',
        body: { data, file_name: file.name, sheet: sheet || undefined, mapping, source_id: Number(sourceId) || null, owner_id: Number(ownerId) || null, commit }
      })

      async function check(openColumns = false) {
        if (busy) return
        busy = true
        go.disabled = true
        err.innerHTML = ''
        try {
          const res = await send(false)
          busy = false
          sheet = res.sheet
          previewView(res, openColumns)
        } catch (e) {
          busy = false
          chooseView()
          fail(e.message || 'This file could not be read.')
        }
      }

      function previewView(res, openColumns) {
        const has = (f) => res.columns.some((c) => c.field === f)
        const skipped = res.counts.invalid + res.counts.repeated + res.counts.existing
        const kept = Object.entries(res.kept)
        const opts = (list, selected) => list.map((x) => `<option value="${x.id}" ${String(selected) === String(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')
        const fields = FIELD_LABELS.filter(([k]) => admin || !ADMIN_ONLY.includes(k))
        main.innerHTML = `<div class="imp-file"><span>${esc(file.name)}</span><button type="button" class="btn btn-ghost btn-sm" id="imp-change">Change file</button></div>
          ${res.sheets.length > 1 ? `<div class="field"><label for="imp-sheet">Sheet</label><select class="select" id="imp-sheet">${res.sheets.map((s) => `<option value="${esc(s.name)}" ${s.name === res.sheet ? 'selected' : ''}>${esc(s.name)} (${s.rows} rows)</option>`).join('')}</select></div>` : ''}
          <div class="imp-stats">
            <div class="imp-stat ok"><b>${res.ready}</b>Ready to import</div>
            <div class="imp-stat"><b>${res.counts.existing + res.counts.repeated}</b>Duplicates</div>
            <div class="imp-stat"><b>${res.counts.invalid}</b>Wrong number</div>
          </div>
          ${has('mobile') ? '' : formErrorHtml('Which column has the mobile number? Choose it below.')}
          ${res.without_source ? `<div class="field"><label for="imp-source">Where did these leads come from? *</label><select class="select" id="imp-source"><option value="">Select source</option>${opts(meta.sources, sourceId)}</select>${res.without_source < res.ready ? `<small class="imp-note" style="margin:0">Used for the ${leadsWord(res.without_source)} without a known source</small>` : ''}</div>` : ''}
          ${admin && res.without_owner ? `<div class="field"><label for="imp-owner">Give these leads to</label><select class="select" id="imp-owner"><option value="">Divide equally between presales</option>${opts(presales, ownerId)}</select></div>` : ''}
          ${res.sample.length ? `<div class="imp-box"><div class="imp-list all">${res.sample
            .map((l) => `<div class="imp-row"><div><b>${esc(l.name)}</b> · ${esc(l.mobile)}<small>${[l.status, l.source, l.project, l.created_at && fmtDateShort(l.created_at)].filter(Boolean).map(esc).join(' · ')}</small></div></div>`)
            .join('')}${res.ready > res.sample.length ? `<div class="imp-row"><div><small>…and ${res.ready - res.sample.length} more</small></div></div>` : ''}</div></div>` : ''}
          ${res.ready && kept.length ? `<p class="imp-note">Kept as a note on the lead because the CRM has no such choice: ${kept.map(([k, n]) => `${esc(k)} (${n})`).join(', ')}.</p>` : ''}
          <details class="imp-box" ${openColumns || !has('mobile') || !has('name') ? 'open' : ''}><summary>Check columns (${res.columns.length})</summary><div class="imp-list">${res.columns
            .map((c) => `<div class="imp-row"><div><b>${esc(c.label)}</b><small>${esc(c.sample)}</small></div><select class="select" data-col="${c.index}" aria-label="${esc(c.label)}">${fields
              .concat(fields.some(([k]) => k === c.field) ? [] : [[c.field, 'Keep as a note']])
              .map(([k, label]) => `<option value="${k}" ${k === c.field ? 'selected' : ''}>${label}</option>`).join('')}</select></div>`)
            .join('')}</div></details>
          ${problemsHtml(res, 'Rows that will be skipped')}`

        go.disabled = !res.ready
        go.innerHTML = res.ready ? `${icon('check', 16)} Import ${leadsWord(res.ready)}` : skipped ? 'Nothing new to import' : 'Import leads'
        main.querySelector('#imp-change').addEventListener('click', () => { if (!busy) { err.innerHTML = ''; chooseView() } })
        const on = (id, fn) => { const el = main.querySelector(id); if (el) el.addEventListener('change', () => fn(el.value)) }
        on('#imp-sheet', (v) => { sheet = v; mapping = {}; check() })
        on('#imp-source', (v) => { sourceId = v; err.innerHTML = '' })
        on('#imp-owner', (v) => { ownerId = v })
        main.querySelectorAll('[data-col]').forEach((el) => el.addEventListener('change', () => {
          mapping[el.dataset.col] = el.value
          check(true)
        }))
        go.onclick = () => {
          if (busy) return
          if (res.without_source && !sourceId) {
            fail('Choose where these leads came from.')
            main.querySelector('#imp-source').classList.add('invalid')
            return
          }
          save(res)
        }
      }

      async function save(preview) {
        busy = true
        go.disabled = true
        go.textContent = 'Importing…'
        err.innerHTML = ''
        main.querySelectorAll('select, button').forEach((el) => { el.disabled = true })
        try {
          const res = await send(true)
          toast(`${leadsWord(res.created)} imported`, 'ok')
          doneView(res)
          if (onSaved) onSaved()
        } catch (e) {
          previewView(preview, false)
          fail(e.message || 'Could not import the leads')
        }
        busy = false
      }

      function doneView(res) {
        main.innerHTML = `<div class="imp-stats">
            <div class="imp-stat ok"><b>${res.created}</b>Imported</div>
            <div class="imp-stat"><b>${res.counts.existing + res.counts.repeated}</b>Duplicates</div>
            <div class="imp-stat"><b>${res.counts.invalid}</b>Wrong number</div>
          </div>
          <div class="imp-box"><div class="imp-list all">${res.owners.map((o) => `<div class="imp-row"><div>${esc(o.name)}</div><b>${leadsWord(o.count)}</b></div>`).join('')}</div></div>
          ${problemsHtml(res, 'Skipped rows')}`
        wrap.querySelector('.sheet-foot').innerHTML = '<button type="button" class="btn btn-primary" data-close>Done</button>'
      }

      chooseView()
    }
  })
}
