# DEPLOYMENT

## Environments
- local: embedded PostgreSQL via `npm run db:start`, API :3001, web :3000
- ci: GitHub Actions (.github/workflows/ci.yml), postgres:18 + redis:7 services, prisma migrate deploy, jest e2e, builds, Playwright chromium job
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

---

## Production release runbook (2026-11-29)

The user performs these steps; no agent can deploy for you.

### 1. Prerequisites (accounts you must own)
- Managed PostgreSQL 14+ (Supabase recommended). Use the pooled connection
  string (PgBouncer, transaction mode) for the API runtime and the direct
  string for migrations. Append `?connection_limit=10` for the runtime URL
  on a multi-core host.
- Managed Redis 7+ (Upstash or equivalent): required in production for the
  cache and rate limiting to be shared across instances.
- Cloudinary account for product images (the local disk driver is dev-only).
- Paymob LIVE keys after their launch review (sandbox keys until then).
- A container host for the API (Railway, Fly.io, Render, any Docker host)
  and Vercel for the web app.

### 2. Production environment checklist
Set these on the API host (every value from `.env.example`, production values):
- `NODE_ENV=production`
- `DATABASE_URL` = pooled Postgres URL (see 1)
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` = `openssl rand -hex 32` each,
  two DIFFERENT values, stored only in the host's secret store
- `BCRYPT_ROUNDS=10` (higher on multi-core if desired; each +1 doubles CPU)
- `CORS_ORIGINS` = your exact web origins, comma-separated
  (e.g. `https://yourapp.vercel.app`). REQUIRED in production; the API
  refuses cross-origin requests not on this list.
- `REDIS_URL` = managed Redis URL. Without it the API runs on per-process
  in-memory fallbacks (single instance only; not multi-instance safe).
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- `PAYMOB_API_KEY`, `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`,
  `PAYMOB_HMAC_SECRET`, `PAYMOB_INTEGRATION_ID` (live values)
- `PAYMOB_BASE_URL` unset (live API) unless Paymob support says otherwise
- Email: `RESEND_API_KEY` (free tier: 3,000/month, 100/day; verify YOUR
  domain in Resend or mail only reaches your own address), `MAIL_FROM`
  (sender on that domain), `WEB_BASE_URL` (https origin of the web app,
  used for links inside emails). Both are required in production: the API
  refuses to boot without RESEND_API_KEY and a non-placeholder MAIL_FROM.
- Optional: `PUBLIC_MENU_CACHE_TTL_MS`, `CACHE_MEMORY_MAX_ENTRIES`,
  `RATE_LIMIT_MEMORY_MAX_KEYS` (defaults are fine)

Set on Vercel (web):
- `NEXT_PUBLIC_API_URL=https://<your-api-host>/api/v1`
  (inlined at build time; changing it requires a redeploy)

### 3. Deploy steps
Database first:
1. `npx prisma migrate deploy --schema apps/api/prisma/schema.prisma`
   with the DIRECT (non-pooled) DATABASE_URL.
2. Seed plans (starter/pro) once, per `apps/api/prisma/seed.ts`.

API (Docker):
3. `docker build -f apps/api/Dockerfile -t menusaas-api .` from the repo root.
4. Run with the env above. The image runs as a non-root user and carries a
   HEALTHCHECK on `/api/v1/health`. Run at least 2 instances behind a load
   balancer; readiness endpoint is `/api/v1/health/ready` (checks DB and
   cache backend; reports which cache backend is live).

Web (Vercel):
5. Import the repo, set Root Directory = `apps/web`. `vercel.json` is
   committed. Framework: Next.js. Add `NEXT_PUBLIC_API_URL` env var.
6. Deploy. Note the deployment URL for `CORS_ORIGINS` on the API.

Paymob:
7. Point the Paymob webhook at `https://<api-host>/api/v1/billing/webhooks/paymob`
   (see the billing module for the exact route) with the live HMAC secret.

### 4. Staging validation (do this on staging before production)
1. `GET /api/v1/health` -> 200; `GET /api/v1/health/ready` -> 200,
   `cache: "redis"`.
2. Register a real user and confirm the verification email actually arrives
   (Resend must be configured and the domain verified). Then request a
   password reset and confirm that email too.
3. Create restaurant -> menu -> category -> product -> publish; fetch
   `GET /api/v1/public/menus/<slug>` unauthenticated (expect `cache: "miss"`
   then `"hit"`).
4. Upload a product image; confirm it lands in Cloudinary, not local disk.
5. Run one full checkout with a Paymob TEST card in staging; confirm the
   webhook flips the invoice to paid (amount check must match).
6. Security headers: `curl -sI https://<web>/` shows CSP, X-Frame-Options,
   nosniff, Referrer-Policy, Permissions-Policy (set in next.config).
7. CORS: a browser request from an origin NOT in CORS_ORIGINS must fail.
8. Rate limits: 61 rapid POSTs to the public events endpoint -> last is 429.
9. k6 smoke (from `load/`): 25 VUs 30s on the public menu, expect
   0% failures and p95 well under the 300 ms budget.
10. Check API logs for request IDs and no stack traces on 4xx.

### 5. Rollback
- Web: redeploy the previous Vercel deployment.
- API: run the previous image tag. Prisma migrations are additive; never
  run a destructive migration in the same release as a code change.

### Known limitations for launch
- Dependency audit is CLEAN as of 2026-11-29 (Nest 12.6.3, Next 16.4.6,
  Express 5, multer 2.5, `npm audit --omit=dev`: 0 vulnerabilities).
  Re-run `npm audit` at every release; advisories appear over time.
- Jest runs in ESM mode (Nest 12 ships ESM-only). The API itself is
  compiled to CJS and runs on Node >= 22.12 (require(esm)). Pin Node 22+.
- The mailer is wired for Resend (src/auth/mailer.service.ts): set
  RESEND_API_KEY and MAIL_FROM for real sends. Production refuses to boot
  without them; dev falls back to the log transport (envelope at info level,
  message body at debug). The remaining blocker is account-level: a verified
  sending domain in the owner's Resend account.
- Paymob live keys require their launch review; sandbox until approved.
- Single-box load numbers are in PERFORMANCE.md; re-measure on production
  hardware before announcing capacity.
