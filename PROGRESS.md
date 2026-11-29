# PROGRESS

## Current phase: 3 (complete) - next: Phase 4 (billing: Paymob sandbox, subscriptions, limits)

## Completed
- Phase 0 - all governance docs created (this file set). 2026-11-29.
- Phase 1 - monorepo skeleton, NestJS boot, Prisma schema v1 + migration
  `0001_init` applied to real PostgreSQL 14 (embedded binaries), CI file.
  Evidence: `npx prisma migrate dev` output recorded in session log;
  `npm run build --workspace apps/api` passes (tsc).
- Phase 2 - auth + restaurants + memberships + tenant isolation.
  Evidence: `npm test --workspace apps/api` -> see test counts below and
  CHANGELOG. Tests run against real PostgreSQL, not mocks.

## Test evidence (2026-11-29, this session, all commands executed here)
- `npx prisma migrate dev --name 0001_init` against real PostgreSQL 18.7
  (embedded binaries): 34 tables + 4 enums created; `migrate status` =
  "Database schema is up to date!". Composite FK verified live: inserting a
  product with tenant B's restaurant_id under tenant A's category is rejected
  by the database (covered by e2e test).
- `npm run build --workspace apps/api` (tsc): PASS, no errors.
- `npm test --workspace apps/api` (jest, real PostgreSQL, no DB mocks):
  PASS test/e2e/auth.e2e-spec.ts (11 tests)
  PASS test/e2e/restaurants.e2e-spec.ts (8 tests)
  PASS test/unit/token.service.spec.ts (4 tests)
  PASS test/unit/slug.util.spec.ts (3 tests)
  Tests: 28 passed, 28 total. Time ~4.8s.
- Compiled API boot smoke (`node dist/main.js` + curl): /health -> db up;
  register, login, create restaurant all 2xx with real rows; unauthenticated
  /auth/me -> 401 AUTH_TOKEN_MISSING. PASS.
- `npm run db:seed --workspace apps/api`: plans starter + pro seeded. PASS.
- `npm run build --workspace apps/web` (next build): PASS, / prerendered
  static, 87.3 kB first load.
- NOT RUN (honest gaps): k6 (Phase 6), Paymob/Redis (Phase 4), Cloudinary
  driver written but not live-tested (no credentials), CI file itself has
  not executed on GitHub yet.

## Phase 3 evidence (2026-11-29, all commands executed here)
- `npm run build --workspace apps/api` (tsc): PASS.
- `npm test --workspace apps/api`: 8/8 suites, 49/49 tests PASS (~7s) -
  adds menus e2e (5), public menu/cache/QR/themes/uploads e2e (7),
  cache unit (3), local storage driver unit (2), slug+transliteration (6).
  Cache test proves hit -> mutation -> miss -> fresh data, and 404 right
  after unpublish. Upload test sends a real PNG and rejects HTML.
- `npm run build --workspace apps/web` (next build): PASS, 13 routes,
  /m/[slug] server-rendered on demand.
- `npx playwright test` (chromium headless, real compiled API + next start +
  real PostgreSQL): 3/3 PASS - marketing pages render; full journey
  (browser login -> dashboard builds menu/category/product -> publish ->
  mobile 390px RTL customer view shows the product); unknown slug 404.
- Real bug found by the browser test and fixed: Arabic-only restaurant names
  produced an empty slug; added transliteration + random fallback (D-013),
  covered by new unit tests.

## Phase 4 (done 2026-11-29)
- Billing: plans, subscription lifecycle (TRIAL 14d, sweep, status machine),
  limit enforcement, Paymob checkout, webhook (HMAC + checks + idempotency),
  invoices/transactions. See CHANGELOG and DECISIONS D-015..D-017.
- Redis cache + rate limiting (REDIS_URL, in-memory fallback); auth 429 e2e.
- `npx tsc -p tsconfig.json --noEmit`: PASS.
- `npx jest --runInBand` (real PostgreSQL 18.7 + real Redis 8.12.0 via
  redis-memory-server + mock Paymob HTTP server): 6 suites, 48 tests PASS
  (billing 12, rate-limit 2, auth+restaurants 21, menus+public-menu 13).

## Phase 5 (done 2026-11-29)
- Security headers on API (helmet) and web (next.config headers); both
  asserted by automated tests against the real servers.
- Analytics: public event ingestion, idempotent daily rollup, dashboard
  overview/popular endpoints (D-019).
- Platform admin: guard, restaurant/user management, suspend/unsuspend with
  enforcement, audit log (D-018).
- `npx tsc` (api): PASS; `npm run build` (api + web): PASS.
- `npx jest --runInBand`: 8 suites, 57 tests PASS (billing 12, rate-limit 2,
  auth+restaurants 21, menus+public-menu 13, analytics 5, admin 4).
- `npx playwright test`: 3/3 PASS incl. new web security-header assertions.

## Phase 6 batch (done 2026-11-29)
- Coupons end-to-end (admin CRUD, discounted checkout, webhook on discounted
  amount, redemption uniqueness), per-endpoint admin permissions (D-021),
  event ingestion rate limit, /health/ready, Super Admin console UI (/admin),
  k6 evidence, backup/restore drill, CI workflow. See CHANGELOG.
- jest --runInBand: 9 suites, 61 tests PASS (billing 12, rate-limit 2,
  auth+restaurants 21, menus+public-menu 13, analytics 6, admin 4, coupons 3).
- playwright: 4/4 PASS (incl. admin console access-error state).
- k6: 298,816 req, 0% fail, p95 10.4 ms at 25 VUs (cached public menu).
- backup drill: restore into fresh migrated DB, 34/34 table counts matched.
- tsc + next build: PASS.

## Final production-readiness pass (done 2026-11-29)
- Independent security review + new security e2e suite (6 tests): IDOR,
  upload spoofing/oversize, webhook without HMAC, garbage JWT. All PASS.
- Upload hardening (magic bytes, multipart-layer size cap), CORS env
  allowlist, gzip compression, Next image optimizer disabled.
- Dependency audit resolved where possible without major upgrades; remainder
  documented with mitigations in SECURITY.md.
- Performance budgets now all measured: cached read p95 10.4 ms, cold read
  p95 25.6 ms, write p95 33.6 ms, 100-product payload 2.9 KB gz.
- jest: 10 suites, 67 tests PASS. playwright: 4/4 PASS. tsc + builds: PASS.

## Known limitations (final)
- Paymob and Cloudinary verified only against mock/local drivers; live
  credentials needed for a real round-trip.
- 9 transitive dependency advisories remain until Nest/Next major upgrades
  (mitigations in SECURITY.md).
- CI workflow unverified on GitHub (no remote); local equivalents all green.
- Analytics ingestion is public; per-IP rate limited but counts are still
  client-influenced. Backup scripts are logical (JSON) backups; production
  should use managed PITR + pg_dump.

## Blockers
- None active. MASTER_PLAN feature-complete through Phase 6.
## Load hardening pass
Stress/spike/soak/mixed/login run on 1 CPU / 2 GB (see PERFORMANCE.md). No breaking point reached; unbounded in-memory maps fixed. Gaps: no multi-hour soak, no real-Redis load, no separate load host.

## Release gate pass (2026-11-29)
Framework upgrades done (Nest 12.6.3, Next 16.4.6, React 19, Express 5,
multer 2.5). npm audit: 0 vulnerabilities. All tests green after the
upgrade (84 jest + 4 Playwright + k6 smoke). Deployment artifacts: API
Dockerfile, vercel.json, production env checklist + runbook in
DEPLOYMENT.md. Remaining launch blockers (need the user): mailer is a dev
log transport, Paymob live keys need Paymob's review, production
hardware/services (PG, Redis, Cloudinary, hosts) must be provisioned.

