// ===========================================================================
// MALHAR REALTY CRM — Create / edit lead form (bottom sheet)
// ===========================================================================
import { state, api, can, loadMeta } from '../api.js'
import { icon, esc, toast, openSheet, closeSheet, formErrorHtml, sourceLogo, BUDGETS, CONFIGURATIONS } from '../ui.js'
import { POPULAR_COUNTRIES, OTHER_COUNTRIES, INDIA, countryByIso, splitMobile, joinMobile } from '../phone.js'
import { ctx } from '../context.js'
import { openImportLeads } from './importLeads.js'
import { markLeadsDirty } from './leads.js'

function selectHtml(name, list, selected, placeholder) {
  return (
    `<select class="select" id="lf-${name}" name="${name}">` +
    `<option value="">${esc(placeholder)}</option>` +
    list
      .map(
        (x) =>
          `<option value="${x.id}" ${String(selected ?? '') === String(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`
      )
      .join('') +
    `</select>`
  )
}

function choiceHtml(name, options, selected, placeholder) {
  return selectHtml(name, options.map((x) => ({ id: x, name: x })), selected, placeholder)
}

/** Country code button (a native list, so phones show their own picker) + number. */
function phoneHtml(country, number) {
  const opts = (list) => list.map((c) => `<option value="${c.iso}" ${c === country ? 'selected' : ''}>${c.flag} ${esc(c.name)} (+${c.dial})</option>`).join('')
  return `<div class="phone-input" id="lf-phone">
    <span class="phone-cc">
      <span class="phone-cc-label" aria-hidden="true">${ccLabel(country)}</span>
      <select id="lf-country" aria-label="Country code">
        <optgroup label="Popular">${opts(POPULAR_COUNTRIES)}</optgroup>
        <optgroup label="All countries">${opts(OTHER_COUNTRIES)}</optgroup>
      </select>
    </span>
    <input id="lf-mobile" name="mobile" type="tel" inputmode="tel" autocomplete="off" placeholder="${phoneHint(country)}" value="${esc(number)}" />
  </div>`
}
const ccLabel = (c) => `<span class="phone-flag">${c.flag}</span>+${c.dial}${icon('chevronDown', 13, 2.6)}`
const phoneHint = (c) => (c === INDIA ? '10-digit number' : 'Mobile number')

/** Tile order in "Where did this lead come from?"; anything else follows by name. */
const SOURCE_ORDER = ['meta', 'instagram', 'website', 'phone', 'whatsapp', 'youtube', 'referral']
const sourceRank = (s) => (SOURCE_ORDER.indexOf(s.icon) + 1 || 99)

/**
 * openLeadForm({ lead?, onSaved })
 * - When `lead` is provided the sheet edits it; otherwise a new lead is created.
 */
