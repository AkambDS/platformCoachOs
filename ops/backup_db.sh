#!/usr/bin/env bash
# CoachOS — dump the database the app ACTUALLY uses (RDS in prod) to a local file.
#
#   ops/backup_db.sh            # prod (on EC2)   — also: make backup
#   ops/backup_db.sh local      # local docker compose stack
#
# Why this exists: the old `make backup` ran pg_dump inside the `db` container, but prod's
# DATABASE_URL points at AWS RDS, so that container is empty: the "backup" held no data.
#
# How it works:
#   * reads DATABASE_URL from the running backend container (the same setting the app uses);
#   * asks the database for its Postgres major version and runs pg_dump from the matching
#     official postgres:<version>-alpine image (pg_dump must not be older than the server);
#   * that throwaway container shares the backend's network, so it reaches whatever the
#     backend reaches (RDS in prod, the `db` service locally);
#   * the password is passed as PGPASSWORD (environment), never as a command-line argument,
#     and is never printed.
# Output: backups/coachos_<env>_<UTC time>.dump (pg_dump custom format, compressed), mode 600.
# The newest KEEP (default 7) are kept. The file is checked with pg_restore --list.
#
# Restore (DESTRUCTIVE: overwrites the target database; never run it against prod casually):
#   docker run --rm -i -e PGPASSWORD=... postgres:<ver>-alpine \
#     pg_restore --clean --if-exists --no-owner -h <host> -U <user> -d <db> < backups/<file>.dump
#
# This is a second copy next to RDS's own automated backups and snapshots, not a replacement.
# The file is on the same server, so copy important ones off the server (e.g. scp to your Mac).
set -euo pipefail

ENV="${1:-prod}"
KEEP="${KEEP:-7}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [ "$ENV" = "prod" ]; then DC="docker compose -f docker-compose.prod.yml"; BACKEND=backend
else DC="docker compose"; BACKEND=api; fi

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
die()   { red "STOP: $*"; exit 1; }

CID="$($DC ps -q "$BACKEND" 2>/dev/null | head -1)"
[ -n "$CID" ] || die "the $BACKEND container isn't running"

# host|port|user|dbname|major_version from the backend's own settings; password separately
INFO="$($DC exec -T "$BACKEND" python - 2>/dev/null <<'PY'
import os, django
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.production")
django.setup()
from django.db import connection
s = connection.settings_dict
connection.ensure_connection()
print("|".join([s["HOST"], str(s["PORT"] or 5432), s["USER"], s["NAME"], str(connection.pg_version // 10000)]))
PY
)" || die "couldn't read the database settings from the $BACKEND container"
INFO="$(echo "$INFO" | tail -1)"
IFS='|' read -r HOST PORT USER DBNAME PGVER <<< "$INFO"
[ -n "$HOST" ] && [ -n "$PGVER" ] || die "couldn't read the database settings (got: '$INFO')"
PGPASSWORD="$($DC exec -T "$BACKEND" python -c "
import os, django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.production')
django.setup()
from django.db import connection
print(connection.settings_dict['PASSWORD'])" 2>/dev/null | tail -1)"
export PGPASSWORD

mkdir -p backups && chmod 700 backups
OUT="backups/coachos_${ENV}_$(date -u +%Y%m%d_%H%M%S).dump"
echo "Dumping $DBNAME on $HOST (Postgres $PGVER) → $OUT"

umask 077
docker run --rm -i --network "container:$CID" -e PGPASSWORD "postgres:${PGVER}-alpine" \
  pg_dump -h "$HOST" -p "$PORT" -U "$USER" -d "$DBNAME" -Fc --no-owner > "$OUT" \
  || { rm -f "$OUT"; die "pg_dump failed. Nothing was saved."; }

# Check it's a readable dump with real tables in it
TABLES="$(docker run --rm -i "postgres:${PGVER}-alpine" pg_restore --list < "$OUT" | grep -c ' TABLE DATA ' || true)"
[ "${TABLES:-0}" -gt 0 ] || { red "the dump has no table data. Kept for inspection: $OUT"; exit 1; }
green "Backup saved: $OUT ($(du -h "$OUT" | cut -f1), $TABLES tables with data)"

# Keep the newest $KEEP for this env
ls -1t backups/coachos_"${ENV}"_*.dump 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  rm -f "$old" && echo "  removed old backup $old"
done
