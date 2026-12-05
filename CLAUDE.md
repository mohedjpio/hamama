# Project instructions for coding agents

You are working on a commercial multi-tenant SaaS (restaurant digital menus).
Before editing anything, read in this order:
1. ARCHITECTURE.md      (folders, what runs where, where the money rules live)
2. docs/README.md       (which document is current, and what each one is for)
3. docs/DECISIONS.md    (decisions you must not silently reverse)

Hard rules:
- Multi-tenant: every restaurant-owned table carries restaurant_id. Never
  trust restaurant_id from the client body; resolve it from the route and the
  caller's membership. Cross-tenant access is a critical bug.
- No frontend-only authorization. The API enforces every rule.
- Money fields are NUMERIC. Timestamps are TIMESTAMPTZ. IDs are UUID.
- Never activate a subscription from a browser redirect; the Paymob webhook
  (signature-verified) is the only source of truth.
- Never commit secrets. Use .env (gitignored) and .env.example.
- A task is DONE only when its tests actually ran and passed. Put the command
  and its result in the commit message. Never claim a test you did not run.
- When you finish a work session, add a line to docs/CHANGELOG.md.
