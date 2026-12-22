#!/usr/bin/env bash
# Idempotent deployment on the VPS. Called by GitHub Actions on every push to main,
# and safe to run manually:  cd /opt/apps/jayesh-malharrealty && ./deploy/vps-deploy.sh
set -euo pipefail

APP_DIR="/opt/apps/jayesh-malharrealty"
cd "$APP_DIR"

echo "==> Checking environment"
if [ ! -f .env.production ]; then
  echo "ERROR: .env.production is missing in $APP_DIR" >&2
  exit 1
fi
docker network inspect proxy >/dev/null 2>&1 || docker network create proxy

echo "==> Fetching latest code"
git fetch --quiet origin main
if [ -n "${GITHUB_SHA:-}" ] && git cat-file -e "${GITHUB_SHA}^{commit}" 2>/dev/null; then
  git checkout --quiet "$GITHUB_SHA"
else
  git checkout --quiet main
  git reset --hard --quiet origin/main
fi

echo "==> Building app image"
docker compose build crm

echo "==> Starting stack"
docker compose up -d --remove-orphans

echo "==> Waiting for health"
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{.State.Health.Status}}' jayesh-malharrealty 2>/dev/null || true)"
  if [ "$status" = "healthy" ]; then
    echo "    healthy after ${i} checks"
    break
  fi
  if [ "$status" = "unhealthy" ]; then
    echo "ERROR: container is unhealthy" >&2
    docker compose logs --tail=60 crm >&2
    exit 1
  fi
  sleep 3
done

if [ "$(docker inspect --format '{{.State.Health.Status}}' jayesh-malharrealty 2>/dev/null || true)" != "healthy" ]; then
  echo "ERROR: health check timed out" >&2
  docker compose logs --tail=60 crm >&2
  exit 1
fi

echo "==> Verifying /api/health"
docker compose exec -T crm node -e "fetch('http://127.0.0.1:3000/api/health').then(async r=>{const t=await r.text();console.log(t);process.exit(r.ok?0:1)}).catch(e=>{console.error(e);process.exit(1)})"

docker image prune -f >/dev/null
echo "==> Deploy complete: $(git rev-parse --short HEAD)"
docker compose ps
