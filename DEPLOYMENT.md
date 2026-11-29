# DEPLOYMENT

## Environments
- local: embedded PostgreSQL via `npm run db:start`, API :3001, web :3000
- ci: GitHub Actions (.github/workflows/ci.yml), postgres:16 + redis:7 services, prisma migrate deploy, jest e2e, builds, Playwright chromium job
- staging/production: Docker images for apps/api and apps/web; managed
  PostgreSQL 14+; managed Redis (Phase 4); Cloudinary; Paymob live keys
  only in the platform secret store.

## Release steps (per environment)
1. `npm ci`
2. `npm run db:deploy --workspace apps/api` (prisma migrate deploy)
3. `npm run build`
4. start API, then web
5. smoke: GET /health, login with a seeded admin, one public menu fetch

## Secrets
Only via environment / secret manager. .env.example documents every key.
Paymob/Cloudinary live keys are never requested in chat and never committed.

## Backups (Phase 6, T-072)
Nightly pg_dump + point-in-time recovery on managed PG; one restore drill
documented before launch.

## Monitoring
- GET /health -> liveness (db up/down).
- GET /health/ready -> readiness for load balancers: DB + cache backend
  round-trip, and which cache backend is live (redis|memory).

## Backups (T-072)
Production: managed Postgres PITR + nightly pg_dump; restore drills quarterly.
The repo also carries a logical backup path for environments without
pg_dump: `node scripts/backup.mjs <DATABASE_URL> out.json` and
`node scripts/restore.mjs <DATABASE_URL> in.json` (run from apps/api; the
restore wipes the target's data first).

Drill executed 2026-11-29: backed up the dev database (34 tables), created a fresh
database, applied migrations (prisma migrate deploy), restored the backup,
and compared per-table row counts between source and restored copy:
34/34 tables matched, 0 mismatches.

## Environment variables
DATABASE_URL, REDIS_URL (optional; in-memory fallback), JWT_ACCESS_SECRET,
JWT_REFRESH_SECRET, PAYMOB_API_KEY/PUBLIC_KEY/HMAC_SECRET/INTEGRATION_ID,
PAYMOB_BASE_URL (override for sandbox/mock), CLOUDINARY_* (optional; local
disk driver otherwise), UPLOAD_DIR, API_PREFIX, PORT,
NEXT_PUBLIC_API_URL / NEXT_PUBLIC_API_ORIGIN (web; CSP connect-src).
