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
- GET /health/ready -> DB + cache round-trip, live cache backend name

## Menu builder (Bearer, all under /restaurants/:restaurantId, STAFF read / MANAGER write)
- menus: GET/POST /menus, GET/PATCH/DELETE /menus/:menuId,
  POST /menus/:menuId/publish | /unpublish (publish is exclusive, D-012)
- design: POST/DELETE /menus/:menuId/design-settings[/:key]
- categories: GET/POST /menus/:menuId/categories,
  POST /menus/:menuId/categories/reorder {orderedIds},
  PATCH/DELETE /categories/:categoryId
- products: GET/POST /categories/:categoryId/products,
  POST /categories/:categoryId/products/reorder,
  PATCH/DELETE /products/:productId (incl. categoryId move, same tenant only)
- images: POST /products/:productId/images, DELETE /product-images/:imageId
- variants: POST /products/:productId/variants, PATCH/DELETE /variants/:id
- modifiers: GET/POST /modifier-groups, PATCH/DELETE /modifier-groups/:id,
  POST /modifier-groups/:id/options, PATCH/DELETE /modifier-options/:id,
  POST/DELETE /products/:productId/modifier-groups[/:groupId]
- themes: GET /theme-presets, GET/POST /themes, PATCH/DELETE /themes/:id
- uploads: POST /uploads (multipart "file", JPEG/PNG/WebP <= 5MB)
- qr: GET /qr (PNG default, ?format=svg)

## Public
- GET /public/menus/:slug -> published menu aggregate (cached per slug);
  404 PUBLIC_MENU_NOT_FOUND when unknown or nothing published. No auth.

## Billing
- GET /plans -> public plan catalog (seeded; prices in EGP).
- GET /restaurants/:restaurantId/subscription (STAFF) -> current subscription
  + plan + usage vs limits.
- POST /restaurants/:restaurantId/subscription/checkout (OWNER)
  {planId, interval: monthly|yearly, couponCode?} -> {checkoutUrl, invoice};
  prices come from the DB plan row, never the client. A valid coupon
  discounts the invoice (percentOff or amountOff, floored at 0) and is
  redeemed at checkout (D-020); Paymob charges the discounted amount.
- POST /restaurants/:restaurantId/subscription/cancel (OWNER) -> CANCELLED,
  cannot re-cancel.
- POST /restaurants/:restaurantId/subscription/renew (OWNER) -> new checkout
  for the current plan/interval.
- GET /restaurants/:restaurantId/invoices (MANAGER) -> invoice + transaction
  history.
- POST /billing/webhooks/paymob (public; ?hmac=): HMAC-SHA512 verified,
  amount/currency/reference matched against the local invoice, idempotent via
  PaymentWebhookEvent. Browser redirect is never trusted for activation.

Subscription rules: 14-day TRIAL on restaurant create; expiry sweep (hourly)
moves TRIAL->EXPIRED and ACTIVE->PAST_DUE; builder writes (menus, products,
team members) are blocked with 403 SUBSCRIPTION_REQUIRED unless TRIAL/ACTIVE;
plan limits (maxMenus/maxProducts/maxTeamMembers) enforced with 403 LIMIT_EXCEEDED.

## Analytics
- POST /public/menus/:slug/events (public, 202, rate-limited 60/min/IP) {type: view|product_view|
  category_view|qr_scan, productId?, categoryId?, deviceType?, visitorKey?};
  same 404 semantics as the public menu; product/category ids must belong to
  the restaurant (cross-tenant ids get 404).
- GET /restaurants/:restaurantId/analytics/overview?days=30 (STAFF) -> totals
  + per-day series from DailyAnalytics.
- GET /restaurants/:restaurantId/analytics/popular-products?days=30 (STAFF)
- GET /restaurants/:restaurantId/analytics/popular-categories?days=30 (STAFF)
Rollup: hourly in prod; AnalyticsService.rollupDay(date) is idempotent.

## Platform admin (Bearer + platform admin, all under /admin)
- GET /overview -> restaurant/user counts, subscriptions by status.
- GET /restaurants?query&status -> rows with owner + current subscription.
- POST /restaurants/:id/suspend {reason?} -> subscription SUSPENDED (builder
  writes blocked); POST /restaurants/:id/unsuspend -> back to TRIAL/ACTIVE/
  EXPIRED depending on what is still valid.
- GET /users?query -> users with restaurant counts.
- GET /audit-log?take=50 -> AdminAuditLog entries with admin email.
- POST /coupons {code, percentOff?|amountOff?, maxRedemptions?, expiresAt?};
  GET /coupons; POST /coupons/:id/deactivate.
Every admin endpoint requires a matching permission on the admin's role
(restaurants.read / restaurants.suspend / users.read / audit.read /
coupons.manage). Every admin mutation writes an AdminAuditLog row.

## Phase 6+ (specified, not yet implemented)
Custom domains, monitoring endpoints.
