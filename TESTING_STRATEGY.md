# TESTING STRATEGY

Pyramid:
1. Unit (jest): pure logic - token hashing/rotation, role rules, slug rules,
   DTO validation, guards in isolation.
2. e2e/integration (jest + supertest + real PostgreSQL): every HTTP route,
   authorization boundaries, cross-tenant isolation, token lifecycle.
   The DB is a real PostgreSQL 14 (embedded binaries locally, service
   container in CI). No in-memory substitutes: tenant composite FKs and
   transaction behavior only exist on the real engine.
3. Playwright (Phase 3+): critical browser journeys incl. RTL and mobile
   viewports.
4. k6 (Phase 6): public menu read path; results recorded in PERFORMANCE.md.

Rules:
- A feature is DONE only when its listed tests ran and passed this session.
- Tests never share state: each e2e suite truncates tables in beforeEach.
- CI runs unit + e2e on every push.
- Never weaken or delete a failing test to go green; fix or escalate.
