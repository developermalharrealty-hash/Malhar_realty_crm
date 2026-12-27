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
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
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
  map: '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21 3 6"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
  fire: '<path d="M12 22c4 0 7-2.8 7-7 0-3.6-2.4-5.9-4.1-8.2-.4 2-1.4 3.4-2.9 4.2.3-3.3-1.2-6.4-4-8-.2 3.7-4 6.3-4 11.3C4 19.2 8 22 12 22z"/>',
  receipt: '<path d="M5 3h14v18l-2.5-1.6L14 21l-2-1.6L10 21l-2.5-1.6L5 21z"/><line x1="8.5" y1="8" x2="15.5" y2="8"/><line x1="8.5" y1="12" x2="15.5" y2="12"/><line x1="8.5" y1="16" x2="12.5" y2="16"/>',
  shield: '<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z"/><polyline points="8.8 12 11 14.2 15.4 9.8"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  volume: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.6 5.4a9.5 9.5 0 0 1 0 13.2"/>',
  volumeOff: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  clipboard: '<rect x="5" y="4" width="14" height="18" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><line x1="8.5" y1="11" x2="15.5" y2="11"/><line x1="8.5" y1="15" x2="13" y2="15"/>',
  phoneOff: '<path d="M10.7 13.3a14 14 0 0 0 3 1.7l.9-.9a1.8 1.8 0 0 1 1.9-.4c.8.3 1.6.5 2.5.6a1.8 1.8 0 0 1 1.6 1.8v2.7a1.8 1.8 0 0 1-2 1.8 18.5 18.5 0 0 1-8.1-2.9"/><path d="M5.2 13.4A18.5 18.5 0 0 1 2.4 4.3a1.8 1.8 0 0 1 1.8-2h2.7a1.8 1.8 0 0 1 1.8 1.6c.1.9.3 1.7.6 2.5a1.8 1.8 0 0 1-.4 1.9L8 9.3"/><line x1="22" y1="2" x2="2" y2="22"/>',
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

/** Contact number for display: Indian numbers as +91 98765 43210, others as entered. */
export function fmtMobile(v) {
  const raw = String(v || '').trim()
  let d = raw.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : raw
}

/** Link that opens a WhatsApp chat with this number (10-digit numbers are Indian). */
export function whatsappUrl(mobile) {
  const d = String(mobile || '').replace(/\D/g, '').replace(/^0+/, '')
  return d.length < 8 ? '' : 'https://wa.me/' + (d.length === 10 ? '91' + d : d)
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
  New: { label: 'New', cls: 'status-new', color: '#1f4fd8', hint: 'Fresh enquiry, not worked yet' },
  Hot: { label: 'Hot', cls: 'status-hot', color: '#e8590c', hint: 'Very interested, ready to visit' },
  Warm: { label: 'Warm', cls: 'status-warm', color: '#c2740a', hint: 'Engaged, needs follow-up' },
  Cold: { label: 'Cold', cls: 'status-cold', color: '#2a5bd7', hint: 'Low interest, nurture slowly' },
  Ringing: { label: 'Ringing', cls: 'status-ringing', color: '#7c3aed', hint: 'Called, no answer yet' },
  'Out of Service': { label: 'Out of Service', cls: 'status-oos', color: '#64748b', hint: 'Number unreachable / wrong' },
  'Not Searching': { label: 'Not Searching', cls: 'status-notsearching', color: '#475569', hint: 'Not looking right now (closes lead)' },
  Win: { label: 'Win', cls: 'status-win', color: '#12a150', hint: 'Booked – closes lead' },
  Lost: { label: 'Lost', cls: 'status-lost', color: '#d72645', hint: 'Lost – closes lead' }
}
export const STATUS_ORDER = ['New', 'Hot', 'Warm', 'Cold', 'Ringing', 'Out of Service', 'Not Searching', 'Win', 'Lost']
export const CLOSED_STATUSES = ['Win', 'Lost', 'Not Searching']
export const NOTE_REQUIRED = ['Lost', 'Not Searching']
/** Statuses offered after a connected call; any other outcome only offers Lost. */
export const CONNECTED_CALL_STATUSES = ['Hot', 'Warm', 'Cold', 'Lost', 'Not Searching']
export const BUDGETS = ['30-35 Lakh', '40-45 Lakh', '50 Lakh+', '60-70 Lakh', '70-80 Lakh', '90 Lakh+']
export const CONFIGURATIONS = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Shop', 'Plot', 'Bungalow', 'Jodi Flat']
export const CALL_OUTCOMES = [
  { key: 'Connected', icon: 'phone', tone: 'ok' },
  { key: 'Ringing', icon: 'bell', tone: 'warn' },
  { key: 'Busy', icon: 'clock', tone: 'warn' },
  { key: 'Switched Off', icon: 'phoneOff', tone: 'warn' },
  { key: 'Out of Service', icon: 'xCircle', tone: 'bad' },
  { key: 'Wrong Number', icon: 'alert', tone: 'bad' },
  { key: 'Call Back Later', icon: 'calendar', tone: 'ok' }
]
export const VISIT_CATEGORIES = [
  { key: 'Hot Visit', color: '#e8590c', hint: 'Loved it – likely to book' },
  { key: 'Warm Visit', color: '#c2740a', hint: 'Interested, thinking' },
  { key: 'Cold Visit', color: '#2a5bd7', hint: 'Not convinced' },
  { key: 'Follow-up', color: '#157a6b', hint: 'Needs another discussion' }
]

