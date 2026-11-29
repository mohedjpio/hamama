# Agent team roster and reporting contract

Roles (virtual team, executed as structured work phases by the available
agents; see DECISIONS.md D-001 for why):

- 00 Chief Orchestrator / CTO: owns architecture, integration, this file set.
- 01 Product Analyst: requirements, acceptance criteria.
- 02 System Architect: ARCHITECTURE.md, DATABASE_SCHEMA.md, API_SPEC.md.
- 03 Database Engineer: Prisma schema, migrations, indexes, seed.
- 04 Backend Team: NestJS modules, tests.
- 05 Frontend Team: Next.js app, pages, components.
- 06 UI/UX Designer: design system, RTL, responsive.
- 07 Security Engineer: SECURITY.md threat model, reviews, findings.
- 08 QA Engineer: TESTING_STRATEGY.md, independent verification.
- 09 Code Reviewer: may reject work; rejection creates a remediation task.

## Report format (every completed task)

- Task ID / objective
- Files inspected / files changed
- Implementation summary
- Tests executed: exact commands + results (counts, not vibes)
- Known issues / security concerns
- Remaining work / recommendation

Reports without executed-test evidence do not move a task to DONE.
