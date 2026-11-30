#!/usr/bin/env bash
# Load-bench harness. Boots embedded Postgres + the API in production mode
# (RLS app role, TRUST_PROXY=1, in-memory cache) and runs one k6 scenario.
# Everything runs inside a single shell call: the sandbox kills background
# processes as soon as the call returns.
#
#   ./load/bench/run.sh setup                      # migrate, seed plans, fixture
#   TAG=menu SLUG=... ./load/bench/run.sh bench menu.js
#   PG_CONN_LIMIT=10 TAG=x ./load/bench/run.sh bench orders.js   # pool diagnostic
#   ./load/bench/run.sh ratelimit                  # single-IP order limit check
set -uo pipefail
ROOT="${ROOT:-$HOME/restaurant-menu-saas}"
cd "$ROOT" || exit 1
export DATABASE_URL="postgresql://postgres:postgres@localhost:5433/menusaas"
export PGPASSWORD=postgres

[ -f /tmp/load.env ] && . /tmp/load.env
if [ -z "${APP_PW:-}" ]; then
  APP_PW="LoadApp$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
  echo "APP_PW=$APP_PW" > /tmp/load.env
fi
APP_URL="postgresql://menusaas_app:${APP_PW}@localhost:5433/menusaas"
[ -n "${PG_CONN_LIMIT:-}" ] && APP_URL="${APP_URL}?connection_limit=${PG_CONN_LIMIT}"

psqlq() { psql -h 127.0.0.1 -p 5433 -U postgres -d menusaas -Atc "$1"; }

# The bench rotates the RLS role password (production boot refuses the migration
# default). Put the default back on exit so jest/e2e can authenticate again.
restore_role() { psqlq "ALTER ROLE menusaas_app WITH PASSWORD 'menusaas_app'" > /dev/null 2>&1; }
trap restore_role EXIT

start_pg() {
  rm -f .embedded-postgres/data/postmaster.pid /tmp/.s.PGSQL.5433*
  node scripts/db-start.mjs > /tmp/db.log 2>&1 &
  for _ in $(seq 1 60); do
    pg_isready -h 127.0.0.1 -p 5433 -q && return 0
    sleep 0.5
  done
  echo "PG FAILED"; tail -5 /tmp/db.log; return 1
}

start_api() {
  (
    cd apps/api || exit 1
    NODE_ENV=production API_PORT=3001 \
      APP_DATABASE_URL="$APP_URL" TRUST_PROXY=1 \
      CORS_ORIGINS="http://localhost:3100" WEB_BASE_URL="http://localhost:3100" \
      JWT_ACCESS_SECRET="load-access-secret-0123456789abcdef0123456789abcdef" \
      JWT_REFRESH_SECRET="load-refresh-secret-0123456789abcdef0123456789abcdef" \
      UPLOAD_DIR=./uploads BCRYPT_ROUNDS=10 \
      PUBLIC_MENU_CACHE_TTL_MS="${PUBLIC_MENU_CACHE_TTL_MS:-300000}" \
      REDIS_URL="${REDIS_URL:-}" \
      node dist/main.js > /tmp/api.log 2>&1 &
  )
  for _ in $(seq 1 80); do
    if curl -sf -m 2 http://127.0.0.1:3001/api/v1/health/ready > /tmp/health.json 2>/dev/null; then
      return 0
    fi
    sleep 0.5
  done
  echo "API FAILED"; tail -20 /tmp/api.log; return 1
}

start_pg || exit 1
APP_ROLE_PASSWORD="$APP_PW" node scripts/set-app-role-password.mjs > /dev/null || { echo "role password failed"; exit 1; }

case "${1:-}" in
  setup)
    ( cd apps/api && ../../node_modules/.bin/prisma migrate deploy 2>&1 | tail -3 )
    ( cd apps/api && npm run db:seed 2>&1 | tail -3 )
    start_api || exit 1
    cat /tmp/health.json; echo
    node load/bench/fixture.mjs
    ;;
  bench)
    SCRIPT="${2:?script}"
    if [ -n "${PRE_QUERY:-}" ]; then
      echo "--- pre-run DB reset ---"
      psqlq "$PRE_QUERY"
    fi
    start_api || exit 1
    cat /tmp/health.json; echo
    if [ -n "${LOGIN_EMAIL:-}" ]; then
      TOKEN=$(curl -s -m 5 -X POST http://127.0.0.1:3001/api/v1/auth/login \
        -H 'content-type: application/json' \
        -d "{\"email\":\"$LOGIN_EMAIL\",\"password\":\"$LOGIN_PASS\"}" | jq -r .accessToken)
      export TOKEN
      echo "token refreshed: ${TOKEN:0:12}..."
    fi
    if [ -n "${POOL_SAMPLE:-}" ]; then
      rm -f "/tmp/pool-${TAG:-run}.txt"
      (
        for _ in $(seq 1 400); do
          psqlq "select count(*) from pg_stat_activity where usename='menusaas_app'" \
            >> "/tmp/pool-${TAG:-run}.txt" 2>/dev/null
          sleep 0.2
        done
      ) &
      POOLPID=$!
    fi
    mpstat 1 300 > "/tmp/mpstat-${TAG:-run}.txt" 2>&1 &
    MP=$!
    pidstat -u 1 300 > "/tmp/pidstat-${TAG:-run}.txt" 2>&1 &
    PS=$!
    ~/bin/k6 run --no-color "load/bench/$SCRIPT"
    kill "$MP" "$PS" 2>/dev/null
    [ -n "${POOLPID:-}" ] && kill "$POOLPID" 2>/dev/null
    if [ -s "/tmp/pool-${TAG:-run}.txt" ]; then
      echo "--- peak menusaas_app DB connections observed: $(sort -n "/tmp/pool-${TAG:-run}.txt" | tail -1) ---"
    fi
    if [ -n "${POST_QUERY:-}" ]; then
      echo "--- post-run DB check ---"
      psqlq "$POST_QUERY"
    fi
    echo "--- per-process CPU (average over the run) ---"
    sed -n '/^Average/,$p' "/tmp/pidstat-${TAG:-run}.txt" | grep -E "k6|node|postgres" | head -8
    ;;
  ratelimit)
    start_api || exit 1
    SLUG=$(jq -r .slug /tmp/load-fixture.json)
    PRODUCT=$(jq -r .productId /tmp/load-fixture.json)
    STAMP=$(date +%s | tail -c 7)
    for i in $(seq 1 9); do
      PH="011${STAMP}$(printf '%02d' "$i")"
      code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -X POST \
        "http://127.0.0.1:3001/api/v1/public/menus/$SLUG/orders" \
        -H 'content-type: application/json' \
        -d "{\"type\":\"PICKUP\",\"customerName\":\"RL $i\",\"customerPhone\":\"$PH\",\"items\":[{\"productId\":\"$PRODUCT\",\"quantity\":1}]}")
      echo "same-IP, same-phone order $i -> $code"
    done
    ;;
  *)
    echo "usage: run.sh setup | bench <script.js> | ratelimit"; exit 2 ;;
esac
