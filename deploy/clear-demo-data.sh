#!/usr/bin/env bash
# Remove demo (dummy) data from the live database on the VPS.
#   bash deploy/clear-demo-data.sh            # only lists what would be removed
#   bash deploy/clear-demo-data.sh --delete   # backs up, then removes it
# Only records tagged demo:true, and records on those demo leads, are removed.
# A demo lead with a hand-made booking / invoice is kept.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-list}"
case "$MODE" in list|--delete) ;; *) echo "Usage: $0 [--delete]" >&2; exit 1 ;; esac

# Run a command inside the MongoDB container (which holds the credentials).
in_mongo() { docker compose exec -T mongo sh -c "$1"; }

if [ "$MODE" = "--delete" ]; then
  DIR="${BACKUP_DIR:-/opt/backups}"; mkdir -p "$DIR"
  FILE="$DIR/malhar-before-demo-clear-$(date +%F-%H%M%S).archive.gz"
  (umask 077; in_mongo 'mongodump --quiet --uri="$MONGODB_URI" --gzip --archive' > "$FILE")
  gzip -t "$FILE" && [ -s "$FILE" ] || { echo "Backup failed. Nothing was removed." >&2; exit 1; }
  echo "Backup saved: $FILE"
fi

{ echo "const REMOVE = $([ "$MODE" = "--delete" ] && echo true || echo false)"; cat <<'JS'
const kept = db.bookings.distinct('lead_id', { demo: { $ne: true } })
const demoLeads = db.leads.distinct('id', { demo: true, id: { $nin: kept } })
const linked = ['followups', 'activities', 'calls', 'site_visits', 'sales', 'bookings', 'notifications']
const filters = { users: { demo: true }, leads: { id: { $in: demoLeads } }, audit_logs: { demo: true }, meta_events: { demo: true } }
for (const n of linked) filters[n] = { $or: [{ lead_id: { $in: demoLeads } }, { demo: true, lead_id: { $nin: kept } }] }
print(REMOVE ? 'REMOVED' : 'WOULD REMOVE')
for (const n of Object.keys(filters)) print('  ' + n.padEnd(15) + (REMOVE ? db[n].deleteMany(filters[n]).deletedCount : db[n].countDocuments(filters[n])))
print(REMOVE ? 'LEFT IN THE CRM' : 'WOULD STAY')
const stay = (n) => REMOVE ? {} : { $nor: [filters[n]] }
print('  employees: ' + db.users.find(stay('users')).toArray().map((u) => u.name + ' (' + u.username + ')').join(', '))
print('  leads:     ' + db.leads.countDocuments(stay('leads')))
db.leads.find(stay('leads')).sort({ id: -1 }).limit(30).forEach((l) => print('    #' + l.id + ' ' + l.name + ' · ' + l.channel + ' · ' + l.created_at + (l.demo ? ' · demo lead kept, has a hand-made invoice' : '')))
if (!REMOVE) print('\nNothing was changed. To remove it: bash deploy/clear-demo-data.sh --delete')
JS
} > /tmp/.malhar-demo.$$.js
trap 'rm -f /tmp/.malhar-demo.$$.js' EXIT
docker compose cp -q /tmp/.malhar-demo.$$.js mongo:/tmp/clear-demo.js 2>/dev/null || docker compose cp /tmp/.malhar-demo.$$.js mongo:/tmp/clear-demo.js
in_mongo 'mongosh --quiet "$MONGODB_URI" --file /tmp/clear-demo.js; s=$?; rm -f /tmp/clear-demo.js; exit $s'
