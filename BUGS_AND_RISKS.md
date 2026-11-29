# BUGS AND RISKS

## Open risks

- R-2 (medium) Email delivery is a console transport in dev; verification
  and reset flows exist but send nothing real until an email provider is
  configured.
- R-3 (low) HS256 single secret; rotate to RS256 in Phase 6 hardening.
- R-4 (medium) Cloudinary and Paymob live credentials are not yet wired; their
  modules are Phase 3/4. Any claim about them before then is a mock.
- R-5 (low) bcryptjs is slower than native bcrypt; fine at dev scale,
  re-evaluate under load test in Phase 6.

## Closed
- (none yet)

## Resolved
- R-1 (resolved 2026-11-29) Rate limiting and cache now use Redis when REDIS_URL is
  set (in-memory fallback for dev), tested against a real Redis in e2e.
- New: R-5 (low) Paymob webhook handler is written and e2e-tested against a
  mock Paymob server; a live sandbox round-trip with real Paymob credentials
  remains unverified.
- R-6 (low) Public event ingestion is unauthenticated and not rate-limited;
  counts can be inflated by a motivated client. Acceptable for MVP analytics;
  add a per-IP limit on /public/menus/:slug/events in Phase 6 hardening.
