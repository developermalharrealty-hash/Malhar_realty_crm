// ===========================================================================
// MALHAR REALTY CRM — UI utilities (icons, toasts, sheets, formatting)
// ===========================================================================

export function esc(v) {
  if (v === null || v === undefined) return ''
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// ---------------------------------------------------------------------------
// Icons (24x24, stroke style, Feather-like)
// ---------------------------------------------------------------------------
const PATHS = {
  menu: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="14" y2="17"/>',
  search: '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>',
  x: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
  check: '<polyline points="4 12.5 9.5 18 20 6.5"/>',
  filter: '<path d="M3 5h18l-7 8.2V19l-4 2v-7.8z"/>',
  settings: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.3" fill="currentColor"/><circle cx="15" cy="17" r="2.3" fill="currentColor"/>',
  logout: '<path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10"/><polyline points="15 8 19 12 15 16"/><line x1="19" y1="12" x2="9" y2="12"/>',
  chevronRight: '<polyline points="9 5 16 12 9 19"/>',
  chevronLeft: '<polyline points="15 5 8 12 15 19"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
  phone: '<path d="M21 16.5v2.7a1.8 1.8 0 0 1-2 1.8 18.5 18.5 0 0 1-8.1-2.9 18 18 0 0 1-5.6-5.6A18.5 18.5 0 0 1 2.4 4.3a1.8 1.8 0 0 1 1.8-2h2.7a1.8 1.8 0 0 1 1.8 1.6c.1.9.3 1.7.6 2.5a1.8 1.8 0 0 1-.4 1.9L8 9.3a14 14 0 0 0 5.7 5.7l.9-.9a1.8 1.8 0 0 1 1.9-.4c.8.3 1.6.5 2.5.6a1.8 1.8 0 0 1 1.6 1.8z"/>',
  users: '<path d="M16 20v-1.8a3.6 3.6 0 0 0-3.6-3.6H6.6A3.6 3.6 0 0 0 3 18.2V20"/><circle cx="9.5" cy="7.5" r="3.5"/><path d="M21 20v-1.8a3.6 3.6 0 0 0-2.7-3.5"/><path d="M15.5 4.2a3.5 3.5 0 0 1 0 6.7"/>',
  chart: '<line x1="4" y1="20" x2="20" y2="20"/><rect x="6" y="11" width="3" height="6" rx="1"/><rect x="11" y="7" width="3" height="10" rx="1"/><rect x="16" y="13" width="3" height="4" rx="1"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 14 18 8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h2.5l2.6 12.2a1.6 1.6 0 0 0 1.6 1.3h8.9a1.6 1.6 0 0 0 1.6-1.2L21 7H6"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="1.6"/><line x1="9" y1="8" x2="9" y2="8.01"/><line x1="15" y1="8" x2="15" y2="8.01"/><line x1="9" y1="12" x2="9" y2="12.01"/><line x1="15" y1="12" x2="15" y2="12.01"/><path d="M10 21v-4h4v4"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="2.8"/>',
  tag: '<path d="M20.6 13.4 12 22l-9-9V4h9l8.6 8.6a1.4 1.4 0 0 1 0 2z"/><circle cx="7.5" cy="7.5" r="1.4"/>',
  layers: '<polygon points="12 3 21 8 12 13 3 8 12 3"/><polyline points="3 13 12 18 21 13"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="14 3 14 9 20 9"/><line x1="8" y1="13" x2="15" y2="13"/><line x1="8" y1="17" x2="12" y2="17"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><polyline points="21 3 21 8 16 8"/><polyline points="3 21 3 16 8 16"/>',
  trend: '<polyline points="3 17 9 11 13 15 21 7"/><polyline points="15 7 21 7 21 13"/>',
  star: '<polygon points="12 3 15 9.2 22 10.2 17 15 18.2 22 12 18.7 5.8 22 7 15 2 10.2 9 9.2 12 3"/>',
  wallet: '<path d="M20 7H5a2 2 0 0 1 0-4h13v4"/><path d="M3 5v13a2 2 0 0 0 2 2h15V7"/><circle cx="16.5" cy="13.5" r="1.2" fill="currentColor"/>',
  info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><line x1="12" y1="8" x2="12" y2="8.01"/>',
  alert: '<path d="M10.3 3.9 1.8 18.3A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13.5"/><line x1="12" y1="17" x2="12" y2="17.01"/>',
  swap: '<polyline points="16 3 21 8 16 13"/><path d="M21 8H8a4 4 0 0 0-4 4"/><polyline points="8 21 3 16 8 11"/><path d="M3 16h13a4 4 0 0 0 4-4"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><polyline points="8 12.5 11 15.5 16.5 9.5"/>',
  xCircle: '<circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/>',
  eye: '<path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M10.6 5.1A9.9 9.9 0 0 1 12 5c6.5 0 10.5 7 10.5 7a17.6 17.6 0 0 1-3.2 4"/><path d="M6.6 6.6C3.6 8.5 1.5 12 1.5 12s4 7 10.5 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><line x1="2" y1="2" x2="22" y2="22"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.5 5.5 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.5A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.5z"/>',
  whatsapp: '<path d="M20.5 11.6a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-4.9A8.4 8.4 0 1 1 20.5 11.6z"/><path d="M8.7 8.3c.2-.1.6-.2.9.1.3.4.7 1.1.8 1.4.1.4 0 .7-.2.9l-.5.6c.5 1.1 1.5 2.1 2.6 2.6l.6-.4c.2-.2.5-.3.9-.2.4.2 1.1.6 1.4.9.2.3.2.7-.1 1-.4.6-1.3.9-2 .8-3.2-.5-6.1-3.4-6.6-6.6-.1-.8.2-1.6.8-2z" fill="currentColor" stroke="none"/>'
}

export function icon(name, size = 18, strokeWidth = 2) {
  const p = PATHS[name] || PATHS.info
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`
}

// ---------------------------------------------------------------------------
// Password fields: every <input type="password"> automatically gets an
// eye button to show / hide what was typed (login, employee, Meta, account…).
// ---------------------------------------------------------------------------
function enhancePassword(input) {
  if (input.dataset.pw) return
  input.dataset.pw = '1'
  const wrap = document.createElement('span')
  wrap.className = 'pw-wrap'
  input.parentNode.insertBefore(wrap, input)
  wrap.appendChild(input)
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'pw-toggle'
  btn.setAttribute('aria-label', 'Show password')
  btn.title = 'Show password'
  btn.innerHTML = icon('eye', 18)
  btn.addEventListener('click', () => {
    const show = input.type === 'password'
    input.type = show ? 'text' : 'password'
    btn.innerHTML = icon(show ? 'eyeOff' : 'eye', 18)
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password')
    btn.title = show ? 'Hide password' : 'Show password'
    btn.setAttribute('aria-pressed', show ? 'true' : 'false')
    input.focus({ preventScroll: true })
    const end = input.value.length
    try { input.setSelectionRange(end, end) } catch (e) { /* ignore */ }
  })
  wrap.appendChild(btn)
}

function enhanceAll(root) {
  if (!root || !root.querySelectorAll) return
  if (root.matches && root.matches('input[type="password"]')) enhancePassword(root)
  root.querySelectorAll('input[type="password"]:not([data-pw])').forEach(enhancePassword)
}

if (typeof window !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const start = () => {
    enhanceAll(document.body)
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => n.nodeType === 1 && enhanceAll(n))
    }).observe(document.body, { childList: true, subtree: true })
  }
  if (document.body) start()
  else document.addEventListener('DOMContentLoaded', start)
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
export function toast(message, kind = '') {
  const root = document.getElementById('toast-root')
  if (!root) return
  const el = document.createElement('div')
  el.className = 'toast ' + kind
  el.innerHTML = (kind === 'ok' ? icon('checkCircle', 16) : kind === 'err' ? icon('alert', 16) : '') + `<span>${esc(message)}</span>`
  root.appendChild(el)
  setTimeout(() => {
    el.style.transition = 'opacity .25s ease, transform .25s ease'
    el.style.opacity = '0'
    el.style.transform = 'translateY(6px)'
    setTimeout(() => el.remove(), 260)
  }, 2600)
}

// ---------------------------------------------------------------------------
// Bottom sheets
// ---------------------------------------------------------------------------
let activeSheet = null

export function closeSheet() {
  if (activeSheet) {
    activeSheet.remove()
    activeSheet = null
    document.body.style.overflow = ''
  }
}

/**
 * openSheet({ title, bodyHtml, footerHtml, onMount, wide })
 * Returns the sheet element. Elements with [data-close] close the sheet.
 */
export function openSheet({ title, bodyHtml = '', footerHtml = '', onMount, dismissible = true }) {
  closeSheet()
  const wrap = document.createElement('div')
  wrap.className = 'sheet-backdrop'
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grip"></div>
      <div class="sheet-head">
        <h3>${esc(title)}</h3>
        <button class="sheet-close" type="button" data-close aria-label="Close">${icon('x', 18)}</button>
      </div>
      <div class="sheet-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="sheet-foot">${footerHtml}</div>` : ''}
    </div>`
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap && dismissible) closeSheet()
    if (e.target.closest('[data-close]')) closeSheet()
  })
  document.body.appendChild(wrap)
  activeSheet = wrap
  if (onMount) onMount(wrap, closeSheet)
  return wrap
}

// ---------------------------------------------------------------------------
// Dates — values are stored as UTC 'YYYY-MM-DD HH:MM:SS'
// ---------------------------------------------------------------------------
const IST_OFFSET = 330 * 60 * 1000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function parseUtc(sql) {
  if (!sql) return null
  const ms = Date.parse(String(sql).replace(' ', 'T') + 'Z')
  return isNaN(ms) ? null : new Date(ms)
}

export function istParts(sql) {
  const d = parseUtc(sql)
  if (!d) return null
  const x = new Date(d.getTime() + IST_OFFSET)
  return {
    y: x.getUTCFullYear(), mo: x.getUTCMonth(), d: x.getUTCDate(),
    hh: x.getUTCHours(), mm: x.getUTCMinutes()
  }
}

export function fmtDate(sql) {
  const p = istParts(sql)
  if (!p) return '—'
  const hh12 = p.hh % 12 === 0 ? 12 : p.hh % 12
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(p.d)} ${MONTHS[p.mo]} ${p.y}, ${pad(hh12)}:${pad(p.mm)} ${p.hh < 12 ? 'AM' : 'PM'}`
}

