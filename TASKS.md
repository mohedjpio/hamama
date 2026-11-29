# TASKS

Statuses: TODO IN_PROGRESS BLOCKED REVIEW TESTING DONE DEFERRED

## Phase 0 - Foundations
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-001 | Governance docs | DONE | all root docs exist and describe the real system |
| T-002 | Threat model v1 | DONE | SECURITY.md STRIDE section |
| T-003 | ERD v1 | DONE | DATABASE_SCHEMA.md matches prisma schema |

## Phase 1 - Skeleton
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-010 | Monorepo + workspaces | DONE | npm install at root succeeds |
| T-011 | NestJS boot + config + health | DONE | GET /health returns 200; tsc build passes |
| T-012 | Prisma schema v1 + migration | DONE | migrate applies cleanly to empty PG14 |
| T-013 | Env handling | DONE | .env.example complete; config validates on boot |
| T-014 | CI workflow | DONE | .github/workflows/ci.yml (lint/build/test w/ pg service) |

## Phase 2 - Identity and tenancy
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-020 | Auth: register/login/logout/me | DONE | e2e auth tests pass |
| T-021 | Refresh rotation + reuse detection | DONE | rotation + theft e2e tests pass |
| T-022 | Password reset + email verification tokens | DONE | token flow unit+e2e tested (console mailer) |
| T-023 | Restaurants CRUD | DONE | owner can create/read/update; e2e pass |
| T-024 | Memberships + roles | DONE | add/list/change/remove; last-owner rule; e2e pass |
| T-025 | Tenant isolation guard + composite FKs | DONE | cross-tenant e2e: 404/403 cases pass |
| T-026 | Platform admin guard | DONE | guard exists + unit tested (routes in Phase 5) |

## Phase 3 - Menus (next batch)
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-030 | Menus CRUD + publish/unpublish | TODO | e2e tests |
| T-031 | Categories CRUD + reorder | TODO | e2e tests |
| T-032 | Products CRUD + reorder + availability | TODO | e2e tests |
| T-033 | Variants + modifier groups/options | TODO | min/max + price adj; e2e |
| T-034 | StorageDriver + Cloudinary upload | TODO | signed upload; local driver for tests |
| T-035 | Themes + design settings | TODO | preset themes; e2e |
| T-036 | Public menu endpoint + cache | TODO | <300ms cached p95 locally; no draft leak |
| T-037 | QR code generation (PNG/SVG) | TODO | codes point at /m/[slug] |
| T-038 | Frontend: dashboard menu builder | TODO | Playwright smoke |
| T-039 | Frontend: public menu /m/[slug], RTL | TODO | Playwright RTL + mobile smoke |
| T-040 | Frontend: marketing pages | TODO | landing/pricing/faq/contact |

## Phase 4 - Billing
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-050 | Plans + subscription lifecycle | TODO | status machine + limits enforced |
| T-051 | Paymob intention flow (sandbox) | TODO | e2e with mocked Paymob server |
| T-052 | Webhook HMAC + idempotency | TODO | duplicate/invalid/replay tests |
| T-053 | Invoices + payment history | TODO | e2e |
| T-054 | Redis rate limiting + cache | TODO | replaces in-memory stub |

## Phase 5 - Analytics + admin
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-060 | Security headers pass | TODO | helmet/CSP on API + web |
| T-061 | Menu event ingestion + daily aggregates | TODO | e2e |
| T-062 | Platform admin APIs + audit log | TODO | e2e |

## Phase 6 - Hardening
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-070 | k6 load test public menu | TODO | evidence in PERFORMANCE.md |
| T-071 | Playwright critical journeys | TODO | CI green |
| T-072 | Backup/restore drill | TODO | documented + executed once |
