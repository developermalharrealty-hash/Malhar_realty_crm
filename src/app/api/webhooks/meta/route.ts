// ===========================================================================
// Meta Lead Ads webhook endpoint.
//   GET  — subscription verification (hub.challenge handshake)
//   POST — leadgen change notifications, verified with X-Hub-Signature-256
// Configure in Meta Developers → your App → Webhooks → Page → "leadgen".
// ===========================================================================
import { NextResponse } from 'next/server'
import { timingSafeEqualStr } from '@/server/core/crypto'
import {
  getMetaSettings, ingestLeadgen, markWebhookReceived, verifyWebhookSignature,
} from '@/server/domains/integrations/meta/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams
  const mode = sp.get('hub.mode')
  const token = sp.get('hub.verify_token') || ''
  const challenge = sp.get('hub.challenge') || ''
  try {
    const s = await getMetaSettings()
    if (mode === 'subscribe' && s.verify_token && timingSafeEqualStr(token, s.verify_token)) {
      return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
    }
  } catch (e) {
    console.error('[meta webhook] verify error', e)
  }
  return new NextResponse('Forbidden', { status: 403 })
}

export async function POST(req: Request) {
  const raw = await req.text()
  const sig = await verifyWebhookSignature(raw, req.headers.get('x-hub-signature-256'))
  if (sig === 'invalid') {
    console.warn('[meta webhook] invalid signature')
    return new NextResponse('Invalid signature', { status: 401 })
  }
  // Without an App Secret we cannot verify the sender; leads are still fetched
  // from the Graph API with our own token, so forged ids simply fail to load.

  let payload: any
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }
  if (payload?.object !== 'page') return NextResponse.json({ ok: true, ignored: true })

  await markWebhookReceived().catch(() => {})
  const jobs: Promise<unknown>[] = []
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue
      const v = change.value
      jobs.push(
        ingestLeadgen(String(v.leadgen_id), 'webhook', {
          form_id: v.form_id ? String(v.form_id) : null,
          page_id: v.page_id ? String(v.page_id) : entry.id ? String(entry.id) : null,
        })
      )
    }
  }
  // Process before acknowledging so a crash makes Meta retry; failures are
  // logged and picked up again by the periodic sync.
  await Promise.allSettled(jobs)
  return NextResponse.json({ ok: true })
}
