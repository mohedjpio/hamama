# PROJECT MAP

## Product overview
Commercial multi-tenant SaaS: restaurants and cafes publish digital menus
reachable by QR code, with no customer login. Three application experiences:

1. Public website (marketing, pricing, FAQ, signup/login) - Next.js
2. Restaurant owner dashboard (menus, products, images, themes, QR,
   subscription, team, analytics) - Next.js
3. Platform super admin dashboard (platform overview, restaurant/user
   management, plan management, audit) - Next.js

Backend: single modular NestJS monolith (no microservices yet, D-002).
Database: one PostgreSQL database shared by all tenants; tenant isolation by
restaurant_id on every tenant table plus composite foreign keys (D-003).

## System architecture

```mermaid
flowchart LR
  Customer -->|HTTPS, no login| Web[Next.js apps/web]
  Owner -->|HTTPS + JWT| Web
  Admin -->|HTTPS + JWT| Web
  Web -->|REST /api/v1| API[NestJS apps/api]
  Paymob -->|signed webhook| API
  API --> PG[(PostgreSQL)]
  API --> Cloudinary[(Cloudinary images)]
  API --> Cache[(Redis cache - Phase 4)]
```

## Backend module map (apps/api/src)
- PrismaModule - single PrismaClient, global
- ConfigModule - typed env validation
- AuthModule - register/login/refresh/logout, JWT, refresh rotation
- UsersModule - profile
- RestaurantsModule - restaurants, settings, branches
- MembershipsModule - members, roles, invitations
- MenusModule (Phase 3) - menus, categories, products, variants, modifiers
- PublicMenuModule (Phase 3) - cached read-only public menus
- MediaModule (Phase 3) - Cloudinary uploads
- BillingModule (Phase 4) - plans, subscriptions, Paymob intentions/webhooks
- AnalyticsModule (Phase 5) - menu events, daily aggregates
- AdminModule (Phase 5) - platform admin
- HealthModule - /health

## Frontend structure (apps/web)
- app/(marketing) - landing, features, pricing, faq, contact
- app/(auth) - login, register, password reset
- app/(dashboard) - owner dashboard
- app/(admin) - platform admin
- app/m/[slug] - public menu (mobile-first, SEO, RTL/LTR)

## Key flows
### Authentication
register -> hash password (bcrypt) -> user + email verification token.
login -> verify -> session row + refresh token (hashed at rest) + short-lived
JWT access token. refresh -> rotate: revoke presented token, issue new pair;
presenting an already-revoked token revokes the whole session family (reuse
detection). logout -> revoke session.

### Tenant resolution
/restaurants/:restaurantId/... routes resolve restaurantId from the URL,
load the caller's RestaurantMember row, and attach role to the request.
Guards reject: non-members (404, do not leak existence), wrong role (403).
Tenant-owned child resources join through restaurant_id; composite FKs make
cross-tenant links impossible at the database level.

### Payment (Phase 4)
plan price is read from PostgreSQL (never the client) -> Paymob Intention ->
checkout -> webhook (HMAC verified, amount/currency/reference checked,
idempotent by event id) -> transaction + subscription updated in one DB
transaction. Browser redirects never activate anything.

### Public menu (Phase 3)
slug -> cached aggregate (menu, theme, categories, products) served without
auth; invalidated per-restaurant on publish/unpublish/edit. Never a global
cache purge.

## External integrations
- Paymob (Unified Checkout + Intention API, sandbox first)
- Cloudinary (image upload/transform)
- Redis (cache + background jobs, Phase 4)
- Email provider (verification/reset emails; console transport in dev)

## Deployment architecture
API as a stateless Node service (Docker), Next.js as a Node service, managed
PostgreSQL, managed Redis. See DEPLOYMENT.md.
