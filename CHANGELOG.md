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

## [2026-11-29] Phase 4 - billing, subscriptions, Redis (T-050..T-054)
- Plans seeded (starter/pro with EGP prices + limits); public GET /plans.
- Subscription lifecycle: 14-day TRIAL on restaurant create, hourly expiry
  sweep, status machine TRIAL/ACTIVE/PAST_DUE/EXPIRED/CANCELLED; builder
  writes blocked with 403 SUBSCRIPTION_REQUIRED unless TRIAL/ACTIVE.
- Plan limits enforced on menus, products, team members (403 LIMIT_EXCEEDED).
- Paymob Intention API checkout (prices from DB plans only); webhook
  HMAC-SHA512 (Paymob field order), amount/currency/reference checks,
  idempotent processing via PaymentWebhookEvent.
- Invoices + payment transactions recorded on checkout and webhook outcomes;
  invoice history endpoint.
- Redis cache + rate limiting via REDIS_URL with in-memory fallback;
  auth endpoints limited to 10 attempts / 10 min per IP+email (429).
- Rate limiter + cache get test-only reset hooks wired into the e2e
  cleanAll() so suites stay isolated with a real Redis running.

## [2026-11-29] Phase 5 - security headers, analytics, platform admin (T-060..T-062)
- API: helmet middleware (CSP, XFO, nosniff, HSTS, ...) applied in AppModule
  so tests get the same headers; CORP stays cross-origin for dev uploads/QR.
- Web: CSP/XFO/nosniff/Referrer-Policy/Permissions-Policy via next.config
  headers(); API origin configurable via NEXT_PUBLIC_API_ORIGIN.
- Analytics: public event ingestion (view/product_view/category_view/qr_scan)
  with tenant-checked product/category ids; idempotent daily rollup into
  DailyAnalytics (views, qr scans, unique visitors, top products/categories);
  overview + popular endpoints for the dashboard.
- Platform admin: PlatformAdminGuard (any PlatformAdmin row; permission
  tables exist for future granularity, D-018), overview, restaurant list with
  owner/subscription, suspend/unsuspend with builder-write enforcement, user
  list, audit log; every mutation audited.

## [2026-11-29] Phase 6 batch: hardening, coupons, admin console UI (T-070..T-072 + extras)
- Coupons: admin CRUD (audited, coupons.manage permission), checkout discount
  (percentOff/amountOff, floor 0), redemption at checkout with
  (couponId, restaurantId) uniqueness, webhook pays discounted amount (D-020).
- Admin authorization upgraded to per-endpoint PlatformRole permissions
  (D-021), with a restricted-role e2e proving 403 without the permission.
- Public event ingestion rate-limited 60/min per IP (R-6 closed).
- /health/ready readiness endpoint (db + cache backend round-trip).
- Super Admin console UI at /admin: overview cards, restaurant search +
  suspend/unsuspend, coupon create/list/deactivate, users, audit log (Arabic,
  RTL). Non-admins see an explicit access error (Playwright-verified).
- k6 load test on the cached public menu: evidence in PERFORMANCE.md (T-070).
- Logical backup/restore scripts + executed drill (T-072, DEPLOYMENT.md).
- GitHub Actions CI: postgres+redis services, migrate, jest, builds,
  Playwright job (T-071 wiring; not yet executed on GitHub).

## [2026-11-29] Final production-readiness pass
- Security review (SECURITY.md final assessment): authn, authz, tenant
  isolation, billing webhook, uploads, headers, secrets all re-verified; new
  security e2e suite with cross-tenant IDOR probes (products, categories,
  variants, menus, theme attach) - all 404, victim data untouched.
- Upload hardening: magic-byte content sniffing (spoofed mimetype -> 400),
  5 MB cap moved to the multipart layer before buffering.
- CORS: CORS_ORIGINS env allowlist (production), permissive only in dev.
- compression middleware: public menu payload now gzipped end-to-end.
- Dependency audit: removed unused @nestjs/config (kills lodash findings),
  qs patched; remaining 9 advisories are transitive through Nest 10/Next 14,
  fixable only by major upgrades - mitigations + recommendation in SECURITY.md.