export function fmtDateShort(sql) {
  const p = istParts(sql)
  if (!p) return '—'
  return `${p.d} ${MONTHS[p.mo]} ${p.y}`
}

export function fmtTime(sql) {
  const p = istParts(sql)
  if (!p) return ''
  const hh12 = p.hh % 12 === 0 ? 12 : p.hh % 12
  return `${hh12}:${String(p.mm).padStart(2, '0')} ${p.hh < 12 ? 'AM' : 'PM'}`
}

/** Relative label for a UTC sql datetime: 'Today, 4:30 PM' / 'Yesterday, ...' / date */
export function fmtWhen(sql) {
  const p = istParts(sql)
  if (!p) return '—'
  const now = new Date(Date.now() + IST_OFFSET)
  const todayStr = now.toISOString().slice(0, 10)
  const thatStr = `${p.y}-${String(p.mo + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
  const diffDays = Math.round((Date.parse(todayStr + 'T00:00:00Z') - Date.parse(thatStr + 'T00:00:00Z')) / 86400000)
  if (diffDays === 0) return 'Today, ' + fmtTime(sql)
  if (diffDays === 1) return 'Yesterday, ' + fmtTime(sql)
  if (diffDays === -1) return 'Tomorrow, ' + fmtTime(sql)
  return fmtDate(sql)
}

/** Day label for follow-up date column */
export function dayMonth(sql) {
  const p = istParts(sql)
  if (!p) return { d: '—', m: '' }
  return { d: String(p.d), m: MONTHS[p.mo] }
}

/** UTC SQL -> value for <input type="datetime-local"> in IST */
export function toLocalInput(sql) {
  const p = istParts(sql)
  if (!p) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${p.y}-${pad(p.mo + 1)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}`
}

