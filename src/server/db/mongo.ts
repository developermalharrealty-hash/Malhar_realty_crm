// ===========================================================================
// MongoDB connection (one pooled client per process) + typed collections,
// atomic counters and first-run bootstrap (indexes, admin, catalog).
// ===========================================================================
import 'server-only'
import { MongoClient, type Collection, type Db } from 'mongodb'
import { env } from '../config/env'
import { hashPassword } from '../core/password'
import { nowSql } from '../core/time'
import { SEED_PIPELINES, SEED_PROJECTS, SEED_SOURCES } from './catalog-seed'
import { migrate } from './migrate'
import type {
  ActivityDoc, AuditDoc, BookingDoc, CallDoc, FollowupDoc, LeadDoc, MetaEventDoc, NotificationDoc, PipelineDoc,
  ProjectDoc, PushSubscriptionDoc, SaleDoc, SettingDoc, SiteVisitDoc, SourceDoc, SubSourceDoc, UserDoc,
} from './types'

interface MongoGlobal {
  client: MongoClient | null
  clientPromise: Promise<MongoClient> | null
  bootPromise: Promise<void> | null
}

// Survive Next.js dev hot-reloads without leaking connections.
const g = globalThis as unknown as { __malharMongo?: MongoGlobal }
const state: MongoGlobal = g.__malharMongo || (g.__malharMongo = { client: null, clientPromise: null, bootPromise: null })

async function getClient(): Promise<MongoClient> {
  if (state.client) return state.client
  if (!state.clientPromise) {
    const client = new MongoClient(env().mongoUri, {
      maxPoolSize: 20,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 15000,
      retryWrites: true,
      appName: 'malhar-crm',
    })
    state.clientPromise = client
      .connect()
      .then((c) => {
        state.client = c
        return c
      })
      .catch((e) => {
        state.clientPromise = null
        throw e
      })
  }
  return state.clientPromise
}

export async function getDb(): Promise<Db> {
  const client = await getClient()
  const db = client.db(env().mongoDb)
  if (!state.bootPromise) {
    state.bootPromise = bootstrap(db).catch((e) => {
      state.bootPromise = null
      throw e
    })
  }
  await state.bootPromise
  return db
}

export async function cols() {
  const db = await getDb()
  return {
    db,
    users: db.collection<UserDoc>('users'),
    pipelines: db.collection<PipelineDoc>('pipelines'),
    sources: db.collection<SourceDoc>('sources'),
    subSources: db.collection<SubSourceDoc>('sub_sources'),
    projects: db.collection<ProjectDoc>('projects'),
    leads: db.collection<LeadDoc>('leads'),
    followups: db.collection<FollowupDoc>('followups'),
    activities: db.collection<ActivityDoc>('activities'),
    sales: db.collection<SaleDoc>('sales'),
    calls: db.collection<CallDoc>('calls'),
    visits: db.collection<SiteVisitDoc>('site_visits'),
    bookings: db.collection<BookingDoc>('bookings'),
    notifications: db.collection<NotificationDoc>('notifications'),
    pushSubs: db.collection<PushSubscriptionDoc>('push_subscriptions'),
    metaEvents: db.collection<MetaEventDoc>('meta_events'),
    audit: db.collection<AuditDoc>('audit_logs'),
    settings: db.collection<SettingDoc>('settings'),
    counters: db.collection<{ _id: string; seq: number }>('counters'),
  }
}

export type Cols = Awaited<ReturnType<typeof cols>>

/** Atomically allocate the next integer id for a sequence. */
export async function nextId(name: string): Promise<number> {
  const db = await getDb()
  const res = await db
    .collection<{ _id: string; seq: number }>('counters')
    .findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
  return res!.seq
}

/**
 * Shared "something changed" number. Open browsers poll it every few seconds and
 * reload their screen only when it moves. Never fails the calling operation.
 */
export async function bumpRevision() {
  try {
    const { counters } = await cols()
    await counters.updateOne({ _id: 'revision' }, { $inc: { seq: 1 } }, { upsert: true })
  } catch (e) {
    console.error('[live] revision not updated', (e as Error).message)
  }
}