- Next image optimizer disabled (mitigates the Next critical DoS surface).
- Performance evidence completed: cold public read p95 25.6 ms, product
  write p95 33.6 ms, 100-product payload 2.9 KB gzipped (PERFORMANCE.md).

## Load hardening
- Bounded in-memory cache and rate-limit fallbacks (eviction); env CACHE_MEMORY_MAX_ENTRIES, RATE_LIMIT_MEMORY_MAX_KEYS.
- Added k6 stress/spike/soak/mixed/login scripts in load/; PERFORMANCE.md updated with results and limits.

## Release gate: framework upgrade + deployment artifacts (2026-11-29)
- Upgraded NestJS 10 -> 12.6.3 (Express 5, multer 2.5) and Next 14 -> 16.4.6
  (React 19); `npm audit --omit=dev` now reports 0 vulnerabilities (was 1
  critical, 5 high, 3 moderate).
- Code changes for the upgrade: middleware wildcard `*` -> `/*splat`
  (path-to-regexp v8), Next async `params` on the public menu page,
  bcryptjs default import (CJS/ESM interop), JWT refresh TTL passed as
  seconds (jsonwebtoken v9 types), Playwright rtl selector for Next 16's
  extra body div, unit-test PNG fixture now uses real magic bytes.
- Jest now runs in ESM mode (Nest 12 is ESM-only; NODE_OPTIONS
  --experimental-vm-modules, ts-jest useESM, tsconfig.jest.json).
- Added apps/api/Dockerfile (multi-stage, non-root, HEALTHCHECK),
  .dockerignore, apps/web/vercel.json, and a full production deploy +
  staging validation runbook in DEPLOYMENT.md.
- Verified after upgrade: jest 15 suites / 84 tests pass (67 e2e + 17 unit),
  Playwright 4/4, k6 smoke 44,894 req 0% fail (~1,796 req/s on 1 CPU).

## Email: Resend transport + per-user monthly password-email cap (2026-11-29)
- MailerService now sends through Resend when RESEND_API_KEY is set
  (MAIL_FROM sender, WEB_BASE_URL for email links); without a key it keeps
  the dev log transport. Emails are Arabic, carry link + raw token.
- New persisted EmailUsage table (userId, month, count): a user may trigger
  at most 10 password-reset emails per calendar month; the 11th returns
  429 EMAIL_MONTHLY_LIMIT. Unknown emails are never counted and the normal
  response stays uniform (no enumeration). Slot is claimed atomically
  (conditional increment). Issued reset tokens keep working past the cap.
- Tests: 4 new e2e (11th request 429, month rollover, no enumeration,
  tokens still valid) + 3 new unit (transport selection, Resend request
  shape with mocked fetch, provider error). Full suite: 17 suites, 91
  tests, all pass; Playwright 4/4.

## Auth email pages (2026-11-29)
- New web pages, Arabic RTL in the existing design system: /forgot-password
  (uniform confirmation, no enumeration), /reset-password (token from URL or
  manual paste, min-8 + match validation, redirects to /login on success),
  /verify-email (auto-verifies ?token=, manual paste fallback).
- Login page now links to /forgot-password. The email links shipped in the
  previous batch now resolve to real pages.
- Playwright: new e2e/auth-pages.spec.ts (3 tests, real browser + real API;
  tokens are fished from the dev-log mailer output). Total 7/7 pass; jest
  17 suites / 91 tests unchanged and green; web build passes.

## Design system batch / "unslop" pass (2026-11-29)
- Full design critique + redesign across marketing, auth, dashboard, menu
  builder, admin console and the public menu. Replaced the generic
  dark+orange theme with a warm paper light theme (terracotta accent,
  cream background, deep ink text).
- Shared design system in apps/web/app/globals.css: tokens (colors, radii,
  shadows, spacing) plus component classes (.card, .btn/.btn-primary/
  .btn-ghost, .badge, .pill, .table, details-based FAQ accordions,
  .menu-mock hero mock). Cairo font (Arabic-first) via next/font/google.