export async function openLeadForm({ lead = null, onSaved } = {}) {
  const isEdit = !!lead
  let meta = state.meta
  if (!meta) meta = await loadMeta().catch(() => null)
  if (!meta) {
    toast('Could not load form options', 'err')
    return
  }

  const admin = state.user.role === 'admin'
  const presalesList = meta.employees.filter((e) => e.role === 'presales' || e.role === 'admin')
  const salesList = meta.employees.filter((e) => e.role === 'sales' || e.role === 'admin')
  const statuses = ['New', 'Hot', 'Warm', 'Cold', 'Ringing']
  const sources = [...meta.sources].sort((a, b) => sourceRank(a) - sourceRank(b) || a.name.localeCompare(b.name))
  // An older lead may use a source that has been switched off since.
  if (lead && lead.source_id && !sources.some((s) => s.id === lead.source_id)) {
    sources.push({ id: lead.source_id, name: lead.source_name || 'Current source', icon: lead.source_icon || 'other' })
  }
  let pickedSource = lead ? lead.source_id : null

  const saved = splitMobile(isEdit ? lead.mobile : '')

  const bodyHtml = `<div id="lf-err"></div>
    <div class="field">
      <label for="lf-name">Customer name *</label>
      <input class="input" id="lf-name" name="name" type="text" placeholder="e.g. Shilpa Kaj" value="${esc(lead ? lead.name : '')}" />
    </div>
    <div class="field-row phone-row">
      <div class="field">
        <label for="lf-mobile">Mobile *</label>
        ${phoneHtml(saved.country || INDIA, saved.number)}
        <div id="lf-dup"></div>
      </div>
      <div class="field">
        <label for="lf-leadcode">Lead ID</label>
        <input class="input" id="lf-leadcode" type="text" value="${isEdit ? '#' + esc(lead.lead_code) : 'Auto-generated'}" disabled />
      </div>
    </div>
    <div class="field">
      <label for="lf-email">Email (optional)</label>
      <input class="input" id="lf-email" name="email" type="email" placeholder="name@email.com" value="${esc(lead && lead.email ? lead.email : '')}" />
    </div>
    ${!isEdit
      ? `<div class="field">
      <label for="lf-status">Initial status</label>
      <select class="select" id="lf-status" name="status">
        ${statuses
          .map(
            (s) =>
              `<option value="${s}" ${s === 'New' ? 'selected' : ''}>${s}</option>`
          )
          .join('')}
      </select>
    </div>`
      : ''}
    <div class="field">
      <label>Where did this lead come from? *</label>
      <div class="source-tiles" id="lf-sources">${sources
        .map((s) => `<button type="button" class="source-tile ${String(pickedSource) === String(s.id) ? 'active' : ''}" data-sid="${s.id}">${sourceLogo(s.icon, 30)}<span>${esc(s.name)}</span></button>`)
        .join('')}</div>
    </div>
    <div class="field">
      <label for="lf-project">Project interest</label>
      ${selectHtml('project_id', meta.projects, lead ? lead.project_id : null, 'Select project')}
    </div>
    ${admin
      ? `<div class="field-row">
      <div class="field">
        <label for="lf-presales">Presales owner</label>
        ${selectHtml('presales_owner_id', presalesList, lead ? lead.presales_owner_id : null, 'Unassigned')}
      </div>
      <div class="field">
        <label for="lf-sales">Sales owner</label>
        ${selectHtml('sales_owner_id', salesList, lead ? lead.sales_owner_id : null, 'Unassigned')}
      </div>
    </div>`
      : ''}
    <div class="field-row">
      <div class="field">
        <label for="lf-budget">Budget</label>
        ${choiceHtml('budget', BUDGETS, lead ? lead.budget : '', 'Select budget')}
      </div>
      <div class="field">
        <label for="lf-configuration">Configuration</label>
        ${choiceHtml('configuration', CONFIGURATIONS, lead ? lead.configuration : '', 'Select type')}
      </div>
    </div>
    <div class="field">
      <label for="lf-interest">Property / project interest</label>
      <input class="input" id="lf-interest" name="property_interest" type="text" placeholder="e.g. Malhar Tiara – 2BHK tower B" value="${esc(lead ? lead.property_interest || '' : '')}" />
    </div>
    ${!isEdit
      ? `<div class="field">
      <label for="lf-remarks">Initial remark (optional)</label>
      <textarea class="textarea" id="lf-remarks" name="remarks" placeholder="Any context about this enquiry"></textarea>
    </div>`
      : ''}`

  openSheet({
    title: isEdit ? 'Edit lead' : 'New lead',
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn btn-primary" id="lf-save">${icon('check', 16)} ${isEdit ? 'Save changes' : 'Create lead'}</button>
      ${isEdit ? '' : `<button type="button" class="btn btn-ghost foot-wide" id="lf-import">${icon('upload', 16)} Import leads (Excel / CSV)</button>`}`,
    onMount(wrap) {
      const importBtn = wrap.querySelector('#lf-import')
      if (importBtn) importBtn.addEventListener('click', () => openImportLeads({ onSaved }))
      const errBox = wrap.querySelector('#lf-err')
      const saveBtn = wrap.querySelector('#lf-save')
      const tiles = wrap.querySelector('#lf-sources')
      tiles.addEventListener('click', (e) => {
        const b = e.target.closest('[data-sid]')
        if (!b) return
        pickedSource = Number(b.dataset.sid)
        tiles.querySelectorAll('.source-tile').forEach((x) => x.classList.toggle('active', x === b))
        tiles.classList.remove('invalid')
      })

      const phoneBox = wrap.querySelector('#lf-phone')
      const mobileInput = wrap.querySelector('#lf-mobile')
      const countrySel = wrap.querySelector('#lf-country')
      const showCountry = () => {
        const c = countryByIso(countrySel.value)
        wrap.querySelector('.phone-cc-label').innerHTML = ccLabel(c)
        mobileInput.placeholder = phoneHint(c)
        phoneBox.classList.remove('invalid')
      }
      // A number typed or pasted with its own code (+971 50…, 0091 98…) sets the country.
      const readMobile = () => {
        const raw = mobileInput.value.trim()
        const withCode = /^(\+|00)/.test(raw)
        if (withCode || (countrySel.value === 'IN' && /^0?91\d{10}$/.test(raw.replace(/\D/g, '')))) {
          const { country, number } = splitMobile(withCode ? raw : '+' + raw.replace(/\D/g, '').replace(/^0/, ''))
          if (country) {
            if (country.dial !== countryByIso(countrySel.value).dial) countrySel.value = country.iso
            mobileInput.value = number
            showCountry()
          }
        }
        return joinMobile(countryByIso(countrySel.value), mobileInput.value)
      }
      const checkMobile = () => checkDuplicate(wrap, readMobile(), isEdit ? lead : null)
      mobileInput.addEventListener('input', () => phoneBox.classList.remove('invalid'))
      mobileInput.addEventListener('paste', () => setTimeout(readMobile))
      mobileInput.addEventListener('blur', checkMobile)
      countrySel.addEventListener('change', () => {
        showCountry()
        checkMobile()
        mobileInput.focus()
      })

      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#lf-name').value.trim()
        const mobile = readMobile()
        const email = wrap.querySelector('#lf-email').value.trim()

        if (name.length < 2) {
          errBox.innerHTML = formErrorHtml('Please enter the customer name.')
          wrap.querySelector('#lf-name').classList.add('invalid')
          return
        }
        if (!mobile) {
          const c = countryByIso(countrySel.value)
          errBox.innerHTML = formErrorHtml(c === INDIA ? 'Enter a valid 10-digit Indian mobile number.' : `Enter a valid mobile number for ${c.name} (+${c.dial}).`)
          phoneBox.classList.add('invalid')
          return
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errBox.innerHTML = formErrorHtml('Enter a valid email address.')
          wrap.querySelector('#lf-email').classList.add('invalid')
          return
        }

        if (!pickedSource) {
          errBox.innerHTML = formErrorHtml('Choose where this lead came from.')
          tiles.classList.add('invalid')
          tiles.scrollIntoView({ block: 'nearest' })
          return
        }
        const body = {
          name,
          mobile,
          email: email || null,
          source_id: pickedSource,
          project_id: Number(wrap.querySelector('#lf-project_id').value) || null,
          budget: wrap.querySelector('#lf-budget').value,
          configuration: wrap.querySelector('#lf-configuration').value,
          property_interest: wrap.querySelector('#lf-interest').value.trim()
        }
        if (admin) {
          body.presales_owner_id = Number(wrap.querySelector('#lf-presales_owner_id').value) || null
          body.sales_owner_id = Number(wrap.querySelector('#lf-sales_owner_id').value) || null
        } else if (!isEdit) {
          if (state.user.role === 'presales') body.presales_owner_id = state.user.id
          if (state.user.role === 'sales') body.sales_owner_id = state.user.id
        }
        if (!isEdit) {
          body.status = wrap.querySelector('#lf-status').value
          body.remarks = wrap.querySelector('#lf-remarks').value.trim()
        }

        saveBtn.disabled = true
        saveBtn.innerHTML = 'Saving…'
        try {
          if (isEdit) {
            await api('/leads/' + lead.id, { method: 'PATCH', body })
            closeSheet()
            toast('Lead updated', 'ok')
            if (onSaved) onSaved()
          } else {
            const res = await api('/leads', { method: 'POST', body })
            closeSheet()
            toast(`Lead #${res.lead.lead_code} created`, 'ok')
            if (onSaved) onSaved()
            else location.hash = '#/lead/' + res.lead.id
          }
        } catch (err) {
          errBox.innerHTML = formErrorHtml(err.message || 'Could not save lead')
          if (err.data && err.data.duplicate_lead_id) {
            errBox.innerHTML += `<a class="btn btn-ghost btn-sm" style="margin:-4px 0 10px" href="#/lead/${err.data.duplicate_lead_id}" data-close>${icon('eye', 14)} Open existing lead</a>`
          }
          errBox.scrollIntoView({ block: 'nearest' })
          saveBtn.disabled = false
          saveBtn.innerHTML = `${icon('check', 16)} ${isEdit ? 'Save changes' : 'Create lead'}`
        }
      })
    }
  })
}

let dupCheck = 0
async function checkDuplicate(wrap, mobile, currentLead) {
  const box = wrap.querySelector('#lf-dup')
  if (!box) return
  const check = ++dupCheck
  box.innerHTML = ''
  if (!mobile) return
  try {
    const res = await api('/leads/check-duplicate?mobile=' + encodeURIComponent(mobile))
    if (check !== dupCheck) return // the number changed meanwhile
    const d = res.duplicate
    if (d && (!currentLead || d.id !== currentLead.id)) {
      box.innerHTML = `<div class="dup-warn">${icon('alert', 14)}<span>Already in CRM: <b>#${esc(d.lead_code)} · ${esc(d.name)}</b>${d.owner ? ' (owner: ' + esc(d.owner) + ')' : ''}</span>
        <a href="#/lead/${d.id}" data-close>Open</a></div>`
    }
  } catch (e) {
    /* ignore */
  }
}

ctx.openLeadForm = openLeadForm
ctx.openNewLead = () => {
  openLeadForm({
    onSaved: () => {
      markLeadsDirty()
      ctx.rerender()
    }
  })
}
