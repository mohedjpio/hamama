#!/usr/bin/env bash
# Restore a dump into a SCRATCH database and prove it works. It never restores
# over the live database: you pass the target URL explicitly, and the drill in
# docs/RESTORE_DRILL.md is the documented way to run it.
#
# Usage: scripts/restore.sh <dump-file> <scratch-database-url>
set -euo pipefail
step() { printf '[restore] %s\n' "$*"; }
fail() { printf '[restore] FAILED: %s\n' "$*" >&2; exit 1; }

DUMP="${1:-}"; TARGET="${2:-}"
[ -n "$DUMP" ] && [ -n "$TARGET" ] || fail 'usage: scripts/restore.sh <dump-file> <scratch-database-url>'
[ -f "$DUMP" ] || fail "dump not found: $DUMP"
command -v pg_restore >/dev/null || fail 'pg_restore not found (install postgresql-client)'
command -v psql >/dev/null || fail 'psql not found (install postgresql-client)'

LIVE="${DATABASE_URL:-}"
[ "$TARGET" = "$LIVE" ] && fail 'target URL is the live DATABASE_URL; restore into a scratch database'

DBNAME="$(printf '%s' "$TARGET" | sed -E 's#^[^/]+/+##; s#\?.*$##')"
[ -n "$DBNAME" ] || fail 'could not read a database name out of the target URL'
ADMIN_URL="$(printf '%s' "$TARGET" | sed -E "s#/$DBNAME(\\?.*)?\$#/postgres\\1#")"

step "creating $DBNAME if it does not exist"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -tAc "SELECT 1 FROM pg_database WHERE datname='$DBNAME'" | grep -q 1 \
  || psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DBNAME\"" || fail "could not create $DBNAME"

step "restoring $DUMP into $DBNAME"
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "$TARGET" "$DUMP" \
  || fail 'pg_restore failed'

step 'applying migrations that postdate the dump'
DATABASE_URL="$TARGET" npx prisma migrate deploy --schema apps/api/prisma/schema.prisma \
  || fail 'prisma migrate deploy failed'

step 'verifying real rows'
psql "$TARGET" -v ON_ERROR_STOP=1 -tAc "SELECT 'restaurants=' || count(*) FROM \"Restaurant\"" || fail 'query failed'
psql "$TARGET" -v ON_ERROR_STOP=1 -tAc "SELECT 'orders=' || count(*) FROM \"Order\"" || fail 'query failed'
psql "$TARGET" -v ON_ERROR_STOP=1 -tAc "SELECT 'users=' || count(*) FROM \"User\"" || fail 'query failed'
psql "$TARGET" -v ON_ERROR_STOP=1 -tAc "SELECT 'last_order=' || max(\"createdAt\") FROM \"Order\"" || fail 'query failed'

step 'next: rotate the app role password against the scratch DB (scripts/set-app-role-password.mjs),'
step 'point APP_DATABASE_URL at it, and boot the API against the scratch database to check RLS.'
step 'done'
