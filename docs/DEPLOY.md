# Deploy checklist

Verified end-to-end in the repo sandbox on 2026-11-30 (fresh Postgres, all
migrations from scratch, production-mode boot, smoke test) — see "Verified
flow" below. Docker artifacts are statically authored; `docker compose up`
itself is NOT verified live (no docker in the sandbox).

## 1. Environment

Copy `.env.example` to `.env` and fill it. At boot the API validates the
whole environment and refuses to start with a single message listing EVERY
problem (missing/short/placeholder secrets, missing production vars).
Optional integrations (Paymob, Twilio, Resend, Cloudinary, Redis) are never
required: leave them empty and the feature turns off, the app still boots.

Required in production (boot fails without them):
- `DATABASE_URL` — owner/migration connection (can create roles, run DDL)
- `APP_DATABASE_URL` — runtime connection for the RLS app role
  `menusaas_app` (non-superuser, NO BYPASSRLS). Must differ from
  `DATABASE_URL`, and must not carry the migration default password.
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` — two different
  `openssl rand -hex 32` values, not the .env.example placeholders
- `CORS_ORIGINS` — comma-separated web origins (no reflect-any in prod)
- `WEB_BASE_URL` — public web origin (email links, Paymob return URL)

Recommended: `TRUST_PROXY=1` behind one load balancer hop (rate limits and
auth audit logs then see real client IPs).

## 2. Database bring-up (once per environment)

```
DATABASE_URL=postgresql://<owner>@<host>:5432/<db> \
  npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
DATABASE_URL=... APP_ROLE_PASSWORD=<openssl rand -hex 16> \
  node scripts/set-app-role-password.mjs
DATABASE_URL=... npm run db:seed --workspace apps/api   # plan rows only, no demo data
```

`migrate deploy` creates the `menusaas_app` role with a throwaway default
password; `set-app-role-password.mjs` rotates it. Put the new password in
`APP_DATABASE_URL`. The seed inserts the starter/pro plan rows only — no
demo restaurant, no demo users.

## 3. Run

- API: `node apps/api/dist/main.js` (after `npm run build --workspace apps/api`;
  the build's `prebuild` hook runs `prisma generate` automatically, so a clean
  checkout builds with no extra step)
- Web: `npm run start --workspace apps/web` (after building with the right
  `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_API_ORIGIN` — they are baked at build time)
- Docker: `docker compose up --build -d` (reference stack in docker-compose.yml;
  the `migrate` service runs step 2 automatically)

## 4. Verify

```
BASE_URL=http://127.0.0.1:3001 node scripts/smoke.mjs
```

Checks health, readiness, register, login, restaurant, menu, publish,
public menu, and a real order. Prints SMOKE OK at the end.

Health endpoints for the load balancer: `GET /api/v1/health` (liveness),
`GET /api/v1/health/ready` (DB + cache round-trips).

## 5. Third-party keys

See docs/KEYS.md. Each integration turns on only with its complete key set;
until then it is safely off.

## Verified flow (executed in the sandbox, 2026-11-30)

Fresh embedded Postgres (database `menusaas_prod`), then:
- `prisma migrate deploy` → "All migrations have been successfully applied"
  (11 migrations incl. RLS; the RLS migration resolves the database name at
  apply time)
- `set-app-role-password.mjs` → rotated
- `db:seed` → "seeded plans: starter, pro"
- Boot `NODE_ENV=production` with `APP_DATABASE_URL` on the rotated
  menusaas_app role → "API listening on :3099/api/v1"
- Boot WITHOUT `APP_DATABASE_URL` → exit 1, message names the missing var
- `scripts/smoke.mjs` → SMOKE OK (register → menu → publish → public menu →
  order #1, 50 EGP, through the RLS app-role path)
