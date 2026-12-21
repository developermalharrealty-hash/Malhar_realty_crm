// ===========================================================================
// MALHAR REALTY CRM — Create / edit lead form (bottom sheet)
// ===========================================================================
import { state, api, can, loadMeta } from '../api.js'
import { icon, esc, toast, openSheet, closeSheet, formErrorHtml } from '../ui.js'
import { ctx } from '../context.js'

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
  const statuses = ['New', 'Warm', 'Cold', 'Win', 'Lost']

  const bodyHtml = `<div id="lf-err"></div>
    <div class="field">
      <label for="lf-name">Customer name *</label>
      <input class="input" id="lf-name" name="name" type="text" placeholder="e.g. Shilpa Kaj" value="${esc(lead ? lead.name : '')}" />
    </div>
    <div class="field-row">
      <div class="field">
        <label for="lf-mobile">Mobile *</label>
        <input class="input" id="lf-mobile" name="mobile" type="tel" inputmode="numeric" placeholder="10-digit number"
          value="${esc(isEdit && lead.mobile ? lead.mobile : '')}" />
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
              `<option value="${s}" ${s === 'New' ? 'selected' : ''} ${(s === 'Win' || s === 'Lost') && !can('sales.record') ? 'disabled' : ''}>${s}</option>`
          )
          .join('')}
      </select>
    </div>`
      : ''}
    <div class="field-row">
      <div class="field">
        <label for="lf-source">Source</label>
        ${selectHtml('source_id', meta.sources, lead ? lead.source_id : null, 'Select source')}
      </div>
      <div class="field">
        <label for="lf-subs">Sub source</label>
        <select class="select" id="lf-sub_source_id" name="sub_source_id"><option value="">Select sub source</option></select>
      </div>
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
    <div class="field">
      <label for="lf-requirements">Customer requirements</label>
      <textarea class="textarea" id="lf-requirements" name="requirements" placeholder="e.g. 2BHK, budget 55L, ready to move">${esc(lead ? lead.requirements || '' : '')}</textarea>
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
      <button type="button" class="btn btn-primary" id="lf-save">${icon('check', 16)} ${isEdit ? 'Save changes' : 'Create lead'}</button>`,
    onMount(wrap) {
      const errBox = wrap.querySelector('#lf-err')
      const saveBtn = wrap.querySelector('#lf-save')
      const sourceSel = wrap.querySelector('#lf-source_id')
      const subSel = wrap.querySelector('#lf-sub_source_id')

      function refreshSubs(selectedSub) {
        const sid = Number(sourceSel.value) || null
        const subs = sid ? meta.sub_sources.filter((s) => s.source_id === sid) : []
        subSel.innerHTML =
          `<option value="">${subs.length ? 'Select sub source' : 'No sub-sources'}</option>` +
          subs
            .map(
              (s) =>
                `<option value="${s.id}" ${String(selectedSub ?? '') === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`
            )
            .join('')
        subSel.disabled = subs.length === 0
      }

      refreshSubs(lead ? lead.sub_source_id : null)
      sourceSel.addEventListener('change', () => refreshSubs(null))

      // Auto-fill mobile if the user pastes +91 ...
      const mobileInput = wrap.querySelector('#lf-mobile')
      mobileInput.addEventListener('blur', () => {
        const digits = mobileInput.value.replace(/\D/g, '')
        if (digits.length > 10) mobileInput.value = digits.slice(-10)
        checkDuplicate(wrap, mobileInput.value, isEdit ? lead : null)
      })

      saveBtn.addEventListener('click', async () => {
        errBox.innerHTML = ''
        const name = wrap.querySelector('#lf-name').value.trim()
        const mobileRaw = wrap.querySelector('#lf-mobile').value.trim()
        const email = wrap.querySelector('#lf-email').value.trim()

        if (name.length < 2) {
          errBox.innerHTML = formErrorHtml('Please enter the customer name.')
          wrap.querySelector('#lf-name').classList.add('invalid')
          return
        }
        const digits = mobileRaw.replace(/\D/g, '').slice(-10)
        if (!/^[6-9]\d{9}$/.test(digits)) {
          errBox.innerHTML = formErrorHtml('Enter a valid 10-digit Indian mobile number.')
          wrap.querySelector('#lf-mobile').classList.add('invalid')
          return
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errBox.innerHTML = formErrorHtml('Enter a valid email address.')
          wrap.querySelector('#lf-email').classList.add('invalid')
          return
        }

        const body = {
          name,
          mobile: digits,
          email: email || null,
          source_id: Number(sourceSel.value) || null,
          sub_source_id: Number(subSel.value) || null,
          project_id: Number(wrap.querySelector('#lf-project_id').value) || null,
          requirements: wrap.querySelector('#lf-requirements').value.trim(),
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

async function checkDuplicate(wrap, value, currentLead) {
  const box = wrap.querySelector('#lf-dup')
  if (!box) return
  const digits = String(value || '').replace(/\D/g, '').slice(-10)
  box.innerHTML = ''
  if (digits.length < 10) return
  if (currentLead && String(currentLead.mobile || '').replace(/\D/g, '').slice(-10) === digits) return
  try {
    const res = await api('/leads/check-duplicate?mobile=' + encodeURIComponent(digits))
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
  openLeadForm({ onSaved: () => ctx.rerender() })
}
