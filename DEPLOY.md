# Deploying MALHAR REALTY CRM on the VPS

Target: Ubuntu VPS with Docker Compose, Caddy reverse proxy (auto-HTTPS),
self-hosted MongoDB 8 container, Next.js 15 app container, GitHub Actions CI/CD.

Live URL: `https://jayesh.malharrealty.com`
VPS: `76.13.177.230`

> HTTPS is required — Meta webhooks and Chrome push notifications only work on `https://`.
> Caddy obtains and renews the Let's Encrypt certificate automatically once DNS points to the VPS.

## 1. DNS (at your DNS provider, e.g. Hostinger)

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | `jayesh` | `76.13.177.230` | 300 |

Wait for propagation (`dig +short jayesh.malharrealty.com` → `76.13.177.230`).
Ports 80 and 443 must be open (UFW already allows them). A watcher on the VPS
(`/opt/proxy/ensure-cert.sh`, every 10 min) reloads Caddy as soon as the record
resolves so a trusted production Let's Encrypt certificate is issued automatically.

## 2. One-time VPS setup

The VPS already has Docker, the `proxy` network and Caddy running in `/opt/proxy`.
Add the site to `/opt/proxy/Caddyfile`:

```caddyfile
jayesh.malharrealty.com {
    encode gzip zstd
    reverse_proxy jayesh-malharrealty:3000 {
        health_uri /api/health
        health_interval 15s
    }
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
    }
}
```

Reload Caddy:

```bash
cd /opt/proxy && docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
```

Clone the app:

```bash
mkdir -p /opt/apps
cd /opt/apps
git clone https://github.com/developermalharrealty-hash/Malhar_realty_crm.git jayesh-malharrealty
cd jayesh-malharrealty
cp .env.example .env.production
```

Fill in `.env.production`: strong Mongo root/app passwords, the matching
`MONGODB_URI`, `JWT_SECRET` (`openssl rand -hex 48`), `ENCRYPTION_KEY`
(`openssl rand -hex 32`), `ADMIN_*` and `APP_URL=https://jayesh.malharrealty.com`.

```bash
chmod 600 .env.production
chmod +x deploy/vps-deploy.sh
./deploy/vps-deploy.sh
```

On first start MongoDB creates the indexes, starter catalog (pipelines, sources,
projects) and the administrator from `ADMIN_USERNAME` / `ADMIN_PASSWORD`.

> Keep `ENCRYPTION_KEY` safe. It encrypts the Meta token and push keys stored in
> MongoDB; if it changes, reconnect Meta from Admin → Integrations.

## 3. GitHub Actions (automatic deploys)

`.github/workflows/deploy.yml` verifies the build and deploys on every push to `main`.
Set these repository secrets (**Settings → Secrets and variables → Actions**):

| Secret | Value |
| --- | --- |
| `VPS_HOST` | `76.13.177.230` |
| `VPS_USER` | `root` |
| `VPS_SSH_KEY` | private ed25519 key whose public key is in `/root/.ssh/authorized_keys` on the VPS |

Generate the key pair on the VPS once:

```bash
ssh-keygen -t ed25519 -N '' -f /root/.ssh/malhar_deploy
cat /root/.ssh/malhar_deploy.pub >> /root/.ssh/authorized_keys
cat /root/.ssh/malhar_deploy          # paste into GitHub secret VPS_SSH_KEY
```

## 4. Containers and data

| Container | Role | Network | Port |
| --- | --- | --- | --- |
| `caddy` | HTTPS reverse proxy for all VPS sites | `proxy` | 80, 443 |
| `jayesh-malharrealty` | Next.js CRM app | `proxy`, `malhar_db` | internal 3000 |
| `malhar-mongo` | MongoDB 8 with auth + named volume `mongo_data` | `malhar_db` | internal 27017 |

MongoDB is **not** exposed to the public internet. Caddy reaches the app by the
container name `jayesh-malharrealty` on the `proxy` network; the app reaches
MongoDB as `mongo:27017` on the private `malhar_db` network.

## 5. Connect Meta Lead Ads

1. In **developers.facebook.com → App → Facebook Login → Settings**, add
   `https://jayesh.malharrealty.com/api/admin/integrations/meta/oauth/callback`
   to **Valid OAuth Redirect URIs**.
2. Sign in to the CRM as admin → menu → **Integrations**. Enter the App ID and App Secret
   (or set `META_APP_ID` / `META_APP_SECRET` in `.env.production`).
3. Press **Continue with Facebook**, sign in as an admin of the Page and allow every
   permission. The CRM saves a Page token and subscribes the `leadgen` webhook itself.
   A System User / Page token can be pasted instead.
4. Use Meta's **Lead Ads Testing Tool** to send a test lead. It shows under **Recent Meta
   activity** as "Meta test lead received" and is not added as a customer. A background sync
   every 10 minutes recovers anything a webhook missed.

## 6. Backups

A daily cron (`/etc/cron.d/malhar-backup`, 02:30 UTC) dumps MongoDB to `/opt/backups`
and keeps the last 14 days:

```bash
30 2 * * * root cd /opt/apps/jayesh-malharrealty && docker compose exec -T mongo sh -c 'mongodump --uri="$MONGODB_URI" --gzip --archive' > /opt/backups/malhar-$(date +\%F).archive.gz && find /opt/backups -name 'malhar-*.archive.gz' -mtime +14 -delete
```

Restore:

```bash
cd /opt/apps/jayesh-malharrealty
docker compose exec -T mongo sh -c 'mongorestore --uri="$MONGODB_URI" --gzip --archive' < /opt/backups/malhar-YYYY-MM-DD.archive.gz
```

You can also download everything anytime from **Admin → Export data → All time**.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `/api/health` fails | `cd /opt/apps/jayesh-malharrealty && docker compose logs --tail=80 crm`; check `MONGODB_URI` and that `malhar-mongo` is healthy. |
| Caddy 502 / no HTTPS | Confirm DNS A record → `76.13.177.230`, then `cd /opt/proxy && docker compose logs --tail=50 caddy`. |
| Meta shows "Not subscribed" | Press **Subscribe webhook** on Integrations; confirm the token has `pages_manage_metadata`. |
| No Chrome notifications | Must be on https; allow notifications via the lock icon; toggle on in **Notifications**. |
| Locked out after failed logins | Wait 15 minutes (8 failed attempts per user/IP) or `docker compose restart crm`. |
