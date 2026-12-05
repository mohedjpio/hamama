# Restore drill

Run this once before launch, and again after any change to the backup or
migration path. It proves four things: the dump restores, the app role can read
its tables afterwards, the migrations that postdate it still apply, and the data
is really there.

Nothing here touches the live database. Every step targets a scratch database.

## 1. Take a dump

```bash
export DATABASE_URL=postgresql://menusaas_owner:<owner-password>@db:5432/menusaas
export R2_BUCKET=menusaas-backups R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
export AWS_ACCESS_KEY_ID=<r2-key-id> AWS_SECRET_ACCESS_KEY=<r2-secret>
BACKUP_DIR=/var/backups/menusaas scripts/backup.sh
```

Expected: `[backup ...] done: menusaas-<stamp>.dump`, the file in `BACKUP_DIR`,
and the same object listed in the bucket. Any problem exits non-zero, which is
what the cron wrapper alerts on.

The dump tool must be at least as new as the server: a `pg_dump` older than the
server's major version cannot read it at all. `backup.sh` checks this first and
stops with the package to install (`pg_dump is version 14 but the server is 18:
install postgresql-client-18`), so an unattended run fails in its first second
rather than halfway through. On the box that dumps, install the matching
`postgresql-client-<server-major>`; the drill machine needs the same version for
`pg_restore`.

Pull the newest object back down on the machine you will drill on:

```bash
aws --endpoint-url "$R2_ENDPOINT" s3 cp s3://$R2_BUCKET/db/menusaas-<stamp>.dump ./menusaas.dump
```

## 2. Restore into a scratch database

```bash
scripts/restore.sh ./menusaas.dump postgresql://postgres:postgres@localhost:5432/menusaas_restore
```

What it does, and what you should see:

1. `[restore] creating menusaas_restore if it does not exist`
2. `[restore] restoring ... into menusaas_restore` (`pg_restore --clean --if-exists`)
3. `[restore] re-granting menusaas_app (the dump carries no privileges, by design)`
4. `[restore] applying migrations that postdate the dump` (`prisma migrate deploy`)
5. four verification queries printing `restaurants=`, `orders=`, `users=`, `last_order=`

The script refuses to run when the target URL is the live `DATABASE_URL`. It also
refuses a dump it cannot read and names the client to install, instead of dying
with `unsupported version (1.16) in file header` partway through.

### Why the grant step exists

`backup.sh` dumps with `--no-privileges` so the file can be restored into a
cluster whose role names may differ. The consequence is that the dump carries no
ACLs. On 2026-12-05 a restore without the grant step produced a database with
**0** grants for `menusaas_app` against **212** in the source: every read from the
app failed with `permission denied for table "Restaurant"`, `POST
/api/v1/auth/register` answered 500, and the access-matrix and shifts suites
failed against the restored copy while `prisma migrate deploy` reported "no
pending migrations". The grants live in a migration that had already been
applied, so re-applying it was never going to happen.

A restore that stops after `pg_restore` therefore leaves a database that looks
complete and cannot serve a single request. The grant step is the difference
between restoring the rows and restoring the service, so it runs every time,
before the migrations, and prints the role it granted. If the role is not in the
cluster at all (a disaster restore into a brand-new cluster), the script says so
and skips: run the migrations first, which create the role, then restore.

## 3. Point the app at the scratch database

```bash
# rotate the RLS app role password inside the scratch database
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/menusaas_restore \
APP_ROLE_PASSWORD='<scratch-app-password>' node scripts/set-app-role-password.mjs

# then boot the API against it
NODE_ENV=production API_PORT=3001 \
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/menusaas_restore \
APP_DATABASE_URL=postgresql://menusaas_app:<scratch-app-password>@localhost:5432/menusaas_restore \
JWT_ACCESS_SECRET=<32+ chars> JWT_REFRESH_SECRET=<other 32+ chars> \
CORS_ORIGINS=https://app.your-domain.com WEB_BASE_URL=https://app.your-domain.com \
RESEND_API_KEY=re_test MAIL_FROM='MenuSaaS <no-reply@your-domain.com>' \
UPLOAD_DIR=/data/uploads npm run start --workspace apps/api
```

Then check a couple of real reads, with a real login rather than the owner
connection: `POST /api/v1/auth/login` for a known account, and
`GET /api/v1/restaurants` with that token. A 200 with the restaurant list proves
RLS is working on restored data, not just that Postgres accepted the rows, and it
is the check that catches a restore missing its grants.

The suites are the faster version of the same proof, and they need no manual
login:

```bash
cd apps/api
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/menusaas_restore \
APP_DATABASE_URL=postgresql://menusaas_app:<scratch-app-password>@localhost:5432/menusaas_restore \
NODE_OPTIONS=--experimental-vm-modules npx jest --runInBand \
  test/e2e/access-matrix.e2e-spec.ts test/e2e/rls.e2e-spec.ts test/e2e/shifts.e2e-spec.ts
```

## 4. Record it

Note the date, the dump name, the row counts and who ran it, in the ops log.
A backup nobody has restored is a hope, not a backup. A restore the application
has never opened is not much better: record that the app role could read its
tables, and how you checked.