## Email batch (2026-11-29)
Resend wired behind MailerService (dev log fallback without a key).
Per-user monthly cap (10) on password emails, persisted in DB. 91 jest +
4 Playwright pass. Remaining UI gap: /verify-email and /reset-password
pages do not exist on the web app yet (emails include the raw token as a
fallback). Resend free tier needs the user's own verified domain.

## Auth pages batch (2026-11-29)
/forgot-password, /reset-password, /verify-email built and wired to the API.
7 Playwright + 91 jest pass. The email flow is now end-to-end: register ->
verify email -> login; forgot -> reset -> login. Remaining for launch:
user's own accounts (Resend domain, Supabase, hosts) per DEPLOYMENT.md.

## Design batch (2026-11-29)
"Unslop" redesign pass done: shared design system (tokens, Cairo font,
component classes), every page restyled, admin's dead Tailwind classes
replaced. Verified by inspecting real desktop + 390px Arabic screenshots.
7 Playwright + 91 jest + build all green. No functional changes; all e2e
selectors preserved. Remaining for launch is unchanged: user's own accounts
(Resend domain, Supabase, hosts) per DEPLOYMENT.md. Possible future polish:
user-uploaded logo/photo assets, dark mode variant.

## Unslop skill batch (2026-11-29)
The user pointed at the real unslop skill (heydamir/unslop, CC BY 4.0).
Fetched it, read SKILL.md + signs/tokens/rtl/visuals/effects references,
and redid the design pass following it: Readex Pro replaces Cairo, weights
400-600, zero letter-spacing on Arabic, Arabic-Indic digits unified for
displayed prices, leader-dot signature extended to the builder, spacing on
the 4px grid, one easing curve, focus rings. 7 Playwright + 91 jest +
build all green; screenshots inspected before/after. Skill files saved in
the agent workspace for reuse. Still open for launch: user's own accounts
per DEPLOYMENT.md; brand asset upload (logo/photos) as future polish.

## 2026-11-29 - Media, logo, colors & 21 menu templates
- Uploads: per-plan storage quota enforced (MediaAsset table sums bytes vs
  Plan.maxStorageMb -> 403 STORAGE_QUOTA_EXCEEDED); GET uploads/usage.
  Photos per product capped by plan (starter 3, pro 10 -> PRODUCT_IMAGE_LIMIT).
  Removing an image / replacing a logo frees its asset, file and quota.
- PATCH /restaurants/:id/settings (logoUrl/phone/address), public cache invalidated.
- Themes: settings validated (template id from 21-template registry, hex colors,
  WCAG contrast guard: blocks unreadable text <3:1, warns 3-4.5:1 and dim accents).
- Public menu renders logo, product photos, owner colors and the chosen template;
  9 layout families x 21 presets. Preview overrides via validated query params
  power the builder's live preview iframe.
- Fixed on the way: public menu leaked unavailable products (now filtered); CSP
  img-src blocked dev uploads (API origin added); X-Frame-Options DENY broke the
  builder preview iframe (now SAMEORIGIN / frame-ancestors 'self').
- Builder: logo upload/remove, per-product photo upload/remove, template picker
  (21 swatches), color pickers, save with contrast warnings, live preview iframe,
  storage usage readout.
- Tests run: media.e2e 8/8, public-menu.e2e 8/8, menus.e2e + restaurants.e2e
  13/13, unit contrast 5/5 + templates 6/6 (plus previously existing unit specs
  run individually: slug/token/local-storage 12/12, mailer 3/3, cache pass).
  NOTE: cache.service.spec leaves an open Redis handle; jest only exits with
  --forceExit, so the full single-shot suite exceeds the sandbox command limit.
  Full e2e battery in one run not executed this batch.
- NOT tested: Cloudinary driver (no credentials; local driver is the default).
  Photo-less products show initial-letter tiles by design in photo-led layouts.

## 2026-11-29 - Trilingual site (Arabic / English / French)
- Catalogs: apps/web/lib/i18n/{ar,en,fr}.ts, identical key sets (enforced by a
  test). translate() falls back locale -> ar -> key; unmapped API error codes
  show errors.GENERIC. Locale lives in the menusaas_locale cookie (+ localStorage)
  and drives <html lang dir> on the server (RTL for ar, LTR for en/fr).
- Nav language switcher on every page (reload re-renders server components).
  Marketing pages, auth pages, dashboard, builder, admin and the public menu
  are converted. Raw enum labels (PUBLISHED, role names, subscription status)
  now go through catalogs. API error codes map to translated messages.
- Public menu: visible ar/en/fr toggle (?lang= in the URL, shareable). Default =
  restaurant locale (now accepts fr). Fallback: fr -> en -> ar, en -> ar.
- Builder: per-category and per-product name + description in ar/en/fr
  (nameFr/descriptionFr columns, migration i18n_fr). Template names have nameFr.
- Currency/number formatting via Intl per locale (ar-EG, en-US, fr-FR).
- Emails: register stores User.locale; verify/reset emails are sent in that
  language (rtl wrapper for ar).
- Tests run: unit 57/57 (new i18n.spec 19, mailer-i18n.spec 7), API e2e 13
  suites individually all green (83 tests, new i18n.e2e 4), Playwright 10/10
  (new i18n.spec 3: switcher + persistence + dir, French login error, public
  toggle + fallback). Stale assertions updated: X-Frame-Options SAMEORIGIN
  (changed last batch), PUBLISHED label -> "منشور", placeholder prefixes.
- Gaps: French/English copy is machine-quality, needs a native review. Restaurant
  name, menu name, restaurant description (fr) and variants/modifier names have
  no French field, so they show the Arabic/English value. Missing product
  descriptions fall back to Arabic text inside an en/fr page. The builder's live
  preview follows the restaurant default language, not the dashboard language.
  Resend emails only verified through the dev-log transport (unit-tested copy),
  not a real send. Admin and billing screens not screenshotted.

## Premium + typing + i18n-completion batch (2026-11-29, all commands executed here)

### What changed
- i18n completion (API): Restaurant gains nameEn/nameFr/description(Ar)/descriptionEn/descriptionFr;
  Menu gains nameEn/nameFr; ProductVariant, ModifierGroup, ModifierOption gain nameFr
  (migration `20261129121708_i18n_restaurant_menu_variants`). DTOs, services and the public
  payload carry every field. PATCH /restaurants/:id now invalidates the public-menu cache.
- Public menu picks translated restaurant name + description, menu name, variant/group/option
  names. Rule: NAMES fall back fr -> en -> ar (a name must render to order); DESCRIPTIONS never
  fall back to Arabic inside en/fr (en shows descriptionEn only, fr shows descriptionFr then
  descriptionEn, else nothing) - this fixes Arabic text leaking into non-Arabic menus.
- Builder: "restaurant info" card edits trilingual name + description; current menu's name
  translations editable; live preview iframe now passes &lang=<dashboard locale>.
- Premium pass (unslop bar, no glow/gradient slop): layered shadows, hover/focus/press feedback
  on buttons, pills and cards, table row hover, one quiet page entrance, skeletons, spinner,
  empty states (dashboard, builder products), refined button shadow on primary.
