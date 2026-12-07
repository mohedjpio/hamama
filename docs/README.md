# Docs

One entry point. Each file below says one thing; the ones marked current are
the ones to trust. Anything not listed here was deleted in the reorganisation
because it described a state that no longer exists; git history still has it.

Start with `../ARCHITECTURE.md` for the map, and `../README.md` for how to run
the project.

| File | What it is | Current? |
| --- | --- | --- |
| `API_SPEC.md` | The HTTP surface: routes, request and response shapes, error codes. | Current, as of phase 2. |
| `DATABASE_SCHEMA.md` | Why the schema is shaped the way it is. `apps/api/prisma/schema.prisma` is authoritative. | Current. |
| `DECISIONS.md` | The decision log (D-001 onward): what was decided and why. | Current, append only. |
| `SECURITY.md` | Tenant isolation, RLS, the threat model, what is deliberately not defended. | Current. |
| `DEPLOYMENT.md` | Environments, how to deploy, what the production compose file expects. | Current. |
| `DEPLOY.md` | The step-by-step deploy runbook. | Current; `DEPLOYMENT.md` is the reference, this is the checklist. |
| `RESTORE_DRILL.md` | How the restore was drilled, with the numbers. | Current, a dated record. |
| `KEYS.md` | Which keys and secrets exist and where they come from. No values. | Current. |
| `TESTING_STRATEGY.md` | The test pyramid and which suite proves what. | Current. |
| `CI.md` | What a CI run needs: commands, database, memory, expected suite counts, and what neither suite covers. | Current. |
| `PERFORMANCE.md` | Performance budgets and the measurements behind them. | Current; the JSON files here are the raw runs. |
| `BUGS_AND_RISKS.md` | Known open risks, honestly listed. | Current. |
| `CHANGELOG.md` | What changed in each batch. | Current, append only. |
| `anti-copy-and-performance.md` | Notes on the anti-copy measures and the perf work around them. | Current. |
| `demo-photo-credits.md` | Photo credits for the demo menu. | Current. |
