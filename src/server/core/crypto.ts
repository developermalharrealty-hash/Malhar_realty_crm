// ===========================================================================
// Symmetric encryption for secrets stored in MongoDB (Meta tokens, etc.).
// AES-256-GCM with a random IV per value.
// ===========================================================================
import 'server-only'
import crypto from 'node:crypto'
import { env } from '../config/env'

function key(): Buffer {
  return Buffer.from(env().encryptionKey, 'hex')
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':')
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null
  const [ver, ivB64, tagB64, dataB64] = payload.split(':')
  if (ver !== 'v1' || !ivB64 || !tagB64 || !dataB64) return null
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB64, 'base64'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Show only the last 4 characters of a secret. */
export function maskSecret(plain: string | null): string | null {
  if (!plain) return null
  return '••••••••' + plain.slice(-4)
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('hex')
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return crypto.timingSafeEqual(ab, bb)
}
