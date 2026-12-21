// ===========================================================================
// Auth domain: login, logout, current session, change own password.
// ===========================================================================
import 'server-only'
import {
  audit, authenticate, clearLoginFailures, loginBlocked, permissionsFor, recordLoginFailure, signSession,
} from '../../core/auth'
import { HttpError, Router, badRequest, json, str } from '../../core/http'
import { hashPassword, passwordProblem, verifyPassword } from '../../core/password'
import { nowSql } from '../../core/time'
import { cols } from '../../db/mongo'
import type { UserDoc } from '../../db/types'

export async function sessionUser(user: UserDoc) {
  const { pipelines } = await cols()
  const pipe = (await pipelines.findOne({ id: user.pipeline_id })) || (await pipelines.findOne({}, { sort: { id: 1 } }))
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    phone: user.phone,
    role: user.role,
    must_change_password: !!user.must_change_password,
    pipeline_id: pipe ? pipe.id : 1,
    pipeline_name: pipe ? pipe.name : 'Presales Pipeline',
    pipeline_code: pipe ? pipe.code : '',
    pipeline_color: pipe ? pipe.color : '#157a6b',
  }
}

// Dummy hash so unknown usernames take the same time as wrong passwords.
let dummyHash: Promise<string> | null = null
const getDummyHash = () => (dummyHash ||= hashPassword('not-a-real-password-0'))

export function registerAuthRoutes(r: Router) {
  r.post('/auth/login', async (ctx) => {
    const username = str(ctx.body.username, 120)
    const password = String(ctx.body.password || '')
    if (!username || !password) throw badRequest('Please enter your username and password.')
    const lc = username.toLowerCase()
    if (loginBlocked(lc, ctx.ip)) {
      throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes and try again.')
    }
    const { users } = await cols()
    const user = await users.findOne({ username_lc: lc })
    const ok = await verifyPassword(password, user ? user.password_hash : await getDummyHash())
    if (!user || !ok) {
      recordLoginFailure(lc, ctx.ip)
      await audit(ctx, null, 'auth.login_failed', lc)
      throw new HttpError(401, 'Invalid username or password')
    }
    if (!user.active) throw new HttpError(403, 'Your account is inactive. Contact an administrator.')
    clearLoginFailures(lc, ctx.ip)
    const now = nowSql()
    await users.updateOne({ id: user.id }, { $set: { last_login_at: now } })
    await audit(ctx, user, 'auth.login')
    return json({
      token: await signSession(user),
      user: await sessionUser(user),
      permissions: permissionsFor(user.role),
    })
  })

  r.post('/auth/logout', async () => json({ ok: true }))

  r.get('/auth/me', async (ctx) => {
    const user = await authenticate(ctx.req)
    return json({ user: await sessionUser(user), permissions: permissionsFor(user.role) })
  })

  r.post('/auth/change-password', async (ctx) => {
    const user = await authenticate(ctx.req)
    const current = String(ctx.body.current_password || '')
    const next = String(ctx.body.new_password || '')
    if (!(await verifyPassword(current, user.password_hash))) throw badRequest('Current password is incorrect.')
    const problem = passwordProblem(next)
    if (problem) throw badRequest(problem)
    const { users } = await cols()
    const tv = (user.token_version || 0) + 1
    await users.updateOne(
      { id: user.id },
      { $set: { password_hash: await hashPassword(next), token_version: tv, must_change_password: false, updated_at: nowSql() } }
    )
    await audit(ctx, user, 'auth.password_changed')
    // Issue a fresh token so the current device stays signed in.
    return json({ ok: true, token: await signSession({ ...user, token_version: tv }) })
  })
}
