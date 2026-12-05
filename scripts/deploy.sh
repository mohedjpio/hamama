#!/usr/bin/env bash
# Deploy: back up first, then migrate, then restart. Any failed step stops the
# deploy and says which one, with a non-zero exit.
#
#   ENV_FILE=.env.production scripts/deploy.sh
set -euo pipefail
step() { printf '[deploy %s] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
trap 'printf "[deploy] FAILED at line %s: %s\n" "$LINENO" "$BASH_COMMAND" >&2' ERR

cd "$(dirname "$0")/.."
ENV_FILE="${ENV_FILE:-.env.production}"
[ -f "$ENV_FILE" ] || { printf '[deploy] missing %s\n' "$ENV_FILE" >&2; exit 1; }
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE")
set -a; . "./$ENV_FILE"; set +a

step '1/5 backup (a failed backup stops the deploy)'
scripts/backup.sh || { printf '[deploy] backup failed: not deploying\n' >&2; exit 1; }

step '2/5 build images'
"${COMPOSE[@]}" build || exit 1

step '3/5 apply migrations (one-off container)'
"${COMPOSE[@]}" run --rm migrate || exit 1

step '4/5 restart api, web and caddy'
"${COMPOSE[@]}" up -d --remove-orphans api web caddy || exit 1

step '5/5 wait for readiness'
for i in $(seq 1 30); do
  if curl -fsS "https://${API_HOST}/api/v1/health/ready" >/dev/null 2>&1; then
    step "ready after ${i} tries"
    step 'done'
    exit 0
  fi
  sleep 2
done
printf '[deploy] API never became ready at https://%s/api/v1/health/ready\n' "$API_HOST" >&2
exit 1
