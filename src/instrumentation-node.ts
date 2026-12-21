// Warm up MongoDB (indexes, admin bootstrap) and start background jobs.
import { getDb } from './server/db/mongo'
import { startJobs } from './server/jobs'

getDb()
  .then(() => console.log('[startup] MongoDB connected'))
  .catch((e) => console.error('[startup] MongoDB connection failed:', (e as Error).message))
startJobs()
