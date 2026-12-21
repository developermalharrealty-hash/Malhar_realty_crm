// ===========================================================================
// HTTP primitives: typed errors, JSON responses, tiny router, input helpers.
// ===========================================================================
import { NextResponse } from 'next/server'

export class HttpError extends Error {
  status: number
  data?: Record<string, unknown>
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

export const badRequest = (msg: string, data?: Record<string, unknown>) => new HttpError(400, msg, data)
export const unauthorized = (msg = 'Your session has expired. Please sign in again.') => new HttpError(401, msg)
export const forbidden = (msg = 'You do not have permission to do this.') => new HttpError(403, msg)
export const notFound = (msg = 'Not found') => new HttpError(404, msg)
export const conflict = (msg: string, data?: Record<string, unknown>) => new HttpError(409, msg, data)

export function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store', ...(headers || {}) } })
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) {
    return json({ error: e.message, ...(e.data || {}) }, e.status)
  }
  console.error('[api] unhandled error', e)
  return json({ error: 'Something went wrong on the server. Please try again.' }, 500)
}

// ----- Request context ------------------------------------------------------

export interface RequestCtx {
  req: Request
  method: string
  url: URL
  query: URLSearchParams
  params: Record<string, string>
  body: any
  ip: string
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return req.headers.get('x-real-ip') || 'unknown'
}

// ----- Router ---------------------------------------------------------------

type Handler = (ctx: RequestCtx) => Promise<Response>
interface Route {
  method: string
  parts: string[]
  handler: Handler
}

export class Router {
  private routes: Route[] = []

  on(method: string, path: string, handler: Handler) {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), handler })
    return this
  }
  get(p: string, h: Handler) { return this.on('GET', p, h) }
  post(p: string, h: Handler) { return this.on('POST', p, h) }
  patch(p: string, h: Handler) { return this.on('PATCH', p, h) }
  put(p: string, h: Handler) { return this.on('PUT', p, h) }
  delete(p: string, h: Handler) { return this.on('DELETE', p, h) }

  match(method: string, segments: string[]): { handler: Handler; params: Record<string, string> } | null {
    let pathMatched = false
    for (const r of this.routes) {
      if (r.parts.length !== segments.length) continue
      const params: Record<string, string> = {}
      let ok = true
      for (let i = 0; i < r.parts.length; i++) {
        const p = r.parts[i]
        if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(segments[i])
        else if (p !== segments[i]) { ok = false; break }
      }
      if (!ok) continue
      pathMatched = true
      if (r.method === method) return { handler: r.handler, params }
    }
    if (pathMatched) throw new HttpError(405, 'Method not allowed')
    return null
  }
}

// ----- Input helpers --------------------------------------------------------

export function str(v: unknown, max = 500): string {
  if (v === null || v === undefined) return ''
  return String(v).trim().slice(0, max)
}

export function optStr(v: unknown, max = 500): string | null {
  const s = str(v, max)
  return s ? s : null
}

export function intId(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

export function requireIntId(v: unknown, label = 'id'): number {
  const n = intId(v)
  if (!n) throw badRequest(`Invalid ${label}`)
  return n
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Normalise an Indian mobile number to its last 10 digits (keeps other lengths as-is). */
export function normaliseMobile(v: unknown): string {
  let d = String(v || '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d
}

export function isValidMobile(d: string): boolean {
  return /^\d{10}$/.test(d) || /^\d{8,15}$/.test(d)
}

export function isValidEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)
}
