// ===========================================================================
// Lead forms: the website enquiry form and the Instagram / Facebook bio-link
// forms. Each channel has a secret key; the hosted page lives at /f/<key> and
// any website can post to /api/public/forms/<key>.
// ===========================================================================
import 'server-only'
import { env } from '../../../config/env'
import { randomToken } from '../../../core/crypto'
import { HttpError, badRequest, intId, isValidEmail, normaliseMobile, str } from '../../../core/http'
import { nowSql } from '../../../core/time'
import { cols } from '../../../db/mongo'
import { CHANNEL_LABELS, type LeadChannel } from '../../../db/types'
import { createLead, recordReEnquiry } from '../../leads/service'

export const FORM_CHANNELS = ['website', 'instagram_bio', 'facebook_bio'] as const
export type FormChannel = (typeof FORM_CHANNELS)[number]

export interface FormConfig {
  enabled: boolean
  key: string
  project_id: number | null
  pipeline_id: number | null
  title: string
  last_at?: string | null
}

const DEFAULT_TITLES: Record<FormChannel, string> = {
  website: 'Enquire now',
  instagram_bio: 'Get project details',
  facebook_bio: 'Get project details',
}

export function isFormChannel(v: unknown): v is FormChannel {
  return (FORM_CHANNELS as readonly string[]).includes(String(v))
}

/** Settings doc `forms`, creating a secret key per channel on first use. */
export async function getFormsSettings(): Promise<Record<FormChannel, FormConfig>> {
  const { settings } = await cols()
  const doc = (await settings.findOne({ _id: 'forms' })) || ({ _id: 'forms' } as any)
  const set: Record<string, unknown> = {}
  for (const ch of FORM_CHANNELS) {
    if (!doc[ch]?.key) {
      const cfg: FormConfig = { enabled: false, key: randomToken(12), project_id: null, pipeline_id: null, title: DEFAULT_TITLES[ch], last_at: null }
      set[ch] = cfg
      doc[ch] = cfg
    }
  }
  if (Object.keys(set).length) await settings.updateOne({ _id: 'forms' }, { $set: set }, { upsert: true })
  return doc
}

export async function updateFormChannel(channel: FormChannel, patch: Record<string, any>) {
  const all = await getFormsSettings()
  const cur = all[channel]
  const next: FormConfig = { ...cur }
  if (patch.enabled !== undefined) next.enabled = !!patch.enabled
  if (patch.project_id !== undefined) next.project_id = intId(patch.project_id)
  if (patch.pipeline_id !== undefined) next.pipeline_id = intId(patch.pipeline_id)
  if (patch.title !== undefined) next.title = str(patch.title, 60) || DEFAULT_TITLES[channel]
  if (patch.regenerate) next.key = randomToken(12)
  const c = await cols()
  if (next.project_id && !(await c.projects.findOne({ id: next.project_id }))) throw badRequest('Project not found')
  if (next.pipeline_id && !(await c.pipelines.findOne({ id: next.pipeline_id }))) throw badRequest('Pipeline not found')
  await c.settings.updateOne({ _id: 'forms' }, { $set: { [channel]: next } }, { upsert: true })
  return next
}

/** Public base URL for links shown to the admin. */
export function publicBase(req?: Request): string {
  const configured = env().appUrl
  if (req && /localhost|127\.0\.0\.1/.test(configured)) {
    try {
      const u = new URL(req.url)
      const proto = req.headers.get('x-forwarded-proto') || u.protocol.replace(':', '')
      const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || u.host
      return `${proto}://${host}`
    } catch {
      /* fall back */
    }
  }
  return configured
}