- Typing/motion: TypingText (hero, cycles phrases per language, grapheme-cluster safe via
  Intl.Segmenter, blinking caret, height locked to avoid layout shift), DishTyper (dish name
  types into the home menu mock with matching price), CountUp (pricing prices, locale digits,
  on-scroll). All respect prefers-reduced-motion (static content, no caret, final values).

### Test evidence (all executed in this session)
- `npm run build --workspace apps/api` (tsc): PASS. `npm run build --workspace apps/web` (next build): PASS.
- API unit, each suite run individually with NODE_OPTIONS=--experimental-vm-modules + --forceExit:
  10/10 suites, 57/57 tests PASS.
- API e2e (real PostgreSQL), individually: 13/13 suites, 85/85 tests PASS - includes 2 NEW tests
  proving restaurant/menu/variant/modifier translations round-trip to the public payload and that
  PATCH translations invalidate the public cache.
- `npx playwright test` (real compiled API + next start + real PG): 15/15 PASS - 5 NEW typing
  tests: hero cycles with caret; Arabic samples are always grapheme-clean prefixes; dish typing
  rotates; reduced-motion is static with no caret; pricing count-up settles (and is instant under
  reduced motion).
- Visual: trilingual public menu screenshots (ar/en/fr), home/pricing/dashboard/builder shots,
  typing frame strips in 3 languages, hero typing GIF - all captured from the running app.

### Honest gaps
- Variants/modifiers have NO builder UI yet (API + public rendering only) - editing them needs
  API calls. Next batch should build that UI.
- Descriptions intentionally show NOTHING in en/fr when untranslated (per the leak fix); owners
  see no warning in the builder about missing translations.
- Redis must be flushed (or keys expired) if a restaurant with a reused slug was deleted; the
  public cache survives DB truncation (observed once during testing).
- CountUp numbers are hardcoded 199/499 in the pricing page, paired with the catalog strings.

## Batch: BLA anti-copy + video performance checks (2026-11-29)
- Identified "BLA" = bla-agents 3.6.1 (Blind LLM Agents, MIT) via web search; verified on staging copy: stealth hardening of .next/static, hydration smoke 0 errors, +135ms local load, 6.5x size. Procedure documented in docs/anti-copy-and-performance.md (optional at deploy, not default — size cost).
- The shared FB video is about PERFORMANCE testing (JMeter/k6/Locust; Load/Stress/Spike), not code protection. Applied all three with k6 scripts in test/load/ — real numbers in the doc. Load (50 VU): 0% err p95 339ms. Stress (250 VU): 0% err, p95 1.22s, ~290 req/s saturation. Spike (10->250): 0% err, instant recovery.
- Build hardening committed: productionBrowserSourceMaps:false, removeConsole in prod. Audits: 0 client source maps, 0 console.log, no secrets in client bundle.
- Playwright smoke 4/4 against rebuilt config. k6 runs are sandbox-capped (~110s per run); durations sized accordingly.

## Batch: Soul pass — warmth + background motion (2026-11-29)
- SoulBackdrop component: slow-drifting hand-drawn SVG line art (fork/spoon/cup/QR/lemon/chili), 34-58s transform-only loops, gentle scroll parallax (rAF, paused when tab hidden, skipped under reduced-motion). Hero (parallax 34px), features section, pricing, auth aside.
- Paper grain over the whole site (inline SVG turbulence, multiply 0.5; 0.35 reduced-motion). Alternating warm section tone (full-bleed via box-shadow+clip-path) + dotted-pattern section.
- Auth pages: two-panel layout with illustrated aside (SpotArt cup/menu + drifting shapes + caption) on >=920px.
- Empty states (dashboard, builder products) get SpotArt line illustrations.
- Public menu templates: subtle background motif per template family via ::before layer (inline bg shorthand reset the class bg — fixed). classic=dots, grid=diagonals, elegant=rules, board/light-dots, cafe, magazine, modern-dark, hero; compact/minimal stay clean.
- Card hover lift + icon tilt; all under the unslop bar (no gradients/glow).
- Verified: tsc PASS, next build PASS, Playwright 15/15 PASS (incl. reduced-motion specs). Reduced-motion: drift off, art stays static, grain dimmed — measured computed styles. Perf: home 676ms wall / 294ms load event / 206KB transferred (baseline last batch 671ms) — no regression.
- Bug found during verification: stale next-server processes from prior restarts served an old build (EADDRINUSE hidden by pkill matching) — cleaned; restart procedure now pkills next-server too.

## Public-menu soul + engagement pass (batch: menu soul)

User asked for the soul/motion treatment on the end-user public menu, then
followed up: make it more engaging without boring or distracting the customer,
grounded in what menu-psychology research says.

### What was added (all templates, one shared layer)
- Menu soul layer (`.menu-soul`): drifting hand-drawn line art (fork+knife,
  steaming cup, plate) tinted per-template with the menu's own accent color,
  opacity 0.14 — reading surface stays first. Pure inline SVG + CSS transform
  loops, GPU-only, reduced-motion static.
