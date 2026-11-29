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
