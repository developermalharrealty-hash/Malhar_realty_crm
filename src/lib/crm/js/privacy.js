// ===========================================================================
// MALHAR REALTY CRM — Privacy Shield
//  • blacks out the screen the moment the tab/app loses focus (tab switch,
//    app switcher, snipping tools), so previews and screenshots show nothing
//  • personal watermark (name · username · date) so any photo is traceable
//  • blocks copy, right-click, print and screenshot keys, and reports attempts
// A web page cannot fully stop a phone camera or OS screenshot; these layers
// make capturing data hard and always attributable.
// ===========================================================================
import { api, state } from './api.js'
import { toast } from './ui.js'

let cfg = null
let overlay = null
let mark = null
const cleanups = []

function on(target, ev, fn, opts) {
  target.addEventListener(ev, fn, opts)
  cleanups.push(() => target.removeEventListener(ev, fn, opts))
}

function report(kind, where) {
  api('/privacy/event', { method: 'POST', body: { kind, where: where || location.hash.slice(1, 60) } }).catch(() => {})
}

function showShield(reason = 'switch') {
  if (!overlay) return
  overlay.dataset.reason = reason
  overlay.classList.add('on')
}

function hideShield() {
  if (!overlay) return
  overlay.classList.remove('on')
}

function flash(ms = 1600) {
  showShield('capture')
  setTimeout(() => {
    if (document.hasFocus() && document.visibilityState === 'visible') hideShield()
  }, ms)
}

function watermarkSvg() {
  const u = state.user || {}
  const d = new Date()
  const stamp = `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
  const text = `${u.name || ''} · ${u.username || ''} · ${stamp}`.replace(/[<>&"]/g, '')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="170"><text x="0" y="110" transform="rotate(-24 150 85)" font-family="system-ui,sans-serif" font-size="13" font-weight="600" fill="rgba(21,60,55,0.06)">${text}</text></svg>`
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`
}

export async function startPrivacyShield() {
  stopPrivacyShield()
  try {
    const res = await api('/privacy')
    cfg = res.shield
  } catch (e) {
    cfg = null
  }
  if (!cfg || !cfg.enabled) return
  const html = document.documentElement

  if (cfg.blackout_on_switch) {
    overlay = document.createElement('div')
    overlay.id = 'privacy-shield'
    overlay.innerHTML = `<div class="ps-inner"><img src="/static/brand/logo-mark.png" alt="" /><b>Protected by Privacy Shield</b><span>Content hidden while the CRM is not in focus.</span></div>`
    document.body.appendChild(overlay)
    on(document, 'visibilitychange', () => (document.visibilityState === 'hidden' ? showShield() : setTimeout(hideShield, 120)))
    on(window, 'blur', () => showShield())
    on(window, 'focus', () => setTimeout(hideShield, 120))
    on(window, 'pagehide', () => showShield())
    overlay.addEventListener('click', hideShield)
  }

  if (cfg.watermark) {
    mark = document.createElement('div')
    mark.id = 'privacy-watermark'
    mark.style.backgroundImage = watermarkSvg()
    document.body.appendChild(mark)
  }

  if (cfg.block_copy) {
    html.classList.add('ps-noselect')
    const editable = (t) => t && (t.closest('input, textarea, [contenteditable="true"]'))
    on(document, 'copy', (e) => {
      if (editable(e.target)) return
      e.preventDefault()
      toast('Copying is disabled by Privacy Shield', 'err')
      report('copy')
    })
    on(document, 'cut', (e) => { if (!editable(e.target)) e.preventDefault() })
    on(document, 'contextmenu', (e) => { if (!editable(e.target)) e.preventDefault() })
    on(document, 'dragstart', (e) => { if (!editable(e.target)) e.preventDefault() })
  }

  if (cfg.block_print) {
    html.classList.add('ps-noprint')
    on(window, 'beforeprint', () => report('print'))
  }

  on(document, 'keydown', (e) => {
    const k = (e.key || '').toLowerCase()
    if (cfg.block_print && (e.ctrlKey || e.metaKey) && k === 'p') {
      e.preventDefault()
      toast('Printing is disabled by Privacy Shield', 'err')
      report('print')
      return
    }
    if (cfg.block_screenshot_keys) {
      // Mac Cmd+Shift(+3/4/5), Windows Win+Shift+S: black out before the capture lands.
      if ((e.metaKey && e.shiftKey) || (e.shiftKey && k === 'meta') || (e.metaKey && k === 'shift')) flash(2200)
      if (k === 'printscreen') {
        flash(1800)
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText('').catch(() => {})
        toast('Screenshots are not allowed in the CRM', 'err')
        report('screenshot_key')
      }
    }
  }, true)

  if (cfg.block_screenshot_keys) {
    on(document, 'keyup', (e) => {
      if ((e.key || '').toLowerCase() === 'printscreen') {
        flash(1800)
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText('').catch(() => {})
        report('screenshot_key')
      }
    }, true)
  }
}

export function stopPrivacyShield() {
  while (cleanups.length) cleanups.pop()()
  overlay?.remove()
  mark?.remove()
  overlay = null
  mark = null
  document.documentElement.classList.remove('ps-noselect', 'ps-noprint')
  cfg = null
}
