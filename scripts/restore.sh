#!/usr/bin/env bash
# Restore a backup INTO A SCRATCH DATABASE (never over the live one). Usage: scripts/restore.sh backups/auction-XXXX.dump [dbname]
set -euo pipefail
FILE="${1:?backup file required}"
DB="${2:-auction_restore}"
docker compose exec -T db psql -U auction -d postgres -c "DROP DATABASE IF EXISTS \"$DB\"" -c "CREATE DATABASE \"$DB\""
docker compose exec -T db pg_restore -U auction --no-owner -d "$DB" < "$FILE"
echo "Restored into database: $DB (inspect it, then promote or copy data deliberately)"