- New shared components: components/Nav.tsx (sticky, SVG logo mark, links
  collapse under 720px) and components/Footer.tsx.
- Rewrote pages: home (was leftover "Phase 1 scaffold" dev copy; now hero +
  CSS menu mock + features grid + how-it-works steps + CTA), features,
  pricing (two real plan cards, badge no longer stretches full-width), faq
  (accordions, was a bare bullet list), contact (was a bare bullet list).
- Auth pages (login/register/forgot/reset/verify) moved to the shared card
  layout with class-based inputs (were inline-style chaos).
- Dashboard: restaurant cards + create form restyled (test selectors kept:
  placeholder "اسم مطعم جديد", button "إنشاء").
- Menu builder: pills/cards layout; ALL e2e selectors preserved (placeholders
  "منيو جديد"/"قسم جديد"/"اسم المنتج"/"السعر", buttons "+"/"إضافة"/"نشر"/
  "إلغاء النشر"/"رمز QR", "الحالة: {status}").
- Admin console: was Tailwind classes with no Tailwind installed (rendered
  unstyled); rewritten to .card/.table classes, error text "ليس مدير منصة"
  preserved.
- Public menu m/[slug]: cards, typography, category accent rule, theme
  variables; root body > div[dir] structure and async params kept;
  formatPrice now trims trailing .00 so whole amounts render cleanly.
- Verified visually with real screenshots (desktop + 390px mobile, Arabic),
  before/after pairs for home, pricing, public menu, login, menu builder.
- Tests after the redesign: Playwright 7/7 pass, jest 17 suites / 91 tests
  pass, next build (Next 16) 14 pages, tsc --noEmit clean.

## Unslop pass with the real unslop skill (2026-11-29)
Applied the actual unslop skill (Damir Sokolovsky, CC BY 4.0,
github.com/heydamir/unslop): audit against signs.md, five-line direction,
then the nine passes, with rtl.md taking precedence for the Arabic UI.

Direction: QR menus for Egyptian restaurants and cafes. Character: warm,
tidy, hospitable. World: paper menus and cafe tables (warm paper neutrals,
terracotta stamp ink). Moments: the menu itself (hero mock, public menu).
Signature: menu leader dots between dish and price, plus the small
terracotta category rule.

Audit findings and fixes:
- Type: headings/buttons/badges were weight 700-800 -> 400/500/600 scale,
  hierarchy from size and color. h1 letter-spacing -0.01em removed
  (Arabic must be 0). Heading line-heights raised to 1.35-1.4 for Arabic
  marks.
- Font: Cairo (the Arabic Inter nobody chose, per rtl.md) swapped for
  Readex Pro, the rtl.md pick for a warm, friendly character.
- Digits: public menu used Arabic-Indic while home mock, pricing and the
  builder used Western. Unified on Arabic-Indic for displayed prices
  (Intl ar-EG everywhere; builder prices now formatted, 120 -> ١٢٠ ج.م.).
- Copy: trailing periods removed from single-sentence captions and card
  descriptions; hype title 'نشر بضغطة واحدة' -> 'مسودات قبل النشر';
  inline QR in the hero wrapped in <bdi dir="ltr">.
- Icons: one inline SVG set normalized to 18px, stroke 1.5.
- Spacing: off-grid values (0.55/0.6/0.7/0.9/1.2/1.4rem) moved onto the
  4px scale.
- Details: builder product rows gained the leader-dot signature; badge
  radius 6px, selection chips 10px (no more everything-is-a-pill);
  tabular-nums on prices; focus-visible rings for links/buttons/summary.
- Motion: single easing curve token (cubic-bezier(0.22,1,0.36,1)) on the
  three named-property transitions; no loops existed.

All Playwright selectors preserved. Verified: 7/7 Playwright, 91/91 jest
(17 suites), next build 14 pages, tsc clean, screenshots (desktop + 390px
mobile, Arabic) inspected before and after.
