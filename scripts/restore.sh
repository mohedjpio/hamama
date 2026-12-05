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

# A dump carries the version that wrote it; an older pg_restore cannot read it.
# Refuse up front with the fix, not with a header error mid-restore.
DUMP_VERSION="$( { pg_restore --list "$DUMP" 2>/dev/null || true; } | sed -n 's/^;[[:space:]]*Dumped from database version:*[[:space:]]*\([0-9]*\)[.].*/\1/p' | head -1)"
CLIENT_MAJOR="$(pg_restore --version | sed -E 's/[^0-9]*([0-9]+)[.].*/\1/')"
if [ -z "$DUMP_VERSION" ]; then
  fail "pg_restore $CLIENT_MAJOR cannot read the header of $DUMP: it was written by a newer pg_dump, so install the postgresql-client that matches it"
fi
if [ "$CLIENT_MAJOR" -lt "$DUMP_VERSION" ]; then
  fail "pg_restore is version $CLIENT_MAJOR but the dump came from $DUMP_VERSION: install postgresql-client-$DUMP_VERSION"
fi

LIVE="${DATABASE_URL:-}"
[ "$TARGET" = "$LIVE" ] && fail 'target URL is the live DATABASE_URL; restore into a scratch database'

DBNAME="$(printf '%s' "$TARGET" | sed -E 's#\?.*$##; s#^.*/##')"
[ -n "$DBNAME" ] || fail 'could not read a database name out of the target URL'
ADMIN_URL="$(printf '%s' "$TARGET" | sed -E "s#/$DBNAME(\\?.*)?\$#/postgres\\1#")"

step "creating $DBNAME if it does not exist"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -tAc "SELECT 1 FROM pg_database WHERE datname='$DBNAME'" | grep -q 1 \
  || psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DBNAME\"" || fail "could not create $DBNAME"

step "restoring $DUMP into $DBNAME"
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "$TARGET" "$DUMP" \
  || fail 'pg_restore failed'

APP_ROLE="${APP_ROLE:-menusaas_app}"
if psql "$TARGET" -tAc "SELECT 1 FROM pg_roles WHERE rolname='$APP_ROLE'" | grep -q 1; then
  step "re-granting $APP_ROLE (the dump carries no privileges, by design)"
  psql "$TARGET" -v ON_ERROR_STOP=1 >/dev/null <<SQL || fail "granting $APP_ROLE failed"
DO \$\$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO $APP_ROLE', current_database());
END
\$\$;
GRANT USAGE ON SCHEMA public TO $APP_ROLE;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO $APP_ROLE;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO $APP_ROLE;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO $APP_ROLE;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO $APP_ROLE;
SQL
else
  step "app role $APP_ROLE is not in this cluster: skipping its grants"
fi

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
