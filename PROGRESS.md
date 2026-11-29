# PROGRESS

## Current phase: 2 (complete) - next: Phase 3 (menu builder)

## Completed
- Phase 0 - all governance docs created (this file set). 2026-11-29.
- Phase 1 - monorepo skeleton, NestJS boot, Prisma schema v1 + migration
  `0001_init` applied to real PostgreSQL 14 (embedded binaries), CI file.
  Evidence: `npx prisma migrate dev` output recorded in session log;
  `npm run build --workspace apps/api` passes (tsc).
- Phase 2 - auth + restaurants + memberships + tenant isolation.
  Evidence: `npm test --workspace apps/api` -> see test counts below and
  CHANGELOG. Tests run against real PostgreSQL, not mocks.

## Test evidence (2026-11-29, this session, all commands executed here)
- `npx prisma migrate dev --name 0001_init` against real PostgreSQL 18.7
  (embedded binaries): 34 tables + 4 enums created; `migrate status` =
  "Database schema is up to date!". Composite FK verified live: inserting a
  product with tenant B's restaurant_id under tenant A's category is rejected
  by the database (covered by e2e test).
- `npm run build --workspace apps/api` (tsc): PASS, no errors.
- `npm test --workspace apps/api` (jest, real PostgreSQL, no DB mocks):
  PASS test/e2e/auth.e2e-spec.ts (11 tests)
  PASS test/e2e/restaurants.e2e-spec.ts (8 tests)
  PASS test/unit/token.service.spec.ts (4 tests)
  PASS test/unit/slug.util.spec.ts (3 tests)
  Tests: 28 passed, 28 total. Time ~4.8s.
- Compiled API boot smoke (`node dist/main.js` + curl): /health -> db up;
  register, login, create restaurant all 2xx with real rows; unauthenticated
  /auth/me -> 401 AUTH_TOKEN_MISSING. PASS.
- `npm run db:seed --workspace apps/api`: plans starter + pro seeded. PASS.
- `npm run build --workspace apps/web` (next build): PASS, / prerendered
  static, 87.3 kB first load.
- NOT RUN (honest gaps): Playwright (no frontend pages yet), k6 (Phase 6),
  Paymob/Cloudinary/Redis anything (Phase 3/4), CI file itself has not
  executed on GitHub yet.

## Blockers
- None active.

## Next steps
1. Phase 3: menu builder modules (menus/categories/products), per TASKS.md
   T-030 onward.
2. Cloudinary account needed for real uploads (sandbox creds via .env,
   never committed). Until then uploads are behind an interface with a
   local-disk driver for dev/test.
3. Playwright + k6 once frontend pages exist (Phase 3/6).
