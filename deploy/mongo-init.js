// Runs once when the MongoDB data volume is first initialised.
// Creates the least-privilege application user for the CRM database.
const db = db.getSiblingDB(process.env.MONGODB_DB || 'malhar_crm')
const user = process.env.MONGO_APP_USER
const pass = process.env.MONGO_APP_PASSWORD

if (!user || !pass) {
  throw new Error('MONGO_APP_USER and MONGO_APP_PASSWORD must be set')
}

db.createUser({
  user,
  pwd: pass,
  roles: [{ role: 'readWrite', db: db.getName() }],
})
