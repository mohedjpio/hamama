# Restaurant Menu SaaS

Multi-tenant SaaS platform for digital restaurant and cafe menus. Restaurant
owners create accounts, build menus, customize themes, publish, and generate
QR codes. Customers view menus with no login or app.

## Monorepo layout

- `apps/api` - NestJS backend (REST API, auth, tenant isolation, billing hooks)
- `apps/web` - Next.js frontend (public site, owner dashboard, super admin)
- `scripts` - ops scripts: database, backup, restore, deploy, smoke
- `docs` - project docs; `docs/README.md` says what each one is

Start with `ARCHITECTURE.md`: what each folder is, what runs where, how a
request flows from the till to the database, and where the money rules live.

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

Decisions and why: `docs/DECISIONS.md`. Tenant isolation and the threat model:
`docs/SECURITY.md`. Production: `docs/DEPLOYMENT.md` (env, migrations,
monitoring endpoints /health + /health/ready, backups). Performance budgets and
the measurements behind them: `docs/PERFORMANCE.md`.
