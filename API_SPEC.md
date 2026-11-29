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

## Phase 4+ (specified, not yet implemented)
Billing POST /billing/intentions + POST /billing/webhooks/paymob, analytics.
