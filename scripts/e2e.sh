#!/usr/bin/env bash
# Full-flow end-to-end run: fresh DB -> migrate -> seed -> build -> TWO real server processes -> scripted flow.
# Requires the compose database (npm run db:up). Takes ~1-2 minutes (waits for the real cron tick).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=auction_e2e
export DATABASE_URL="postgresql://auction:auction@localhost:5434/${DB}?schema=public"
export JWT_ACCESS_SECRET=e2e-secret-e2e-secret BCRYPT_ROUNDS=4 NODE_ENV=production ENABLE_JOBS=true
export SEED_ADMIN_EMAIL=admin@e2e.dev SEED_ADMIN_PASSWORD='E2ePassw0rd!' SEED_ADMIN_PHONE=+919000000000
export UPLOAD_DIR=.e2e-uploads PUBLIC_BASE_URL=http://localhost:3201
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; done; rm -rf .e2e-uploads; }
trap cleanup EXIT

docker compose exec -T db psql -U auction -d postgres -c "DROP DATABASE IF EXISTS ${DB}" -c "CREATE DATABASE ${DB}" >/dev/null
npx prisma migrate deploy >/dev/null
npx prisma db seed >/dev/null
rm -rf dist && npm run build >/dev/null          # also proves the production build works

PORT=3201 node dist/src/server.js >/tmp/e2e-a.log 2>&1 & PIDS+=($!)
PORT=3202 node dist/src/server.js >/tmp/e2e-b.log 2>&1 & PIDS+=($!)
for port in 3201 3202; do
  for _ in $(seq 1 40); do curl -fs "localhost:${port}/api/v1/health" >/dev/null && break; sleep 0.5; done
  curl -fs "localhost:${port}/api/v1/health" >/dev/null || { echo "server on ${port} failed to start"; tail /tmp/e2e-*.log; exit 1; }
done
echo "two servers up (3201, 3202); running flow..."
E2E_A=http://localhost:3201 E2E_B=http://localhost:3202 npx tsx scripts/e2e.ts
