# ARCHITECTURE

## Style
Modular monolith (D-002). One NestJS application, one PostgreSQL database.
Modules communicate through services, not HTTP. Extraction to services is a
future decision only after load evidence (Phase 6).

## Layers per module
Controller (HTTP, DTO validation) -> Service (business logic, authorization
checks that need data) -> Prisma (persistence). Cross-cutting: guards
(authentication, restaurant role), interceptors (logging), filters (error
shape).

## Request auth pipeline
1. JwtAuthGuard verifies the access token (HS256, 15 min).
2. For /restaurants/:restaurantId/**, RestaurantGuard loads membership by
   (restaurantId, userId) and attaches it. Missing membership -> 404 (the
   restaurant's existence is not disclosed to outsiders).
3. RestaurantRolesGuard checks @RestaurantRoles() metadata (OWNER/MANAGER/
   STAFF) -> 403 on insufficient role.
4. Platform admin routes use PlatformAdminGuard against platform_admins.

## Token model
- access token: JWT, 15 min, stateless.
- refresh token: opaque UUID + signed JWT wrapper, 30 days, only the SHA-256
  hash is stored. Rotation on every use; reuse of a revoked token revokes the
  entire session (theft detection).
- sessions row groups a token family; logout revokes the session.

## Data isolation
Every tenant table has restaurant_id (UUID, FK). Child-of-child tables also
carry restaurant_id with a composite FK to the parent's (id, restaurant_id)
unique pair, so a product cannot point at another tenant's category even by
accident. See DATABASE_SCHEMA.md.

Since batch 10 this is enforced by Postgres itself (row-level security):
- The API connects as menusaas_app (APP_DATABASE_URL), a non-superuser role
  without BYPASSRLS. Every tenant table has ENABLE + FORCE ROW LEVEL SECURITY
  with a policy restaurantId = app_tenant_id(), where app_tenant_id() reads a
  per-transaction GUC and fails closed when unset.
- TenantInterceptor wraps each :restaurantId request (all behind
  RestaurantGuard) in one transaction that sets the GUC via
  set_config('app.tenant_id', id, true); services query through prisma.client,
  which resolves to that transaction. Nested $transaction joins it.
- OrderItem and Refund have no restaurantId; their policies isolate through
  the parent row. Platform tables (PlatformAdmin, PlatformRole,
  PlatformPermission, AdminAuditLog, PaymentWebhookEvent) deny the app role
  entirely. Auth tables (User, Session, ...), Plan and Coupon are global by
  design.
- A separate bypass client (AdminPrismaService, DATABASE_URL) serves only the
  paths that are cross-tenant by definition, each with its own server-side
  authorization: the guard's membership lookup, public slug resolution (which
  then re-enters the tenant context), registration, /auth/me, the
  HMAC-verified Paymob webhook, the subscription sweep and analytics rollup
  jobs, and the PlatformAdmin-guarded superadmin console.
- Proven by test/e2e/rls.e2e-spec.ts: cross-tenant reads/writes are blocked at
  the DB even when a query omits the restaurantId filter.

## Error shape
{ "statusCode", "code", "message", "details?" } - machine-readable `code`
(e.g. AUTH_INVALID_CREDENTIALS, TENANT_MEMBERSHIP_REQUIRED) for the frontend.

## Logging
nestjs-pino-style JSON lines via a small built-in logger interceptor for now
(no external dependency). request id per request, user id when known, route,
status, duration. Secrets and tokens are never logged.

## Background jobs
Phase 4+: analytics aggregation, subscription expiration sweeps. Planned as
BullMQ on Redis inside the monolith process first.

## Scaling path
Stateless API -> horizontal replicas. Public menu reads are the hot path and
are cache-first (Phase 3). 10k restaurants is an architectural goal to be
demonstrated with k6 evidence in Phase 6, not a claim.
