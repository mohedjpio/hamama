# CI

What a CI run needs, and what each suite actually runs. Written because the
API suite cannot finish on a small dev box: it is killed by the memory limit
before the last suites run, so its green state has to come from CI rather than
from a local run.

## What the runner must provide

| Need | Value |
| --- | --- |
| Node | `>= 20` (`engines` in `package.json`). The last local runs were on v22.23.5. |
| PostgreSQL | 14 or newer, the real engine, one database per run. No in-memory substitute: tenant composite FKs, RLS and transaction behaviour only exist on Postgres. |
| Redis | Optional. `apps/api/test/jest-global-setup.ts` starts `redis-memory-server` when `REDIS_URL` is unset; a Redis service is only needed if you want one shared instance. |
| Memory | At least 4 GB free for the API suite. 2 GB is not enough (see "Memory" below). |
| Browsers | `npx playwright install --with-deps chromium` before the web suite. |

## Database

Both suites use one database. Two URLs point at it:

```
DATABASE_URL=postgresql://postgres:postgres@HOST:5432/menusaas_test
APP_DATABASE_URL=postgresql://menusaas_app:menusaas_app@HOST:5432/menusaas_test
```

`DATABASE_URL` is the superuser connection: migrations, seeds and the test
helpers use it. `APP_DATABASE_URL` is the RLS role (`menusaas_app`,
`NOBYPASSRLS`) that the API under test connects as, so the tenant-isolation
specs exercise the real grants instead of a superuser that bypasses them.

Run the migrations before the first suite. The role is created by
`apps/api/prisma/migrations/20261129210000_rls_tenant_isolation`, so applying
the migrations is what provisions it:

```
cd apps/api && npx prisma migrate deploy      # with DATABASE_URL set
```

Both URLs must name the same database. The web suite refuses to start when
`DATABASE_URL` is unset, and its helper scripts refuse to run when the database
the API was started with differs from the one the specs read
(`apps/web/e2e/db-env.ts`, marker file `/tmp/pw-api-db`).

## API suite (jest + supertest, real Postgres)

```
cd apps/api
NODE_OPTIONS="--experimental-vm-modules --max-old-space-size=4096" \
  npx jest --runInBand test/e2e
```

Expected: **58 spec files**. The test-case total is **not established yet**:
the run has never reached the end on a dev box, so the first CI run prints it
and that number belongs here. As a static count, `grep -c '^\s*\(it\|test\)('`
over `apps/api/test/e2e/*.e2e-spec.ts` gives 362 cases.

The unit suite does complete locally (121 tests) and is separate:

```
cd apps/api && npm run test:unit
```

Note that `npm test` at the repo root is not the e2e suite: it runs jest with
a `testRegex` that matches both `*.spec.ts` and `*.e2e-spec.ts`, so unit and
e2e share one process. That is the combination that runs out of memory on a
small box; run `test:unit` and `test:e2e` separately.

### Memory

Measured on a 2 GB box (the only box available when this was written):

- default heap: jest aborts with "JavaScript heap out of memory" (exit 134)
  after roughly 20 suites;
- `--max-old-space-size=4096`: gets further (27 suites) and is then SIGKILLed
  by the OOM killer, because the limit that stops it is the machine, not the
  heap setting.

So CI needs at least 4 GB free and should pass `--max-old-space-size=4096`. If
the runner has less, shard the run (`--shard=1/2`) rather than raising the
number: raising it above the machine's memory only changes which way the run
dies.

## Web suite (Playwright, real browser + real API + real Postgres)

Build both apps first. The suite does not build anything; it starts what is
already on disk.

```
npm run build --workspace apps/api      # apps/api/dist/main.js
npm run build --workspace apps/web      # apps/web/.next

cd apps/web
DATABASE_URL=postgresql://postgres:postgres@HOST:5432/menusaas_test \
  npx playwright test
```

Expected: **152 tests**, 11 of them skipped by design, about **10 minutes** on
one worker (`workers: 1` in `apps/web/playwright.config.ts`).

`apps/web/e2e/global-setup.ts` starts everything the run needs: the API on
port 3001 from `apps/api/dist/main.js`, `next start` on port 3100, and a mock
Paymob on port 4199 that serves the intention API and a hosted-checkout page
with pay/fail links. Paymob is mocked in every environment, including CI; no
live payment credentials are used or needed. The only external service is
Postgres.

Because the API is started from `dist/`, a route that exists only in `src/`
returns 404 to the web suite until `npm run build --workspace apps/api` runs
again. That has produced false failures before.

## Left out of both suites

- A live Cloudinary upload: needs real credentials, so it stays a manual check.
- RLS behaviour against the production role grants: the `rls` and
  `rls-coverage` specs cover the test role and the table coverage, not the
  grants on a deployed database. That check belongs to the deploy runbook.
