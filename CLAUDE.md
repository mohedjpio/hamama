# Project instructions for coding agents

You are working on a commercial multi-tenant SaaS (restaurant digital menus).
Before editing anything, read in this order:
1. PROJECT_MAP.md  (what the system is and how it fits together)
2. MASTER_PLAN.md  (phases and where we are)
3. TASKS.md        (task list, statuses, acceptance criteria)
4. PROGRESS.md     (what is actually done, with evidence)
5. DECISIONS.md    (decisions you must not silently reverse)

Hard rules:
- Multi-tenant: every restaurant-owned table carries restaurant_id. Never
  trust restaurant_id from the client body; resolve it from the route and the
  caller's membership. Cross-tenant access is a critical bug.
- No frontend-only authorization. The API enforces every rule.
- Money fields are NUMERIC. Timestamps are TIMESTAMPTZ. IDs are UUID.
- Never activate a subscription from a browser redirect; the Paymob webhook
  (signature-verified) is the only source of truth.
- Never commit secrets. Use .env (gitignored) and .env.example.
- A task is DONE only when its tests actually ran and passed. Record the
  command and result in PROGRESS.md. Never claim a test you did not run.
- When you finish a work session, update TASKS.md, PROGRESS.md, and
  CHANGELOG.md.