/** <input type="datetime-local"> value (IST) -> UTC SQL */
export function localInputToUtc(val) {
  if (!val) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(val)
  if (!m) return null
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - IST_OFFSET
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
}

/** 'today' | 'overdue' | 'upcoming' relative to IST today */
export function dueBucket(sql) {
  const p = istParts(sql)
  if (!p) return 'upcoming'
  const now = new Date(Date.now() + IST_OFFSET)
  const todayStartUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - IST_OFFSET
  const ms = Date.parse(String(sql).replace(' ', 'T') + 'Z')
  if (ms < todayStartUtcMs) return 'overdue'
  if (ms < todayStartUtcMs + 86400000) return 'today'
  return 'upcoming'
}

export function initials(name) {
  const parts = String(name || '').replace(/[_\-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

export function debounce(fn, ms = 280) {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}

export const STATUS_META = {
  New: { label: 'New', cls: 'status-new', color: '#1f4fd8' },
  Warm: { label: 'Warm', cls: 'status-warm', color: '#c2740a' },
  Cold: { label: 'Cold', cls: 'status-cold', color: '#2a5bd7' },
  Win: { label: 'Win', cls: 'status-win', color: '#12a150' },
  Lost: { label: 'Lost', cls: 'status-lost', color: '#d72645' }
}

export function statusChip(status) {
  const m = STATUS_META[status] || { label: status, cls: 'status-new' }
  return `<span class="status-chip ${m.cls}"><i></i>${esc(m.label)}</span>`
}

/** Confirm dialog rendered as a bottom sheet */
export function confirmSheet({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  openSheet({
    title,
    bodyHtml: `<p style="margin:2px 2px 12px;font-size:13.5px;color:#3d4566;line-height:1.5;font-weight:500">${esc(message)}</p>`,
    footerHtml: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${esc(confirmLabel)}</button>`,
    onMount(wrap, close) {
      wrap.querySelector('#confirm-ok').addEventListener('click', async () => {
        close()
        await onConfirm()
      })
    }
  })
}

export function emptyState({ iconName = 'inbox', title, text, actionLabel, actionAttr }) {
  return `<div class="empty-state">
      <div class="es-ico">${icon(iconName, 28)}</div>
      <h4>${esc(title)}</h4>
      <p>${esc(text)}</p>
      ${actionLabel ? `<button type="button" class="btn btn-primary btn-sm" ${actionAttr || ''}>${esc(actionLabel)}</button>` : ''}
    </div>`
}

export function errorState(message, retryAttr = 'data-retry') {
  return `<div class="empty-state">
      <div class="es-ico" style="background:#fee6eb;color:#c11f3e">${icon('alert', 28)}</div>
      <h4>Something went wrong</h4>
      <p>${esc(message || 'Unable to load data. Please try again.')}</p>
      <button type="button" class="btn btn-primary btn-sm" ${retryAttr}>${icon('refresh', 15)} Retry</button>
    </div>`
}

export function skeletonCards(n = 4) {
  let out = ''
  for (let i = 0; i < n; i++) {
    out += `<div class="sk-card">
      <div style="display:flex;gap:10px;align-items:center">
        <div class="skeleton" style="width:40px;height:40px;border-radius:11px"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:7px">
          <div class="skeleton sk-line w60"></div><div class="skeleton sk-line w25"></div>
        </div>
        <div class="skeleton" style="width:52px;height:22px;border-radius:99px"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div class="skeleton sk-line w60"></div><div class="skeleton sk-line w40"></div>
        <div class="skeleton sk-line w40"></div><div class="skeleton sk-line w60"></div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
        <div class="skeleton sk-line w40"></div><div class="skeleton" style="width:96px;height:30px;border-radius:9px"></div>
      </div>
    </div>`
  }
  return out
}

/** Read + validate form fields. Returns { values, errors } */
export function readForm(form) {
  const values = {}
  const errors = {}
  for (const el of form.querySelectorAll('[name]')) {
    const v = el.type === 'checkbox' ? el.checked : el.value
    values[el.name] = typeof v === 'string' ? v.trim() : v
  }
  return { values, errors }
}

export function setFieldError(form, name, message) {
  const el = form.querySelector(`[name="${name}"]`)
  if (!el) return
  el.classList.add('invalid')
  let errEl = el.parentElement.querySelector('.err')
  if (!errEl) {
    errEl = document.createElement('div')
    errEl.className = 'err'
    el.parentElement.appendChild(errEl)
  }
  errEl.textContent = message
}

export function clearFormErrors(form) {
  form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'))
  form.querySelectorAll('.field .err').forEach((el) => el.remove())
}

export function formErrorHtml(msg) {
  return `<div class="form-error">${icon('alert', 16)}<span>${esc(msg)}</span></div>`
}

export function avatarColor(color, name) {
  if (color) return color
  const palette = ['#5b4bdb', '#0ea968', '#f07c1f', '#2f6fe4', '#c2410c', '#0f766e', '#7c3aed', '#db2777']
  let h = 0
  for (let i = 0; i < (name || '').length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}