- One warm entrance: header pop, categories rise in sequence (0/90/170/240/300ms
  stagger). First-impression grounding: Lindgaard et al. 2006 (visitors judge a
  page's appeal within ~50ms).
- Sticky category quick-nav (chips) under the header: pins to top on scroll,
  horizontally scrollable, smooth-scroll anchors with scroll-margin. Grounding:
  NN/g sticky-header guidance — persistent navigation lowers interaction cost on
  long pages; category visibility keeps the whole menu in the customer's head.
- Tap-to-zoom photo lightbox (portal-based, ESC/backdrop close, body scroll
  lock). Grounding: pictures improve menu-item evaluation ("Do Pictures Help?",
  Durham repository) and photo quality correlates with order rates on delivery
  platforms. The first implementation was trapped by the card hover transform
  (transform creates a containing block for position:fixed) — fixed via
  createPortal, regression-locked by e2e/menu-soul.spec.ts.
- Card tactility: hover lift + image zoom on precise pointers, press feedback
  everywhere; all transform/opacity only.
- Reduced motion: zero animations, no smooth scroll, art statically placed
  (verified by computed styles in the new spec).
- Demo restaurant (mtam-alnyl) extended to a realistic menu: 5 categories,
  14 products, 6 dish photos (canvas-generated plate illustrations,
  scripts/generate-dish-placeholders.mjs + scripts/extend-demo-menu.sh).

### Research applied vs. deliberately not applied
- APPLIED: photos w/ zoom; sticky category nav; crafted first impression;
  motion kept peripheral/slow/low-contrast so it never competes with reading.
- NOT APPLIED (owner decisions, not ours): removing currency signs raises spend
  (Cornell 2009, Yang/Kimes/Sesso) but hides price feel — left to each
  restaurant; descriptive-label uplift (Wansink, +27%) is content, we seeded
  good examples instead; item-count-per-category guidance (choice overload,
  Caltech: ~8-15 feels right) is content-level.
- Honest: no claim of order uplift — nothing here is proven without real
  analytics; each change above cites its evidence class (lab/field study vs.
  platform correlation vs. hypothesis).

### Verification (all run this batch)
- tsc --noEmit PASS; next build PASS.
- Playwright 19/19 PASS incl. NEW e2e/menu-soul.spec.ts (4 tests: entrance+
  drift presence, sticky nav pins while scrolling, lightbox full-viewport open/
  ESC close, reduced-motion static).
- Perf: page wall-load 618-738ms across templates, same range as the pre-change
  baseline (627-672ms); soul layer is CSS-only after hydration (zero JS added
  except the lightbox chunk); full-page transfer ~293KB with 6 photos.
- Before/after sheets: classic ar/en, chalkboard, grid, reduced-motion,
  sticky-nav mid-scroll, lightbox; menu-soul-motion.gif shows entrance + drift.

## Admin hardening batch (superadmin complete)

User asked for the superadmin to be complete after the readiness audit.

### What was added
- Suspend now takes the public menu offline: public-menu.service gates on the
  latest subscription status (TRIAL/ACTIVE/PAST_DUE only); suspend/unsuspend/
  extend-trial/activate invalidate the public menu cache. Also removed the
  Next.js `revalidate: 60` on the public menu fetch — a blind 60s cache on top
  of the API cache kept suspended/unpublished menus visible after the fact
  (caught by the new Playwright test, fixed to `cache: 'no-store'`; the API
  cache with proper invalidation remains the perf layer).
- Platform admin management: GET/POST /admin/admins, POST /admin/admins/:id/revoke
  (self-revoke blocked), GET/POST /admin/roles, all behind a new
  'admins.manage' permission, all audited.
- Subscription actions: GET /admin/plans, extend-trial (days, revives EXPIRED),
  change-plan, activate (30d period). All audited + cache-invalidating.
- Platform analytics: GET /admin/analytics?days=N (signups, new restaurants,
  menu views, QR scans per day + totals); admin UI shows totals + a 14-day
  CSS bar chart.
- Admin 2FA (TOTP, RFC 6238, pure node:crypto, no deps): PlatformAdmin
  totpSecret/totpEnabled (prisma migration admin_2fa), self-service
  setup/enable/disable endpoints, login returns a 5-minute one-shot
  requiresTwoFactor challenge (cache-stored) and POST /auth/login/2fa
  completes it; login page has the code step (ar/en/fr).
- Admin UI: analytics section, admins management section (grant/revoke,
  per-admin 2FA status), 2FA setup card with secret entry flow, subscription
  controls per restaurant row (suspend/unsuspend, extend trial, activate,
  change plan).

### Verification (all run this batch)
- API: tsc PASS; FULL jest suite 147/147 PASS across 23 suites, incl. 9
  admin e2e tests (5 new: public-menu-offline on suspend, admin grant/revoke
  with self-revoke blocked, subscription actions, analytics buckets, full 2FA
  flow with wrong-code rejection and one-shot challenge tokens).
- Web: tsc PASS; FULL Playwright suite 23/23 PASS incl. NEW
  e2e/admin-console.spec.ts (4 tests: console sections render, suspend from UI
  takes public menu offline and unsuspend restores it through the customer
  page, extend-trial via UI lands in the audit log, 2FA enable in console then
  login demands the authenticator code).
- Live UI exercise with screenshots: admin-v2-01..07 (overview+controls,
  analytics, admins+2FA, 2FA setup, enabled state, login 2FA step, customer
  404 while suspended).

### Honest gaps
- Menu-view analytics show 0 until the DailyAnalytics aggregation job runs
  (signups/restaurants populate live; views need the cron/aggregation wired
  in deployment, or on-demand aggregation).
- The customer-facing offline state is the raw Next 404 page (unstyled); a
  branded "restaurant unavailable" page is a cosmetic next step.
- 2FA secrets are entered manually (no QR image in the UI yet; otpauth URI is
  returned by the API). No backup codes.

## Customer ordering batch (public menu orders + owner order management)

User asked for the ordering layer: variants/modifiers, cart, checkout with
customer phone/address/details, and orders reaching the restaurant owner —
with attention to UX, performance, security, and practical detail.

### Decision: no payment wiring this batch
Orders are placed as pay-on-delivery / pay-at-pickup (the checkout states
this clearly). Card payment via Paymob is the monetization batch; ordering
works without it and nothing in this batch needed it.

### What was added
- Data: Order + OrderItem models (migration customer_orders), per-restaurant
  sequential order numbers allocated under a row lock, OrderStatus flow
  (NEW→CONFIRMED→PREPARING→READY→COMPLETED, CANCELLED from any active step),
  OrderType DELIVERY/PICKUP.
- Public API: POST /public/menus/:slug/orders (server-side pricing from the
  DB — the client sends only ids+quantities; unknown fields are rejected),
  GET /public/menus/:slug/orders/:orderNumber?phone= for customer status
  (digits-only phone match, minimal response — no address/notes leak, same
  404 whether number or phone is wrong).
- Security/anti-abuse: global ValidationPipe whitelist; phone normalization
  (digits only, 8-15); address required for delivery; max 20 items/20 qty;
  variant must belong to product, options to attached groups; min/max
  modifier selections enforced server-side; products must be on the
  PUBLISHED menu; suspended/expired restaurants take no orders; rate limits:
  5 orders/10min/IP and max 3 open orders per phone per restaurant;
  30 lookups/min/IP.
- Owner API: list (filter by status), detail, status PATCH with a
  forward-only transition map; all behind RestaurantGuard (non-members get
  404, the restaurant's existence is not revealed).
- Customer UI (all 9 templates): add buttons per item, options modal
  (variant radios, modifier checkboxes with required/optional hints, qty
  stepper, live price), persistent cart (localStorage per restaurant),
  bottom cart bar, cart drawer, checkout (delivery/pickup toggle, inline
  validation in the customer's language), confirmation with order number +
  live status, and a persistent #order chip to follow the order on return.
- Owner UI: /dashboard/restaurants/:id/orders — status filter chips, new-
  order badge + count, order cards with customer name/tel:-linked phone/
  address/notes, items with variants+modifiers, totals, action buttons per
  valid transition, 20s polling paused when the tab is hidden; linked from
  the builder header. ar/en/fr strings for everything.
- Analytics: each order records a MenuEvent type 'order'.
- Robustness fix found while testing: CacheService no longer hangs requests
  behind a dead Redis (memory-first, promote on successful connect).

### Verification (all run this batch)
- curl/live smoke against dev API: correct totals ((120+15)*2=270), phone
  normalization, lookup right/wrong phone, owner list/confirm/invalid
  transitions, non-member denied.
- API full jest suite incl. NEW test/e2e/orders.e2e-spec.ts (6 tests:
  pricing+sequential numbers+event, 10 rejection cases incl. price
  tampering, per-phone cap + per-IP burst, lookup privacy, owner flow +
  cancel + 404/401, suspended restaurant).
- Web: tsc PASS, next build PASS, NEW e2e/customer-order.spec.ts (2
  browser tests: full loop customer→owner→customer status through the real
  UI; required-modifier blocking in the options modal).

### Honest gaps
- Order notifications are polling-based (20s); no websockets/SMS/WhatsApp
  ping to the restaurant yet.
- No delivery zones/fees or estimated prep time; total = items only.
- Customer status is keyed by phone number alone (industry standard for
  COD menus, but anyone with the phone+number can read status/total).
- Cart lives in localStorage only (no cross-device cart).

## Order buttons: price chip + morph animation (2026-11-29, this commit)
- Price separator fix: price now renders as a bounded pill (`.ob-price-chip`, strong digits + small currency) via `formatPriceParts()` (Intl formatToParts). No more bare "١٤٠ ج.م." adjacency that read as "١٤٠٠".
- Add/confirm buttons morph pill->check (ob-spring, 700ms auto-revert); options confirm closes after 420ms so the morph is visible; cart bar pops on count change. All transform/opacity only; prefers-reduced-motion disables everything (instant states).
- Inspired by the user's reference video (FB share/r/19YCPgwZp9): a delete-button micro-interaction where the label slides away, the button morphs to a circle icon and springs back.
- Verified: web tsc 0, next build 0, full Playwright 25/25 (incl. new exact chip assertions '١٤٠' + 'ج.م.' and /ob-added/ class), API jest 153/153.
- Honest gaps: morph timing tuned by eye from the reference video, not pixel-matched; video capture is webm->mp4 at 12s, minor encoder stutter not present live.

## Product morph: tap-to-open detail animation (2026-11-29, this commit)
- Reference (user video, FB share/r/1Hcm9mHZAz): "ProductMorph" — tapping a product opens a detail panel where the item image sits in a colored glow; variant changes re-tint the glow and update the price.
- Implemented on the public menu options modal: backdrop fade + sheet spring-up entrance (ob-backdrop/ob-sheet), sections stagger in (ob-rise), dish image rises into a soft accent radial glow (ob-hero/ob-glow), glow + price chip react on every selection change (selKey remount, ob-price-pop).
- Transform/opacity only; prefers-reduced-motion disables all of it. No JS animation libraries added.
- Verified: tsc 0, next build 0, customer-order spec 2/2 with new assertions (ob-backdrop/ob-sheet/ob-rise classes, ob-price-pop wrapper); full Playwright suite result in the batch report; demo video product-morph-demo.mp4 + product-morph-hero.png inspected.
- Third user link (FB page share/1EDPNw6HNv -> facebook.com/infiwebcraft) NOT accessible: yt-dlp cannot extract pages, and cloud-browser guidance forbids operating facebook.com (account risk). Needs a screen recording from the user before applying "the page's soul" — not guessed.
- Honest gaps: hero glow appears only for products with an image (fixture pizza in the e2e spec has none, so hero is covered visually in the demo video, not by a DOM assertion).

## Liquid nav + fly-to-cart from the user's screen recordings (2026-11-29, this commit)
- He sent two screen recordings of the InfiWeb Craft FB page (the page itself is not accessible to us; recordings are the source of truth).
- Recording 1 "ADD CARD ANIMATION": tap ADD TO CART, a dot flies out of the button toward the cart, count increments. -> flyToCart(): a glowing accent dot arcs from the tapped add/confirm button to the cart bar (two nested elements, X outer + Y inner, so the path arcs). Skipped under prefers-reduced-motion.
- Recording 2 "Liquid Navbar": active item sits on a glowing blob that stretches like liquid while traveling. -> LiquidCatNav: scroll-spy (IntersectionObserver) + taps move an accent blob behind the active category chip; left transitions with an overshoot curve while width settles faster, so it stretches mid-travel; glow via box-shadow; active chip text flips to the on-accent color; active chip stays scrolled into view.
- Verified: tsc 0, next build 0, full Playwright 25/25 with NEW assertions (blob attached, first chip active, tap moves the active chip, fly dot attached after add tap). liquid-nav-demo.mp4 + screenshots inspected.
- Honest gaps: blob stretch is a left/width timing illusion (no SVG goo filter — cheaper and close enough at this size); scroll-spy band is -64px/-65% which can pick the longer of two visible sections on very short categories.

## Variant-tinted glow + thumbnail glow (2026-11-29, this commit)
- Third recording (19s, "Product card animation"): the full ProductMorph loop - closed card with glow + "TAP TO OPEN", open panel whose glow RE-TINTS per variant (green for lime, red for cola), price reacting.
- Mapped: modal hero glow is now tinted per selected variant (deterministic hue hashed from the variant id; modifier-only products keep the template accent). Dish thumbnails in the menu list carry a soft accent glow (.menu-zoomable box-shadow via --menu-accent set on the menu root) - the closed-card echo. Static, so no reduced-motion concern.
- Verified: tsc 0, next build 0, full Playwright 25/25 with NEW assertions (hero image attached, glow background differs between وسط and كبير). glow-variant-1/2.png show green vs violet tint; glow-tint-demo.mp4 recorded.
- Honest gaps: closed cards do not remember the chosen variant's tint (templates do not know cart contents - noted, not done); tint hues are hash-derived, not brand colors, always at 50% alpha inside a blurred radial so they cannot clash badly; "TAP TO OPEN" text hint skipped - the "+·" button is the affordance and card-wide tap conflicts with image zoom.

## Carousel templates: Circular 3D (orbit) + Slider
- Two new selectable templates from the user's recordings. Registry entries mirrored web/API; picker auto-lists them; theme setting like every other template.
- orbit: 3D ring, front card sharp, sides tilted/dimmed, tap/drag/arrows/dots, auto-rotate only in view and not reduced-motion.
- slider: one product per slide, giant name, side photo, blurred neighbour photos at corners, track transform, drag/arrows/dots.
- Colors come from the template color system, not the recordings.
- Tests: Playwright 29/29 (4 new), jest unit 58/58, jest e2e 96/96.
- Gaps: slider ghost photos only show for products that have photos; per-slide pastel backgrounds are one accent tint, not a different colour per slide; no mobile-device touch test (mouse/drag only); recordings are 2 short clips so easing curves are approximated.

## Template preview strip + real demo photos
- Dashboard picker: each template card now shows a LIVE preview (the real MenuRenderer with sample data, scaled down, inert + aria-hidden) instead of the abstract bars. Orbit rotates and the slider auto-advances (preview-only, in-view, not with reduced motion).
- Demo menu: 14 real food photos from Wikimedia Commons (CC BY / CC BY-SA / CC0, see docs/demo-photo-credits.md), placeholder tiles removed. scripts/seed-demo-photos.sh re-attaches after a reseed.
- Tests: Playwright full run 30 passed + 2 failed in the new preview spec (test bugs: wrong sample product assertion, missing scroll-into-view). Fixed test-side only, re-ran preview spec: 3/3 passed. No app code changed after the full run. Jest unit 58/58 and e2e 96/96 from earlier this session (no API change since).
- Gaps: preview uses sample data with letter tiles, not the owner's own products; entrance animations of 11 live menus play on page load (one-time); only Chromium tested.

## Batch 1 of the fix-list: owner options editor + menu analytics wiring + DEPLOYMENT.md correction
- Options editor (NEW components/builder/ProductOptionsEditor.tsx, per-product "الأحجام والإضافات (n)" button on the restaurant page): add/delete variants (name+price), create+attach modifier groups (min/max), attach existing groups, add/delete options (name+priceAdjustment), detach groups. Wired to the existing API CRUD; products reload after every change. i18n for ar/en/fr.
- Menu analytics wiring (MenuRenderer): every public menu open POSTs a `view` event (or `qr_scan` when the URL carries ?ref=qr - the QR code now points at /m/<slug>?ref=qr), IntersectionObserver sends one `category_view` per section, opening a product sends `product_view`. Daily-rotating visitor key in localStorage + deviceType; keepalive fetch, all failures swallowed, zero UX impact. Builder design previews pass preview=1 and send NOTHING (the owner tweaking colors no longer inflates stats, and preview carousels auto-advance again).
- Owner analytics page (NEW /dashboard/restaurants/[id]/analytics): 7/30-day pills, totals cards (views / QR scans / unique visitors), daily bar chart, popular products + categories, empty state. Linked from the restaurant page header. API: overview()/popular() now roll up today's raw events on read (rollupTodayFor) so the dashboard is live instead of hourly-cron-stale.
- DEPLOYMENT.md: corrected the stale mailer claim - Resend IS wired; the remaining blocker is the owner's verified sending domain.
- Tests: jest unit 58/58, jest e2e 96/96, Playwright 35/35 with 3 NEW specs (editor UI add flow incl. customer modal; event types + preview suppression + qr_scan; analytics page non-zero). Two earlier admin-console Playwright failures were self-inflicted (jest e2e truncated the shared dev DB while Playwright ran) - re-run clean: 4/4. One real test bug found+fixed: "أضف" substring-matched the variant submit button, so the option was never added; the add-option label is now distinct (أضف إضافة) and the spec uses text-is.
- Verified live (scripts/audit-verify.mjs + audit-analytics-shot.mjs + audit-options-shot.mjs): events captured in-flight, analytics page rendered with real data (audit-4), editor panel with seeded options (audit-3).
- Honest gaps: event counts are client-influenced (no server-side bot filtering); analytics has views only, no order-revenue stats yet; the editor edits Arabic names first (EN/FR names for variants/options only via API); keepalive events can still be lost if the tab is killed mid-open.

## Batch 2: live order notifications (SSE push + sound + toast on the dashboard orders page)
- API: new OrderEventsService (in-process pub/sub); PublicOrdersService publishes `new-order` after the order transaction commits (orderNumber, total, currency, customerName, type, createdAt). New endpoint GET /restaurants/:id/orders/stream (SSE, STAFF+, 25s heartbeat) - 401 anonymous, 404 non-member, via the normal JWT + restaurant guards.
- Web: the orders page now keeps a live stream (fetch reader, since EventSource cannot send Authorization). On a new order: two-tone WebAudio chime (degrades silently when the browser blocks audio before a user gesture), green toast "طلب جديد من <name> · #N" (8s), list reloads - no refresh needed. Green "مباشر" badge shows while the stream is connected; the existing 20s poll stays as fallback. i18n ar/en/fr.
- Tests actually run: NEW jest e2e orders-stream spec (real listening server: anonymous 401 + content-type text/event-stream + full new-order payload after an HTTP order) - 7/7 with the orders suite; jest unit 58/58; Playwright full 37/37 including 2 NEW specs (live badge + toast + card appear without reload after an API-placed order; stream rejects anonymous). Verified live by hand too: curl stream received the event, and scripts/notify-shot.mjs captured notify-1-live-order.png (toast + مباشر badge + order card, inspected).
- Honest gaps: the bus is in-process, so multiple API replicas behind a load balancer would each notify only their own connected dashboards (needs Redis pub/sub at that scale; single-instance deploys are unaffected). No push notifications when the tab is closed (web push needs VAPID keys - planned with the notifications batch). The chime only sounds after the owner's first interaction with the tab (browser autoplay policy; the toast is unaffected).

## Batch 3 item: cache flush + unreferencing on outright asset delete
- Gap confirmed by re-verification (all menu/category/product/variant/option/theme/image deletes already invalidated the public menu cache): the one real hole was DELETE /restaurants/:id/uploads?url= (outright asset delete from the builder). It dropped the file but left product images and the restaurant logo pointing at a dead URL, and never invalidated the cached public menu, so a broken image kept being served until TTL and beyond.
- Fix: the endpoint now unreferences first (deletes matching productImage rows, nulls a matching settings logoUrl), then releases the asset, then invalidates the restaurant's public menu cache.
- Test actually run: new e2e in media.e2e-spec.ts (upload -> attach as product image + set as logo -> warm public cache -> delete asset -> asserts image row gone, logo null, public menu immediately logo-less with cache:miss). Media e2e 9/9. Full-suite re-run deferred to the next batch's test pass (only the media controller changed; tsc + build clean).

## Batch 3 (user request 35997187): owner order analytics + superadmin platform dashboard
- Owner analytics page now covers orders, not just views: cards (orders, revenue, avg order, cancelled), a daily orders+revenue dual chart (zero-filled series), order status chips, a 24-hour peak-hours chart (UTC, labelled, since restaurants carry no timezone yet), and a most-ordered list (quantity + revenue per product, names snapshotted at order time so deleted products still read right). New API: GET /restaurants/:id/analytics/orders?days=N (STAFF+); revenue = non-cancelled orders at final totals; currency returned by the endpoint.
- Superadmin platform dashboard (new GET /admin/platform-stats?days=N, restaurants.read permission): all-time totals (restaurants, users, orders, revenue, menu views, QR scans, subscriptions by status), a 14-day daily series (orders+revenue dual chart, new restaurants/users, traffic), and top-10 restaurants by orders with revenue. Rendered inside the existing /admin analytics card.
- Two rendering bugs caught by screenshot inspection and fixed: dual-chart day wrappers needed height:100% (bars silently collapsed to zero), and formatPrice was double-locale-wrapped on the admin page (Arabic UI showed Latin "EGP 1,275" instead of ١٬٢٧٥ ج.م.).
- One stale assertion: admin-console.spec counted 14 chart bars in the analytics card; the second chart doubled the match. Scoped the locator to the first chart.
- Tests actually run: jest e2e 100/100 (new: owner order stats end-to-end incl. cancelled-order exclusion + 401, platform-stats totals/series/top-restaurants + 403/401), jest unit 58/58, Playwright full 40/40 (3 new dashboards specs: owner sections with real orders, superadmin page, non-admin rejection). Screenshots dash-1/dash-2 inspected on the reseeded demo (5 real orders in mixed statuses).
- Honest gaps: revenue is GMV at menu prices, no payment status (online payment still to come); peak hours are UTC until restaurants get a timezone; platform revenue spans restaurants in one currency only by assumption (EGP today; multi-currency would need per-currency totals); top-restaurants list includes test restaurants in dev data.

## Batch 4 — delivery zones, fees, prep time (2026-11-29)
- DeliveryZone model (name/fee/minOrder/etaMinutes/sortOrder/isActive) + owner CRUD at /restaurants/:id/delivery-zones (MANAGER for writes, STAFF read), 404 on cross-tenant access.
- Order.deliveryFee + Order.deliveryZone snapshot; RestaurantSetting.prepMinutes (settings PATCH accepts it, null clears).
- Public menu payload exposes active zones + prepMinutes; cache invalidated on zone/settings changes (e2e-verified).
- Order pricing: DELIVERY requires a zone when zones exist (DELIVERY_ZONE_REQUIRED/INVALID), fee added to total, minOrder enforced on subtotal (MIN_ORDER_NOT_MET + details.min), zone name/fee snapshotted; PICKUP unchanged; no zones = old behavior.
- Rate limit split: global per-IP flood cap 20/10min + per-restaurant burst 5/10min (was a single per-IP 5/10min that collided across test suites sharing one IP).
- Web: public checkout zone picker with per-zone fee/eta, fee row in totals, min-order gate (warning + disabled submit), prep-time chip on menu header; owner dashboard delivery card (prep time + zone add/hide/delete); owner orders page shows zone name + fee line; customer gets fee/zone in the placed-order response. ar/en/fr.
- Tests: 9 new jest e2e (delivery-zones.e2e-spec.ts), 3 new Playwright (delivery-zones.spec.ts). Full suite: jest 167/167, Playwright 43/43.
- Known: zone list rows reuse the form label for min order ("حد أدنى للطلب (اختياري): 100") — cosmetic.

## Batch 5a — customer order tracking + courier (2026-11-29, HEAD post-commit)

**User asks:** customer sees live status steps (sent → confirmed → preparing → ready → out for delivery → delivered); owner can attach an optional courier (name + phone) to a delivery order; customer sees call/WhatsApp buttons only while the order is out for delivery.

### What exists
- **Data + API**: new `OUT_FOR_DELIVERY` status (transitions CONFIRMED→PREPARING→READY→OUT_FOR_DELIVERY→COMPLETED for delivery; pickup still completes from READY). `Order.courierName` (optional) + `Order.courierPhone` (optional). Owner endpoint `PATCH /restaurants/:id/orders/:orderId/courier` (owner/staff JWT). Phone validated digits-only, 8–15 chars, otherwise `COURIER_PHONE_INVALID`.
- **Privacy**: the public guest tracking lookup (`GET /r/:slug/orders/lookup?orderNumber&phone`, already gated by order number + exact customer phone, same 404 either way) returns courier fields **only while status = OUT_FOR_DELIVERY**; before and after it returns `courierName: null, courierPhone: null`. No owner settings, analytics or staff lists are exposed on any public route.
- **Customer page**: live tracking sheet (opened from the "تتبع طلبك" chip or order confirmation) with a step timeline — current step filled, pending greyed; pickup orders skip the out-for-delivery step; auto-refresh every 15 s until the order reaches a final state. While out for delivery: courier card with courier name (when set), اتصل بالمندوب (`tel:`) and واتساب (`wa.me`) buttons. ar/en/fr.
- **Owner orders page**: inline courier editor (name optional + mobile + حفظ المندوب) on delivery orders, and a "خرج للتوصيل" action once an order is READY. Status colors include OUT_FOR_DELIVERY (purple #7c3aed).
- **Docs**: CLAUDE.md endpoints + feature lists, README features, CHANGELOG entry.

### Tests (real output)
- Jest **171/171 passing** (12 suites) — includes new order-tracking suite: courier field validation (rejects letters, too short/long), 404 on unknown order, privacy gating (courier null at CONFIRMED, exposed at OUT_FOR_DELIVERY, hidden again after COMPLETED).
- Playwright: order-tracking suite 2/2 green (stepper renders + courier actions appear only when out for delivery); customer-order spec updated for the new "اتبعت" label; full fresh pass pending.
- Evidence: b5a-tracking-customer.png (mobile stepper + courier card), b5a-owner-orders-courier.png (owner courier editor).

### Known limits
- Customer tracking is polling (15 s), not push/WebSocket.
- One courier per order (no courier history).
- WhatsApp link uses `wa.me/<digits>` with the number as the owner typed it — no country-code normalization.

## Batch 6 — Dribbble-style dashboards (owner overview + superadmin) (2026-11-29)

**User asks:** owner dashboard redesigned in the Dribbble reference style (sidebar nav, header search + profile, KPI stat cards, revenue bar chart, donut performance chart, recent orders, customers block, reports), real data only, keeping Arabic RTL + ar/en/fr + all existing features/tests + the site color system. Superadmin dashboard in the same language.

### What exists
- **Owner overview** at `/dashboard/restaurants/[id]/overview` with a new `OwnerShell` (inline-start sidebar: لوحة التحكم/الطلبات/المنيو/التحليلات + مطاعمي/معاينة المنيو, flips right in RTL, off-canvas with burger on mobile) and header (live search over recent orders by number/name/phone + restaurant chip). Widgets: 4 KPI cards (orders, revenue, avg order, menu views) with honest delta badges vs the previous half-period (no fake ↑100% on a zero baseline); revenue-per-day bar chart; status-breakdown SVG donut with center total + legend; "النهاردة" accent card (today's orders/completed/pending); آخر التقارير card linking to the full analytics report; عملاؤك card (unique + returning customers, new/returning bar); أحدث الطلبات list with status chips. 7/30-day range switch. Empty state when no data. /dashboard restaurant cards now land here.
- **Superadmin /admin** restyled into the same shell (sidebar with section anchors, KPI cards for restaurants/users/orders/revenue/subscription states). All existing sections, tables, selects and the 14-bucket charts kept — admin-console e2e untouched and green.
- **API**: `analytics/orders` now returns `customers: { unique, returning }` (distinct customer phones in window; returning = more than one order).

### Tests (real output)
- Jest **171/171** (27 suites) — analytics e2e extended with customers assertions (unique 2, returning 1).
- Playwright **11/11** on the dashboard-related specs: new owner-overview suite (2), dashboards (3), admin-console (4), order-tracking (2). Web rebuilt before the run (Playwright uses `next start`).
- Evidence: b6-owner-overview.png (desktop RTL), b6-owner-overview-mobile.png (390px), b6-admin-dashboard.png, b6-owner-dashboard.mp4 (login → overview → search filter → 7-day switch).

### Known limits
- Deltas compare the window's two halves; a zero previous half shows "—" instead of a percentage.
- Recent-orders search covers the latest 50 orders.
- The owner shell is adopted by the overview page only; builder/orders/analytics pages still use the top Nav (planned follow-up).

## Batch 7 — shell everywhere + modern topbars (2026-11-29)

**User asks:** any screen with the old primitive topbar gets developed; replace with the new Dribbble-style shell and a modern topbar; polish the marketing header too.

### What exists
- **OwnerShell adopted by every owner screen**: overview, orders, menu builder, analytics all render in the sidebar shell. The old top Nav is gone from the owner area.
- **Upgraded shell header**: page title, live search (overview), restaurant switcher dropdown (lists the owner's restaurants, jumps to each one's overview), language switcher, notifications bell with a live badge of NEW orders (30s polling, links to the orders page), profile menu showing the account email + logout (clears tokens, back to /login). RTL + ar/en/fr, off-canvas sidebar on mobile.
- **Marketing Nav polish**: sticky blurred header bar, accent logo tile, pill hover links, دخول + ابداً مجانًا CTA, mobile burger menu. Every marketing/auth page (home, features, pricing, faq, contact, login, register, forgot/reset, verify) and the /dashboard restaurant list inherit it automatically.
- Superadmin shell landed in batch 6. The public menu /m/[slug] has its own template header by design (not part of the old topbar).

### Tests (real output)
- Playwright **12/12** after shell adoption (owner-overview 2, live-orders 3, delivery-zones 3, analytics-options 2, customer-order 2) and **14/14** after the header upgrade + Nav polish (owner-overview 2, smoke, auth-pages, i18n, live-orders).
- Evidence: b7-owner-orders-shell.png (orders page in the full shell; bell badge shows ٣ matching the 3 real NEW orders), b7-marketing-header.png (new sticky header), b5a-owner-orders-courier.png + first frame of b6-owner-dashboard.mp4 = before shots.

### Known limits
- The bell count is 30s polling (not the SSE stream) to keep the shell light.
- Restaurant switcher and profile menus close on blur/selection; no keyboard arrow navigation yet.

## Batch 8 - Blendy hero template (2026-11-29)
- New public-menu template `blendy` (عرض بطل / Blendy Hero / Héro Blendy): one flat-pastel
  full-bleed slide per product (cap 8), giant ghost product word behind a circular product
  photo, two floating adjacent-product photos with pointer parallax (transform-only CSS vars),
  a 970ms accent panel wipe on slide change (RTL-aware direction), nav row of product names
  with active underline, prev/next arrows + dots (reuses CarouselControls), 2.6s autoplay that
  pauses on hover/focus/hidden tab, swipe (RTL-aware), and the classic list below the hero.
- Photos are the owner's own uploads only; shown as circular tiles (no background cut-outs -
  that is the documented tradeoff vs the reference's cut-out PNG sheets, which were also
  third-party and must not be hotlinked).
- prefers-reduced-motion: no wipe, no parallax, no autoplay.
- Registries: `apps/api/src/themes/templates.ts`, `apps/web/lib/templates.ts` (+ layout union).
- Tests: carousel e2e suite extended with 2 blendy specs (hero render/nav/arrows/variants/no
  x-overflow; reduced motion kills the wipe) - 6/6 pass. Unit registry spec updated for the
  new layout id - 6/6 pass. Full API jest: 171 tests, 26/27 suites pass (the one failure was
  this registry spec before the fix; verified green after).

## Batch 9 - Public menu header + Blendy wipe identity (2026-11-29)
- Public menu header rebuilt (user request, Telegram 36409668 + 36411025): the plain centered
  header is now an accent-tinted identity panel (logo avatar when set, name, description,
  menu-name + prep-time chips), a segmented language switcher (active segment filled with the
  template accent), and a dish search pill that live-filters products across all three
  languages and hides empty categories. Consistent across all templates.
- Sticky topbar: slides in (transform-only) once the hero scrolls out; carries mini logo +
  restaurant name, the language switch and a cart entry with a live count badge (opens the
  cart drawer). Category chips pin directly under it (stick at 50px instead of 0 - the
  menu-soul e2e expectation was updated to match). Reduced motion: bar appears instantly.
  OrderingLayer's render prop now also passes { count, openCart } to the page.
- Blendy wipe identity (user steering, Telegram 36589116): the 970ms accent wipe panel now
  centers the restaurant logo (when one exists) and name in white; name-only fallback when
  no logo; RTL-aware; panel (and identity) disabled under reduced motion.
- i18n: menu.searchDishes added (ar/en/fr).
- Tests: new e2e/menu-header.spec.ts (hero + lang switch, search filtering, sticky bar + cart
  badge + drawer re-open) 3/3; full web suite re-run green; menu-soul sticky-nav expectation
  updated for the new pin offset. API jest 171/171. Fixture gotcha documented: restaurant
  create DTO rejects prepMinutes (whitelist) - specs PATCH it post-create; logoUrl/prepMinutes
  live on PATCH /restaurants/:id/settings, not the main PATCH.

## Batch 10 - Postgres RLS tenant isolation (2026-11-29, user decision Telegram 36737580)

Strongest DB-level tenant isolation: Postgres row-level security, with the existing
RestaurantGuard and scoped queries kept as defense in depth.

- Migration 20261129210000_rls_tenant_isolation: creates menusaas_app (LOGIN,
  non-superuser, no BYPASSRLS), ENABLEs + FORCEs RLS on all 23 tenant tables that
  carry restaurantId, on the Restaurant root (self-only; creation goes through the
  bypass client because Prisma INSERT...RETURNING requires a passing SELECT policy),
  and on OrderItem/Refund (isolated through their parent row). Platform tables
  (PlatformAdmin, PlatformRole, PlatformPermission, AdminAuditLog,
  PaymentWebhookEvent) have RLS enabled with no permissive policy: denied outright
  to the app role. Policies key on app_tenant_id(), a per-transaction GUC that
  fails closed when unset. Global-by-design tables stay open: User, Session,
  RefreshToken, EmailVerification, PasswordReset, EmailUsage, Plan, Coupon.
- App plumbing: PrismaService connects as menusaas_app (APP_DATABASE_URL, falls
  back to DATABASE_URL). A global TenantInterceptor wraps every RestaurantGuard
  route (:restaurantId) in one transaction that runs
  set_config('app.tenant_id', id, true); services reach the DB through
  prisma.client, a prototype getter that resolves to the request transaction when
  a context is active (217 call sites). Nested $transaction calls join the request
  transaction. SSE streams are wrapped only around handler creation (they do
  in-memory work afterwards).
- Controlled bypass paths (AdminPrismaService, superuser/DATABASE_URL), each
  cross-tenant by definition and guarded server-side: RestaurantGuard's membership
  lookup, public slug resolution (public menu/orders/analytics then re-enter the
  resolved tenant context via withTenant), registration, /auth/me memberships,
  Paymob webhook (HMAC-verified), subscription sweep + analytics rollup jobs,
  superadmin console (PlatformAdmin-guarded), admin 2FA reads.
- Proof: new test/e2e/rls.e2e-spec.ts (7 tests) runs against menusaas_app and
  shows cross-tenant reads return zero rows even when the query omits the
  restaurantId filter (Prisma and raw SQL), cross-tenant INSERT violates WITH
  CHECK, cross-tenant UPDATE/DELETE match zero rows, child tables without their
  own restaurantId are isolated through the parent, platform tables are denied,
  global auth tables stay reachable. Full API jest: 178/178, 28/28 suites
  (run 3 of 3; run 2 had one flake - analytics R-6 rate-limit test failed from
  cross-suite IP rate-limit state in test setup, passed isolated and on re-run;
  pre-existing flakiness, not RLS). Full web Playwright: 52/52 with the API
  running as menusaas_app.
- Notable engineering findings (documented for future maintainers):
  Prisma's interactive-transaction object inherits from the client instance, so
  per-delegate own-property getters recurse infinitely - routing lives on one
  prototype getter; and a prototype getter's `this` is the raw target, not the
  Prisma proxy (which owns the delegates), so the proxy is captured in the
  constructor.
- Performance/pooling impact: every guarded request now uses one interactive
  transaction (BEGIN/COMMIT per request, a pinned pool connection for the
  request's duration). Pool sizing matters more under load; pgBouncer must run in
  transaction pooling mode (the GUC is transaction-local, which is compatible).
  No per-query overhead beyond the extra round trip pair.
- Known limits: the bypass client by design reads across tenants in the paths
  listed above (each has its own server-side authorization); the menusaas_app
  password in the migration is a local dev default - production must provision
  the role with a secret and set APP_DATABASE_URL; RLS is only enforced when the
  app actually connects as menusaas_app (APP_DATABASE_URL unset = silent
  superuser fallback, intended for tooling only).

## Batch 11 — integrations (Paymob order checkout, Twilio notifications, keys checklist)

- Order online payment: `paymentMethod` (CASH default / ONLINE), `paymentStatus`
  (UNPAID/PENDING/PAID/FAILED), `paymentIntentionId`, `paidAt` on Order;
  migration `20261129220000_order_online_payment`.
- ONLINE orders create a Paymob intention server-side (total from server
  pricing, reference `order:<id>`), return a checkout `paymentUrl`, and park
  PENDING until the HMAC-verified webhook; webhook reuses the billing trust
  model (HMAC + amount/currency/reference match + idempotent
  paymentWebhookEvent) and records a PaymentTransaction row. The browser
  redirect is never trusted.
- Twilio customer notifications on order status change (WhatsApp preferred via
  `TWILIO_WHATSAPP_FROM`, else SMS): Arabic status messages, Egyptian E.164
  normalization, best-effort (provider failures never fail order ops), noop
  when unconfigured.
- Resend (mailer) and Cloudinary (media driver) already existed and are
  covered by existing unit/e2e tests.
- docs/KEYS.md: every env key, where to get it, and what is not verified live.
- Tests: full jest 191/191 (30 suites; +8 order-payments e2e with mock Paymob
  intention API + HMAC webhooks, +5 notifier unit with mock Twilio Messages
  API); Playwright 52/52.
- NOT verified live (needs real keys): Paymob real checkout/webhooks, Twilio
  delivery, Resend delivery, Cloudinary delivery.
- Not done: minimal customer UI payment-method toggle (API is ready; UI next).
