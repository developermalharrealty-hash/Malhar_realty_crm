// Version of the running CRM. Pages carry it, so an outdated tab can tell it is old.
import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/** Changes with every deploy. */
let buildId = ''
export function currentBuild() {
  if (!buildId) {
    try {
      buildId = readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim()
    } catch {
      buildId = 'dev'
    }
  }
  return buildId
}
