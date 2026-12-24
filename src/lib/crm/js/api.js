// ===========================================================================
// MALHAR REALTY CRM — API client + shared client state
// ===========================================================================

const TOKEN_KEY = 'mr_token'

export const state = {
  token: null,
  user: null,
  permissions: [],
  meta: null,
  pipelineFilter: null, // admin-only override: null (own pipeline) | 'all' | numeric id
  onUnauthorized: null
}

export function setSession(token, user, permissions) {
  state.token = token
  state.user = user
  state.permissions = permissions || []
  if (token) localStorage.setItem(TOKEN_KEY, token)
}

export function clearSession() {
  state.token = null
  state.user = null
  state.permissions = []
  localStorage.removeItem(TOKEN_KEY)
}

export function restoreToken() {
  state.token = localStorage.getItem(TOKEN_KEY)
  return state.token
}

export function can(perm) {
  return state.permissions.includes(perm)
}

export function isAdmin() {
  return state.user && state.user.role === 'admin'
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
}

export async function api(path, opts = {}) {
  const { method = 'GET', body, raw = false } = opts
  // A stuck read must not freeze the screen. Writes and downloads are never cut short.
  const timeout = opts.timeout || (method === 'GET' && !raw ? 30000 : 0)
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token

  let res
  try {
    res = await fetch('/api' + path, {
      method,
      headers,
      credentials: 'same-origin',
      signal: timeout ? AbortSignal.timeout(timeout) : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined
    })
  } catch (e) {
    throw new ApiError('Network error. Please check your connection and try again.', 0)
  }

  if (raw) {
    if (!res.ok) {
      let msg = 'Request failed (' + res.status + ')'
      try { const j = await res.json(); if (j && j.error) msg = j.error } catch (e) {}
      if (res.status === 401 && state.onUnauthorized) state.onUnauthorized()
      throw new ApiError(msg, res.status)
    }
    return res
  }

  let data = null
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('application/json')) {
    try {
      data = await res.json()
    } catch (e) {
      if (e && e.name === 'TimeoutError') throw new ApiError('Network error. Please check your connection and try again.', 0)
      data = null
    }
  }

  if (!res.ok) {
    if (res.status === 401 && state.onUnauthorized) state.onUnauthorized()
    throw new ApiError((data && data.error) || 'Request failed (' + res.status + ')', res.status, data)
  }
  return data
}

/** Authenticated file download (exports). Returns the saved filename. */
export async function downloadFile(path, fallbackName = 'export') {
  const res = await api(path, { raw: true })
  const cd = res.headers.get('content-disposition') || ''
  const m = /filename="?([^";]+)"?/i.exec(cd)
  const name = m ? m[1] : fallbackName
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return name
}

export async function loadMeta(force = false) {
  if (state.meta && !force) return state.meta
  const meta = await api('/admin/meta')
  state.meta = meta
  return meta
}

/** Build query string from filters object (skips empty values) */
export function buildQuery(filters = {}) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(filters)) {
    if (v === null || v === undefined || v === '' ) continue
    if (Array.isArray(v)) {
      if (v.length === 0) continue
      p.set(k, v.join(','))
    } else {
      p.set(k, String(v))
    }
  }
  const s = p.toString()
  return s ? '?' + s : ''
}

/** Common list filters, shared between the Leads page and other views */
export function defaultFilters() {
  return {
    search: '',
    status: [],
    source_id: null,
    channel: null,
    presales_owner_id: null,
    project_id: null,
    lead_code: null,
    date_from: null,
    date_to: null
  }
}

export function activeFilterCount(f) {
  let n = 0
  if (f.source_id) n++
  if (f.channel) n++
  if (f.presales_owner_id) n++
  if (f.project_id) n++
  if (f.lead_code) n++
  if (f.date_from) n++
  if (f.date_to) n++
  if (f.status.length > 1) n++
  return n
}
