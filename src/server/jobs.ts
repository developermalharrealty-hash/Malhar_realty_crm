// ===========================================================================
// Background jobs (run inside the long-lived `next start` process on the VPS):
//  - every minute: Chrome reminders for follow-ups that are due
//  - every minute: Meta lead sync (new Facebook / Instagram leads)
// A MongoDB lease ensures only one process runs each job when several
// instances are started (e.g. PM2 cluster mode).
// ===========================================================================
import 'server-only'
import os from 'node:os'
import { env } from './config/env'
import { nowSql, toSql } from './core/time'
import { cols } from './db/mongo'
import { catchUpSync, getMetaSettings } from './domains/integrations/meta/service'
import { notifyUsers } from './domains/notifications/service'

const OWNER = `${os.hostname()}:${process.pid}`

async function acquireLease(name: string, ttlMs: number): Promise<boolean> {
  const { db } = await cols()
  const leases = db.collection<{ _id: string; owner: string; until: Date }>('job_leases')
  const now = new Date()
  try {
    const res = await leases.findOneAndUpdate(
      { _id: name, $or: [{ until: { $lt: now } }, { owner: OWNER }] },
      { $set: { owner: OWNER, until: new Date(now.getTime() + ttlMs) } },
      { upsert: true, returnDocument: 'after' }
    )
    return !!res && res.owner === OWNER
  } catch (e: any) {
    if (e?.code === 11000) return false // someone else holds it
    throw e
  }
}

export async function runFollowupReminders() {
  if (!(await acquireLease('followup-reminders', 55_000))) return
  const c = await cols()
  const now = nowSql()
  // Remind at due time (and catch anything due in the last 24h that was missed).
  const since = toSql(new Date(Date.now() - 24 * 3600 * 1000))
  const due = await c.followups
    .find({ status: 'pending', reminded_at: null, due_at: { $lte: now, $gte: since } })
    .limit(200)
    .toArray()
  for (const f of due) {
    // Claim atomically so a reminder is never sent twice.
    const claimed = await c.followups.updateOne({ id: f.id, reminded_at: null }, { $set: { reminded_at: now } })
    if (!claimed.modifiedCount) continue
    const lead = await c.leads.findOne({ id: f.lead_id }, { projection: { name: 1, lead_code: 1 } })
    if (!lead) continue
    await notifyUsers([f.assigned_to], {
      type: 'followup_due',
      title: `Follow-up due: ${lead.name}`,
      body: `#${lead.lead_code}${f.note ? ' · ' + f.note : ''}`,
      lead_id: f.lead_id,
    })
  }
}

let syncing = false

export async function runMetaSync() {
  if (syncing) return // the previous minute is still working
  const s = await getMetaSettings()
  if (!s.enabled || !s.access_token_enc) return
  if (!(await acquireLease('meta-sync', 55_000))) return
  syncing = true
  try {
    const result = await catchUpSync()
    if (result.created) console.log(`[jobs] meta sync imported ${result.created} lead(s)`)
  } catch (e: any) {
    console.warn('[jobs] meta sync failed:', e?.message)
  } finally {
    syncing = false
  }
}

const g = globalThis as unknown as { __malharJobs?: boolean }

export function startJobs() {
  if (g.__malharJobs) return
  try {
    if (env().disableSchedulers) return
  } catch (e) {
    console.error('[jobs] not started:', (e as Error).message)
    return
  }
  g.__malharJobs = true
  const safe = (fn: () => Promise<void>, label: string) => () => fn().catch((e) => console.error(`[jobs] ${label} failed`, e))
  setTimeout(safe(runFollowupReminders, 'reminders'), 10_000)
  setInterval(safe(runFollowupReminders, 'reminders'), 60_000)
  setTimeout(safe(runMetaSync, 'meta-sync'), 15_000)
  setInterval(safe(runMetaSync, 'meta-sync'), 60_000)
  console.log('[jobs] background jobs started')
}
