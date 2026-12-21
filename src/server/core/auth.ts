// ===========================================================================
// Authentication & authorisation.
// - Signed JWT (HS256) carrying user id + token_version.
// - token_version is bumped on password change / deactivation, which revokes
//   every existing session for that user immediately.
// ===========================================================================
import 'server-only'
import { SignJWT, jwtVerify } from 'jose'
import { env } from '../config/env'
import { cols } from '../db/mongo'
import type { Role, UserDoc } from '../db/types'
import { forbidden, unauthorized, type RequestCtx } from './http'
import { nowSql } from './time'

const ISSUER = 'malhar-crm'

function secretKey() {
  return new TextEncoder().encode(env().jwtSecret)
}

export async function signSession(user: Pick<UserDoc, 'id' | 'role' | 'token_version'>): Promise<string> {
  return new SignJWT({ role: user.role, tv: user.token_version })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${env().sessionDays}d`)
    .sign(secretKey())
}

export async function authenticate(req: Request): Promise<UserDoc> {
  const header = req.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) throw unauthorized('Please sign in to continue.')
  let payload: any
  try {
    ;({ payload } = await jwtVerify(token, secretKey(), { issuer: ISSUER, algorithms: ['HS256'] }))
  } catch {
    throw unauthorized()
  }
  const id = Number(payload.sub)
  const { users } = await cols()
  const user = await users.findOne({ id })
  if (!user || !user.active) throw unauthorized('Your account is inactive. Contact an administrator.')
  if ((user.token_version || 0) !== (payload.tv || 0)) throw unauthorized()
  return user
}

export function requireRole(user: UserDoc, ...roles: Role[]) {
  if (!roles.includes(user.role)) throw forbidden()
}

export const ROLE_PERMISSIONS: Record<Role, string[]> = {
  admin: [
    'employees.manage', 'followups.manage', 'leads.assign', 'leads.create', 'leads.edit',
    'leads.reveal_mobile', 'leads.view_all', 'pipelines.manage', 'projects.manage', 'remarks.add',
    'reports.view_all', 'sales.record', 'sources.manage', 'status.update', 'integrations.manage', 'data.export',
    'bookings.manage', 'privacy.manage',
  ],
  presales: ['followups.manage', 'leads.create', 'leads.edit', 'leads.reveal_mobile', 'remarks.add', 'status.update', 'visits.add', 'projects.add'],
  sales: ['followups.manage', 'leads.reveal_mobile', 'leads.view_all', 'remarks.add', 'status.update', 'visits.add', 'projects.add'],
}

export function permissionsFor(role: Role): string[] {
  return ROLE_PERMISSIONS[role] || []
}

// ---------------------------------------------------------------------------
// Login throttling (in-memory, per process): 8 failures / 15 min per
// username+IP, 30 failures / 15 min per IP.
// ---------------------------------------------------------------------------
const WINDOW_MS = 15 * 60 * 1000
const failures = new Map<string, number[]>()

function recent(key: string): number[] {
  const now = Date.now()
  const list = (failures.get(key) || []).filter((t) => now - t < WINDOW_MS)
  if (list.length) failures.set(key, list)
  else failures.delete(key)
  return list
}

export function loginBlocked(username: string, ip: string): boolean {
  return recent(`u:${username}|${ip}`).length >= 8 || recent(`ip:${ip}`).length >= 30
}

export function recordLoginFailure(username: string, ip: string) {
  const now = Date.now()
  for (const key of [`u:${username}|${ip}`, `ip:${ip}`]) {
    const list = recent(key)
    list.push(now)
    failures.set(key, list)
  }
}

export function clearLoginFailures(username: string, ip: string) {
  failures.delete(`u:${username}|${ip}`)
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------
export async function audit(ctx: RequestCtx | null, user: Pick<UserDoc, 'id' | 'name'> | null, action: string, target: string | null = null, detail: string | null = null) {
  try {
    const { audit } = await cols()
    await audit.insertOne({
      user_id: user ? user.id : null,
      user_name: user ? user.name : 'system',
      action,
      target,
      detail,
      ip: ctx ? ctx.ip : 'system',
      created_at: nowSql(),
      createdAt: new Date(),
    })
  } catch (e) {
    console.error('[audit] failed', e)
  }
}
