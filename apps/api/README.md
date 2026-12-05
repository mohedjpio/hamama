# apps/api

The NestJS API. One process, one database, no microservices.

## What belongs here

- `src/<domain>/` one folder per domain: `orders`, `shifts`, `tables`,
  `menus`, `discounts`, `analytics`, `billing`, `admin`, `printing`, and so on.
  A domain folder holds its controller, its service, its DTOs and its module.
- `prisma/schema.prisma` and `prisma/migrations/`. The schema is the source of
  truth for the database; `docs/DATABASE_SCHEMA.md` explains the intent.
- `test/unit` (pure logic, no database) and `test/e2e` (real PostgreSQL, the
  whole app booted).

## What does not belong here

- Anything that only exists to take a screenshot or record a video.
- SQL that is not a migration.
- A second copy of a pricing rule. If a total is computed in two places, that
  is a bug to fix, not a pattern to follow.

## Running it

```
npm run db:start          # embedded PostgreSQL on 5433
npm run dev:api           # watch mode on 3001
npm test                  # unit + e2e (needs the database running)
```

Tests connect as two roles: `DATABASE_URL` (owner, for fixtures and catalog
reads) and `APP_DATABASE_URL` (the RLS-constrained app role, what the API
itself uses). `test/setup-env.ts` has the defaults.
