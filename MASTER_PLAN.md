# MASTER PLAN

## Phase 0 - Foundations (docs and governance) [DONE]
All project management documents at repo root, threat model v1, ERD v1,
API spec v1, testing strategy, decisions log.

## Phase 1 - Project skeleton [DONE]
npm workspaces monorepo, NestJS app with config + logging + health,
Prisma schema (full v1) + first migration, env handling (.env.example),
GitHub Actions CI.

## Phase 2 - Identity, restaurants, tenant isolation [DONE]
Auth (register/login/logout/refresh rotation with reuse detection,
password reset + email verification token flows), RBAC + restaurant
membership roles (OWNER/MANAGER/STAFF), restaurants CRUD, membership
management, tenant isolation guard + composite FKs, e2e tests on real
Postgres.

## Phase 3 - Menu builder + public menu
Menus/categories/products/variants/modifiers CRUD, reordering, Cloudinary
image upload, themes, publish/unpublish, QR generation, public menu endpoint
with per-restaurant caching, Arabic/English + RTL, Playwright smoke tests.

## Phase 4 - Billing
Plans, subscription lifecycle (TRIAL/ACTIVE/PAST_DUE/SUSPENDED/CANCELLED/
EXPIRED), limits enforcement, Paymob Intention + webhook (sandbox), invoices,
coupons, manual renewal fallback, webhook idempotency tests.

## Phase 5 - Analytics + platform admin
Menu event ingestion, daily aggregates, popular products/categories, admin
dashboard APIs, audit logs.

## Phase 6 - Hardening and launch prep
Security audit pass 2, k6 load tests, backups, monitoring, CI/CD, final
docs, performance evidence.
