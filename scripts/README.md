# scripts

Ops and data scripts only. If a script exists to take a screenshot or record a
video, it does not belong here; those were deleted in the reorganisation.

| Script | What it does | When to run it |
| --- | --- | --- |
| `db-start.mjs` | Starts the embedded PostgreSQL on 5433 (data in `.embedded-postgres/`). | Before the API, every dev session. |
| `backup.sh` | Production database backup: dump, compress, upload, verify. | On the schedule in `docs/DEPLOYMENT.md`. |
| `restore.sh` | The restore runbook as a script. | A restore drill, or a real restore. |
| `restore.mjs` | Rebuilds a database from a dump: validates the dump first, then restores in dependency order inside a transaction and checks row counts. | Called by `restore.sh`. |
| `backup.mjs` | A local dump for environments with no managed backup. | Rarely; production uses `backup.sh`. |
| `deploy.sh` | Pull, build, migrate, restart. | A deploy. |
| `smoke.mjs` | Hits the running stack's main endpoints and fails loudly. | Right after a deploy. |
| `print-proof.mjs` | Renders a receipt through the real print path and writes a PDF. | When the receipt layout changes. |
| `make-admin.mjs` | Grants a user the platform admin role. | Setting up a new operator. |
| `set-app-role-password.mjs` | Sets the `menusaas_app` role's password from the environment. | Provisioning a database. |
| `extend-demo-menu.sh`, `seed-demo-photos.sh`, `generate-dish-placeholders.mjs` | Built the demo restaurant's menu and photos. | Only to rebuild the demo from scratch. |
