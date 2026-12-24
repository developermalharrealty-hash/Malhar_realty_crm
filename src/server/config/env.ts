// ===========================================================================
// Environment configuration — validated once, read everywhere.
// ===========================================================================
import 'server-only'

function required(name: string): string {
  const v = process.env[name]
  if (!v || !v.trim()) {
    throw new Error(`Missing required environment variable: ${name}. See .env.example`)
  }
  return v.trim()
}

function optional(name: string, fallback = ''): string {
  const v = process.env[name]
  return v && v.trim() ? v.trim() : fallback
}

let cached: ReturnType<typeof load> | null = null

function load() {
  const jwtSecret = required('JWT_SECRET')
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
  const encryptionKey = required('ENCRYPTION_KEY')
  if (!/^[0-9a-fA-F]{64}$/.test(encryptionKey)) {
    throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate with: openssl rand -hex 32')
  }
  return {
    mongoUri: required('MONGODB_URI'),
    mongoDb: optional('MONGODB_DB', 'malhar_crm'),
    jwtSecret,
    encryptionKey,
    adminUsername: optional('ADMIN_USERNAME', 'DeveloperAccess@MalharRealty'),
    adminPassword: optional('ADMIN_PASSWORD'),
    adminName: optional('ADMIN_NAME', 'Developer Access'),
    appUrl: optional('APP_URL', 'http://localhost:3000').replace(/\/+$/, ''),
    metaAppId: optional('META_APP_ID'),
    metaAppSecret: optional('META_APP_SECRET'),
    metaGraphVersion: optional('META_GRAPH_VERSION', 'v23.0'),
    metaGraphBase: optional('META_GRAPH_BASE', 'https://graph.facebook.com').replace(/\/+$/, ''),
    metaDialogBase: optional('META_DIALOG_BASE', 'https://www.facebook.com').replace(/\/+$/, ''),
    vapidSubject: optional('VAPID_SUBJECT', 'mailto:admin@malharrealty.com'),
    sessionDays: Number(optional('SESSION_DAYS', '7')) || 7,
    disableSchedulers: optional('DISABLE_SCHEDULERS') === '1',
  }
}

export function env() {
  if (!cached) cached = load()
  return cached
}
