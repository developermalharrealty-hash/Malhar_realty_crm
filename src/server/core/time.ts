// ===========================================================================
// Time helpers.
// All timestamps exposed to the UI are UTC strings 'YYYY-MM-DD HH:MM:SS'.
// Business days (today / month / year buckets, exports) are computed in IST.
// ===========================================================================

export const IST_OFFSET_MS = 330 * 60 * 1000

export function toSql(d: Date): string {
  return d.toISOString().replace('T', ' ').slice(0, 19)
}

export function nowSql(): string {
  return toSql(new Date())
}

/** Parse a UTC sql string to Date (null if invalid). */
export function parseSql(sql: string | null | undefined): Date | null {
  if (!sql) return null
  const ms = Date.parse(String(sql).replace(' ', 'T') + 'Z')
  return Number.isNaN(ms) ? null : new Date(ms)
}

/**
 * Normalise a date-time coming from the client.
 *  - '2026-12-21T15:30' / '2026-12-21 15:30' (datetime-local, IST)  -> UTC sql
 *  - '2026-12-21 10:00:00' (already UTC sql, with seconds)            -> unchanged
 *  - ISO with Z / offset                                              -> UTC sql
 */
export function normaliseClientDateTime(input: unknown): string | null {
  if (input === null || input === undefined) return null
  const s = String(input).trim()
  if (!s) return null
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const ms = Date.parse(s)
    return Number.isNaN(ms) ? null : toSql(new Date(ms))
  }
  // Exact UTC sql with seconds, as produced by the UI's localInputToUtc helper
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s)
  if (!m) return null
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - IST_OFFSET_MS
  return toSql(new Date(ms))
}

/** IST calendar date (YYYY-MM-DD) for a Date. */
export function istDate(d: Date = new Date()): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)
}

/** UTC sql bounds [start, end) covering IST calendar dates from..to (inclusive). */
export function istRangeToUtc(fromDate: string, toDate: string): { start: string; end: string } {
  const [fy, fm, fd] = fromDate.split('-').map(Number)
  const [ty, tm, td] = toDate.split('-').map(Number)
  const start = Date.UTC(fy, fm - 1, fd) - IST_OFFSET_MS
  const end = Date.UTC(ty, tm - 1, td) + 86400000 - IST_OFFSET_MS
  return { start: toSql(new Date(start)), end: toSql(new Date(end)) }
}

export function isIsoDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))
}

/** UTC sql bounds for a named reporting period in IST, or null for all time. */
export function periodRange(period: string): { start: string; end: string } | null {
  const today = istDate()
  const d = (offsetDays: number) => istDate(new Date(Date.now() + offsetDays * 86400000))
  switch (period) {
    case 'today':
      return istRangeToUtc(today, today)
    case '7d':
      return istRangeToUtc(d(-6), today)
    case '30d':
      return istRangeToUtc(d(-29), today)
    case 'month':
      return istRangeToUtc(today.slice(0, 8) + '01', today)
    case 'year':
      return istRangeToUtc(today.slice(0, 5) + '01-01', today)
    default:
      return null
  }
}