// ---------------------------------------------------------------------------
// Source / channel logos (colour brand marks drawn inline — no network)
// ---------------------------------------------------------------------------
const LOGOS = {
  meta: { bg: 'linear-gradient(135deg,#0064e0,#0a7cff)', svg: '<path d="M4.6 14.6c0-3.2 1.7-5.9 3.9-5.9 1.7 0 2.9 1.5 3.6 2.8.8-1.3 2-2.8 3.6-2.8 2.2 0 3.8 2.7 3.8 5.9 0 1.7-.8 2.7-2 2.7-1.8 0-3.2-2.8-5.4-6.4-2.2 3.6-3.6 6.4-5.4 6.4-1.3 0-2.1-1-2.1-2.7z" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/>' },
  facebook: { bg: '#1877f2', svg: '<path d="M13.4 21.5v-7.3h2.5l.4-2.9h-2.9V9.5c0-.8.3-1.4 1.4-1.4h1.6V5.5c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.1H8v2.9h2.5v7.3z" fill="#fff"/>' },
  instagram: { bg: 'radial-gradient(circle at 30% 107%,#fdf497 0%,#fdf497 5%,#fd5949 45%,#d6249f 60%,#285aeb 90%)', svg: '<rect x="5" y="5" width="14" height="14" rx="4.2" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="16.3" cy="7.7" r="1.1" fill="#fff"/>' },
  google: { bg: '#fff', border: true, svg: '<path d="M21 12.2c0-.7-.1-1.3-.2-1.9H12v3.6h5.1a4.4 4.4 0 0 1-1.9 2.9v2.4h3.1c1.8-1.7 2.7-4.1 2.7-7z" fill="#4285F4"/><path d="M12 21.5c2.6 0 4.7-.9 6.3-2.3l-3.1-2.4c-.9.6-2 .9-3.2.9-2.5 0-4.6-1.7-5.3-3.9H3.5v2.5A9.5 9.5 0 0 0 12 21.5z" fill="#34A853"/><path d="M6.7 13.8a5.7 5.7 0 0 1 0-3.6V7.7H3.5a9.5 9.5 0 0 0 0 8.6z" fill="#FBBC05"/><path d="M12 6.3c1.4 0 2.7.5 3.7 1.4l2.7-2.7A9.5 9.5 0 0 0 3.5 7.7l3.2 2.5C7.4 8 9.5 6.3 12 6.3z" fill="#EA4335"/>' },
  whatsapp: { bg: '#25d366', svg: '<path d="M19.6 11.7a7.6 7.6 0 0 1-11.2 6.7L4.5 19.6l1.3-3.8a7.6 7.6 0 1 1 13.8-4.1z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.2 8.6c.2-.1.5-.2.8.1.3.3.6.9.7 1.2.1.3 0 .6-.2.8l-.4.5c.4 1 1.3 1.8 2.3 2.3l.5-.4c.2-.2.5-.2.8-.1.3.1 1 .5 1.2.8.2.3.2.6-.1.9-.4.5-1.1.8-1.8.7-2.8-.4-5.3-2.9-5.7-5.7-.1-.7.2-1.4.7-1.8z" fill="#fff"/>' },
  youtube: { bg: '#ff0000', svg: '<rect x="3.5" y="6" width="17" height="12" rx="3.6" fill="#fff"/><path d="M10.2 9.3v5.4l4.7-2.7z" fill="#ff0000"/>' },
  website: { bg: 'linear-gradient(135deg,#0f766e,#14b8a6)', svg: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="#fff" stroke-width="1.7"/><line x1="4.5" y1="12" x2="19.5" y2="12" stroke="#fff" stroke-width="1.7"/><path d="M12 4.5a11.5 11.5 0 0 1 0 15a11.5 11.5 0 0 1 0-15z" fill="none" stroke="#fff" stroke-width="1.7"/>' },
  manual: { bg: 'linear-gradient(135deg,#4338ca,#6366f1)', svg: '<path d="M15.5 5.5l3 3L9 18l-3.8.8L6 15z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><line x1="13.5" y1="7.5" x2="16.5" y2="10.5" stroke="#fff" stroke-width="1.8"/>' },
  walkin: { bg: 'linear-gradient(135deg,#ea580c,#fb923c)', svg: '<circle cx="13" cy="5.2" r="1.8" fill="#fff"/><path d="M10.2 20l1.6-5.2 2.3 2.2V20M9 12.5l1.8-4.3 3.4.9 1.5 2.7 2 .7M10.8 8.2 8.3 9.6 7.4 12" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' },
  phone: { bg: 'linear-gradient(135deg,#059669,#34d399)', svg: '<path d="M18.5 15.3v2.2a1.5 1.5 0 0 1-1.6 1.5 15 15 0 0 1-6.6-2.3 14.6 14.6 0 0 1-4.5-4.5A15 15 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4h2.2a1.5 1.5 0 0 1 1.5 1.3c.1.7.3 1.4.5 2a1.5 1.5 0 0 1-.3 1.6l-.9.9a12 12 0 0 0 4.5 4.5l.9-.9a1.5 1.5 0 0 1 1.6-.3c.6.2 1.3.4 2 .5a1.5 1.5 0 0 1 1.3 1.5z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/>' },
  referral: { bg: 'linear-gradient(135deg,#9333ea,#c084fc)', svg: '<circle cx="9" cy="9" r="2.8" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M4 18.5c.4-2.6 2.4-4.3 5-4.3s4.6 1.7 5 4.3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><path d="M15.5 7.2a2.6 2.6 0 0 1 0 5M17 14.4c1.6.4 2.8 1.9 3 4.1" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>' },
  broker: { bg: 'linear-gradient(135deg,#b45309,#f59e0b)', svg: '<rect x="4" y="8" width="16" height="11" rx="2" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M9 8V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V8M4 13h16" fill="none" stroke="#fff" stroke-width="1.7"/>' },
  hoarding: { bg: 'linear-gradient(135deg,#334155,#64748b)', svg: '<rect x="3.5" y="5" width="17" height="9" rx="1.5" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M9 14v6M15 14v6M7 20h10" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>' },
  newspaper: { bg: 'linear-gradient(135deg,#52525b,#a1a1aa)', svg: '<path d="M5 5h11v13a2 2 0 0 0 2 2H6a1 1 0 0 1-1-1z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><path d="M16 9h3v9a2 2 0 0 1-2 2M8 9h5M8 12.5h5M8 16h3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>' },
  other: { bg: 'linear-gradient(135deg,#64748b,#94a3b8)', svg: '<path d="M19 13.2 12.2 20 5 12.8V5h7.8l6.2 6.2a1.4 1.4 0 0 1 0 2z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><circle cx="8.8" cy="8.8" r="1.2" fill="#fff"/>' }
}
LOGOS.instagram_bio = LOGOS.instagram
LOGOS.facebook_bio = LOGOS.facebook

export const SOURCE_ICON_LABELS = {
  meta: 'Meta', facebook: 'Facebook', instagram: 'Instagram', website: 'Website', google: 'Google',
  whatsapp: 'WhatsApp', youtube: 'YouTube', manual: 'Manual', walkin: 'Walk-in', phone: 'Phone', referral: 'Referral',
  broker: 'Broker / CP', hoarding: 'Hoarding', newspaper: 'Newspaper', other: 'Other'
}

export function sourceLogo(key, size = 26) {
  const l = LOGOS[key] || LOGOS.other
  const r = Math.round(size * 0.3)
  return `<span class="src-logo${l.border ? ' bordered' : ''}" style="width:${size}px;height:${size}px;border-radius:${r}px;background:${l.bg}" aria-hidden="true"><svg viewBox="0 0 24 24" width="${Math.round(size * 0.78)}" height="${Math.round(size * 0.78)}">${l.svg}</svg></span>`
}

// ---------------------------------------------------------------------------
// Money (Indian format) + amount in words for invoices
// ---------------------------------------------------------------------------
export function inr(n, decimals = 0) {
  const v = Number(n) || 0
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

export function amountInWords(amount) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (n) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''))
  const three = (n) => (n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n))
  const words = (n) => {
    if (n === 0) return 'Zero'
    const parts = []
    const crore = Math.floor(n / 10000000); n %= 10000000
    const lakh = Math.floor(n / 100000); n %= 100000
    const thousand = Math.floor(n / 1000); n %= 1000
    if (crore) parts.push(words(crore) + ' Crore')
    if (lakh) parts.push(two(lakh) + ' Lakh')
    if (thousand) parts.push(two(thousand) + ' Thousand')
    if (n) parts.push(three(n))
    return parts.join(' ')
  }
  const v = Math.round((Number(amount) || 0) * 100) / 100
  const rupees = Math.floor(v)
  const paise = Math.round((v - rupees) * 100)
  return `${words(rupees)} Rupees${paise ? ' and ' + two(paise) + ' Paise' : ''} Only`
}

