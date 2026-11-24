#!/usr/bin/env bash
# Regenerates docs/API.md from real requests against a scratch DB loaded with sample data.
# Requires the compose database (npm run db:up).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=auction_docs
export DATABASE_URL="postgresql://auction:auction@localhost:5434/${DB}?schema=public"
export NODE_ENV=test JWT_ACCESS_SECRET=docs-secret-docs-secret BCRYPT_ROUNDS=4 ENABLE_JOBS=false
export SEED_ADMIN_EMAIL=admin@example.com SEED_ADMIN_PASSWORD='Admin@12345' SEED_ADMIN_PHONE=+919999999999
export UPLOAD_DIR=.docs-uploads
trap 'rm -rf .docs-uploads' EXIT
docker compose exec -T db psql -U auction -d postgres -c "DROP DATABASE IF EXISTS ${DB}" -c "CREATE DATABASE ${DB}" >/dev/null
npx prisma migrate deploy >/dev/null
npx tsx prisma/seed.ts >/dev/null
npx tsx prisma/seed-sample.ts >/dev/null
npx tsx scripts/gen-api-docs.ts
docker compose exec -T db psql -U auction -d postgres -c "DROP DATABASE ${DB}" >/dev/null
