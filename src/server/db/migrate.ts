// ===========================================================================
// One-way schema migrations, run once per database on boot. Each step is
// idempotent, so a crash halfway through is safe to retry.
// ===========================================================================
import 'server-only'
import type { Db } from 'mongodb'
import { nowSql } from '../core/time'
import { SEED_SOURCES, SYSTEM_SOURCES } from './catalog-seed'
import type { SourceDoc } from './types'

const SCHEMA_VERSION = 3

/** Guess a logo + kind for a source created before sources had icons. */
function inferSource(s: SourceDoc): { icon: string; kind: 'digital' | 'manual' } {
  const n = s.name.toLowerCase()
  if (s.system_key === 'meta') return { icon: 'meta', kind: 'digital' }
  if (s.system_key === 'website') return { icon: 'website', kind: 'digital' }
  if (s.system_key === 'instagram_bio') return { icon: 'instagram', kind: 'digital' }
  if (s.system_key === 'facebook_bio') return { icon: 'facebook', kind: 'digital' }
  if (/insta/.test(n)) return { icon: 'instagram', kind: 'manual' }
  if (/facebook|\bfb\b/.test(n)) return { icon: 'facebook', kind: 'manual' }
  if (/google/.test(n)) return { icon: 'google', kind: 'manual' }
  if (/whats/.test(n)) return { icon: 'whatsapp', kind: 'manual' }
  if (/walk/.test(n)) return { icon: 'walkin', kind: 'manual' }
  if (/\bcp\b|channel|broker|partner/.test(n)) return { icon: 'broker', kind: 'manual' }
  if (/referr/.test(n)) return { icon: 'referral', kind: 'manual' }
  if (/phone|call/.test(n)) return { icon: 'phone', kind: 'manual' }
  if (/hoard|banner/.test(n)) return { icon: 'hoarding', kind: 'manual' }
  if (/news|paper/.test(n)) return { icon: 'newspaper', kind: 'manual' }
  if (/web|site/.test(n)) return { icon: 'website', kind: 'manual' }
  return { icon: 'manual', kind: 'manual' }
}

async function v2SourcesWithLogos(db: Db) {
  const sources = db.collection<SourceDoc>('sources')
  const counters = db.collection<{ _id: string; seq: number }>('counters')
  const now = nowSql()
  const all = await sources.find({}).toArray()

  // An existing plain "Website" source becomes the website-form system source.
  if (!all.some((s) => s.system_key === 'website')) {
    const web = all.find((s) => !s.system_key && /^website/i.test(s.name))
    if (web) {
      await sources.updateOne({ id: web.id }, { $set: { system_key: 'website' } })
      web.system_key = 'website'
    }
  }
  for (const s of all) {
    if (s.icon && s.kind) continue
    const { icon, kind } = inferSource(s)
    await sources.updateOne({ id: s.id }, { $set: { icon: s.icon || icon, kind: s.kind || (s.system_key ? 'digital' : kind) } })
  }

  const fresh = await sources.find({}).toArray()
  const byName = new Set(fresh.map((s) => s.name.toLowerCase()))
  const bySystem = new Set(fresh.map((s) => s.system_key).filter(Boolean))
  const missing = [
    ...SYSTEM_SOURCES.filter((s) => !bySystem.has(s.system_key!)),
    ...SEED_SOURCES.filter((s) => !s.system_key && !byName.has(s.name.toLowerCase())),
  ]
  for (const m of missing) {
    if (byName.has(m.name.toLowerCase()) && !m.system_key) continue
    const c = await counters.findOneAndUpdate({ _id: 'source' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
    await sources.insertOne({ id: c!.seq, name: byName.has(m.name.toLowerCase()) ? `${m.name} Form` : m.name, active: true, system_key: m.system_key || null, kind: m.kind, icon: m.icon, created_at: now })
  }
}

/**
 * Short source list for "Where did this lead come from?": Facebook Ads,
 * Instagram, Website, Phone Call, WhatsApp, YouTube, Referral. Everything else
 * is switched off, not deleted: old leads keep their source, integrations keep
 * working, and an administrator can switch any of them on again.
 */
async function v3ShortSourceList(db: Db) {
  const sources = db.collection<SourceDoc>('sources')
  const counters = db.collection<{ _id: string; seq: number }>('counters')
  const all = await sources.find({}).sort({ id: 1 }).toArray()
  const keep: number[] = []
  for (const [key, from, to] of [['meta', 'Meta Ads', 'Facebook Ads'], ['instagram_bio', 'Instagram Bio', 'Instagram'], ['website', '', '']] as const) {
    const s = all.find((x) => x.system_key === key)
    if (!s) continue
    keep.push(s.id)
    if (s.name === from && !all.some((x) => x.id !== s.id && x.name.toLowerCase() === to.toLowerCase())) await sources.updateOne({ id: s.id }, { $set: { name: to } })
  }
  for (const [name, icon] of [['Phone Call', 'phone'], ['WhatsApp', 'whatsapp'], ['YouTube', 'youtube'], ['Referral', 'referral']] as const) {
    const s = all.find((x) => !x.system_key && x.name.toLowerCase() === name.toLowerCase()) || all.find((x) => !x.system_key && x.icon === icon)
    if (s) {
      keep.push(s.id)
      if (s.icon !== icon) await sources.updateOne({ id: s.id }, { $set: { icon } })
      continue
    }
    const c = await counters.findOneAndUpdate({ _id: 'source' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
    await sources.insertOne({ id: c!.seq, name, active: true, system_key: null, kind: 'manual', icon, created_at: nowSql() })
    keep.push(c!.seq)
  }
  await sources.updateMany({ id: { $in: keep } }, { $set: { active: true } })
  await sources.updateMany({ id: { $nin: keep } }, { $set: { active: false } })
}

export async function migrate(db: Db) {
  const settings = db.collection<{ _id: string; version?: number }>('settings')
  const current = (await settings.findOne({ _id: 'schema' }))?.version || 1
  if (current >= SCHEMA_VERSION) return
  if (current < 2) await v2SourcesWithLogos(db)
  if (current < 3) await v3ShortSourceList(db)
  await settings.updateOne({ _id: 'schema' }, { $set: { version: SCHEMA_VERSION, migrated_at: nowSql() } }, { upsert: true })
}