/** Strip Mongo's _id before sending documents to the client. */
export function clean<T extends Record<string, any>>(doc: T | null): Omit<T, '_id'> | null {
  if (!doc) return null
  const { _id, ...rest } = doc as any
  return rest
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
async function bootstrap(db: Db) {
  await ensureIndexes(db)
  await ensureCatalog(db)
  await migrate(db)
  await ensureAdmin(db)
}

async function ensureIndexes(db: Db) {
  const ttl90 = 90 * 24 * 3600
  await Promise.all([
    db.collection('users').createIndexes([
      { key: { id: 1 }, unique: true },
      { key: { username_lc: 1 }, unique: true },
      { key: { role: 1, active: 1 } },
    ]),
    db.collection('pipelines').createIndex({ id: 1 }, { unique: true }),
    db.collection('sources').createIndex({ id: 1 }, { unique: true }),
    db.collection('sub_sources').createIndexes([{ key: { id: 1 }, unique: true }, { key: { source_id: 1 } }]),
    db.collection('projects').createIndex({ id: 1 }, { unique: true }),
    db.collection('leads').createIndexes([
      { key: { id: 1 }, unique: true },
      { key: { lead_code: 1 }, unique: true },
      { key: { mobile_norm: 1, pipeline_id: 1 } },
      { key: { 'meta.leadgen_id': 1 }, unique: true, partialFilterExpression: { 'meta.leadgen_id': { $type: 'string' } } },
      { key: { meta_repeat_ids: 1 }, sparse: true },
      { key: { pipeline_id: 1, created_at: -1 } },
      { key: { presales_owner_id: 1, created_at: -1 } },
      { key: { sales_owner_id: 1, created_at: -1 } },
      { key: { status: 1 } },
      { key: { created_at: -1 } },
      { key: { presales_owner_id: 1, assigned_via: 1, assigned_at: -1 } },
      { key: { visit_count: 1 } },
    ]),
    db.collection('calls').createIndexes([{ key: { id: 1 }, unique: true }, { key: { lead_id: 1, created_at: -1 } }, { key: { user_id: 1, created_at: -1 } }]),
    db.collection('site_visits').createIndexes([{ key: { id: 1 }, unique: true }, { key: { lead_id: 1, visited_at: -1 } }, { key: { created_by: 1, visited_at: -1 } }, { key: { category: 1, visited_at: -1 } }]),
    db.collection('bookings').createIndexes([{ key: { id: 1 }, unique: true }, { key: { invoice_no: 1 }, unique: true }, { key: { lead_id: 1 } }, { key: { invoice_date: -1 } }]),
    db.collection('followups').createIndexes([
      { key: { id: 1 }, unique: true },
      { key: { lead_id: 1, due_at: 1 } },
      { key: { assigned_to: 1, status: 1, due_at: 1 } },
      { key: { status: 1, reminded_at: 1, due_at: 1 } },
    ]),
    db.collection('activities').createIndexes([{ key: { id: 1 }, unique: true }, { key: { lead_id: 1, created_at: -1 } }, { key: { user_id: 1, created_at: -1 } }]),
    db.collection('sales').createIndexes([{ key: { id: 1 }, unique: true }, { key: { lead_id: 1 } }, { key: { recorded_at: -1 } }]),
    db.collection('notifications').createIndexes([
      { key: { id: 1 }, unique: true },
      { key: { user_id: 1, created_at: -1 } },
      { key: { createdAt: 1 }, expireAfterSeconds: ttl90 },
    ]),
    db.collection('push_subscriptions').createIndexes([{ key: { endpoint: 1 }, unique: true }, { key: { user_id: 1 } }]),
    db.collection('meta_events').createIndexes([{ key: { createdAt: 1 }, expireAfterSeconds: ttl90 }, { key: { received_at: -1 } }]),
    db.collection('audit_logs').createIndexes([{ key: { createdAt: 1 }, expireAfterSeconds: 365 * 24 * 3600 }, { key: { created_at: -1 } }]),
  ])
}

async function ensureCatalog(db: Db) {
  const now = nowSql()
  const pipelines = db.collection<PipelineDoc>('pipelines')
  if ((await pipelines.estimatedDocumentCount()) === 0) {
    await pipelines.insertMany(SEED_PIPELINES.map((p) => ({ ...p, active: true, created_at: now }))).catch(() => {})
    await db.collection<SourceDoc>('sources').insertMany(
      SEED_SOURCES.map((s) => ({ id: s.id, name: s.name, active: true, system_key: s.system_key || null, kind: s.kind, icon: s.icon, created_at: now }))
    ).catch(() => {})
    await db.collection<ProjectDoc>('projects').insertMany(SEED_PROJECTS.map((p) => ({ ...p, active: true, created_at: now }))).catch(() => {})
  }
  // Counter floors keep new ids clear of the seeded ones (idempotent).
  const counters = db.collection<{ _id: string; seq: number }>('counters')
  const floors: Record<string, number> = { pipeline: 10, source: 20, project: 20, lead: 25000, invoice: 0 }
  await Promise.all(
    Object.entries(floors).map(([k, v]) => counters.updateOne({ _id: k }, { $max: { seq: v } }, { upsert: true }))
  )
}

async function ensureAdmin(db: Db) {
  const users = db.collection<UserDoc>('users')
  const { adminUsername, adminPassword, adminName } = env()
  const lc = adminUsername.toLowerCase()
  const existing = await users.findOne({ username_lc: lc })
  if (existing) return
  if (!adminPassword) {
    console.warn('[bootstrap] ADMIN_PASSWORD not set — administrator account was not created.')
    return
  }
  const now = nowSql()
  const counters = db.collection<{ _id: string; seq: number }>('counters')
  const c = await counters.findOneAndUpdate({ _id: 'user' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })
  await users.insertOne({
    id: c!.seq,
    name: adminName,
    username: adminUsername,
    username_lc: lc,
    email: '',
    phone: '',
    role: 'admin',
    active: true,
    pipeline_id: 1,
    password_hash: await hashPassword(adminPassword),
    token_version: 0,
    last_login_at: null,
    created_at: now,
    updated_at: now,
    created_by: null,
  })
  console.log(`[bootstrap] Administrator account "${adminUsername}" created.`)
}
