# MALHAR REALTY CRM

Mobile-first real-estate presales CRM — leads, follow-ups, sales outcomes,
reports, Meta Lead Ads integration, Chrome notifications and one-click data export.

**Stack:** Next.js 15 (App Router) · MongoDB 8 (self-hosted Docker container) · Caddy · vanilla-JS PWA front end.

## Architecture

```
src/
  app/
    api/[...slug]/route.ts     → thin entry, hands every /api/* call to the router
    api/webhooks/meta/route.ts → Meta Lead Ads webhook (signature-verified)
  server/                      → backend, organised by business domain
    config/env.ts              → validated environment
    core/                      → http (router, errors), auth (JWT, roles, rate limit,
                                 audit), password (bcrypt), crypto (AES-GCM), time (IST)
    db/                        → MongoDB client, indexes, counters, bootstrap, types
    domains/
      auth/                    → login, logout, me, change password
      users/                   → employees (admin creates every login), lead transfer
      catalog/                 → pipelines, sources, sub-sources, projects
      leads/                   → lead service (validation, duplicate protection,
                                 round-robin assignment, activity log) + routes
      followups/               → scheduling, completion, IST day buckets
      reports/                 → dashboard aggregations, sales outcomes
      notifications/           → in-app + Chrome Web Push (VAPID, auto-generated)
      integrations/meta/       → connect, status, webhook ingestion, sync
      export/                  → Excel (multi-sheet) / CSV by day, month, year, range
    jobs.ts                    → follow-up reminders (1 min) + Meta safety sync (10 min)
    router.ts                  → composition root
  instrumentation.ts           → boots DB + jobs when the server starts
  lib/crm/                     → front-end app (views, API client, push client)
public/sw.js                   → service worker (offline shell + push)
```

## Lead safety

- One lead per mobile number per pipeline (normalised: `+91`, `0`, spaces ignored).
- Meta leads are idempotent on the Meta lead id (unique index) — webhook retries and
  syncs never duplicate; a repeat enquiry is logged on the existing lead.
- A periodic sync re-reads recent Meta form leads, so a missed webhook is recovered.
- Leads are never hard-deleted; every change is written to the activity timeline.
- Deactivating an employee keeps their leads; **Transfer leads** moves them in one step.

## Roles

| Role | Can |
| --- | --- |
| Administrator | Everything: employees, catalog, integrations, export, audit log, assign leads |
| Presales | Own leads only: create, edit, follow-ups, status, remarks |
| Sales | Pipeline leads: follow-ups, status, record sales |

All permissions are enforced on the server.

## Development

```bash
cp .env.example .env.local     # fill MONGODB_URI, secrets, ADMIN_*
pnpm install
pnpm dev                       # http://localhost:3000
```

### Demo data

```bash
DEMO_PASSWORD=<choose> node --env-file=.env.local scripts/demo-data.mjs seed   # sample staff, 140 leads, follow-ups, sales…
node --env-file=.env.local scripts/demo-data.mjs clear                       # removes only records tagged demo: true
```

Without `DEMO_PASSWORD` a random password is generated and printed once.

Deployment (Docker Compose + Caddy + GitHub Actions → `https://jayesh.malharrealty.com`): see [DEPLOY.md](DEPLOY.md).
