# CHANGELOG

## 2026-11-29 - Batch 1 (Phases 0-2)
- Phase 0: full governance doc set (this file, PROJECT_MAP, MASTER_PLAN,
  TASKS, PROGRESS, ARCHITECTURE, DATABASE_SCHEMA, API_SPEC, SECURITY,
  PERFORMANCE, TESTING_STRATEGY, DEPLOYMENT, DECISIONS, BUGS_AND_RISKS,
  AGENTS, CLAUDE).
- Phase 1: npm workspaces monorepo; NestJS 10 API with config validation,
  logging, /health; Prisma schema v1 (30 models) + migration 0001_init;
  .env.example; GitHub Actions CI.
- Phase 2: auth (register/login/me/logout, rotating refresh tokens with
  reuse detection, password reset + email verification tokens, console
  mailer), restaurants CRUD, memberships with OWNER/MANAGER/STAFF roles,
  last-owner protection, tenant isolation guard + composite FKs, platform
  admin guard. Unit + e2e tests on real PostgreSQL 14.

## 2026-11-29 - Batch 2 (Phase 3)
- Menus/categories/products CRUD, reordering, availability, exclusive
  publish/unpublish, design settings.
- Variants, modifier groups/options (min/max enforced), product attachment.
- Themes (3 presets + custom, merge-update, delete detaches from menus).
- Media: StorageDriver interface, local disk driver (tested), Cloudinary
  driver (written, not live-tested), /uploads static in dev.
- Public menu GET /public/menus/:slug: no auth, published-only, per-slug
  cache with targeted invalidation; hides inactive categories and
  unavailable variants.
- QR endpoint (PNG/SVG) pointing at the public menu URL.
- Frontend: marketing pages (features/pricing/faq/contact), login/register,
  dashboard restaurant list + menu builder (menus, categories, products,
  publish, QR), public menu page /m/[slug] (server-rendered, themed, RTL).
- Bug found by browser test and fixed: Arabic-only restaurant names produced
  an empty slug; added transliteration + fallback (D-013).
