# Restaurant Menu SaaS

Multi-tenant SaaS platform for digital restaurant and cafe menus. Restaurant
owners create accounts, build menus, customize themes, publish, and generate
QR codes. Customers view menus with no login or app.

## Monorepo layout

- `apps/api` - NestJS backend (REST API, auth, tenant isolation, billing hooks)
- `apps/web` - Next.js frontend (public site, owner dashboard, super admin)
- `docs are at repo root` - see PROJECT_MAP.md first

## Quick start

```bash
npm install
npm run db:start        # starts a local embedded PostgreSQL (dev/test)
cp .env.example .env    # fill in local values, never commit real secrets
npm run db:migrate      # prisma migrations
npm run dev:api         # NestJS on :3001
npm run dev:web         # Next.js on :3000
npm test                # api e2e tests (real Postgres + real Redis)
```

Status of each phase: see PROGRESS.md. Working agreements: TASKS.md,
DECISIONS.md, SECURITY.md. Production: DEPLOYMENT.md (env, migrations,
monitoring endpoints /health + /health/ready, backups). All performance
budgets measured: PERFORMANCE.md.
