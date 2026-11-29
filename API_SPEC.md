# API SPEC v1 (implemented surface as of Phase 2)

Base URL: /api/v1. Errors: { statusCode, code, message, details? }.

## Auth
- POST /auth/register {email, password, name} -> 201 {user}
  Uniform response whether or not the email exists (no enumeration).
- POST /auth/login {email, password} -> 200 {accessToken, refreshToken, user}
  Wrong credentials -> 401 AUTH_INVALID_CREDENTIALS (generic).
- POST /auth/refresh {refreshToken} -> 200 {accessToken, refreshToken}
  Rotates. Reusing an old token -> 401 AUTH_REFRESH_REUSED and the whole
  session is revoked.
- POST /auth/logout {refreshToken} -> 204 (revokes session)
- GET  /auth/me (Bearer) -> 200 {user, memberships[]}
- POST /auth/password/forgot {email} -> 202 always
- POST /auth/password/reset {token, newPassword} -> 204
- POST /auth/email/verify {token} -> 204

## Restaurants (Bearer)
- POST /restaurants {name, slug?, currency?, locale?} -> 201; creator=OWNER
- GET  /restaurants -> my memberships + restaurants
- GET  /restaurants/:restaurantId -> 404 if not a member
- PATCH /restaurants/:restaurantId (OWNER|MANAGER)
- POST /restaurants/:restaurantId/members {email, role} (OWNER)
- GET  /restaurants/:restaurantId/members (any member)
- PATCH /restaurants/:restaurantId/members/:userId {role} (OWNER)
- DELETE /restaurants/:restaurantId/members/:userId (OWNER)
  Last OWNER cannot be removed or demoted -> 409 LAST_OWNER.

## Health
- GET /health -> { status: "ok", db: "up" }

## Phase 3+ (specified, not yet implemented)
Menus, categories, products, variants, modifiers, media, public menu
GET /public/menus/:slug, QR GET /restaurants/:id/qr, billing
POST /billing/intentions + POST /billing/webhooks/paymob, analytics.
