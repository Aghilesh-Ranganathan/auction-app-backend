#!/usr/bin/env bash
# Logical backup of the auction database. Usage: scripts/backup.sh [output-dir]
# Uses the compose container by default; set DATABASE_URL + USE_LOCAL_PG=1 to use a local pg_dump instead.
set -euo pipefail
OUT_DIR="${1:-backups}"
mkdir -p "$OUT_DIR"
FILE="$OUT_DIR/auction-$(date -u +%Y%m%dT%H%M%SZ).dump"
if [[ "${USE_LOCAL_PG:-0}" == "1" ]]; then
  pg_dump --format=custom --no-owner "${DATABASE_URL%%\?*}" > "$FILE"
else
  docker compose exec -T db pg_dump -U auction --format=custom --no-owner auction > "$FILE"
fi
echo "Backup written: $FILE"
# Keep the newest 14 backups.
ls -1t "$OUT_DIR"/auction-*.dump 2>/dev/null | tail -n +15 | xargs -r rm --