// ---------------------------------------------------------------------------
// Notification sound — a short two-tone chime made with Web Audio (no file).
// Browsers only allow audio after the user has touched the page once.
// ---------------------------------------------------------------------------
let audioCtx = null
export function soundEnabled() {
  return localStorage.getItem('mr_sound') !== 'off'
}
export function setSoundEnabled(on) {
  localStorage.setItem('mr_sound', on ? 'on' : 'off')
}
function ensureAudio() {
  if (audioCtx) return audioCtx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  audioCtx = new AC()
  return audioCtx
}
if (typeof window !== 'undefined') {
  const unlock = () => {
    const a = ensureAudio()
    if (a && a.state === 'suspended') a.resume().catch(() => {})
  }
  window.addEventListener('pointerdown', unlock, { passive: true })
  window.addEventListener('keydown', unlock)
}
export function playChime(kind = 'default', force = false) {
  if (!force && !soundEnabled()) return
  const a = ensureAudio()
  if (!a) return
  if (a.state === 'suspended') a.resume().catch(() => {})
  const notes = kind === 'urgent' ? [880, 660, 880, 660] : kind === 'lead' ? [660, 880, 1175] : [784, 1047]
  const t0 = a.currentTime + 0.02
  notes.forEach((f, i) => {
    const o = a.createOscillator()
    const g = a.createGain()
    o.type = 'sine'
    o.frequency.value = f
    const st = t0 + i * 0.16
    g.gain.setValueAtTime(0.0001, st)
    g.gain.exponentialRampToValueAtTime(0.28, st + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, st + 0.32)
    o.connect(g).connect(a.destination)
    o.start(st)
    o.stop(st + 0.34)
  })
  if (navigator.vibrate) navigator.vibrate(kind === 'urgent' ? [180, 80, 180] : 120)
}

export function statusChip(status) {
  const m = STATUS_META[status] || { label: status, cls: 'status-new' }
  if (!STATUS_META[status]) return `<span class="status-chip status-new"><i></i>${esc(status || '—')}</span>`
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
