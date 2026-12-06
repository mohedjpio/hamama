# SECURITY

## Tenant isolation: Postgres RLS (2026-11-29, batch 10)

DB-level tenant isolation is enforced by Postgres row-level security, with the
application guards kept as defense in depth. The API connects as menusaas_app
(APP_DATABASE_URL; non-superuser, no BYPASSRLS). All tenant tables have ENABLE
+ FORCE RLS keyed on a transaction-local app.tenant_id GUC; unset GUC denies
everything. Request flow: RestaurantGuard authorizes the membership, then
TenantInterceptor opens the request transaction with the GUC set.

Controlled bypass paths (superuser client, each cross-tenant by definition and
independently authorized): guard membership lookup, public slug resolution,
registration, /auth/me, Paymob webhook (HMAC + amount/currency/reference match
+ idempotency), subscription sweep, analytics rollup, superadmin console.

Operational notes: production must provision menusaas_app with a real secret
(the migration password is a local dev default) and set APP_DATABASE_URL; if
APP_DATABASE_URL is unset the app silently falls back to DATABASE_URL
(superuser), which disables enforcement - treat that as tooling-only. With
pgBouncer use transaction pooling (the GUC is transaction-local). Every
guarded request holds one pool connection for its duration.


## Final assessment (2026-11-29, Phase 6 review)

### Reviewed surfaces and verdicts

**Authentication / sessions** — PASS
- bcrypt password hashing (cost configurable, 10 prod / 4 test).
- Access JWT short-lived (15 min default), refresh tokens 30 days, stored as
  SHA-256 hashes, rotated on use, reuse revokes the session (e2e-tested).
- Email verification + password reset tokens: 32 random bytes, SHA-256 at
  rest, single use, expiring (e2e-tested).
- Login/register/password-forgot rate-limited 10 attempts / 10 min per
  IP+email via Redis (429 e2e-tested).

**Authorization / tenant isolation** — PASS
- Every tenant object carries restaurantId; composite (id, restaurantId)
  keys make cross-tenant writes fail at the FK level; services re-check
  tenancy before mutations.
- Role hierarchy OWNER > MANAGER > STAFF enforced per route (e2e-tested).
- New Phase 6 IDOR suite (test/e2e/security.e2e-spec.ts): cross-tenant
  probes on products, categories, variants, menus, and theme attachment all
  return 404 and leave the victim's data untouched.
- Platform admin: per-endpoint PlatformRole permissions, audited mutations.

**Billing / webhooks** — PASS
- Prices come from DB plan rows only; client never submits amounts.
- Paymob webhook: HMAC-SHA512 in Paymob's field order, missing/invalid HMAC
  rejected before any state change (400 + recorded), amount/currency/
  reference matched to the local invoice, idempotent via PaymentWebhookEvent.
  Activation only via webhook, never via browser redirect.

**Upload handling** — PASS (hardened this phase)
- Authenticated + MANAGER role. Allowlist: JPEG/PNG/WebP.
- Magic-byte content sniffing in the upload controller, before any driver
  runs (client-supplied mimetype is not trusted and is never passed to
  storage): spoofed content -> 400 UPLOAD_CONTENT_INVALID, and a real image
  sent under the wrong declared type is stored as what it actually is
  (e2e-tested on the local driver; the Cloudinary driver inherits the same
  check but is not live-tested here - no credentials in this environment).
- 5 MB limit enforced at the multipart layer (multer limits) before
  buffering, and re-checked in the driver.
- Random UUID filenames, no original names on disk, path jail, X-Content-
  Type-Options: nosniff globally.

**HTTP hardening** — PASS
- helmet on every API response (CSP, XFO, HSTS, nosniff), asserted in e2e.
- Web: CSP/XFO/nosniff/Referrer-Policy/Permissions-Policy, asserted in
  Playwright against the real server.
- CORS: CORS_ORIGINS env allowlist in production; permissive reflect only
  when unset (local dev).
- Public analytics ingestion rate-limited 60/min/IP.

**Secrets** — PASS
- No secrets in the repo (grep-verified); .env.example holds placeholders;
  test secrets are clearly labeled and test-only.

### Dependency audit (npm audit --omit=dev, 2026-11-29, release gate)

**0 vulnerabilities** after the framework upgrade (D-023):
- NestJS 10 -> 12.6.3 (brings Express 5.3 and multer 2.5; the multer and
  body-parser pins that blocked the fix are gone - D-022 superseded).
- Next 14.2.35 -> 16.4.6 + React 19 (critical/high next advisories gone).
- file-type chain fixed by @nestjs/common 12; qs patched earlier.

Historical (pre-upgrade) findings and their mitigations are kept below for
the record. The image-optimizer-off mitigation stays in place even though
the advisories are fixed.

<details><summary>Pre-upgrade audit (superseded)</summary>



Resolved:
- @nestjs/config + lodash findings eliminated by removing the unused
  @nestjs/config dependency (the app uses its own ConfigModule).
- qs updated to 6.14.3 via audit fix.

Remaining (9: 1 critical, 5 high, 3 moderate) — all transitive through
Nest 10 / Next 14, fixable only by major framework upgrades:
- next 14.2.35 (critical + high): image-optimizer DoS, request-smuggling in
  rewrites, deserialization DoS. Mitigations applied: image optimizer
  disabled (images.unoptimized; product images are served by the
  API/Cloudinary), no rewrites, no middleware. Fix = Next major upgrade.
- body-parser 1.20.4 (high): two DoS advisories; fixed only in 2.x, which
  requires Express 5 / Nest 12. Impact is availability-only behind our
  request-size limits.
- multer 2.0.2 (high): DoS advisories on the multipart parser. Uploads are
  authenticated + size-capped at the interceptor; npm overrides could not
  cleanly force 2.5.0 because @nestjs/platform-express pins 2.0.2 exactly
  (attempted, reverted to keep the lockfile consistent). Fix = Nest 12.
- @nestjs/core/common (high/moderate), file-type (moderate), postcss
  (high, build-time only via Next), qs (moderate): same major-upgrade path.

Recommendation: schedule the Nest 10 -> 12 and Next 14 -> 16 upgrades as
the first post-launch maintenance project; none of the remaining advisories
is exploitable to data loss given current mitigations.

## Reporting
Security issues: contact the platform maintainers privately; do not open
public issues for vulnerabilities.

</details>
