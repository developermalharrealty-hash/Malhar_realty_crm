# Deploying MALHAR REALTY CRM on a VPS

Target: Ubuntu 22.04/24.04 VPS, Node.js 22, PM2, Nginx, free HTTPS (Let's Encrypt), MongoDB Atlas.

> HTTPS is required — Meta webhooks and Chrome push notifications only work on `https://`.

## 1. MongoDB Atlas

1. Atlas → **Network Access** → **Add IP Address** → add the VPS public IP.
2. Atlas → **Database Access**: the app user needs `readWrite` on the `malhar_crm` database.

## 2. Server setup (once)

```bash
sudo apt update && sudo apt install -y nginx git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm i -g pnpm pm2
sudo apt install -y certbot python3-certbot-nginx
```

## 3. App

```bash
cd /var/www
sudo git clone https://github.com/developermalharrealty-hash/Malhar_realty_crm.git malhar-crm
sudo chown -R $USER:$USER malhar-crm && cd malhar-crm
cp .env.example .env.production
nano .env.production          # fill MONGODB_URI, ADMIN_*, APP_URL
# generate secrets:
echo "JWT_SECRET=$(openssl rand -hex 48)" >> .env.production
echo "ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env.production
chmod 600 .env.production

pnpm install --frozen-lockfile
pnpm build
mkdir -p logs
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup        # run the printed command so it restarts on reboot
curl http://127.0.0.1:3000/api/health   # → {"ok":true,"db":"up",...}
```

On first start the app creates database indexes, the starter catalog
(pipelines, sources, projects) and the administrator from `ADMIN_USERNAME` /
`ADMIN_PASSWORD`.

> Keep `ENCRYPTION_KEY` safe. It encrypts the Meta token and push keys stored in
> MongoDB; if it changes, reconnect Meta from Admin → Integrations.

## 4. Nginx + HTTPS

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/malhar-crm
sudo nano /etc/nginx/sites-available/malhar-crm   # set your domain
sudo ln -s /etc/nginx/sites-available/malhar-crm /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d crm.yourdomain.com
```

Point the domain's DNS **A record** to the VPS IP before running certbot.

## 5. Connect Meta Lead Ads

1. Sign in as admin → menu → **Integrations**.
2. Paste the Meta access token (System User / Page token with `leads_retrieval`,
   `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement`), the Page ID
   and the App Secret → **Save & connect**. The status turns **Connected**.
3. In **developers.facebook.com → App → Webhooks → Page**, paste the Callback URL
   and Verify token shown on the Integrations screen and subscribe to `leadgen`.
4. Use Meta's **Lead Ads Testing Tool** to send a test lead — it appears in the CRM
   within seconds. A background sync every 10 minutes recovers anything a webhook missed.

## 6. Updating

```bash
cd /var/www/malhar-crm
git pull
pnpm install --frozen-lockfile
pnpm build
pm2 reload malhar-crm
```

## 7. Backups

Atlas M10+ has automatic backups. On the free tier, schedule a dump:

```bash
# crontab -e   (daily 02:30)
30 2 * * * mongodump --uri="$MONGODB_URI" --db=malhar_crm --archive=/var/backups/malhar-$(date +\%F).gz --gzip
```

You can also download everything anytime from **Admin → Export data → All time**.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `/api/health` fails | Check `pm2 logs malhar-crm`; verify Atlas IP allow-list and `MONGODB_URI`. |
| Meta shows "Not subscribed" | Press **Subscribe webhook** on Integrations; confirm the token has `pages_manage_metadata`. |
| No Chrome notifications | Must be on https; allow notifications via the lock icon; toggle on in **Notifications**. |
| Locked out after failed logins | Wait 15 minutes (8 failed attempts per user/IP) or `pm2 restart malhar-crm`. |
