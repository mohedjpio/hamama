# BUGS AND RISKS

## Open risks
- R-1 (medium) In-memory rate limiting does not survive replicas. Mitigation
  planned Phase 4 with Redis. Acceptable for single-instance dev.
- R-2 (medium) Email delivery is a console transport in dev; verification
  and reset flows exist but send nothing real until an email provider is
  configured.
- R-3 (low) HS256 single secret; rotate to RS256 in Phase 6 hardening.
- R-4 (medium) Cloudinary, Paymob and Redis are not yet wired; their
  modules are Phase 3/4. Any claim about them before then is a mock.
- R-5 (low) bcryptjs is slower than native bcrypt; fine at dev scale,
  re-evaluate under load test in Phase 6.

## Closed
- (none yet)
