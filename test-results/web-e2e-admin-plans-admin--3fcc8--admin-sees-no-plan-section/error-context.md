# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: web/e2e/admin-plans.spec.ts >> admin plan management (browser) >> create, validate, edit, deactivate from the UI; subscribers keep the plan; read-only admin sees no plan section
- Location: web/e2e/admin-plans.spec.ts:61:3

# Error details

```
AggregateError: apiRequestContext.post: connect ECONNREFUSED ::1:3001
connect ECONNREFUSED 127.0.0.1:3001
Call log:
  - → POST http://localhost:3001/api/v1/auth/register
    - user-agent: Playwright/1.65.1 (x64; ubuntu 22.04) node/22.23
    - accept: */*
    - accept-encoding: gzip,deflate,br
    - content-type: application/json
    - content-length: 92

```