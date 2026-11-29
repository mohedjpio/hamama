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
