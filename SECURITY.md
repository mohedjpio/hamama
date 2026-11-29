# SECURITY

## Threat model v1 (STRIDE per surface)

### Auth endpoints (register/login/refresh/reset)
- Spoofing: credential stuffing, brute force -> rate limit per IP+email
  (Phase 4 Redis; in-memory limiter now), generic error messages, bcrypt.
- Token theft: refresh tokens stored hashed; rotation + family revocation on
  reuse; access tokens expire in 15 min.
- Information disclosure: login/register do not reveal whether an email
  exists (uniform errors; registration returns success shape regardless).

### Tenant resources
- Tampering/IDOR: every mutating route resolves restaurantId from the URL
  and verifies membership; child resources fetched with restaurant_id in the
  WHERE clause; composite FKs backstop at DB level.
- Privilege escalation: role changes require OWNER; the last OWNER of a
  restaurant cannot be demoted/removed; platform admin powers live in a
  separate table/guard, not a user flag.
- Repudiation: admin_audit_logs for privileged actions (Phase 5);
  created_by/updated_by on tenant rows.

### Public menu
- No auth by design; only PUBLISHED menus are served; draft data never
  leaves the API on public routes.

### Payments (Phase 4)
- Webhook spoofing -> HMAC verification, amount/currency/reference match
  against our own intention record, idempotency on event id, replay window.
- Secrets: Paymob keys only server-side in env; never in frontend bundle.

### File uploads (Phase 3)
- Type/size validation server-side, Cloudinary signed uploads, path
  traversal irrelevant (no local paths in prod), local driver jailed to an
  uploads dir with generated filenames.

### Input validation
- class-validator whitelist DTOs on every body/query; unknown fields are
  stripped, not trusted.

### Headers / transport
- HTTPS at the platform edge; helmet-equivalent headers to be added in
  Phase 3 frontend/API hardening (tracked T-060).

## Security checklist state
- [x] password hashing, [x] refresh rotation + reuse detection,
  [x] membership guard, [x] role guard, [x] last-owner protection,
  [x] DTO whitelist validation, [x] secrets via env only
- [ ] rate limiting (in-memory stub now, Redis Phase 4)
- [ ] email verification enforced before publishing menus (Phase 3)
- [ ] webhook HMAC (Phase 4), [ ] audit logs (Phase 5), [ ] headers (T-060)

## Findings register
Open findings live in BUGS_AND_RISKS.md with severity.