export async function presentForms(req?: Request) {
  const all = await getFormsSettings()
  const base = publicBase(req)
  const c = await cols()
  const rows = await c.leads
    .aggregate<{ _id: string; n: number; last: string }>([
      { $match: { channel: { $in: [...FORM_CHANNELS] } } },
      { $group: { _id: '$channel', n: { $sum: 1 }, last: { $max: '$created_at' } } },
    ])
    .toArray()
  const stats = new Map(rows.map((r) => [r._id, r]))
  return FORM_CHANNELS.map((ch) => {
    const cfg = all[ch]
    const link = `${base}/f/${cfg.key}`
    const endpoint = `${base}/api/public/forms/${cfg.key}`
    return {
      channel: ch,
      label: CHANNEL_LABELS[ch],
      enabled: cfg.enabled,
      title: cfg.title,
      project_id: cfg.project_id,
      pipeline_id: cfg.pipeline_id,
      link,
      endpoint,
      embed: `<iframe src="${link}?embed=1" style="width:100%;max-width:480px;height:640px;border:0;border-radius:16px" title="Enquiry form"></iframe>`,
      leads: stats.get(ch)?.n || 0,
      last_at: stats.get(ch)?.last || null,
    }
  })
}

export async function findFormByKey(key: string): Promise<{ channel: FormChannel; cfg: FormConfig } | null> {
  if (!/^[a-f0-9]{16,64}$/.test(key)) return null
  const all = await getFormsSettings()
  for (const ch of FORM_CHANNELS) if (all[ch].key === key) return { channel: ch, cfg: all[ch] }
  return null
}

// Simple per-IP flood protection for the public endpoint.
const hits = new Map<string, number[]>()
function throttle(ip: string) {
  const now = Date.now()
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000)
  if (list.length >= 8) throw new HttpError(429, 'Too many enquiries from this device. Please try again in a few minutes.')
  list.push(now)
  hits.set(ip, list)
  if (hits.size > 5000) hits.clear()
}

export async function submitForm(key: string, body: Record<string, any>, ip: string) {
  const found = await findFormByKey(key)
  if (!found || !found.cfg.enabled) throw new HttpError(404, 'This enquiry form is not available.')
  // Honeypot: bots fill every field. Pretend success, store nothing.
  if (str(body.company_website || body.website_url, 200)) return { ok: true, duplicate: false }
  throttle(ip)

  const name = str(body.name || body.full_name, 120)
  const mobileRaw = str(body.mobile || body.phone || body.phone_number, 30)
  const email = str(body.email, 160)
  if (name.length < 2) throw badRequest('Please enter your name.')
  const norm = normaliseMobile(mobileRaw)
  if (norm.length !== 10 || !/^[6-9]/.test(norm)) throw badRequest('Please enter a valid 10-digit mobile number.')
  if (email && !isValidEmail(email)) throw badRequest('Please enter a valid email address.')

  const c = await cols()
  const channel: LeadChannel = found.channel
  const source = await c.sources.findOne({ system_key: found.channel })
  let projectId = intId(body.project_id)
  if (projectId && !(await c.projects.findOne({ id: projectId, active: true }))) projectId = null
  projectId = projectId || found.cfg.project_id
  const message = str(body.message || body.requirements, 1000)
  const utm: Record<string, string> = {}
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const v = str(body[k], 120)
    if (v) utm[k] = v
  }
  const pageUrl = str(body.page_url, 500) || null
  const config = str(body.configuration || body.budget, 120)

  const result = await createLead(
    {
      name,
      mobile: norm,
      email,
      status: 'New',
      source_id: source?.id,
      project_id: projectId,
      pipeline_id: found.cfg.pipeline_id,
      requirements: [config, message].filter(Boolean).join(' · '),
      remarks: message,
    },
    null,
    {
      channel,
      autoAssign: true,
      returnExistingOnDuplicate: true,
      form_info: { form: found.cfg.title || CHANNEL_LABELS[channel], page_url: pageUrl, message: message || null, utm: Object.keys(utm).length ? utm : null },
    }
  )
  if (!result.created) {
    await recordReEnquiry(result.lead, channel, [message && `Message: ${message}`, pageUrl && `Page: ${pageUrl}`].filter(Boolean).join('\n') || null)
  }
  await c.settings.updateOne({ _id: 'forms' }, { $set: { [`${found.channel}.last_at`]: nowSql() } })
  return { ok: true, duplicate: !result.created }
}

/** Active projects for the hosted form's dropdown. */
export async function formProjects() {
  const c = await cols()
  return c.projects.find({ active: true }, { projection: { _id: 0, id: 1, name: 1, location: 1 } }).sort({ name: 1 }).toArray()
}
