# DECISIONS LOG

- D-001 (2026-11-29) Virtual team executed as structured phases by the
  available agent(s). The spec asks for independent specialized agents; the
  current environment provides one workspace, so roles are applied as
  separate review passes (author pass, then security review pass, then QA
  pass) rather than fake parallel agents. No report may claim otherwise.
- D-002 Modular monolith, not microservices. One deployable NestJS API.
- D-003 Shared database, shared schema multi-tenancy with restaurant_id +
  composite FKs. Never one database per restaurant (spec section 10).
- D-004 ORM: Prisma 5 with PostgreSQL. Migrations are versioned SQL under
  apps/api/prisma/migrations.
- D-005 Auth: JWT access (15m, HS256 via env secret) + rotating refresh
  tokens (30d) stored as SHA-256 hashes, session families, reuse detection.
  RS256 key rotation is a Phase 6 hardening item.
- D-006 Dev/test database: embedded PostgreSQL 14 binaries (zonky) started by
  scripts/db-start.mjs, because the build sandbox has no docker/systemd.
  CI uses a postgres:14 service container. Production: managed PostgreSQL.
- D-007 Password hashing: bcryptjs (pure JS, cost 10) to avoid native builds
  in restricted environments. Argon2 evaluation is a Phase 6 item.
- D-008 Money: NUMERIC(12,2). Currency per restaurant, default EGP.
- D-009 IDs: UUID v4 everywhere; no sequential ids exposed.
- D-010 Images: Cloudinary in production; a StorageDriver interface with a
  local-disk driver keeps dev/test working without credentials (Phase 3).
- D-011 Slugs: restaurant public slugs are unique, URL-safe, lowercased,
  reserved-word filtered (www, api, admin, app, m, menu, support).

- D-012 (2026-11-29) Publishing is exclusive per restaurant: publishing one
  menu unpublishes the others in the same transaction, so the public menu at
  /m/[slug] is always unambiguous.
- D-013 (2026-11-29) Arabic-first slugs: restaurant names are transliterated
  (Arabic->latin map) with a random `restaurant-xxxxxx` fallback and a
  reserved-word escape (`admin` -> `admin-shop`). Found by Playwright smoke
  test when an Arabic-only name produced an empty slug.
- D-014 (2026-11-29) Public menu cache: in-process per-slug cache (5 min
  TTL) with targeted invalidation on every builder mutation. Redis swap is
  Phase 4 (T-054) behind the same CacheService interface.

- D-015 (2026-11-29) Subscription state lives in Postgres, enforcement in a guard:
  the DB is the single source of truth for status/limits; an hourly sweep
  handles expiry. Webhooks never trust the client: activation requires
  HMAC + amount/currency/reference match, and every processed event is
  recorded for idempotency (replays are no-ops).
- D-016 (2026-11-29) Redis everywhere optional: CacheService and RateLimitService
  use ioredis when REDIS_URL is set and fall back to in-memory otherwise,
  keeping local dev dependency-free while production gets multi-instance
  safety. Tests run against a real Redis (redis-memory-server) so the Redis
  code path is the one exercised in CI.
- D-017 (2026-11-29) Rate limit keying: auth endpoints are limited per IP+email
  (10 attempts / 10 min) so one attacker cannot lock out a victim email
  from a single IP without also being blocked themselves.

- D-018 (2026-11-29) Platform admin v1 authorizes on PlatformAdmin existence only;
  the PlatformRole/PlatformPermission tables are migrated and seeded in tests
  (superadmin) but not yet checked per-endpoint. Granular permission checks
  land when a second admin role is actually needed.
- D-019 (2026-11-29) Analytics uses raw events + idempotent daily rollups instead of
  live counters: rollupDay() can backfill or recompute any day from the raw
  MenuEvent rows, so bugs in aggregation are repairable. visitorKey is an
  opaque daily-rotating client key, never an identity.

- D-020 (2026-11-29) Coupons redeem at checkout, not at payment: the unique
  (couponId, restaurantId) constraint makes repeat redemption impossible,
  and the webhook amount check verifies Paymob charged the discounted
  invoice. A failed payment does not return the redemption (MVP trade-off,
  documented for support).
- D-021 (2026-11-29) Admin authorization is per-endpoint permissions on the admin's
  PlatformRole (restaurants.read/suspend, users.read, audit.read,
  coupons.manage), enforced in PlatformAdminGuard via @AdminPermission
  metadata. Replaces the v1 existence-only check (D-018).

- D-022 (2026-11-29) Remaining dependency advisories are accepted with mitigations
  (SECURITY.md) instead of forcing npm overrides: @nestjs/platform-express
  pins multer exactly, overrides produced an invalid tree, and the fix path
  is the Nest 10->12 / Next 14->16 upgrade project.

## D-023: Nest 12 / Next 16 upgrade and ESM test runtime (2026-11-29)
The final dependency findings were only fixable by major upgrades, so we
upgraded: Nest 12 (Express 5, ESM-only packages) and Next 16 (React 19).
The API still compiles to CJS and runs on Node 22.12+ via require(esm);
Jest runs in ESM mode because transpiling import.meta to CJS is impossible.
Alternative considered: stay on Nest 10 / Next 14 and document acceptances -
rejected, since the whole point of the release gate was a clean audit.
