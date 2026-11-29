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
| T-030 | Menus CRUD + publish/unpublish | DONE | e2e tests |
| T-031 | Categories CRUD + reorder | DONE | e2e tests |
| T-032 | Products CRUD + reorder + availability | DONE | e2e tests |
| T-033 | Variants + modifier groups/options | DONE | min/max + price adj; e2e |
| T-034 | StorageDriver + Cloudinary upload | DONE | local driver e2e-tested; Cloudinary driver written, untested (no creds) |
| T-035 | Themes + design settings | DONE | 3 presets + custom themes; e2e |
| T-036 | Public menu endpoint + cache | DONE | cache hit/miss + invalidation e2e; no draft leak |
| T-037 | QR code generation (PNG/SVG) | DONE | e2e: PNG magic bytes + SVG content, points at /m/[slug] |
| T-038 | Frontend: dashboard menu builder | DONE | Playwright journey passes |
| T-039 | Frontend: public menu /m/[slug], RTL | DONE | Playwright mobile RTL passes |
| T-040 | Frontend: marketing pages | DONE | features/pricing/faq/contact/login/register; Playwright passes |

## Phase 4 - Billing
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-050 | Plans + subscription lifecycle | DONE | TRIAL on signup, status machine, hourly sweep, limit enforcement, 12-test e2e |
| T-051 | Paymob intention flow (sandbox) | DONE | checkout -> Paymob Intention API; e2e against local mock Paymob server |
| T-052 | Webhook HMAC + idempotency | DONE | HMAC-SHA512 field-order verify, amount/currency/reference checks, PaymentWebhookEvent idempotency; e2e |
| T-053 | Invoices + payment history | DONE | invoice + transaction records on checkout/webhook; covered in billing e2e |
| T-054 | Redis rate limiting + cache | DONE | Redis via REDIS_URL with in-memory fallback; tested with real redis (redis-memory-server); auth 429 e2e |

## Phase 5 - Analytics + admin
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-060 | Security headers pass | DONE | helmet middleware on API (e2e asserts headers); CSP/XFO/nosniff/Referrer-Policy/Permissions-Policy on web (Playwright asserts) |
| T-061 | Menu event ingestion + daily aggregates | DONE | public ingestion endpoint, idempotent daily rollup, overview/popular endpoints; 5-test e2e |
| T-062 | Platform admin APIs + audit log | DONE | admin guard, overview/restaurants/users/suspend/unsuspend, audit log; 4-test e2e |

## Phase 6 - Hardening
| ID | Name | Status | Acceptance |
|----|------|--------|-----------|
| T-070 | k6 load test public menu | DONE | k6 25 VUs/60s: 298,816 req, 0% fail, p95 10.4ms (cached hot path); evidence in PERFORMANCE.md |
| T-071 | Playwright critical journeys | DONE | 4/4 local; .github/workflows/ci.yml runs jest + Playwright on GH runners (workflow itself not yet executed on GitHub) |
| T-072 | Backup/restore drill | DONE | logical backup/restore scripts; drill executed: 34/34 tables matched after restore into a fresh migrated DB |
