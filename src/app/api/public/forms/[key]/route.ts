// Public lead-form endpoint (website / Instagram bio / Facebook bio).
// Accepts JSON (fetch) or a plain HTML form post, from any origin.
import { HttpError, clientIp } from '@/server/core/http'
import { submitForm } from '@/server/domains/integrations/forms/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
}

type Ctx = { params: Promise<{ key: string }> }

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

function page(title: string, text: string, ok: boolean, status = 200) {
  const safe = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f3f7f6;color:#18302c}
.c{background:#fff;border-radius:20px;padding:32px 26px;max-width:380px;text-align:center;box-shadow:0 10px 40px rgba(21,122,107,.14)}
.i{width:58px;height:58px;border-radius:50%;margin:0 auto 14px;display:grid;place-items:center;font-size:28px;color:#fff;background:${ok ? '#157a6b' : '#d72645'}}
h1{font-size:20px;margin:0 0 8px}p{margin:0;color:#56706b;line-height:1.5}</style></head>
<body><div class="c"><div class="i">${ok ? '&#10003;' : '!'}</div><h1>${safe(title)}</h1><p>${safe(text)}</p></div></body></html>`
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...CORS } })
}

export async function POST(req: Request, context: Ctx) {
  const { key } = await context.params
  const ct = req.headers.get('content-type') || ''
  const wantsJson = ct.includes('application/json') || (req.headers.get('accept') || '').includes('application/json')
  let body: Record<string, any> = {}
  try {
    const text = await req.text()
    if (text.length > 20000) throw new HttpError(413, 'Request too large')
    if (ct.includes('application/json')) body = text ? JSON.parse(text) : {}
    else body = Object.fromEntries(new URLSearchParams(text))
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {}
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : 'Invalid form data'
    return wantsJson ? Response.json({ ok: false, error: msg }, { status: 400, headers: CORS }) : page('Something went wrong', msg, false, 400)
  }

  try {
    const res = await submitForm(key, body, clientIp(req))
    const message = 'Thank you! Our team will call you shortly.'
    if (wantsJson) return Response.json({ ...res, message }, { headers: CORS })
    // Plain HTML forms may ask to be sent back to a thank-you page on their site.
    const redirect = String(body.redirect || '')
    if (/^https?:\/\/[^\s]+$/i.test(redirect)) return Response.redirect(redirect, 303)
    return page('Thank you!', message, true)
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500
    const msg = e instanceof HttpError ? e.message : 'Could not submit the form. Please try again.'
    if (!(e instanceof HttpError)) console.error('[forms] submit failed', e)
    return wantsJson ? Response.json({ ok: false, error: msg }, { status, headers: CORS }) : page('Could not submit', msg, false, status)
  }
}
