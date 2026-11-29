# DEPLOYMENT

## Environments
- local: embedded PostgreSQL via `npm run db:start`, API :3001, web :3000
- ci: GitHub Actions, postgres:14 service, `prisma migrate deploy`, tests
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
