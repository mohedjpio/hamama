#!/usr/bin/env bash
# Nightly logical backup: pg_dump (custom format, compressed) -> Cloudflare R2
# (S3 API) -> retention on the box and in the bucket. Any failure exits non-zero,
# so a cron wrapper can alert on it:
#   0 3 * * * cd /opt/menusaas && set -a && . ./.env.production && set +a && scripts/backup.sh >>/var/log/menusaas-backup.log 2>&1 || <alert>
#
# cron starts a bare shell: nothing from your login session, no .env, no PATH
# additions. The line above therefore sources .env.production itself, which is
# where DATABASE_URL and the R2 keys live. Without that it fails at 03:00 every
# night with "DATABASE_URL is required" and never takes a backup.
#
# Required: DATABASE_URL, R2_BUCKET, R2_ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
# Optional: BACKUP_DIR (default /var/backups/menusaas), BACKUP_RETENTION_DAYS (14), R2_PREFIX (db)
set -euo pipefail
step() { printf '[backup %s] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
fail() { printf '[backup %s] FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

: "${DATABASE_URL:?DATABASE_URL is required (the owner/migration connection, not the app role)}"
: "${R2_BUCKET:?R2_BUCKET is required}"
: "${R2_ENDPOINT:?R2_ENDPOINT is required, e.g. https://<account-id>.r2.cloudflarestorage.com}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is required (R2 access key id)}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is required (R2 secret access key)}"
command -v pg_dump >/dev/null || fail 'pg_dump not found (install postgresql-client)'
command -v psql >/dev/null || fail 'psql not found (install postgresql-client)'
command -v aws >/dev/null || fail 'aws CLI not found (it talks to the R2 S3 API)'

# pg_dump refuses a server newer than itself, and that refusal must land here
# with a clear message rather than halfway through an unattended run.
CLIENT_MAJOR="$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+)[.].*/\1/')"
SERVER_MAJOR="$(psql "$DATABASE_URL" -tAc "select current_setting('server_version_num')::int / 10000" 2>/dev/null || true)"
[ -n "$SERVER_MAJOR" ] || fail 'cannot read the server version from DATABASE_URL'
[ "$CLIENT_MAJOR" -ge "$SERVER_MAJOR" ] || fail "pg_dump is version $CLIENT_MAJOR but the server is $SERVER_MAJOR: install postgresql-client-$SERVER_MAJOR (a newer client dumps older servers fine, never the reverse)"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/menusaas}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
PREFIX="${R2_PREFIX:-db}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NAME="menusaas-$STAMP.dump"
FILE="$BACKUP_DIR/$NAME"
mkdir -p "$BACKUP_DIR"

step "dumping to $FILE"
pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="$FILE" "$DATABASE_URL" \
  || fail 'pg_dump failed'
[ -s "$FILE" ] || fail "dump is empty: $FILE"
step "dump size: $(du -h "$FILE" | cut -f1)"

step "uploading s3://$R2_BUCKET/$PREFIX/$NAME"
aws --endpoint-url "$R2_ENDPOINT" s3 cp "$FILE" "s3://$R2_BUCKET/$PREFIX/$NAME" --only-show-errors \
  || fail 'upload to R2 failed'
aws --endpoint-url "$R2_ENDPOINT" s3 ls "s3://$R2_BUCKET/$PREFIX/$NAME" | grep -q "$NAME" \
  || fail "object not visible in R2 after upload: $NAME"

step "local retention: keeping $RETENTION_DAYS days in $BACKUP_DIR"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'menusaas-*.dump' -mtime +"$RETENTION_DAYS" -print -delete \
  | sed 's/^/[backup] deleted /'

step "remote retention: keeping $RETENTION_DAYS days in s3://$R2_BUCKET/$PREFIX/"
CUTOFF="$(date -u -d "-$RETENTION_DAYS days" +%s)"
aws --endpoint-url "$R2_ENDPOINT" s3 ls "s3://$R2_BUCKET/$PREFIX/" | while read -r d t _ rest; do
  [ -n "${rest:-}" ] || continue
  ts="$(date -u -d "$d $t" +%s 2>/dev/null)" || continue
  if [ "$ts" -lt "$CUTOFF" ]; then
    aws --endpoint-url "$R2_ENDPOINT" s3 rm "s3://$R2_BUCKET/$PREFIX/$rest" --only-show-errors \
      || fail "could not delete old backup s3://$R2_BUCKET/$PREFIX/$rest"
    printf '[backup] deleted s3://%s/%s/%s\n' "$R2_BUCKET" "$PREFIX" "$rest"
  fi
done

step "done: $NAME"
